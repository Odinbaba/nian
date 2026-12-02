import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { random } from './bytes';
import { idbKV, SealedKV } from './kv';
import { openLocalEngine } from './startup';

const platform = { kind: 'test', deviceName: () => 'Smoke test' } as const;
const relay = 'https://relay.example.test';

describe('local restart', () => {
  it('can reopen server settings and app settings after the bridge buffer is wiped', async () => {
    const key = random(32);
    const db = 'startup-first-profile';
    const buffer = key.slice();
    const first = await openLocalEngine(idbKV(db), buffer, platform);
    expect(buffer.every((b) => b === 0)).toBe(true);
    expect(await idbKV(db).keys('')).toEqual([]);
    await first.setServer(relay);
    await first.updateSettings({ theme: 'day' });
    const next = await openLocalEngine(idbKV(db), key.slice(), platform);
    expect(next.session.server).toBe(relay);
    expect(next.settings.theme).toBe('day');
  });

  it('repairs a 1.1.1 first launch with only a session written using the zeroed buffer', async () => {
    const db = 'startup-incomplete-setup';
    await new SealedKV(idbKV(db), new Uint8Array(32)).set('session', { server: relay });
    const key = random(32);
    const next = await openLocalEngine(idbKV(db), key.slice(), platform);
    expect(next.me).toBeUndefined();
    expect(next.session.server).toBe('');
    await next.setServer(relay);
    expect((await openLocalEngine(idbKV(db), key.slice(), platform)).session.server).toBe(relay);
  });

  it('preserves all local data when an existing profile cannot be read', async () => {
    const raw = idbKV('startup-existing-profile');
    const oldVault = new SealedKV(raw, random(32));
    await oldVault.set('session', { server: relay });
    await oldVault.set('me', { name: 'Archive' });
    const me = await raw.get('me');
    const session = await raw.get('session');
    await expect(openLocalEngine(raw, random(32), platform)).rejects.toMatchObject({ slot: 'me' });
    expect(await raw.get('me')).toEqual(me);
    expect(await raw.get('session')).toEqual(session);
  });

  it('leaves an unreadable session alone when another slot exists', async () => {
    const raw = idbKV('startup-session-and-settings');
    const key = random(32);
    await new SealedKV(raw, random(32)).set('session', { server: relay });
    await new SealedKV(raw, key).set('settings', { theme: 'day' });
    const session = await raw.get('session');

    await expect(openLocalEngine(raw, key.slice(), platform)).rejects.toMatchObject({ slot: 'session' });
    expect(await raw.get('session')).toEqual(session);
    expect(await new SealedKV(raw, key).get('settings')).toEqual({ theme: 'day' });
  });
});
