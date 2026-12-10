# Política de segurança do PremiaClub

## Estado atual: sandbox privado

Esta versão existe só para desenvolvimento e demonstração local. Valem estas regras, e nenhuma delas é opcional:

- Todo servidor escuta apenas em `127.0.0.1`. O banco não tem porta TCP, só socket Unix dentro de `.data/` (chmod 700).
- Não há pagamento, bilhete, apuração, e-mail, WhatsApp, push ou sincronização com o SGP reais. As flags existem e estão desligadas, mas **a proteção não depende delas**: os provedores reais simplesmente não existem no código, e o banco recusa dados não-sandbox (CHECKs `is_sandbox = 1`, `delivered_externally = 0`, URLs `mock://`).
- A configuração recusa subir com qualquer flag real ligada, com `APP_ENV` diferente de `sandbox`/`test` ou com host que não seja de loopback.
- Nenhum dado real de cliente, nenhum CPF real e nenhuma credencial real. Documentos sintéticos usam o formato `SBX#########`, que nunca é um CPF válido.
- Sem túneis (ngrok, Cloudflare Tunnel etc.), sem hospedagem pública e e o código só vai para o repositório público `Olukasao/PremiaClub` no GitHub (autorizado pelo dono em 10/12). Publicar o código não publica o site: ele continua só em 127.0.0.1 e na rede do escritório.

`npm run guard` confere essas travas de forma estática.

## Publicação

Nada deste projeto pode ser publicado sem a frase exata do dono:

> AUTORIZO A PUBLICAÇÃO DO PREMIACLUB EM PRODUÇÃO

Mesmo com a frase, a publicação continua dependendo de revisão de segurança independente, adequação legal (LGPD) e da autorização regulatória aplicável a sorteios e promoções comerciais no Brasil. A frase não substitui nenhuma dessas etapas. O que falta está em [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md).

## Segredos

- `.env.local` (chmod 600) e `.data/` ficam fora do git. Nunca commite esses arquivos.
- `.data/admin-initial.txt` guarda a senha inicial do Super Admin e, depois do `dev-login`, o segredo TOTP. Isso transforma o MFA em um fator só para quem lê esse arquivo. É aceitável só neste sandbox local (ver [KNOWN_LIMITATIONS](docs/KNOWN_LIMITATIONS.md)).
- Chaves de parceiro (HMAC) são mostradas uma única vez e guardadas cifradas (AES-256-GCM).

## Como relatar um problema

Este é um projeto privado de um único dono. Problemas encontrados entram em [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) com severidade, arquivo:linha, como reproduzir e a correção, acompanhados de um teste de regressão em `apps/api/test/`.
