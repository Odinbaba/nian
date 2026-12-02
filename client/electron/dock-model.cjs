'use strict';

const SURFACES = ['orb', 'card', 'panel'];
const MAX_CARDS = 6;
const MAX_AGE = 45_000;
const MAX_REMINDER_AGE = 180_000;

function hitSurface(regions, bounds, point) {
  const x = point.x - bounds.x;
  const y = point.y - bounds.y;
  if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) return null;
  return regions.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)?.surface ?? null;
}

function validRegions(regions) {
  if (!Array.isArray(regions)) return [];
  return SURFACES.flatMap(surface => {
    const r = regions.find(r => r?.surface === surface);
    if (!r || ![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0) return [];
    return [{ surface, x: r.x, y: r.y, w: r.w, h: r.h }];
  });
}

class DockQueue {
  #items = [];
  get cards() { return this.#items.map(item => item.alert); }
  get first() { return this.#items[0]?.alert; }
  get deadline() { return this.#items.length ? Math.min(...this.#items.map(item => item.until)) : undefined; }

  push(alert, now = Date.now()) {
    if (this.#items.some(item => item.alert.key === alert.key)) return false;
    const until = now + (alert.kind === 'reminder' ? MAX_REMINDER_AGE : MAX_AGE);
    // Do not replace a card someone is already clicking, even during a burst.
    if (this.#items.length >= MAX_CARDS) this.#items.splice(1, 1);
    this.#items.push({ alert, until });
    return true;
  }

  remove(key) {
    const prev = this.#items.length;
    this.#items = this.#items.filter(item => item.alert.key !== key);
    return prev !== this.#items.length;
  }

  expire(now = Date.now()) {
    const prev = this.#items.length;
    this.#items = this.#items.filter(item => item.until > now);
    return prev !== this.#items.length;
  }

  clear() {
    this.#items = [];
  }
}

module.exports = { DockQueue, hitSurface, validRegions };
