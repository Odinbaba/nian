import { describe, expect, it } from 'vitest';
import { QUESTIONS, questionIndex } from './copy';
import { Engine } from './engine';
import { SealedKV, memoryKV } from './kv';
import type { Alert, Bond, Me, Rec } from './types';

const A = 'person-a';
const B = 'person-b';
const BOND = 'bond-1';
const DAY = 86400e3;
const NOW = new Date(2026, 11, 2, 21, 0).getTime();

async function setup() {
  const e = await Engine.open(new SealedKV(memoryKV(), new Uint8Array(32).fill(7)), { kind: 'test', deviceName: () => 'test' });
  e.me = { pid: A, profile: { name: '阿念', avatar: '🐱', color: '#f00', at: 0 } } as unknown as Me;
  e.bonds = [{ id: BOND, pid: B, profile: { name: '小禾', avatar: '🐻', color: '#fa0', at: 0 }, relation: 'lover', devices: [], verified: true, createdAt: 0, ik: '', rosterVer: 1 } as Bond];
  let n = 0;
  const add = (type: Rec['type'], by: string, ts: number, data: unknown, id = `r${n++}`) => e.recs.set(id, { id, type, bond: BOND, by, at: ts, ts, dev: 'd', data } as Rec);
  return { e, add };
}

describe('rituals', () => {
  it('counts the red-thread streak only on days both people reached out', async () => {
    const { e, add } = await setup();
    for (let d = 1; d <= 5; d++) {
      add('thought', A, NOW - d * DAY, { text: 'x', effect: 'knot' });
      add('thought', B, NOW - d * DAY + 3600e3, { text: 'y', effect: 'knot' });
    }
    add('thought', A, NOW - 7 * DAY, { text: 'x', effect: 'knot' }); // day 6 missing → older days don't count
    add('thought', B, NOW - 7 * DAY, { text: 'y', effect: 'knot' });
    expect(e.streak(BOND, NOW)).toBe(5); // today still pending: counts from yesterday
    add('thought', A, NOW - 60e3, { text: 'x', effect: 'knot' });
    expect(e.streak(BOND, NOW)).toBe(5);
    add('thought', B, NOW - 30e3, { text: 'y', effect: 'knot' });
    expect(e.streak(BOND, NOW)).toBe(6);
  });

  it('counts 灵犀 when both reach out within 30 seconds, each pair once', async () => {
    const { e, add } = await setup();
    add('thought', A, NOW - 1000e3, { text: 'x', effect: 'knot' });
    add('thought', B, NOW - 990e3, { text: 'y', effect: 'knot' }); // 10 s apart → 1
    add('thought', A, NOW - 985e3, { text: 'x', effect: 'knot' }); // already paired neighbour, not double-counted
    add('thought', A, NOW - 500e3, { text: 'x', effect: 'knot' });
    add('thought', B, NOW - 400e3, { text: 'y', effect: 'knot' }); // 100 s apart → no
    expect(e.resonances(BOND)).toBe(1);
  });

  it('never treats a record written by the partner as my own answer', async () => {
    const { e, add } = await setup();
    const day = '2026-12-02';
    add('answer', B, NOW, { day, q: 1, text: 'forged' }, `ans:${BOND}:${day}:${A}`);
    expect(e.answerOf(BOND, day, A)).toBeUndefined();
    add('answer', B, NOW, { day, q: 1, text: 'real' }, `ans:${BOND}:${day}:${B}`);
    expect(e.answerOf(BOND, day, B)?.data.text).toBe('real');
  });

  it('respects the mute window for pop-ups but not for reminders', async () => {
    const { e } = await setup();
    const got: Alert[] = [];
    e.addEventListener('alert', (x) => got.push((x as CustomEvent<Alert>).detail));
    e.settings.mutedUntil = Date.now() + 60e3;
    const fire = (a: Alert) => (e as unknown as { alert(a: Alert): void }).alert(a);
    fire({ key: 'k1', kind: 'thought', title: 't', body: 'b', emoji: 'e', at: Date.now() });
    fire({ key: 'k2', kind: 'reminder', title: 't', body: 'b', emoji: 'e', at: Date.now() });
    expect(got.map((a) => a.silent)).toEqual([true, false]);
  });
});

describe('心问', () => {
  it('gives both people the same question for a calendar day, cycling through the list', () => {
    expect(questionIndex('2026-12-02')).toBe(questionIndex('2026-12-02'));
    expect(questionIndex('2026-12-03')).toBe((questionIndex('2026-12-02') + 1) % QUESTIONS.length);
    const seen = new Set<number>();
    for (let i = 0; i < QUESTIONS.length; i++) seen.add(questionIndex(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)));
    expect(seen.size).toBe(QUESTIONS.length);
  });
});
