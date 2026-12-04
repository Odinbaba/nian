import { sha256 } from '@noble/hashes/sha2.js';
import { concat, labeled, unb64, utf8 } from './bytes';

/**
 * 同心诗 — the safety code, read as verse.
 *
 * The fingerprint is exactly as strong as the eight-character 同心码 (64 bits of SHA-256 over both
 * identity keys); it is only *spelled* differently: four 16-bit pieces, each naming one line in a
 * fixed corpus of 65,536 five-character lines of Tang poetry (scripts/build-verse.mjs).
 * Nothing here is generated: the same two keys always give the same four lines, on every device,
 * and the corpus is pinned by hash so a tampered or truncated file is refused.
 */
export const VERSE_SHA256 = '443d2c4454618b911f41cce4a5882cc390e2497c1de8898308124334b4d4a83d';
export const VERSE_CAP = 'verse1';
export const VERSE_SIZE = 65536;

export interface VerseLine {
  text: string;
  author: string;
  title: string;
}

export interface Corpus {
  line(i: number): VerseLine;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Parse and verify the corpus. Throws unless it is byte-for-byte the pinned file. */
export function parseCorpus(body: string, expected = VERSE_SHA256): Corpus {
  if (hex(sha256(utf8(body))) !== expected) throw new Error('verse corpus does not match its pinned hash');
  const rows = body.split('\n');
  if (!rows[0].startsWith('nian-verse 1 ')) throw new Error('unknown verse corpus');
  const n = Number(rows[1]);
  const sources = rows.slice(2, 2 + n).map((s) => s.split('\t') as [string, string]);
  const lines = rows.slice(2 + n, 2 + n + VERSE_SIZE);
  if (lines.length !== VERSE_SIZE) throw new Error('verse corpus is truncated');
  return {
    line(i) {
      const cps = [...lines[i]];
      const [author, title] = sources[parseInt(cps.slice(5).join(''), 36)] ?? ['', ''];
      return { text: cps.slice(0, 5).join(''), author, title };
    },
  };
}

let loading: Promise<Corpus | null> | undefined;
/** The corpus ships as a separate asset and is only read when a verse is about to be shown. */
export function loadCorpus(): Promise<Corpus | null> {
  loading ??= (async () => {
    try {
      const url = new URL('./verse-v1.txt', import.meta.url);
      const res = await fetch(url);
      if (!res.ok) return null;
      return parseCorpus(await res.text());
    } catch {
      return null;
    }
  })();
  return loading;
}

const pieces = (h: Uint8Array, n: number) => Array.from({ length: n }, (_, i) => (h[i * 2] << 8) | h[i * 2 + 1]);

/** Four line numbers for a pair of identity keys — symmetric, so both people get the same poem. */
export function safetyVerseIndex(ikA: string, ikB: string): number[] {
  const [x, y] = [ikA, ikB].sort();
  return pieces(sha256(labeled('nian/safety/v2', concat(unb64(x), unb64(y)))), 4);
}

/** Two line numbers (a couplet, 32 bits) from the pairing session key, shown while two devices tie. */
export function sasVerseIndex(isk: Uint8Array): number[] {
  return pieces(sha256(concat(utf8('nian/sas/v2'), isk)), 2);
}

/** Whether the other person's app can show the same verse (older apps only know the eight characters). */
export const speaksVerse = (caps: unknown) => Array.isArray(caps) && caps.includes(VERSE_CAP);
