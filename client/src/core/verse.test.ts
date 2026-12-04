import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { b64 } from './bytes';
import { safetyCode } from './safety';
import { VERSE_SIZE, parseCorpus, safetyVerseIndex, sasVerseIndex, speaksVerse } from './verse';

const body = readFileSync(new URL('./verse-v1.txt', import.meta.url), 'utf8');
const A = b64(new Uint8Array(32).fill(1));
const B = b64(new Uint8Array(32).fill(2));

describe('同心诗', () => {
  const corpus = parseCorpus(body);

  it('refuses any corpus that is not the pinned one', () => {
    expect(() => parseCorpus(body.replace('一', '二'))).toThrow();
    expect(() => parseCorpus(body.slice(0, -10))).toThrow();
  });

  it('holds 65,536 distinct five-character lines, each with a source', () => {
    const seen = new Set<string>();
    for (let i = 0; i < VERSE_SIZE; i++) {
      const l = corpus.line(i);
      expect([...l.text]).toHaveLength(5);
      expect(l.author).toBeTruthy();
      seen.add(l.text);
    }
    expect(seen.size).toBe(VERSE_SIZE);
  });

  it('is symmetric, 64 bits, and changes when a key does', () => {
    const v = safetyVerseIndex(A, B);
    expect(v).toEqual(safetyVerseIndex(B, A));
    expect(v).toHaveLength(4);
    expect(v.every((i) => i >= 0 && i < VERSE_SIZE)).toBe(true);
    expect(safetyVerseIndex(A, b64(new Uint8Array(32).fill(3)))).not.toEqual(v);
    // Independent of (but as strong as) the eight-character code it stands beside.
    expect(safetyCode(A, B)).toHaveLength(8);
  });

  it('gives a couplet for pairing', () => {
    const c = sasVerseIndex(new Uint8Array(32).fill(9));
    expect(c).toHaveLength(2);
    expect(c).toEqual(sasVerseIndex(new Uint8Array(32).fill(9)));
  });

  it('only speaks verse to apps that understand it', () => {
    expect(speaksVerse(undefined)).toBe(false);
    expect(speaksVerse(['verse1'])).toBe(true);
    expect(speaksVerse('verse1')).toBe(false);
  });
});
