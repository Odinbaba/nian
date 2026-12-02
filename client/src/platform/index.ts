import { Capacitor, registerPlugin } from '@capacitor/core';
import type { NativeItem, PlatformHooks } from '../core/engine';
import { random, unb64 } from '../core/bytes';
import type { Alert } from '../core/types';

/** Builds may bake in a relay (`VITE_NIAN_SERVER`); otherwise the user enters one during setup. */
export const DEFAULT_SERVER: string = import.meta.env.VITE_NIAN_SERVER || '';
/** Same id as WatchService.PUSH_ID: a decrypted notification replaces the generic one. */
const WATCH_PUSH_ID = 7002;

export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION || '1.1.1';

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
}

interface DesktopBridge {
  dataKey(): Promise<string>;
  deviceName(): Promise<string>;
  islandShow(a: Alert): void;
  onIslandAction(cb: (a: IslandAction) => void): void;
  onCommand(cb: (cmd: Command) => void): void;
  notify(title: string, body: string): void;
  setBadge(n: number): void;
  getAutostart(): Promise<boolean>;
  setAutostart(v: boolean): Promise<void>;
  isFocused(): Promise<boolean>;
  openExternal(url: string): void;
  saveFile(name: string, dataUrl: string): Promise<boolean>;
  setIslandEnabled(v: boolean): void;
  version(): Promise<string>;
  dockState(s: DockState): void;
  getDock(): Promise<boolean>;
  setDock(v: boolean): Promise<void>;
}

interface AndroidNative {
  getKey(): Promise<{ key: string }>;
  startWatch(o: { server: string; token: string }): Promise<void>;
  stopWatch(): Promise<void>;
  setSecure(o: { on: boolean }): Promise<void>;
  batteryOptimized(): Promise<{ optimized: boolean }>;
  openBatterySettings(): Promise<void>;
  deviceName(): Promise<{ name: string }>;
}

declare global {
  interface Window {
    nianDesktop?: DesktopBridge;
  }
}

export interface Platform extends PlatformHooks {
  dataKey(): Promise<Uint8Array>;
  /** Show an alert outside the app window (desktop island / OS notification). Returns true if handled. */
  external(a: Alert): Promise<boolean>;
  haptic(kind: 'light' | 'medium' | 'heavy' | 'success'): void;
  onAction(cb: (a: IslandAction) => void): void;
  onCommand(cb: (cmd: Command) => void): void;
  autostart?: { get(): Promise<boolean>; set(v: boolean): Promise<void> };
  setSecure?(on: boolean): Promise<void>;
  battery?: { optimized(): Promise<boolean>; open(): Promise<void> };
  exactAlarms?: { check(): Promise<boolean>; open(): Promise<void> };
  setIsland?(on: boolean): void;
  saveImage(name: string, dataUrl: string): Promise<void>;
  openExternal(url: string): void;
  setBadge(n: number): void;
  minimize?(): void;
  dock?: { push(s: DockState): void; get(): Promise<boolean>; set(v: boolean): Promise<void> };
  name: string;
}

// ---------------------------------------------------------------- web key store

async function webDataKey(): Promise<Uint8Array> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('nian-keys', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const get = (k: string) => new Promise<any>((res, rej) => {
    const q = db.transaction('k').objectStore('k').get(k);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  const put = (k: string, v: unknown) => new Promise<void>((res, rej) => {
    const t = db.transaction('k', 'readwrite');
    t.objectStore('k').put(v, k);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
  let wrap: CryptoKey | undefined = await get('wrap');
  let sealed: { iv: Uint8Array; ct: ArrayBuffer } | undefined = await get('data');
  if (!wrap || !sealed) {
    wrap = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = random(12);
    const key = random(32);
    sealed = { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, wrap, key as BufferSource) };
    await put('wrap', wrap);
    await put('data', sealed);
    return key;
  }
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv as BufferSource }, wrap, sealed.ct));
}

// ---------------------------------------------------------------- factory

export async function createPlatform(): Promise<Platform> {
  const d = window.nianDesktop;
  if (d) {
    const name = await d.deviceName();
    document.documentElement.style.setProperty('--titlebar', '40px');
    document.documentElement.dataset.platform = 'desktop';
    return {
      kind: 'electron',
      name,
      deviceName: () => name,
      dataKey: async () => unb64(await d.dataKey()),
      external: async (a) => {
        if (await d.isFocused()) return false;
        d.islandShow(a);
        return true;
      },
      haptic: () => undefined,
      onAction: (cb) => d.onIslandAction(cb),
      onCommand: (cb) => d.onCommand(cb),
      autostart: { get: () => d.getAutostart(), set: (v) => d.setAutostart(v) },
      setIsland: (v) => d.setIslandEnabled(v),
      saveImage: async (n, u) => void (await d.saveFile(n, u)),
      openExternal: (u) => d.openExternal(u),
      setBadge: (n) => d.setBadge(n),
      dock: { push: (s) => d.dockState(s), get: () => d.getDock(), set: (v) => d.setDock(v) },
    };
  }

  if (Capacitor.isNativePlatform()) {
    const N = registerPlugin<AndroidNative>('NianNative');
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
    const { App } = await import('@capacitor/app');
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    document.documentElement.dataset.platform = 'android';
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => undefined);
    StatusBar.setBackgroundColor({ color: '#08070c' }).catch(() => undefined);
    StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    const commandCbs: ((cmd: Command) => void)[] = [];
    App.addListener('backButton', () => commandCbs.forEach((cb) => cb({ type: 'back' })));
    let foreground = true;
    App.addListener('appStateChange', (s) => (foreground = s.isActive));
    await LocalNotifications.registerActionTypes({
      types: [
        { id: 'reminder', actions: [{ id: 'ack', title: '知道啦' }, { id: 'snooze', title: '稍后 10 分钟' }] },
        { id: 'thought', actions: [{ id: 'echo', title: '❤️ 回应' }] },
      ],
    }).catch(() => undefined);
    await LocalNotifications.createChannel({ id: 'nian-alerts', name: '念念提醒', description: '嘱托与心意', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#FF5D7A' }).catch(() => undefined);
    const name = (await N.deviceName().catch(() => ({ name: 'Android' }))).name;
    const actionCbs: ((a: IslandAction) => void)[] = [];
    LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      const x = e.notification.extra ?? {};
      const action = e.actionId === 'tap' ? 'open' : (e.actionId as IslandAction['action']);
      actionCbs.forEach((cb) => cb({ key: x.key ?? '', action, rid: x.rid, occ: x.occ, tid: x.tid, text: action === 'echo' ? '❤️' : undefined }));
    });
    let perm = false;
    const ensurePerm = async () => {
      if (perm) return true;
      const p = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
      return (perm = p.display === 'granted');
    };
    void ensurePerm();
    return {
      kind: 'android',
      name,
      deviceName: () => name,
      dataKey: async () => unb64((await N.getKey()).key),
      external: async (a) => {
        if (foreground || a.silent || !(await ensurePerm())) return false;
        await LocalNotifications.schedule({
          notifications: [{ id: a.kind === 'reminder' ? hash(a.key) : WATCH_PUSH_ID, title: a.title, body: `${a.emoji} ${a.body}`, channelId: 'nian-alerts', smallIcon: 'ic_stat_nian', iconColor: '#FF5D7A', actionTypeId: a.kind === 'reminder' ? 'reminder' : a.kind === 'thought' ? 'thought' : undefined, extra: { key: a.key, rid: a.rid, occ: a.occ, tid: a.tid } }],
        });
        return true;
      },
      scheduleNative: async (items: NativeItem[]) => {
        if (!(await ensurePerm())) return;
        const pending = await LocalNotifications.getPending();
        const ours = pending.notifications.filter((n) => n.extra?.scheduled);
        if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
        if (!items.length) return;
        await LocalNotifications.schedule({
          notifications: items.map((it) => ({ id: it.id, title: it.title, body: it.body, channelId: 'nian-alerts', smallIcon: 'ic_stat_nian', iconColor: '#FF5D7A', actionTypeId: 'reminder', schedule: { at: new Date(it.at), allowWhileIdle: true }, extra: { scheduled: true, key: `r:${it.rid}:${it.occ}:0`, rid: it.rid, occ: it.occ } })),
        });
      },
      watch: (cfg) => void (cfg ? N.startWatch(cfg) : N.stopWatch()).catch(() => undefined),
      haptic: (k) => {
        if (k === 'success') void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
        else void Haptics.impact({ style: k === 'heavy' ? ImpactStyle.Heavy : k === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => undefined);
      },
      onAction: (cb) => void actionCbs.push(cb),
      onCommand: (cb) => void commandCbs.push(cb),
      minimize: () => void App.minimizeApp(),
      setSecure: (on) => N.setSecure({ on }),
      battery: { optimized: async () => (await N.batteryOptimized()).optimized, open: () => N.openBatterySettings() },
      exactAlarms: {
        check: async () => (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted',
        open: async () => void (await LocalNotifications.changeExactNotificationSetting()),
      },
      saveImage: async (n, u) => {
        const blob = await (await fetch(u)).blob();
        const file = new File([blob], n, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: '念念' });
      },
      openExternal: (u) => void window.open(u, '_blank'),
      setBadge: () => undefined,
    };
  }

  // Browser (development / preview).
  return {
    kind: 'web',
    name: 'Browser',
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
    onAction: () => undefined,
    onCommand: () => undefined,
    saveImage: async (n, u) => {
      const a = document.createElement('a');
      a.href = u;
      a.download = n;
      a.click();
    },
    openExternal: (u) => void window.open(u, '_blank', 'noopener'),
    setBadge: () => undefined,
  };
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 1) % 2147483647;
}
