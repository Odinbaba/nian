'use strict';
/**
 * 念念 desktop shell.
 * - Serves the bundled UI from a private, secure `app://` origin (no remote content, no Node in renderers).
 * - Keeps the encryption engine alive in the (possibly hidden) main window; closing tucks it into the corner.
 * - A transparent, always-on-top companion lives at the screen edge: a knot you can hover, click, hold and drag;
 *   incoming moments bloom out of it as cards. Clicks pass through everything except the knot itself.
 * - Protects the local data key with the platform's OS key store.
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, net, protocol, safeStorage, screen, session, shell } = require('electron');
const { createPublicKey, randomBytes, verify } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DockQueue, hitSurface, validRegions } = require('./dock-model.cjs');
const { createWindowsUpdater, verifyInstaller } = require('./windows-updates.cjs');
const { createAiVault } = require('./yuelao.cjs');

const DIST = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://nian';
const LATEST_PUBLIC_RELEASE = 'https://api.github.com/repos/Odinbaba/nian/releases/latest';
const HIDDEN = process.argv.includes('--hidden');
const ICON = path.join(__dirname, 'icons', 'icon.png');
const TRAY = path.join(__dirname, 'icons', 'tray.png');
const LINUX = process.platform === 'linux';
const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ozone = app.commandLine.getSwitchValue('ozone-platform');
const wayland = LINUX && (ozone === 'wayland' || (ozone !== 'x11' && (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY)));
const canDock = !wayland;
const canAutostart = !LINUX || (app.isPackaged && !process.env.FLATPAK_ID && !process.env.SNAP);

// Some AppImage launchers append --no-sandbox when user namespaces are unavailable.
// Never open a vault or load a renderer in a packaged Linux client under that fallback.
if (LINUX && app.isPackaged && app.commandLine.hasSwitch('no-sandbox')) {
  dialog.showErrorBox('念念需要应用沙箱', '请在支持用户命名空间的桌面运行 AppImage，或使用系统软件安装器安装 Debian 包。念念没有打开本机资料。');
  app.exit(1);
}

const DOCK_W = 400;
const DOCK_H = 620;
const ORB = 60;
const EDGE = 18; // gap between the knot and the screen edge
const INSET = EDGE + ORB / 2;

if (WIN) app.setAppUserModelId('app.nian.desktop');
// Development runs never touch an installed copy's data (or its single-instance lock).
if (!app.isPackaged) app.setPath('userData', process.env.NIAN_SMOKE_DIR || path.join(app.getPath('appData'), 'nian-dev'));
if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

let main = null;
let dock = null;
let tray = null;
let quitting = false;
let popupsEnabled = true;
let dockReady = false;
let mainReady = false;
let mainRequested = false;
let dockState = null;
let dockLayoutSent = null;
let dockRegions = [];
let pointerSurface = null;
let acceptsPointer = false;
let gesture = null;
let snapTimer = null;
let retractTimer = null;
let cardTimer = null;
let quickShortcut = false;
let windowShortcut = false;
let keyAccess;
let windowsUpdater;
let updateReady;
let actionId = 0;
const actions = new Map();
const cards = new DockQueue();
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
  const local = (url) => url?.startsWith(`${ORIGIN}/`);
  const basic = (perm) => perm === 'notifications' || perm === 'clipboard-sanitized-write';
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    cb(wc === main?.webContents && local(details.requestingUrl) &&
      (basic(perm) || (perm === 'media' && details.isMainFrame && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video')));
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, requestingOrigin, details) => {
    return wc === main?.webContents && (requestingOrigin === ORIGIN || local(requestingOrigin)) &&
      (basic(perm) || (perm === 'media' && details.mediaType === 'video'));
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => {
      if (!local(url) && !(process.env.NIAN_URL && !app.isPackaged)) e.preventDefault();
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
    titleBarOverlay: MAC ? false : { color: '#00000000', symbolColor: '#f6f0e9', height: 40 },
    webPreferences: prefs('preload.cjs'),
  });
  if (!MAC) main.removeMenu();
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
    mainReady = true;
    if (!HIDDEN || mainRequested || !canTuck()) main.show();
    syncDock();
  });
  main.on('close', (e) => {
    if (!quitting) {
      if (!canTuck()) {
        app.quit();
        return;
      }
      e.preventDefault();
      main.hide();
      if (dockPrefs.enabled) dock?.webContents.send('dock-absorb');
    }
  });
  main.webContents.on('render-process-gone', () => {
    for (const finish of actions.values()) finish(false);
    if (!quitting) {
      main.reload();
      showMain();
    }
  });
  for (const ev of ['show', 'hide', 'minimize', 'restore']) main.on(ev, () => syncDock());
}

function canTuck() {
  return !wayland && (!!tray || MAC || windowShortcut || (!!dock && dockPrefs.enabled));
}

function mainShown() {
  return !!main && main.isVisible() && !main.isMinimized();
}

function showMain(cmd) {
  mainRequested = true;
  if (!main || main.isDestroyed()) return;
  if (main.isMinimized()) main.restore();
  if (mainReady) {
    main.show();
    if (WIN) main.flashFrame(false);
    main.focus();
  }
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
  const width = Math.min(DOCK_W, wa.width);
  const height = Math.min(DOCK_H, wa.height);
  const wx = clamp(h === 'right' ? c.x + pad - width : c.x - pad, wa.x, wa.x + wa.width - width);
  const wy = clamp(v === 'bottom' ? c.y + pad - height : c.y - pad, wa.y, wa.y + wa.height - height);
  return {
    bounds: { x: Math.round(wx), y: Math.round(wy), width, height },
    layout: { h, v, ox: Math.round(c.x - wx), oy: Math.round(c.y - wy), width, height, orb: dockPrefs.enabled },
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
    // Windows may drop the first button press on a non-activatable transparent HWND.
    focusable: WIN,
    acceptFirstMouse: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    title: '念念',
    webPreferences: prefs('dock-preload.cjs'),
  });
  acceptsPointer = false;
  pointerSurface = null;
  dock.setAlwaysOnTop(true, 'floating');
  dock.setVisibleOnAllWorkspaces(true);
  dock.setIgnoreMouseEvents(true);
  dock.loadURL(`${ORIGIN}/index.html#dock`);
  // Use the OS cursor in screen DIPs, not mouse events from a click-through renderer.
  let poll;
  dock.on('show', () => { poll ??= setInterval(trackPointer, 16); });
  dock.on('hide', () => { clearInterval(poll); poll = undefined; });
  dock.once('closed', () => {
    clearInterval(poll);
    clearInterval(snapTimer);
    clearTimeout(retractTimer);
    clearTimeout(cardTimer);
    dock = null;
    dockReady = false;
    gesture = null;
    cards.clear();
    if (!quitting && !mainShown() && !canTuck()) showMain();
  });
  dock.webContents.on('render-process-gone', () => {
    if (cards.first) notifyAlert(cards.first);
    dock?.destroy();
  });
}

function setPointerSurface(surface, capture = false) {
  const active = !!surface || capture;
  if (active !== acceptsPointer) {
    acceptsPointer = active;
    dock.setIgnoreMouseEvents(!active);
  }
  if (surface !== pointerSurface) {
    pointerSurface = surface;
    if (dockReady) dock.webContents.send('dock-hover', surface);
  }
}

function trackPointer() {
  if (!dockReady || !dock?.isVisible()) return;
  const point = screen.getCursorScreenPoint();
  if (gesture && Date.now() >= gesture.until) finishGesture();
  if (gesture?.dragging && (point.x !== gesture.last?.x || point.y !== gesture.last?.y)) {
    const { start, center, force } = gesture;
    const target = orbCenter(center.x + point.x - start.x, center.y + point.y - start.y);
    gesture.last = point;
    Object.assign(dockPrefs, { x: target.x, y: target.y });
    placeDock(target, force);
  }
  const surface = hitSurface(dockRegions, dock.getContentBounds(), point);
  setPointerSurface(surface, !!gesture);
}

/** The companion shows while the main window is tucked away, or while it has something to say. */
function syncDock() {
  if (!dock || !dockReady) return;
  const want = (dockPrefs.enabled && !mainShown()) || !!cards.first;
  const wasRetracting = !!retractTimer;
  clearTimeout(retractTimer);
  retractTimer = null;
  if (want) {
    dock.setAlwaysOnTop(true, cards.first ? 'screen-saver' : 'floating');
    if (wasRetracting) dockLayoutSent = null;
    if (!dock.isVisible()) {
      dockLayoutSent = null;
      placeDock(orbCenter());
      dock.showInactive();
    } else if (!gesture) placeDock(orbCenter());
    trackPointer();
  } else if (dock.isVisible()) {
    gesture = null;
    dockRegions = [];
    setPointerSurface(null);
    dock.webContents.send('dock-retract');
    retractTimer = setTimeout(() => {
      retractTimer = null;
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

function resetDock() {
  gesture = null;
  clearInterval(snapTimer);
  Object.assign(dockPrefs, { x: null, y: null });
  saveDockPrefs();
  dockLayoutSent = null;
  syncDock();
}

function notifyAlert(a) {
  if (a.silent || !Notification.isSupported()) return false;
  new Notification({ title: String(a.title), body: `${a.emoji} ${a.body}`, icon: ICON })
    .on('click', () => showMain({ type: 'tab', arg: a.rid ? 'remind' : 'home' })).show();
  return true;
}

function publishCards() {
  clearTimeout(cardTimer);
  if (dockReady) dock.webContents.send('dock-cards', cards.cards);
  if (cards.deadline !== undefined) {
    cardTimer = setTimeout(() => {
      cards.expire();
      publishCards();
    }, Math.max(1, cards.deadline - Date.now()));
  }
  syncDock();
}

function performAction(action) {
  if (!mainReady || !main || main.isDestroyed()) return Promise.resolve(false);
  return new Promise(resolve => {
    const id = ++actionId;
    const finish = ok => {
      clearTimeout(timer);
      actions.delete(id);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 5000);
    actions.set(id, finish);
    main.webContents.send('island-action', action, id);
  });
}

function finishGesture() {
  const last = gesture;
  gesture = null;
  if (last?.dragging) snapDock(last.force);
}

function snapDock(force) {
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
    placeDock(c, k < 1 ? force : undefined);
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
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开念念', click: () => showMain() },
      { label: '快速一念', submenu: PRESETS.map(([id, label]) => ({ label, click: () => main?.webContents.send('command', { type: 'quick', arg: id }) })) },
      { label: '新的嘱托', click: () => showMain({ type: 'tab', arg: 'remind' }) },
      { type: 'separator' },
      ...(canDock ? [
        { label: '桌面挂件', type: 'checkbox', checked: dockPrefs.enabled, click: (i) => setDockEnabled(i.checked) },
        { label: '重置挂件位置', click: resetDock },
      ] : []),
      { label: '勿扰一小时', click: () => main?.webContents.send('command', { type: 'mute', arg: '60' }) },
      ...(canAutostart ? [{ label: '登录时启动', type: 'checkbox', checked: autostartEnabled(), click: (i) => setAutostart(i.checked).catch(() => undefined).finally(refreshTray) }] : []),
      { type: 'separator' },
      { label: '检查更新', click: () => showMain({ type: 'updates' }) },
      { label: '退出', click: () => { quitting = true; app.quit(); } },
    ]),
  );
}

function buildTray() {
  try {
    const image = nativeImage.createFromPath(TRAY);
    if (image.isEmpty()) throw new Error('Missing tray artwork');
    const trayImage = MAC ? image.resize({ width: 20, height: 20 }) : image;
    if (MAC) trayImage.setTemplateImage(true);
    tray = new Tray(trayImage);
    tray.setToolTip('念念');
    refreshTray();
    tray.on('click', () => showMain());
    if (WIN) tray.on('double-click', () => showMain());
  } catch (err) {
    console.warn('Could not create the desktop tray:', err.message);
  }
}

function autostartFile() {
  const dir = process.env.XDG_CONFIG_HOME;
  return path.join(dir && path.isAbsolute(dir) ? dir : path.join(os.homedir(), '.config'), 'autostart', 'app.nian.desktop-login.desktop');
}

function autostartEnabled() {
  if (!canAutostart) return false;
  return LINUX ? fs.existsSync(autostartFile()) : app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
}

async function setAutostart(on) {
  if (!canAutostart) return;
  if (LINUX) {
    const file = autostartFile();
    if (!on) {
      await fs.promises.unlink(file).catch((e) => { if (e.code !== 'ENOENT') throw e; });
      return;
    }
    const exe = process.env.APPIMAGE || process.execPath;
    if (!path.isAbsolute(exe) || /[\r\n]/.test(exe)) throw new Error('Invalid desktop executable path');
    const quoted = exe.replace(/%/g, '%%').replace(/["\\$`]/g, '\\$&').replace(/\\/g, '\\\\');
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, `[Desktop Entry]\nType=Application\nName=Nian\nExec="${quoted}" --hidden\nTerminal=false\n`, { mode: 0o600 });
    return;
  }
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

function dataKey(hasProfile) {
  keyAccess ??= readDataKey(hasProfile).finally(() => { keyAccess = undefined; });
  return keyAccess;
}

async function readDataKey(hasProfile) {
  const file = path.join(app.getPath('userData'), 'vault.key');
  // The Linux backend query describes the synchronous API, not the async provider.
  // Keep the two paired, and reject Chromium's v10 fallback before it reaches disk.
  if (LINUX) {
    if (['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()) || !safeStorage.isEncryptionAvailable()) {
      throw new Error('nian-keyring-required');
    }
  } else if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('OS key store unavailable');
  }
  const write = async (sealed) => {
    const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(temp, sealed, { mode: 0o600, flag: 'wx' });
    await fs.promises.rename(temp, file);
  };
  const fromKeyring = (b) => b.subarray(0, 3).toString() === 'v11';
  const sealed = await fs.promises.readFile(file).catch(e => {
    if (e.code !== 'ENOENT') throw e;
    if (hasProfile) throw new Error('nian-vault-key-unavailable');
    return null;
  });
  if (sealed !== null) {
    if (LINUX) {
      if (!fromKeyring(sealed)) throw new Error('nian-keyring-required');
      return safeStorage.decryptString(sealed);
    }
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(sealed).catch(() => {
      throw new Error('nian-vault-key-unavailable');
    });
    if (typeof result !== 'string' || !/^[\w-]{43}$/.test(result) || result === 'A'.repeat(43)) throw new Error('nian-vault-key-unavailable');
    if (shouldReEncrypt) await write(await safeStorage.encryptStringAsync(result));
    return result;
  }
  const key = randomBytes(32).toString('base64url');
  const created = LINUX ? safeStorage.encryptString(key) : await safeStorage.encryptStringAsync(key);
  if (LINUX && !fromKeyring(created)) throw new Error('nian-keyring-required');
  await write(created);
  return key;
}

function distribution() {
  const value = JSON.parse(fs.readFileSync(path.join(DIST, 'distribution.json'), 'utf8'));
  const { origin, publisher = '', releaseKey = '' } = value;
  if (typeof origin !== 'string' || (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))) throw new Error('Invalid release origin');
  return { origin, publisher: typeof publisher === 'string' ? publisher : '', releaseKey };
}

async function readRelease(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await net.fetch(url, { redirect: 'error', credentials: 'omit', signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok || !res.body) throw new Error('Release metadata unavailable');
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      size += value.byteLength;
      if (size > 192 * 1024) throw new Error('Release metadata too large');
      chunks.push(value);
    }
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

function releaseSite() {
  const { origin } = distribution();
  if (!origin) throw new Error('No site channel');
  return readRelease(`${origin}/download/release.json`);
}

async function configureUpdates() {
  if (!WIN || !app.isPackaged) return;
  try {
    const config = distribution();
    if (!config.publisher || process.env.PORTABLE_EXECUTABLE_FILE || !/^[a-f0-9]{64}$/.test(config.releaseKey)) return;
    await verifyInstaller(process.execPath, app.getVersion(), config.publisher);
    const { manifestProof } = await import('./release-manifest.mjs');
    const trust = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(config.releaseKey, 'hex').toString('base64url') } });
    windowsUpdater = createWindowsUpdater(config, {
      fetch: (url, options) => net.fetch(url, options),
      current: app.getVersion(),
      directory: path.join(app.getPath('userData'), 'updates'),
      select: async (version) => {
        const name = `Nian-Setup-${version}.exe`;
        const doc = await (config.origin ? releaseSite() : readRelease(LATEST_PUBLIC_RELEASE));
        const proof = manifestProof(doc, config.origin);
        if (!proof.signature || !verify(null, proof.bytes, trust, Buffer.from(proof.signature, 'hex'))) throw new Error('Unverified release');
        if (config.origin ? doc.version !== version : (doc.tag_name !== `v${version}` || doc.draft !== false || doc.prerelease !== false)) {
          throw new Error('Not the current stable release');
        }
        const matches = config.origin ? [doc.files?.exe].filter(f => f?.name === name) :
          Array.isArray(doc.assets) ? doc.assets.filter(f => f?.name === name && f.state === 'uploaded') : [];
        if (matches.length !== 1) throw new Error('Installer metadata unavailable');
        const [file] = matches;
        return config.origin ? file : { size: file.size, sha256: /^sha256:/i.test(file.digest ?? '') ? file.digest.slice(7) : null };
      },
      open: async (file) => {
        const problem = await shell.openPath(file);
        if (problem) throw new Error('Cannot open verified installer');
        app.quit();
      },
      onProgress: percent => main?.webContents.send('release-progress', percent),
      confirm: async (version) => {
        const { response } = await dialog.showMessageBox(main, {
          type: 'question', title: '念念更新', message: `安装念念 ${version}？`,
          detail: '念念会退出并打开安装程序。请先保存正在编辑的内容。',
          buttons: ['取消', '安装'], defaultId: 0, cancelId: 0, noLink: true,
        });
        return response === 1;
      },
    });
  } catch {
    // Invalid distribution metadata never enables installation.
  }
}

// ---------------------------------------------------------------- ipc

function ipc() {
  const from = (e, win) => win && !win.isDestroyed() && e.sender === win.webContents && e.senderFrame === e.sender.mainFrame;
  const fromMain = (e) => from(e, main);
  const fromDock = (e) => from(e, dock);
  ipcMain.handle('data-key', (e, hasProfile) => (fromMain(e) && typeof hasProfile === 'boolean' ? dataKey(hasProfile) : null));
  ipcMain.handle('device-name', () => `${os.hostname()} · ${WIN ? 'Windows' : MAC ? 'macOS' : 'Linux'}`);
  ipcMain.handle('capabilities', async () => {
    await updateReady;
    return {
      os: process.platform, arch: process.arch, portable: WIN && !!process.env.PORTABLE_EXECUTABLE_FILE,
      dock: !!dock, autostart: canAutostart, shortcut: quickShortcut, inAppUpdate: !!windowsUpdater,
    };
  });
  ipcMain.handle('release-site', (e) => fromMain(e) ? releaseSite() : null);
  ipcMain.handle('release-download', (e, version) => fromMain(e) && windowsUpdater ? windowsUpdater.download(version) : Promise.reject(new Error('Updates unavailable')));
  ipcMain.handle('release-install', (e, version) => fromMain(e) && windowsUpdater ? windowsUpdater.install(version) : Promise.reject(new Error('Updates unavailable')));
  ipcMain.handle('autostart-get', autostartEnabled);
  ipcMain.handle('autostart-set', (e, v) => fromMain(e) && setAutostart(!!v));
  ipcMain.handle('dock-get', () => dockPrefs.enabled);
  ipcMain.handle('dock-set', (e, v) => fromMain(e) && setDockEnabled(!!v));
  ipcMain.handle('version', () => app.getVersion());
  const ai = createAiVault({ file: path.join(app.getPath('userData'), 'yuelao.json'), safeStorage, fetch: (u, o) => net.fetch(u, o), linux: LINUX });
  ipcMain.handle('ai-get', (e) => (fromMain(e) ? ai.get() : null));
  ipcMain.handle('ai-set', (e, s, key) => (fromMain(e) ? ai.set(s, key) : Promise.reject(new Error('Not allowed'))));
  ipcMain.handle('ai-send', (e, req) => (fromMain(e) ? ai.send(req) : Promise.reject(new Error('Not allowed'))));
  ipcMain.handle('ai-page', (e, url) => (fromMain(e) ? ai.page(url) : Promise.reject(new Error('Not allowed'))));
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
  ipcMain.handle('island-show', (e, a) => {
    if (!fromMain(e) || !a || a.silent || typeof a.key !== 'string') return false;
    if (mainShown() && main.isFocused()) return false;
    if (!popupsEnabled || !dock || !dockReady) return notifyAlert(a);
    cards.expire();
    if (cards.push(a)) publishCards();
    if (WIN && mainShown()) main.flashFrame(true);
    return true;
  });
  ipcMain.on('island-result', (e, id, ok) => {
    if (fromMain(e)) actions.get(id)?.(ok === true);
  });
  ipcMain.handle('dock-action', async (e, key, action, text) => {
    const a = cards.first;
    if (!fromDock(e) || !a || key !== a.key) return false;
    if (action === 'open') showMain({ type: 'tab', arg: a.rid ? 'remind' : 'home' });
    else if (action === 'echo' && a.kind === 'thought' && a.tid && ['❤️', '抱住', '我也想你'].includes(text)) {
      if (!await performAction({ key, action, text, tid: a.tid })) return false;
    } else if (['ack', 'snooze', 'done'].includes(action) && a.kind === 'reminder' && a.rid && a.occ) {
      if (!await performAction({ key, action, rid: a.rid, occ: a.occ })) return false;
    } else if (action !== 'dismiss') return false;
    cards.remove(key);
    publishCards();
    return true;
  });

  ipcMain.on('dock-ready', (e) => {
    if (!fromDock(e)) return;
    dockReady = true;
    dockLayoutSent = null;
    if (dockState) dock.webContents.send('dock-state', dockState);
    publishCards();
  });
  ipcMain.on('dock-state', (e, s) => {
    if (!fromMain(e) || !s || typeof s !== 'object') return;
    dockState = s;
    if (dockReady) dock.webContents.send('dock-state', s);
    tray?.setToolTip(s.unread ? `念念 · ${s.unread} 条新的念` : '念念');
  });
  ipcMain.on('dock-regions', (e, regions) => {
    if (!fromDock(e) || !dockReady || retractTimer) return;
    dockRegions = validRegions(regions);
    trackPointer();
  });
  ipcMain.on('dock-gesture', (e, phase) => {
    if (!fromDock(e) || !dock.isVisible()) return;
    if (phase === 'press' && pointerSurface === 'orb') {
      clearInterval(snapTimer);
      const center = orbCenter();
      const { h, v } = dockGeometry(center).layout;
      gesture = { start: screen.getCursorScreenPoint(), center, force: { h, v }, until: Date.now() + 15_000 };
    } else if (gesture && phase === 'move') gesture.dragging = true;
    else if (phase === 'end') finishGesture();
    trackPointer();
  });
  ipcMain.on('dock-cmd', (e, c) => {
    if (!fromDock(e) || !c || typeof c.type !== 'string') return;
    const arg = c.arg == null ? undefined : String(c.arg);
    if (c.type === 'open') showMain();
    else if (c.type === 'tab') showMain({ type: 'tab', arg });
    else if (c.type === 'compose') showMain({ type: 'compose' });
    else if (c.type === 'quick' || c.type === 'mute') {
      const hold = c.type === 'quick' && typeof c.hold === 'number' && Number.isFinite(c.hold) ? Math.min(4000, Math.max(0, c.hold)) : undefined;
      main?.webContents.send('command', { type: c.type, arg, from: 'dock', hold });
    }
  });
  ipcMain.on('dock-menu', (e) => {
    if (!fromDock(e)) return;
    Menu.buildFromTemplate([
      { label: '打开念念', click: () => showMain() },
      { label: '写一句…', click: () => showMain({ type: 'compose' }) },
      { label: '勿扰一小时', click: () => main?.webContents.send('command', { type: 'mute', arg: '60' }) },
      { type: 'separator' },
      { label: '重置挂件位置', click: resetDock },
      { label: '收起挂件', click: () => setDockEnabled(false) },
      { label: '退出念念', click: () => { quitting = true; app.quit(); } },
    ]).popup({ window: dock });
  });

  ipcMain.on('notify', (e, t, b) => fromMain(e) && new Notification({ title: String(t), body: String(b), icon: ICON }).show());
  ipcMain.on('open-external', (e, url) => fromMain(e) && typeof url === 'string' && /^https:\/\//.test(url) && shell.openExternal(url).catch(() => undefined));
  ipcMain.on('set-island', (e, v) => {
    if (!fromMain(e)) return;
    popupsEnabled = !!v;
    if (!popupsEnabled) {
      cards.clear();
      publishCards();
    }
  });
  ipcMain.on('badge', (e, n) => {
    if (!fromMain(e)) return;
    const count = Math.max(0, Number(n) || 0);
    if (WIN) main.setOverlayIcon(count ? nativeImage.createFromPath(TRAY) : null, count ? `${count} 条新消息` : '');
    else if (MAC || LINUX) app.setBadgeCount(count);
  });
}

app.on('second-instance', () => showMain());
app.on('activate', () => showMain());
app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  loadDockPrefs();
  serve();
  harden();
  updateReady = configureUpdates();
  ipc();
  if (!wayland) {
    quickShortcut = globalShortcut.register('CommandOrControl+Alt+N', () => main?.webContents.send('command', { type: 'quick', arg: 'knot' }));
    windowShortcut = globalShortcut.register('CommandOrControl+Alt+M', () => (main?.isVisible() && main.isFocused() ? main.hide() : showMain()));
  }
  if (MAC) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  createMain();
  if (canDock) createDock();
  buildTray();
  screen.on('display-metrics-changed', () => dock?.isVisible() && placeDock(orbCenter()));
  screen.on('display-removed', () => dock?.isVisible() && placeDock(orbCenter()));
  if (!app.isPackaged && process.env.NIAN_SMOKE_DIR && process.env.NIAN_SMOKE_RELAY) {
    require('../scripts/desktop-smoke.cjs')(main.webContents, process.env.NIAN_SMOKE_RELAY, process.env.NIAN_SMOKE_MODE)
      .then(() => app.exit(0), (e) => { console.error(e.message); app.exit(1); });
  }
});
