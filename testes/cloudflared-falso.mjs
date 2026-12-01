#!/usr/bin/env node
// Substituto do cloudflared usado só nos testes: anuncia um endereço fixo e fica ligado até ser encerrado.
import fs from 'node:fs';
if (process.env.FAKE_PID_FILE) fs.writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));
setTimeout(() => process.stderr.write('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": EOF\n'), 50);
setTimeout(() => process.stderr.write('INF |  https://teste-gargoyle.trycloudflare.com  |\n'), 150);
setInterval(() => {}, 1000);
process.on('SIGTERM', () => process.exit(0));
