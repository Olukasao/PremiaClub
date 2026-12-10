#!/usr/bin/env bash
# Prepara o ambiente LOCAL do PremiaClub do zero. Idempotente: rodar de novo não troca senhas nem apaga dados.
#  1. gera .env.local (chmod 600) a partir do .env.example, com segredos aleatórios — só se ainda não existir;
#  2. cria a instância MariaDB privada em .data/mariadb (sem TCP, só socket; .data com chmod 700);
#  3. cria os bancos premiaclub e premiaclub_test e os usuários pc_migrator (DDL) e pc_app (só DML);
#  4. aplica as migrations.
# Não baixa nada, não instala nada e não fala com a rede.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="$ROOT/.data"
ENV="$ROOT/.env.local"
mkdir -p "$D/logs" && chmod 700 "$D"

rand() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "${1:-40}"; }

if [ ! -f "$ENV" ]; then
  umask 077
  sed -e "s|^DB_SOCKET=.*|DB_SOCKET=$D/mariadb.sock|" \
      -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(rand 32)|" \
      -e "s|^DB_MIGRATOR_PASSWORD=.*|DB_MIGRATOR_PASSWORD=$(rand 32)|" \
      -e "s|^SESSION_SECRET=.*|SESSION_SECRET=$(rand 64)|" \
      -e "s|^AUDIT_CHAIN_KEY=.*|AUDIT_CHAIN_KEY=$(rand 64)|" \
      -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(head -c 32 /dev/urandom | base64)|" \
      "$ROOT/.env.example" > "$ENV"
  chmod 600 "$ENV"
  echo ".env.local criado (segredos aleatórios, chmod 600)."
else
  echo ".env.local já existe: mantido."
fi
set -a; . "$ENV"; set +a

if [ ! -d "$D/mariadb/mysql" ]; then
  mariadb-install-db --no-defaults --datadir="$D/mariadb" --auth-root-authentication-method=socket --skip-test-db >/dev/null
  echo "Instância MariaDB privada criada em .data/mariadb."
fi
"$ROOT/scripts/db-start.sh"

# Usuários: o administrador da instância é o usuário do sistema operacional, via socket (só quem lê .data/ chega aqui).
mariadb --no-defaults -S "$D/mariadb.sock" <<SQL
CREATE DATABASE IF NOT EXISTS premiaclub CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS premiaclub_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_MIGRATOR_USER}'@'localhost' IDENTIFIED BY '${DB_MIGRATOR_PASSWORD}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON premiaclub.* TO '${DB_MIGRATOR_USER}'@'localhost';
GRANT ALL PRIVILEGES ON premiaclub_test.* TO '${DB_MIGRATOR_USER}'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON premiaclub.* TO '${DB_USER}'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON premiaclub_test.* TO '${DB_USER}'@'localhost';
SQL
echo "Bancos e usuários prontos (pc_app só com SELECT/INSERT/UPDATE/DELETE)."

npm --prefix "$ROOT" run -s db:migrate
echo
echo "Pronto. Próximos passos:"
echo "  npm run admin:create      # cria o Super Admin (senha inicial em .data/admin-initial.txt)"
echo "  ./scripts/dev.sh start    # API 127.0.0.1:4610, worker e web 127.0.0.1:4600"
