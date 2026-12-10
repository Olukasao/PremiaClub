# Multiempresa

Cada empresa parceira é um *tenant*. Quase toda tabela de negócio tem `tenant_id`. Uma campanha tem uma empresa **dona** e pode ter empresas **aderentes** (`campaign_partners`, em campanhas coletivas).

## Regras

1. **A empresa nunca vem do cliente.** Nas rotas de painel, ela vem da sessão (`actor.tenantIds`). Nos eventos de parceiro, vem da chave de API. Um `tenantId` no corpo do webhook é recusado (422).
2. **Toda consulta com id é filtrada.** `tenantScope(actor, coluna)` gera o filtro SQL. `assertTenant(actor, id)` confere um id isolado. `loadCampaignFor` aceita dona ou aderente.
3. **Fora do escopo = 404.** Não se revela que o recurso existe.
4. **Participante só vê o próprio.** As rotas `/me/*` e de pedidos filtram pelo `participantId` da sessão, nunca por id vindo do cliente.
5. **Visão global** (`tenantIds = "ALL"`) só para o Super Admin. Só ela verifica a cadeia de auditoria inteira e vê alertas de segurança.
6. **Um papel por usuário.** Enquanto o papel não for guardado por empresa, a sessão de quem tem papéis diferentes em empresas diferentes é recusada (achado A3).

## Simulador de perfis

Só o dono do sistema (Super Admin) faz login de verdade nesta versão. Para ver o sistema como outra pessoa, o simulador (`POST /auth/simulate`) troca a **visão** da sessão para:

- PARTNER_ADMIN, PARTNER_MARKETING ou PARTNER_FINANCIAL de uma empresa;
- AUDITOR;
- PARTICIPANT.

O simulador:

- só funciona para quem é Super Admin de verdade (`realRole`);
- só reduz privilégio: na visão simulada, a autorização usa o papel simulado;
- aparece como um aviso no topo do painel ("Vendo como…").

Os testes também usam usuários reais com papel de parceiro (fixtures). Isso prova que um Partner Admin de verdade não consegue usar o simulador.

## Como isso é testado

- `apps/api/test/integration.test.ts`, seção "isolamento multi-tenant (IDOR/BOLA)": leitura, edição, listas, filtros, relatórios, exportação, chaves, apuração, Lab e mass assignment.
- `apps/api/test/redteam.test.ts`: exportação CSV de outra empresa, métricas e verificação da cadeia, papéis mistos.
- Lab → **Teste de isolamento**: cria uma sessão temporária de Partner Admin da empresa A e faz 16 sondagens contra recursos da empresa B, com CSRF válido, para que a resposta venha da autorização.

## Limitação

Não há Row-Level Security: o MariaDB não oferece, e o Postgres não estava disponível nesta máquina. O isolamento depende de a aplicação sempre usar os auxiliares acima. Por isso, toda rota nova precisa de um teste de isolamento.
