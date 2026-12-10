# Revisão de segurança

## Como foi feita

- **Autor**: um agente revisor independente, separado do que construiu o projeto. Fez a revisão em 10/12/2026, em modo somente leitura no código, com sondagens na API local (127.0.0.1) usando a sessão de desenvolvimento e o simulador de perfis.
- **Fora do escopo**: o revisor não parou processos, não usou rede externa e não leu `.env.local` nem o segredo TOTP.
- **Cobertura**: isolamento entre empresas, IDOR, sessão, MFA, CSRF, webhook HMAC, integridade da apuração, emissão e checkout, injeção (SQL, XSS, CSV, redirect), cabeçalhos, garantias do sandbox e segredos no histórico do git.
- **Correções**: feitas pelo construtor, cada uma com teste de regressão em `apps/api/test/redteam.test.ts`.

## Resultado

Nenhum achado **Crítico** ou **Alto**: 3 Médios, 8 Baixos e alguns Info. Todos os Médios e Baixos foram corrigidos, com uma exceção: A11, uma regra de negócio, ficou como limitação documentada.

| ID | Sev. | Achado | Correção | Teste |
| --- | --- | --- | --- | --- |
| A1 | Média | `audit()` chamada no Pool, fora de transação: o `FOR UPDATE` soltava a trava no fim do SELECT e auditorias simultâneas bifurcavam a cadeia, gerando falso alarme de adulteração | `audit()` abre transação própria quando recebe o Pool (`lib/audit.ts`) | 40 auditorias em paralelo mantêm a cadeia íntegra. **Conferido**: com a correção desligada, o teste falha |
| A2 | Média | Estorno não devolvia `tickets_issued`: ciclos de compra e estorno esgotavam `max_tickets` | `cancelBySource` decrementa a capacidade (`issuance.ts`) | 4 ciclos de compra de 3 bilhetes e estorno numa campanha de capacidade 3 |
| A3 | Média (latente) | Usuário com papéis diferentes em empresas diferentes recebia um papel só, imprevisível, para todas | Sessão recusada enquanto não existir papel por empresa (`auth.ts`) | Usuário PARTNER_ADMIN em A e PARTNER_FINANCIAL em B → 401 |
| A4 | Baixa | Exportação CSV de campanha de outra empresa: 200 vazio (revelava que existe) e auditoria registrada na empresa alheia | `loadCampaignFor` antes de exportar → 404 | 404 e nenhum registro de auditoria |
| A5 | Baixa | Contagem global de jobs e da cadeia de auditoria visível a perfis de uma empresa só | Jobs e alertas com `tenantScope`; `audit/verify` só na visão global | Auditor de uma empresa → 403; jobs só da empresa |
| A6 | Baixa | Dois envios simultâneos do mesmo código TOTP passavam | UPDATE condicional em `totp_last_step` com `affectedRows === 1` | Revisão de código (o login real com TOTP não roda nos testes) |
| A7 | Baixa | Com `Content-Type: text/plain` a assinatura não cobria o corpo | 415 para não-JSON; falha se não houver corpo bruto | `text/plain` → 415 |
| A8 | Baixa | O teste de isolamento do Lab mandava CSRF inválido, então as sondas que alteram dados paravam no CSRF e não provavam a autorização | CSRF válido da sessão temporária; o código de erro entra no resultado | Nenhuma sonda termina em `csrf`; nenhum vazamento |
| A9 | Baixa | Bilhetes emitidos em SANDBOX_TESTING seguiam para a apuração real | Ao sair de SANDBOX_TESTING, os bilhetes válidos são cancelados e a contagem zerada | Bilhete de teste cancelado ao voltar para DRAFT |
| A10 | Baixa | Dois `invoice.paid` com ids diferentes para a mesma fatura emitiam duas vezes; estorno antes do pagamento não impedia a emissão | Uma emissão por fatura; fatura estornada ou cancelada não emite (+ índice `tickets(tenant_id, source_ref)`) | Dois pagamentos → 1 bilhete; estorno antes → 0 |
| A11 | Baixa | Empresa aderente define a própria regra de emissão em campanha coletiva de outra empresa, sem aprovação da dona | **Não corrigido**: só é possível em DRAFT/SANDBOX_TESTING e aderentes só entram pelo Super Admin. Precisa de fluxo de aprovação antes de produção | — |

### Info (registrados, sem correção nesta rodada)

- Host vazio é aceito. Navegadores sempre mandam Host, então a proteção contra DNS rebinding continua valendo.
- O simulador aceita ids de empresa ou participante que não existem, e não marca na auditoria que a ação foi feita sob simulação.
- `PATCH maxTickets` menor que o já emitido gera 500 genérico (CHECK do banco) em vez de 409.
- O bloqueio de login é por IP e, pela web, todo mundo é 127.0.0.1.
- O segredo TOTP fica no mesmo arquivo da senha (`dev-login`).
- `replay_guard` cresce sem limpeza. Só seria preciso guardar 300 s.
- Requisição não autenticada ao webhook grava em `integration_events`.
- "Encerrar todas as sessões" exige `platform.manage`, e não existe troca de senha.
- Faltam gatilhos contra DELETE em `verification_records` e `tickets`.
- `heroImage` aceita `//host/x.png`, mas o CSP `img-src 'self'` bloqueia.
- O CSP tem `'unsafe-inline'`; nenhum ponto de XSS foi encontrado.

### Suspeita verificada depois

O revisor não conferiu se o usuário da aplicação poderia desligar os gatilhos. Conferido com `SHOW GRANTS`: o `pc_app` tem só SELECT, INSERT, UPDATE e DELETE. **Descartada.**

## O que foi testado e passou (pelo revisor, com requisições)

- **Isolamento**: Partner Admin da empresa A contra campanha, regulamento, apuração, bilhetes, participantes e relatório da empresa B → 404. PATCH em campanha coletiva onde é só aderente → 404. Auditoria, alertas, Lab e notificações → 403.
- **IDOR do participante**: ler bilhete, pagar ou estornar pedido de outra pessoa → 404.
- **Checkout**: preço no corpo → 400; quantidade 51 → 400; pagamento duplo em paralelo → 1 emissão; estorno duplo → 200 e 409.
- **Sessão e CSRF**: sem token → 403; Origin estranho ou `null` → 403; outro User-Agent → sem sessão.
- **Host** estranho → 421, na API e na web.
- **Webhook**: válido → 202; replay → 409; corpo adulterado → 401; 301 s atrás → 401; `tenantId` no corpo → 422; mesmo `eventId` com conteúdo diferente → 409; chave revogada → 401.
- **Apuração**: parâmetro de vencedor → 400; segunda apuração ou segundo snapshot → 409; transição manual para DRAWN → 409; Partner Admin → 403.
- **Injeção**: todo `${}` em SQL gera placeholders ou listas fixas; LIKE escapado; sem múltiplos comandos; sem `dangerouslySetInnerHTML`; redirect fixo; CSV protegido.
- **Sandbox**: a API não tem cliente HTTP nem SMTP; CHECKs de sandbox; banco sem rede.
- **Segredos no git**: nenhum.

## Validação depois das correções

- `npm run test`: **81/81** (27 de unidade, 45 de integração e 9 de regressão desta revisão).
- `npm run guard`: travas conferidas.
- A API e o worker foram reiniciados com as correções. `GET /audit/verify` continua íntegro.

## Superfície pública adicionada depois (10/12)

O site passou a abrir sem login (início, rifas, sorteios, ganhadores, sobre). O que mudou na superfície:

- Rotas novas `GET /api/v1/public/*` (módulo `public.ts`), só leitura, sem `requirePerm`. Os estados visíveis vêm de uma lista fixa no código; rascunho e campanha de teste do Lab dão 404. As respostas são montadas campo a campo (nada de `SELECT *` devolvido inteiro), sem id de empresa, regra, bilhete, participante, documento ou e-mail.
- Ganhadores públicos saem do relatório da apuração, que já guarda só apelido e cidade.
- `proxy.ts` agora protege só `/admin`, `/carteira`, `/parceiro`, `/live` e `/central-preview`. Continua devolvendo 421 para Host fora de loopback, e os servidores continuam escutando só em 127.0.0.1: "público" aqui quer dizer "sem login dentro desta máquina", não exposto na rede.
- Coberto por `apps/api/test/public.test.ts` (5 testes).

## Rede do escritório (10/12)

Autorizado pelo dono só para a rede interna e só para o site público. `premiaclub-web-lan` escuta em 192.168.1.133:4600 com `PC_LAN_MODE=1`. Nesse modo o `proxy.ts`, independentemente do Host:

- entrega só as páginas públicas; `/entrar`, `/admin`, `/carteira`, `/parceiro`, `/live` e `/central-preview` redirecionam para o início;
- deixa passar só `GET /api/v1/public/*`; login, `/auth/me` e qualquer outra rota da API dão 404; métodos de escrita nas páginas dão 405;
- recusa Host que não seja o IP da rede ou loopback (421).

A API (127.0.0.1:4610) e o banco (socket) não escutam na rede. O `npm run guard` falha se algum processo do pm2 escutar fora de 127.0.0.1 sem `PC_LAN_MODE=1`, se não for IP de rede interna ou se for API, worker ou banco (testado nos dois sentidos).

Conferido com requisições pela 192.168.1.133: páginas públicas 200; login e painel 307 para o início; `/api/v1/auth/me`, `/api/v1/campaigns` e `POST /auth/login` 404; Host falso 421.

**Pendente:** confirmar que o roteador não encaminha a porta 4600 da internet para esta máquina. Se encaminhar, o site público ficaria visível fora do escritório.
