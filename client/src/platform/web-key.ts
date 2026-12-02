type WrappedKey = { iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer };
type KeyPair = { wrap: CryptoKey; data: WrappedKey };

export async function webDataKey(name = 'nian-keys'): Promise<Uint8Array> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  // Read and, if necessary, install the pair in one transaction so first-open tabs agree on the key.
  const read = (candidate?: KeyPair) => new Promise<KeyPair | undefined>((resolve, reject) => {
    const t = db.transaction('k', candidate ? 'readwrite' : 'readonly');
    const store = t.objectStore('k');
    const wrap = store.get('wrap') as IDBRequest<CryptoKey | undefined>;
    const data = store.get('data') as IDBRequest<WrappedKey | undefined>;
    let pair: KeyPair | undefined;
    data.onsuccess = () => {
      if (wrap.result && data.result) pair = { wrap: wrap.result, data: data.result };
      else if (wrap.result || data.result) {
        reject(new Error('Browser key store is incomplete'));
        t.abort();
      } else if (candidate) {
        store.add(candidate.wrap, 'wrap');
        store.add(candidate.data, 'data');
        pair = candidate;
      }
    };
    t.oncomplete = () => resolve(pair);
    t.onabort = () => reject(t.error ?? new Error('Browser key store transaction failed'));
  });

  try {
    let pair = await read();
    if (!pair) {
      const wrap = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = crypto.getRandomValues(new Uint8Array(32));
      try {
        const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, key);
        pair = await read({ wrap, data: { iv, ct } });
      } finally {
        key.fill(0);
      }
    }
    if (!pair) throw new Error('Browser key store unavailable');
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: pair.data.iv }, pair.wrap, pair.data.ct));
  } finally {
    db.close();
  }
}
