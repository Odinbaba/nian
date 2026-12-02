import { describe, expect, it } from 'vitest';
import { b64, fromUtf8, unb64, utf8 } from './bytes';
import { idFor, newPrekey, newSigningKey, openEnvelope, parseHeader, sealEnvelope, signRoster, verifyPrekey, verifyRoster } from './protocol';

describe('KNOT protocol', () => {
  const ik = newSigningKey();
  const dskA = newSigningKey();
  const dskB = newSigningKey();
  const didA = idFor(dskA.pub);
  const didB = idFor(dskB.pub);

  it('rosters are self-certifying and pinned', () => {
    const sr = signRoster(ik, 1, [{ id: didA, dsk: b64(dskA.pub), at: 1 }]);
    const body = verifyRoster(sr, b64(ik.pub));
    expect(body.pid).toBe(idFor(ik.pub));
    const other = newSigningKey();
    expect(() => verifyRoster(signRoster(other, 2, []), b64(ik.pub))).toThrow(/identity key changed/);
    const tampered = { ...sr, body: b64(utf8(fromUtf8(unb64(sr.body)).replace('"ver":1', '"ver":9'))) };
    expect(() => verifyRoster(tampered)).toThrow(/signature/);
  });

  it('seals and opens hybrid PQ envelopes', () => {
    const { pub, priv } = newPrekey(dskB, 'otk', 42);
    const pk = verifyPrekey(dskB.pub, 'otk', pub);
    const env = sealEnvelope({ senderDid: didA, dsk: dskA, recipientDid: didB, prekey: { id: 42, pub: pk, otk: true }, plaintext: utf8('想你了') });
    expect(env.length).toBe(2 + 1 + 32 + 4 + 1120 + 24 + 256 + 16 + 64);
    const h = parseHeader(env);
    expect(h).toEqual({ otk: true, sender: didA, recipient: didB, kid: 42 });
    expect(fromUtf8(openEnvelope(env, dskA.pub, unb64(priv.priv)))).toBe('想你了');
    // Any bit flip is caught by the signature.
    const bad = env.slice();
    bad[100] ^= 1;
    expect(() => openEnvelope(bad, dskA.pub, unb64(priv.priv))).toThrow();
    // Wrong sender key is rejected.
    expect(() => openEnvelope(env, dskB.pub, unb64(priv.priv))).toThrow(/signature/);
  });

  it('rejects forged prekeys', () => {
    const { pub } = newPrekey(dskB, 'spk', 1);
    expect(() => verifyPrekey(dskA.pub, 'spk', pub)).toThrow();
    expect(() => verifyPrekey(dskB.pub, 'otk', pub)).toThrow();
  });
});
