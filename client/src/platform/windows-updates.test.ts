import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const { compareRelease, fetchInstaller, verifyInstaller } = createRequire(import.meta.url)('../../electron/windows-updates.cjs');

describe('Windows update download boundary', () => {
  it('rejects equal versions, downgrades and prereleases', () => {
    expect(compareRelease('1.10.0', '1.9.0')).toBe(true);
    expect(compareRelease('2.1.0-beta', '2.0.0')).toBe(false);
    expect(compareRelease('1.9.0', '1.10.0')).toBe(false);
    expect(compareRelease('1.9.0', '1.9.0')).toBe(false);
  });

  it('does not follow a third-party update redirect or include session credentials', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://unexpected.example.test/run.exe' } }));
    await expect(fetchInstaller(fetch, 'https://github.com/Odinbaba/nian/releases/download/v1.3.0/Nian-Setup-1.3.0.exe', 'unused', 8, () => undefined)).rejects.toThrow('Unexpected release redirect');
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ credentials: 'omit', redirect: 'manual' }));
  });

  it('enforces exact body size instead of trusting a response header', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'nian-update-test-'));
    try {
      const body = 'fake installer body';
      const fetch = async () => new Response(body);
      const full = join(profile, 'full.exe');
      await fetchInstaller(fetch, 'https://updates.example.test/installer.exe', full, body.length, () => undefined);
      expect(await readFile(full, 'utf8')).toBe(body);
      await expect(fetchInstaller(fetch, 'https://updates.example.test/installer.exe', join(profile, 'bad.exe'), 3, () => undefined)).rejects.toThrow('exceeded');
      await expect(fetchInstaller(fetch, 'https://updates.example.test/installer.exe', join(profile, 'short.exe'), 50, () => undefined)).rejects.toThrow('Incomplete');
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });

  it.runIf(process.platform === 'win32')('refuses an unsigned file even when a feed names a publisher', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'nian-unsigned-test-'));
    try {
      const candidate = join(profile, 'unsigned.exe');
      await writeFile(candidate, 'not signed');
      await expect(verifyInstaller(candidate, '1.3.0', 'CN=Example Publisher')).rejects.toThrow();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });
});
