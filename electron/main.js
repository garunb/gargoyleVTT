'use strict';
// Processo principal do aplicativo: liga o servidor do VTT, abre a janela,
// cuida do link público (Cloudflare) e das atualizações automáticas.
const { app, BrowserWindow, Menu, dialog, shell, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (_) { autoUpdater = null; }

const PORT = 47300;
const ORIGIN = `http://localhost:${PORT}`;
const APP_DIR = path.join(__dirname, '..', 'app');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');

let mainWindow = null;
let server = null;
let serverReady = false;
let tunnel = null;
let tunnelState = 'desligada';
let quitting = false;
let settings = {};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const dataDir = () => app.getPath('userData');
const publicUrlFile = () => path.join(dataDir(), 'garu-public-url.txt');
const settingsFile = () => path.join(dataDir(), 'config.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (_) { return {}; }
}
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (_) {}
}
function clearPublicUrl() {
  try { fs.unlinkSync(publicUrlFile()); } catch (_) {}
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}

// ---------- Servidor ----------

function ping() {
  return new Promise(resolve => {
    const req = http.get(`http://127.0.0.1:${PORT}/api/network`, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}

async function startServer() {
  if (await ping()) {
    throw new Error(`Já existe um servidor do gargoyleVTT aberto neste computador (porta ${PORT}). Feche-o e abra o programa de novo.`);
  }
  clearPublicUrl();
  const log = [];
  let exited = false;
  server = utilityProcess.fork(path.join(__dirname, 'servidor-inicio.js'), [], {
    cwd: APP_DIR,
    stdio: 'pipe',
    serviceName: 'gargoyleVTT servidor',
    env: { ...process.env, PORT: String(PORT), GARU_PUBLIC_URL_FILE: publicUrlFile() }
  });
  server.stdout?.on('data', d => log.push(String(d)));
  server.stderr?.on('data', d => log.push(String(d)));
  server.on('exit', () => {
    exited = true;
    server = null;
    if (serverReady && !quitting) {
      dialog.showErrorBox('gargoyleVTT', 'O servidor do VTT parou de funcionar. O programa será fechado.\n\n' + log.join('').slice(-1500));
      app.quit();
    }
  });
  for (let i = 0; i < 80; i++) {
    if (exited) throw new Error('O servidor do VTT não conseguiu iniciar.\n\n' + log.join('').slice(-1500));
    if (await ping()) { serverReady = true; return; }
    await sleep(250);
  }
  throw new Error('O servidor do VTT demorou demais para responder.');
}

// ---------- Mesa online (túnel da Cloudflare) ----------

function cloudflaredPath() {
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  return app.isPackaged
    ? path.join(process.resourcesPath, 'cloudflared', name)
    : path.join(__dirname, '..', 'resources', 'cloudflared', name);
}

function setTunnelState(state) {
  tunnelState = state;
  buildMenu();
}

function startTunnel() {
  if (tunnel) return;
  const bin = cloudflaredPath();
  if (!fs.existsSync(bin)) { setTunnelState('indisponível'); return; }
  if (process.platform !== 'win32') { try { fs.chmodSync(bin, 0o755); } catch (_) {} }
  clearPublicUrl();
  setTunnelState('conectando');
  const child = spawn(bin, ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'], { windowsHide: true });
  tunnel = child;
  let found = false;
  const onData = chunk => {
    if (found) return;
    const match = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!match) return;
    found = true;
    try { fs.writeFileSync(publicUrlFile(), match[0]); } catch (_) {}
    setTunnelState('ligada');
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', () => {});
  child.on('exit', () => {
    if (tunnel === child) tunnel = null;
    clearPublicUrl();
    if (!quitting) setTunnelState(settings.online === false ? 'desligada' : 'sem conexão');
  });
}

function stopTunnel() {
  const child = tunnel;
  tunnel = null;
  clearPublicUrl();
  if (child) { try { child.kill(); } catch (_) {} }
  setTunnelState('desligada');
}

// ---------- Janela ----------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'gargoyleVTT',
    backgroundColor: '#0b090e',
    icon: ICON,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(ORIGIN)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1280,
          height: 720,
          backgroundColor: '#000000',
          autoHideMenuBar: true,
          icon: ICON,
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
        }
      };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(ORIGIN)) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(ORIGIN + '/');
}

// ---------- Menu ----------

function buildMenu() {
  const status = {
    'ligada': 'Mesa online: ligada',
    'conectando': 'Mesa online: conectando…',
    'desligada': 'Mesa online: desligada',
    'sem conexão': 'Mesa online: sem conexão',
    'indisponível': 'Mesa online: indisponível nesta instalação'
  }[tunnelState] || 'Mesa online';
  const online = tunnelState === 'ligada' || tunnelState === 'conectando';
  const template = [
    {
      label: 'gargoyleVTT',
      submenu: [
        { label: 'Recarregar', accelerator: 'F5', click: () => mainWindow?.webContents.reload() },
        { label: 'Tela cheia', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Abrir pasta de dados', click: () => shell.openPath(dataDir()) },
        { type: 'separator' },
        { label: 'Sair', role: 'quit' }
      ]
    },
    {
      label: 'Mesa online',
      submenu: [
        { label: status, enabled: false },
        { type: 'separator' },
        online
          ? { label: 'Desligar mesa online', click: () => { settings.online = false; saveSettings(); stopTunnel(); } }
          : { label: 'Ligar mesa online', click: () => { settings.online = true; saveSettings(); startTunnel(); } }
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

function setupUpdates() {
  if (!app.isPackaged || !autoUpdater) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', async info => {
    const answer = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['Reiniciar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      title: 'Atualização pronta',
      message: `A versão ${info.version} foi baixada.`,
      detail: 'Se escolher Depois, ela será instalada quando você fechar o programa.'
    });
    if (answer.response === 0) {
      quitting = true;
      cleanup();
      autoUpdater.quitAndInstall();
    }
  });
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
  settings = readSettings();
  buildMenu();
  try {
    await startServer();
  } catch (error) {
    dialog.showErrorBox('gargoyleVTT', error.message);
    quitting = true;
    cleanup();
    app.quit();
    return;
  }
  createWindow();
  if (settings.online !== false) startTunnel();
  setupUpdates();
}

function cleanup() {
  if (tunnel) { try { tunnel.kill(); } catch (_) {} tunnel = null; }
  clearPublicUrl();
  if (server) { try { server.kill(); } catch (_) {} server = null; }
}

app.on('before-quit', () => { quitting = true; cleanup(); });
app.on('window-all-closed', () => app.quit());
