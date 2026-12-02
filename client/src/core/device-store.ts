import { ed25519 } from '@noble/curves/ed25519.js';
import { b64, fromUtf8, unb64, utf8 } from './bytes';
import { VaultReadError } from './kv';
import { aeadOpen, aeadSeal, verifyRoster } from './protocol';
import type { Me } from './types';

export class VaultUpgradeError extends Error {
  constructor(public reason: 'busy' | 'newer' | 'storage') {
    super('Cannot open this version of the local store');
  }
}

function checkLegacyIdentity(me: Me) {
  const roster = verifyRoster(me.roster, me.ik.pub);
  for (const pair of [me.ik, me.dsk]) {
    const secret = unb64(pair.priv, 32);
    try {
      if (b64(ed25519.getPublicKey(secret)) !== pair.pub) throw new Error('Inconsistent local key pair');
    } finally {
      secret.fill(0);
    }
  }
  if (roster.pid !== me.pid || !roster.devices.some(d => d.id === me.did && d.dsk === me.dsk.pub)) {
    throw new Error('Inconsistent local roster');
  }
}

// Version 1's writer retained the caller's buffer after startup wiped it. Only this exclusive
// upgrade transaction recognizes that format; normal reads and writes never use a fallback key.
function migrateV1(store: IDBObjectStore, key: Uint8Array, fail: (e: Error) => void) {
  let format: 'device' | 'legacy' | undefined;
  let seenIdentity = false, needsIdentity = false;
  const req = store.openCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) {
      if (needsIdentity && !seenIdentity) fail(new VaultReadError('me', new Error('Incomplete legacy identity')));
      return;
    }
    const slot = cursor.key;
    let plain: Uint8Array | undefined;
    try {
      if (typeof slot !== 'string' || !(cursor.value instanceof ArrayBuffer)) throw new Error('Invalid stored record');
      const aad = utf8(slot), value = new Uint8Array(cursor.value);
      let current: typeof format;
      try {
        plain = aeadOpen(key, value, aad);
        current = 'device';
      } catch {
        plain = aeadOpen(new Uint8Array(32), value, aad);
        current = 'legacy';
      }
      if (format && format !== current) throw new Error('Mixed local key formats');
      format = current;
      const decoded = JSON.parse(fromUtf8(plain));
      if (current === 'legacy') {
        if (slot === 'me') {
          checkLegacyIdentity(decoded);
          seenIdentity = true;
        } else if (slot === 'session') {
          if (typeof decoded?.server !== 'string') throw new Error('Invalid local relay');
          if (decoded.server) {
            const url = new URL(decoded.server);
            if (url.username || url.password || url.hash || url.search || !(url.protocol === 'https:' ||
                (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) throw new Error('Invalid local relay');
          }
          if (decoded.token) needsIdentity = true;
        } else if (slot !== 'settings') needsIdentity = true;
        if (slot.startsWith('r:') && decoded?.id !== slot.slice(2)) throw new Error('Mismatched record identifier');
        cursor.update(aeadSeal(key, plain, aad).buffer);
      }
      cursor.continue();
    } catch (cause) {
      fail(new VaultReadError(typeof slot === 'string' ? slot : 'kv', cause));
    } finally {
      plain?.fill(0);
    }
  };
}

export function openDeviceStore(name: string, key: Uint8Array): Promise<IDBDatabase> {
  if (key.length !== 32 || !key.some(Boolean)) throw new Error('Invalid local data key');
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 2);
    let failure: Error | undefined;
    const fail = (e: Error) => {
      failure = e;
      req.transaction!.abort();
    };
    req.onblocked = () => {
      failure = new VaultUpgradeError('busy');
      reject(failure);
    };
    req.onupgradeneeded = ({ oldVersion }) => {
      if (failure) return fail(failure);
      if (oldVersion === 0) req.result.createObjectStore('kv');
      else if (oldVersion === 1) migrateV1(req.transaction!.objectStore('kv'), key, fail);
    };
    req.onerror = () => reject(failure ?? new VaultUpgradeError(req.error?.name === 'VersionError' ? 'newer' : 'storage'));
    req.onsuccess = () => {
      const db = req.result;
      if (failure) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
