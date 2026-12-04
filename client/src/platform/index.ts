import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import type { NativeItem, PlatformHooks } from '../core/engine';
import { unb64 } from '../core/bytes';
import type { Alert } from '../core/types';
import type { AiHttp, AiVault } from '../core/yuelao';
import { webDataKey } from './web-key';
import { MAX_METADATA, releaseSource, type ReleaseSource } from './releases';

/** Builds may bake in a relay (`VITE_NIAN_SERVER`); otherwise the user enters one during setup. */
export const DEFAULT_SERVER: string = import.meta.env.VITE_NIAN_SERVER || '';
/** Same id as WatchService.PUSH_ID: a decrypted notification replaces the generic one. */
const WATCH_PUSH_ID = 7002;

export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION || '0.0.0';

export interface IslandAction {
  key: string;
  action: 'ack' | 'snooze' | 'done' | 'echo' | 'open' | 'dismiss' | 'seen';
  text?: string;
  rid?: string;
  occ?: number;
  tid?: string;
}

/** What the desktop corner companion needs to render. Pushed from the main window; contains no secrets. */
export interface DockState {
  me?: { name: string; avatar: string; color: string };
  partner?: { name: string; avatar: string; color: string; status?: string; emoji?: string; statusAt?: number; quiet: boolean };
  days?: number;
  together: string;
  streak: number;
  resonance: number;
  online: boolean;
  unread: number;
  mutedUntil: number;
  question?: { text: string; mine: boolean; theirs: boolean };
  next?: { emoji: string; title: string; at: number; who: string };
  presets: { id: string; text: string; emoji: string; effect: string }[];
}

export interface Command {
  type: string;
  arg?: string;
  from?: string;
  /** ms the 念 was held, for quick knots from the corner companion. */
  hold?: number;
}

interface DesktopBridge {
  dataKey(hasProfile: boolean): Promise<string>;
  deviceName(): Promise<string>;
  capabilities(): Promise<{ os: 'win32' | 'darwin' | 'linux'; arch: string; portable: boolean; dock: boolean; autostart: boolean; shortcut: boolean; inAppUpdate: boolean }>;
  islandShow(a: Alert): Promise<boolean>;
  onIslandAction(cb: (a: IslandAction) => Promise<boolean>): () => void;
  onCommand(cb: (cmd: Command) => void): () => void;
  notify(title: string, body: string): void;
  setBadge(n: number): void;
  getAutostart(): Promise<boolean>;
  setAutostart(v: boolean): Promise<void>;
  openExternal(url: string): void;
  releaseSite(): Promise<unknown>;
  releaseDownload(version: string): Promise<void>;
  releaseInstall(version: string): Promise<void>;
  onReleaseProgress(cb: (percent: number) => void): () => void;
  saveFile(name: string, dataUrl: string): Promise<boolean>;
  setIslandEnabled(v: boolean): void;
  version(): Promise<string>;
  dockState(s: DockState): void;
  getDock(): Promise<boolean>;
  setDock(v: boolean): Promise<void>;
  ai?: AiVault;
}

interface MobileNative {
  getKey(): Promise<{ key: string }>;
  deviceName(): Promise<{ name: string }>;
  setSecure(o: { on: boolean }): Promise<void>;
  openHttps(o: { url: string }): Promise<void>;
}

interface AndroidNative extends MobileNative {
  startWatch(o: { server: string; token: string }): Promise<void>;
  stopWatch(): Promise<void>;
  batteryOptimized(): Promise<{ optimized: boolean }>;
  openBatterySettings(): Promise<void>;
}

declare global {
  interface Window {
    nianDesktop?: DesktopBridge;
  }
}


// A missing key file must never be silently regenerated over existing records: if the loss is
// transient (quarantine, roaming profile), overwriting it destroys any chance of recovery.
async function vaultHasRecords(): Promise<boolean> {
  try {
    if (!(await indexedDB.databases()).some(db => db.name === 'nian')) return false;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('nian');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    });
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const t = db.transaction('kv', 'readonly');
        const req = t.objectStore('kv').count();
        req.onsuccess = () => resolve(req.result > 0);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return true;
  }
}

export interface Platform extends PlatformHooks {
  dataKey(): Promise<Uint8Array>;
  /** Show an alert outside the app window (desktop island / OS notification). Returns true if handled. */
  external(a: Alert): Promise<boolean>;
  haptic(kind: 'light' | 'medium' | 'heavy' | 'success'): void;
  /** A sustained buzz, for 念有长短. Desktop has none. */
  vibrate?(ms: number): void;
  onAction(cb: (a: IslandAction) => Promise<boolean>): (() => void) | void;
  onCommand(cb: (cmd: Command) => void): (() => void) | void;
  autostart?: { get(): Promise<boolean>; set(v: boolean): Promise<void> };
  setSecure?(on: boolean): Promise<void>;
  battery?: { optimized(): Promise<boolean>; open(): Promise<void> };
  exactAlarms?: { check(): Promise<boolean>; open(): Promise<void> };
  enableNotifications?(): Promise<boolean>;
  shortcutKeys?: string[];
  setIsland?(on: boolean): void;
  saveImage(name: string, dataUrl: string): Promise<void>;
  openExternal(url: string): void;
  release: ReleaseSource;
  onlineUpdate?: { download(version: string): Promise<void>; install(version: string): Promise<void>; onProgress(cb: (percent: number) => void): () => void };
  setBadge(n: number): void;
  minimize?(): void;
  dock?: { push(s: DockState): void; get(): Promise<boolean>; set(v: boolean): Promise<void> };
  /** 月老 transport. Desktop: the main process holds the key. Elsewhere the caller keeps it sealed and fills it in. */
  ai?: { vault?: AiVault; http?(req: AiHttp): Promise<{ status: number; text: string }>; page?(url: string): Promise<string> };
  keyProtection: string;
  name: string;
}

// ---------------------------------------------------------------- 月老 transport

const asText = (d: unknown) => (typeof d === 'string' ? d : JSON.stringify(d ?? ''));
async function webHttp(req: AiHttp) {
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, credentials: 'omit', signal: AbortSignal.timeout(90e3) });
  return { status: res.status, text: await res.text() };
}
async function webPage(url: string) {
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(15e3) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
async function nativeHttp(req: AiHttp) {
  const r = await CapacitorHttp.post({ url: req.url, headers: req.headers, data: JSON.parse(req.body), connectTimeout: 20e3, readTimeout: 90e3 });
  return { status: r.status, text: asText(r.data) };
}
async function nativePage(url: string) {
  if (!url.startsWith('https://')) throw new Error('https only');
  const r = await CapacitorHttp.get({ url, responseType: 'text', connectTimeout: 15e3, readTimeout: 15e3 });
  if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
  return asText(r.data);
}

// ---------------------------------------------------------------- factory

export async function createPlatform(): Promise<Platform> {
  const d = window.nianDesktop;
  if (d) {
    const [name, caps] = await Promise.all([d.deviceName(), d.capabilities()]);
    document.documentElement.style.setProperty('--titlebar', '40px');
    document.documentElement.dataset.platform = 'desktop';
    return {
      kind: 'electron',
      name,
      deviceName: () => name,
      keyProtection: caps.os === 'darwin' ? 'macOS 钥匙串' : caps.os === 'linux' ? '桌面系统密码库' : 'Windows DPAPI',
      dataKey: async () => unb64(await d.dataKey(await vaultHasRecords()), 32),
      external: (a) => d.islandShow(a),
      haptic: () => undefined,
      onAction: (cb) => d.onIslandAction(cb),
      onCommand: (cb) => d.onCommand(cb),
      autostart: caps.autostart ? { get: () => d.getAutostart(), set: (v) => d.setAutostart(v) } : undefined,
      shortcutKeys: caps.shortcut ? (caps.os === 'darwin' ? ['⌘', '⌥', 'N'] : ['Ctrl', 'Alt', 'N']) : undefined,
      setIsland: (v) => d.setIslandEnabled(v),
      saveImage: async (n, u) => void (await d.saveFile(n, u)),
      openExternal: (u) => d.openExternal(u),
      release: releaseSource(caps.os === 'win32' ? (caps.portable ? 'portable' : 'windows') : caps.os === 'darwin' ? 'mac' :
        caps.arch === 'arm64' ? 'linux-arm64' : caps.arch === 'x64' ? 'linux-x64' : 'linux-other', () => d.releaseSite()),
      onlineUpdate: caps.inAppUpdate ? { download: (version) => d.releaseDownload(version), install: (version) => d.releaseInstall(version), onProgress: (cb) => d.onReleaseProgress(cb) } : undefined,
      setBadge: (n) => d.setBadge(n),
      ai: d.ai ? { vault: d.ai } : undefined,
      dock: caps.dock ? { push: (s) => d.dockState(s), get: () => d.getDock(), set: (v) => d.setDock(v) } : undefined,
    };
  }

  if (Capacitor.isNativePlatform()) {
    const kind = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
    const android = kind === 'android';
    const N = registerPlugin<AndroidNative>('NianNative');
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
    const { App } = await import('@capacitor/app');
    document.documentElement.dataset.platform = kind;
    if (android) {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => undefined);
      void StatusBar.setBackgroundColor({ color: '#08070c' }).catch(() => undefined);
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    }
    const commandCbs = new Set<(cmd: Command) => void>();
    if (android) void App.addListener('backButton', () => commandCbs.forEach((cb) => cb({ type: 'back' })));
    let foreground = true;
    void App.addListener('appStateChange', (s) => (foreground = s.isActive));
    await LocalNotifications.registerActionTypes({
      types: [
        { id: 'reminder', actions: [{ id: 'ack', title: '知道啦', foreground: true }, { id: 'snooze', title: '稍后 10 分钟', foreground: true }] },
        { id: 'thought', actions: [{ id: 'echo', title: '❤️ 回应', foreground: true }] },
      ],
    }).catch(() => undefined);
    if (android) await LocalNotifications.createChannel({ id: 'nian-alerts', name: '念念提醒', description: '嘱托与心意', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#FF5D7A' }).catch(() => undefined);
    const notificationStyle = android ? { channelId: 'nian-alerts', smallIcon: 'ic_stat_nian', iconColor: '#FF5D7A' } : {};
    const name = (await N.deviceName().catch(() => ({ name: android ? 'Android' : 'iOS' }))).name;
    const actionCbs = new Set<(a: IslandAction) => Promise<boolean>>();
    const pendingActions: IslandAction[] = [];
    void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      const x = e.notification.extra ?? {};
      const action = e.actionId === 'tap' ? 'open' : (e.actionId as IslandAction['action']);
      const event: IslandAction = { key: x.key ?? '', action, rid: x.rid, occ: x.occ, tid: x.tid, text: action === 'echo' ? '❤️' : undefined };
      if (actionCbs.size) actionCbs.forEach((cb) => void cb(event));
      else pendingActions.push(event);
    });
    const ensurePerm = async (prompt = false) => {
      try {
        const { display } = await LocalNotifications.checkPermissions();
        if (display === 'granted') return true;
        return prompt && display !== 'denied' && (await LocalNotifications.requestPermissions()).display === 'granted';
      } catch {
        return false;
      }
    };
    let schedule = Promise.resolve();
    const scheduleReminders = async (items: NativeItem[]) => {
      const pending = await LocalNotifications.getPending();
      const ours = pending.notifications.filter((n) => n.extra?.scheduled);
      if (items.length && !(await ensurePerm(foreground))) return;
      if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
      const future = items.filter((it) => it.at > Date.now());
      if (!future.length) return;
      await LocalNotifications.schedule({
        notifications: future.map((it) => ({ ...notificationStyle, id: it.id === WATCH_PUSH_ID ? WATCH_PUSH_ID + 1 : it.id, title: it.title, body: it.body, actionTypeId: 'reminder', schedule: { at: new Date(it.at), allowWhileIdle: true }, extra: { scheduled: true, key: it.key, rid: it.rid, occ: it.occ } })),
      });
    };
    void cleanShareCache().catch(() => undefined);
    return {
      kind,
      name,
      deviceName: () => name,
      keyProtection: android ? 'Android Keystore' : 'iOS 钥匙串',
      dataKey: async () => unb64((await N.getKey()).key, 32),
      enableNotifications: () => ensurePerm(true),
      external: async (a) => {
        if (foreground || a.silent || !(await ensurePerm())) return false;
        await LocalNotifications.schedule({
          notifications: [{ ...notificationStyle, id: android && a.kind !== 'reminder' ? WATCH_PUSH_ID : hash(a.key), title: a.title, body: `${a.emoji} ${a.body}`, actionTypeId: a.kind === 'reminder' ? 'reminder' : a.kind === 'thought' ? 'thought' : undefined, extra: { key: a.key, rid: a.rid, occ: a.occ, tid: a.tid } }],
        });
        return true;
      },
      scheduleNative: (items) => (schedule = schedule.catch(() => undefined).then(() => scheduleReminders(items))),
      watch: android ? (cfg) => void (cfg ? N.startWatch(cfg) : N.stopWatch()).catch(() => undefined) : undefined,
      haptic: (k) => {
        if (k === 'success') void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
        else void Haptics.impact({ style: k === 'heavy' ? ImpactStyle.Heavy : k === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => undefined);
      },
      vibrate: (ms) => void Haptics.vibrate({ duration: ms }).catch(() => undefined),
      onAction: (cb) => {
        actionCbs.add(cb);
        pendingActions.splice(0).forEach((a) => void cb(a));
        return () => { actionCbs.delete(cb); };
      },
      onCommand: (cb) => {
        commandCbs.add(cb);
        return () => { commandCbs.delete(cb); };
      },
      minimize: android ? () => void App.minimizeApp() : undefined,
      setSecure: (on) => N.setSecure({ on }),
      battery: android ? { optimized: async () => (await N.batteryOptimized()).optimized, open: () => N.openBatterySettings() } : undefined,
      exactAlarms: android ? {
        check: async () => (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted',
        open: async () => void (await LocalNotifications.changeExactNotificationSetting()),
      } : undefined,
      saveImage: nativeShare,
      openExternal: (url) => void N.openHttps({ url }).catch(() => { window.open(url, '_blank', 'noopener'); }),
      release: releaseSource(kind, async (url) => {
        const result = await CapacitorHttp.get({ url, connectTimeout: 8000, readTimeout: 8000, disableRedirects: true, responseType: 'text', headers: { Accept: 'application/json' } });
        if (result.status !== 200) throw new Error('Release metadata unavailable');
        const text = typeof result.data === 'string' ? result.data : JSON.stringify(result.data);
        if (text.length > MAX_METADATA) throw new Error('Release metadata too large');
        return typeof result.data === 'string' ? JSON.parse(text) : result.data;
      }),
      setBadge: () => undefined,
      ai: { http: nativeHttp, page: nativePage },
    };
  }

  // Browser (development / preview).
  return {
    kind: 'web',
    name: 'Browser',
    keyProtection: '不可导出的浏览器密钥',
    deviceName: () => (navigator.userAgent.includes('Mobile') ? '手机浏览器' : '浏览器'),
    dataKey: webDataKey,
    external: async (a) => {
      if (document.visibilityState === 'visible' || a.silent || !('Notification' in window)) return false;
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission !== 'granted') return false;
      new Notification(a.title, { body: `${a.emoji} ${a.body}`, tag: a.key });
      return true;
    },
    haptic: (k) => navigator.vibrate?.(k === 'heavy' ? 30 : k === 'success' ? [12, 40, 12] : 10),
    vibrate: (ms) => navigator.vibrate?.(ms),
    onAction: () => undefined,
    onCommand: () => undefined,
    saveImage: async (n, u) => {
      const a = document.createElement('a');
      a.href = u;
      a.download = n;
      a.click();
    },
    openExternal: (u) => void window.open(u, '_blank', 'noopener'),
    release: releaseSource('web'),
    setBadge: () => undefined,
    ai: { http: webHttp, page: webPage },
  };
}

const shareFolder = 'nian-share';

async function cleanShareCache() {
  const { Directory, Filesystem } = await import('@capacitor/filesystem');
  const now = Date.now();
  const entries = await Filesystem.readdir({ path: shareFolder, directory: Directory.Cache }).catch(() => ({ files: [] }));
  await Promise.all(entries.files.map((file) => {
    if (!/^\d+-nian-[\w.-]+\.(?:json|png)$/.test(file.name)) return;
    const time = Number(file.name.split('-', 1)[0]);
    if (now - time > 86400e3) return Filesystem.deleteFile({ path: `${shareFolder}/${file.name}`, directory: Directory.Cache }).catch(() => undefined);
  }));
}

async function nativeShare(name: string, url: string) {
  if (!/^nian-[\w.-]+\.(?:json|png)$/.test(name)) throw new Error('Invalid export filename');
  const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  await cleanShareCache();
  const isImage = url.startsWith('data:image/png;base64,');
  const data = url.slice(url.indexOf(',') + 1);
  const { uri } = await Filesystem.writeFile({ directory: Directory.Cache, path: `${shareFolder}/${Date.now()}-${name}`, data: isImage ? data : decodeURIComponent(data), encoding: isImage ? undefined : Encoding.UTF8, recursive: true });
  await Share.share({ files: [uri], dialogTitle: '分享念念文件' });
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 1) % 2147483647;
}
