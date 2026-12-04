import { QUESTIONS } from './copy';
import type { Engine } from './engine';
import { knotDays } from './knots';
import type { Parsed } from './nlp';
import type { AiScope, Bond, Schedule } from './types';
import {
  KEY_SLOT,
  PERSONA,
  aiOrigin,
  buildRequest,
  effectiveScopes,
  noteFor,
  noteId,
  pageQuotes,
  parseReply,
  parseVerses,
  prompts,
  solarTerm,
  tidy,
  type AiHttp,
  type AiSettings,
  type AiVault,
} from './yuelao';

export class AiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Phones and browsers: settings + key in the device-sealed store, filled into requests here. */
export function sealedVault(engine: Engine, http: (r: AiHttp) => Promise<{ status: number; text: string }>, page: (url: string) => Promise<string>): AiVault {
  type Stored = { s: AiSettings; key?: string };
  const read = () => engine.local<Stored>('yuelao');
  return {
    async get() {
      const v = await read();
      return v ? { ...v.s, hasKey: !!v.key } : null;
    },
    async set(s, key) {
      if (!s) return engine.setLocal('yuelao', undefined);
      if (!aiOrigin(s)) throw new Error('Invalid AI settings');
      const prev = await read();
      let k = prev?.key;
      if (key === null) k = undefined;
      else if (typeof key === 'string' && key.trim()) k = key.trim().slice(0, 400);
      await engine.setLocal('yuelao', { s: { provider: s.provider, model: s.model.trim(), baseUrl: s.baseUrl?.trim() || undefined, web: !!s.web }, key: k });
    },
    async send(req) {
      const v = await read();
      if (!v) throw new Error('AI is not set up');
      if (new URL(req.url).origin !== aiOrigin(v.s)) throw new Error('Refusing a request to another origin');
      const headers: Record<string, string> = {};
      for (const [h, val] of Object.entries(req.headers)) {
        if (val.includes(KEY_SLOT) && !v.key) throw new Error('No API key');
        headers[h] = val.split(KEY_SLOT).join(v.key ?? '');
      }
      return http({ ...req, headers });
    },
    page,
  };
}

export interface AiLogEntry {
  at: number;
  what: string;
  sent: number; // characters sent
}

const WHAT: Record<string, string> = { test: '试一句', question: '心问批语', polish: '文言一下', nudge: '线松了', month: '结绳小记', remind: '解析嘱托', verses: '上网采诗' };
export const logLabel = (w: string) => WHAT[w] ?? w;

/** 月老 itself: asks only when allowed, writes notes as its own records, and keeps a local log of what it read. */
export class YueLao {
  constructor(
    public engine: Engine,
    public vault: AiVault,
  ) {}

  status() {
    return this.vault.get();
  }

  async can(bond: Bond | undefined, scope: AiScope) {
    if (!bond || !effectiveScopes(this.engine, bond).has(scope)) return false;
    const s = await this.vault.get().catch(() => null);
    return !!s && (s.hasKey || s.provider === 'ollama');
  }

  async log() {
    return (await this.engine.local<AiLogEntry[]>('yuelao-log')) ?? [];
  }

  private async remember(what: string, sent: number) {
    const log = [{ at: Date.now(), what, sent }, ...(await this.log())].slice(0, 60);
    await this.engine.setLocal('yuelao-log', log);
  }

  async ask(what: string, user: string, opts: { web?: boolean; max?: number; system?: string } = {}) {
    const s = await this.vault.get();
    if (!s) throw new AiError(0, 'not set up');
    const req = buildRequest(s, opts.system ?? PERSONA, user, opts);
    await this.remember(what, user.length);
    const res = await this.vault.send(req);
    if (res.status < 200 || res.status >= 300) throw new AiError(res.status, res.text.slice(0, 200));
    return parseReply(s.provider, res.text);
  }

  /** Once a day, after both have answered: one line in the margin. */
  async questionNote(bond: Bond, day: string) {
    const me = this.engine.me!.pid;
    if (noteFor(this.engine, bond.id, 'q', day) || !(await this.can(bond, 'question'))) return;
    const a = this.engine.answerOf(bond.id, day, me);
    const b = this.engine.answerOf(bond.id, day, bond.pid);
    if (!a || !b) return;
    const flag = `yl-q:${bond.id}:${day}`;
    if (await this.engine.local(flag)) return;
    await this.engine.setLocal(flag, 1);
    const text = tidy(await this.ask('question', prompts.question(QUESTIONS[a.data.q] ?? '', a.data.text, b.data.text), { max: 120 }), 30);
    if (text && !noteFor(this.engine, bond.id, 'q', day)) await this.engine.put('ainote', bond.id, { kind: 'q', key: day, text }, noteId('q', bond.id, day, me));
  }

  async polish(text: string) {
    return tidy(await this.ask('polish', prompts.polish(text), { max: 160, system: PERSONA.replace('一句即止，', '') }), Math.max(20, [...text].length * 2 + 6));
  }

  /** A line you might send, when the rope has gone slack — only ever shown to you. */
  async nudge(bond: Bond, days: number) {
    const key = `yl-n:${bond.id}:${new Date().toDateString()}`;
    const cached = await this.engine.local<string>(key);
    if (cached) return cached;
    const line = tidy(await this.ask('nudge', prompts.nudge(days), { max: 80 }), 20);
    if (line) await this.engine.setLocal(key, line);
    return line;
  }

  /** 结绳小记 for a month: counts and a handful of words, never the whole history. */
  async monthNote(bond: Bond, month: string) {
    const me = this.engine.me!.pid;
    const [y, m] = month.split('-').map(Number);
    const start = new Date(y, m - 1, 1).getTime();
    const end = new Date(y, m, 1).getTime();
    const ts = this.engine.list('thought', bond.id).filter((t) => t.ts >= start && t.ts < end);
    const days = knotDays(ts, me, { now: Math.min(Date.now(), end - 1) }).filter((d) => d.t >= start);
    const tied = days.filter((d) => d.mine && d.theirs).length;
    const sparks = days.filter((d) => d.resonance).length;
    const annivs = this.engine.list('anniv', bond.id).filter((a) => Number(a.data.date.slice(5, 7)) === m).map((a) => a.data.title);
    const words = [...new Set(ts.map((t) => t.data.text))].slice(0, 10);
    const facts = [
      `${y}年${m}月，共 ${days.length} 天，其中两人都念的 ${tied} 天，一方念的 ${days.filter((d) => (d.mine > 0) !== (d.theirs > 0)).length} 天。`,
      `一人念了 ${ts.filter((t) => t.by === me).length} 次，另一人念了 ${ts.filter((t) => t.by !== me).length} 次；同一刻想起彼此 ${sparks} 次。`,
      annivs.length ? `这个月有：${annivs.join('、')}。` : '',
      words.length ? `捎过的话里有：${words.join(' / ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const text = (await this.ask('month', prompts.month(facts), { max: 400 })).replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, 220);
    if (text) await this.engine.put('ainote', bond.id, { kind: 'month', key: month, text }, noteId('month', bond.id, month, me));
    return text;
  }

  /** Turn a sentence the on-device parser couldn't place into a draft reminder (the person still confirms it). */
  async remind(text: string): Promise<Partial<Parsed> | null> {
    const raw = await this.ask('remind', prompts.remind(text, new Date().toLocaleString('zh-CN', { hour12: false })), { max: 300, system: '你是一个只输出 JSON 的解析器。' });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    let j: any;
    try {
      j = JSON.parse(m[0]);
    } catch {
      return null;
    }
    const hm = (s: unknown) => (typeof s === 'string' && /^\d{1,2}:\d{2}$/.test(s) ? s.padStart(5, '0') : null);
    const times = (Array.isArray(j.times) ? j.times.map(hm).filter(Boolean) : []) as string[];
    let schedule: Schedule | null = null;
    if (j.type === 'once' && typeof j.at === 'string') {
      const at = new Date(j.at.replace(' ', 'T')).getTime();
      if (Number.isFinite(at) && at > Date.now()) schedule = { type: 'once', at };
    } else if (j.type === 'daily' && times.length) schedule = { type: 'daily', times };
    else if (j.type === 'weekly' && times.length && Array.isArray(j.days)) {
      const days = j.days.map(Number).filter((d: number) => d >= 1 && d <= 7);
      if (days.length) schedule = { type: 'weekly', days, times };
    }
    const target = ['me', 'partner', 'both'].includes(j.target) ? j.target : 'me';
    return { title: typeof j.title === 'string' ? j.title.slice(0, 12) : text.slice(0, 12), emoji: typeof j.emoji === 'string' ? [...j.emoji][0] : '🔔', target, schedule };
  }

  /** 诗囊: at most once a day, a few lines about the season — each kept only if it is really on its source page. */
  async collect(bond: Bond) {
    if (!(await this.can(bond, 'web'))) return 0;
    const s = await this.vault.get();
    if (!s?.web) return 0;
    const day = new Date().toDateString();
    const flag = `yl-v:${bond.id}`;
    if ((await this.engine.local<string>(flag)) === day) return 0;
    await this.engine.setLocal(flag, day);
    const term = solarTerm();
    const now = new Date();
    const raw = await this.ask('verses', prompts.verses(`${now.getMonth() + 1}月${now.getDate()}日`, `正值${term}前后`), { web: true, max: 1200, system: '你是一个严谨的古典文学检索员，只输出要求的 JSON。' });
    const have = new Set(this.engine.list('verse', bond.id).map((v) => v.data.text));
    let kept = 0;
    for (const v of parseVerses(raw).slice(0, 5)) {
      if (have.has(v.text)) continue;
      const page = await this.vault.page(v.url).catch(() => '');
      if (!page || !pageQuotes(page, v.text)) continue;
      await this.engine.put('verse', bond.id, { ...v, topic: term });
      kept++;
    }
    return kept;
  }
}
