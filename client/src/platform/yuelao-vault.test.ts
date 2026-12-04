// @vitest-environment node
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createAiVault, AI_KEY_SLOT } = require('../../electron/yuelao.cjs');

const fakeStorage = {
  isAsyncEncryptionAvailable: async () => true,
  isEncryptionAvailable: () => true,
  encryptStringAsync: async (s: string) => Buffer.from('sealed:' + s),
  decryptStringAsync: async (b: Buffer) => ({ result: b.toString().replace(/^sealed:/, ''), shouldReEncrypt: false }),
};
const reply = (text: string, status = 200) => new Response(text, { status });

describe('desktop 月老 vault', () => {
  it('seals the key, never returns it, and only sends it to the configured origin', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'nian-ai-')), 'yuelao.json');
    const fetch = vi.fn(async () => reply('{"ok":1}'));
    const vault = createAiVault({ file, safeStorage: fakeStorage, fetch });
    await vault.set({ provider: 'anthropic', model: 'claude', web: true }, 'sk-ant-secret');
    expect(readFileSync(file, 'utf8')).not.toContain('sk-ant-secret');
    const status = await vault.get();
    expect(status).toMatchObject({ provider: 'anthropic', hasKey: true, web: true });
    expect(JSON.stringify(status)).not.toContain('secret');

    await expect(vault.send({ url: 'https://attacker.example/v1/messages', headers: { 'x-api-key': AI_KEY_SLOT }, body: '{}' })).rejects.toThrow(/origin/);
    expect(fetch).not.toHaveBeenCalled();

    expect(await vault.send({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': AI_KEY_SLOT }, body: '{}' })).toEqual({ status: 200, text: '{"ok":1}' });
    expect((fetch.mock.calls[0] as any)[1].headers['x-api-key']).toBe('sk-ant-secret');

    await vault.set({ provider: 'anthropic', model: 'claude', web: false }, undefined);
    expect(await vault.get()).toMatchObject({ hasKey: true, web: false });
    await vault.set({ provider: 'anthropic', model: 'claude', web: false }, null);
    expect(await vault.get()).toMatchObject({ hasKey: false });
    await vault.set(null);
    expect(await vault.get()).toBeNull();
  });

  it('rejects unsafe settings and private page fetches', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'nian-ai-')), 'yuelao.json');
    const vault = createAiVault({ file, safeStorage: fakeStorage, fetch: vi.fn() });
    await expect(vault.set({ provider: 'compatible', model: 'x', baseUrl: 'http://example.com' }, 'k')).rejects.toThrow();
    for (const url of ['http://example.com', 'https://127.0.0.1/', 'https://localhost/', 'https://nas.local/', 'https://u:p@example.com/']) {
      await expect(vault.page(url)).rejects.toThrow();
    }
  });
});
