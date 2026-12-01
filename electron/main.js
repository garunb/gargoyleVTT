'use strict';
// Processo principal: liga o servidor do VTT só em 127.0.0.1, abre a janela
// com permissões mínimas e cuida das atualizações sem interromper a partida.
// O túnel da Cloudflare é ligado e desligado pelo próprio servidor, só quando
// o mestre cria a mesa online.
const { app, BrowserWindow, Menu, dialog, shell, session, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (_) { autoUpdater = null; }

const ADMIN_PORT = 47300;
const PUBLIC_PORT = 47301;
const ORIGIN = `http://127.0.0.1:${ADMIN_PORT}`;
const APP_DIR = path.join(__dirname, '..', 'app');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

let mainWindow = null;
let launcher = null;
let server = null;
let serverReady = false;
let quitting = false;
let updateReady = null;

const sleep = ms => new Promise(r => setTimeout(r, ms));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = mainWindow || launcher;
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start);
}

// ---------- Servidor ----------

function getJSON(pathname) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port: ADMIN_PORT, path: pathname, headers: { Host: `127.0.0.1:${ADMIN_PORT}` } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', d => { if (body.length < 100000) body += d; });
      res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(body) : null); } catch (_) { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(1500, () => { req.destroy(); resolve(null); });
  });
}

function portInUse(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/' }, res => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => { req.destroy(); resolve(false); });
  });
}

function cloudflaredPath() {
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const file = app.isPackaged
    ? path.join(process.resourcesPath, 'cloudflared', name)
    : path.join(__dirname, '..', 'resources', 'cloudflared', name);
  return fs.existsSync(file) ? file : '';
}

async function startServer() {
  if (await portInUse(ADMIN_PORT) || await portInUse(PUBLIC_PORT)) {
    throw new Error(`Já existe um gargoyleVTT aberto neste computador (portas ${ADMIN_PORT} e ${PUBLIC_PORT}). Feche-o e abra o programa de novo.`);
  }
  const log = [];
  let exited = false;
  const env = { ...process.env, GARU_ADMIN_PORT: String(ADMIN_PORT), GARU_PUBLIC_PORT: String(PUBLIC_PORT), GARU_CLOUDFLARED: cloudflaredPath() };
  delete env.PORT;
  delete env.NODE_OPTIONS;
  server = utilityProcess.fork(path.join(APP_DIR, 'servidor.js'), [], {
    cwd: APP_DIR,
    stdio: 'pipe',
    serviceName: 'gargoyleVTT servidor',
    env
  });
  server.stdout?.on('data', d => { log.push(String(d)); if (log.length > 200) log.shift(); });
  server.stderr?.on('data', d => { log.push(String(d)); if (log.length > 200) log.shift(); });
  server.on('exit', () => {
    exited = true;
    server = null;
    if (serverReady && !quitting) {
      dialog.showErrorBox('gargoyleVTT', 'O servidor do VTT parou. O programa será fechado.\n\n' + log.join('').slice(-1500));
      app.quit();
    }
  });
  for (let i = 0; i < 80; i++) {
    if (exited) throw new Error('O servidor do VTT não conseguiu iniciar.\n\n' + log.join('').slice(-1500));
    if (await getJSON('/api/network')) { serverReady = true; return; }
    await sleep(250);
  }
  throw new Error('O servidor do VTT demorou demais para responder.');
}

async function stopServer() {
  const proc = server;
  if (!proc) return;
  try { proc.postMessage({ type: 'shutdown' }); } catch (_) {}
  for (let i = 0; i < 20 && server; i++) await sleep(100);
  if (server) { try { server.kill(); } catch (_) {} }
  server = null;
}

// ---------- Segurança das janelas ----------

function isAppUrl(url) {
  try { return new URL(url).origin === ORIGIN; } catch (_) { return false; }
}

function openOutside(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') shell.openExternal(u.href);
  } catch (_) {}
}

function harden(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1280,
          height: 720,
          backgroundColor: '#000000',
          autoHideMenuBar: true,
          icon: ICON,
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
        }
      };
    }
    openOutside(url);
    return { action: 'deny' };
  });
  const guard = (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openOutside(url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', event => event.preventDefault());
}

function setupSessionSecurity() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(details.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => ALLOWED_PERMISSIONS.has(permission) && origin === ORIGIN);
  ses.setDevicePermissionHandler(() => false);
  app.on('web-contents-created', (_, contents) => harden(contents));
}

// Tela inicial: escolhe entre jogar local ou online e abre a janela da mesa.
function createLauncher() {
  launcher = new BrowserWindow({
    width: 560,
    height: 420,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: 'gargoyleVTT',
    backgroundColor: '#0b090e',
    icon: ICON,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
  });
  launcher.setMenu(null);
  launcher.once('ready-to-show', () => launcher.show());
  launcher.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) return;
    event.preventDefault();
    const mode = new URL(url).searchParams.get('modo') === 'online' ? 'online' : 'local';
    if (!mainWindow) createWindow(mode);
    launcher.close();
  });
  launcher.on('closed', () => { launcher = null; });
  launcher.loadURL(ORIGIN + '/inicio.html');
}

function createWindow(mode = 'local') {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'gargoyleVTT',
    backgroundColor: '#0b090e',
    icon: ICON,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
  });
  mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); });
  let closeConfirmed = false;
  mainWindow.on('close', async event => {
    if (quitting || closeConfirmed) return;
    event.preventDefault();
    const status = await getJSON('/api/network');
    if (!status?.roomActive || !status.players) {
      closeConfirmed = true;
      mainWindow?.close();
    } else {
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Fechar e encerrar a mesa', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        title: 'Mesa online aberta',
        message: 'Há jogadores conectados.',
        detail: 'Fechar o programa encerra a mesa e desconecta todos.'
      });
      if (answer.response === 0) { quitting = true; app.quit(); }
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(ORIGIN + '/?modo=' + mode);
}

// ---------- Menu ----------

function buildMenu() {
  const template = [
    {
      label: 'gargoyleVTT',
      submenu: [
        { label: 'Recarregar', accelerator: 'F5', click: () => mainWindow?.webContents.reload() },
        { label: 'Tela cheia', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Abrir pasta de dados', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        { label: 'Sair', role: 'quit' }
      ]
    },
    {
      label: 'Ajuda',
      submenu: [
        { label: 'Procurar atualizações', enabled: app.isPackaged && !!autoUpdater, click: () => checkUpdates(true) },
        { label: 'Ferramentas de desenvolvedor', accelerator: 'F12', click: () => mainWindow?.webContents.toggleDevTools() },
        { type: 'separator' },
        { label: `Versão ${app.getVersion()}`, enabled: false }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Atualizações ----------

let manualCheck = false;

async function offerRestart() {
  if (!updateReady || !mainWindow) return;
  const status = await getJSON('/api/network');
  if (status?.roomActive) return; // instala ao fechar o programa, sem interromper a partida
  const answer = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    buttons: ['Reiniciar agora', 'Depois'],
    defaultId: 0,
    cancelId: 1,
    title: 'Atualização pronta',
    message: `A versão ${updateReady} foi baixada.`,
    detail: 'Se escolher Depois, ela será instalada quando você fechar o programa.'
  });
  if (answer.response === 0) {
    quitting = true;
    await stopServer();
    autoUpdater.quitAndInstall();
  } else {
    updateReady = null;
  }
}

function setupUpdates() {
  if (!app.isPackaged || !autoUpdater) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('update-downloaded', info => { updateReady = info.version; offerRestart(); });
  autoUpdater.on('error', () => {
    if (!manualCheck) return;
    manualCheck = false;
    dialog.showErrorBox('Atualizações', 'Não foi possível procurar atualizações. Confira sua internet.');
  });
  checkUpdates(false);
  setInterval(() => checkUpdates(false), 4 * 60 * 60 * 1000);
}

async function checkUpdates(manual) {
  if (!app.isPackaged || !autoUpdater) return;
  manualCheck = manual;
  try {
    const result = await autoUpdater.checkForUpdates();
    if (!manual) return;
    const latest = result?.updateInfo?.version;
    if (!latest || latest === app.getVersion()) {
      dialog.showMessageBox(mainWindow, { type: 'info', title: 'Atualizações', message: `Você já está na versão mais recente (${app.getVersion()}).` });
    } else if (updateReady) {
      offerRestart();
    } else {
      dialog.showMessageBox(mainWindow, { type: 'info', title: 'Atualizações', message: `Baixando a versão ${latest}. Aviso quando terminar.` });
    }
  } catch (_) {
    if (manual) dialog.showErrorBox('Atualizações', 'Não foi possível procurar atualizações. Confira sua internet.');
  } finally {
    if (!manual) manualCheck = false;
  }
}

// ---------- Início e fim ----------

async function start() {
  setupSessionSecurity();
  buildMenu();
  try {
    await startServer();
  } catch (error) {
    dialog.showErrorBox('gargoyleVTT', error.message);
    quitting = true;
    await stopServer();
    app.quit();
    return;
  }
  createLauncher();
  setupUpdates();
}

let cleaned = false;
app.on('before-quit', event => {
  quitting = true;
  if (cleaned) return;
  event.preventDefault();
  stopServer().finally(() => { cleaned = true; app.quit(); });
});
app.on('window-all-closed', () => app.quit());
