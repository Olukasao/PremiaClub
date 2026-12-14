-- Apuração pela Loteria Federal: concurso, data e os números do resultado usados na apuração.
-- Tabela à parte (draws não muda). Os números ficam aqui e também no relatório de verificação.
CREATE TABLE draw_federal (
  draw_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  contest INT NOT NULL,
  contest_date DATE NOT NULL,
  prize_numbers VARCHAR(80) CHARACTER SET ascii NOT NULL,  -- "12345,67890,..." (1º ao 5º prêmio)
  informed_by VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (draw_id) REFERENCES draws(id)
) ENGINE=InnoDB;
