import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { Api } from './api';
import { b64, ctEqual, fromUtf8, random, unb64, utf8 } from './bytes';
import { cpaceISK, cpaceStart, scalarMultVfy } from './cpace';
import { aeadOpen, aeadSeal } from './protocol';
import { sas } from './safety';
import { sasVerseIndex } from './verse';

export interface Box {
  mailbox: string;
  nameplate: string;
  cap: string;
  side: 'A' | 'B';
  mode: 'bond' | 'link';
  exp: number;
}

export class PairError extends Error {
  constructor(public reason: 'mismatch' | 'expired' | 'protocol' | 'cancelled' | 'not_found' | 'peer') {
    super(reason);
  }
}

export interface Channel {
  sas: string[];
  /** 同心诗 couplet (line numbers), when the other device can show it too. */
  verse?: number[];
  send(obj: unknown): Promise<void>;
  recv<T = any>(): Promise<T>;
  close(): Promise<void>;
}

/** 8-digit code: 2-digit public nameplate + 6-digit secret that only the two devices know. */
export function newSecret(): string {
  const r = random(4);
  const n = ((r[0] << 24) | (r[1] << 16) | (r[2] << 8) | r[3]) >>> 0;
  return String(n % 1_000_000).padStart(6, '0');
}

export function splitCode(code: string): { nameplate: string; secret: string } {
  const digits = code.replace(/\D/g, '');
  if (digits.length !== 8) throw new PairError('protocol');
  return { nameplate: digits.slice(0, 2), secret: digits.slice(2) };
}

export const formatCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

export async function pake(api: Api, box: Box, secret: string, signal?: AbortSignal): Promise<Channel> {
  const hdr = { 'X-Nian-Cap': box.cap };
  const path = `/v1/pair/${box.mailbox}`;
  const sid = unb64(box.mailbox, 16);
  const ci = utf8(`nian/pair/v1/${box.mode}/${box.nameplate}`);
  const other = box.side === 'A' ? 'B' : 'A';
  let idx = 0;
  const queue: any[] = [];

  const post = (o: unknown) => api.req('POST', path + '/msg', { body: b64(utf8(JSON.stringify(o))) }, hdr, signal).then(() => undefined);
  const next = async (): Promise<any> => {
    while (!queue.length) {
      if (signal?.aborted) throw new PairError('cancelled');
      if (Date.now() > box.exp) throw new PairError('expired');
      let r: { items: string[] };
      try {
        r = await api.req('GET', `${path}/msg?after=${idx}`, undefined, hdr, signal);
      } catch (e: any) {
        if (e?.name === 'AbortError') throw new PairError('cancelled');
        if (e?.status === 404) throw new PairError('expired');
        if (e?.status === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        throw e;
      }
      for (const it of r.items) {
        queue.push(JSON.parse(fromUtf8(unb64(it))));
        idx++;
      }
    }
    const m = queue.shift();
    if (m.t === 'X') throw new PairError('peer');
    return m;
  };
  const close = () => api.req('DELETE', path, undefined, hdr).then(() => undefined, () => undefined);

  try {
    const st = cpaceStart(utf8(secret), ci, sid);
    await post({ t: 'Y', Y: b64(st.Y), v: 2 });
    const y = await next();
    if (y.t !== 'Y') throw new PairError('protocol');
    const Yo = unb64(y.Y, 32);
    const K = scalarMultVfy(st.y, Yo);
    st.y.fill(0);
    const [Ya, Yb] = box.side === 'A' ? [st.Y, Yo] : [Yo, st.Y];
    const isk = cpaceISK(sid, K, Ya, utf8('A'), Yb, utf8('B'));
    K.fill(0);
    const tag = (side: string) => hmac(sha256, isk, utf8('nian/pair/confirm/' + side));
    await post({ t: 'C', tag: b64(tag(box.side)) });
    const c = await next();
    if (c.t !== 'C' || !ctEqual(unb64(c.tag), tag(other))) {
      await post({ t: 'X' }).catch(() => undefined);
      throw new PairError('mismatch');
    }
    const kOut = hkdf(sha256, isk, sid, utf8('nian/pair/key/' + box.side), 32);
    const kIn = hkdf(sha256, isk, sid, utf8('nian/pair/key/' + other), 32);
    const code = sas(isk);
    const verse = Number(y.v) >= 2 ? sasVerseIndex(isk) : undefined;
    isk.fill(0);
    return {
      sas: code,
      verse,
      send: (obj) => post({ t: 'D', c: b64(aeadSeal(kOut, utf8(JSON.stringify(obj)), sid)) }),
      recv: async () => {
        const d = await next();
        if (d.t !== 'D') throw new PairError('protocol');
        return JSON.parse(fromUtf8(aeadOpen(kIn, unb64(d.c), sid)));
      },
      close: async () => {
        kOut.fill(0);
        kIn.fill(0);
        await close();
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
