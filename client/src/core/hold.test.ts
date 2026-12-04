import { describe, expect, it } from 'vitest';
import { HOLD_MAX, cleanHold, holdBuzz, holdLevel, holdText } from './hold';

describe('念有长短', () => {
  it('deepens in three steps', () => {
    expect(holdLevel(undefined)).toBe(0);
    expect(holdLevel(300)).toBe(0);
    expect(holdLevel(700)).toBe(1);
    expect(holdLevel(2000)).toBe(2);
    expect(holdLevel(3500)).toBe(3);
  });

  it('never trusts what arrives', () => {
    expect(cleanHold('2000')).toBeUndefined();
    expect(cleanHold(Number.NaN)).toBeUndefined();
    expect(cleanHold(-1)).toBeUndefined();
    expect(cleanHold(100)).toBeUndefined();
    expect(cleanHold(1234)).toBe(1200);
    expect(cleanHold(1e9)).toBe(HOLD_MAX);
  });

  it('says it in words older clients can read, and buzzes for a bounded time', () => {
    expect(holdText(700)).toBe('念了你一下');
    expect(holdText(3000)).toBe('念念不忘');
    expect(holdBuzz(700)).toBe(420);
    expect(holdBuzz(HOLD_MAX)).toBe(1800);
  });
});
