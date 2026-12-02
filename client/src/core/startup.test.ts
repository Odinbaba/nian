import 'fake-indexeddb/auto';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { describe, expect, it } from 'vitest';
import { b64, concat, random, utf8 } from './bytes';
import { idbKV, SealedKV, VaultReadError } from './kv';
import { idFor, newSigningKey, signRoster } from './protocol';
import { openLocalEngine } from './startup';

const platform = { kind: 'test', deviceName: () => 'Upgrade' } as const;
const server = 'https://relay.example.test';
const legacy = new Uint8Array(32);
const open = (name: string, version?: number) => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open(name, version);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// The v1 wire format, independent of the current writer. No real identities or device secrets.
function v1(key: Uint8Array, slot: string, value: unknown) {
  const nonce = random(24);
  return concat(nonce, xchacha20poly1305(key, nonce, utf8(slot)).encrypt(utf8(JSON.stringify(value))));
}
function profile() {
  const ik = newSigningKey(), dsk = newSigningKey();
  const pid = idFor(ik.pub), did = idFor(dsk.pub);
  const pair = (k: typeof ik) => ({ priv: b64(k.priv), pub: b64(k.pub) });
  const devices = [{ id: did, dsk: b64(dsk.pub), at: 1 }];
  const me = { pid, did, ik: pair(ik), dsk: pair(dsk), roster: signRoster(ik, 1, devices), rosterVer: 1,
    devices, deviceName: 'Old PC', createdAt: 1, profile: { name: 'Archive', at: 1, avatar: '', color: '#000000' } };
  return { me, bonds: [], session: { server, token: 'fixture-only', exp: 123 },
    settings: { theme: 'day' }, prekeys: { nextId: 2, spk: [], otk: {} }, seen: ['receipt'],
    'r:one': { id: 'one', type: 'reminder', by: pid, dev: did, data: { title: 'Old reminder' } } };
}
async function seed(name: string, key: Uint8Array, values: Record<string, unknown>, version = 1) {
  const db = await open(name, version);
  try {
    const raw = idbKV(db);
    for (const [k,v] of Object.entries(values)) await raw.set(k, v1(key, k, v));
  } finally { db.close(); }
}
async function snapshot(name: string) {
  const db = await open(name);
  try {
    const raw = idbKV(db);
    return { version: db.version, data: Object.fromEntries(await Promise.all((await raw.keys('')).map(async k => [k, await raw.get(k)]))) };
  } finally { db.close(); }
}

describe('local vault compatibility', () => {
  it('owns its key and reopens a fresh v2 profile after the bridge buffer is wiped', async () => {
    const key = random(32), bridge = key.slice(), name = 'fresh';
    const first = await openLocalEngine(bridge, platform, name);
    expect(bridge.every(b => !b)).toBe(true);
    expect(await snapshot(name)).toEqual({ version: 2, data: {} });
    await first.setServer(server);
    await first.updateSettings({ theme: 'day' });
    const next = await openLocalEngine(key.slice(), platform, name);
    expect(next.session.server).toBe(server);
    expect(next.settings.theme).toBe('day');
    await expect(openLocalEngine(legacy.slice(), platform, name)).rejects.toThrow('Invalid local data key');
  });

  it('keeps the relay in a legacy session-only profile instead of deleting the slot', async () => {
    const key = random(32), name = 'first-run';
    await seed(name, legacy, { session: { server } });
    const e = await openLocalEngine(key, platform, name);
    expect(e.session.server).toBe(server);
    expect(e.me).toBeUndefined();
  });

  it('re-seals every legacy slot; the identity, device, session and original record survive a cold start', async () => {
    const key = random(32), name = 'populated', values = profile();
    await seed(name, legacy, values);
    const before = await snapshot(name);
    const e = await openLocalEngine(key.slice(), platform, name);
    expect(e.me).toEqual(values.me);
    expect(e.recs.get('one')).toEqual(values['r:one']);
    expect(e.session).toEqual(values.session);
    const db = await open(name);
    try {
      const raw = idbKV(db), vault = new SealedKV(raw, key);
      for (const [k, v] of Object.entries(values)) {
        expect(await vault.get(k)).toEqual(v);
        const sealed = (await raw.get(k))!;
        expect(sealed).not.toEqual(before.data[k]);
        expect(() => xchacha20poly1305(legacy, sealed.subarray(0, 24), utf8(k)).decrypt(sealed.subarray(24))).toThrow();
      }
    } finally { db.close(); }
    await expect(open(name, 1)).rejects.toMatchObject({ name: 'VersionError' });
    await e.updateSettings({ sound: false });
    const next = await openLocalEngine(key.slice(), platform, name);
    expect(next.me?.did).toBe(values.me.did);
    expect(next.settings.sound).toBe(false);
  });

  it('upgrades a healthy 1.2/1.3.1 profile without rewriting ciphertext', async () => {
    const key = random(32), name = 'healthy';
    await seed(name, key, profile());
    const before = await snapshot(name);
    await openLocalEngine(key, platform, name);
    expect(await snapshot(name)).toEqual({ version: 2, data: before.data });
  });

  it.each(['bad-last-tag', 'mixed-keys', 'wrong-key', 'inconsistent-identity', 'unreadable-session'])(
    'rolls back the version and every byte on %s, including earlier cursor updates', async scenario => {
      const key = random(32), values = profile(), name = scenario;
      if (scenario === 'inconsistent-identity') values.me.ik.priv = values.me.dsk.priv;
      if (scenario === 'unreadable-session') await seed(name, random(32), { session: { server } });
      else await seed(name, scenario === 'wrong-key' ? random(32) : legacy, values);
      const db = await open(name);
      const raw = idbKV(db);
      if (scenario === 'bad-last-tag') await raw.set('zz', v1(legacy, 'a-different-slot', 1));
      if (scenario === 'mixed-keys') await raw.set('zz', v1(key, 'zz', true));
      db.close();
      const before = await snapshot(name);
      await expect(openLocalEngine(key, platform, name)).rejects.toBeInstanceOf(VaultReadError);
      expect(await snapshot(name)).toEqual(before);
    });

  it('never tries the legacy format once the schema has advanced', async () => {
    const name = 'no-downgrade';
    await seed(name, legacy, { session: { server } }, 2);
    const before = await snapshot(name);
    await expect(openLocalEngine(random(32), platform, name)).rejects.toMatchObject({ slot: 'session' });
    expect(await snapshot(name)).toEqual(before);
  });

  it('does not migrate later with a wiped key if another window blocks the upgrade', async () => {
    const name = 'blocked', key = random(32);
    await seed(name, legacy, { session: { server } });
    const before = await snapshot(name), old = await open(name, 1);
    try { await expect(openLocalEngine(key.slice(), platform, name)).rejects.toMatchObject({ reason: 'busy' }); }
    finally { old.close(); }
    expect(await snapshot(name)).toEqual(before);
    expect((await openLocalEngine(key, platform, name)).session.server).toBe(server);
  });
});
