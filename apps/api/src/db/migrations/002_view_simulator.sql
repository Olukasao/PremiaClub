-- Simulador privado de perfis: o Super Admin "vê como" outro papel/empresa/participante.
-- Só REDUZ privilégios (todo papel ⊂ SUPER_ADMIN). Nunca cria acesso para terceiros.
ALTER TABLE sessions
  ADD COLUMN sim_role VARCHAR(32) CHARACTER SET ascii NULL,
  ADD COLUMN sim_tenant_id CHAR(36) CHARACTER SET ascii NULL,
  ADD COLUMN sim_participant_id CHAR(36) CHARACTER SET ascii NULL;
