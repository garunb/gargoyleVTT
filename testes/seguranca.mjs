// Testes automatizados de segurança e regressão do servidor do gargoyleVTT.
// Sobem o servidor real em portas locais, com um cloudflared falso, e atacam cada proteção.
// Uso: node testes/seguranca.mjs   (código de saída 1 se algum teste falhar)
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const SERVER = path.join(ROOT, 'app', 'servidor.js');
const FAKE = path.join(here, 'cloudflared-falso.mjs');
const ADMIN = 48000 + Math.floor(Math.random() * 500) * 2;
const PUBLIC = ADMIN + 1;
const PUB_HOST = 'teste-gargoyle.trycloudflare.com';
const PID_FILE = path.join(os.tmpdir(), `garu-fake-${process.pid}.pid`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let failures = 0, total = 0;
function check(group, name, ok, detail = '') {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'OK   ' : 'FALHA'}  [${group}] ${name}${detail ? '  · ' + detail : ''}`);
}

// ---------- cliente WebSocket de teste ----------
function connect({ port, host, origin, ip, paused = false } = {}) {
  return new Promise(resolve => {
    const sock = net.connect(port, '127.0.0.1');
    const key = crypto.randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), open = false, seq = 0, status = 0;
    const pending = new Map(), events = [];
    const headers = [`GET /ws HTTP/1.1`, `Host: ${host}`, 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13'];
    if (origin) headers.push(`Origin: ${origin}`);
    if (ip) headers.push(`CF-Connecting-IP: ${ip}`);
    sock.on('connect', () => sock.write(headers.join('\r\n') + '\r\n\r\n'));
    const api = {
      events, get status() { return status; }, get closed() { return sock.destroyed; }, get open() { return open; },
      sendRaw(text, { masked = true } = {}) {
        const payload = Buffer.from(text);
        let head;
        if (payload.length < 126) head = Buffer.from([0x81, (masked ? 0x80 : 0) | payload.length]);
        else if (payload.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = (masked ? 0x80 : 0) | 126; head.writeUInt16BE(payload.length, 2); }
        else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = (masked ? 0x80 : 0) | 127; head.writeBigUInt64BE(BigInt(payload.length), 2); }
        if (!masked) { sock.write(Buffer.concat([head, payload])); return; }
        const mask = crypto.randomBytes(4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
        sock.write(Buffer.concat([head, mask, payload]));
      },
      call(event, data, timeout = 4000) {
        return new Promise(res => {
          if (sock.destroyed) return res({ ok: false, error: 'conexão fechada' });
          const id = ++seq;
          const t = setTimeout(() => { pending.delete(id); res({ ok: false, error: 'sem resposta' }); }, timeout);
          pending.set(id, r => { clearTimeout(t); res(r); });
          api.sendRaw(JSON.stringify({ id, event, data }));
        });
      },
      async waitEvent(name, timeout = 3000, pred = () => true) {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          const i = events.findIndex(e => e.event === name && pred(e.data));
          if (i >= 0) return events.splice(i, 1)[0].data;
          await sleep(20);
        }
        return null;
      },
      close() { sock.destroy(); },
      end() { sock.end(); }
    };
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!open) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        status = Number(buf.subarray(9, 12).toString());
        buf = buf.subarray(i + 4);
        if (status !== 101) { sock.destroy(); resolve(api); return; }
        open = true; resolve(api);
        if (paused) { sock.pause(); return; }
      }
      while (buf.length >= 2) {
        const opcode = buf[0] & 15;
        let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const body = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (opcode === 9) { const pong = Buffer.from([0x8a, 0x80, 0, 0, 0, 0]); sock.write(pong); continue; }
        if (opcode !== 1) continue;
        const msg = JSON.parse(body.toString());
        if (msg.ack !== undefined) { pending.get(msg.ack)?.(msg.response); pending.delete(msg.ack); }
        else events.push(msg);
      }
    });
    sock.on('error', () => { if (!open) resolve(api); });
    sock.on('close', () => { for (const fn of pending.values()) fn({ ok: false, error: 'conexão fechada' }); pending.clear(); if (!open && !status) resolve(api); });
  });
}
const admin = () => connect({ port: ADMIN, host: `127.0.0.1:${ADMIN}`, origin: `http://127.0.0.1:${ADMIN}` });
const player = (ip = '203.0.113.' + (1 + Math.floor(Math.random() * 200)), paused = false) =>
  connect({ port: PUBLIC, host: PUB_HOST, origin: `https://${PUB_HOST}`, ip, paused });

function http(port, p, { method = 'GET', host, headers = {}, body } = {}) {
  return new Promise(resolve => {
    const sock = net.connect(port, '127.0.0.1', () => {
      const h = { Host: host, Connection: 'close', ...headers };
      if (body) h['Content-Length'] = body.length;
      sock.write(`${method} ${p} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
      if (body) sock.write(body);
    });
    let out = Buffer.alloc(0);
    sock.on('data', d => { out = Buffer.concat([out, d]); });
    sock.on('close', () => {
      const text = out.toString('latin1'), i = text.indexOf('\r\n\r\n');
      const head = text.slice(0, i), headersOut = {};
      for (const line of head.split('\r\n').slice(1)) { const k = line.indexOf(':'); headersOut[line.slice(0, k).toLowerCase()] = line.slice(k + 1).trim(); }
      let raw = out.subarray(i + 4);
      if (headersOut['transfer-encoding'] === 'chunked') {
        const parts = []; let pos = 0;
        while (pos < raw.length) {
          const eol = raw.indexOf('\r\n', pos); const size = parseInt(raw.subarray(pos, eol).toString(), 16);
          if (!size) break; parts.push(raw.subarray(eol + 2, eol + 2 + size)); pos = eol + 2 + size + 2;
        }
        raw = Buffer.concat(parts);
      }
      resolve({ status: Number(text.slice(9, 12)), headers: headersOut, body: raw.toString('utf8') });
    });
    sock.on('error', () => resolve({ status: 0, headers: {}, body: '' }));
  });
}
const adminHttp = (p, o = {}) => http(ADMIN, p, { host: `127.0.0.1:${ADMIN}`, ...o });
const publicHttp = (p, o = {}) => http(PUBLIC, p, { host: PUB_HOST, ...o });

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const session = () => ({
  board: { width: 10, height: 10, gridColor: '#ff055a', gridOpacity: 0.5, weatherType: 'clear', timeOfDay: 'day', image: { dataURL: PNG } },
  tokens: [
    { id: 'heroi', name: 'Heroi', image: { dataURL: PNG }, size: 1, gridX: 1, gridY: 1, baseColor: '#ff055a', rotation: 0, category: 'player' },
    { id: 'goblin', name: 'Goblin', image: { dataURL: PNG }, size: 1, gridX: 5, gridY: 5, baseColor: '#00aa00', rotation: 0, category: 'enemy' }
  ],
  sheets: []
});
const sheet = (id, name) => ({ id, name, class: 'Guerreiro 1', category: 'player', pvMax: 20, pmMax: 3, pvCurrent: 20, pmCurrent: 3, defense: 15, speed: 9,
  attributes: ['For', 'Des', 'Con', 'Int', 'Sab', 'Car'].map(k => ({ key: k, value: '1' })), skills: [], attacks: [], powers: [], spells: [], items: [], armors: [], proficiencies: [] });

async function startServer() {
  fs.chmodSync(FAKE, 0o755);
  const proc = spawn(process.execPath, [SERVER], {
    env: { ...process.env, GARU_ADMIN_PORT: String(ADMIN), GARU_PUBLIC_PORT: String(PUBLIC), GARU_CLOUDFLARED: FAKE, FAKE_PID_FILE: PID_FILE, GARU_TEST_IDLE_MS: '2000' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 60; i++) { if ((await adminHttp('/api/network')).status === 200) return { proc, log: () => log }; await sleep(100); }
  throw new Error('servidor não iniciou:\n' + log);
}
async function waitTunnel() {
  for (let i = 0; i < 50; i++) {
    const r = await adminHttp('/api/network');
    try { if (JSON.parse(r.body).tunnel.state === 'ligado') return true; } catch (_) {}
    await sleep(100);
  }
  return false;
}
const rss = pid => { try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch (_) { return 0; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };

async function main() {
  const srv = await startServer();
  try {
    // ---------- Superfície exposta ----------
    const G = 'Superfície';
    check(G, 'Porta dos jogadores recusa tudo antes de existir mesa', (await publicHttp('/')).status === 421);
    const early = await player();
    check(G, 'WebSocket público recusado sem mesa e sem túnel', !early.open, 'status ' + early.status);
    check(G, 'Túnel desligado com o programa aberto e sem mesa', !fs.existsSync(PID_FILE));
    const foreign = await connect({ port: ADMIN, host: `127.0.0.1:${ADMIN}`, origin: 'https://site-malicioso.example' });
    check(G, 'Porta do mestre recusa WebSocket de outro site (origem)', !foreign.open, 'status ' + foreign.status);
    const rebinding = await adminHttp('/', { host: 'ataque.example:' + ADMIN });
    check(G, 'Porta do mestre recusa Host estranho (DNS rebinding)', rebinding.status === 421);
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address;
    const listening = lan ? await new Promise(r => { const s = net.connect(ADMIN, lan); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); }) : false;
    check(G, 'Servidor não escuta na rede local', !listening, lan ? 'tentativa pelo IP ' + lan : 'sem interface de rede local');

    // ---------- Criação da mesa ----------
    const host = await admin();
    const created = await host.call('room:create', { session: session(), name: 'Mesa', hostName: 'Mestre' });
    check('Mesa', 'Mestre cria a mesa pelo programa', created.ok && !!created.invite && !!created.hostKey, created.error || '');
    check('Mesa', 'Convite é diferente do código interno da mesa', created.invite !== created.roomId);
    check('Mesa', 'Túnel liga só depois de criar a mesa', await waitTunnel());
    const tunnelEvt = await host.waitEvent('room:tunnel', 3000, d => !!d.link);
    const link = tunnelEvt?.link || '';
    check('Mesa', 'Mestre recebe o link com o convite', link === `https://${PUB_HOST}/?room=${created.invite}`, link);

    const page = await publicHttp('/');
    const csp = page.headers['content-security-policy'] || '';
    const html = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
    check('HTML', 'Página pública entrega CSP com os hashes dos scripts embutidos', page.status === 200 && inline.length > 0 && inline.every(h => csp.includes(h)), `${inline.length} scripts`);
    check('HTML', 'CSP bloqueia objetos, base e molduras', /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp));
    check('HTML', 'CSP não permite eval nem scripts embutidos sem hash', !/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp));
    check('HTML', 'Cabeçalhos de proteção presentes', page.headers['x-frame-options'] === 'DENY' && page.headers['x-content-type-options'] === 'nosniff');

    // ---------- Arquivos ----------
    const F = 'Arquivos';
    const paths = ['/../servidor.js', '/%2e%2e/servidor.js', '/servidor.js', '/..%2fservidor.js', '/LEIA-ME.txt', '/.garu-public-url', '/app/servidor.js', '//etc/passwd'];
    const leaks = [];
    for (const p of paths) if ((await publicHttp(p)).status === 200) leaks.push(p);
    check(F, 'Caminhos manipulados não abrem arquivos', leaks.length === 0, leaks.join(', ') || `${paths.length} caminhos recusados`);
    check(F, '/api/network não existe na porta pública', (await publicHttp('/api/network')).status === 404);
    const pdfNoAuth = await publicHttp('/api/sheet/parse', { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: Buffer.from('%PDF-1.4 lixo') });
    check(F, 'Importar PDF exige ser jogador aprovado', pdfNoAuth.status === 403);
    check(F, 'Métodos diferentes de GET recusados em arquivos', (await publicHttp('/index.html', { method: 'PUT', body: Buffer.from('x') })).status === 405);

    // ---------- Entrada e aprovação ----------
    const E = 'Entrada';
    const intruso = await player('198.51.100.7');
    check(E, 'Jogador conecta pelo endereço público certo', intruso.open);
    const noInvite = await intruso.call('room:join', { roomId: created.roomId, name: 'Intruso' });
    check(E, 'Código interno da mesa não serve de convite', !noInvite.ok, noInvite.error);
    const wrong = await intruso.call('room:join', { roomId: crypto.randomBytes(16).toString('hex'), name: 'Intruso' });
    check(E, 'Convite falso recusado', !wrong.ok, wrong.error);
    const asHost = await intruso.call('room:join', { roomId: created.invite, name: 'Intruso', hostKey: created.hostKey });
    check(E, 'Chave do mestre não vale na porta pública', asHost.ok && asHost.pending === true && asHost.role === undefined, JSON.stringify(asHost).slice(0, 80));
    const peek = await intruso.call('room:state:get', {});
    check(E, 'Pedido pendente não recebe o estado da mesa', !peek.ok, peek.error);
    const reqs = await host.waitEvent('room:requests', 3000, l => l.length > 0);
    check(E, 'Mestre vê o pedido de entrada', Array.isArray(reqs) && reqs.length === 1 && reqs[0].name === 'Intruso');
    const deny = await host.call('room:request:deny', { requestId: reqs[0].id });
    const denied = await intruso.waitEvent('room:join:denied');
    check(E, 'Recusa chega ao jogador', deny.ok && !!denied, denied?.reason);

    const ana = await player('198.51.100.20');
    const anaReq = await ana.call('room:join', { roomId: created.invite, name: 'Ana' });
    check(E, 'Pedido válido fica pendente', anaReq.ok && anaReq.pending === true);
    const r2 = await host.waitEvent('room:requests', 3000, l => l.some(r => r.name === 'Ana'));
    await host.call('room:request:approve', { requestId: r2.find(r => r.name === 'Ana').id });
    const approved = await ana.waitEvent('room:join:approved');
    check(E, 'Aprovação entrega estado e credencial individual', !!approved && approved.role === 'guest' && typeof approved.memberSecret === 'string' && approved.memberSecret.length >= 32);
    check(E, 'Jogador não recebe convite nem chave do mestre', approved && approved.invite === undefined && approved.hostKey === undefined);

    const mestreFalso = await player('198.51.100.21');
    await mestreFalso.call('room:join', { roomId: created.invite, name: 'Mestre' });
    const r3 = await host.waitEvent('room:requests', 3000, l => l.some(r => /Mestre/.test(r.name)));
    check(E, 'Nome "Mestre" é marcado como jogador', r3?.some(r => r.name === 'Mestre (jogador)'));
    const sujo = await player('198.51.100.22');
    await sujo.call('room:join', { roomId: created.invite, name: 'Bob‮\u0007<script>' });
    const r4 = await host.waitEvent('room:requests', 3000, l => l.some(r => /^Bob/.test(r.name)));
    check(E, 'Caracteres invisíveis e de controle são removidos do nome', r4?.some(r => r.name === 'Bob<script>'), 'o HTML é escapado no cliente');
    for (const r of r4 || []) await host.call('room:request:deny', { requestId: r.id });
    mestreFalso.close(); sujo.close();

    // ---------- Permissões ----------
    const P = 'Permissões';
    const attempts = {
      'room:create': { session: session() }, 'room:request:approve': { requestId: 'x' }, 'room:member:kick': { memberId: 'x' },
      'room:invite:rotate': {}, 'room:tunnel:restart': {}, 'room:token:create': { id: 'x', image: { dataURL: PNG } },
      'room:combat:start': {}, 'room:map:load': { board: {} }, 'room:close': {}, 'room:token:move': { id: 'goblin', gridX: 2, gridY: 2 }
    };
    const leaked = [];
    for (const [op, data] of Object.entries(attempts)) { const r = await ana.call(op, data); if (r.ok) leaked.push(op); }
    check(P, 'Jogador não executa nenhuma ação de mestre', leaked.length === 0, leaked.join(', ') || `${Object.keys(attempts).length} ações recusadas`);

    // fichas: isolamento entre jogadores
    const bia = await player('198.51.100.30');
    await bia.call('room:join', { roomId: created.invite, name: 'Bia' });
    const r5 = await host.waitEvent('room:requests', 3000, l => l.some(r => r.name === 'Bia'));
    await host.call('room:request:approve', { requestId: r5.find(r => r.name === 'Bia').id });
    const biaOk = await bia.waitEvent('room:join:approved');
    const anaSheet = await ana.call('room:sheet:create', { sheet: sheet('ficha-ana', 'Ana Guerreira') });
    const biaState = await bia.call('room:state:get', {});
    check(P, 'Jogador cria a própria ficha', anaSheet.ok, anaSheet.error);
    check(P, 'Outro jogador não recebe a ficha alheia', biaState.ok && !biaState.state.sheets.some(s => s.id === 'ficha-ana'));
    const biaEdit = await bia.call('room:sheet:update', { sheet: sheet('ficha-ana', 'Roubada') });
    check(P, 'Outro jogador não edita a ficha alheia', !biaEdit.ok, biaEdit.error);
    await host.call('room:dice:roll', { rolls: [{ type: 'd20', count: 1, modifier: 0 }] });
    const dismiss = await bia.call('room:dice:dismiss', {});
    check(P, 'Jogador não apaga a rolagem do mestre', dismiss.ok && dismiss.ids.length === 0);

    // ---------- Mensagens malformadas e limites ----------
    const M = 'Mensagens';
    const lixo = await player('198.51.100.40');
    lixo.sendRaw('isto não é json');
    lixo.sendRaw(JSON.stringify({ id: 1, event: 'x'.repeat(100) }));
    const arr = await lixo.call('room:join', [1, 2, 3]);
    check(M, 'JSON inválido e evento gigante são ignorados sem derrubar', lixo.open && !lixo.closed);
    check(M, 'Dados em formato errado são recusados', !arr.ok, arr.error);
    const internal = await ana.call('room:dice:roll', { rolls: [null] });
    check(M, 'Erros internos não vazam detalhes', !internal.ok && internal.error === 'Erro interno.', internal.error);
    const big = await player('198.51.100.41');
    big.sendRaw(JSON.stringify({ id: 1, event: 'room:state:get', data: { x: 'y'.repeat(1.2 * 1024 * 1024) } }));
    await sleep(400);
    check(M, 'Mensagem acima de 1 MB derruba a conexão do jogador', big.closed);
    const unmasked = await player('198.51.100.42');
    unmasked.sendRaw(JSON.stringify({ id: 1, event: 'room:state:get' }), { masked: false });
    await sleep(200);
    check(M, 'Quadro sem máscara (fora do padrão) derruba a conexão', unmasked.closed);

    const flood = await player('198.51.100.43');
    let blocked = 0;
    for (let i = 0; i < 16; i++) { const r = await flood.call('room:join', { roomId: crypto.randomBytes(16).toString('hex'), name: 'Bot' }); if (/Muitas tentativas/.test(r.error || '')) blocked++; }
    check(M, 'Tentativas de entrada limitadas por endereço', blocked >= 4, `${blocked} de 16 bloqueadas`);
    const conns = [];
    for (let i = 0; i < 10; i++) conns.push(await player('198.51.100.44'));
    const openCount = conns.filter(c => c.open).length;
    check(M, 'Conexões por endereço limitadas', openCount === 8, `${openCount} de 10 aceitas`);
    conns.forEach(c => c.close());
    const replies = await Promise.all(Array.from({ length: 400 }, () => bia.call('room:state:get', {}, 8000)));
    const refused = replies.filter(r => !r.ok).length;
    check(M, 'Rajada de mensagens é freada (recusa e depois desconexão)', refused > 200, `${refused} de 400 recusadas; conexão ${bia.closed ? 'encerrada' : 'aberta'}`);
    await sleep(3200);

    // ---------- Reconexão ----------
    const R = 'Reconexão';
    const membersBefore = (await host.call('room:state:get', {})).participants.length;
    ana.close();
    await sleep(200);
    const ana2 = await player('198.51.100.20');
    const back = await ana2.call('room:join', { roomId: approved.roomId, name: 'Ana', memberSecret: approved.memberSecret });
    const membersAfter = (await host.call('room:state:get', {})).participants.length;
    check(R, 'Jogador volta com a credencial, sem nova aprovação', back.ok && back.memberId === approved.memberId, back.error || '');
    check(R, 'Reconexão não duplica participantes', membersBefore === membersAfter, `${membersBefore} → ${membersAfter}`);
    check(R, 'Ficha do jogador continua lá depois de reconectar', back.ok && back.state.sheets.some(s => s.id === 'ficha-ana'));
    const stolen = await player('198.51.100.99');
    const fake = await stolen.call('room:join', { roomId: approved.roomId, name: 'Ana', memberSecret: 'a'.repeat(48) });
    check(R, 'Credencial inventada não reconecta', !fake.ok, fake.error);

    // ---------- Revogação ----------
    const V = 'Revogação';
    const kick = await host.call('room:member:kick', { memberId: approved.memberId, ban: false });
    const kicked = await ana2.waitEvent('room:kicked');
    await sleep(700);
    check(V, 'Jogador removido é avisado e desconectado', kick.ok && !!kicked && ana2.closed);
    const ana3 = await player('198.51.100.20');
    const reuse = await ana3.call('room:join', { roomId: approved.roomId, name: 'Ana', memberSecret: approved.memberSecret });
    check(V, 'Credencial de jogador removido deixa de valer', !reuse.ok, reuse.error);
    await host.call('room:member:kick', { memberId: biaOk.memberId, ban: true });
    await sleep(700);
    const biaBack = await player('198.51.100.30');
    check(V, 'Jogador bloqueado não consegue nem conectar', !biaBack.open, 'status ' + biaBack.status);
    const oldInvite = created.invite;
    const rot = await host.call('room:invite:rotate', {});
    const newcomer = await player('198.51.100.50');
    const old = await newcomer.call('room:join', { roomId: oldInvite, name: 'Novo' });
    check(V, 'Convite antigo para de funcionar depois de gerar outro', rot.ok && !old.ok, old.error);

    // ---------- Regressão: jogo continua funcionando ----------
    const J = 'Regressão';
    const t = await host.call('room:token:move', { id: 'heroi', gridX: 2, gridY: 1 });
    check(J, 'Mestre move miniatura', t.ok, t.error || '');
    const roll = await host.call('room:dice:roll', { rolls: [{ type: 'd20', count: 2, modifier: 3 }] });
    check(J, 'Rolagem de dados no servidor', roll.ok && roll.batch.dice.length === 2 && roll.batch.dice.every(d => d.face >= 1 && d.face <= 20));
    const combat = await host.call('room:combat:start', {});
    check(J, 'Combate e iniciativa', combat.ok && combat.combat.order.length === 2, combat.error || '');
    const next = await host.call('room:combat:next', {});
    const stop = await host.call('room:combat:stop', {});
    check(J, 'Passar turno e encerrar combate', next.ok && stop.ok);
    const chat = await host.call('room:chat:send', { text: 'Olá, mesa' });
    check(J, 'Chat', chat.ok);
    const hostSheet = await host.call('room:sheet:create', { sheet: sheet('npc-1', 'Capitão') });
    check(J, 'Mestre cria ficha', hostSheet.ok);
    const hostBack = await admin();
    const pendente = await player('198.51.100.70');
    await pendente.call('room:join', { roomId: rot.tunnel.link.split('room=')[1], name: 'Duda' });
    const rejoin = await hostBack.call('room:join', { roomId: created.roomId, hostKey: created.hostKey });
    const again2 = await hostBack.waitEvent('room:requests', 2000, l => l.some(r => r.name === 'Duda'));
    check(J, 'Pedidos pendentes reaparecem quando o mestre recarrega a janela', !!again2);
    check(J, 'Mestre reabre a janela e volta à própria mesa', rejoin.ok && rejoin.role === 'host' && rejoin.invite === rot.tunnel.link.split('room=')[1]);


    // ---------- Achados da revisão independente ----------
    const RV = 'Revisão';
    const currentInvite = () => rot.tunnel.link.split('room=')[1];
    async function approveNew(ip, name) {
      const p = await player(ip);
      await p.call('room:join', { roomId: currentInvite(), name });
      const list = await hostBack.waitEvent('room:requests', 3000, l => l.some(r => r.name === name));
      await hostBack.call('room:request:approve', { requestId: list.find(r => r.name === name).id });
      const ok = await p.waitEvent('room:join:approved');
      return { p, ok };
    }
    // limite de tentativas não bloqueia quem volta com credencial
    const eva = await approveNew('198.51.100.80', 'Eva');
    eva.p.close();
    const spam80 = await player('198.51.100.80');
    for (let i = 0; i < 14; i++) await spam80.call('room:join', { roomId: crypto.randomBytes(16).toString('hex'), name: 'x' });
    const eva2 = await player('198.51.100.80');
    const evaBack = await eva2.call('room:join', { roomId: eva.ok.roomId, name: 'Eva', memberSecret: eva.ok.memberSecret });
    check(RV, 'Reconexão com credencial não é barrada pelo limite de tentativas', evaBack.ok, evaBack.error || '');
    spam80.close();
    // novo convite recusa pedidos feitos com o antigo
    const fabio = await player('198.51.100.81');
    await fabio.call('room:join', { roomId: currentInvite(), name: 'Fabio' });
    await hostBack.waitEvent('room:requests', 3000, l => l.some(r => r.name === 'Fabio'));
    const rot2 = await hostBack.call('room:invite:rotate', {});
    rot.tunnel = rot2.tunnel;
    const fabioDenied = await fabio.waitEvent('room:join:denied');
    check(RV, 'Novo convite recusa os pedidos feitos com o antigo', !!fabioDenied, fabioDenied?.reason);
    // bloquear derruba pedidos do mesmo endereço
    const intrusa = await player('198.51.100.80');
    await intrusa.call('room:join', { roomId: currentInvite(), name: 'Eva de novo' });
    await hostBack.waitEvent('room:requests', 3000, l => l.some(r => r.name === 'Eva de novo'));
    await hostBack.call('room:member:kick', { memberId: eva.ok.memberId, ban: true });
    const afterBan = await hostBack.waitEvent('room:requests', 3000, l => !l.some(r => r.name === 'Eva de novo'));
    await sleep(300);
    check(RV, 'Bloquear também derruba pedidos e conexões do mesmo endereço', !!afterBan && intrusa.closed);
    // conexões que não entram são fechadas; meia conexão libera a vaga
    const idle = await player('198.51.100.82');
    await sleep(2600);
    check(RV, 'Conexão que não pede entrada é fechada', idle.closed);
    const half = [];
    for (let i = 0; i < 8; i++) half.push(await player('198.51.100.83'));
    half.forEach(h => h.end());
    await sleep(400);
    const ninth = await player('198.51.100.83');
    check(RV, 'Conexão encerrada pela metade libera a vaga na hora', ninth.open, 'status ' + ninth.status);
    ninth.close();
    // contrapressão: cliente que não lê não enche a memória do servidor
    const bigMap = 'data:image/png;base64,' + 'A'.repeat(6 * 1024 * 1024);
    const asset = await hostBack.call('room:map:asset', { dataURL: bigMap }, 15000);
    const gil = await approveNew('198.51.100.84', 'Gil');
    const before = rss(srv.proc.pid);
    const slow = await player('198.51.100.84', true);
    await slow.call('room:join', { roomId: gil.ok.roomId, name: 'Gil', memberSecret: gil.ok.memberSecret }, 300);
    for (let i = 0; i < 85; i++) slow.sendRaw(JSON.stringify({ id: 100 + i, event: 'room:asset:get', data: { id: asset.id } }));
    await sleep(2500);
    const after = rss(srv.proc.pid);
    check(RV, 'Jogador que não lê respostas não enche a memória do servidor', asset.ok && after - before < 150, `memória ${before.toFixed(0)} → ${after.toFixed(0)} MB`);
    slow.close();
    // PDF pesado não trava a partida
    const zlib = await import('node:zlib');
    const stream = zlib.deflateSync(Buffer.from('/T/a '.repeat(1600000), 'latin1'));
    let pdf = Buffer.from('%PDF-1.4\n', 'latin1');
    for (let i = 0; i < 5; i++) pdf = Buffer.concat([pdf, Buffer.from(`${i + 1} 0 obj\n<< /Filter /FlateDecode /Length ${stream.length} >>\nstream\n`, 'latin1'), stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    const pdfStart = Date.now();
    const pdfReq = publicHttp('/api/sheet/parse', { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-Garu-Member': gil.ok.memberSecret }, body: pdf });
    let worst = 0;
    while (Date.now() - pdfStart < 1500) { const t0 = Date.now(); await hostBack.call('room:state:get', {}); worst = Math.max(worst, Date.now() - t0); await sleep(100); }
    const pdfRes = await pdfReq;
    check(RV, 'PDF pesado é lido em outra thread sem travar a partida', worst < 400 && pdfRes.status > 0, `pior resposta ${worst} ms; PDF ${pdfRes.status} em ${Date.now() - pdfStart} ms`);
    check(RV, 'Endereço de erro do cloudflared (api.trycloudflare.com) não vira link', /teste-gargoyle/.test(rot.tunnel.link));

    // ---------- Encerramento ----------
    const X = 'Encerramento';
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
    const watcher = await player('198.51.100.60');
    const closeRes = await hostBack.call('room:close', {});
    await sleep(1500);
    check(X, 'Encerrar a mesa desliga o túnel', closeRes.ok && !alive(pid));
    check(X, 'Encerrar a mesa derruba as conexões públicas', watcher.closed);
    const afterClose = await publicHttp('/');
    check(X, 'Porta pública volta a recusar tudo', afterClose.status === 421);
    const status = JSON.parse((await adminHttp('/api/network')).body);
    check(X, 'Nenhuma mesa ativa depois de encerrar', status.roomActive === false && status.tunnel.state === 'desligado');

    // desligar o servidor com mesa aberta também desliga o túnel
    const again = await admin();
    await again.call('room:create', { session: session(), name: 'Mesa 2', hostName: 'Mestre' });
    await waitTunnel();
    await again.call('room:leave', {});
    await sleep(1500);
    const afterLeave = JSON.parse((await adminHttp('/api/network')).body);
    check(X, 'Mestre saindo encerra a mesa (não fica presa aberta)', afterLeave.roomActive === false && afterLeave.tunnel.state === 'desligado');
    await again.call('room:create', { session: session(), name: 'Mesa 3', hostName: 'Mestre' });
    await waitTunnel();
    const pid2 = Number(fs.readFileSync(PID_FILE, 'utf8'));
    srv.proc.kill('SIGTERM');
    await sleep(800);
    check(X, 'Fechar o servidor desliga o túnel junto', !alive(pid2));

    // ---------- Electron (verificação estática do código) ----------
    const E2 = 'Electron (estático)';
    const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
    const prefs = [...main.matchAll(/webPreferences:\s*\{([^}]*)\}/g)].map(m => m[1]);
    check(E2, 'Todas as janelas com contextIsolation, sandbox, sem nodeIntegration', prefs.length >= 2 && prefs.every(p => /contextIsolation:\s*true/.test(p) && /sandbox:\s*true/.test(p) && /nodeIntegration:\s*false/.test(p) && !/preload/.test(p)));
    check(E2, 'Nenhuma ponte IPC exposta à página', !/ipcMain|contextBridge|preload/.test(main));
    check(E2, 'Permissões do navegador negadas por padrão', /setPermissionRequestHandler/.test(main) && /setPermissionCheckHandler/.test(main));
    check(E2, 'Navegação e janelas travadas em todo conteúdo', /web-contents-created/.test(main) && /will-navigate/.test(main) && /will-redirect/.test(main));
    check(E2, 'Links externos só por https', /protocol === 'https:'/.test(main));
    check(E2, 'Atualizador não aceita versão mais antiga', /allowDowngrade = false/.test(main));
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const major = Number(String(pkg.devDependencies.electron).split('.')[0]);
    check(E2, 'Electron em versão com suporte (43 ou mais)', major >= 43, pkg.devDependencies.electron);
    check(E2, 'Dependências com versão exata', Object.values({ ...pkg.dependencies, ...pkg.devDependencies }).every(v => /^\d+\.\d+\.\d+$/.test(v)));
  } finally {
    try { srv.proc.kill('SIGTERM'); } catch (_) {}
    try { fs.unlinkSync(PID_FILE); } catch (_) {}
  }
  console.log(`\n${total - failures} de ${total} testes passaram.`);
  if (failures) { console.log('\nRegistro do servidor:\n' + srv.log().slice(-3000)); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
