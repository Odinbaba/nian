/**
 * 月老 — an optional, bring-your-own-key AI that leaves a few red marginal notes.
 *
 * Boundaries, enforced here rather than promised in copy:
 * - Off unless *both* people in a bond have switched it on (each writes their own consent record),
 *   and only for the scopes both allowed.
 * - The key never enters a synced record. Desktop keeps it in the main process (OS key store);
 *   phones keep it in the device-sealed store. Requests carry a placeholder the transport fills in,
 *   and the transport refuses any origin other than the configured provider.
 * - It never sends anything on anyone's behalf. It writes notes (signed with its seal) or suggests;
 *   a person decides.
 */
import type { Engine } from './engine';
import type { AiScope, Bond, Rec } from './types';

export type AiProvider = 'openai' | 'compatible' | 'gemini' | 'anthropic' | 'ollama';

export interface AiSettings {
  provider: AiProvider;
  model: string;
  /** For OpenAI-compatible services and Ollama. */
  baseUrl?: string;
  /** Allow the provider's own web search (only where the provider offers it). */
  web: boolean;
}
export type AiStatus = AiSettings & { hasKey: boolean };

export interface AiHttp {
  url: string;
  headers: Record<string, string>;
  body: string;
}
export interface AiVault {
  get(): Promise<AiStatus | null>;
  set(s: AiSettings | null, key?: string | null): Promise<void>;
  send(req: AiHttp): Promise<{ status: number; text: string }>;
  /** Fetch a public page as text (to check a quoted line really is on it). */
  page(url: string): Promise<string>;
}

export const KEY_SLOT = '__NIAN_AI_KEY__';
export const ALL_SCOPES: AiScope[] = ['question', 'polish', 'remind', 'notes', 'web'];
export const DEFAULT_SCOPES: AiScope[] = ['question', 'polish'];
export const SCOPE_LABEL: Record<AiScope, string> = { question: '心问', polish: '润色与提点', remind: '嘱托', notes: '结绳小记', web: '上网采集' };

export const PROVIDERS: Record<AiProvider, { label: string; model: string; base?: string; web: boolean; key: boolean }> = {
  openai: { label: 'OpenAI', model: 'gpt-4.1-mini', web: true, key: true },
  gemini: { label: 'Gemini', model: 'gemini-2.5-flash', web: true, key: true },
  anthropic: { label: 'Claude', model: 'claude-sonnet-4-5', web: true, key: true },
  compatible: { label: '兼容接口', model: 'deepseek-chat', base: 'https://api.deepseek.com/v1', web: false, key: true },
  ollama: { label: '本地 Ollama', model: 'qwen2.5:7b', base: 'http://127.0.0.1:11434', web: false, key: false },
};

const loopback = (u: URL) => ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);

/** The only origin a request for these settings may go to (or null if the settings are unsafe). */
export function aiOrigin(s: AiSettings): string | null {
  const fixed = { openai: 'https://api.openai.com', gemini: 'https://generativelanguage.googleapis.com', anthropic: 'https://api.anthropic.com' } as const;
  if (s.provider in fixed) return fixed[s.provider as keyof typeof fixed];
  try {
    const u = new URL(s.baseUrl || PROVIDERS[s.provider].base!);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && loopback(u))) return u.origin;
  } catch {
    /* fall through */
  }
  return null;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

/** Build one request. The key appears only as KEY_SLOT; the transport substitutes it. */
export function buildRequest(s: AiSettings, system: string, user: string, opts: { web?: boolean; max?: number } = {}): AiHttp {
  const web = !!opts.web && s.web && PROVIDERS[s.provider].web;
  const max = opts.max ?? 400;
  const json = { 'content-type': 'application/json' };
  switch (s.provider) {
    case 'openai':
      if (web)
        return {
          url: 'https://api.openai.com/v1/responses',
          headers: { ...json, authorization: `Bearer ${KEY_SLOT}` },
          body: JSON.stringify({ model: s.model, instructions: system, input: user, tools: [{ type: 'web_search' }], max_output_tokens: Math.max(max, 1200) }),
        };
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { ...json, authorization: `Bearer ${KEY_SLOT}` },
        body: JSON.stringify({ model: s.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: 0.8 }),
      };
    case 'compatible':
      return {
        url: `${trimSlash(s.baseUrl || PROVIDERS.compatible.base!)}/chat/completions`,
        headers: { ...json, authorization: `Bearer ${KEY_SLOT}` },
        body: JSON.stringify({ model: s.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: 0.8 }),
      };
    case 'gemini':
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent`,
        headers: { ...json, 'x-goog-api-key': KEY_SLOT },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          ...(web ? { tools: [{ google_search: {} }] } : {}),
          generationConfig: { temperature: 0.8, maxOutputTokens: web ? Math.max(max, 1200) : max },
        }),
      };
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: { ...json, 'x-api-key': KEY_SLOT, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: s.model,
          max_tokens: web ? Math.max(max, 1200) : max,
          system,
          messages: [{ role: 'user', content: user }],
          ...(web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }] } : {}),
        }),
      };
    case 'ollama':
      return {
        url: `${trimSlash(s.baseUrl || PROVIDERS.ollama.base!)}/api/chat`,
        headers: json,
        body: JSON.stringify({ model: s.model, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], options: { temperature: 0.8 } }),
      };
  }
}

/** Pull the text out of each provider's reply shape. */
export function parseReply(p: AiProvider, raw: string): string {
  const j = JSON.parse(raw);
  const texts: string[] = [];
  if (typeof j.output_text === 'string') texts.push(j.output_text);
  else if (Array.isArray(j.output)) for (const o of j.output) for (const c of o.content ?? []) if (c.type === 'output_text') texts.push(c.text);
  if (Array.isArray(j.choices)) texts.push(j.choices[0]?.message?.content ?? '');
  if (Array.isArray(j.candidates)) for (const part of j.candidates[0]?.content?.parts ?? []) if (typeof part.text === 'string') texts.push(part.text);
  if (p === 'anthropic' && Array.isArray(j.content)) for (const c of j.content) if (c.type === 'text') texts.push(c.text);
  if (j.message?.content) texts.push(j.message.content);
  const out = texts.join('').trim();
  if (!out) throw new Error('empty reply');
  return out;
}

// ------------------------------------------------------------------ voice

export const PERSONA =
  '你是「月老」，在一对亲近之人的小本子页边写朱批。用半文半白的中文，一句即止，含蓄、温厚、有分寸；' +
  '不用表情符号，不用引号，不说教，不奉承，不提自己是程序或模型，不复述原文，不出现人名以外的隐私细节。';

/** Make a model's reply safe to show as one marginal line. */
export function tidy(s: string, max = 40) {
  const quotes = /^[\s"'“”‘’「」『』]+|[\s"'“”‘’「」『』]+$/g;
  const line = s
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .split(/\n+/)
    .map((x) => x.replace(quotes, ''))
    .filter(Boolean)[0] ?? '';
  return [...line].slice(0, max).join('');
}

export const prompts = {
  question: (q: string, a: string, b: string) => `今日心问：${q}\n一人答：${a}\n另一人答：${b}\n请写一句批语，十到二十字。`,
  polish: (text: string) => `把下面这句话改成带文言韵味的短句，保留原意、称呼和语气，长度不超过原文两倍。只输出改好的这一句。\n${text}`,
  nudge: (days: number) => `两个人已有 ${days} 天没互相捎话了。替其中一人拟一句可以发给对方的话：平常、温柔、不刻意，不超过十五字。只输出这一句。`,
  month: (facts: string) => `以下是两个人这个月的结绳记录：\n${facts}\n请写一封短笺，三到五句，半文半白，像写在信笺上的旁注；不要标题，不要落款，不要列点。`,
  remind: (text: string, now: string) =>
    `现在是 ${now}。把这句嘱托解析成 JSON，只输出 JSON：{"title":"两到六字的事","emoji":"一个表情","type":"once|daily|weekly","at":"YYYY-MM-DD HH:mm（once 用）","times":["HH:mm"],"days":[1-7，周一为1（weekly 用）],"target":"me|partner|both"}\n嘱托：${text}`,
  verses: (date: string, topic: string) =>
    `今天是 ${date}，${topic}。请联网查找三句与此相关、流传较广的古诗文名句（唐宋诗词为主），每句只取一句，原文须准确。` +
    `只输出 JSON 数组，不要别的文字：[{"text":"诗句原文","author":"作者","title":"篇名","url":"能看到原文的网页地址"}]`,
};

// ------------------------------------------------------------------ consent

export const consentId = (bond: string, pid: string) => `aic:${bond}:${pid}`;

export function consentOf(engine: Engine, bond: string, pid: string) {
  const r = engine.recs.get(consentId(bond, pid)) as Rec<'aiconsent'> | undefined;
  return r && !r.del && r.type === 'aiconsent' && r.by === pid ? r.data : undefined;
}

/** What 月老 may do in this bond: only what both people allowed, and nothing unless both said yes. */
export function effectiveScopes(engine: Engine, bond: Bond): Set<AiScope> {
  const mine = consentOf(engine, bond.id, engine.me!.pid);
  const theirs = consentOf(engine, bond.id, bond.pid);
  if (!mine?.on || !theirs?.on) return new Set();
  return new Set(mine.scopes.filter((s) => ALL_SCOPES.includes(s) && theirs.scopes.includes(s)));
}

export type ConsentState = 'off' | 'asked' | 'invited' | 'on';
export function consentState(engine: Engine, bond: Bond): ConsentState {
  const mine = consentOf(engine, bond.id, engine.me!.pid)?.on;
  const theirs = consentOf(engine, bond.id, bond.pid)?.on;
  return mine && theirs ? 'on' : mine ? 'asked' : theirs ? 'invited' : 'off';
}

// ------------------------------------------------------------------ notes

/** Notes are per author (so two keyed devices never fight); the earliest one for a key is shown. */
export const noteId = (kind: string, bond: string, key: string, pid: string) => `ain:${kind}:${bond}:${key}:${pid}`;
export function noteFor(engine: Engine, bond: string, kind: 'q' | 'month', key: string) {
  return engine
    .list('ainote', bond)
    .filter((n) => n.data.kind === kind && n.data.key === key)
    .sort((a, b) => a.ts - b.ts)[0];
}

// ------------------------------------------------------------------ 诗囊 verification

const strip = (s: string) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, '');
const bare = (s: string) => s.replace(/[\s\p{P}\p{S}]/gu, '');

export interface FoundVerse {
  text: string;
  author: string;
  title: string;
  url: string;
}

/** Parse the model's JSON list, keeping only well-formed, short, Chinese lines with an http(s) source. */
export function parseVerses(raw: string): FoundVerse[] {
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let list: unknown;
  try {
    list = JSON.parse(m[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((v): v is FoundVerse => !!v && typeof v === 'object' && ['text', 'author', 'title', 'url'].every((k) => typeof (v as any)[k] === 'string'))
    .map((v) => ({ text: v.text.trim(), author: v.author.trim().slice(0, 12), title: v.title.trim().replace(/^《|》$/g, '').slice(0, 24), url: v.url.trim() }))
    .filter((v) => /^https?:\/\//.test(v.url) && [...bare(v.text)].length >= 4 && [...v.text].length <= 32 && /^[\p{Script=Han}\p{P}\s]+$/u.test(v.text));
}

/** A line counts only if it is actually on the page it claims to come from. */
export function pageQuotes(html: string, line: string) {
  const want = bare(line);
  return want.length >= 4 && bare(strip(html)).includes(want);
}

// ------------------------------------------------------------------ 节气

const TERMS = ['小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'];
// Approximate day-of-month for each term (good to a day for 1900–2100; enough for a topic).
const TERM_DAY = [6, 20, 4, 19, 6, 21, 5, 20, 6, 21, 6, 21, 7, 23, 8, 23, 8, 23, 8, 23, 7, 22, 7, 22];
export function solarTerm(d = new Date()): string {
  const m = d.getMonth();
  const day = d.getDate();
  if (day >= TERM_DAY[2 * m + 1]) return TERMS[2 * m + 1];
  if (day >= TERM_DAY[2 * m]) return TERMS[2 * m];
  return TERMS[(2 * m + 23) % 24];
}
