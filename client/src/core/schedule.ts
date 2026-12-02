import type { Schedule } from './types';

const DAY = 86400000;

export function parseHM(s: string): [number, number] {
  const [h, m] = s.split(':').map(Number);
  return [h || 0, m || 0];
}
export const fmtHM = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

/** ISO weekday: 1 = Monday … 7 = Sunday */
export const isoDay = (d: Date) => ((d.getDay() + 6) % 7) + 1;

function at(d: Date, hm: string): number {
  const [h, m] = parseHM(hm);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
}

function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}

/** Occurrences strictly after `from`, up to `limit` items or `horizon` ms ahead (local time). */
export function occurrences(s: Schedule, from: number, limit = 20, horizon = 400 * DAY): number[] {
  const out: number[] = [];
  const end = from + horizon;
  if (s.type === 'once') return s.at > from ? [s.at] : [];
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  for (let day = 0; out.length < limit; day++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day);
    if (d.getTime() > end) break;
    let times: string[] = [];
    switch (s.type) {
      case 'daily':
        times = s.times;
        break;
      case 'weekly':
        if (s.days.includes(isoDay(d))) times = s.times;
        break;
      case 'monthly': {
        const target = Math.min(s.day, daysInMonth(d.getFullYear(), d.getMonth()));
        if (d.getDate() === target) times = s.times;
        break;
      }
      case 'yearly':
        if (d.getMonth() + 1 === s.month && d.getDate() === s.day) times = s.times;
        break;
      case 'interval': {
        if (s.days && s.days.length && !s.days.includes(isoDay(d))) break;
        const [sh, sm] = parseHM(s.start);
        const [eh, em] = parseHM(s.end);
        for (let t = sh * 60 + sm; t <= eh * 60 + em; t += Math.max(5, s.every)) times.push(fmtHM(Math.floor(t / 60), t % 60));
        break;
      }
    }
    for (const t of [...times].sort()) {
      const ts = at(d, t);
      if (ts > from && ts <= end) out.push(ts);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export const nextOccurrence = (s: Schedule, from = Date.now()) => occurrences(s, from, 1)[0];

const WD = ['', '一', '二', '三', '四', '五', '六', '日'];

export function describeDays(days: number[]): string {
  const k = [...days].sort().join('');
  if (k === '12345') return '工作日';
  if (k === '67') return '周末';
  if (k === '1234567') return '每天';
  return '每周' + days.sort().map((d) => WD[d]).join('、');
}

export function describeSchedule(s: Schedule): string {
  switch (s.type) {
    case 'once':
      return describeMoment(s.at);
    case 'daily':
      return `每天 ${s.times.join(' · ')}`;
    case 'weekly':
      return `${describeDays(s.days)} ${s.times.join(' · ')}`;
    case 'monthly':
      return `每月 ${s.day} 日 ${s.times.join(' · ')}`;
    case 'yearly':
      return `每年 ${s.month} 月 ${s.day} 日 ${s.times.join(' · ')}`;
    case 'interval': {
      const every = s.every % 60 === 0 ? `${s.every / 60} 小时` : `${s.every} 分钟`;
      return `${s.start}–${s.end} 每隔 ${every}${s.days?.length ? ' · ' + describeDays(s.days) : ''}`;
    }
  }
}

export function describeMoment(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / DAY);
  const hm = fmtHM(d.getHours(), d.getMinutes());
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `明天 ${hm}`;
  if (diff === 2) return `后天 ${hm}`;
  if (diff === -1) return `昨天 ${hm}`;
  if (diff > 0 && diff < 7) return `周${WD[isoDay(d)]} ${hm}`;
  const sameYear = d.getFullYear() === today.getFullYear();
  return `${sameYear ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

export function relTime(ts: number, now = Date.now()): string {
  const s = Math.round((now - ts) / 1000);
  if (s < 45) return '刚刚';
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} 天前`;
  return describeMoment(ts, now).replace(/ \d\d:\d\d$/, '');
}

export function inQuiet(q: { on: boolean; start: string; end: string } | undefined, ts = Date.now()): boolean {
  if (!q?.on) return false;
  const d = new Date(ts);
  const cur = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = parseHM(q.start);
  const [eh, em] = parseHM(q.end);
  const s = sh * 60 + sm;
  const e = eh * 60 + em;
  return s <= e ? cur >= s && cur < e : cur >= s || cur < e;
}

export function daysBetween(dateStr: string, now = Date.now()): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const a = new Date(y, m - 1, d).getTime();
  const t = new Date(now);
  const b = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return Math.round((b - a) / DAY);
}

/** Days until the next occurrence of a (possibly yearly) date. 0 = today. */
export function daysUntil(dateStr: string, yearly: boolean, now = Date.now()): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(now);
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  if (!yearly) return Math.round((new Date(y, m - 1, d).getTime() - today) / DAY);
  let next = new Date(t.getFullYear(), m - 1, d).getTime();
  if (next < today) next = new Date(t.getFullYear() + 1, m - 1, d).getTime();
  return Math.round((next - today) / DAY);
}

export const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
