/**
 * CPace balanced PAKE over ristretto255 / SHA-512, following draft-irtf-cfrg-cpace
 * (CFRG-selected). Verified against the draft's Appendix B.3 test vectors in cpace.test.ts.
 *
 * Only the 6-digit secret part of a pairing code is used as PRS; it never reaches the server.
 */
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { concat, lvCat, random, utf8 } from './bytes';

const DSI = utf8('CPaceRistretto255');
const DSI_ISK = utf8('CPaceRistretto255_ISK');
const S_IN_BYTES = 128;
const Point = ristretto255.Point;
const ORDER = Point.Fn.ORDER;

export function generatorString(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array): Uint8Array {
  const zpad = Math.max(0, S_IN_BYTES - 1 - lvLen(prs) - lvLen(DSI));
  return lvCat(DSI, prs, new Uint8Array(zpad), ci, sid);
}
const lvLen = (b: Uint8Array) => b.length + (b.length < 128 ? 1 : 2);

export function calculateGenerator(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array) {
  return ristretto255_hasher.deriveToCurve!(sha512(generatorString(prs, ci, sid)));
}

function scalarFromLE(b: Uint8Array): bigint {
  let n = 0n;
  for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]);
  return n % ORDER;
}

export function sampleScalar(): Uint8Array {
  // 64 uniform bytes reduced mod L: negligible bias.
  for (;;) {
    const s = scalarFromLE(random(64));
    if (s !== 0n) {
      const out = new Uint8Array(32);
      let x = s;
      for (let i = 0; i < 32; i++) {
        out[i] = Number(x & 0xffn);
        x >>= 8n;
      }
      return out;
    }
  }
}

export interface CPaceState {
  y: Uint8Array;
  Y: Uint8Array;
}

export function cpaceStart(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array, y = sampleScalar()): CPaceState {
  const g = calculateGenerator(prs, ci, sid);
  return { y, Y: g.multiply(scalarFromLE(y)).toBytes() };
}

/** scalar_mult_vfy: abort on invalid encodings or the identity element. */
export function scalarMultVfy(y: Uint8Array, X: Uint8Array): Uint8Array {
  const P = Point.fromBytes(X);
  const K = P.multiply(scalarFromLE(y));
  if (K.equals(Point.ZERO)) throw new Error('CPace: identity point');
  return K.toBytes();
}

/** Initiator/responder ISK: H(lv_cat(DSI_ISK, sid, K) || lv_cat(Ya, ADa) || lv_cat(Yb, ADb)). */
export function cpaceISK(sid: Uint8Array, K: Uint8Array, Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array) {
  return sha512(concat(lvCat(DSI_ISK, sid, K), lvCat(Ya, ADa), lvCat(Yb, ADb)));
}
