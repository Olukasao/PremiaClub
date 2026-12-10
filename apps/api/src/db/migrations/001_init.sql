-- PremiaClub — schema inicial (MariaDB 10.11, InnoDB, utf8mb4, horários em UTC)
-- UUIDs em CHAR(36) ASCII. Dinheiro em centavos (INT). Toda entidade de empresa tem tenant_id.

-- ===================== Identidade =====================
CREATE TABLE users (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret_enc VARCHAR(255) NULL,
  totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
  totp_last_step BIGINT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE roles (
  code VARCHAR(32) CHARACTER SET ascii PRIMARY KEY,
  description VARCHAR(200) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE permissions (
  code VARCHAR(64) CHARACTER SET ascii PRIMARY KEY,
  description VARCHAR(200) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
  role_code VARCHAR(32) CHARACTER SET ascii NOT NULL,
  permission_code VARCHAR(64) CHARACTER SET ascii NOT NULL,
  PRIMARY KEY (role_code, permission_code),
  FOREIGN KEY (role_code) REFERENCES roles(code),
  FOREIGN KEY (permission_code) REFERENCES permissions(code)
) ENGINE=InnoDB;

-- Papéis globais (só SUPER_ADMIN e AUDITOR global fazem sentido aqui)
CREATE TABLE user_roles (
  user_id CHAR(36) CHARACTER SET ascii NOT NULL,
  role_code VARCHAR(32) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, role_code),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_code) REFERENCES roles(code)
) ENGINE=InnoDB;

CREATE TABLE sessions (
  id CHAR(64) CHARACTER SET ascii PRIMARY KEY,          -- sha256(token); o token em si nunca é salvo
  user_id CHAR(36) CHARACTER SET ascii NOT NULL,
  csrf_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  mfa_verified TINYINT(1) NOT NULL DEFAULT 0,
  ua_hash CHAR(64) CHARACTER SET ascii NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  KEY ix_sessions_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE security_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(64) NOT NULL,
  severity ENUM('info','warning','high','critical') NOT NULL DEFAULT 'info',
  user_id CHAR(36) CHARACTER SET ascii NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  ip_hash CHAR(64) CHARACTER SET ascii NULL,
  detail JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_secev_kind (kind, created_at)
) ENGINE=InnoDB;

CREATE TABLE login_throttle (
  bucket CHAR(64) CHARACTER SET ascii PRIMARY KEY,      -- sha256(ip|email)
  attempts INT NOT NULL DEFAULT 0,
  window_start DATETIME(3) NOT NULL,
  blocked_until DATETIME(3) NULL
) ENGINE=InnoDB;

-- ===================== Multiempresa =====================
CREATE TABLE tenants (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  slug VARCHAR(64) CHARACTER SET ascii NOT NULL,
  trade_name VARCHAR(120) NOT NULL,
  legal_id_masked VARCHAR(32) NULL,
  brand_color CHAR(7) CHARACTER SET ascii NULL,
  logo_text VARCHAR(40) NULL,
  status ENUM('demo','active','suspended') NOT NULL DEFAULT 'demo',
  is_sandbox TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_tenants_slug (slug),
  CONSTRAINT ck_tenant_sandbox CHECK (is_sandbox = 1)
) ENGINE=InnoDB;

CREATE TABLE tenant_memberships (
  user_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  role_code VARCHAR(32) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, tenant_id, role_code),
  KEY ix_tm_tenant (tenant_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (role_code) REFERENCES roles(code)
) ENGINE=InnoDB;

CREATE TABLE tenant_settings (
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  setting_key VARCHAR(64) NOT NULL,
  value JSON NOT NULL,
  PRIMARY KEY (tenant_id, setting_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE partner_integrations (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  provider ENUM('mock_sgp','mock_sso','mock_payment','mock_notification') NOT NULL,
  status ENUM('enabled','disabled') NOT NULL DEFAULT 'enabled',
  config JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_pi (tenant_id, provider),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A chave de API identifica o tenant. O payload NUNCA decide o tenant.
CREATE TABLE partner_api_keys (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  key_prefix VARCHAR(16) CHARACTER SET ascii NOT NULL,
  key_hash CHAR(64) CHARACTER SET ascii NOT NULL,       -- sha256 da chave pública
  hmac_secret_enc VARCHAR(255) NOT NULL,                 -- segredo HMAC cifrado (AES-256-GCM)
  scopes JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  rotated_from CHAR(36) CHARACTER SET ascii NULL,
  revoked_at DATETIME(3) NULL,
  last_used_at DATETIME(3) NULL,
  UNIQUE KEY uq_pak_hash (key_hash),
  KEY ix_pak_tenant (tenant_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Participação =====================
CREATE TABLE participants (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  public_alias VARCHAR(60) NOT NULL,                     -- "Mariana S." — único dado exibível
  city VARCHAR(80) NULL,
  is_synthetic TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  anonymized_at DATETIME(3) NULL,
  CONSTRAINT ck_participant_synthetic CHECK (is_synthetic = 1)
) ENGINE=InnoDB;

-- Dados pessoais separados e cifrados. Busca por hash HMAC, nunca por CPF em claro.
CREATE TABLE participant_pii (
  participant_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  full_name_enc VARCHAR(400) NOT NULL,
  doc_enc VARCHAR(255) NOT NULL,
  doc_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  doc_masked VARCHAR(20) NOT NULL,
  email_enc VARCHAR(400) NULL,
  UNIQUE KEY uq_pii_doc (doc_hash),
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE participant_consents (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  purpose VARCHAR(64) NOT NULL,
  legal_basis ENUM('consent','contract','legal_obligation','legitimate_interest') NOT NULL,
  granted TINYINT(1) NOT NULL,
  version VARCHAR(16) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_pc_part (participant_id),
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE partner_customer_links (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  external_customer_id VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_pcl_ext (tenant_id, external_customer_id),
  KEY ix_pcl_part (participant_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Campanhas =====================
CREATE TABLE campaigns (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,       -- empresa responsável
  slug VARCHAR(80) CHARACTER SET ascii NOT NULL,
  title VARCHAR(140) NOT NULL,
  summary VARCHAR(400) NOT NULL,
  description TEXT NULL,
  kind ENUM('FREE_PROMO','LOYALTY','PARTNER_EXCLUSIVE','COLLECTIVE','INSTITUTIONAL','SEASONAL','SANDBOX_EXPERIMENT') NOT NULL,
  state ENUM('DRAFT','SANDBOX_TESTING','SCHEDULED','ACTIVE','PAUSED','CLOSED','SNAPSHOT_LOCKED','DRAWN','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
  visual_theme VARCHAR(32) NOT NULL DEFAULT 'champagne',
  hero_image VARCHAR(200) NULL,
  starts_at DATETIME(3) NULL,
  ends_at DATETIME(3) NULL,
  draw_at DATETIME(3) NULL,
  number_min INT NOT NULL DEFAULT 0,
  number_max INT NOT NULL DEFAULT 999999,
  max_tickets INT NOT NULL DEFAULT 100000,
  tickets_issued INT NOT NULL DEFAULT 0,
  winners_count INT NOT NULL DEFAULT 1,
  draw_method ENUM('CSPRNG_SNAPSHOT_V1','FEDERAL_LOTTERY_PENDING') NOT NULL DEFAULT 'CSPRNG_SNAPSHOT_V1',
  is_sandbox TINYINT(1) NOT NULL DEFAULT 1,
  version INT NOT NULL DEFAULT 1,
  created_by CHAR(36) CHARACTER SET ascii NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_campaign_slug (tenant_id, slug),
  KEY ix_campaign_state (state),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT ck_campaign_sandbox CHECK (is_sandbox = 1),
  CONSTRAINT ck_campaign_range CHECK (number_max > number_min AND number_min >= 0),
  CONSTRAINT ck_campaign_issued CHECK (tickets_issued <= max_tickets AND tickets_issued >= 0)
) ENGINE=InnoDB;

-- Empresas aderentes (campanhas coletivas). A responsável também aparece aqui com role 'owner'.
CREATE TABLE campaign_partners (
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  role ENUM('owner','participant') NOT NULL,
  can_issue TINYINT(1) NOT NULL DEFAULT 1,
  can_view_participants TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, tenant_id),
  KEY ix_cp_tenant (tenant_id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE campaign_prizes (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  position INT NOT NULL,
  name VARCHAR(140) NOT NULL,
  description VARCHAR(400) NULL,
  image VARCHAR(200) NULL,
  reference_value_cents INT NULL,
  UNIQUE KEY uq_prize_pos (campaign_id, position),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE campaign_rules (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,       -- regra pertence ao parceiro que emite
  rule_tag VARCHAR(32) CHARACTER SET ascii NOT NULL,
  source ENUM('partner_payment','sandbox_order','manual_grant') NOT NULL,
  config JSON NOT NULL,
  version INT NOT NULL DEFAULT 1,
  active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_rule (campaign_id, tenant_id, rule_tag),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE campaign_regulations (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  version INT NOT NULL,
  body MEDIUMTEXT NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii NOT NULL,
  created_by CHAR(36) CHARACTER SET ascii NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_reg (campaign_id, version),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE campaign_state_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  from_state VARCHAR(20) NOT NULL,
  to_state VARCHAR(20) NOT NULL,
  actor_id CHAR(36) CHARACTER SET ascii NULL,
  reason VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_cse (campaign_id, id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE campaign_media (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  media_asset_id CHAR(36) CHARACTER SET ascii NOT NULL,
  role ENUM('banner','gallery','prize') NOT NULL,
  position INT NOT NULL DEFAULT 0,
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE compliance_checks (
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  item VARCHAR(48) CHARACTER SET ascii NOT NULL,
  status ENUM('pending','ok','not_applicable','blocked') NOT NULL DEFAULT 'pending',
  note VARCHAR(400) NULL,
  updated_by CHAR(36) CHARACTER SET ascii NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (campaign_id, item),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Bilhetes =====================
CREATE TABLE tickets (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,       -- parceiro que originou
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  lucky_number INT NOT NULL,
  source ENUM('partner_payment','sandbox_order','manual_grant') NOT NULL,
  source_ref VARCHAR(80) NOT NULL,                       -- id do evento/pedido de origem
  source_key VARCHAR(200) CHARACTER SET ascii NOT NULL,  -- evento:campanha:regra:sequência (idempotência)
  external_contract_id VARCHAR(64) NULL,
  status ENUM('valid','cancelled') NOT NULL DEFAULT 'valid',
  verification_code CHAR(12) CHARACTER SET ascii NOT NULL,
  is_sandbox TINYINT(1) NOT NULL DEFAULT 1,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  cancelled_at DATETIME(3) NULL,
  UNIQUE KEY uq_ticket_number (campaign_id, lucky_number),
  UNIQUE KEY uq_ticket_source (source_key),
  UNIQUE KEY uq_ticket_verif (verification_code),
  KEY ix_ticket_part (participant_id, campaign_id),
  KEY ix_ticket_tenant (tenant_id, campaign_id),
  KEY ix_ticket_contract (campaign_id, external_contract_id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id),
  FOREIGN KEY (participant_id) REFERENCES participants(id),
  CONSTRAINT ck_ticket_sandbox CHECK (is_sandbox = 1)
) ENGINE=InnoDB;

CREATE TABLE ticket_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ticket_id CHAR(36) CHARACTER SET ascii NOT NULL,
  kind VARCHAR(32) NOT NULL,
  detail JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_te (ticket_id),
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Contadores por participante/contrato para limites (linha travada com FOR UPDATE)
CREATE TABLE ticket_allocations (
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  scope ENUM('participant','contract') NOT NULL,
  scope_ref VARCHAR(80) NOT NULL,
  issued INT NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, scope, scope_ref),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE eligibility_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  payment_event_id CHAR(36) CHARACTER SET ascii NOT NULL,
  participant_id CHAR(36) CHARACTER SET ascii NULL,
  decision ENUM('eligible','ineligible','limit_reached','campaign_closed','duplicate','reversed') NOT NULL,
  reason VARCHAR(200) NOT NULL,
  tickets_granted INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_elig (payment_event_id, campaign_id),
  KEY ix_elig_tenant (tenant_id, campaign_id, decision)
) ENGINE=InnoDB;

-- ===================== Financeiro (fictício) =====================
CREATE TABLE payment_events (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  external_event_id VARCHAR(64) NOT NULL,
  external_customer_id VARCHAR(64) NOT NULL,
  external_contract_id VARCHAR(64) NOT NULL,
  external_invoice_id VARCHAR(64) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL,
  due_date DATE NOT NULL,
  paid_at DATETIME(3) NULL,
  cleared_at DATETIME(3) NULL,
  amount_cents INT NOT NULL,
  amount_paid_cents INT NULL,
  payload_sha256 CHAR(64) CHARACTER SET ascii NOT NULL,
  processing ENUM('received','processed','failed','dead') NOT NULL DEFAULT 'received',
  attempts INT NOT NULL DEFAULT 0,
  is_sandbox TINYINT(1) NOT NULL DEFAULT 1,
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  processed_at DATETIME(3) NULL,
  UNIQUE KEY uq_pe_event (tenant_id, external_event_id),
  KEY ix_pe_invoice (tenant_id, external_invoice_id),
  KEY ix_pe_customer (tenant_id, external_customer_id, due_date),
  KEY ix_pe_proc (processing, received_at),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT ck_pe_sandbox CHECK (is_sandbox = 1)
) ENGINE=InnoDB;

-- Faturas fictícias geradas pelo Lab (MockSGPProvider) — nunca vêm do SGP real
CREATE TABLE sandbox_invoices (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  external_invoice_id VARCHAR(64) NOT NULL,
  external_customer_id VARCHAR(64) NOT NULL,
  external_contract_id VARCHAR(64) NOT NULL,
  plan_name VARCHAR(60) NOT NULL,
  due_date DATE NOT NULL,
  amount_cents INT NOT NULL,
  status ENUM('open','paid','partial','refunded','cancelled') NOT NULL DEFAULT 'open',
  paid_at DATETIME(3) NULL,
  UNIQUE KEY uq_si (tenant_id, external_invoice_id),
  KEY ix_si_due (tenant_id, due_date, status)
) ENGINE=InnoDB;

CREATE TABLE sandbox_orders (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  idempotency_key VARCHAR(80) CHARACTER SET ascii NOT NULL,
  quantity INT NOT NULL,
  unit_price_cents INT NOT NULL,                         -- definido pelo backend, nunca pelo cliente
  total_cents INT NOT NULL,
  status ENUM('pending','approved','declined','expired','refunded') NOT NULL DEFAULT 'pending',
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_order_idem (participant_id, idempotency_key),
  CONSTRAINT ck_order_total CHECK (total_cents = quantity * unit_price_cents AND quantity BETWEEN 1 AND 50)
) ENGINE=InnoDB;

CREATE TABLE sandbox_order_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_id CHAR(36) CHARACTER SET ascii NOT NULL,
  ticket_id CHAR(36) CHARACTER SET ascii NOT NULL,
  UNIQUE KEY uq_soi (ticket_id),
  FOREIGN KEY (order_id) REFERENCES sandbox_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE sandbox_transactions (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  order_id CHAR(36) CHARACTER SET ascii NOT NULL,
  kind ENUM('authorize','decline','expire','refund') NOT NULL,
  amount_cents INT NOT NULL,
  provider VARCHAR(32) NOT NULL DEFAULT 'MockPaymentProvider',
  provider_ref VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_st (order_id, kind),
  FOREIGN KEY (order_id) REFERENCES sandbox_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE sandbox_refunds (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  order_id CHAR(36) CHARACTER SET ascii NOT NULL,
  amount_cents INT NOT NULL,
  reason VARCHAR(200) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sr (order_id),
  FOREIGN KEY (order_id) REFERENCES sandbox_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ===================== Apuração =====================
CREATE TABLE draw_snapshots (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  entries_count INT NOT NULL,
  canonical_sha256 CHAR(64) CHARACTER SET ascii NOT NULL,
  algorithm_version VARCHAR(32) NOT NULL,
  created_by CHAR(36) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_snapshot_campaign (campaign_id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
) ENGINE=InnoDB;

CREATE TABLE draw_snapshot_entries (
  snapshot_id CHAR(36) CHARACTER SET ascii NOT NULL,
  ordinal INT NOT NULL,
  ticket_id CHAR(36) CHARACTER SET ascii NOT NULL,
  lucky_number INT NOT NULL,
  PRIMARY KEY (snapshot_id, ordinal),
  UNIQUE KEY uq_dse_ticket (snapshot_id, ticket_id),
  FOREIGN KEY (snapshot_id) REFERENCES draw_snapshots(id)
) ENGINE=InnoDB;

CREATE TABLE draws (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  snapshot_id CHAR(36) CHARACTER SET ascii NOT NULL,
  method VARCHAR(32) NOT NULL,
  status ENUM('completed') NOT NULL DEFAULT 'completed',
  executed_by CHAR(36) CHARACTER SET ascii NOT NULL,
  executed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_draw_campaign (campaign_id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id),
  FOREIGN KEY (snapshot_id) REFERENCES draw_snapshots(id)
) ENGINE=InnoDB;

CREATE TABLE draw_results (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  draw_id CHAR(36) CHARACTER SET ascii NOT NULL,
  position INT NOT NULL,
  snapshot_ordinal INT NOT NULL,
  ticket_id CHAR(36) CHARACTER SET ascii NOT NULL,
  lucky_number INT NOT NULL,
  random_bytes_hex CHAR(16) CHARACTER SET ascii NOT NULL,  -- bytes usados (registro)
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_dr_pos (draw_id, position),
  UNIQUE KEY uq_dr_ticket (draw_id, ticket_id),
  FOREIGN KEY (draw_id) REFERENCES draws(id)
) ENGINE=InnoDB;

CREATE TABLE winners (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  draw_result_id CHAR(36) CHARACTER SET ascii NOT NULL,
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  prize_id CHAR(36) CHARACTER SET ascii NULL,
  public_alias VARCHAR(60) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_winner_result (draw_result_id),
  FOREIGN KEY (draw_result_id) REFERENCES draw_results(id)
) ENGINE=InnoDB;

CREATE TABLE verification_records (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  draw_id CHAR(36) CHARACTER SET ascii NOT NULL,
  report JSON NOT NULL,
  report_sha256 CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_vr (draw_id),
  FOREIGN KEY (draw_id) REFERENCES draws(id)
) ENGINE=InnoDB;

-- ===================== Integrações =====================
CREATE TABLE webhook_endpoints (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  url VARCHAR(300) NOT NULL,                             -- só "mock://" é aceito nesta versão (anti-SSRF)
  secret_enc VARCHAR(255) NOT NULL,
  events JSON NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_we_tenant (tenant_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT ck_we_mock CHECK (url LIKE 'mock://%')
) ENGINE=InnoDB;

CREATE TABLE webhook_deliveries (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  endpoint_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  payload JSON NOT NULL,
  status ENUM('pending','delivered_mock','failed','dead') NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_wd_tenant (tenant_id, created_at),
  FOREIGN KEY (endpoint_id) REFERENCES webhook_endpoints(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE integration_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  direction ENUM('inbound','outbound') NOT NULL,
  kind VARCHAR(48) NOT NULL,
  outcome VARCHAR(32) NOT NULL,
  http_status INT NULL,
  detail JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_ie_tenant (tenant_id, created_at)
) ENGINE=InnoDB;

-- Fila de jobs no banco (sem Redis): SELECT ... FOR UPDATE SKIP LOCKED
CREATE TABLE integration_jobs (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  kind VARCHAR(48) NOT NULL,
  payload JSON NOT NULL,
  dedupe_key VARCHAR(160) CHARACTER SET ascii NULL,
  status ENUM('queued','running','done','failed','dead') NOT NULL DEFAULT 'queued',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  run_after DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  locked_by VARCHAR(64) NULL,
  locked_at DATETIME(3) NULL,
  last_error VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_job_dedupe (dedupe_key),
  KEY ix_job_pick (status, run_after)
) ENGINE=InnoDB;

CREATE TABLE dead_letter_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  job_id CHAR(36) CHARACTER SET ascii NOT NULL,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  kind VARCHAR(48) NOT NULL,
  payload JSON NOT NULL,
  error VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

-- Anti-replay de assinaturas HMAC (nonce visto)
CREATE TABLE replay_guard (
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  signature CHAR(64) CHARACTER SET ascii NOT NULL,
  seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, signature),
  KEY ix_rg_seen (seen_at)
) ENGINE=InnoDB;

-- ===================== Administração =====================
CREATE TABLE notifications (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  participant_id CHAR(36) CHARACTER SET ascii NULL,
  channel ENUM('inbox_mock','email_mock','whatsapp_mock','push_mock') NOT NULL,
  title VARCHAR(140) NOT NULL,
  body VARCHAR(600) NOT NULL,
  delivered_externally TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_notif_part (participant_id, created_at),
  CONSTRAINT ck_notif_never_external CHECK (delivered_externally = 0)
) ENGINE=InnoDB;

-- Trilha de auditoria encadeada (HMAC do registro anterior). Sem UPDATE; DELETE só no reset do Lab.
CREATE TABLE audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  actor_id CHAR(36) CHARACTER SET ascii NULL,
  actor_kind ENUM('user','integration','system','worker') NOT NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(48) NULL,
  target_id VARCHAR(64) NULL,
  detail JSON NULL,
  ip_hash CHAR(64) CHARACTER SET ascii NULL,
  prev_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  hash CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_audit_tenant (tenant_id, id),
  KEY ix_audit_action (action, id)
) ENGINE=InnoDB;

CREATE TABLE audit_chain_head (
  id TINYINT PRIMARY KEY,
  last_hash CHAR(64) CHARACTER SET ascii NOT NULL
) ENGINE=InnoDB;

CREATE TABLE feature_flags (
  flag VARCHAR(64) CHARACTER SET ascii PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  locked TINYINT(1) NOT NULL DEFAULT 1,
  description VARCHAR(200) NOT NULL,
  CONSTRAINT ck_ff_locked_off CHECK (locked = 0 OR enabled = 0)
) ENGINE=InnoDB;

CREATE TABLE system_settings (
  setting_key VARCHAR(64) CHARACTER SET ascii PRIMARY KEY,
  value JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE media_assets (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NULL,
  path VARCHAR(200) NOT NULL,
  mime VARCHAR(48) NOT NULL,
  bytes INT NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii NOT NULL,
  alt VARCHAR(200) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT ck_media_mime CHECK (mime IN ('image/webp','image/png','image/jpeg','image/svg+xml'))
) ENGINE=InnoDB;

CREATE TABLE content_pages (
  slug VARCHAR(64) CHARACTER SET ascii NOT NULL,
  status ENUM('draft','published_sandbox') NOT NULL,
  title VARCHAR(140) NOT NULL,
  body JSON NOT NULL,
  version INT NOT NULL DEFAULT 1,
  updated_by CHAR(36) CHARACTER SET ascii NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (slug, status)
) ENGINE=InnoDB;

-- ===================== Imutabilidade (camada de banco) =====================
-- UPDATE nunca. DELETE só quando a sessão do reset do Lab marca @pc_lab_reset = 1.
-- (Limitação documentada: quem tem o usuário da aplicação pode marcar a variável — é imutabilidade
--  em nível de aplicação, não prova criptográfica. Ver docs/KNOWN_LIMITATIONS.md.)
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs é somente-inclusão';
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs é somente-inclusão'; END IF; END;
CREATE TRIGGER trg_snap_no_update BEFORE UPDATE ON draw_snapshots FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'snapshot é imutável';
CREATE TRIGGER trg_snap_no_delete BEFORE DELETE ON draw_snapshots FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'snapshot é imutável'; END IF; END;
CREATE TRIGGER trg_snapent_no_update BEFORE UPDATE ON draw_snapshot_entries FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'snapshot é imutável';
CREATE TRIGGER trg_snapent_no_delete BEFORE DELETE ON draw_snapshot_entries FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'snapshot é imutável'; END IF; END;
CREATE TRIGGER trg_draws_no_update BEFORE UPDATE ON draws FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'apuração é imutável';
CREATE TRIGGER trg_draws_no_delete BEFORE DELETE ON draws FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'apuração é imutável'; END IF; END;
CREATE TRIGGER trg_results_no_update BEFORE UPDATE ON draw_results FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'resultado é imutável';
CREATE TRIGGER trg_results_no_delete BEFORE DELETE ON draw_results FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'resultado é imutável'; END IF; END;
CREATE TRIGGER trg_winners_no_update BEFORE UPDATE ON winners FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contemplado é imutável';
CREATE TRIGGER trg_winners_no_delete BEFORE DELETE ON winners FOR EACH ROW
  BEGIN IF COALESCE(@pc_lab_reset,0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contemplado é imutável'; END IF; END;
CREATE TRIGGER trg_vr_no_update BEFORE UPDATE ON verification_records FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'relatório de verificação é imutável';
-- Bilhete: número, campanha, dono e origem não mudam nunca; só status → cancelled.
CREATE TRIGGER trg_ticket_guard BEFORE UPDATE ON tickets FOR EACH ROW
  BEGIN
    IF NEW.lucky_number <> OLD.lucky_number OR NEW.campaign_id <> OLD.campaign_id
       OR NEW.participant_id <> OLD.participant_id OR NEW.source_key <> OLD.source_key
       OR NEW.tenant_id <> OLD.tenant_id OR (OLD.status = 'cancelled' AND NEW.status <> 'cancelled') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'bilhete: campo imutável';
    END IF;
  END;
