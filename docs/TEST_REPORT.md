# Relatório de testes

Rodado em 10/12/2026, nesta máquina. Cada número abaixo saiu de uma execução real. Os comandos estão ao lado para repetir.

## Resumo

| Suíte | Resultado | Comando |
| --- | --- | --- |
| Typecheck (shared, api, web) | OK | `npm run typecheck` |
| API: unidade | 27/27 | `npm run test` |
| API: integração e segurança | 45/45 | `npm run test` |
| API: regressão da revisão red team | 9/9 | `npm run test` |
| API: site público | 5/5 | `npm run test` |
| **API total** | **86/86** | `npm run test` (~69 s) |
| Travas do sandbox | OK (e o guard detecta violações plantadas de propósito) | `npm run guard` |
| Fluxo clicado: checkout fictício | 3/3 verificações | `node tests/e2e/flows.mjs checkout` |
| Fluxo clicado: Live | 1/1 (os números do quadro final são os do relatório registrado) | `node tests/e2e/flows.mjs live <id>` |
| Responsivo: 26 páginas × 7 larguras | **182/182** sem vazamento nem erro de console | `node tests/e2e/responsive.mjs` |
| Responsivo sem login: início, rifas, sorteios, ganhadores, sobre, documento, campanha × 7 larguras | **49/49** | `ANON=1 node tests/e2e/responsive.mjs <rotas>` |
| Build de produção da web | OK (25 rotas) | `PC_DIST_DIR=.next-prod npx next build` |

## API (vitest, banco `premiaclub_test`)

**Unidade** (`test/unit.test.ts`):

- elegibilidade nas 3 janelas de pagamento, parcial, renegociado, data de compensação, bônus de sequência e fuso America/Sao_Paulo;
- índice uniforme da apuração (qui-quadrado em 60 mil sorteios);
- forma canônica do snapshot;
- TOTP (RFC 6238 e anti-reuso);
- cifra AES-GCM;
- máquina de estados;
- configuração que recusa flags reais e host externo;
- schemas strict.

**Integração** (`test/integration.test.ts`):

- *Webhook*: assinado → 202; assinatura inválida, corpo adulterado, horário fora da janela, replay, `tenantId` no corpo, mesmo `eventId` com conteúdo diferente e chave revogada → recusados com o código certo.
- *Concorrência*:
  - o mesmo evento em 20 workers gera exatamente 1 bilhete;
  - 1.000 eventos × 3 em paralelo, sem nenhum número ou origem duplicados;
  - `max_tickets` e o limite por participante não são ultrapassados em corrida.
- *Regras*: campanha encerrada não emite; parceiro fora da campanha → 404; atraso → inelegível; estorno cancela, e estorno depois do snapshot é bloqueado com alerta; trigger impede mudar o número.
- *Apuração*: sem snapshot não apura; snapshot + apuração única com 3 contemplados distintos; nenhum parâmetro de vencedor; imutabilidade; snapshot adulterado bloqueia.
- *Sessão*: login exigido; sem MFA não acessa; CSRF e Origin; cookie em outro navegador; resposta igual para e-mail inexistente e senha errada; força bruta bloqueada; Host externo → 421.
- *Isolamento*: leitura e edição cruzadas → 404; listas, filtros, relatórios, exportação e chaves invisíveis; Partner Admin sem apuração, Lab ou auditoria global; Partner Admin real não usa o simulador; Marketing cria rascunho mas não muda estado; mass assignment recusado; participante não vê bilhete alheio.
- *Checkout fictício*: o preço vem do servidor; aprovar emite; pagar de novo não emite de novo; estorno cancela; recusado ou expirado não emite; pedido alheio → 404.
- *Banco e auditoria*: o banco recusa dado não-sandbox e notificação externa; webhook com URL real recusado; usuário da aplicação sem DDL; cadeia de auditoria íntegra e sem UPDATE; auditoria sem segredo nem dado pessoal.

**Site público** (`test/public.test.ts`): abre sem sessão; rascunho e campanha de teste não aparecem na lista e dão 404 no detalhe e no regulamento; nenhuma resposta traz id de empresa, regra, participante, e-mail ou documento; página de CMS em rascunho não sai; `POST` recusado.

**Regressão red team** (`test/redteam.test.ts`): achados A1 a A10 (detalhes em [SECURITY_REVIEW](SECURITY_REVIEW.md)). O teste de A1 foi conferido nos dois sentidos: com a correção desligada ele **falha**, e com ela passa.

## Revisão visual (Playwright, Chromium local)

Duas passadas, como pede a especificação:

1. **Primeira passada**: encontrou problemas reais, todos corrigidos.
   - Barra do painel estourando no celular (grade com `1fr`).
   - Editor de campanha e CMS com a coluna lateral fixa no celular.
   - Tabela de participantes vazando: um `sr-only` escapava do recorte.
   - Seletor do portal do parceiro largo demais.
   - Erro de hidratação na home (datas dos bilhetes de exemplo dependiam do relógio).
   - Tema claro não aplicado (o efeito de gravação rodava antes do de leitura no modo estrito do React).
   - Live com o bilhete por cima do título e a logo colada na faixa sandbox.
   - Carteira com os números escondidos atrás de "•••" e um botão de revelar; agora aparecem direto, e os bilhetes cancelados ficam agrupados.
   - Botões com status em inglês ("approved").
2. **Segunda passada** (depois das correções, com 26 páginas, inclusive as que não estavam na primeira):
   - 173/175 na primeira execução. Ela achou mais dois problemas em 1024 px, na coluna estreita ao lado do menu: os seletores do ComplianceGate na página de campanha e os nomes das feature flags em Segurança, que não quebravam. A classe `.kv` também passou a encolher.
   - Depois de corrigir, as páginas afetadas e a carteira foram medidas de novo: **182/182**.

Larguras: 360, 390, 768, 1024, 1440, 1920 e 2560 px. O roteiro mede elemento a elemento se algo passa da borda direita sem estar num contêiner com rolagem, e coleta erros de console e respostas HTTP ≥ 400.

Também conferidos à parte:

- tema claro do painel (`tests/e2e/light.mjs`);
- `?no3d` (bilhete estático);
- 3D forçado com `?force3d`;
- Live sem WebGL;
- estados vazios (carteira sem bilhetes, portal sem eventos);
- modal de histórico do bilhete.

## O que não foi testado

- Login real com senha + TOTP de ponta a ponta no navegador (os testes criam a sessão direto no banco; o fluxo foi usado manualmente pelo `dev-login`).
- Navegadores além do Chromium (Firefox, Safari) e aparelhos físicos.
- Leitor de tela real. A estrutura semântica (roles, `aria-*`, foco visível) foi revisada no código, mas não testada com NVDA ou VoiceOver.
- Instalação do zero do `setup.sh`: só o caminho idempotente foi rodado.
