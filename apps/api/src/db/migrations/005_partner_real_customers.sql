-- Teste local com clientes reais da Acessanet (autorizado pelo dono em 11/12/2026).
-- O participante real NÃO guarda nome nem CPF: só o vínculo com o id externo
-- (HMAC do documento, calculado do lado da Acessanet) em partner_customer_links.
-- is_synthetic = 0 marca esses participantes; os bilhetes continuam is_sandbox = 1.
ALTER TABLE participants DROP CONSTRAINT ck_participant_synthetic;
