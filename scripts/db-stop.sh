#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/.data/mariadb.pid" ] && kill "$(cat "$ROOT/.data/mariadb.pid")" && echo "MariaDB parado" || echo "não estava no ar"
