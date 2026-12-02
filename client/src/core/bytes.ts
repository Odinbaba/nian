export const te = new TextEncoder();
export const td = new TextDecoder();

export const utf8 = (s: string) => te.encode(s);
export const fromUtf8 = (b: Uint8Array) => td.decode(b);

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function random(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64(s: string, len?: number): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  if (len !== undefined && out.length !== len) throw new Error(`bad length ${out.length} != ${len}`);
  return out;
}

export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function unhex(s: string): Uint8Array {
  const c = s.replace(/\s+/g, '');
  const out = new Uint8Array(c.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(c.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function ctEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/** Unsigned LEB128, as used by CPace prepend_len. */
export function leb128(n: number): Uint8Array {
  const out: number[] = [];
  do {
    let byte = n & 0x7f;
    n >>>= 7;
    if (n) byte |= 0x80;
    out.push(byte);
  } while (n);
  return Uint8Array.from(out);
}

export const lv = (b: Uint8Array) => concat(leb128(b.length), b);
export const lvCat = (...parts: Uint8Array[]) => concat(...parts.map(lv));

export function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0);
  return b;
}
export const readU32be = (b: Uint8Array, o = 0) => new DataView(b.buffer, b.byteOffset).getUint32(o);

/** Domain-separated message: label || 0x00 || parts... (matches server labeled()). */
export const labeled = (label: string, ...parts: Uint8Array[]) => concat(utf8(label), new Uint8Array([0]), ...parts);

export function wipe(...bs: (Uint8Array | undefined)[]) {
  for (const b of bs) b?.fill(0);
}
