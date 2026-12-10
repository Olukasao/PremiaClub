# Banco de dados

MariaDB 10.11, numa instância **privada** do projeto:

- dados em `.data/mariadb`, socket em `.data/mariadb.sock`;
- `--skip-networking`, então não há porta TCP;
- fuso do servidor em UTC e isolamento READ-COMMITTED;
- bancos `premiaclub` (sandbox) e `premiaclub_test` (testes).

## Usuários

| Usuário | Privilégios | Uso |
| --- | --- | --- |
| `pc_app` | SELECT, INSERT, UPDATE, DELETE nos dois bancos | API e worker. Sem DDL, sem TRIGGER, sem SUPER: não consegue desligar os gatilhos (conferido com `SHOW GRANTS`) |
| `pc_migrator` | ALL nos dois bancos | Só `npm run db:migrate` |
| usuário do sistema (`noc`) | administrador da instância via `unix_socket` | Criado pelo `mariadb-install-db`. Só alcançável por quem lê `.data/` (chmod 700) |

## Migrations

`apps/api/src/db/migrations/NNN_nome.sql`, aplicadas em ordem por `migrate.ts`, que guarda o sha256 de cada arquivo em `schema_migrations` e recusa se uma migration já aplicada mudar.

| Migration | Conteúdo |
| --- | --- |
| `001_init.sql` | 55 tabelas, CHECKs e gatilhos |
| `002_view_simulator.sql` | Colunas do simulador de perfis em `sessions` |
| `003_ticket_source_ref_index.sql` | Índice `tickets(tenant_id, source_ref)`, para estorno e dedupe por fatura |

## Tabelas, por domínio

- **Acesso**: `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `login_throttle`, `security_events`.
- **Empresas**: `tenants`, `tenant_memberships`, `tenant_settings`, `partner_integrations`, `partner_api_keys`.
- **Participantes**: `participants` (só apelido e cidade), `participant_pii` (nome e documento cifrados com AES-256-GCM, hash do documento, documento mascarado), `participant_consents`, `partner_customer_links`.
- **Campanhas**: `campaigns`, `campaign_partners`, `campaign_prizes`, `campaign_rules`, `campaign_regulations` (versionado, com sha256), `campaign_state_events`, `campaign_media`, `compliance_checks`.
- **Bilhetes**: `tickets`, `ticket_events`, `ticket_allocations`, `eligibility_events`.
- **Pagamentos (sandbox)**: `payment_events`, `sandbox_invoices`, `sandbox_orders`, `sandbox_order_items`, `sandbox_transactions`, `sandbox_refunds`.
- **Apuração**: `draw_snapshots`, `draw_snapshot_entries`, `draws`, `draw_results`, `winners`, `verification_records`.
- **Integração**: `webhook_endpoints`, `webhook_deliveries`, `integration_events`, `integration_jobs`, `dead_letter_events`, `replay_guard`.
- **Outros**: `notifications`, `audit_logs`, `audit_chain_head`, `feature_flags`, `system_settings`, `media_assets`, `content_pages`.

## Garantias no próprio banco

| Garantia | Como |
| --- | --- |
| Só existe dado de sandbox | CHECK `is_sandbox = 1` em tenants, campaigns, tickets e payment_events |
| Nada sai da máquina | CHECK `delivered_externally = 0` em notifications; CHECK `url LIKE 'mock://%'` em webhooks |
| Flags travadas não ligam | CHECK nas feature flags marcadas como travadas |
| Totais de pedido batem | CHECK de quantidade × preço = total |
| Número único por campanha | UNIQUE (campaign_id, lucky_number) |
| Emissão idempotente | UNIQUE (source_key) |
| Uma apuração por campanha | UNIQUE draws(campaign_id) |
| Capacidade | CHECK `tickets_issued` entre 0 e `max_tickets` |
| Imutabilidade | 14 gatilhos: audit_logs, draw_snapshots, draw_snapshot_entries, draws, draw_results, winners e verification_records não aceitam UPDATE, nem DELETE fora do reset do Lab; `trg_ticket_guard` impede mudar número, campanha, participante, origem e empresa de um bilhete |

O reset do Lab apaga dados marcando `@pc_lab_reset = 1` na conexão. Isso significa que a imutabilidade, contra quem tem o usuário da aplicação, é garantida pela aplicação, não só pelo banco (ver [KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md)).

## Dados pessoais

Só existem dados sintéticos. Mesmo assim, o modelo já separa o dado pessoal (`participant_pii`, cifrado) do restante, e a API oferece exportação e anonimização LGPD (`/participants/:id/export` e `/participants/:id/anonymize`).
