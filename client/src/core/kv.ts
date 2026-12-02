/**
 * Encrypted local storage. Every value is sealed with XChaCha20-Poly1305 under a 256-bit data key
 * protected by the platform key store, or by a non-extractable WebCrypto key in browsers. The key name is bound as AAD so
 * values cannot be swapped between slots.
 */
import { aeadOpen, aeadSeal } from './protocol';
import { fromUtf8, utf8 } from './bytes';

export interface RawKV {
  get(key: string): Promise<Uint8Array | undefined>;
  set(key: string, val: Uint8Array): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  clear(): Promise<void>;
}

export class VaultReadError extends Error {
  constructor(public slot: string, cause: unknown) {
    super('Local data could not be read', { cause });
  }
}

export class SealedKV {
  private key: Uint8Array;

  constructor(
    private raw: RawKV,
    key: Uint8Array,
  ) {
    if (key.length !== 32) throw new Error('Invalid local data key');
    // Keep an owned copy so callers can wipe their temporary bridge buffer.
    this.key = new Uint8Array(key);
  }
  async get<T>(k: string): Promise<T | undefined> {
    const v = await this.raw.get(k);
    if (!v) return undefined;
    try {
      return JSON.parse(fromUtf8(aeadOpen(this.key, v, utf8(k)))) as T;
    } catch (e) {
      throw new VaultReadError(k, e);
    }
  }
  set(k: string, v: unknown) {
    return this.raw.set(k, aeadSeal(this.key, utf8(JSON.stringify(v)), utf8(k)));
  }
  del(k: string) {
    return this.raw.del(k);
  }
  keys(prefix: string) {
    return this.raw.keys(prefix);
  }
  clear() {
    return this.raw.clear();
  }
}

export function idbKV(name = 'nian'): RawKV {
  let dbp: Promise<IDBDatabase> | undefined;
  const db = () =>
    (dbp ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    get: async (k) => {
      const v = await tx('readonly', (s) => s.get(k));
      return v ? new Uint8Array(v as ArrayBuffer) : undefined;
    },
    set: async (k, v) => {
      await tx('readwrite', (s) => s.put(v.slice().buffer, k));
    },
    del: async (k) => {
      await tx('readwrite', (s) => s.delete(k));
    },
    keys: async (prefix) => {
      const all = (await tx('readonly', (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')))) as string[];
      return all;
    },
    clear: async () => {
      await tx('readwrite', (s) => s.clear());
    },
  };
}

export function memoryKV(): RawKV {
  const m = new Map<string, Uint8Array>();
  return {
    get: async (k) => m.get(k),
    set: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
    keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
    clear: async () => m.clear(),
  };
}
