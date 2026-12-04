import type { AnnivData, Rec } from './types';

export const RESONANCE_MS = 30e3;
/** At most a year of rope; older knots stay in the records, just not on the line. */
export const MAX_KNOT_DAYS = 366;

export interface KnotDay {
  day: string; // YYYY-MM-DD, local
  t: number; // local midnight
  mine: number;
  theirs: number;
  /** 灵犀: both reached for each other within a few seconds that day. */
  resonance: boolean;
  anniv?: { emoji: string; title: string };
}

export const localDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const midnight = (ts: number) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Step whole calendar days (DST-safe): noon-anchored so a 23h or 25h day never skips or repeats. */
function addDays(t: number, n: number) {
  const d = new Date(t);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + n);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function annivOn(day: string, annivs: AnnivData[]) {
  const md = day.slice(5);
  return annivs.find((a) => (a.yearly ? a.date.slice(5) === md && a.date <= day : a.date === day));
}

/**
 * 结绳记事 — one knot per day, from the first day of the bond (or the first thought) up to today.
 * Pure: the view decides how a knot looks; this only decides what each day holds.
 */
export function knotDays(
  thoughts: Pick<Rec<'thought'>, 'by' | 'ts'>[],
  me: string,
  opts: { now?: number; since?: string; annivs?: AnnivData[] } = {},
): KnotDay[] {
  const now = opts.now ?? Date.now();
  const today = midnight(now);
  const sorted = [...thoughts].filter((t) => t.ts <= now).sort((a, b) => a.ts - b.ts);
  let start = today;
  if (sorted.length) start = Math.min(start, midnight(sorted[0].ts));
  if (opts.since && /^\d{4}-\d{2}-\d{2}$/.test(opts.since)) {
    const [y, m, d] = opts.since.split('-').map(Number);
    const s = new Date(y, m - 1, d).getTime();
    if (s <= today) start = Math.min(start, s);
  }
  const oldest = addDays(today, -(MAX_KNOT_DAYS - 1));
  if (start < oldest) start = oldest;

  const days: KnotDay[] = [];
  const index = new Map<string, KnotDay>();
  for (let t = start; t <= today; t = addDays(t, 1)) {
    const day = localDay(t);
    const k: KnotDay = { day, t, mine: 0, theirs: 0, resonance: false };
    const a = opts.annivs && annivOn(day, opts.annivs);
    if (a) k.anniv = { emoji: a.emoji, title: a.title };
    days.push(k);
    index.set(day, k);
    if (days.length > MAX_KNOT_DAYS) break;
  }

  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    const k = index.get(localDay(t.ts));
    if (!k) continue;
    if (t.by === me) k.mine++;
    else k.theirs++;
    const next = sorted[i + 1];
    if (next && next.by !== t.by && next.ts - t.ts <= RESONANCE_MS) k.resonance = true;
  }
  return days;
}

/** How tightly a day is tied, 0…1 — logarithmic, so a busy day doesn't dwarf a quiet one. */
export const knotWeight = (n: number) => (n <= 0 ? 0 : Math.min(1, Math.log2(1 + n) / 3));
