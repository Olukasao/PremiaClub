-- Missões do parceiro (teste local da Acessanet, 11/12/2026): seguir no Instagram, avaliar no Google,
-- indicar amigo, quitar a conta. O catálogo fica do lado do parceiro; aqui só o registro por cliente,
-- uma linha por missão (UNIQUE), que é também a trava contra ganhar duas vezes.
ALTER TABLE tickets MODIFY source ENUM('partner_payment','sandbox_order','manual_grant','partner_mission') NOT NULL;

CREATE TABLE participant_missions (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  mission_key VARCHAR(64) CHARACTER SET ascii NOT NULL,   -- ex.: instagram-acessanet, indicacao:12345
  status ENUM('pending','done') NOT NULL DEFAULT 'pending',
  campaign_id CHAR(36) CHARACTER SET ascii NULL,
  tickets_granted INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  completed_at DATETIME(3) NULL,
  UNIQUE KEY uq_mission (tenant_id, participant_id, mission_key),
  KEY ix_mission_part (participant_id),
  FOREIGN KEY (participant_id) REFERENCES participants(id)
) ENGINE=InnoDB;
