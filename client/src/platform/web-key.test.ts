import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { webDataKey } from './web-key';

describe('browser wrapping key', () => {
  it('returns the same key to concurrent first opens and a later reopen', async () => {
    const [first, second] = await Promise.all([webDataKey('web-concurrent'), webDataKey('web-concurrent')]);
    expect(first).toHaveLength(32);
    expect(second).toEqual(first);
    expect(await webDataKey('web-concurrent')).toEqual(first);
  });
});
