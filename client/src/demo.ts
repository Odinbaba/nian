/**
 * Demo seed for screenshots and UI development (`?demo=1` in dev builds only).
 * Creates a fake partner locally; nothing is sent anywhere.
 */
import { b64, random } from './core/bytes';
import { QUESTIONS, questionIndex } from './core/copy';
import type { Engine } from './core/engine';
import { newSigningKey, idFor, signRoster } from './core/protocol';
import { dayKey as dayKeyLocal } from './core/schedule';
import type { Bond, Rec, RecType } from './core/types';

/** Both demo surfaces (the app and the corner companion) tell the same story. */
const DEMO_DAYS = 520;

export async function seedDemo(engine: Engine) {
  const ik = newSigningKey();
  const dsk = newSigningKey();
  const did = idFor(dsk.pub);
  const devices = [{ id: did, dsk: b64(dsk.pub), at: Date.now() - 86400e3 * 30 }];
  const now = Date.now();
  engine.me = {
    pid: idFor(ik.pub),
    ik: { priv: b64(ik.priv), pub: b64(ik.pub) },
    did,
    dsk: { priv: b64(dsk.priv), pub: b64(dsk.pub) },
    deviceName: '阿念的电脑',
    roster: signRoster(ik, 1, devices),
    rosterVer: 1,
    devices: [...devices, { id: b64(random(16)), dsk: b64(random(32)), at: now - 86400e3 * 3 }],
    profile: { name: '阿念', avatar: '🐱', color: '#ff5d7a', at: now, caps: ['verse1'] },
    createdAt: now,
  };
  const pik = newSigningKey();
  const bond: Bond = {
    id: 'demo-bond',
    pid: idFor(pik.pub),
    ik: b64(pik.pub),
    rosterVer: 1,
    devices: [{ id: b64(random(16)), dsk: b64(random(32)), at: now }],
    profile: { name: '小禾', avatar: '🐻', color: '#ffb547', at: now, caps: ['verse1'] },
    relation: 'lover',
    since: dayKeyLocal(now - (DEMO_DAYS - 1) * 86400e3),
    verified: true,
    createdAt: now,
  };
  engine.bonds = [bond];
  engine.session = { server: 'https://nian.example.com' };
  engine.settings.primaryBond = bond.id;
  const me = engine.me.pid;
  const P = bond.pid;
  let n = 0;
  const rec = <T extends RecType>(type: T, by: string, ts: number, data: Rec<T>['data'], id = `d${n++}`) => {
    engine.recs.set(id, { id, type, bond: bond.id, by, at: ts, ts, dev: 'demo', data } as Rec);
    return id;
  };
  const texts = ['想你了', '抱抱', '晚安，好梦', '今晚吃什么', '到家了', '加油，你最棒', '念了你一下', '早安', '喝水啦'];
  for (let d = 120; d >= 1; d--) {
    if (d <= 17) continue; // the last weeks are written out below, so the rope has some slack in it
    const k = Math.floor(Math.abs(Math.sin(d * 7.3)) * 5);
    for (let i = 0; i < k; i++) {
      const by = (d + i) % 2 ? me : P;
      const ts = now - d * 86400e3 + i * 3600e3 * 2.3;
      const t = rec('thought', by, ts, { text: texts[(d + i) % texts.length], effect: 'hearts' });
      if ((d + i) % 3) rec('reaction', by === me ? P : me, ts + 240e3, { tid: t, kind: 'echo', text: '收到啦 😘' });
    }
  }
  const t1 = rec('thought', P, now - 4 * 60e3, { text: '今天降温了，出门记得穿外套 🧣', effect: 'glow' });
  // A red thread that has held for 12 days, a few moments of 灵犀, and a looser week before it.
  rec('thought', P, now - 14 * 86400e3 + 5 * 3600e3, { text: '今晚吃什么', effect: 'bubbles' });
  rec('thought', me, now - 15 * 86400e3 + 9 * 3600e3, { text: '到家了', effect: 'glow' });
  rec('thought', me, now - 15 * 86400e3 + 13 * 3600e3, { text: '念了你一下', effect: 'knot' });
  for (let d = 1; d <= 11; d++) {
    const ts = now - d * 86400e3 + 3600e3;
    rec('thought', me, ts, { text: '念了你一下', effect: 'knot', preset: 'knot' });
    rec('thought', P, ts + (d % 2 ? 8e3 : 3 * 3600e3), { text: '念了你一下', effect: 'knot', preset: 'knot' });
  }
  rec('thought', me, now - 3 * 60e3, { text: '念了你一下', effect: 'knot' });
  // 心问: past days answered by both, today only by the partner (sealed until I answer).
  const q = (offset: number) => dayKeyLocal(now - offset * 86400e3);
  const ans = (by: string, day: string, text: string) => engine.recs.set(`ans:${bond.id}:${day}:${by}`, { id: `ans:${bond.id}:${day}:${by}`, type: 'answer', bond: bond.id, by, at: now, ts: now, dev: 'demo', data: { day, q: questionIndex(day), text } } as Rec);
  ans(me, q(1), '那天你在雨里等我，伞全往我这边歪。');
  ans(P, q(1), '你说“慢慢来，我在”的时候。');
  ans(me, q(2), '想和你去海边住一周，什么也不做。');
  ans(P, q(2), '带你回我长大的小城，吃巷口那家面。');
  ans(P, dayKeyLocal(now), '第一次一起熬夜赶车，你把耳机分了我一半。');
  const t2 = rec('thought', me, now - 50 * 60e3, { text: '念了你一下', effect: 'knot' });
  rec('reaction', P, now - 46 * 60e3, { tid: t2, kind: 'echo', text: '我也想你' });
  engine.receipts[t2] = now - 49 * 60e3;
  const t3 = rec('thought', me, now - 3 * 3600e3, { text: '午饭吃了吗', effect: 'bubbles' });
  engine.receipts[t3] = now - 3 * 3600e3;
  const water = rec('reminder', me, now - 10 * 86400e3, { title: '喝水', emoji: '💧', targets: [P], schedule: { type: 'daily', times: ['11:00', '15:00', '17:00'] }, pre: [], note: '今天也要水灵灵的' });
  rec('event', P, now - 2 * 3600e3, { rid: water, occ: now - 2 * 3600e3, action: 'ack' });
  rec('reminder', P, now - 5 * 86400e3, { title: '带伞', emoji: '☔', targets: [me], schedule: { type: 'once', at: now + 20 * 3600e3 }, pre: [30] });
  const sleep = rec('reminder', me, now - 20 * 86400e3, { title: '一起早点睡', emoji: '🌙', targets: [me, P], schedule: { type: 'daily', times: ['23:00'] }, pre: [15], ritual: true });
  for (let d = 1; d <= 6; d++) {
    const occ = new Date(now - d * 86400e3).setHours(23, 0, 0, 0);
    rec('event', me, occ + 60e3, { rid: sleep, occ, action: 'done' });
    rec('event', P, occ + 120e3, { rid: sleep, occ, action: 'done' });
  }
  rec('reminder', me, now - 3 * 86400e3, { title: '交房租', emoji: '💰', targets: [me], schedule: { type: 'monthly', day: 15, times: ['09:00'] }, pre: [1440] });
  rec('reminder', me, now - 3 * 86400e3, { title: '起来走走', emoji: '🏃', targets: [P], schedule: { type: 'interval', every: 120, start: '10:00', end: '18:00', days: [1, 2, 3, 4, 5] }, pre: [] });
  rec('anniv', me, now, { title: '在一起', date: bond.since!, kind: 'together', yearly: true, emoji: '💞' });
  rec('anniv', me, now, { title: '小禾的生日', date: '1999-12-24', kind: 'birthday', yearly: true, emoji: '🎂' });
  rec('anniv', P, now, { title: '第一次旅行', date: '2025-04-03', kind: 'custom', yearly: true, emoji: '✈️' });
  rec('capsule', P, now - 30 * 86400e3, { text: '…', openAt: now + 23 * 86400e3 });
  rec('capsule', me, now - 200 * 86400e3, { text: '亲爱的，当你读到这封信的时候，我们应该已经一起看过海了吧。', openAt: now - 20 * 86400e3 });
  rec('wish', me, now - 9 * 86400e3, { text: '一起去看一次极光', done: false, emoji: '✨' });
  rec('wish', P, now - 7 * 86400e3, { text: '学会做她最爱的糖醋排骨', done: true, emoji: '✨' });
  rec('wish', me, now - 2 * 86400e3, { text: '养一只橘猫', done: false, emoji: '✨' });
  engine.recs.set(`presence:${P}`, { id: `presence:${P}`, type: 'presence', bond: null, by: P, at: now - 12 * 60e3, ts: now, dev: 'demo', data: { emoji: '💼', status: '在开会', quiet: { on: false, start: '23:00', end: '08:00' } } });
  (engine as any).status = 'online';
  const alert = new URLSearchParams(location.search).get('alert');
  if (alert)
    setTimeout(() => {
      const detail =
        alert === 'reminder'
          ? { key: 'demo-r', kind: 'reminder', title: '小禾 的嘱托', body: '喝水', emoji: '💧', effect: 'ripple', from: P, rid: water, occ: now, at: now }
          : { key: 'demo-t', kind: 'thought', title: '小禾', body: '今天降温了，出门记得穿外套 🧣', emoji: '🐻', effect: 'hearts', from: P, tid: t1, at: now };
      engine.dispatchEvent(new CustomEvent('alert', { detail }));
    }, 1800);
  // 月老: both said yes; a few notes and lines already in the margins.
  const allScopes = ['question', 'polish', 'remind', 'notes', 'web'] as const;
  for (const pid of [me, P]) engine.recs.set(`aic:${bond.id}:${pid}`, { id: `aic:${bond.id}:${pid}`, type: 'aiconsent', bond: bond.id, by: pid, at: now, ts: now, dev: 'demo', data: { on: true, scopes: [...allScopes] } } as Rec);
  const note = (kind: 'q' | 'month', key: string, text: string) => engine.recs.set(`ain:${kind}:${bond.id}:${key}:${P}`, { id: `ain:${kind}:${bond.id}:${key}:${P}`, type: 'ainote', bond: bond.id, by: P, at: now, ts: now - 3600e3, dev: 'demo', data: { kind, key, text } } as Rec);
  note('q', q(1), '一个记得雨，一个记得等。');
  note('q', q(2), '海与小城，原是一处归程。');
  const month = `${new Date(now).getFullYear()}-${String(new Date(now).getMonth() + 1).padStart(2, '0')}`;
  note('month', month, '月初这几天，结都系上了。有一回，你们在同一刻想起了彼此。降温那天一句穿外套，比什么都暖。');
  const verse = (text: string, author: string, title: string, topic: string) => rec('verse', P, now - 86400e3, { text, author, title, url: 'https://example.com/', topic });
  verse('晚来天欲雪，能饮一杯无', '白居易', '问刘十九', '小雪');
  verse('柴门闻犬吠，风雪夜归人', '刘长卿', '逢雪宿芙蓉山主人', '大雪');
  verse('绿蚁新醅酒，红泥小火炉', '白居易', '问刘十九', '小雪');
  verse('忽如一夜春风来，千树万树梨花开', '岑参', '白雪歌送武判官归京', '大雪');
  (engine as unknown as { demoVault: unknown }).demoVault = {
    get: async () => ({ provider: 'gemini', model: 'gemini-2.5-flash', web: true, hasKey: true }),
    set: async () => undefined,
    page: async () => '',
    send: async (req: { body: string }) => {
      const b = req.body;
      const text = b.includes('文言') ? '已至家中，勿念。' : b.includes('四个字') ? '月老在此。' : b.includes('短笺') ? '这个月，线一直连着。' : '慢慢来，我在。';
      return { status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) };
    },
  };
  engine.start = () => undefined;
}

/**
 * Fake bridge for previewing the desktop corner companion in a browser/Electron dev window:
 * `?demo=1&dock=idle|panel|thought|reminder|tip#dock`.
 */
export function installDockDemo() {
  const mode = new URLSearchParams(location.search).get('dock') ?? 'idle';
  const cbs: Record<string, (v: any) => void> = {};
  let cards: unknown[] = [];
  const show = (card: { key: string } & Record<string, unknown>) => cbs.cards?.(cards = [...cards, card]);
  const now = Date.now();
  document.body.classList.add('dock-wallpaper');
  localStorage.removeItem('nian.dock.hint');
  window.nianDock = {
    ready: () => {
      cbs.layout?.({ h: 'right', v: 'bottom', ox: innerWidth - 48, oy: innerHeight - 48, width: innerWidth, height: innerHeight, orb: true });
      cbs.state?.({
        me: { name: '阿念', avatar: '🐱', color: '#ff5d7a' },
        partner: { name: '小禾', avatar: '🐻', color: '#ffb547', status: '在开会', emoji: '💼', statusAt: now - 12 * 60e3, quiet: false },
        days: DEMO_DAYS,
        together: '在一起',
        streak: 12,
        resonance: 6,
        online: true,
        unread: mode === 'idle' ? 2 : 0,
        mutedUntil: 0,
        question: { text: QUESTIONS[questionIndex(dayKeyLocal(now))], mine: false, theirs: true },
        next: { emoji: '💧', title: '喝水', at: now + 42 * 60e3, who: '小禾' },
        presets: [
          { id: 'miss', text: '想你了', emoji: '💗', effect: 'hearts' },
          { id: 'hug', text: '抱抱', emoji: '🫂', effect: 'hug' },
          { id: 'night', text: '晚安，好梦', emoji: '🌙', effect: 'moon' },
          { id: 'water', text: '喝水啦', emoji: '💧', effect: 'ripple' },
        ],
      });
      setTimeout(() => {
        if (mode === 'thought') {
          show({ key: 'd1', kind: 'thought', title: '小禾', body: '刚开完会，想你了', emoji: '🐻', effect: 'hearts', at: now });
          setTimeout(() => show({ key: 'd2', kind: 'thought', title: '小禾', body: '今天降温了，出门记得穿外套 🧣', emoji: '🐻', effect: 'glow', at: now }), 400);
        }
        if (mode === 'reminder') show({ key: 'd3', kind: 'reminder', title: '小禾 的嘱托', body: '起来走走，别久坐', emoji: '🏃', effect: 'bell', rid: 'x', occ: now, at: now });
        if (mode === 'resonance') show({ key: 'd4', kind: 'echo', title: '心有灵犀', body: '同一刻，你们念了彼此', emoji: '🪢', effect: 'resonance', at: now });
        if (mode === 'tip') cbs.absorb?.(undefined);
      }, 900);
    },
    onLayout: (cb) => void (cbs.layout = cb),
    onState: (cb) => void (cbs.state = cb),
    onCards: (cb) => void (cbs.cards = cb),
    onHover: (cb) => {
      addEventListener('mousemove', (e) => cb((e.target as HTMLElement)?.closest<HTMLElement>('[data-surface]')?.dataset.surface as 'orb' | 'panel' | 'card' ?? null));
      document.addEventListener('mouseleave', () => cb(null));
    },
    onAbsorb: (cb) => void (cbs.absorb = cb),
    onRetract: (cb) => void (cbs.retract = cb),
    action: async () => { cbs.cards?.(cards = cards.slice(1)); return true; },
    cmd: () => undefined,
    regions: () => undefined,
    gesture: () => undefined,
    menu: () => undefined,
  };
}
