import { describe, expect, it } from 'vitest';
import { hex, unhex, utf8 } from './bytes';
import { calculateGenerator, cpaceISK, cpaceStart, generatorString, scalarMultVfy } from './cpace';

// draft-irtf-cfrg-cpace-18, Appendix B.3 (ristretto255 + SHA-512)
const PRS = utf8('Password');
const CI = unhex('6f630b425f726573706f6e6465720b415f696e69746961746f72');
const sid = unhex('7e4b4791d6a8ef019b936c79fb7f2c57');
const ya = unhex('da3d23700a9e5699258aef94dc060dfda5ebb61f02a5ea77fad53f4ff0976d08');
const yb = unhex('d2316b454718c35362d83d69df6320f38578ed5984651435e2949762d900b80d');

describe('CPace (CFRG test vectors)', () => {
  it('generator string and generator', () => {
    const gs = generatorString(PRS, CI, sid);
    expect(gs.length).toBe(172);
    expect(hex(calculateGenerator(PRS, CI, sid).toBytes())).toBe('a6fc82c3b8968fbb2e06fee81ca858586dea50d248f0c7ca6a18b0902a30b36b');
  });
  it('messages, K and ISK', () => {
    const A = cpaceStart(PRS, CI, sid, ya);
    const B = cpaceStart(PRS, CI, sid, yb);
    expect(hex(A.Y)).toBe('d40fb265a7abeaee7939d91a585fe59f7053f982c296ec413c624c669308f87a');
    expect(hex(B.Y)).toBe('08bcf6e9777a9c313a3db6daa510f2d398403319c2341bd506a92e672eb7e307');
    const Ka = scalarMultVfy(ya, B.Y);
    const Kb = scalarMultVfy(yb, A.Y);
    expect(hex(Ka)).toBe('e22b1ef7788f661478f3cddd4c600774fc0f41e6b711569190ff88fa0e607e09');
    expect(hex(Kb)).toBe(hex(Ka));
    const isk = cpaceISK(sid, Ka, A.Y, utf8('ADa'), B.Y, utf8('ADb'));
    expect(hex(isk)).toBe(
      '4c5469a16b2364c4b944ebc1a79e51d1674ad47db26e8718154f59faebfaa52d8346f30aa58377117eb20d527f2cbc5c76381f7fd372e89df8239f87f2e02ed1',
    );
  });
  it('wrong password yields different keys', () => {
    const A = cpaceStart(PRS, CI, sid);
    const B = cpaceStart(utf8('Passw0rd'), CI, sid);
    const isk1 = cpaceISK(sid, scalarMultVfy(A.y, B.Y), A.Y, utf8('A'), B.Y, utf8('B'));
    const isk2 = cpaceISK(sid, scalarMultVfy(B.y, A.Y), A.Y, utf8('A'), B.Y, utf8('B'));
    expect(hex(isk1)).not.toBe(hex(isk2));
  });
});
