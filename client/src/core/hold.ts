import { KNOT_THOUGHT } from './copy';

/**
 * 念有长短 — how long a 念 was held travels with it (inside the encrypted record),
 * and the other side feels it for about as long.
 */
export const HOLD_STEPS = [650, 1600, 2800] as const;
export const HOLD_MAX = 4000;

export const HOLD_NAMES = ['', '一念', '念念', '念念不忘'] as const;
const HOLD_TEXTS = ['', KNOT_THOUGHT.text, '念了你好一会儿', '念念不忘'] as const;

/** 0 = not yet a 念; 1…3 as the press deepens. */
export function holdLevel(ms: number | undefined): 0 | 1 | 2 | 3 {
  if (!ms || !Number.isFinite(ms)) return 0;
  return ms >= HOLD_STEPS[2] ? 3 : ms >= HOLD_STEPS[1] ? 2 : ms >= HOLD_STEPS[0] ? 1 : 0;
}

/** Received values are untrusted: whole tenths of a second, within range, or nothing. */
export function cleanHold(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < HOLD_STEPS[0]) return undefined;
  return Math.round(Math.min(v, HOLD_MAX) / 100) * 100;
}

/** What the 念 says — older clients that ignore `hold` still read the right words. */
export const holdText = (ms: number) => HOLD_TEXTS[Math.max(1, holdLevel(ms))];

/** How long the other side's phone should vibrate: the press itself, softened at both ends. */
export const holdBuzz = (ms: number) => Math.round(Math.min(1800, Math.max(120, ms * 0.6)));
