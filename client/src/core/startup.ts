import { Engine, type PlatformHooks } from './engine';
import { SealedKV, VaultReadError, type RawKV } from './kv';

export async function openLocalEngine(raw: RawKV, key: Uint8Array, platform: PlatformHooks): Promise<Engine> {
  let vault: SealedKV;
  try {
    vault = new SealedKV(raw, key);
  } finally {
    key.fill(0);
  }
  try {
    return await Engine.open(vault, platform);
  } catch (e) {
    if (!(e instanceof VaultReadError) || e.slot !== 'session') throw e;
    const slots = await raw.keys('');
    // Older site builds wrote the default relay even before onboarding. Repair only that empty profile.
    if (slots.length !== 1 || slots[0] !== 'session') throw e;
    await raw.del('session');
    return Engine.open(vault, platform);
  }
}
