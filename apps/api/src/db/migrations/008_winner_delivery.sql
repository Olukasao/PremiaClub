-- Entrega do prêmio, marcada pelo painel do parceiro (Workspace / admin do site da Acessanet).
-- Tabela à parte: winners é imutável (triggers trg_winners_no_update/no_delete).
CREATE TABLE winner_deliveries (
  winner_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  delivered_at DATETIME(3) NOT NULL,
  note VARCHAR(200) NULL,
  FOREIGN KEY (winner_id) REFERENCES winners(id)
) ENGINE=InnoDB;
