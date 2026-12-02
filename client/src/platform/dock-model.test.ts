import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { DockQueue, hitSurface, validRegions } = createRequire(import.meta.url)('../../electron/dock-model.cjs');

describe('native companion state', () => {
  it('receives the click on the correct surface on a scaled, negative-coordinate monitor', () => {
    const bounds = { x: -980, y: 260, width: 400, height: 620 };
    const regions = validRegions([
      { surface: 'orb', x: 342, y: 554, w: 60, h: 60 },
      { surface: 'card', x: 60, y: 415, w: 340, h: 117 },
      { surface: 'panel', x: 0, y: 0, w: NaN, h: 1 },
    ]);
    expect(hitSurface(regions, bounds, { x: -620, y: 825 })).toBe('orb');
    expect(hitSurface(regions, bounds, { x: -700, y: 698 })).toBe('card');
    expect(hitSurface(regions, bounds, { x: -700, y: 803 })).toBeNull();
    expect(hitSurface(regions, bounds, { x: -579, y: 825 })).toBeNull();
  });

  it('deduplicates, keeps the active card through bursts, and expires even without renderer input', () => {
    const queue = new DockQueue();
    expect(queue.push({ key: 'active', kind: 'thought' }, 100)).toBe(true);
    expect(queue.push({ key: 'active', kind: 'thought' }, 5000)).toBe(false);
    for (let i = 0; i < 9; i++) queue.push({ key: `${i}`, kind: 'reminder' }, 200 + i);
    expect(queue.cards.map((card: { key: string }) => card.key)).toEqual(['active', '4', '5', '6', '7', '8']);
    queue.expire(45_100);
    expect(queue.first?.key).toBe('4');
    expect(queue.remove('active')).toBe(false);
    expect(queue.first?.key).toBe('4');
    queue.expire(200_000);
    expect(queue.first).toBeUndefined();
  });
});
