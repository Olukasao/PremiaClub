# API

Base: `http://127.0.0.1:4610/api/v1`. Pela web, o mesmo caminho em `http://127.0.0.1:4600/api/v1` (rewrite).

## Convenções

- **Sessão**: cookie `pc_sid` (HttpOnly, SameSite=Strict). Toda rota, exceto `health`, `auth/login` e a de eventos de parceiro, exige sessão com MFA verificado.
- **Navegador**: a sessão fica ligada ao User-Agent que fez login.
- **CSRF**: toda requisição que altera dado com sessão precisa do cabeçalho `x-csrf-token` (vem de `GET /auth/me`) e de um `Origin` de loopback, ou nenhum Origin.
- **Validação**: corpo e query passam por Zod `.strict()`. Campo desconhecido → 400.
- **Erros**: `{ "error": "<código>", "message": "<texto>" }`. Erro 500 nunca expõe stack ou SQL.
- **Outra empresa**: recurso de outra empresa responde **404**, para não revelar que existe.
- **Limite de taxa**: 300 requisições de rajada e 50/s por IP; login com 10 de rajada; parceiro com 600 de rajada e 200/s por chave. Acima disso, 429.
- **Host**: fora de `127.0.0.1`, `localhost` ou `[::1]`, responde 421.

## Permissões (RBAC)

| Permissão | Papéis |
| --- | --- |
| `platform.manage` | SUPER_ADMIN |
| `tenant.read`, `campaign.read`, `finance.read` | SUPER_ADMIN, PARTNER_ADMIN, PARTNER_MARKETING (exceto finance), PARTNER_FINANCIAL, AUDITOR |
| `campaign.draft` | SUPER_ADMIN, PARTNER_ADMIN, PARTNER_MARKETING |
| `campaign.transition`, `integration.manage` | SUPER_ADMIN, PARTNER_ADMIN |
| `participant.read`, `draw.read`, `export.run` | SUPER_ADMIN, PARTNER_ADMIN, AUDITOR |
| `ticket.read` | SUPER_ADMIN, PARTNER_ADMIN, PARTNER_FINANCIAL, AUDITOR |
| `audit.read` | SUPER_ADMIN, AUDITOR |
| `draw.execute`, `lab.use` | SUPER_ADMIN |

A tabela exata está em `packages/shared/src/index.ts` (`PERMISSIONS`). PARTICIPANT só acessa `/me/*` e `/sandbox/orders*`.

## Rotas

### Autenticação

| Método e rota | Descrição |
| --- | --- |
| `GET /health` | Estado do sandbox (`env`, `publicAccess: false`, `realPayments: false`) |
| `POST /auth/login` | `{email, password}`. Resposta genérica, sem revelar se o e-mail existe. Devolve `mfa: "enroll" \| "verify"` |
| `POST /auth/mfa/enroll/start`, `POST /auth/mfa/enroll/confirm`, `POST /auth/mfa/verify` | TOTP. A verificação rotaciona a sessão |
| `GET /auth/me` | Usuário, visão atual (papel, empresas, simulação) e token CSRF |
| `POST /auth/logout`, `POST /auth/sessions/revoke-all` | Encerrar a sessão atual ou todas |
| `POST /auth/simulate` | Só o Super Admin real. `{role, tenantId?, participantId?}`. Só reduz privilégio |

### Site público (sem login, só leitura)

Só `GET`. Mostram campanhas nos estados `SCHEDULED`, `ACTIVE`, `PAUSED`, `CLOSED`, `SNAPSHOT_LOCKED` e `DRAWN`; rascunho, teste do Lab e arquivada respondem 404. Nunca devolvem id de empresa, regra, bilhete, participante, documento ou e-mail.

| Método e rota | Descrição |
| --- | --- |
| `GET /public/campaigns` | Vitrine: título, resumo, estado, datas, números emitidos, empresa, prêmio principal |
| `GET /public/campaigns/:id` | Detalhe: prêmios, empresas, versões do regulamento (versão + SHA-256) e resultado, se já apurada |
| `GET /public/campaigns/:id/regulations/:version` | Texto do regulamento e hash |
| `GET /public/draws` | Calendário de apurações e sorteios realizados, com hash do snapshot e do relatório |
| `GET /public/winners` | Ganhadores: número, apelido, cidade, prêmio, campanha, data (até 100) |
| `GET /public/shop` | Loja de bilhetes (demonstração): campanhas `SANDBOX_EXPERIMENT` abertas, preço unitário do servidor e máximo por pedido |
| `GET /public/tickets/check?code=` | Confira seu número: pelo código de verificação (12 caracteres). Sem login; nunca devolve dados do participante. Limite próprio: 30 seguidas, depois 1 a cada 2 s |
| `GET /public/draws/:campaignId/proof` | Prova do sorteio: lista travada (só os números, na ordem) e os bytes de cada prêmio, para o navegador refazer a conta |
| `GET /public/winner-stories` | Depoimentos e fotos de entrega autorizados (por campanha e posição) |
| `GET /public/winner-photos/:token` | Foto da entrega (JPEG/PNG/WebP conferido pelos primeiros bytes) |
| `GET /public/stats` | Contagens gerais (campanhas abertas, apuradas, ganhadores, empresas) |
| `GET /public/content/:slug` | Página do CMS só se publicada; senão `{ page: null }` e o site usa o texto padrão |

### Empresas, participantes e bilhetes

| Método e rota | Descrição |
| --- | --- |
| `GET /tenants`, `POST /tenants` | Listar (com escopo) e criar (platform.manage) |
| `POST /tenants/:id/api-keys`, `POST /api-keys/:id/revoke` | Chave de parceiro (o segredo aparece uma vez) e revogação. `rotateFrom` rotaciona |
| `POST /tenants/:id/webhooks` | Só URL `mock://` |
| `GET /participants` | Lista paginada, com escopo |
| `GET /participants/:id/export`, `POST /participants/:id/anonymize` | LGPD |
| `GET /tickets` | Filtros por campanha, status e número |
| `GET /exports/tickets.csv?campaignId=` | CSV com proteção contra fórmula. Exige ser dona ou aderente da campanha |
| `GET /search?q=` | Campanhas, empresas e bilhetes, com escopo |

### Campanhas e apuração

| Método e rota | Descrição |
| --- | --- |
| `GET /campaigns`, `POST /campaigns`, `GET /campaigns/:id`, `PATCH /campaigns/:id` | CRUD de rascunho. O PATCH não aceita estado, empresa ou contadores |
| `POST /campaigns/:id/prizes`, `/rules`, `/partners`, `/regulations` | Prêmios, regras por empresa, aderentes, regulamento versionado |
| `GET /campaigns/:id/regulations/:version` | Texto e sha256 |
| `POST /campaigns/:id/compliance` | Marca itens do checklist. `productionAllowed` é sempre `false` |
| `POST /campaigns/:id/transition` | `{to, reason}` pela máquina de estados. SNAPSHOT_LOCKED e DRAWN não entram por aqui |
| `POST /campaigns/:id/snapshot` | Congela os bilhetes válidos (campanha CLOSED) |
| `POST /campaigns/:id/draw` | Corpo vazio, sem parâmetros. Apura uma única vez |
| `GET /campaigns/:id/draw` | Relatório de verificação e o sha256 dele |
| `GET /draws`, `GET /prizes` | Listas |

### Relatórios, auditoria e operação

| Método e rota | Descrição |
| --- | --- |
| `GET /reports/overview` | Indicadores com escopo da visão atual |
| `GET /reports/partner/:id` | Pontualidade por mês, bilhetes e eventos de integração da empresa |
| `GET /finance/events` | Eventos de pagamento sintéticos |
| `GET /audit`, `GET /audit/verify` | Trilha (com escopo) e verificação da cadeia inteira (só quem vê todas as empresas) |
| `GET /security/events` | Alertas (só visão global) |
| `GET /integrations`, `GET /notifications` | Provedores mock, filas e avisos simulados |
| `GET /content`, `PUT /content/:slug` | CMS das páginas públicas |

### Participante e checkout fictício

| Método e rota | Descrição |
| --- | --- |
| `GET /me/overview`, `GET /me/tickets`, `GET /me/tickets/:id` | Sempre filtrado pelo participante da sessão |
| `GET /sandbox/orders`, `POST /sandbox/orders` | `{campaignId, quantity (1–50), idempotencyKey}`. O preço vem do servidor |
| `POST /sandbox/orders/:id/pay` | `{scenario: "approve" \| "decline" \| "expire"}` (MockPaymentProvider) |
| `POST /sandbox/orders/:id/refund` | Estorno fictício: cancela os bilhetes e devolve a capacidade |

### Lab (só Super Admin)

`GET /lab/status` e `POST` em:

- `/lab/scenario`, `/lab/customers`;
- `/lab/payments/simulate`, `/lab/payments/burst`;
- `/lab/integration-attacks`, `/lab/isolation-test`;
- `/lab/clock`, `/lab/campaigns/:id/close`, `/lab/campaigns/demo-draw`;
- `/lab/jobs/retry-dead`;
- `/lab/reset` (exige `{confirm: "RESETAR SANDBOX"}`).

## Evento de pagamento de parceiro

`POST /integrations/partners/payment-events`

Cabeçalhos:

| Cabeçalho | Valor |
| --- | --- |
| `Content-Type` | `application/json` (qualquer outro → 415) |
| `x-pc-key` | `pk_sbx_…` (identifica a empresa) |
| `x-pc-timestamp` | Unix em segundos (janela de ±300 s) |
| `x-pc-signature` | `hex(HMAC-SHA256(segredo, timestamp + "." + corpo_exato))` |

Corpo (`PaymentEventSchema`, strict; `tenantId` no corpo é recusado):

```json
{
  "eventId": "evt_123", "eventType": "invoice.paid",
  "externalCustomerId": "cust_1", "externalContractId": "ctr_1", "externalInvoiceId": "inv_1",
  "dueDate": "2027-01-10", "paidAt": "2027-01-09T10:00:00-03:00",
  "amountInCents": 12990, "amountPaidInCents": 12990, "status": "paid"
}
```

Respostas:

| Status | Quando |
| --- | --- |
| 202 | `{id, duplicate}`, processamento assíncrono |
| 401 | Assinatura, chave, escopo ou horário inválidos |
| 409 | Replay, ou mesmo `eventId` com conteúdo diferente |
| 415 | Content-Type diferente de JSON |
| 422 | Schema inválido |
| 429 | Limite de taxa |

`eventType` aceita `invoice.paid`, `invoice.refunded`, `invoice.cancelled` e `invoice.renegotiated`.


## Ganhadores e indicações (painel e carteira)

| Rota | Quem | O que faz |
|---|---|---|
| `GET /winners` | `winner.story` (Super Admin) | Ganhadores com o registro de entrega |
| `PUT /winners/:id/story` | `winner.story` | Salva depoimento, dia e foto (até 2 MB). Exige `consent: true` e como a autorização foi dada |
| `DELETE /winners/:id/story` | `winner.story` | Tira o registro do site |
| `GET /me/referral` | participante | Código de indicação (criado na primeira vez) e o andamento das indicações |
| `GET /referrals`, `POST /referrals` | `referral.manage` (Super Admin) | Lista e registra indicação: código + contrato novo + campanha aberta. Um contrato vale uma vez; não vale contrato de quem indicou |
| `POST /referrals/:id/decide` | `referral.manage` | `confirm` emite 1 número pelo motor de emissão (até 5 por pessoa por campanha); `reject` recusa |
