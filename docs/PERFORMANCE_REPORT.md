# Desempenho

Todos os números foram **medidos nesta máquina** em 10/12/2026. Nenhum é estimado.

## Ambiente de medição

- VM Linux sem GPU, com cerca de 3 GB de memória livre. O WebGL roda por software (SwiftShader).
- Web: **build de produção** (`next build`, servido em 127.0.0.1:4601 só para medir). As medições em modo de desenvolvimento distorcem os números e foram descartadas.
- Ferramenta: `tests/e2e/perf.mjs` (Playwright + PerformanceObserver), com CPU normal (1×) e 4× mais lenta (emulação via CDP).
- **Bloqueio** = soma de (duração − 50 ms) das tarefas longas, uma aproximação do TBT.
- **JS** = bytes de script recebidos, sem compressão.
- Lighthouse não foi rodado: não está instalado, e a instalação exigiria rede.

## Web (build de produção)

Valores típicos, da 2ª rodada em diante. A 1ª rodada de cada sessão inclui o aquecimento do navegador e do WebGL e saiu sempre pior (por exemplo, bloqueio de 5,2 s na home).

| Página | CPU | LCP | CLS | Bloqueio | JS |
| --- | --- | --- | --- | --- | --- |
| `/` (home) | 1× | ~1,0 s | 0,000 | ~0,5 s | ~190–250 KB |
| `/?no3d` | 1× | ~1,1–1,2 s | 0,000 | ~0,5 s | ~255 KB |
| `/` (home) | 4× | 1,2 s | 0,000 | 1,2 s | 285 KB |
| `/entrar` | 1× / 4× | 1,1 s / 1,4 s | 0,000 | 0,15 s / 1,0 s | ~265–290 KB |
| `/carteira` | 1× / 4× | 1,1 s / 2,2 s | 0,000 | 0,2 s / 0,9 s | ~215–265 KB |
| `/admin` | 1× / 4× | 2,3–2,7 s / 2,9–3,7 s | 0,000 | 0,2–0,4 s / 1,4–1,5 s | ~260–345 KB |
| `/parceiro` | 1× / 4× | 3,0 s / 4,2 s | 0,000 | 0,2 s / 1,3 s | ~290 KB |

Leitura:

- **CLS 0 em todas as páginas.**
- No painel e no portal, o LCP é o conteúdo que chega da API depois do carregamento: os esqueletos aparecem antes. Consultas de relatório sobre cerca de 25 mil bilhetes e 15 mil eventos explicam os 2–4 s.
- **O 3D é caro sem GPU.** Forçado nesta VM (`?force3d`), custou 1,1 MB de JS e 6–12 s de bloqueio, porque o WebGL é renderizado pela CPU.

### Mudança feita por causa da medição

`Ticket3D` agora só carrega o 3D quando o WebGL é feito **por GPU**. Se o renderizador for SwiftShader, llvmpipe ou outro por software, ou com `?no3d`, entra o bilhete estático.

Resultado na home sem GPU: o JS caiu de ~1.100 KB para ~250 KB e o bloqueio de ~5 s para ~0,5 s. **Não medido**: o desempenho do 3D num aparelho com GPU de verdade. Ele precisa ser medido antes de qualquer publicação.

## API e motores

| Medição | Resultado |
| --- | --- |
| Rajada do Lab: 100 pagamentos × 3 cópias simultâneas (300 requisições, 8 tarefas de processamento) | Ingestão 1,23 s (~245 req/s); processamento 3,68 s (~27 eventos/s); 100 aceitos, 199 replays recusados (409), 1 duplicado reconhecido; 200 bilhetes; **0 números duplicados, 0 origens duplicadas** |
| Rajada de 500 × 3 (1.500 requisições) | 949 respostas 429: o limite de taxa da API (300 de rajada, 50/s por IP) agiu antes do motor. 212 eventos aceitos, 424 bilhetes, 0 duplicados. Por isso o padrão do Lab passou a ser 100 |
| Teste de integração: 1.000 eventos distintos em paralelo, cada um 3× | 0 duplicados; 39 s com o banco de teste e workers simultâneos |
| Teste de integração: mesmo evento por 20 workers ao mesmo tempo | Exatamente 1 bilhete |
| Cenário completo do Lab | 8.900 participantes, 14.888 eventos processados, ~24,7 mil bilhetes válidos, 0 duplicados |
| Verificação da cadeia de auditoria | 28.416 registros conferidos, íntegra |

## O que não foi medido

- Lighthouse e Web Vitals de campo.
- 3D com GPU real e em celular de verdade.
- Carga sustentada por mais de alguns segundos e muitas sessões web simultâneas.
- Consumo de memória da API sob carga.
