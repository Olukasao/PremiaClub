# PremiaClub

> Grandes possibilidades começam com uma oportunidade.

SaaS multiempresa de prêmios, recompensas, fidelidade e campanhas promocionais. Nesta versão a Acessanet é a primeira parceira **de demonstração**: clientes que pagam a fatura em dia recebem números da sorte.

**Esta é uma versão sandbox privada.** Tudo roda só nesta máquina, em `127.0.0.1`. Não existe pagamento real, cliente real, envio real de e-mail/WhatsApp/push nem integração com o SGP. Todos os dados são sintéticos. Veja [SECURITY.md](SECURITY.md) antes de qualquer ideia de publicar.

## O que tem aqui

| Área | Endereço local | O que faz |
| --- | --- | --- |
| Site público (sem login) | http://127.0.0.1:4600/ | Início com bilhete 3D (estático quando não há GPU ou com `?no3d`), **Rifas** (`/rifas`), **Sorteios** (`/sorteios`), **Ganhadores** (`/ganhadores`), **Sobre** (`/sobre`), página de cada campanha e documentos. Botão **Entrar** no topo |
| Painel (Super Admin) | /admin | Visão geral, empresas, campanhas (editor em 10 etapas), participantes, bilhetes, prêmios, apurações, financeiro, integrações, webhooks, notificações, conteúdo, segurança, auditoria, configurações |
| Sandbox Lab | /admin/lab | Cenário com 8.000 clientes sintéticos, pagamentos simulados, rajadas concorrentes, ataques de integração, teste de isolamento, relógio virtual, reset |
| Área do participante | /carteira | Carteira de bilhetes, campanhas, histórico, avisos e o checkout fictício (precisa do simulador em "Participante") |
| Portal do parceiro | /parceiro | Pontualidade por mês, antes/depois da campanha, campanhas e eventos de integração |
| PremiaClub Live | /live/{campanhaId} | Apresentação em tela cheia de uma apuração **já registrada** (não sorteia nada) |
| Prévia da Central | /central-preview | Componente que um dia poderia ir para a Central do Assinante, só como prévia local |

## Como rodar

Pré-requisitos já presentes nesta máquina: Node 24, MariaDB 10.11 (binário local, sem serviço), Chromium do Playwright.

```bash
./scripts/setup.sh          # uma vez: .env.local, banco privado, usuários, migrations (idempotente)
npm run admin:create        # uma vez: Super Admin (senha inicial em .data/admin-initial.txt, chmod 600)
./scripts/dev.sh start      # API :4610, worker e web :4600 (todos em 127.0.0.1)
./scripts/dev.sh status     # ver se estão no ar
./scripts/dev.sh stop       # parar (por PID; nunca por padrão de nome)
```

### Rede do escritório

Quem está na rede interna abre **http://192.168.1.133:4600** e vê só o site público: Início, Rifas, Sorteios, Ganhadores, Sobre, campanhas e documentos. Esse endereço é servido por um processo à parte (`premiaclub-web-lan`, modo `PC_LAN_MODE=1`) que não tem login, painel, carteira nem escrita, e só consulta `GET /api/v1/public/*`. Login e painel continuam só em http://127.0.0.1:4600, nesta máquina. A API e o banco não escutam na rede. Exceção autorizada pelo dono em 10/12/2026 só para a rede interna: nada de internet, túnel ou domínio.

### No pm2 (como está agora)

O PremiaClub fica no pm2 em 5 processos: `premiaclub-db` (banco só por socket), `premiaclub-api`, `premiaclub-worker`, `premiaclub-web` (modo produção, 127.0.0.1) e `premiaclub-web-lan` (só o site público, 192.168.1.133). Fora esse último, tudo escuta só em 127.0.0.1, e a lista foi salva com `pm2 save`, então volta sozinho depois de reiniciar a máquina.

```bash
pm2 start ecosystem.config.cjs && pm2 save     # primeira vez
pm2 restart premiaclub-api premiaclub-worker   # depois de mudar a API
npm run build:prod && pm2 restart premiaclub-web premiaclub-web-lan   # depois de mudar a web
pm2 logs premiaclub-api                        # ver logs
```

Para desenvolver com recarga automática, pare os quatro (`pm2 stop premiaclub-web premiaclub-api premiaclub-worker premiaclub-db`) e use `./scripts/dev.sh start`. O dev.sh se recusa a subir enquanto o pm2 estiver com o PremiaClub no ar.

O banco sobe com `npm run db:start` (o `setup.sh` já faz isso). Ele não abre porta TCP: só um socket Unix dentro de `.data/` (chmod 700).

### Entrar

1. Abra http://127.0.0.1:4600/entrar.
2. Use o e-mail e a senha de `.data/admin-initial.txt`.
3. No primeiro acesso, cadastre o MFA (TOTP) num app autenticador.

Para scripts e testes visuais, `cd apps/api && npx tsx --env-file=../../.env.local src/cli/dev-login.ts` cria uma sessão local em `.data/dev-session.json`.

### Primeiro uso do Lab

1. **Admin → Sandbox Lab → Gerar cenário completo**: 4 empresas fictícias, 6 campanhas, 8.900 clientes sintéticos (8.000 da Acessanet de demonstração) e 6 meses de faturas, processados pela fila.
2. **Simular um pagamento**: escolha a empresa e o caso (em dia, atrasado, parcial, renegociado, estorno…). Veja a decisão do motor.
3. **Rajada concorrente**: 100 pagamentos × 3 cópias em paralelo. O resultado esperado é nenhum bilhete duplicado.
4. **Apuração**: encerre uma campanha, congele o snapshot e apure, em Admin → Apurações ou pelo botão "Apuração de demonstração" do Lab. Depois abra o Live.
5. **Ver como participante**: Admin → Participantes → "Ver como", depois /carteira.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run test` | Testes da API (unidade, integração, segurança, concorrência). Usa o banco `premiaclub_test` |
| `npm run typecheck` | TypeScript em shared, api e web |
| `npm run guard` | Confere as travas do sandbox: flags, loopback, ausência de túnel, deploy, provedores reais e remote git |
| `node tests/e2e/shoot.mjs <rota> [largura] [altura] [nome] [--full] [--no3d\|--3d]` | Screenshot com coleta de erros de console |
| `node tests/e2e/responsive.mjs [rotas…]` | Cada rota em 360, 390, 768, 1024, 1440, 1920 e 2560 px; aponta vazamento horizontal e erros |
| `node tests/e2e/flows.mjs checkout\|live <id>` | Fluxos clicados de verdade (checkout fictício; apresentação do Live) |
| `node tests/e2e/light.mjs [rotas…]` | Painel no tema claro |
| `node tests/e2e/perf.mjs <porta> [rotas…]` | LCP, CLS, bloqueio e JS, com CPU normal e 4× mais lenta |

## Estrutura

```
packages/shared   tipos, papéis/permissões, estados de campanha, schemas (Zod)
apps/api          Fastify 5: auth/MFA, multiempresa, motores (emissão, apuração), integrações mock, Lab, worker
apps/web          Next.js 16 (App Router), React 19, Tailwind 4, three.js/R3F
scripts           setup, banco privado, dev.sh, guard
tests/e2e         roteiros Playwright locais
docs              arquitetura, segurança, testes, desempenho, guias
```

## Documentação

[Arquitetura](docs/ARCHITECTURE.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Banco](docs/DATABASE.md) · [API](docs/API.md) · [Integração Acessanet](docs/ACESSANET_INTEGRATION.md) · [Multiempresa](docs/MULTI_TENANCY.md) · [Ameaças](docs/THREAT_MODEL.md) · [Revisão de segurança](docs/SECURITY_REVIEW.md) · [Conformidade](docs/COMPLIANCE.md) · [Testes](docs/TEST_REPORT.md) · [Desempenho](docs/PERFORMANCE_REPORT.md) · [Guia do sandbox](docs/SANDBOX_GUIDE.md) · [Checklist de publicação](docs/DEPLOYMENT_CHECKLIST.md) · [Limitações conhecidas](docs/KNOWN_LIMITATIONS.md)
