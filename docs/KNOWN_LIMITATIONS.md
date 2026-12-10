# Limitações conhecidas

O que esta versão **não** faz, ou faz de um jeito que só serve para o sandbox. Cada item diz o porquê.

## Infraestrutura

- **MariaDB em vez de Postgres.** A máquina não tem Docker nem Postgres, e o MariaDB 10.11 já estava instalado. Consequência: sem Row-Level Security, então o isolamento entre empresas é responsabilidade da aplicação, coberto por testes.
- **Fila no banco em vez de BullMQ/Redis.** Não há Redis. `SKIP LOCKED` atende ao volume do sandbox.
- **Pacotes consolidados.** `ui`, `auth`, `security` e outros, sugeridos na especificação, viraram módulos de `apps/api` e componentes de `apps/web`.
- **Instalação do zero não testada.** O `scripts/setup.sh` foi testado sobre o ambiente já existente (idempotente). O caminho que cria a instância com `mariadb-install-db` não foi executado nesta máquina.
- **Administrador do banco.** O usuário do sistema operacional é administrador da instância privada via `unix_socket`. A proteção é a pasta `.data/` com chmod 700.

## Segurança (aceitável só porque é local)

- **Limite de taxa em memória** (um processo) e por IP. Pela web, todo mundo chega como 127.0.0.1, então 20 senhas erradas travam o login de todos por 15 minutos.
- **Imutabilidade com exceção.** Os gatilhos permitem DELETE quando a conexão marca `@pc_lab_reset = 1`, que é o reset do Lab. Contra quem tem o usuário da aplicação, a imutabilidade é garantida pela aplicação. `tickets` e `verification_records` não têm gatilho contra DELETE.
- **CSP com `'unsafe-inline'`** (e `'unsafe-eval'` no `next dev`). Nenhum ponto de XSS foi encontrado, mas a defesa em profundidade está incompleta.
- **Cookie sem `Secure`**, porque o sandbox roda em HTTP no loopback.
- **Segredo TOTP em disco.** O `dev-login` grava o segredo em `.data/admin-initial.txt`, junto da senha.
- **Papel por empresa não existe.** Usuário com papéis diferentes em empresas diferentes tem a sessão recusada (A3).
- **Regras de aderentes sem aprovação** da empresa dona (A11).
- **`replay_guard` sem limpeza**, e webhook não autenticado grava em `integration_events`.
- **Sem troca de senha nem recuperação de conta.**

## Produto

- **Só o Super Admin faz login.** Os outros papéis existem como fixtures de teste e pelo simulador de perfis.
- **Apuração pela Loteria Federal não implementada.** Só o CSPRNG local, que serve para demonstração.
- **Envio de notificações é só gravação no banco.** E-mail, WhatsApp e push não existem.
- **QR do verso do bilhete é ilustrativo**, não é um QR válido.
- **Textos de `/documentos/*` são rascunhos**, não foram revisados por advogado.
- **Portal do parceiro**: a comparação antes/depois não tem grupo de controle e não mede faturamento.

## Testes e medições

- O login real com senha + TOTP não é exercitado de ponta a ponta nos testes automatizados (os testes criam sessões direto no banco). O fluxo foi usado manualmente pelo `dev-login`.
- O 3D não foi medido com GPU real nem em celular de verdade.
- Lighthouse não foi rodado (exigiria instalação pela rede).
- Não houve teste de carga sustentada.

## Incidente durante a construção

Em 10/12/2026, um `pkill -f "src/server.ts"` usado para reiniciar a API casou também com servidores de outros projetos desta máquina. Foram derrubados `AcessaNetApp` e `acessanet-connect-api` (pm2), que reiniciaram sozinhos em segundos, duas vezes cada. Desde então, processos são parados só por PID (`scripts/dev.sh`), e o `CLAUDE.md` proíbe `pkill` por padrão de nome.
