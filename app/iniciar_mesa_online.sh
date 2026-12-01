#!/usr/bin/env bash
# gargoyleVTT - iniciador para desenvolvimento no Linux (sem o instalador).
# O proprio servidor liga o link publico quando o mestre cria a mesa online.
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo 'Instale Node.js 18+ em nodejs.org'; exit 1; }
if command -v cloudflared >/dev/null; then export GARU_CLOUDFLARED="$(command -v cloudflared)"; else echo 'Sem cloudflared: o link publico nao vai funcionar.'; fi
(sleep 1; (xdg-open http://127.0.0.1:3000 || open http://127.0.0.1:3000) >/dev/null 2>&1) &
exec node servidor.js
