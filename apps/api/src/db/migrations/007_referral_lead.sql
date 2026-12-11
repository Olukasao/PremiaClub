-- Indicação confirmada pelo painel do parceiro: guarda o protocolo do pedido de contratação que trouxe o amigo
-- (sem nome nem CPF), para o parceiro saber quais pedidos com código ainda faltam confirmar.
ALTER TABLE referrals ADD COLUMN lead_ref VARCHAR(40) CHARACTER SET ascii NULL, ADD UNIQUE KEY uq_referral_lead (tenant_id, lead_ref);
