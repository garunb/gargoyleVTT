#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo 'Instale Node.js 18+ em nodejs.org'; exit 1; }
command -v cloudflared >/dev/null || { echo 'Instale cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'; exit 1; }
[[ "$(node -p 'parseInt(process.versions.node)')" -ge 18 ]] || { echo 'Node.js 18+ necessario'; exit 1; }
if curl --silent --fail --max-time 2 http://127.0.0.1:3000/api/network >/dev/null; then echo 'Porta 3000 ja esta ocupada'; exit 1; fi
LOG=$(mktemp -d)
cleanup() { kill "${TUNPID:-}" "${NODEPID:-}" 2>/dev/null || true; rm -f .garu-public-url; rm -rf "$LOG"; echo 'Mesa desligada.'; }
trap cleanup EXIT INT TERM
node servidor.js >"$LOG/server.log" 2>&1 & NODEPID=$!
sleep 1
kill -0 "$NODEPID" 2>/dev/null || { cat "$LOG/server.log"; exit 1; }
cloudflared tunnel --url http://127.0.0.1:3000 --no-autoupdate >"$LOG/tunnel.log" 2>&1 & TUNPID=$!
LINK=''
for i in $(seq 1 120); do
  LINK=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG/tunnel.log" | head -n1 || true)
  [[ -n "$LINK" ]] && break
  kill -0 "$TUNPID" 2>/dev/null || { cat "$LOG/tunnel.log"; exit 1; }
  sleep 0.5
done
[[ -n "$LINK" ]] || { echo 'Link nao retornado pelo cloudflared'; cat "$LOG/tunnel.log"; exit 1; }
printf '%s' "$LINK" > .garu-public-url
printf '\nGARU VTT ONLINE: %s\n' "$LINK"
echo 'Abra http://localhost:3000, crie uma sala no menu Servidor e compartilhe o convite completo.'
if command -v xdg-open >/dev/null; then xdg-open http://localhost:3000 >/dev/null 2>&1 || true; elif command -v open >/dev/null; then open http://localhost:3000 || true; fi
read -r -p 'Pressione ENTER para encerrar a mesa... ' _
