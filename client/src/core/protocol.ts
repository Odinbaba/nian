/**
 * KNOT protocol v1 — identities, signed device rosters, signed prekeys and sealed envelopes.
 *
 *  - Identity key (IK, Ed25519) per person; pid = b64(SHA-256(IK)[:16]) — self-certifying.
 *  - Device signing key (DSK, Ed25519) per device; did = b64(SHA-256(DSK)[:16]).
 *  - The IK signs the roster (the authoritative list of a person's devices). Partners pin the IK
 *    during the CPace pairing, so the relay can never inject a device.
 *  - Each device publishes X-Wing (ML-KEM-768 + X25519) prekeys signed by its DSK: one rotating
 *    signed prekey and a pool of one-time prekeys.
 *  - Every envelope is a fresh X-Wing encapsulation -> HKDF-SHA256 -> XChaCha20-Poly1305, padded
 *    to a size bucket, and signed by the sender's DSK.
 *
 * Wire labels must match server/verify.go.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ml_kem768_x25519 as XWing } from '@noble/post-quantum/hybrid.js';
import { b64, concat, fromUtf8, labeled, random, readU32be, u32be, unb64, utf8 } from './bytes';

export const CTX = {
  roster: 'nian/roster/v1',
  auth: 'nian/auth/v1',
  spk: 'nian/spk/v1',
  otk: 'nian/otk/v1',
  env: 'nian/env/v1',
  msg: 'nian/msg/v1',
} as const;

export const XWING_PUB = 1216;
export const XWING_CT = 1120;
const MAGIC = utf8('N1');
const HEADER_LEN = 2 + 1 + 16 + 16 + 4 + XWING_CT + 24;

export const idFor = (pub: Uint8Array) => b64(sha256(pub).subarray(0, 16));

export interface KeyPair {
  priv: Uint8Array;
  pub: Uint8Array;
}

export function newSigningKey(): KeyPair {
  const priv = ed25519.utils.randomSecretKey();
  return { priv, pub: ed25519.getPublicKey(priv) };
}

export const sign = (priv: Uint8Array, msg: Uint8Array) => ed25519.sign(msg, priv);
export function verify(pub: Uint8Array, msg: Uint8Array, sig: Uint8Array): boolean {
  try {
    return ed25519.verify(sig, msg, pub);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- rosters

export interface RosterDevice {
  id: string;
  dsk: string;
  at: number;
}
export interface RosterBody {
  v: 1;
  pid: string;
  ik: string;
  ver: number;
  ts: number;
  devices: RosterDevice[];
}
export interface SignedRoster {
  body: string;
  sig: string;
}

export function signRoster(ik: KeyPair, ver: number, devices: RosterDevice[]): SignedRoster {
  const body: RosterBody = { v: 1, pid: idFor(ik.pub), ik: b64(ik.pub), ver, ts: Date.now(), devices };
  const raw = utf8(JSON.stringify(body));
  return { body: b64(raw), sig: b64(sign(ik.priv, labeled(CTX.roster, raw))) };
}

/** Verifies a roster. If `pinnedIk` is given the roster must be signed by exactly that key. */
export function verifyRoster(sr: SignedRoster, pinnedIk?: string): RosterBody {
  const raw = unb64(sr.body);
  const body = JSON.parse(fromUtf8(raw)) as RosterBody;
  const ik = unb64(body.ik, 32);
  if (body.v !== 1 || idFor(ik) !== body.pid) throw new Error('roster: bad identity');
  if (pinnedIk && pinnedIk !== body.ik) throw new Error('roster: identity key changed');
  if (!verify(ik, labeled(CTX.roster, raw), unb64(sr.sig, 64))) throw new Error('roster: bad signature');
  const seen = new Set<string>();
  for (const d of body.devices) {
    if (idFor(unb64(d.dsk, 32)) !== d.id || seen.has(d.id)) throw new Error('roster: bad device');
    seen.add(d.id);
  }
  return body;
}

// ---------------------------------------------------------------- prekeys

export interface PublicPrekey {
  id: number;
  pub: string;
  sig: string;
}
export interface PrivatePrekey {
  id: number;
  kind: 'spk' | 'otk';
  priv: string; // X-Wing seed (32 bytes), b64
  created: number;
}

export function newPrekey(dsk: KeyPair, kind: 'spk' | 'otk', id: number) {
  const { publicKey, secretKey } = XWing.keygen();
  const pub: PublicPrekey = {
    id,
    pub: b64(publicKey),
    sig: b64(sign(dsk.priv, labeled(CTX[kind], u32be(id), publicKey))),
  };
  const priv: PrivatePrekey = { id, kind, priv: b64(secretKey), created: Date.now() };
  return { pub, priv };
}

export function verifyPrekey(dskPub: Uint8Array, kind: 'spk' | 'otk', k: PublicPrekey): Uint8Array {
  const pub = unb64(k.pub, XWING_PUB);
  if (!verify(dskPub, labeled(CTX[kind], u32be(k.id), pub), unb64(k.sig, 64))) throw new Error('prekey: bad signature');
  return pub;
}

// ---------------------------------------------------------------- padding

const BUCKETS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
export function pad(data: Uint8Array): Uint8Array {
  const need = data.length + 4;
  const size = BUCKETS.find((b) => b >= need) ?? Math.ceil(need / 65536) * 65536;
  const out = new Uint8Array(size);
  out.set(u32be(data.length));
  out.set(data, 4);
  return out;
}
export function unpad(p: Uint8Array): Uint8Array {
  const n = readU32be(p);
  if (n > p.length - 4) throw new Error('pad: bad length');
  return p.subarray(4, 4 + n);
}

// ---------------------------------------------------------------- envelopes

export interface EnvelopeHeader {
  otk: boolean;
  sender: string;
  recipient: string;
  kid: number;
}

export function sealEnvelope(opts: {
  senderDid: string;
  dsk: KeyPair;
  recipientDid: string;
  prekey: { id: number; pub: Uint8Array; otk: boolean };
  plaintext: Uint8Array;
}): Uint8Array {
  const { cipherText, sharedSecret } = XWing.encapsulate(opts.prekey.pub);
  const nonce = random(24);
  const header = concat(
    MAGIC,
    new Uint8Array([opts.prekey.otk ? 1 : 0]),
    unb64(opts.senderDid, 16),
    unb64(opts.recipientDid, 16),
    u32be(opts.prekey.id),
    cipherText,
    nonce,
  );
  const key = hkdf(sha256, sharedSecret, sha256(header), utf8(CTX.msg), 32);
  const ct = xchacha20poly1305(key, nonce, header).encrypt(pad(opts.plaintext));
  key.fill(0);
  sharedSecret.fill(0);
  const body = concat(header, ct);
  return concat(body, sign(opts.dsk.priv, labeled(CTX.env, body)));
}

export function parseHeader(env: Uint8Array): EnvelopeHeader {
  if (env.length < HEADER_LEN + 16 + 64 || env[0] !== MAGIC[0] || env[1] !== MAGIC[1]) throw new Error('envelope: malformed');
  return {
    otk: env[2] === 1,
    sender: b64(env.subarray(3, 19)),
    recipient: b64(env.subarray(19, 35)),
    kid: readU32be(env, 35),
  };
}

/** Verifies the sender signature, then decapsulates and decrypts. */
export function openEnvelope(env: Uint8Array, senderDsk: Uint8Array, prekeySeed: Uint8Array): Uint8Array {
  const body = env.subarray(0, env.length - 64);
  if (!verify(senderDsk, labeled(CTX.env, body), env.subarray(env.length - 64))) throw new Error('envelope: bad signature');
  const header = body.subarray(0, HEADER_LEN);
  const kemCt = header.subarray(39, 39 + XWING_CT);
  const nonce = header.subarray(39 + XWING_CT);
  const ss = XWing.decapsulate(kemCt, prekeySeed);
  const key = hkdf(sha256, ss, sha256(header), utf8(CTX.msg), 32);
  try {
    return unpad(xchacha20poly1305(key, nonce, header).decrypt(body.subarray(HEADER_LEN)));
  } finally {
    key.fill(0);
    ss.fill(0);
  }
}

// ---------------------------------------------------------------- symmetric helpers

export function aeadSeal(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Uint8Array {
  const nonce = random(24);
  return concat(nonce, xchacha20poly1305(key, nonce, aad).encrypt(plaintext));
}
export function aeadOpen(key: Uint8Array, sealed: Uint8Array, aad?: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, sealed.subarray(0, 24), aad).decrypt(sealed.subarray(24));
}

export const authMessage = (nonce: Uint8Array, did: string) => labeled(CTX.auth, nonce, unb64(did, 16));
