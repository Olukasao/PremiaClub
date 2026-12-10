# Modelos 3D da vitrine (topo do site)

A vitrine do topo mostra seis prêmios em 3D: `ticket`, `console`, `phone`, `mug`, `router`, `bill`. Cada um tem uma versão desenhada em código. Se existir um modelo `.glb` registrado, ele entra no lugar.

## Como colocar um modelo

1. Baixe o modelo em **glTF binário (.glb)**, sem compressão Draco ou Meshopt (o site não carrega WebAssembly).
2. Copie para `apps/web/public/models/`, com nome simples (ex.: `console.glb`).
3. Registre em `apps/web/public/models/manifest.json`, por exemplo `"files": { "console": "console.glb" }`.
4. `npm run build:prod && pm2 restart premiaclub-web premiaclub-web-lan`.

O site centraliza e ajusta o tamanho sozinho. Se o arquivo não abrir, volta para a versão desenhada em código.

## Licença e marca (obrigatório anotar)

| Item | Arquivo | Autor | Fonte | Licença | Observação |
| --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | nenhum modelo externo ainda |

- Use só modelos com licença que permita o uso (CC0, CC BY com crédito, ou comprada). Anote aqui autor e link.
- Modelos de produtos reais (console, celular) reproduzem marcas e desenho de terceiros. No sandbox é demonstração; antes de uso público ou comercial, precisa de revisão jurídica (marca/desenho industrial) e, de preferência, modelos sem logotipo.
- Licenças "NoAI" ou "editorial" não servem para o site.
