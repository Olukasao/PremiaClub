# Arquitetura

## Visão geral

```
navegador ──► web (Next.js 16, 127.0.0.1:4600) ──rewrite /api──► API (Fastify 5, 127.0.0.1:4610)
                                                                    │
                                     parceiro (HMAC) ──────────────►│  POST /integrations/partners/payment-events
                                                                    ▼
                                         MariaDB privado (socket Unix em .data/, sem TCP)
                                                                    ▲
                                                worker (fila no banco: integration_jobs)
```

Três processos, todos locais, controlados por `scripts/dev.sh` (com PID em `.data/logs/*.pid`):

- **web**: páginas e componentes. Não guarda estado de servidor; todo dado vem da API pelo rewrite `/api/*`. O `proxy.ts` devolve 421 para Host fora de loopback. O site público (início, rifas, sorteios, ganhadores, sobre, campanhas, documentos) abre sem login e lê só `/api/v1/public/*`; `/admin`, `/carteira`, `/parceiro`, `/live` e `/central-preview` mandam para `/entrar` quem não tem cookie (a API valida a sessão de verdade).
- **api**: autenticação, autorização, regras de negócio e motores. Expõe só `127.0.0.1:4610`.
- **worker**: processa os eventos de pagamento da fila (`FOR UPDATE SKIP LOCKED`), com tentativas e dead letter.

## Monorepo

| Pacote | Conteúdo |
| --- | --- |
| `packages/shared` | Papéis e permissões (RBAC), estados e transições de campanha, tipos de campanha, schemas Zod de regra de elegibilidade e de evento de pagamento, flags proibidas, formatação |
| `apps/api` | `config.ts` (trava do sandbox), `server.ts` (hooks de host, limite de taxa, sessão, CSRF, cabeçalhos, erros), `modules/*` (rotas e motores), `lib/*` (cripto, auditoria, tempo), `db/*` (pool, migrations), `cli/*`, `worker.ts` |
| `apps/web` | App Router: `/`, `/entrar`, `/admin/*`, `/carteira`, `/parceiro`, `/live/[id]`, `/campanhas/[id]`, `/documentos/[slug]`, `/central-preview` |

A especificação sugeria pacotes separados (`ui`, `auth`, `security`…). Aqui eles foram consolidados em módulos de `apps/api` e em componentes de `apps/web`, para reduzir peças móveis num projeto de um único dono. O contrato entre front e back é `packages/shared` mais a API HTTP.

## Fluxo principal: fatura paga em dia → número da sorte

1. O parceiro (no sandbox, o Lab ou o `MockSGPProvider`) envia `POST /api/v1/integrations/partners/payment-events`, assinado com HMAC-SHA256 sobre `timestamp.corpo`.
2. `authenticatePartner`:
   - descobre a empresa **pela chave**, nunca pelo corpo;
   - confere o escopo, a janela de 300 s e a assinatura (comparação em tempo constante);
   - grava a assinatura em `replay_guard`, para que ela não seja aceita de novo.
3. `ingestPaymentEvent` valida com `PaymentEventSchema` (strict). Ela é idempotente por `eventId`: o mesmo id com conteúdo diferente devolve 409. Depois grava `payment_events` e enfileira um job. Responde 202.
4. O worker chama `processPaymentEvent`:
   - estorno ou cancelamento → `cancelBySource`, que é bloqueado se a campanha já congelou o snapshot e, nesse caso, gera um alerta;
   - pagamento → para cada campanha ativa em que a empresa pode emitir, `evaluateEligibility` (função pura) decide, e `TicketIssuanceEngine.issue` emite.
5. `issue`:
   - trava a linha da campanha (`FOR UPDATE`) e confere estado, capacidade e limites por participante e por contrato;
   - sorteia o número com `crypto.randomInt`, protegido por UNIQUE(campanha, número);
   - grava com `source_key` UNIQUE, o que torna o processamento repetido inofensivo;
   - registra a notificação mock e a auditoria.

Uma fatura emite no máximo uma vez, e um estorno que chegue antes do pagamento impede a emissão (achado A10).

## Apuração

`CLOSED → SNAPSHOT_LOCKED → DRAWN`, e só o Super Admin executa.

1. `lockSnapshot` copia os bilhetes válidos para `draw_snapshot_entries`, ordenados por número, e grava o SHA-256 da forma canônica.
2. `execute` recalcula o hash antes de sortear e recusa a apuração se ele não bater.
3. Para cada prêmio, sorteia um índice uniforme sem reposição: 48 bits de `crypto.randomBytes` com amostragem por rejeição.
4. Grava o resultado, os contemplados e um relatório de verificação com o próprio hash.

UNIQUE(campaign_id) impede uma segunda apuração, e gatilhos impedem alterar snapshot, apuração e contemplados. A rota não aceita parâmetro nenhum: ninguém escolhe vencedor.

O **Live** só lê o relatório já registrado e o revela dígito a dígito.

## Segurança em camadas

| Camada | Mecanismo |
| --- | --- |
| Rede | Tudo em loopback. Host fora da lista → 421 (contra DNS rebinding). Banco sem TCP |
| Configuração | `assertSandbox` recusa flags reais, ambiente diferente e host externo |
| Sessão | Cookie `pc_sid` HttpOnly e SameSite=Strict, guardado só como hash. Ligado ao User-Agent. 8 h no máximo, 30 min ocioso. Rotação depois do MFA |
| MFA | TOTP (RFC 6238) com anti-reuso por passo |
| CSRF | Token derivado da sessão por HMAC, mais checagem de Origin |
| Autorização | `requirePerm` (RBAC) + `tenantScope`/`assertTenant` (dados) + participante da sessão |
| Dados | Banco com CHECKs de sandbox, gatilhos de imutabilidade e usuário da aplicação só com DML |
| Trilha | Auditoria encadeada por HMAC, com segredos e dados pessoais removidos |

Detalhes em [THREAT_MODEL](THREAT_MODEL.md) e [SECURITY_REVIEW](SECURITY_REVIEW.md).

## Decisões e o porquê

- **MariaDB em vez de Postgres.** Esta máquina não tem Docker nem Postgres, e o MariaDB 10.11 já estava instalado. A instância é própria (em `.data/`), separada de qualquer outro banco da máquina. Sem RLS, o isolamento entre empresas é feito na aplicação e coberto por testes.
- **Fila no banco em vez de BullMQ/Redis.** Não há Redis. `SKIP LOCKED` resolve a concorrência com o volume do sandbox.
- **Fastify + Zod.** Schemas `.strict()` em toda entrada: campo a mais é rejeitado, e isso fecha *mass assignment*.
- **Next.js App Router com páginas cliente.** O painel depende da sessão, e a web não fala com o banco diretamente.
