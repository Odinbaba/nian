/**
 * End-to-end: two people, three devices, real Go relay. Run with
 *   NIAN_SERVER_BIN=/path/to/nian-server npx vitest run src/core/engine.e2e.test.ts
 */
import 'fake-indexeddb/auto';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { random } from './bytes';
import { Engine, type NativeItem } from './engine';
import { idbKV, memoryKV, SealedKV } from './kv';
import { openLocalEngine } from './startup';
import type { Alert } from './types';

const BIN = process.env.NIAN_SERVER_BIN;
const PORT = 18000 + Math.floor(Math.random() * 1000);
const URL = process.env.NIAN_SERVER_URL ?? `http://127.0.0.1:${PORT}`;
let proc: ChildProcess | undefined;

async function engine(name: string) {
  const e = await Engine.open(new SealedKV(memoryKV(), random(32)), { kind: 'test', deviceName: () => name });
  await e.setServer(URL);
  return e;
}

function nextAlert(e: Engine, pred: (a: Alert) => boolean = () => true, ms = 15000) {
  return new Promise<Alert>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('alert timeout')), ms);
    const h = (ev: Event) => {
      const a = (ev as CustomEvent<Alert>).detail;
      if (pred(a)) {
        clearTimeout(t);
        e.removeEventListener('alert', h);
        resolve(a);
      }
    };
    e.addEventListener('alert', h);
  });
}

const until = async (f: () => boolean, ms = 15000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error('until timeout');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe.skipIf(!BIN && !process.env.NIAN_SERVER_URL)('e2e', () => {
  beforeAll(async () => {
    if (!BIN) return;
    const dir = mkdtempSync(join(tmpdir(), 'nian-'));
    proc = spawn(BIN, ['-addr', `127.0.0.1:${PORT}`, '-db', join(dir, 'e2e.db')], { stdio: 'inherit' });
    for (let i = 0; i < 50; i++) {
      try {
        await fetch(`${URL}/v1/health`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  });
  afterAll(() => proc?.kill());

  it('keeps a new profile and session across restarts', async () => {
    const key = random(32);
    const platform = { kind: 'test', deviceName: () => 'Restart test' } as const;
    const first = await openLocalEngine(idbKV('first-launch-e2e'), key.slice(), platform);
    await first.checkServer(URL);
    await first.setServer(URL);
    await first.createIdentity({ name: '小满', avatar: '🐱', color: '#ff5d7a' });

    const next = await openLocalEngine(idbKV('first-launch-e2e'), key.slice(), platform);
    expect(next.me?.profile.name).toBe('小满');
    expect(next.me?.pid).toBe(first.me?.pid);
    expect(next.session.server).toBe(URL);
    try {
      next.start();
      await until(() => next.status === 'online');
    } finally {
      next.stop();
    }
  });

  it('keeps native reminder times in step with advance alerts, snoozes and pauses', async () => {
    let scheduled: NativeItem[] = [];
    const e = await Engine.open(new SealedKV(memoryKV(), random(32)), {
      kind: 'test',
      deviceName: () => 'Native scheduler test',
      scheduleNative: async (items) => { scheduled = items; },
    });
    await e.setServer(URL);
    await e.createIdentity({ name: '小满', avatar: '🐱', color: '#ff5d7a' });
    const at = Date.now() + 3_600_000;
    const r = await e.put('reminder', null, { title: '带伞', emoji: '☔', targets: [e.me!.pid], schedule: { type: 'once', at }, pre: [15] });
    try {
      await until(() => scheduled.length === 2);
      expect(scheduled.map((item) => [item.at, item.occ, item.key])).toEqual([
        [at - 900_000, at, `r:${r.id}:${at}:15`],
        [at, at, `r:${r.id}:${at}:0`],
      ]);
      const snooze = (await e.reminderAction(r.id, at, 'snooze'))!;
      await until(() => scheduled.length === 1);
      expect(scheduled[0]).toMatchObject({ at: snooze.data.until, occ: at, key: `s:${snooze.id}` });
      await e.put('reminder', null, { ...r.data, paused: true }, r.id);
      await until(() => scheduled.length === 0);
    } finally {
      e.stop();
    }
  });

  it('pairs, messages, links devices, revokes and recovers', async () => {
    const alice = await engine('Alice-PC');
    const bob = await engine('Bob-Phone');
    await alice.createIdentity({ name: '阿念', avatar: '🐱', color: '#ff5d7a' });
    await bob.createIdentity({ name: '小禾', avatar: '🐻', color: '#5bc8ff' });

    // --- bond via CPace
    let code = '';
    let sasA: string[] = [];
    let sasB: string[] = [];
    const inv = alice.invite('bond', (c) => (code = c), (s) => (sasA = s));
    await until(() => code.length === 8);
    const joined = await bob.joinBond(code, (s) => (sasB = s));
    const bondA = await inv;
    expect(sasA).toEqual(sasB);
    expect(bondA.id).toBe(joined.id);
    expect(bondA.profile.name).toBe('小禾');
    expect(joined.profile.name).toBe('阿念');

    // --- a wrong code cannot pair (and burns the nameplate)
    let code2 = '';
    const inv2 = alice.invite('bond', (c) => (code2 = c), () => undefined).catch((e) => e);
    await until(() => code2.length === 8);
    const wrong = code2.slice(0, 2) + ((Number(code2.slice(2)) + 1) % 1e6).toString().padStart(6, '0');
    await expect(bob.joinBond(wrong, () => undefined)).rejects.toThrow(/mismatch|peer/);
    expect(String(await inv2)).toMatch(/mismatch|peer/);

    alice.start();
    bob.start();
    await until(() => alice.status === 'online' && bob.status === 'online');

    // --- thought
    const got = nextAlert(bob, (a) => a.kind === 'thought');
    const t = await alice.sendThought(bondA.id, '想你了', 'hearts');
    const a1 = await got;
    expect(a1.body).toBe('想你了');
    expect(a1.title).toBe('阿念');
    await until(() => !!alice.receipts[t.id]);

    // --- echo back
    const echo = nextAlert(alice, (a) => a.kind === 'echo');
    await bob.echo(t.id, '收到啦 😘');
    expect((await echo).body).toBe('收到啦 😘');

    // --- 灵犀: bob reaches back within seconds; both sides celebrate
    const rsA = nextAlert(alice, (a) => a.effect === 'resonance');
    const rsB = nextAlert(bob, (a) => a.effect === 'resonance');
    await bob.sendThought(joined.id, '念了你一下', 'knot', 'knot');
    await Promise.all([rsA, rsB]);
    expect(alice.resonances(bondA.id)).toBe(1);

    // --- 心问: answers travel sealed; each side can read the other's once both have answered
    const day = '2026-12-02';
    const asked = nextAlert(bob, (a) => a.title.includes('心问'));
    await alice.answer(bondA.id, day, 3, '你说“慢慢来，我在”的时候');
    await asked;
    await bob.answer(joined.id, day, 3, '雨里等我的那天');
    await until(() => !!alice.answerOf(bondA.id, day, bob.me!.pid));
    expect(bob.answerOf(joined.id, day, alice.me!.pid)?.data.text).toContain('慢慢来');
    expect(alice.answerOf(bondA.id, day, bob.me!.pid)?.data.text).toBe('雨里等我的那天');

    // --- reminder from alice to bob, due now; bob acks; alice gets the echo
    const rem = await alice.put('reminder', bondA.id, { title: '带伞', emoji: '☔', targets: [bob.me!.pid], schedule: { type: 'once', at: Date.now() + 1500 }, pre: [] });
    await until(() => bob.recs.has(rem.id));
    const due = nextAlert(bob, (a) => a.kind === 'reminder');
    await new Promise((r) => setTimeout(r, 1700));
    await bob.tick();
    const r1 = await due;
    expect(r1.body).toBe('带伞');
    const ack = nextAlert(alice, (a) => a.kind === 'echo' && a.body === '带伞');
    await bob.reminderAction(rem.id, r1.occ!, 'ack');
    expect((await ack).title).toContain('知道啦');

    // --- link a second device for alice
    const alice2 = await engine('Alice-Phone');
    let lcode = '';
    const link = alice.invite('link', (c) => (lcode = c), () => undefined);
    await until(() => lcode.length === 8);
    await alice2.linkAsNew(lcode, () => undefined);
    expect(await link).toBe(true);
    expect(alice2.me!.pid).toBe(alice.me!.pid);
    expect(alice2.recs.has(t.id)).toBe(true);
    alice2.start();
    await until(() => alice2.status === 'online');
    await bob.refreshAll();
    expect(bob.bonds[0].devices.length).toBe(2);

    // bob's thought reaches both of alice's devices
    const p1 = nextAlert(alice, (a) => a.body === '晚安');
    const p2 = nextAlert(alice2, (a) => a.body === '晚安');
    await bob.sendThought(joined.id, '晚安', 'moon');
    await Promise.all([p1, p2]);

    // own-device sync: a reminder created on alice2 appears on alice
    const own = await alice2.put('reminder', null, { title: '喝水', emoji: '💧', targets: [alice.me!.pid], schedule: { type: 'daily', times: ['11:00'] }, pre: [] });
    await until(() => alice.recs.has(own.id));

    // Shared time capsule, anniversary and wish list use the encrypted record stream.
    const openAt = Date.now() + 86_400_000;
    const capsule = await alice.put('capsule', bondA.id, { text: '明天打开', openAt });
    const anniversary = await alice.put('anniv', bondA.id, { title: '下次见面', date: '2027-01-20', emoji: '📅', yearly: false, kind: 'custom' });
    const wish = await alice.put('wish', bondA.id, { text: '一起去海边', emoji: '🌊', done: false });
    await until(() => [capsule, anniversary, wish].every(r => bob.recs.has(r.id)));
    expect(bob.list('capsule', bondA.id).find(r => r.id === capsule.id)?.data.openAt).toBe(openAt);
    await alice.put('wish', bondA.id, { ...wish.data, done: true }, wish.id);
    await until(() => bob.list('wish', bondA.id).find(r => r.id === wish.id)?.data.done === true);

    // A disconnected recipient sees a queued message after reconnect, once rather than twice.
    bob.stop();
    const queued = await alice.sendThought(bondA.id, '回来后再看', 'glow');
    await until(() => alice.pendingCount === 0);
    expect(bob.recs.has(queued.id)).toBe(false);
    const back = nextAlert(bob, (a) => a.tid === queued.id);
    bob.start();
    expect((await back).body).toBe('回来后再看');
    expect(bob.list('thought', bondA.id).filter(r => r.id === queued.id)).toHaveLength(1);

    // --- revoke alice2 from alice
    await alice.revokeDevice(alice2.me!.did);
    await until(() => alice2.revoked, 20000);

    // --- recovery
    const rc = await alice.enableRecovery();
    const alice3 = await engine('Alice-New');
    await alice3.restore(rc);
    expect(alice3.me!.pid).toBe(alice.me!.pid);
    expect(alice3.bonds[0].pid).toBe(bob.me!.pid);
    alice3.start();
    await until(() => alice3.status === 'online');
    await bob.refreshAll();
    const p3 = nextAlert(alice3, (a) => a.body === '早安');
    await bob.sendThought(joined.id, '早安', 'sun');
    await p3;

    for (const e of [alice, alice2, alice3, bob]) e.stop();
  }, 120000);
});
