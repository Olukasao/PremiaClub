# Modelos 3D da vitrine (topo do site)

A vitrine do topo mostra seis prêmios em 3D: `ticket`, `console`, `phone`, `mug`, `router`, `bill`. Cada um tem uma versão desenhada em código. Se existir um modelo `.glb` registrado, ele entra no lugar.

## Como colocar um modelo

1. Baixe em **.glb** ou **.gltf** (com o `.bin` junto), sem compressão Draco ou Meshopt (o site não carrega WebAssembly).
2. Copie para `apps/web/public/models/` ou para uma subpasta (ex.: `ps5/scene.gltf`).
3. Registre em `apps/web/public/models/manifest.json`: `"files": { "console": "ps5/scene.gltf" }` e, se a licença pedir crédito, `"credits": { "console": "Modelo 3D … por …, CC BY 4.0." }`.
4. `npm run build:prod && pm2 restart premiaclub-web premiaclub-web-lan`.

O site centraliza e ajusta o tamanho sozinho. Se o arquivo não abrir, volta para a versão desenhada em código.

## Licença e marca (obrigatório anotar)

| Item | Arquivo | Autor | Fonte | Licença | Observação |
| --- | --- | --- | --- | --- | --- |
| console | `ps5/scene.gltf` + `scene.bin` | rtql8d | https://sketchfab.com/3d-models/ps5-d788de3735964151a3e24fd59c0f1956 | CC BY 4.0 | Colocado pelo dono em 10/12. 12,5 mil triângulos, sem texturas nem extensões. Crédito exibido na vitrine |
| phone | `apple_iphone_18_pro_max_burgundy_2026/scene.gltf` + `scene.bin` + `textures/` | extraakash | https://sketchfab.com/3d-models/apple-iphone-18-pro-max-burgundy-2026-604acc18b5d5455d820a16359b45b003 | Sketchfab Standard | Colocado pelo dono em 10/12. 65 mil triângulos, 10 texturas (0,3 MB), usa KHR_materials_clearcoat. A licença Standard não pede crédito e não permite redistribuir o arquivo solto; mostramos o crédito mesmo assim |

- Use só modelos com licença que permita o uso (CC0, CC BY com crédito, ou comprada). Anote aqui autor e link.
- Modelos de produtos reais (console, celular) reproduzem marcas e desenho de terceiros. No sandbox é demonstração; antes de uso público ou comercial, precisa de revisão jurídica (marca/desenho industrial) e, de preferência, modelos sem logotipo.
- Licenças "NoAI" ou "editorial" não servem para o site.
