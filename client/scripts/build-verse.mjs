#!/usr/bin/env node
// Rebuilds the 同心诗 corpus: 65,536 five-character lines of Tang verse, chosen deterministically
// from a pinned commit of chinese-poetry (MIT). Anyone can re-run this and must get the same SHA-256
// as VERSE_SHA256 in src/core/verse.ts — that is what lets two people's apps agree on a poem.
//
//   node scripts/build-verse.mjs [cache-dir]
//
// Needs network on first run (files are cached) and the `opencc-js` dev dependency.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';

const COMMIT = 'b8594f81a89752241442f2ce267d6f66f96704ee';
const FILES = Array.from({ length: 58 }, (_, i) => `全唐诗/poet.tang.${i * 1000}.json`);
const SIZE = 65536;
const COMMON = 2600; // only the most frequent characters, so every line can be read aloud by anyone
const AVOID = new Set('死尸屍坟墳墓葬丧喪殡殯杀殺屠戮斩斬腥尸骸骷髅冢棺椁鬼妖魔贼賊囚刑'.split(''));

const here = dirname(fileURLToPath(import.meta.url));
const cache = resolve(process.argv[2] ?? join(here, '..', '.verse-cache'));
const out = join(here, '..', 'src', 'core', 'verse-v1.txt');
mkdirSync(cache, { recursive: true });

async function load(path) {
  const file = join(cache, path.replace(/\//g, '__'));
  if (!existsSync(file)) {
    const url = `https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/${COMMIT}/${encodeURI(path)}`;
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60e3) });
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
        break;
      } catch (e) {
        if (attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

const t2s = OpenCC.Converter({ from: 't', to: 'cn' });
const poems = [];
for (let i = 0; i < FILES.length; i += 6) {
  const batch = await Promise.all(FILES.slice(i, i + 6).map(load));
  for (const list of batch) poems.push(...list);
  process.stderr.write(`\r${Math.min(i + 6, FILES.length)}/${FILES.length} files`);
}
process.stderr.write(`\n${poems.length} poems\n`);

// Every five-character clause, with where it came from.
const HAN5 = /^\p{Script=Han}{5}$/u;
const lines = new Map(); // text -> { author, title }
const byAuthor = new Map();
for (const p of poems) {
  const author = t2s(String(p.author ?? '').trim()) || '佚名';
  const title = t2s(String(p.title ?? '').trim()).split(/[（(\s]/)[0] || '无题';
  byAuthor.set(author, (byAuthor.get(author) ?? 0) + 1);
  for (const para of p.paragraphs ?? []) {
    for (const seg of t2s(String(para)).split(/[，。！？；、：,.!?;:\s]+/)) {
      if (HAN5.test(seg) && !lines.has(seg)) lines.set(seg, { author, title });
    }
  }
}
process.stderr.write(`${lines.size} distinct five-character lines\n`);

const freq = new Map();
for (const text of lines.keys()) for (const ch of text) freq.set(ch, (freq.get(ch) ?? 0) + 1);
const rank = new Map([...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([ch], i) => [ch, i]));

const candidates = [];
for (const [text, src] of lines) {
  const chars = [...text];
  if (chars.some((ch) => (rank.get(ch) ?? Infinity) >= COMMON || AVOID.has(ch))) continue;
  if (new Set(chars).size < 4) continue; // no 「年年年年年」
  // Readable first (common characters), then lines by poets who left more behind.
  const ease = chars.reduce((s, ch) => s + Math.log1p(rank.get(ch)), 0) / 5;
  const fame = Math.log1p(byAuthor.get(src.author) ?? 0);
  candidates.push({ text, ...src, score: ease - fame * 0.35 });
}
candidates.sort((a, b) => a.score - b.score || (a.text < b.text ? -1 : 1));
if (candidates.length < SIZE) throw new Error(`only ${candidates.length} candidates`);
const chosen = candidates.slice(0, SIZE).sort((a, b) => (a.text < b.text ? -1 : 1));

// Compact: a table of sources, then one line per verse pointing into it.
const sources = new Map();
const rows = chosen.map((c) => {
  const key = `${c.author}\t${[...c.title].slice(0, 14).join('')}`;
  if (!sources.has(key)) sources.set(key, sources.size);
  return `${c.text}${sources.get(key).toString(36)}`;
});
const body = [
  `nian-verse 1 chinese-poetry@${COMMIT.slice(0, 12)} MIT`,
  String(sources.size),
  ...sources.keys(),
  ...rows,
].join('\n') + '\n';
writeFileSync(out, body, 'utf8');
const sha = createHash('sha256').update(body, 'utf8').digest('hex');
process.stdout.write(`${out}\n${(Buffer.byteLength(body) / 1048576).toFixed(2)} MiB, ${sources.size} sources\nsha256 ${sha}\n`);
