import { openDeviceStore } from './device-store';
import { Engine, type PlatformHooks } from './engine';
import { idbKV, memoryKV, SealedKV } from './kv';

export async function openLocalEngine(key: Uint8Array, platform: PlatformHooks, database: string | null = 'nian'): Promise<Engine> {
  let db: IDBDatabase | undefined;
  let vault: SealedKV;
  try {
    if (database !== null) db = await openDeviceStore(database, key);
    vault = new SealedKV(db ? idbKV(db) : memoryKV(), key);
  } finally {
    key.fill(0);
  }
  try {
    return await Engine.open(vault, platform);
  } catch (e) {
    db?.close();
    throw e;
  }
}
