# Instruções para agentes neste repositório

PremiaClub é um **sandbox privado e local**. Antes de qualquer mudança, leia [SECURITY.md](SECURITY.md).

## Nunca

- Publicar, fazer deploy, abrir túnel (ngrok, Cloudflare Tunnel…) ou escutar fora de `127.0.0.1`. Única exceção, autorizada pelo dono em 10/12: `premiaclub-web-lan` em 192.168.1.133 (rede do escritório), só site público, com `PC_LAN_MODE=1`. API, worker e banco nunca na rede; o `npm run guard` confere.
- Adicionar outro remote git ou fazer push para outro lugar. O único remote é `origin` = `git@github-premiaclub:Olukasao/PremiaClub.git` (repositório **público**, autorizado pelo dono em 10/12 com a frase de autorização). Nada de segredo, `.env.local`, `.data/` ou dado real no repositório.
- Criar provedor real (pagamento, e-mail, WhatsApp, push, SGP) ou qualquer chamada de rede de saída na API.
- Inventar endpoints ou campos do SGP. O único ponto de tradução é `apps/api/src/modules/integrations/acessanet-adapter.ts`, e ele só muda com a documentação oficial em mãos e autorização do dono.
- Usar CPF como credencial, colocar token em URL ou permitir que um administrador escolha vencedores.
- Usar `pkill`/`killall`/`pgrep -f` por padrão de nome: esta máquina roda outros serviços (pm2). Pare processos com `./scripts/dev.sh stop` ou pelo PID.
- Ler, imprimir ou commitar `.env.local` e `.data/`.

## Comandos

```bash
# Fica no pm2 (premiaclub-db, -api, -worker, -web, -web-lan), configurado em ecosystem.config.cjs:
pm2 restart premiaclub-api premiaclub-worker   # depois de mexer na API
npm run build:prod && pm2 restart premiaclub-web premiaclub-web-lan   # depois de mexer na web (modo produção)
# Modo desenvolvimento (recarrega sozinho): pare os 4 no pm2 e use
./scripts/dev.sh start|stop|restart|status [api|worker|web]
npm run test        # API (banco premiaclub_test)
npm run typecheck
npm run guard       # travas do sandbox
node tests/e2e/responsive.mjs   # revisão visual nas 7 larguras
```

A VM tem pouca memória livre: rode builds e suítes pesadas um de cada vez (`NODE_OPTIONS=--max-old-space-size=1536` para o Next).

## Onde está cada coisa

- Regras compartilhadas (papéis, permissões, estados, schemas): `packages/shared/src/index.ts`.
- Rotas: `apps/api/src/modules/*.ts`. Toda rota que recebe id usa `tenantScope`/`assertTenant` ou o participante da sessão. Recurso de outra empresa responde **404**, não 403.
- Motores: `issuance.ts` (emissão idempotente), `draw.ts` (snapshot + SHA-256 + CSPRNG), `eligibility.ts` (função pura, fuso America/Sao_Paulo).
- Auditoria: `lib/audit.ts`, cadeia HMAC. Chame dentro da transação da ação auditada.
- Banco: migrations em `apps/api/src/db/migrations/` (nunca edite uma já aplicada; crie a próxima). O usuário da aplicação só tem DML.
- Web: `apps/web/app/*`. CSS em `app/globals.css`, dentro de `@layer components`. Para grades, use `minmax(0, …)`: com `1fr`, uma tabela larga estoura o layout no celular.

## Ao terminar uma mudança

1. `npm run typecheck`, `npm run test` e `npm run guard`.
2. Se mexeu em tela: `node tests/e2e/responsive.mjs <rotas>` e olhe as capturas.
3. Se corrigiu uma falha de segurança: adicione um teste em `apps/api/test/redteam.test.ts` e registre em `docs/SECURITY_REVIEW.md`.
4. Faça o commit e o push para `origin` (repositório público: confira que não vai segredo).
