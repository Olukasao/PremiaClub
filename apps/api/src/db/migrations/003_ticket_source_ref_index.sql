-- Busca de bilhetes pela origem (estorno e dedupe por fatura). Sem isto, cada evento varreria os bilhetes da empresa.
ALTER TABLE tickets ADD KEY ix_ticket_source_ref (tenant_id, source_ref);
