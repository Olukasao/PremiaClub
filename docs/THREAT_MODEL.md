# Modelo de ameaças

Escopo: o sandbox local como está, e o que mudaria se um dia fosse publicado. Método: ativos → atores → ameaças (STRIDE) → defesas → risco residual.

## Ativos

1. **Integridade da apuração**: quem ganha, e a prova de que ninguém escolheu.
2. **Integridade dos bilhetes**: um número por direito, sem duplicata, sem emissão indevida.
3. **Isolamento entre empresas**: dados de clientes, faturas e campanhas de uma empresa nunca visíveis a outra.
4. **Dados pessoais**: no sandbox, sintéticos; o modelo é o mesmo para dados reais.
5. **Credenciais**: sessão do Super Admin, segredo TOTP, chaves HMAC de parceiro, chaves de cifra.
6. **Trilha de auditoria**: precisa detectar adulteração.

## Atores

| Ator | Capacidade suposta |
| --- | --- |
| Visitante sem login | Alcança a web local; no sandbox, só quem está nesta máquina |
| Participante | Sessão própria; quer mais bilhetes ou ver os de outra pessoa |
| Empresa parceira (admin, marketing, financeiro) | Sessão no escopo da própria empresa; quer ver ou afetar outra empresa |
| Auditor | Leitura ampla, sem escrita |
| Integração do parceiro | Chave HMAC; pode errar, repetir ou ter a chave vazada |
| Página maliciosa no navegador do dono | CSRF, DNS rebinding contra 127.0.0.1 |
| Processo local malicioso | Lê arquivos do usuário; fora do que o sandbox consegue conter |

## Ameaças e defesas

| STRIDE | Ameaça | Defesa | Evidência |
| --- | --- | --- | --- |
| Spoofing | Webhook forjado | HMAC sobre timestamp + corpo exato; só JSON; janela de 300 s; replay guard | testes de webhook; achado A7 |
| Spoofing | Sessão roubada | Cookie HttpOnly/Strict, guardado como hash, ligado ao User-Agent, ocioso em 30 min, rotação no MFA | testes de sessão |
| Spoofing | Força bruta de login/TOTP | `login_throttle`, limite por IP, mensagem genérica, TOTP com anti-reuso atômico | testes; achado A6 |
| Tampering | Admin escolhe vencedor | A rota não aceita parâmetro; CSPRNG; snapshot com hash conferido antes; gatilhos de imutabilidade | testes de apuração |
| Tampering | Bilhete alterado no banco | `trg_ticket_guard`; usuário da aplicação sem TRIGGER/DDL | teste de trigger; `SHOW GRANTS` |
| Tampering | Corpo do webhook alterado | Assinatura cobre o corpo exato | teste "corpo adulterado" |
| Tampering | Preço do checkout | O preço vem do servidor; schema strict recusa `totalCents` | teste de checkout |
| Repudiation | "Não fui eu" | Auditoria encadeada por HMAC, sempre em transação | achado A1, teste com 40 auditorias paralelas |
| Info disclosure | Empresa B vê A | `tenantScope`/`assertTenant`/`loadCampaignFor`; 404 fora do escopo | testes de isolamento; achados A4 e A5 |
| Info disclosure | Participante vê bilhete alheio | Filtro pelo participante da sessão | teste IDOR |
| Info disclosure | Vazamento em erro ou log | 500 genérico; logs removem cookie, CSRF, assinatura e chave; auditoria remove PII | testes; revisão |
| DoS | Rajada de eventos | Limite por IP e por chave; fila com dead letter | rajada do Lab |
| DoS | Esgotar a capacidade com estornos | O estorno devolve a capacidade | achado A2 |
| Elevation | Simulador vira Super Admin | Só o Super Admin real usa, e só para reduzir | teste com Partner Admin real |
| Elevation | Papéis mistos entre empresas | Sessão recusada | achado A3 |
| Elevation | DNS rebinding / CSRF | Host em lista fechada (421); CSRF por HMAC + Origin | testes |

## Riscos residuais (aceitos no sandbox, bloqueiam produção)

- CSP com `'unsafe-inline'` (e `'unsafe-eval'` no `next dev`).
- Cookie sem `Secure`, porque o sandbox roda em HTTP no loopback.
- Limite de taxa em memória e por IP: pela web, tudo chega como 127.0.0.1, então um atacante local consegue travar o login de todos por 15 minutos.
- O reset do Lab (`@pc_lab_reset`) apaga registros "imutáveis" com o usuário da aplicação.
- O segredo TOTP fica no mesmo arquivo da senha (`dev-login`).
- Sem RLS no banco.
- Processo malicioso no mesmo usuário do sistema lê `.env.local` e `.data/`. O sandbox não se defende disso.

Detalhes e o que fazer antes de publicar: [KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md) e [DEPLOYMENT_CHECKLIST](DEPLOYMENT_CHECKLIST.md).
