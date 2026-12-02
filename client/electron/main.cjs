'use strict';
/**
 * 念念 desktop shell.
 * - Serves the bundled UI from a private, secure `app://` origin (no remote content, no Node in renderers).
 * - Keeps the encryption engine alive in the (possibly hidden) main window; closing tucks it into the corner.
 * - A transparent, always-on-top companion lives at the screen edge: a knot you can hover, click, hold and drag;
 *   incoming moments bloom out of it as cards. Clicks pass through everything except the knot itself.
 * - Protects the local data key with Windows DPAPI via safeStorage.
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, net, protocol, safeStorage, screen, session, shell } = require('electron');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DIST = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://nian';
const HIDDEN = process.argv.includes('--hidden');
const ICON = path.join(__dirname, 'icons', 'icon.png');
const TRAY = path.join(__dirname, 'icons', 'tray.png');

const DOCK_W = 400;
const DOCK_H = 620;
const ORB = 60;
const EDGE = 18; // gap between the knot and the screen edge
const INSET = EDGE + ORB / 2;

app.setAppUserModelId('app.nian.desktop');
// Development runs never touch an installed copy's data (or its single-instance lock).
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'nian-dev'));
if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

let main = null;
let dock = null;
let tray = null;
let quitting = false;
let popupsEnabled = true;
let dockReady = false;
let dockAlerting = false;
let dockState = null;
let dockLayoutSent = null;
let drag = null;
let snapTimer = null;
let retractTimer = null;
const dockPrefs = { enabled: true, x: null, y: null };

const PRESETS = [
  ['knot', '念一下 🪢'],
  ['miss', '想你了 💗'],
  ['hug', '抱抱 🫂'],
  ['night', '晚安，好梦 🌙'],
  ['morning', '早安 ☀️'],
  ['eat', '今晚吃什么 🍜'],
  ['home', '到家了 🏠'],
];

const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));

function serve() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host !== 'nian') return new Response('not found', { status: 404 });
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST + path.sep) && file !== DIST) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function harden() {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'notifications' || perm === 'clipboard-sanitized-write'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'notifications' || perm === 'clipboard-sanitized-write');
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => {
      if (!url.startsWith(ORIGIN) && !(process.env.NIAN_URL && !app.isPackaged)) e.preventDefault();
    });
    wc.on('will-attach-webview', (e) => e.preventDefault());
  });
}

const prefs = (preload) => ({
  preload: path.join(__dirname, preload),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  spellcheck: false,
  devTools: !app.isPackaged,
  backgroundThrottling: false,
});

// ---------------------------------------------------------------- main window

function createMain() {
  main = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: '念念',
    icon: ICON,
    backgroundColor: '#08070c',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#f6f0e9', height: 40 },
    webPreferences: prefs('preload.cjs'),
  });
  main.removeMenu();
  // Development-only hooks (ignored in packaged builds): load a custom URL and/or capture a screenshot.
  const devUrl = !app.isPackaged && process.env.NIAN_URL;
  main.loadURL(devUrl || `${ORIGIN}/index.html`);
  if (!app.isPackaged && process.env.NIAN_SHOT) {
    const [w, h] = (process.env.NIAN_SIZE || '420x880').split('x').map(Number);
    main.setContentSize(w, h);
    setTimeout(async () => {
      const img = await main.webContents.capturePage();
      fs.writeFileSync(process.env.NIAN_SHOT, /\.jpe?g$/i.test(process.env.NIAN_SHOT) ? img.toJPEG(88) : img.toPNG());
      quitting = true;
      app.quit();
    }, Number(process.env.NIAN_DELAY || 5000));
  }
  main.once('ready-to-show', () => {
    if (!HIDDEN) main.show();
    syncDock();
  });
  main.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      main.hide();
      if (dockPrefs.enabled) dock?.webContents.send('dock-absorb');
    }
  });
  for (const ev of ['show', 'hide', 'minimize', 'restore']) main.on(ev, () => syncDock());
}

function mainShown() {
  return !!main && main.isVisible() && !main.isMinimized();
}

function showMain(cmd) {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
  if (cmd) main.webContents.send('command', cmd);
}

// ---------------------------------------------------------------- corner companion

function prefsFile() {
  return path.join(app.getPath('userData'), 'dock.json');
}
function loadDockPrefs() {
  try {
    const p = JSON.parse(fs.readFileSync(prefsFile(), 'utf8'));
    if (typeof p.enabled === 'boolean') dockPrefs.enabled = p.enabled;
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) Object.assign(dockPrefs, { x: p.x, y: p.y });
  } catch {
    /* first run */
  }
}
function saveDockPrefs() {
  try {
    fs.writeFileSync(prefsFile(), JSON.stringify(dockPrefs), { mode: 0o600 });
  } catch {
    /* non-fatal */
  }
}

/** Where the knot's centre sits on screen, clamped to the work area of its display. */
function orbCenter(x = dockPrefs.x, y = dockPrefs.y) {
  const d = x == null ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
  const wa = d.workArea;
  if (x == null || y == null) {
    x = wa.x + wa.width - INSET - 8;
    y = wa.y + wa.height - INSET - 8;
  }
  return { x: clamp(x, wa.x + INSET, wa.x + wa.width - INSET), y: clamp(y, wa.y + INSET, wa.y + wa.height - INSET), wa };
}

/** Window bounds that put the knot in the corner facing the screen edge, so cards open toward the centre. */
function dockGeometry(c, force) {
  const { wa } = c;
  const h = force?.h ?? (c.x > wa.x + wa.width / 2 ? 'right' : 'left');
  const v = force?.v ?? (c.y > wa.y + wa.height / 2 ? 'bottom' : 'top');
  const pad = EDGE + ORB / 2;
  const wx = clamp(h === 'right' ? c.x + pad - DOCK_W : c.x - pad, wa.x, wa.x + wa.width - DOCK_W);
  const wy = clamp(v === 'bottom' ? c.y + pad - DOCK_H : c.y - pad, wa.y, wa.y + wa.height - DOCK_H);
  return {
    bounds: { x: Math.round(wx), y: Math.round(wy), width: DOCK_W, height: DOCK_H },
    layout: { h, v, ox: Math.round(c.x - wx), oy: Math.round(c.y - wy), orb: dockPrefs.enabled },
  };
}

function placeDock(c, force) {
  if (!dock) return;
  const g = dockGeometry(c, force);
  dock.setBounds(g.bounds);
  const key = JSON.stringify(g.layout);
  if (key !== dockLayoutSent) {
    dockLayoutSent = key;
    dock.webContents.send('dock-layout', g.layout);
  }
}

function createDock() {
  dock = new BrowserWindow({
    ...dockGeometry(orbCenter()).bounds,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    title: '念念',
    webPreferences: prefs('dock-preload.cjs'),
  });
  dock.setAlwaysOnTop(true, 'floating');
  dock.setVisibleOnAllWorkspaces(true);
  dock.setIgnoreMouseEvents(true, { forward: true });
  dock.loadURL(`${ORIGIN}/index.html#dock`);
}

/** The companion shows while the main window is tucked away, or while it has something to say. */
function syncDock() {
  if (!dock || !dockReady) return;
  const want = (dockPrefs.enabled && !mainShown()) || dockAlerting;
  clearTimeout(retractTimer);
  if (want) {
    dock.setAlwaysOnTop(true, dockAlerting ? 'screen-saver' : 'floating');
    if (!dock.isVisible()) {
      dockLayoutSent = null;
      placeDock(orbCenter());
      dock.showInactive();
    } else placeDock(orbCenter());
  } else if (dock.isVisible()) {
    dock.webContents.send('dock-retract');
    retractTimer = setTimeout(() => {
      dock.setIgnoreMouseEvents(true, { forward: true });
      dock.hide();
    }, 300);
  }
}

function setDockEnabled(v) {
  dockPrefs.enabled = !!v;
  saveDockPrefs();
  dockLayoutSent = null;
  if (dock?.isVisible()) placeDock(orbCenter());
  syncDock();
  refreshTray();
}

function snapDock() {
  // Settle against the nearest vertical edge with a short ease-out glide.
  const from = orbCenter();
  const { wa } = from;
  const tx = from.x < wa.x + wa.width / 2 ? wa.x + INSET : wa.x + wa.width - INSET;
  const target = { x: tx, y: from.y };
  const t0 = Date.now();
  clearInterval(snapTimer);
  snapTimer = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / 220);
    const e = 1 - Math.pow(1 - k, 3);
    const c = orbCenter(from.x + (target.x - from.x) * e, target.y);
    placeDock(c, k < 1 ? drag?.force : undefined);
    if (k >= 1) {
      clearInterval(snapTimer);
      Object.assign(dockPrefs, { x: target.x, y: target.y });
      saveDockPrefs();
      placeDock(orbCenter());
    }
  }, 16);
}

// ---------------------------------------------------------------- tray

function refreshTray() {
  if (!tray) return;
  const auto = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开念念', click: () => showMain() },
      { label: '快速一念', submenu: PRESETS.map(([id, label]) => ({ label, click: () => main?.webContents.send('command', { type: 'quick', arg: id }) })) },
      { label: '新的嘱托', click: () => showMain({ type: 'tab', arg: 'remind' }) },
      { type: 'separator' },
      { label: '桌面挂件', type: 'checkbox', checked: dockPrefs.enabled, click: (i) => setDockEnabled(i.checked) },
      { label: '勿扰一小时', click: () => main?.webContents.send('command', { type: 'mute', arg: '60' }) },
      { label: '开机启动', type: 'checkbox', checked: auto, click: (i) => setAutostart(i.checked).then(refreshTray) },
      { type: 'separator' },
      { label: '退出', click: () => { quitting = true; app.quit(); } },
    ]),
  );
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(TRAY));
  tray.setToolTip('念念');
  refreshTray();
  tray.on('click', () => showMain());
}

async function setAutostart(on) {
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

async function dataKey() {
  const file = path.join(app.getPath('userData'), 'vault.key');
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('OS key store unavailable');
  if (fs.existsSync(file)) {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(fs.readFileSync(file));
    if (shouldReEncrypt) fs.writeFileSync(file, await safeStorage.encryptStringAsync(result), { mode: 0o600 });
    return result;
  }
  const key = randomBytes(32).toString('base64url');
  fs.writeFileSync(file, await safeStorage.encryptStringAsync(key), { mode: 0o600 });
  return key;
}

// ---------------------------------------------------------------- ipc

function ipc() {
  const fromMain = (e) => main && e.sender === main.webContents;
  const fromDock = (e) => dock && e.sender === dock.webContents;
  ipcMain.handle('data-key', (e) => (fromMain(e) ? dataKey() : null));
  ipcMain.handle('device-name', () => `${os.hostname()} · Windows`);
  ipcMain.handle('is-focused', () => !!main && main.isVisible() && main.isFocused());
  ipcMain.handle('autostart-get', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('autostart-set', (e, v) => fromMain(e) && setAutostart(!!v));
  ipcMain.handle('dock-get', () => dockPrefs.enabled);
  ipcMain.handle('dock-set', (e, v) => fromMain(e) && setDockEnabled(!!v));
  ipcMain.handle('version', () => app.getVersion());
  ipcMain.handle('save-file', async (e, name, dataUrl) => {
    if (!fromMain(e) || typeof dataUrl !== 'string') return false;
    const m = dataUrl.match(/^data:([^;,]+)(;charset=[^;,]+)?(;base64)?,(.*)$/s);
    if (!m) return false;
    const { canceled, filePath } = await dialog.showSaveDialog(main, { defaultPath: path.basename(String(name)) });
    if (canceled || !filePath) return false;
    fs.writeFileSync(filePath, m[3] ? Buffer.from(m[4], 'base64') : Buffer.from(decodeURIComponent(m[4]), 'utf8'));
    return true;
  });

  // Alerts from the engine (main window) when it is not in front.
  ipcMain.on('island-show', (e, a) => {
    if (!fromMain(e) || !a) return;
    if (!popupsEnabled || !dock || !dockReady) {
      new Notification({ title: String(a.title), body: `${a.emoji} ${a.body}`, icon: ICON, silent: true }).on('click', () => showMain()).show();
      return;
    }
    dockAlerting = true;
    syncDock();
    dock.webContents.send('dock-alert', a);
    if (!mainShown()) main.flashFrame(true);
  });
  ipcMain.on('island-action', (e, a) => {
    if (!fromDock(e)) return;
    main?.webContents.send('island-action', a);
    if (a?.action === 'open') showMain();
  });

  ipcMain.on('dock-ready', (e) => {
    if (!fromDock(e)) return;
    dockReady = true;
    dockLayoutSent = null;
    if (dockState) dock.webContents.send('dock-state', dockState);
    syncDock();
  });
  ipcMain.on('dock-state', (e, s) => {
    if (!fromMain(e) || !s || typeof s !== 'object') return;
    dockState = s;
    if (dockReady) dock.webContents.send('dock-state', s);
    tray?.setToolTip(s.unread ? `念念 · ${s.unread} 条新的念` : '念念');
  });
  ipcMain.on('dock-idle', (e) => {
    if (!fromDock(e)) return;
    dockAlerting = false;
    syncDock();
  });
  ipcMain.on('dock-hit', (e, on) => {
    if (!fromDock(e)) return;
    if (on) dock.setIgnoreMouseEvents(false);
    else if (!drag) dock.setIgnoreMouseEvents(true, { forward: true });
  });
  ipcMain.on('dock-drag', (e, phase, x, y) => {
    if (!fromDock(e) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (phase === 'start') {
      clearInterval(snapTimer);
      const c = orbCenter();
      const g = dockGeometry(c);
      drag = { sx: x, sy: y, cx: c.x, cy: c.y, force: { h: g.layout.h, v: g.layout.v } };
    } else if (drag && phase === 'move') {
      const c = orbCenter(drag.cx + x - drag.sx, drag.cy + y - drag.sy);
      dockPrefs.x = c.x;
      dockPrefs.y = c.y;
      placeDock(c, drag.force);
    } else if (drag && phase === 'end') {
      snapDock();
      drag = null;
    }
  });
  ipcMain.on('dock-cmd', (e, c) => {
    if (!fromDock(e) || !c || typeof c.type !== 'string') return;
    const arg = c.arg == null ? undefined : String(c.arg);
    if (c.type === 'open') showMain();
    else if (c.type === 'tab') showMain({ type: 'tab', arg });
    else if (c.type === 'compose') showMain({ type: 'compose' });
    else if (c.type === 'quick' || c.type === 'mute') main?.webContents.send('command', { type: c.type, arg, from: 'dock' });
  });
  ipcMain.on('dock-menu', (e) => {
    if (!fromDock(e)) return;
    Menu.buildFromTemplate([
      { label: '打开念念', click: () => showMain() },
      { label: '写一句…', click: () => showMain({ type: 'compose' }) },
      { label: '勿扰一小时', click: () => main?.webContents.send('command', { type: 'mute', arg: '60' }) },
      { type: 'separator' },
      { label: '收起挂件', click: () => setDockEnabled(false) },
      { label: '退出念念', click: () => { quitting = true; app.quit(); } },
    ]).popup({ window: dock });
  });

  ipcMain.on('notify', (e, t, b) => fromMain(e) && new Notification({ title: String(t), body: String(b), icon: ICON }).show());
  ipcMain.on('open-external', (_e, url) => /^https:\/\//.test(url) && shell.openExternal(url));
  ipcMain.on('set-island', (e, v) => fromMain(e) && (popupsEnabled = !!v));
  ipcMain.on('badge', (e, n) => fromMain(e) && main.setOverlayIcon(null, n ? `${n}` : ''));
}

app.on('second-instance', () => showMain());
app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  loadDockPrefs();
  serve();
  harden();
  ipc();
  createMain();
  createDock();
  buildTray();
  globalShortcut.register('CommandOrControl+Alt+N', () => main?.webContents.send('command', { type: 'quick', arg: 'knot' }));
  globalShortcut.register('CommandOrControl+Alt+M', () => (main?.isVisible() && main.isFocused() ? main.hide() : showMain()));
  screen.on('display-metrics-changed', () => dock?.isVisible() && placeDock(orbCenter()));
  screen.on('display-removed', () => dock?.isVisible() && placeDock(orbCenter()));
  if (!app.isPackaged && process.env.NIAN_SELFTEST) selftest(process.env.NIAN_SELFTEST);
});

/** Development-only: drive the corner companion through its states and capture each one. */
async function selftest(dir) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => {
    const img = await dock.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
    console.log(`[selftest] ${name}: visible=${dock.isVisible()} bounds=${JSON.stringify(dock.getBounds())} layout=${dockLayoutSent}`);
  };
  const ipcLog = (ch) => ipcMain.on(ch, (_e, ...a) => console.log(`[selftest] ipc ${ch} ${JSON.stringify(a)}`));
  ['dock-hit', 'dock-cmd', 'dock-idle', 'dock-drag'].forEach(ipcLog);
  await wait(5000);
  console.log(`[selftest] start: mainShown=${mainShown()} dockVisible=${dock.isVisible()}`);
  main.close(); // tucks into the corner
  await wait(1500);
  await shot('1-tucked');
  const l = JSON.parse(dockLayoutSent);
  const move = (x, y) => dock.webContents.sendInputEvent({ type: 'mouseMove', x, y });
  move(20, 20);
  await wait(200);
  move(l.ox, l.oy);
  await wait(300);
  dock.webContents.sendInputEvent({ type: 'mouseDown', x: l.ox, y: l.oy, button: 'left', clickCount: 1 });
  await wait(80);
  dock.webContents.sendInputEvent({ type: 'mouseUp', x: l.ox, y: l.oy, button: 'left', clickCount: 1 });
  await wait(900);
  await shot('2-panel');
  move(20, 20);
  await wait(2200);
  await shot('3-panel-closed');
  dockAlerting = true;
  syncDock();
  dock.webContents.send('dock-alert', { key: 'st1', kind: 'thought', title: '小禾', body: '自检：从结里浮出来的一念', emoji: '🐻', effect: 'hearts', at: Date.now() });
  await wait(1400);
  await shot('4-alert');
  // Simulated drag to the top-left quadrant, then release: it should glide to the left edge and flip orientation.
  const wa = screen.getPrimaryDisplay().workArea;
  const c = orbCenter();
  drag = { sx: 0, sy: 0, cx: c.x, cy: c.y, force: JSON.parse(dockLayoutSent) };
  const tx = wa.x + wa.width * 0.3 - c.x;
  const ty = wa.y + wa.height * 0.3 - c.y;
  for (let i = 1; i <= 10; i++) {
    const p = orbCenter(c.x + (tx * i) / 10, c.y + (ty * i) / 10);
    Object.assign(dockPrefs, { x: p.x, y: p.y });
    placeDock(p, drag.force);
    await wait(16);
  }
  snapDock();
  drag = null;
  await wait(600);
  await shot('5-dragged');
  console.log(`[selftest] prefs=${JSON.stringify(dockPrefs)}`);
  showMain();
  await wait(800);
  console.log(`[selftest] after showMain: mainShown=${mainShown()} dockVisible=${dock.isVisible()} alerting=${dockAlerting}`);
  // restore default position for the next run
  Object.assign(dockPrefs, { x: null, y: null });
  saveDockPrefs();
  quitting = true;
  app.quit();
}
