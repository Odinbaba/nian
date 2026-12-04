import { argon2idAsync } from '@noble/hashes/argon2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Api, ApiError } from './api';
import { b64, fromUtf8, labeled, random, unb64, utf8 } from './bytes';
import { KNOT_THOUGHT } from './copy';
import { cleanHold } from './hold';
import { RESONANCE_MS } from './knots';
import { VERSE_CAP } from './verse';
import { SealedKV } from './kv';
import { newSecret, pake, PairError, splitCode, type Box, type Channel } from './pairing';
import {
  aeadOpen,
  aeadSeal,
  authMessage,
  idFor,
  newPrekey,
  newSigningKey,
  openEnvelope,
  parseHeader,
  sealEnvelope,
  sign,
  signRoster,
  verifyPrekey,
  verifyRoster,
  type KeyPair,
  type PublicPrekey,
  type RosterDevice,
  type SignedRoster,
} from './protocol';
import { inQuiet, occurrences } from './schedule';
import {
  defaultSettings,
  type Alert,
  type Bond,
  type EventAction,
  type Inner,
  type Me,
  type PrekeyState,
  type Profile,
  type Rec,
  type RecMap,
  type RecType,
  type Relation,
  type ReminderData,
  type Session,
  type Settings,
} from './types';

export interface PlatformHooks {
  kind: 'electron' | 'android' | 'ios' | 'web' | 'test';
  deviceName(): string;
  /** Schedule OS-level notifications for when the app is not running. */
  scheduleNative?(items: NativeItem[]): Promise<void>;
  /** Hand the session to a native background watcher (Android). */
  watch?(cfg: { server: string; token: string } | null): void;
}

export interface NativeItem {
  id: number;
  key: string;
  at: number;
  title: string;
  body: string;
  rid: string;
  occ: number;
}

interface OutItem {
  pids: string[];
  inner: Inner;
  tries: number;
}

export type Status = 'offline' | 'connecting' | 'online';

const SPK_ROTATE = 24 * 3600e3;
const SPK_KEEP = 21 * 24 * 3600e3;
const OTK_LOW = 30;
const OTK_BATCH = 50;
const SEEN_CAP = 3000;

const dayKeyOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const kp = (k: { priv: string; pub: string }): KeyPair => ({ priv: unb64(k.priv), pub: unb64(k.pub) });
const newId = () => b64(random(12));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Capabilities this app announces in its (encrypted) profile. */
export const CAPS = [VERSE_CAP];

export class Engine extends EventTarget {
  me?: Me;
  bonds: Bond[] = [];
  settings: Settings = { ...defaultSettings };
  session: Session = { server: '' };
  recs = new Map<string, Rec>();
  receipts: Record<string, number> = {};
  status: Status = 'offline';
  revoked = false;
  api: Api;

  private prekeys: PrekeyState = { nextId: 1, spk: [], otk: {} };
  private outbox: OutItem[] = [];
  private seen: string[] = [];
  private seenSet = new Set<string>();
  private fired: Record<string, number> = {};
  private lastTick = Date.now();
  private ws?: WebSocket;
  private running = false;
  private wake?: () => void;
  private lock: Promise<unknown> = Promise.resolve();
  private popupLog: number[] = [];
  private urgentLog: Record<string, number[]> = {};
  private lastRosterCheck = 0;
  private timers: ReturnType<typeof setInterval>[] = [];

  private constructor(
    private kv: SealedKV,
    public platform: PlatformHooks,
  ) {
    super();
    this.api = new Api('');
  }

  static async open(kv: SealedKV, platform: PlatformHooks): Promise<Engine> {
    const e = new Engine(kv, platform);
    await e.load();
    return e;
  }

  // ------------------------------------------------------------------ persistence

  private async load() {
    this.me = await this.kv.get<Me>('me');
    this.bonds = (await this.kv.get<Bond[]>('bonds')) ?? [];
    this.prekeys = (await this.kv.get<PrekeyState>('prekeys')) ?? this.prekeys;
    this.session = (await this.kv.get<Session>('session')) ?? this.session;
    this.settings = { ...defaultSettings, ...((await this.kv.get<Settings>('settings')) ?? {}) };
    this.outbox = (await this.kv.get<OutItem[]>('outbox')) ?? [];
    this.seen = (await this.kv.get<string[]>('seen')) ?? [];
    this.seenSet = new Set(this.seen);
    this.fired = (await this.kv.get<Record<string, number>>('fired')) ?? {};
    this.receipts = (await this.kv.get<Record<string, number>>('receipts')) ?? {};
    this.lastTick = (await this.kv.get<number>('lastTick')) ?? Date.now();
    this.revoked = (await this.kv.get<boolean>('revoked')) ?? false;
    for (const k of await this.kv.keys('r:')) {
      const r = await this.kv.get<Rec>(k);
      if (r) this.recs.set(r.id, r);
    }
    this.api = new Api(this.session.server);
    this.api.token = this.session.token;
  }

  private save(key: 'me' | 'bonds' | 'prekeys' | 'session' | 'settings' | 'outbox' | 'seen' | 'fired' | 'receipts' | 'lastTick' | 'revoked') {
    const v = { me: this.me, bonds: this.bonds, prekeys: this.prekeys, session: this.session, settings: this.settings, outbox: this.outbox, seen: this.seen, fired: this.fired, receipts: this.receipts, lastTick: this.lastTick, revoked: this.revoked }[key];
    return this.kv.set(key, v);
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.lock.then(fn, fn);
    this.lock = p.catch(() => undefined);
    return p;
  }

  changed(what = 'state') {
    this.dispatchEvent(new CustomEvent('change', { detail: what }));
  }

  private emitAlert(a: Alert) {
    this.dispatchEvent(new CustomEvent<Alert>('alert', { detail: a }));
  }

  private setStatus(s: Status) {
    if (this.status !== s) {
      this.status = s;
      this.changed('status');
    }
  }

  async updateSettings(p: Partial<Settings>) {
    Object.assign(this.settings, p);
    await this.save('settings');
    this.changed('settings');
    if ('backgroundWatch' in p) this.platform.watch?.(this.settings.backgroundWatch && this.session.token ? { server: this.session.server, token: this.session.token } : null);
  }

  // ------------------------------------------------------------------ identity

  get activeBonds() {
    return this.bonds.filter((b) => !b.ended);
  }

  get primary(): Bond | undefined {
    const a = this.activeBonds;
    return a.find((b) => b.id === this.settings.primaryBond) ?? a[0];
  }

  async setServer(url: string) {
    const session = { server: url.replace(/\/+$/, '') };
    if (this.session.server === session.server) return;
    await this.kv.set('session', session);
    this.session = session;
    this.api = new Api(session.server);
  }

  async checkServer(url: string, signal?: AbortSignal) {
    const r = await new Api(url).req<{ ok: boolean; service: string; proto: number }>('GET', '/v1/health', undefined, {}, signal);
    if (r?.ok !== true || r.service !== 'nian' || r.proto !== 1) throw new ApiError(0, 'incompatible_relay');
  }

  async createIdentity(profile: Omit<Profile, 'at'>) {
    const ik = newSigningKey();
    const dsk = newSigningKey();
    await this.adoptIdentity(ik, dsk, { ...profile, caps: CAPS, at: Date.now() }, []);
  }

  /** Install identity + this device, publish a roster that includes this device, log in. */
  private async adoptIdentity(ik: KeyPair, dsk: KeyPair, profile: Profile, existing: RosterDevice[], prevVer = 0) {
    const did = idFor(dsk.pub);
    const devices = [...existing.filter((d) => d.id !== did), { id: did, dsk: b64(dsk.pub), at: Date.now() }];
    const ver = Math.max(prevVer + 1, Date.now());
    const roster = signRoster(ik, ver, devices);
    const me: Me = {
      pid: idFor(ik.pub),
      ik: { priv: b64(ik.priv), pub: b64(ik.pub) },
      did,
      dsk: { priv: b64(dsk.priv), pub: b64(dsk.pub) },
      deviceName: this.platform.deviceName(),
      roster,
      rosterVer: ver,
      devices,
      profile,
      createdAt: Date.now(),
    };
    await this.kv.set('me', me);
    this.me = me;
    await this.register();
    await this.maintainPrekeys();
    await this.put('profile', null, profile, `profile:${this.me.pid}`);
    this.changed();
  }

  private async register() {
    const me = this.me!;
    const { nonce } = await this.api.req<{ nonce: string }>('POST', '/v1/auth/challenge', {});
    const sig = sign(unb64(me.dsk.priv), authMessage(unb64(nonce), me.did));
    const r = await this.api.req<{ token: string; exp: number }>('POST', '/v1/auth/register', { did: me.did, nonce, sig: b64(sig), roster: me.roster });
    await this.setToken(r.token, r.exp);
  }

  private async setToken(token: string, exp: number) {
    this.session.token = token;
    this.session.exp = exp;
    this.api.token = token;
    await this.save('session');
    if (this.settings.backgroundWatch) this.platform.watch?.({ server: this.session.server, token });
  }

  private async login() {
    const me = this.me!;
    const { nonce } = await this.api.req<{ nonce: string }>('POST', '/v1/auth/challenge', {});
    const sig = sign(unb64(me.dsk.priv), authMessage(unb64(nonce), me.did));
    try {
      const r = await this.api.req<{ token: string; exp: number }>('POST', '/v1/auth/login', { did: me.did, nonce, sig: b64(sig) });
      await this.setToken(r.token, r.exp);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'unknown_device') {
        // Never registered, or removed by another of our devices.
        try {
          await this.register();
        } catch (e2) {
          if (e2 instanceof ApiError && e2.status === 409) return this.markRevoked();
          throw e2;
        }
        return;
      }
      throw e;
    }
  }

  private async authed<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.session.token || (this.session.exp ?? 0) < Date.now() + 60e3) await this.login();
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await this.login();
        return fn();
      }
      throw e;
    }
  }

  private async markRevoked() {
    this.revoked = true;
    await this.save('revoked');
    this.platform.watch?.(null);
    this.stop();
    await this.platform.scheduleNative?.([]).catch(() => undefined);
    this.changed('revoked');
  }

  // ------------------------------------------------------------------ prekeys

  async maintainPrekeys() {
    const me = this.me!;
    const dsk = kp(me.dsk);
    const st = await this.authed(() => this.api.req<{ spk: number; otks: number }>('GET', '/v1/prekeys/status'));
    const cur = this.prekeys.spk[0];
    let spk: PublicPrekey | undefined;
    if (!cur || st.spk !== cur.id || Date.now() - cur.created > SPK_ROTATE) {
      const k = newPrekey(dsk, 'spk', this.prekeys.nextId++);
      this.prekeys.spk.unshift(k.priv);
      spk = k.pub;
    }
    const otks: PublicPrekey[] = [];
    if (st.otks < OTK_LOW) {
      for (let i = 0; i < OTK_BATCH; i++) {
        const k = newPrekey(dsk, 'otk', this.prekeys.nextId++);
        this.prekeys.otk[k.priv.id] = k.priv;
        otks.push(k.pub);
      }
    }
    // Forward secrecy: forget old signed prekeys and stale one-time keys.
    this.prekeys.spk = this.prekeys.spk.filter((k, i) => i < 2 || Date.now() - k.created < SPK_KEEP);
    for (const [id, k] of Object.entries(this.prekeys.otk)) if (Date.now() - k.created > 120 * 24 * 3600e3) delete this.prekeys.otk[id];
    if (!spk && !otks.length) return;
    await this.save('prekeys'); // private halves are durable before the public halves are published
    await this.authed(() => this.api.req('PUT', '/v1/prekeys', { spk, otks }));
  }

  // ------------------------------------------------------------------ rosters & bonds

  private deviceOwner(did: string): { pid: string; dsk: Uint8Array } | undefined {
    const d = this.me?.devices.find((x) => x.id === did);
    if (d) return { pid: this.me!.pid, dsk: unb64(d.dsk) };
    for (const b of this.bonds) {
      const x = b.devices.find((y) => y.id === did);
      if (x) return { pid: b.pid, dsk: unb64(x.dsk) };
    }
  }

  async refreshPerson(pid: string) {
    const r = await this.authed(() => this.api.req<{ roster: SignedRoster }>('GET', `/v1/persons/${pid}`));
    if (pid === this.me!.pid) {
      const body = verifyRoster(r.roster, this.me!.ik.pub);
      if (body.ver < this.me!.rosterVer) return;
      if (!body.devices.some((d) => d.id === this.me!.did)) return this.markRevoked();
      Object.assign(this.me!, { roster: r.roster, rosterVer: body.ver, devices: body.devices });
      await this.save('me');
    } else {
      for (const b of this.bonds.filter((x) => x.pid === pid)) {
        const body = verifyRoster(r.roster, b.ik);
        if (body.ver < b.rosterVer) continue;
        b.rosterVer = body.ver;
        b.devices = body.devices;
      }
      await this.save('bonds');
    }
    this.changed();
  }

  async refreshAll() {
    const { bonds } = await this.authed(() => this.api.req<{ bonds: { id: string; members: string[] }[] }>('GET', '/v1/bonds'));
    const live = new Set(bonds.map((b) => b.id));
    let dirty = false;
    for (const b of this.bonds) {
      if (!b.ended && !live.has(b.id) && Date.now() - b.createdAt > 15 * 60e3) {
        b.ended = Date.now();
        dirty = true;
      }
    }
    if (dirty) await this.save('bonds');
    await this.refreshPerson(this.me!.pid);
    for (const pid of new Set(this.activeBonds.filter((b) => live.has(b.id)).map((b) => b.pid))) {
      await this.refreshPerson(pid).catch(() => undefined);
    }
    this.lastRosterCheck = Date.now();
  }

  async revokeDevice(did: string) {
    const me = this.me!;
    if (did === me.did) throw new Error('cannot revoke self');
    const devices = me.devices.filter((d) => d.id !== did);
    const ver = Math.max(me.rosterVer + 1, Date.now());
    const roster = signRoster(kp(me.ik), ver, devices);
    await this.authed(() => this.api.req('PUT', '/v1/roster', { roster }));
    Object.assign(me, { roster, rosterVer: ver, devices });
    await this.save('me');
    this.changed();
  }

  async unbond(id: string) {
    await this.authed(() => this.api.req('DELETE', `/v1/bonds/${id}`)).catch((e) => {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    });
    const b = this.bonds.find((x) => x.id === id);
    if (b) b.ended = Date.now();
    await this.save('bonds');
    this.changed();
  }

  async markVerified(id: string, verified = true) {
    const b = this.bonds.find((x) => x.id === id);
    if (b) b.verified = verified;
    await this.save('bonds');
    this.changed();
  }

  // ------------------------------------------------------------------ connection

  start() {
    if (this.running || !this.me || this.revoked) return;
    this.running = true;
    if (this.me.profile.caps?.join() !== CAPS.join()) void this.saveProfile({ caps: CAPS }).catch(() => undefined);
    if (this.settings.backgroundWatch && this.session.token && (this.session.exp ?? 0) > Date.now()) {
      this.platform.watch?.({ server: this.session.server, token: this.session.token });
    }
    void this.loop();
    this.timers.push(setInterval(() => void this.tick(), 15e3));
    this.timers.push(setInterval(() => void this.housekeeping(), 30 * 60e3));
    void this.tick();
  }

  stop() {
    this.running = false;
    clearTimeout(this.nativeTimer);
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.ws?.close();
    this.wake?.();
    this.setStatus('offline');
  }

  /** Nudge the connection loop (e.g. when the OS reports we are back online). */
  poke() {
    this.wake?.();
  }

  private async loop() {
    let backoff = 1000;
    while (this.running) {
      try {
        this.setStatus('connecting');
        await this.authed(async () => undefined);
        await this.housekeeping();
        await this.connectWS();
        backoff = 1000;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) await this.markRevoked();
      }
      if (!this.running) break;
      this.setStatus('offline');
      await new Promise<void>((r) => {
        const t = setTimeout(r, backoff);
        this.wake = () => {
          clearTimeout(t);
          r();
        };
      });
      backoff = Math.min(backoff * 2, 60e3);
    }
  }

  private async housekeeping() {
    if (!this.me || this.revoked) return;
    await this.refreshAll().catch(() => undefined);
    await this.maintainPrekeys().catch(() => undefined);
    await this.flushOutbox();
    if (this.settings.recoveryCode && Date.now() - (this.settings.lastVaultAt ?? 0) > 24 * 3600e3) void this.backupVault().catch(() => undefined);
  }

  private connectWS(): Promise<void> {
    return new Promise((resolve) => {
      const ws = new WebSocket(this.api.wsUrl(), ['nian.v1', 'auth.' + this.session.token]);
      this.ws = ws;
      let alive = Date.now();
      const hb = setInterval(() => {
        if (Date.now() - alive > 70e3) ws.close();
        else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ping' }));
      }, 30e3);
      ws.onopen = () => this.setStatus('online');
      ws.onmessage = (ev) => {
        alive = Date.now();
        let m: any;
        try {
          m = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (m.t === 'msg') void this.serial(() => this.receive(m.m)).then((ok) => ok && ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'ack', ids: [m.m.id] })));
        else if (m.t === 'roster') void this.refreshPerson(m.pid).catch(() => undefined);
        else if (m.t === 'bond') void this.refreshAll().then(() => this.changed('bond'), () => undefined);
        else if (m.t === 'ready') void this.flushOutbox();
      };
      ws.onclose = () => {
        clearInterval(hb);
        if (this.ws === ws) this.ws = undefined;
        resolve();
      };
      ws.onerror = () => {
        // Some WebSocket implementations re-dispatch `error` from close(); detach first so it cannot recurse.
        ws.onerror = null;
        if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
          try {
            ws.close();
          } catch {
            /* already closing */
          }
        }
      };
    });
  }

  // ------------------------------------------------------------------ transport

  private recipients(pids: string[]): RosterDevice[] {
    const out: RosterDevice[] = [];
    for (const p of new Set(pids)) {
      if (p === this.me!.pid) out.push(...this.me!.devices.filter((d) => d.id !== this.me!.did));
      else for (const b of this.activeBonds.filter((x) => x.pid === p)) out.push(...b.devices);
    }
    return [...new Map(out.map((d) => [d.id, d])).values()];
  }

  private async deliver(pids: string[], inner: Inner) {
    if (Date.now() - this.lastRosterCheck > 10 * 60e3) await this.refreshAll().catch(() => undefined);
    const devices = this.recipients(pids);
    if (!devices.length) return;
    const me = this.me!;
    const dsk = kp(me.dsk);
    const { bundles } = await this.authed(() =>
      this.api.req<{ bundles: Record<string, { spk: PublicPrekey; otk: PublicPrekey | null }> }>('POST', '/v1/prekeys/claim', { devices: devices.map((d) => d.id) }),
    );
    const plaintext = utf8(JSON.stringify(inner));
    const items: { to: string; body: string }[] = [];
    for (const d of devices) {
      const b = bundles[d.id];
      if (!b) continue;
      const dpub = unb64(d.dsk);
      // Prekeys are verified against the device key from the IK-signed roster, never trusted from the server.
      const prekey = b.otk ? { id: b.otk.id, pub: verifyPrekey(dpub, 'otk', b.otk), otk: true } : { id: b.spk.id, pub: verifyPrekey(dpub, 'spk', b.spk), otk: false };
      items.push({ to: d.id, body: b64(sealEnvelope({ senderDid: me.did, dsk, recipientDid: d.id, prekey, plaintext })) });
    }
    if (items.length) await this.authed(() => this.api.req('POST', '/v1/messages', { items }));
  }

  private flushing = false;
  async flushOutbox() {
    if (this.flushing || !this.me) return;
    this.flushing = true;
    try {
      while (this.outbox.length) {
        const it = this.outbox[0];
        try {
          await this.deliver(it.pids, it.inner);
        } catch (e) {
          if (e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500)) break;
          if (++it.tries < 3) break;
        }
        this.outbox.shift();
        await this.save('outbox');
      }
    } finally {
      this.flushing = false;
      this.changed('outbox');
    }
  }

  get pendingCount() {
    return this.outbox.length;
  }

  private async enqueue(pids: string[], k: Inner['k'], b: string | null, d: unknown) {
    const inner: Inner = { k, id: newId(), ts: Date.now(), pid: this.me!.pid, b, d };
    this.outbox.push({ pids, inner, tries: 0 });
    await this.save('outbox');
    void this.flushOutbox();
  }

  /** Returns true when the message can be acknowledged (processed or permanently undecryptable). */
  private async receive(m: { id: number; from: string; body: string }): Promise<boolean> {
    if (!this.me) return false;
    let env: Uint8Array;
    try {
      env = unb64(m.body);
      const h = parseHeader(env);
      if (h.recipient !== this.me.did || h.sender !== m.from) return true;
      let owner = this.deviceOwner(h.sender);
      if (!owner) {
        await this.refreshAll().catch(() => undefined);
        owner = this.deviceOwner(h.sender);
        if (!owner) return true;
      }
      const pk = h.otk ? this.prekeys.otk[h.kid] : this.prekeys.spk.find((k) => k.id === h.kid);
      if (!pk) return true;
      const inner = JSON.parse(fromUtf8(openEnvelope(env, owner.dsk, unb64(pk.priv)))) as Inner;
      if (h.otk) {
        delete this.prekeys.otk[h.kid];
        await this.save('prekeys');
      }
      if (inner.pid !== owner.pid || this.seenSet.has(inner.id)) return true;
      this.seen.push(inner.id);
      this.seenSet.add(inner.id);
      if (this.seen.length > SEEN_CAP) this.seenSet.delete(this.seen.shift()!);
      await this.save('seen');
      await this.handle(inner, owner.pid);
    } catch (e) {
      console.warn('drop message', e);
    }
    return true;
  }

  private async handle(inner: Inner, from: string) {
    const own = from === this.me!.pid;
    switch (inner.k) {
      case 'rec': {
        const r = inner.d as Rec;
        if (!own && !this.mayWrite(r, from)) return;
        if (await this.apply(r)) this.react(r, own);
        break;
      }
      case 'snapshot':
        if (own) for (const r of inner.d as Rec[]) await this.apply(r);
        break;
      case 'receipt':
        for (const tid of inner.d as string[]) this.receipts[tid] ??= inner.ts;
        await this.save('receipts');
        break;
    }
    this.changed('recs');
  }

  private mayWrite(r: Rec, from: string): boolean {
    if (r.type === 'profile' || r.type === 'presence') return r.by === from && r.id === `${r.type}:${from}` && r.bond === null;
    const bond = this.activeBonds.find((b) => b.id === r.bond && b.pid === from);
    if (!bond) return false;
    if (r.type === 'bondmeta') return r.id === `bondmeta:${bond.id}`;
    if (r.type === 'aiconsent') return r.by === from && r.id === `aic:${bond.id}:${from}`;
    if (r.type === 'ainote') return r.by === from && r.id.endsWith(`:${from}`);
    const prev = this.recs.get(r.id);
    return r.by === from && (!prev || prev.by === from);
  }

  private async apply(r: Rec): Promise<boolean> {
    const prev = this.recs.get(r.id);
    if (prev && (prev.at > r.at || (prev.at === r.at && prev.dev >= r.dev))) return false;
    this.recs.set(r.id, r);
    await this.kv.set('r:' + r.id, r);
    if (r.type === 'bondmeta') {
      const b = this.bonds.find((x) => x.id === r.bond);
      if (b) {
        const d = r.data as RecMap['bondmeta'];
        b.since = d.since;
        b.relation = d.relation;
        await this.save('bonds');
      }
    }
    if (r.type === 'profile' && r.by !== this.me!.pid) {
      for (const b of this.bonds.filter((x) => x.pid === r.by)) b.profile = r.data as Profile;
      await this.save('bonds');
    }
    if (r.type === 'reminder' || r.type === 'event') void this.syncNative();
    return !prev;
  }

  /** Real-time reactions to new records from a partner. */
  private react(r: Rec, own: boolean) {
    if (own) return;
    const who = this.nameOf(r.by);
    const avatar = this.avatarOf(r.by);
    switch (r.type) {
      case 'thought': {
        const d = r.data as RecMap['thought'];
        void this.enqueue([r.by], 'receipt', r.bond, [r.id]);
        this.alert({ key: 't:' + r.id, kind: 'thought', title: who, body: d.text, emoji: avatar, effect: d.effect, from: r.by, tid: r.id, urgent: d.urgent, hold: cleanHold(d.hold), at: r.ts });
        this.resonate(r as Rec<'thought'>);
        break;
      }
      case 'answer': {
        const d = r.data as RecMap['answer'];
        const mine = r.bond ? this.answerOf(r.bond, d.day, this.me!.pid) : undefined;
        this.alert({ key: 'a:' + r.id, kind: 'system', title: mine ? `${who} 也答了今天的心问` : `${who} 答了今天的心问`, body: mine ? '去看看 TA 写了什么' : '写下你的，才能看见 TA 的', emoji: '💭', effect: 'glow', from: r.by, at: r.ts });
        break;
      }
      case 'reaction': {
        const d = r.data as RecMap['reaction'];
        if (d.kind === 'echo') this.alert({ key: 'x:' + r.id, kind: 'echo', title: `${who} 回响`, body: d.text ?? '❤️', emoji: avatar, effect: 'hearts', from: r.by, at: r.ts });
        break;
      }
      case 'event': {
        const d = r.data as RecMap['event'];
        const rem = this.recs.get(d.rid);
        if (rem && rem.by === this.me!.pid && (d.action === 'ack' || d.action === 'done')) {
          const t = (rem.data as ReminderData).title;
          this.alert({ key: 'e:' + r.id, kind: 'echo', title: `${who} ${d.action === 'done' ? '完成了' : '知道啦'}`, body: t, emoji: (rem.data as ReminderData).emoji, effect: 'sparkle', from: r.by, at: r.ts });
        }
        break;
      }
      case 'reminder': {
        const d = r.data as ReminderData;
        if (d.targets.includes(this.me!.pid) && !r.del)
          this.alert({ key: 'n:' + r.id, kind: 'system', title: `${who} 给你留了一个嘱托`, body: `${d.emoji} ${d.title}`, emoji: avatar, effect: 'glow', from: r.by, at: r.ts, silent: true });
        break;
      }
      case 'capsule':
        this.alert({ key: 'c:' + r.id, kind: 'capsule', title: `${who} 寄来一封时光信`, body: `将于 ${new Date((r.data as RecMap['capsule']).openAt).toLocaleDateString('zh-CN')} 开启`, emoji: '💌', effect: 'glow', from: r.by, at: r.ts });
        break;
    }
  }

  private alert(a: Alert) {
    if (this.fired[a.key]) return;
    this.fired[a.key] = Date.now();
    void this.save('fired');
    const now = Date.now();
    let silent = a.silent ?? false;
    const quiet = this.presenceOf(this.me!.pid)?.quiet;
    if (a.kind === 'thought' && a.urgent && a.from) {
      const log = (this.urgentLog[a.from] = (this.urgentLog[a.from] ?? []).filter((t) => now - t < 86400e3));
      if (log.length >= this.settings.urgentPerDay) a.urgent = false;
      else log.push(now);
    }
    if (!a.urgent && a.kind !== 'reminder' && inQuiet(quiet, now)) silent = true;
    if (!a.urgent && a.kind !== 'reminder' && (this.settings.mutedUntil ?? 0) > now) silent = true;
    this.popupLog = this.popupLog.filter((t) => now - t < 3600e3);
    if (!silent && !a.urgent && a.kind !== 'reminder' && this.popupLog.length >= this.settings.popupPerHour) silent = true;
    if (!silent) this.popupLog.push(now);
    this.emitAlert({ ...a, silent });
  }

  // ------------------------------------------------------------------ records API

  async put<T extends RecType>(type: T, bond: string | null, data: RecMap[T], id = newId(), del = false): Promise<Rec<T>> {
    const me = this.me!;
    const prev = this.recs.get(id);
    const r: Rec<T> = { id, type, bond, by: prev?.by ?? me.pid, at: Math.max(Date.now(), (prev?.at ?? 0) + 1), ts: prev?.ts ?? Date.now(), dev: me.did, data, del };
    await this.apply(r);
    const pids = [me.pid];
    if (bond) {
      const b = this.bonds.find((x) => x.id === bond);
      if (b && !b.ended) pids.push(b.pid);
    } else if (type === 'profile' || type === 'presence') pids.push(...this.activeBonds.map((b) => b.pid));
    await this.enqueue(pids, 'rec', bond, r);
    this.changed('recs');
    return r;
  }

  remove(id: string) {
    const r = this.recs.get(id);
    if (!r) return;
    return this.put(r.type, r.bond, r.data, id, true);
  }

  list<T extends RecType>(type: T, bond?: string | null): Rec<T>[] {
    const out: Rec<T>[] = [];
    for (const r of this.recs.values()) if (r.type === type && !r.del && (bond === undefined || r.bond === bond)) out.push(r as Rec<T>);
    return out.sort((a, b) => b.ts - a.ts);
  }

  /** Device-local, sealed, never synced (e.g. 月老 settings on phones). */
  local<T>(k: string) {
    return this.kv.get<T>('local:' + k);
  }
  setLocal(k: string, v: unknown) {
    return v === undefined ? this.kv.del('local:' + k) : this.kv.set('local:' + k, v);
  }

  nameOf(pid: string) {
    if (pid === this.me?.pid) return this.me.profile.name;
    return this.bonds.find((b) => b.pid === pid)?.profile.name ?? 'TA';
  }
  avatarOf(pid: string) {
    if (pid === this.me?.pid) return this.me.profile.avatar;
    return this.bonds.find((b) => b.pid === pid)?.profile.avatar ?? '💗';
  }
  presenceOf(pid: string) {
    const r = this.recs.get(`presence:${pid}`);
    return r && !r.del ? (r.data as RecMap['presence']) : undefined;
  }
  presenceAt(pid: string) {
    return this.recs.get(`presence:${pid}`)?.at;
  }

  async sendThought(bond: string, text = KNOT_THOUGHT.text, effect = KNOT_THOUGHT.effect, preset?: string, urgent = false, hold?: number, ai = false) {
    const r = await this.put('thought', bond, { text: text.slice(0, 500), effect, preset, urgent, hold: cleanHold(hold), ai: ai || undefined });
    this.resonate(r);
    return r;
  }

  /** 灵犀: both people reached for each other within a few seconds. */
  private resonate(r: Rec<'thought'>) {
    const other = this.list('thought', r.bond).find((t) => t.by !== r.by && t.id !== r.id && Math.abs(t.ts - r.ts) <= RESONANCE_MS);
    if (!other) return;
    const [a, b] = [r.id, other.id].sort();
    this.alert({ key: `rs:${a}:${b}`, kind: 'echo', title: '心有灵犀', body: '同一刻，你们念了彼此', emoji: '🪢', effect: 'resonance', at: Date.now() });
  }

  /** Number of 灵犀 moments in a bond. */
  resonances(bond: string): number {
    const ts = this.list('thought', bond).sort((a, b) => a.ts - b.ts);
    let n = 0;
    for (let i = 1; i < ts.length; i++) {
      if (ts[i].by !== ts[i - 1].by && ts[i].ts - ts[i - 1].ts <= RESONANCE_MS) {
        n++;
        i++;
      }
    }
    return n;
  }

  /** 红线: consecutive days on which both people reached out at least once (today may still be pending). */
  streak(bond: string, now = Date.now()): number {
    const me = this.me!.pid;
    const days = new Map<string, number>();
    for (const t of this.list('thought', bond)) days.set(dayKeyOf(t.ts), (days.get(dayKeyOf(t.ts)) ?? 0) | (t.by === me ? 1 : 2));
    const day = new Date(now);
    day.setHours(12, 0, 0, 0);
    if (days.get(dayKeyOf(day.getTime())) !== 3) day.setDate(day.getDate() - 1);
    let n = 0;
    while (days.get(dayKeyOf(day.getTime())) === 3) {
      n++;
      day.setDate(day.getDate() - 1);
    }
    return n;
  }

  answer(bond: string, day: string, q: number, text: string) {
    return this.put('answer', bond, { day, q, text: text.slice(0, 600) }, `ans:${bond}:${day}:${this.me!.pid}`);
  }

  answerOf(bond: string, day: string, pid: string): Rec<'answer'> | undefined {
    const r = this.recs.get(`ans:${bond}:${day}:${pid}`);
    return r && !r.del && r.type === 'answer' && r.by === pid ? (r as Rec<'answer'>) : undefined;
  }

  echo(tid: string, text: string) {
    const t = this.recs.get(tid);
    if (!t) return;
    return this.put('reaction', t.bond, { tid, kind: 'echo', text });
  }

  async saveProfile(p: Partial<Omit<Profile, 'at'>>) {
    const profile = { ...this.me!.profile, ...p, at: Date.now() };
    this.me!.profile = profile;
    await this.save('me');
    await this.put('profile', null, profile, `profile:${this.me!.pid}`);
  }

  setPresence(p: RecMap['presence']) {
    return this.put('presence', null, p, `presence:${this.me!.pid}`);
  }

  setBondMeta(bond: string, d: RecMap['bondmeta']) {
    return this.put('bondmeta', bond, d, `bondmeta:${bond}`);
  }

  reminderAction(rid: string, occ: number, action: EventAction, snoozeMin = 10) {
    const r = this.recs.get(rid);
    if (!r) return;
    const until = action === 'snooze' ? Date.now() + snoozeMin * 60e3 : undefined;
    return this.put('event', r.bond, { rid, occ, action, until });
  }

  eventsFor(rid: string) {
    return this.list('event').filter((e) => e.data.rid === rid);
  }

  /** Latest state of a specific occurrence (by any target). */
  occState(rid: string, occ: number) {
    return this.eventsFor(rid)
      .filter((e) => e.data.occ === occ)
      .sort((a, b) => b.ts - a.ts);
  }

  // ------------------------------------------------------------------ local scheduler

  private remindersForMe() {
    return this.list('reminder').filter((r) => !r.data.paused && r.data.targets.includes(this.me!.pid));
  }

  async tick() {
    if (!this.me) return;
    const now = Date.now();
    let from = this.lastTick;
    if (now - from > 6 * 3600e3) from = now - 6 * 3600e3;
    for (const r of this.remindersForMe()) {
      const d = r.data;
      const leads = [0, ...d.pre];
      for (const lead of leads) {
        const occs = occurrences(d.schedule, from + lead * 60e3, 50, now - from + lead * 60e3 + 1);
        for (const occ of occs) {
          const fireAt = occ - lead * 60e3;
          if (fireAt > now || fireAt <= from) continue;
          if (occ < r.ts) continue;
          const handled = this.occState(r.id, occ).some((e) => e.by === this.me!.pid && e.data.action !== 'snooze');
          if (handled) continue;
          this.alert({
            key: `r:${r.id}:${occ}:${lead}`,
            kind: 'reminder',
            title: lead ? `${leadLabel(lead)}后 · ${r.by === this.me!.pid ? '给自己的嘱托' : this.nameOf(r.by) + ' 的嘱托'}` : r.by === this.me!.pid ? '给自己的嘱托' : `${this.nameOf(r.by)} 的嘱托`,
            body: d.title,
            emoji: d.emoji,
            effect: effectFor(d.title),
            from: r.by,
            rid: r.id,
            occ,
            at: fireAt,
            silent: now - fireAt > 15 * 60e3,
          });
        }
      }
    }
    for (const e of this.list('event')) {
      const until = e.data.until;
      if (e.by !== this.me.pid || e.data.action !== 'snooze' || !until || until > now || until <= from) continue;
      const r = this.recs.get(e.data.rid) as Rec<'reminder'> | undefined;
      const later = this.occState(e.data.rid, e.data.occ).some((x) => x.ts > e.ts && x.by === this.me!.pid);
      if (!r || r.del || r.data.paused || !r.data.targets.includes(this.me.pid) || later) continue;
      this.alert({ key: `s:${e.id}`, kind: 'reminder', title: '稍后提醒', body: r.data.title, emoji: r.data.emoji, effect: effectFor(r.data.title), from: r.by, rid: r.id, occ: e.data.occ, at: until });
    }
    for (const c of this.list('capsule')) {
      if (c.by === this.me.pid || c.data.openAt > now || c.data.openAt <= from) continue;
      this.alert({ key: `co:${c.id}`, kind: 'capsule', title: '时光信到了', body: `${this.nameOf(c.by)} 写给此刻的你`, emoji: '💌', effect: 'glow', from: c.by, at: c.data.openAt });
    }
    this.lastTick = now;
    await this.save('lastTick');
    for (const [k, t] of Object.entries(this.fired)) if (now - t > 4 * 86400e3) delete this.fired[k];
  }

  private nativeTimer?: ReturnType<typeof setTimeout>;
  syncNative() {
    if (!this.platform.scheduleNative || !this.me || this.revoked) return;
    clearTimeout(this.nativeTimer);
    this.nativeTimer = setTimeout(() => {
      const now = Date.now();
      const items: NativeItem[] = [];
      const pid = this.me!.pid;
      const reminders = this.remindersForMe();
      const records = new Map(reminders.map((r) => [r.id, r]));
      const latest = new Map<string, Rec<'event'>>();
      for (const e of this.list('event')) {
        if (e.by !== pid || !records.has(e.data.rid)) continue;
        const k = `${e.data.rid}:${e.data.occ}`;
        if ((latest.get(k)?.ts ?? -1) < e.ts) latest.set(k, e);
      }
      const append = (r: Rec<'reminder'>, occ: number, at: number, key: string, prefix = '') => {
        if (at <= now) return;
        items.push({ id: hash32(key), key, at, title: prefix + (r.by === pid ? '给自己的嘱托' : `${this.nameOf(r.by)}的嘱托`), body: `${r.data.emoji} ${r.data.title}`, rid: r.id, occ });
      };
      for (const r of reminders) {
        for (const lead of [0, ...r.data.pre]) {
          const offset = lead * 60e3;
          for (const occ of occurrences(r.data.schedule, now + offset, 60, 8 * 86400e3)) {
            if (occ < r.ts || latest.has(`${r.id}:${occ}`)) continue;
            append(r, occ, occ - offset, `r:${r.id}:${occ}:${lead}`, lead ? `提前 ${leadLabel(lead)} · ` : '');
          }
        }
      }
      for (const e of latest.values()) {
        if (e.data.action === 'snooze' && e.data.until) {
          append(records.get(e.data.rid)!, e.data.occ, e.data.until, `s:${e.id}`, '稍后提醒 · ');
        }
      }
      items.sort((a, b) => a.at - b.at);
      void this.platform.scheduleNative!(items.slice(0, 60)).catch(() => undefined);
    }, 500);
  }

  // ------------------------------------------------------------------ pairing

  private secretFor(box: Box) {
    const secret = newSecret();
    return { secret, code: box.nameplate + secret };
  }

  /** Invite a partner (bond) or another of my devices (link). Resolves when finished. */
  async invite(mode: 'bond' | 'link', onCode: (code: string) => void, onVerified: (sas: string[], verse?: number[]) => void, opts: { relation?: Relation; signal?: AbortSignal } = {}) {
    const box = await this.authed(() => this.api.req<Box>('POST', '/v1/pair/open', { mode }));
    const { secret, code } = this.secretFor(box);
    onCode(code);
    const ch = await pake(this.api, box, secret, opts.signal);
    onVerified(ch.sas, ch.verse);
    try {
      return mode === 'bond' ? await this.bondAsInviter(ch, opts.relation ?? 'lover') : await this.linkAsExisting(ch);
    } finally {
      await ch.close();
    }
  }

  /** Join with a code from a partner. Requires an identity. */
  async joinBond(code: string, onVerified: (sas: string[], verse?: number[]) => void, signal?: AbortSignal) {
    const { nameplate, secret } = splitCode(code);
    const box = await this.api.req<Box>('POST', '/v1/pair/join', { nameplate }).catch((e) => {
      throw e instanceof ApiError && e.status === 404 ? new PairError('not_found') : e;
    });
    if (box.mode !== 'bond') throw new PairError('protocol');
    const ch = await pake(this.api, box, secret, signal);
    onVerified(ch.sas, ch.verse);
    try {
      const me = this.me!;
      await ch.send({ v: 1, pid: me.pid, ik: me.ik.pub, roster: me.roster, profile: me.profile });
      const peer = await ch.recv<{ pid: string; ik: string; roster: SignedRoster; profile: Profile; bondId: string; token: string; relation: Relation; since?: string }>();
      const body = verifyRoster(peer.roster, peer.ik);
      if (body.pid !== peer.pid || peer.pid === me.pid) throw new PairError('protocol');
      await this.authed(() => this.api.req('POST', '/v1/bonds/join', { bondId: peer.bondId, token: peer.token }));
      return this.addBond(peer.bondId, peer, body.ver, body.devices, peer.relation, peer.since);
    } finally {
      await ch.close();
    }
  }

  private async bondAsInviter(ch: Channel, relation: Relation) {
    const me = this.me!;
    const token = random(32);
    const { bondId } = await this.authed(() => this.api.req<{ bondId: string }>('POST', '/v1/bonds', { tokenHash: b64(sha256(token)) }));
    await ch.send({ v: 1, pid: me.pid, ik: me.ik.pub, roster: me.roster, profile: me.profile, bondId, token: b64(token), relation });
    const peer = await ch.recv<{ pid: string; ik: string; roster: SignedRoster; profile: Profile }>();
    const body = verifyRoster(peer.roster, peer.ik);
    if (body.pid !== peer.pid || peer.pid === me.pid) throw new PairError('protocol');
    return this.addBond(bondId, peer, body.ver, body.devices, relation);
  }

  private async addBond(id: string, peer: { pid: string; ik: string; profile: Profile }, ver: number, devices: RosterDevice[], relation: Relation, since?: string) {
    const bond: Bond = { id, pid: peer.pid, ik: peer.ik, rosterVer: ver, devices, profile: peer.profile, relation, since, verified: false, createdAt: Date.now() };
    this.bonds = [...this.bonds.filter((b) => b.id !== id), bond];
    await this.save('bonds');
    if (!this.settings.primaryBond || !this.primary) await this.updateSettings({ primaryBond: id });
    this.changed('bond');
    if (this.settings.recoveryCode) void this.backupVault().catch(() => undefined);
    return bond;
  }

  private snapshot(limit = 4000): Rec[] {
    return [...this.recs.values()].sort((a, b) => b.at - a.at).slice(0, limit);
  }

  private async linkAsExisting(ch: Channel) {
    const dev = await ch.recv<{ did: string; dsk: string; name: string }>();
    if (idFor(unb64(dev.dsk, 32)) !== dev.did) throw new PairError('protocol');
    if (this.me!.devices.length >= 8) throw new PairError('protocol');
    await this.refreshPerson(this.me!.pid).catch(() => undefined);
    const me = this.me!;
    let recs = this.snapshot();
    while (recs.length > 50 && JSON.stringify(recs).length > 1_400_000) recs = recs.slice(0, Math.floor(recs.length * 0.7));
    await ch.send({ v: 1, ik: me.ik, profile: me.profile, roster: me.roster, rosterVer: me.rosterVer, devices: me.devices, bonds: this.bonds, recs, settings: { primaryBond: this.settings.primaryBond } });
    const done = await ch.recv<{ ok: boolean }>();
    await this.refreshPerson(me.pid).catch(() => undefined);
    this.changed();
    return done.ok;
  }

  /** On a fresh device: become another device of an existing identity. */
  async linkAsNew(code: string, onVerified: (sas: string[], verse?: number[]) => void, signal?: AbortSignal) {
    const { nameplate, secret } = splitCode(code);
    const box = await this.api.req<Box>('POST', '/v1/pair/join', { nameplate }).catch((e) => {
      throw e instanceof ApiError && e.status === 404 ? new PairError('not_found') : e;
    });
    if (box.mode !== 'link') throw new PairError('protocol');
    const ch = await pake(this.api, box, secret, signal);
    onVerified(ch.sas, ch.verse);
    try {
      const dsk = newSigningKey();
      await ch.send({ did: idFor(dsk.pub), dsk: b64(dsk.pub), name: this.platform.deviceName() });
      const d = await ch.recv<{ ik: { priv: string; pub: string }; profile: Profile; roster: SignedRoster; rosterVer: number; devices: RosterDevice[]; bonds: Bond[]; recs: Rec[]; settings: Partial<Settings> }>();
      const ik = kp(d.ik);
      verifyRoster(d.roster, d.ik.pub);
      this.bonds = d.bonds;
      await this.save('bonds');
      for (const r of d.recs) {
        this.recs.set(r.id, r);
        await this.kv.set('r:' + r.id, r);
      }
      await this.adoptIdentity(ik, dsk, d.profile, d.devices, d.rosterVer);
      await this.updateSettings(d.settings);
      await ch.send({ ok: true });
    } finally {
      await ch.close();
    }
  }

  // ------------------------------------------------------------------ recovery

  private static async vaultKeys(code: string) {
    const norm = utf8(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    const lookup = sha256(labeled('nian/vault/lookup/v1', norm));
    const key = await argon2idAsync(norm, utf8('nian/vault/key/v1'), { t: 3, m: 16384, p: 1, dkLen: 32 });
    return { lookup, key };
  }

  async enableRecovery(): Promise<string> {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = random(20);
    const code = Array.from(r, (b) => alphabet[b & 31]).join('');
    await this.updateSettings({ recoveryCode: code });
    await this.backupVault();
    return code;
  }

  async backupVault() {
    const code = this.settings.recoveryCode;
    if (!code || !this.me) return;
    const { lookup, key } = await Engine.vaultKeys(code);
    const me = this.me;
    const payload = { v: 1, ik: me.ik, profile: me.profile, bonds: this.bonds, recs: this.snapshot(2500) };
    const blob = aeadSeal(key, utf8(JSON.stringify(payload)), lookup);
    await this.authed(() => this.api.req('PUT', '/v1/vault', { lookup: b64(lookup), blob: b64(blob) }));
    await this.updateSettings({ lastVaultAt: Date.now() });
  }

  async disableRecovery() {
    await this.authed(() => this.api.req('DELETE', '/v1/vault'));
    await this.updateSettings({ recoveryCode: undefined, lastVaultAt: undefined });
  }

  /** Restore identity on this (fresh) device. Other devices of this identity are signed out. */
  async restore(code: string) {
    const { lookup, key } = await Engine.vaultKeys(code);
    const { blob } = await this.api.req<{ blob: string }>('POST', '/v1/vault/fetch', { lookup: b64(lookup) });
    const d = JSON.parse(fromUtf8(aeadOpen(key, unb64(blob), lookup))) as { ik: { priv: string; pub: string }; profile: Profile; bonds: Bond[]; recs: Rec[] };
    this.bonds = d.bonds;
    await this.save('bonds');
    for (const r of d.recs) {
      this.recs.set(r.id, r);
      await this.kv.set('r:' + r.id, r);
    }
    await this.adoptIdentity(kp(d.ik), newSigningKey(), d.profile, []);
    await this.updateSettings({ recoveryCode: code.toUpperCase().replace(/[^A-Z0-9]/g, '') });
    await this.backupVault().catch(() => undefined);
  }

  // ------------------------------------------------------------------ misc

  async wipe() {
    this.stop();
    this.platform.watch?.(null);
    await this.platform.scheduleNative?.([]).catch(() => undefined);
    await this.api.req('POST', '/v1/auth/logout').catch(() => undefined);
    await this.kv.clear();
  }

  async exportBackup(): Promise<string> {
    return JSON.stringify({ app: 'nian', v: 1, exportedAt: new Date().toISOString(), profile: this.me?.profile, bonds: this.bonds.map((b) => ({ id: b.id, profile: b.profile, since: b.since, relation: b.relation })), records: [...this.recs.values()] }, null, 2);
  }

  debugStats() {
    return { otks: Object.keys(this.prekeys.otk).length, spk: this.prekeys.spk.length, outbox: this.outbox.length, recs: this.recs.size };
  }

  /** Wait for the outbox to drain (tests and graceful shutdown). */
  async drain(timeout = 15e3) {
    const end = Date.now() + timeout;
    while (this.outbox.length && Date.now() < end) {
      await this.flushOutbox();
      if (this.outbox.length) await sleep(200);
    }
  }
}

function leadLabel(min: number) {
  if (min % 1440 === 0) return `${min / 1440} 天`;
  if (min % 60 === 0) return `${min / 60} 小时`;
  return `${min} 分钟`;
}

export function effectFor(title: string) {
  if (/水/.test(title)) return 'ripple';
  if (/睡|晚安/.test(title)) return 'moon';
  if (/药/.test(title)) return 'glow';
  if (/运动|健身|跑|走/.test(title)) return 'sparkle';
  return 'bell';
}

function hash32(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 1) % 2147483647;
}
