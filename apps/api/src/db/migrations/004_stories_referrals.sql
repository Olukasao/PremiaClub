-- Ganhadores com depoimento e foto da entrega (só com autorização registrada) e "Indique um amigo".

CREATE TABLE winner_stories (
  winner_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  quote VARCHAR(400) NULL,                               -- depoimento curto, como a pessoa autorizou
  delivered_at DATE NULL,                                -- dia da entrega do prêmio
  photo MEDIUMBLOB NULL,                                 -- foto da entrega (JPEG/PNG/WebP, até 2 MB)
  photo_mime VARCHAR(20) CHARACTER SET ascii NULL,
  photo_token CHAR(16) CHARACTER SET ascii NULL,         -- endereço público da foto; não revela ids internos
  consent_at DATETIME(3) NOT NULL,                       -- sem autorização não existe linha aqui
  consent_note VARCHAR(200) NOT NULL,                    -- como a autorização foi obtida
  created_by CHAR(36) CHARACTER SET ascii NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_story_photo (photo_token),
  CONSTRAINT ck_story_mime CHECK (photo_mime IS NULL OR photo_mime IN ('image/jpeg','image/png','image/webp')),
  FOREIGN KEY (winner_id) REFERENCES winners(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE referral_codes (
  participant_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  code CHAR(8) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_referral_code (code),
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE referrals (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  tenant_id CHAR(36) CHARACTER SET ascii NOT NULL,       -- empresa onde o amigo virou cliente
  campaign_id CHAR(36) CHARACTER SET ascii NOT NULL,     -- campanha que recebe o número extra
  referrer_participant_id CHAR(36) CHARACTER SET ascii NOT NULL,
  referred_contract_ref VARCHAR(80) NOT NULL,            -- contrato novo do amigo (sem nome nem CPF)
  status ENUM('pending','confirmed','rejected') NOT NULL DEFAULT 'pending',
  ticket_id CHAR(36) CHARACTER SET ascii NULL,
  created_by CHAR(36) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_by CHAR(36) CHARACTER SET ascii NULL,
  decided_at DATETIME(3) NULL,
  UNIQUE KEY uq_referral_contract (tenant_id, referred_contract_ref),  -- um contrato novo vale uma indicação só
  KEY ix_referral_referrer (referrer_participant_id),
  FOREIGN KEY (referrer_participant_id) REFERENCES participants(id)
) ENGINE=InnoDB;
