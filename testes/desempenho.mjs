// Medição de desempenho num Chrome sem placa de vídeo (desenho 3D feito pelo processador),
// que se aproxima de um PC modesto. Mede quadros por segundo e uso de processador.
// Uso: node testes/desempenho.mjs [miniaturas]
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let puppeteer;
try { puppeteer = require('puppeteer'); } catch (_) { puppeteer = require('/opt/npm-tools/node_modules/puppeteer'); }
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const ADMIN = 50000 + Math.floor(Math.random() * 400) * 2;
const TOKENS = Number(process.argv[2] || 12);
const ASSETS = process.env.GARU_PERF_ASSETS || path.join(os.tmpdir(), 'garu-perf');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function cpuTicks(pids) {
  let t = 0;
  for (const pid of pids) {
    try { const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); t += Number(f[11]) + Number(f[12]); } catch (_) {}
  }
  return t;
}
function chromePids(root) {
  try { return execSync(`pgrep -P ${root}; pgrep -f "user-data-dir=${process.env.GARU_PERF_PROFILE}"`).toString().split('\n').filter(Boolean).map(Number).concat(root); }
  catch (_) { return [root]; }
}

async function measure(page, browserPid, label, seconds = 6, interacting = false) {
  await page.evaluate(on => { clearInterval(window.__poke); if (on) window.__poke = setInterval(() => window.dispatchEvent(new PointerEvent('pointermove')), 100); }, interacting);
  const frames = () => page.evaluate(() => window.__clears || 0);
  await sleep(1000);
  const pids = chromePids(browserPid);
  const hz = 100;
  const c0 = cpuTicks(pids), f0 = await frames(), t0 = Date.now();
  await sleep(seconds * 1000);
  const c1 = cpuTicks(pids), f1 = await frames(), t1 = Date.now();
  const secs = (t1 - t0) / 1000;
  const fps = (f1 - f0) / secs;
  const cpu = ((c1 - c0) / hz) / secs * 100;
  const heap = (await page.metrics()).JSHeapUsedSize / 1048576;
  console.log(`${label.padEnd(44)} ${fps.toFixed(1).padStart(6)} q/s   processador ${cpu.toFixed(0).padStart(4)}%   ${(cpu * 10 / Math.max(fps, 1)).toFixed(1).padStart(5)} ms de processador por quadro   memória JS ${heap.toFixed(0)} MB`);
  return { label, fps, cpu, heap };
}

async function main() {
  fs.mkdirSync(ASSETS, { recursive: true });
  const srv = spawn(process.execPath, [path.join(ROOT, 'app', 'servidor.js')], { env: { ...process.env, GARU_ADMIN_PORT: String(ADMIN), GARU_PUBLIC_PORT: String(ADMIN + 1) }, stdio: 'ignore' });
  await sleep(800);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'garu-chrome-'));
  process.env.GARU_PERF_PROFILE = profile;
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: process.env.DISPLAY ? false : true, userDataDir: profile, defaultViewport: null,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1366,768']
  });
  const results = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 768 });
    // Sem tela de verdade, o navegador não segura o ritmo em 60 Hz; isto imita um monitor comum.
    await page.evaluateOnNewDocument(() => {
      let next = 0;
      window.requestAnimationFrame = cb => {
        const now = performance.now();
        next = Math.max(next + 1000 / 60, now);
        return setTimeout(() => cb(performance.now()), next - now);
      };
      window.cancelAnimationFrame = id => clearTimeout(id);
      // Conta os quadros realmente desenhados (cada quadro começa limpando a tela).
      for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
        if (!C) continue;
        const clear = C.prototype.clear;
        C.prototype.clear = function (mask) { window.__clears = (window.__clears || 0) + 1; return clear.call(this, mask); };
      }
    });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto(`http://127.0.0.1:${ADMIN}/`, { waitUntil: 'domcontentloaded' });
    await sleep(2500);
    const pid = browser.process().pid;
    results.push(await measure(page, pid, 'Tabuleiro vazio, parado'));

    const mapInput = await page.$('#vtt-map-file');
    await mapInput.uploadFile(path.join(ASSETS, 'mapa.jpg'));
    await sleep(2500);
    results.push(await measure(page, pid, 'Com imagem de mapa 2048×1536'));

    await page.evaluate(() => document.querySelector('[data-workspace="minis"]')?.click());
    for (let i = 0; i < TOKENS; i++) {
      await page.evaluate(n => { document.getElementById('vtt-token-name').value = 'Mini ' + n; }, i + 1);
      const fileInput = await page.$('#vtt-token-file');
      await fileInput.uploadFile(path.join(ASSETS, 'mini.png'));
      await sleep(250);
      await page.evaluate(() => document.getElementById('vtt-token-create').requestSubmit());
      await sleep(1200);
    }
    const count = await page.evaluate(() => window.GaruVTTStage6Polish?.getTokenStates?.().length ?? -1);
    results.push(await measure(page, pid, `Com ${count} miniaturas`));

    await page.evaluate(() => { const s = document.getElementById('vtt-weather-type'); s.value = 'rain'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await sleep(800);
    results.push(await measure(page, pid, `Com ${count} miniaturas e chuva`));

    results.push(await measure(page, pid, `Com ${count} miniaturas, mexendo no mapa`, 6, true));
    const setPerf = v => page.evaluate(m => { const s = document.getElementById('vtt-performance'); if (!s) return; s.value = m; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    if (await page.$('#vtt-performance')) {
      await setPerf('light');
      results.push(await measure(page, pid, `Modo Leve, ${count} miniaturas, parado`));
      results.push(await measure(page, pid, `Modo Leve, ${count} miniaturas, mexendo`, 6, true));
      await setPerf('auto');
    }
    await page.evaluate(() => { const s = document.getElementById('vtt-weather-type'); s.value = 'clear'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    const render = await page.$('#vtt-render-corner');
    if (render) { await render.click(); await render.click(); }
    await sleep(800);
    const label = await page.$eval('#vtt-render-corner', el => el.textContent.trim()).catch(() => '');
    results.push(await measure(page, pid, `Com ${count} miniaturas, ${label}`));
    if (errors.length) console.log('Erros na página:', errors.slice(0, 3));
  } finally {
    await browser.close();
    srv.kill('SIGTERM');
  }
  const out = process.env.GARU_PERF_OUT;
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
}
main().catch(e => { console.error(e); process.exit(1); });
