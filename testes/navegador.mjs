// Teste no navegador (Chrome real): a página do mestre carrega com a CSP ativa,
// sem violações, cria a mesa e aprova um jogador pela interface.
// Também testa a tela inicial (Jogar local / Jogar online).
// Uso: node testes/navegador.mjs   (precisa do Chrome e do pacote puppeteer instalados)
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let puppeteer;
try { puppeteer = require('puppeteer'); } catch (_) { puppeteer = require('/opt/npm-tools/node_modules/puppeteer'); }
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const ADMIN = 49000 + Math.floor(Math.random() * 400) * 2, PUBLIC = ADMIN + 1;
const PUB_HOST = 'teste-gargoyle.trycloudflare.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'OK   ' : 'FALHA'}  ${name}${detail ? '  · ' + detail : ''}`); };

function wsPlayer(name) {
  return new Promise(resolve => {
    const sock = net.connect(PUBLIC, '127.0.0.1');
    const key = crypto.randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), open = false;
    const events = [];
    sock.on('connect', () => sock.write(`GET /ws HTTP/1.1\r\nHost: ${PUB_HOST}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nOrigin: https://${PUB_HOST}\r\nCF-Connecting-IP: 198.51.100.9\r\n\r\n`));
    const send = obj => {
      const p = Buffer.from(JSON.stringify(obj)), m = crypto.randomBytes(4);
      for (let i = 0; i < p.length; i++) p[i] ^= m[i % 4];
      const head = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0x80 | 126, p.length >> 8, p.length & 255]);
      sock.write(Buffer.concat([head, m, p]));
    };
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!open) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; buf = buf.subarray(i + 4); open = true; resolve({ events, send, close: () => sock.destroy() }); }
      while (buf.length >= 2) {
        let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const op = buf[0] & 15, body = buf.subarray(off, off + len); buf = buf.subarray(off + len);
        if (op === 1) events.push(JSON.parse(body.toString()));
      }
    });
  });
}

async function main() {
  const fake = path.join(here, 'cloudflared-falso.mjs');
  fs.chmodSync(fake, 0o755);
  const srv = spawn(process.execPath, [path.join(ROOT, 'app', 'servidor.js')], {
    env: { ...process.env, GARU_ADMIN_PORT: String(ADMIN), GARU_PUBLIC_PORT: String(PUBLIC), GARU_CLOUDFLARED: fake }, stdio: 'ignore'
  });
  await sleep(800);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    {
      const start = await browser.newPage();
      const bad = [];
      start.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) bad.push(m.text()); });
      start.on('response', r => { if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) bad.push(r.status() + ' ' + r.url()); });
      start.on('dialog', d => d.accept());
      await start.setViewport({ width: 560, height: 420 });
      await start.goto(`http://127.0.0.1:${ADMIN}/inicio.html`, { waitUntil: 'load', timeout: 30000 });
      const info = await start.evaluate(() => ({ img: document.querySelector('img').naturalWidth, links: [...document.querySelectorAll('nav a')].map(a => a.textContent.trim() + '=' + a.getAttribute('href')) }));
      check('Tela inicial mostra o ícone', info.img > 0);
      check('Tela inicial tem Jogar local e Jogar online', info.links.join('|') === 'Jogar local=/?modo=local|Jogar online=/?modo=online', info.links.join(' | '));
      await start.screenshot({ path: path.join(os.tmpdir(), 'garu-inicio.png') });
      await Promise.all([start.waitForNavigation({ timeout: 30000 }), start.click('a.primary')]);
      await start.waitForFunction(() => /trycloudflare\.com\/\?room=/.test(document.getElementById('vtt-invite-link')?.value || ''), { timeout: 10000 }).catch(() => {});
      const auto = await start.evaluate(() => ({ link: document.getElementById('vtt-invite-link').value, url: location.href }));
      check('Jogar online já cria a mesa e mostra o link', /trycloudflare\.com\/\?room=[0-9a-f]{32}$/.test(auto.link), auto.link);
      check('Recarregar a página não cria outra mesa', !/modo=/.test(auto.url), auto.url);
      check('Tela inicial não existe na porta pública', await new Promise(res => { const r = net.connect(PUBLIC, '127.0.0.1', () => r.write(`GET /inicio.html HTTP/1.1\r\nHost: ${PUB_HOST}\r\nConnection: close\r\n\r\n`)); let t = ''; r.on('data', d => t += d); r.on('end', () => res(/^HTTP\/1\.1 404/.test(t))); r.on('error', () => res(false)); }));
      check('Tela inicial sem violações de CSP nem arquivos faltando', bad.length === 0, bad.slice(0, 2).join(' | ').slice(0, 300));
      await start.evaluate(() => document.getElementById('vtt-room-close').click());
      await sleep(800);
      await start.close();
      await sleep(1500);
    }
    const page = await browser.newPage();
    const violations = [], errors = [];
    page.on('console', m => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) violations.push(t); else if (m.type() === 'error' && !/fonts\.g|net::ERR|Failed to load resource/.test(t)) errors.push(t); });
    page.on('pageerror', e => errors.push(String(e.message || e)));
    page.on('response', r => { if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${ADMIN}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(2500);
    check('three.js carregado do próprio programa (sem internet)', await page.evaluate(() => typeof window.THREE === 'object' && !!window.THREE.WebGLRenderer));
    check('Nenhuma violação da política de segurança (CSP)', violations.length === 0, violations.slice(0, 2).join(' | ').slice(0, 300));
    check('Nenhum erro de script ao abrir', errors.length === 0, errors.slice(0, 3).join(' | ').slice(0, 300));
    check('Mestre não vê o campo de entrar em sala de outros', await page.evaluate(() => document.getElementById('vtt-room-join').hidden));
    const st0 = await page.evaluate(() => window.GaruVTTStage6Polish.getRenderStats());
    await sleep(3000);
    const st1 = await page.evaluate(() => window.GaruVTTStage6Polish.getRenderStats());
    const idleFps = (st1.frames - st0.frames) / 3;
    check('Cena parada é desenhada no máximo 30 vezes por segundo', idleFps <= 31, idleFps.toFixed(1) + ' q/s');
    check('Número fixo de luzes na cena (sem recompilar a cada miniatura)', st1.pointLights === 5, st1.pointLights + ' luzes');
    check('Opção de desempenho disponível em Ajustes', await page.evaluate(() => ['auto', 'high', 'light'].every(v => [...document.getElementById('vtt-performance').options].some(o => o.value === v))));

    await page.evaluate(() => { document.querySelector('[data-workspace="multiplayer"]')?.click(); });
    await page.type('#vtt-network-name', 'Mestre Garu');
    await page.evaluate(() => document.getElementById('vtt-room-create').click());
    await page.waitForFunction(() => /trycloudflare\.com\/\?room=/.test(document.getElementById('vtt-invite-link').value), { timeout: 8000 }).catch(() => {});
    const link = await page.$eval('#vtt-invite-link', el => el.value);
    check('Criar mesa online mostra o link de convite', /^https:\/\/teste-gargoyle\.trycloudflare\.com\/\?room=[0-9a-f]{32}$/.test(link), link);

    const invite = link.split('room=')[1];
    const ana = await wsPlayer('Ana');
    ana.send({ id: 1, event: 'room:join', data: { roomId: invite, name: 'Ana' } });
    await page.waitForFunction(() => document.querySelectorAll('#vtt-room-requests li').length === 1, { timeout: 5000 }).catch(() => {});
    const reqText = await page.$$eval('#vtt-room-requests li', lis => lis.map(li => li.textContent));
    check('Pedido de entrada aparece para o mestre com Aprovar e Recusar', reqText.length === 1 && /Ana/.test(reqText[0]) && /Aprovar/.test(reqText[0]) && /Recusar/.test(reqText[0]), reqText.join(' / '));
    await page.evaluate(() => [...document.querySelectorAll('#vtt-room-requests button')].find(b => b.textContent === 'Aprovar').click());
    const end = Date.now() + 4000;
    while (Date.now() < end && !ana.events.some(e => e.event === 'room:join:approved')) await sleep(50);
    check('Clicar em Aprovar libera o jogador', ana.events.some(e => e.event === 'room:join:approved'));
    await page.waitForFunction(() => [...document.querySelectorAll('#vtt-room-members li')].some(li => /Ana/.test(li.textContent)), { timeout: 4000 }).catch(() => {});
    const members = await page.$$eval('#vtt-room-members li', lis => lis.map(li => li.textContent));
    check('Jogador aprovado aparece com Remover e Bloquear', members.some(t => /Ana/.test(t) && /Remover/.test(t) && /Bloquear/.test(t)), members.join(' / '));
    await page.screenshot({ path: path.join(os.tmpdir(), 'garu-mesa-online.png') });
    check('Sem violações de CSP depois de usar a mesa', violations.length === 0, violations.slice(0, 2).join(' | ').slice(0, 300));
    ana.close();
  } finally {
    await browser.close();
    srv.kill('SIGTERM');
  }
  console.log(`\n${total - failures} de ${total} testes no navegador passaram.`);
  if (failures) process.exit(1);
}
main().catch(e => { console.error(e); process.exit(1); });
