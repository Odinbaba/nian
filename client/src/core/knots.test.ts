import { describe, expect, it } from 'vitest';
import { MAX_KNOT_DAYS, knotDays, knotWeight, localDay } from './knots';

const ME = 'me';
const YOU = 'you';
const NOW = new Date(2026, 11, 4, 21, 0).getTime();
const at = (daysAgo: number, h = 10, m = 0, s = 0) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, s, 0);
  return d.getTime();
};

describe('结绳记事', () => {
  it('ties one knot per calendar day up to today', () => {
    const days = knotDays([{ by: ME, ts: at(3) }], ME, { now: NOW });
    expect(days.map((d) => d.day)).toEqual([localDay(at(3)), localDay(at(2)), localDay(at(1)), localDay(NOW)]);
    expect(days[0]).toMatchObject({ mine: 1, theirs: 0, resonance: false });
    expect(days.slice(1).every((d) => d.mine + d.theirs === 0)).toBe(true);
  });

  it('separates the two strands and marks 灵犀 only for near-simultaneous thoughts across people', () => {
    const days = knotDays(
      [
        { by: ME, ts: at(1, 9) },
        { by: YOU, ts: at(1, 9, 0, 20) },
        { by: ME, ts: at(0, 8) },
        { by: ME, ts: at(0, 8, 0, 5) },
        { by: YOU, ts: at(0, 12) },
      ],
      ME,
      { now: NOW },
    );
    expect(days.at(-2)).toMatchObject({ mine: 1, theirs: 1, resonance: true });
    expect(days.at(-1)).toMatchObject({ mine: 2, theirs: 1, resonance: false });
  });

  it('starts from the day the bond began, and marks anniversaries on their day', () => {
    const since = localDay(at(10));
    const days = knotDays([], ME, {
      now: NOW,
      since,
      annivs: [
        { title: '在一起', date: since, kind: 'together', yearly: true, emoji: '💞' },
        { title: '生日', date: `1999-${localDay(NOW).slice(5)}`, kind: 'birthday', yearly: true, emoji: '🎂' },
        { title: '搬家', date: localDay(at(4)), kind: 'custom', yearly: false, emoji: '📦' },
      ],
    });
    expect(days).toHaveLength(11);
    expect(days[0].anniv?.emoji).toBe('💞');
    expect(days.find((d) => d.day === localDay(at(4)))?.anniv?.emoji).toBe('📦');
    expect(days.at(-1)?.anniv?.emoji).toBe('🎂');
  });

  it('keeps the rope to a year and ignores the future', () => {
    const days = knotDays([{ by: ME, ts: at(900) }, { by: YOU, ts: NOW + 86400e3 }], ME, { now: NOW });
    expect(days).toHaveLength(MAX_KNOT_DAYS);
    expect(days.at(-1)?.day).toBe(localDay(NOW));
    expect(days.reduce((n, d) => n + d.mine + d.theirs, 0)).toBe(0);
  });

  it('weighs knots gently', () => {
    expect(knotWeight(0)).toBe(0);
    expect(knotWeight(1)).toBeGreaterThan(0.3);
    expect(knotWeight(7)).toBe(1);
    expect(knotWeight(100)).toBe(1);
  });
});
