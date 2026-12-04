import { describe, expect, it, vi } from 'vitest';
import { Engine } from './engine';
import { SealedKV, memoryKV } from './kv';
import type { Bond, Me } from './types';
import { AiError, YueLao, sealedVault } from './yuelao-run';
import { KEY_SLOT, aiOrigin, buildRequest, consentId, effectiveScopes, pageQuotes, parseReply, parseVerses, solarTerm, tidy } from './yuelao';

const A = 'person-a';
const B = 'person-b';
const BOND = 'bond-1';

async function setup() {
  const e = await Engine.open(new SealedKV(memoryKV(), new Uint8Array(32).fill(7)), { kind: 'test', deviceName: () => 'test' });
  e.me = { pid: A, profile: { name: '阿念', avatar: '🐱', color: '#f00', at: 0 } } as unknown as Me;
  const bond = { id: BOND, pid: B, profile: { name: '小禾', avatar: '🐻', color: '#fa0', at: 0 }, relation: 'lover', devices: [], createdAt: 0 } as unknown as Bond;
  e.bonds = [bond];
  (e as any).put = async (type: string, b: string | null, data: unknown, id = `x${Math.random()}`) => {
    const r = { id, type, bond: b, by: A, at: Date.now(), ts: Date.now(), dev: 'd', data };
    e.recs.set(id, r as any);
    return r;
  };
  const consent = (pid: string, on: boolean, scopes: string[]) =>
    e.recs.set(consentId(BOND, pid), { id: consentId(BOND, pid), type: 'aiconsent', bond: BOND, by: pid, at: 1, ts: 1, dev: 'd', data: { on, scopes } } as any);
  return { e, bond, consent };
}

describe('月老 · consent', () => {
  it('is silent until both people say yes, and then only for what both allowed', async () => {
    const { e, bond, consent } = await setup();
    expect(effectiveScopes(e, bond).size).toBe(0);
    consent(A, true, ['question', 'polish', 'web']);
    expect(effectiveScopes(e, bond).size).toBe(0);
    consent(B, true, ['question', 'web', 'notes']);
    expect([...effectiveScopes(e, bond)].sort()).toEqual(['question', 'web']);
    consent(B, false, ['question', 'web']);
    expect(effectiveScopes(e, bond).size).toBe(0);
  });

  it('ignores a consent record written by the wrong person', async () => {
    const { e, bond, consent } = await setup();
    consent(A, true, ['question']);
    e.recs.set(consentId(BOND, B), { id: consentId(BOND, B), type: 'aiconsent', bond: BOND, by: A, at: 1, ts: 1, dev: 'd', data: { on: true, scopes: ['question'] } } as any);
    expect(effectiveScopes(e, bond).size).toBe(0);
  });
});

describe('月老 · transport', () => {
  it('pins each provider to its own origin and keeps the key out of the request', () => {
    expect(aiOrigin({ provider: 'openai', model: 'm', web: false })).toBe('https://api.openai.com');
    expect(aiOrigin({ provider: 'compatible', model: 'm', web: false, baseUrl: 'https://api.example.com/v1' })).toBe('https://api.example.com');
    expect(aiOrigin({ provider: 'compatible', model: 'm', web: false, baseUrl: 'http://api.example.com/v1' })).toBeNull();
    expect(aiOrigin({ provider: 'ollama', model: 'm', web: false, baseUrl: 'http://127.0.0.1:11434' })).toBe('http://127.0.0.1:11434');
    for (const provider of ['openai', 'gemini', 'anthropic', 'compatible'] as const) {
      const r = buildRequest({ provider, model: 'm', web: true }, 'sys', 'hi', { web: true });
      expect(JSON.stringify(r.headers)).toContain(KEY_SLOT);
      expect(new URL(r.url).origin).toBe(aiOrigin({ provider, model: 'm', web: true }));
    }
    expect(buildRequest({ provider: 'compatible', model: 'm', web: true }, 's', 'u', { web: true }).body).not.toContain('web_search');
  });

  it('reads every provider’s reply shape', () => {
    expect(parseReply('openai', JSON.stringify({ choices: [{ message: { content: '在' } }] }))).toBe('在');
    expect(parseReply('openai', JSON.stringify({ output: [{ content: [{ type: 'output_text', text: '在' }] }] }))).toBe('在');
    expect(parseReply('gemini', JSON.stringify({ candidates: [{ content: { parts: [{ text: '在' }] } }] }))).toBe('在');
    expect(parseReply('anthropic', JSON.stringify({ content: [{ type: 'server_tool_use' }, { type: 'text', text: '在' }] }))).toBe('在');
    expect(parseReply('ollama', JSON.stringify({ message: { content: '在' } }))).toBe('在');
    expect(() => parseReply('openai', '{}')).toThrow();
  });

  it('fills the key in only for the configured origin', async () => {
    const { e } = await setup();
    const http = vi.fn(async () => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: '「一句即止。」\n多余' } }] }) }));
    const vault = sealedVault(e, http, async () => '');
    await vault.set({ provider: 'openai', model: 'gpt', web: false }, 'sk-secret');
    expect(await vault.get()).toMatchObject({ provider: 'openai', hasKey: true });
    expect(JSON.stringify(await vault.get())).not.toContain('sk-secret');
    await expect(vault.send({ url: 'https://evil.example/v1', headers: { authorization: `Bearer ${KEY_SLOT}` }, body: '{}' })).rejects.toThrow();
    const yl = new YueLao(e, vault);
    expect(tidy(await yl.ask('test', '在吗'))).toBe('一句即止。');
    expect((http.mock.calls[0] as any)[0].headers.authorization).toBe('Bearer sk-secret');
    expect((await yl.log())[0]).toMatchObject({ what: 'test', sent: 2 });
    http.mockResolvedValueOnce({ status: 401, text: 'bad key' });
    await expect(yl.ask('test', 'x')).rejects.toBeInstanceOf(AiError);
  });
});

describe('月老 · 诗囊', () => {
  it('keeps only lines that are really on their page', () => {
    const found = parseVerses('好的：[{"text":"随风潜入夜，润物细无声。","author":"杜甫","title":"春夜喜雨","url":"https://example.com/a"},{"text":"hello","author":"x","title":"y","url":"https://e.com"},{"text":"床前明月光","author":"李白","title":"静夜思","url":"ftp://x"}]');
    expect(found).toHaveLength(1);
    expect(pageQuotes('<p>好雨知时节，当春乃发生。<b>随风潜入夜</b>，润物细无声。</p>', found[0].text)).toBe(true);
    expect(pageQuotes('<p>随风潜入夜，润物细有声。</p>', found[0].text)).toBe(false);
    expect(parseVerses('not json')).toEqual([]);
  });

  it('knows the season', () => {
    expect(solarTerm(new Date(2026, 11, 4))).toBe('小雪');
    expect(solarTerm(new Date(2026, 11, 22))).toBe('冬至');
    expect(solarTerm(new Date(2026, 0, 2))).toBe('冬至');
    expect(solarTerm(new Date(2026, 3, 5))).toBe('清明');
  });
});
