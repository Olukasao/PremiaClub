# Design system

O objeto central da marca é o **bilhete**: metal escovado, filete dourado, picote e número grande. O resto da interface é sóbrio para que o bilhete seja a única peça chamativa. Não há estética de cassino: nada de moedas caindo, roleta, luzes piscando, contagem falsa, urgência falsa ou efeito de "quase ganhou".

## Cores

| Token | Valor | Uso |
| --- | --- | --- |
| `--ink` | `#080A10` | Fundo escuro principal |
| `--night` | `#101827` | Superfícies secundárias no escuro |
| `--paper` | `#F5F7FA` | Texto no escuro; fundo no tema claro |
| `--mist` | `#8B95A7` | Texto secundário |
| `--gold` | `#E9C46A` | Números da sorte, ação principal, destaque do bilhete |
| `--volt` | `#467BFF` | Dados e gráficos, ação secundária forte |
| `--ok` / `--warn` / `--bad` | `#3FCF8E` / `#F2A93B` / `#F2645A` | Estados |

O painel tem tema escuro (padrão) e claro (`[data-theme="light"]`, salvo em `localStorage` como `pc-theme`). O site público e o Live são sempre escuros.

## Tipografia

Geist Sans e Geist Mono (pacote `geist`, servido localmente, sem CDN).

- Display: peso 640, espaçamento −0,045em, `clamp(2.5rem, 5vw, 4.6rem)`.
- Números da sorte: algarismos tabulares (`.tabular`), formato `000.000`.
- Mono só para hashes, ids e códigos de verificação.

## Componentes

| Componente | Arquivo | Observação |
| --- | --- | --- |
| Bilhete 3D | `components/three/TicketScene.tsx` | ExtrudeGeometry com picotes, rugosidade escovada, borda dourada, face em canvas com relevo, ambiente PMREM. Pausa fora da tela, respeita `prefers-reduced-motion`, reduz partículas em aparelho fraco |
| Carregador 3D | `components/Ticket3D.tsx` | Só carrega o 3D com WebGL **por GPU**. Renderização por software (SwiftShader, llvmpipe) ou `?no3d` → bilhete estático. `?force3d` força o 3D (só para testes) |
| Bilhete estático | `components/StaticTicket.tsx` | Mesmo desenho, em CSS; não finge ser interativo |
| Cartão colecionável | `components/TicketCard.tsx` | Vira com clique ou teclado (frente e verso). O QR do verso é ilustrativo e não é um QR válido |
| Painel | `components/admin/ui.tsx` | `PageHead`, `Stat`, `Bars`, `Empty`, `ErrorBox`, `SkeletonRows`, `Toast`, `StateBadge` |
| Shell | `components/admin/Shell.tsx` | Menu lateral (gaveta abaixo de 1024 px), trilha, busca global, tema e aviso de simulador ativo |

## Movimento

Um único momento orquestrado por tela: o bilhete na home e a revelação no Live. No resto, movimento só como resposta à pessoa (abrir, virar, confirmar). Com `prefers-reduced-motion` o 3D fica parado e o Live acelera os passos.

## Layout e responsividade

- Validado em 360, 390, 768, 1024, 1440, 1920 e 2560 px por `tests/e2e/responsive.mjs`, que mede vazamento horizontal elemento a elemento.
- Regra prática: em grades use `minmax(0, 1fr)`. Com `1fr`, conteúdo largo (como uma tabela) empurra a página inteira no celular.
- Tabelas ficam sempre dentro de `.table-wrap` (rolagem própria, `position: relative`).
- O CSS próprio fica dentro de `@layer components`, para que as utilidades do Tailwind (`hidden`, `lg:flex`…) prevaleçam.

## Texto

- Português, voz ativa, botões que dizem o que acontece ("Revisar pedido", "Apresentar de novo").
- O que é fictício é dito na própria tela ("R$ 10,00 fictícios", "Laboratório de experiência: nada aqui é real").
- A faixa "Sandbox privado" aparece em todas as páginas, inclusive no Live.
