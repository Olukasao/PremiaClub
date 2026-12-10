#!/usr/bin/env bash
# Sobe a instância MariaDB PRIVADA do PremiaClub: sem TCP (skip-networking), só socket Unix em .data/ (chmod 700).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="$ROOT/.data"
if [ -S "$D/mariadb.sock" ] && mariadb --no-defaults -S "$D/mariadb.sock" -e 'select 1' >/dev/null 2>&1; then echo "MariaDB já está no ar"; exit 0; fi
nohup /usr/sbin/mariadbd --no-defaults --datadir="$D/mariadb" --socket="$D/mariadb.sock" \
  --pid-file="$D/mariadb.pid" --log-error="$D/mariadb.err" --skip-networking \
  --innodb-buffer-pool-size=96M --max-connections=60 --performance-schema=OFF \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
  --default-time-zone=+00:00 --transaction-isolation=READ-COMMITTED >/dev/null 2>&1 &
for i in $(seq 1 30); do [ -S "$D/mariadb.sock" ] && break; sleep 0.5; done
mariadb --no-defaults -S "$D/mariadb.sock" -e 'select version()' >/dev/null && echo "MariaDB no ar (socket $D/mariadb.sock, sem rede)"
