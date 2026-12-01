#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then echo 'Instale Node.js 18+ (nodejs.org).'; exit 1; fi
(sleep 1; (xdg-open http://127.0.0.1:3000 || open http://127.0.0.1:3000) >/dev/null 2>&1) &
exec node servidor.js
