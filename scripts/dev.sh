#!/usr/bin/env bash
# PremiaClub — controla os processos locais (todos em 127.0.0.1 / socket). uso: dev.sh start|stop|restart|status [api|worker|web|all]
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; L="$ROOT/.data/logs"; mkdir -p "$L"
svc_cmd() { case "$1" in
  api) echo "cd $ROOT/apps/api && exec npx tsx --env-file=../../.env.local src/server.ts";;
  worker) echo "cd $ROOT/apps/api && exec npx tsx --env-file=../../.env.local src/worker.ts";;
  web) echo "cd $ROOT/apps/web && NODE_OPTIONS=--max-old-space-size=1536 exec npx next dev -H 127.0.0.1 -p 4600";;
esac; }
start() { local s=$1 pf="$L/$1.pid"; if [ -f "$pf" ] && kill -0 "$(cat "$pf")" 2>/dev/null; then echo "$s já no ar"; return; fi
  setsid bash -c "$(svc_cmd "$s")" > "$L/$s.log" 2>&1 < /dev/null & echo $! > "$pf"; echo "$s iniciado (pid $(cat "$pf"))"; }
stop() { local pf="$L/$1.pid"; [ -f "$pf" ] || { echo "$1 parado"; return; }; local p; p=$(cat "$pf"); kill -- -"$p" 2>/dev/null || kill "$p" 2>/dev/null; rm -f "$pf"; echo "$1 parado"; }
status() { local pf="$L/$1.pid"; if [ -f "$pf" ] && kill -0 "$(cat "$pf")" 2>/dev/null; then echo "$1: no ar (pid $(cat "$pf"))"; else echo "$1: parado"; fi; }
# Se o PremiaClub está no pm2, não sobe uma segunda cópia (mesmas portas e mesmo diretório do banco).
if [[ "${1:-}" =~ ^(start|restart)$ ]] && pm2 pid premiaclub-api 2>/dev/null | grep -qv '^0*$'; then
  echo "O PremiaClub está rodando no pm2. Use: pm2 restart premiaclub-api premiaclub-worker premiaclub-web"
  echo "Para voltar ao modo desenvolvimento: pm2 stop premiaclub-web-lan premiaclub-web premiaclub-api premiaclub-worker premiaclub-db && $0 start"
  exit 1
fi
targets="${2:-all}"; [ "$targets" = all ] && targets="api worker web"
[ "${1:-}" = start ] && "$ROOT/scripts/db-start.sh" >/dev/null
for t in $targets; do case "${1:-status}" in start) start "$t";; stop) stop "$t";; restart) stop "$t"; sleep 1; start "$t";; *) status "$t";; esac; done
