import { describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';

// Internal state (1, 2, 3, 4): the published xoshiro128** reference outputs.
test('xoshiro128** reference vector', () => {
  const r = Rng.restore(0, [1, 2, 3, 4]);
  expect(Array.from({ length: 6 }, () => r.next())).toEqual([11520, 0, 5927040, 70819200, 2031721883, 1637235492]);
});

test('a seed always gives the same stream', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  // splitmix32 seeding, computed independently in Python
  expect([a.next(), a.next(), a.next(), a.next()]).toEqual([2014437610, 2536506388, 439704051, 682445763]);
  for (let i = 0; i < 4; i++) b.next();
  expect(b.next()).toBe(a.next());
});

describe('fork', () => {
  test('depends on the parent seed and the label only, not on draws', () => {
    const p = new Rng(7);
    const before = p.fork('brain').next();
    for (let i = 0; i < 1000; i++) p.next();
    expect(p.fork('brain').next()).toBe(before);
  });

  test('different labels and seeds give different streams', () => {
    const p = new Rng(7);
    expect(p.fork('brain').next()).not.toBe(p.fork('toys').next());
    expect(new Rng(8).fork('brain').next()).not.toBe(p.fork('brain').next());
  });
});

test('state / restore continues a stream exactly', () => {
  const r = new Rng(99);
  for (let i = 0; i < 10; i++) r.next();
  const s = Rng.restore(r.seed, r.state());
  for (let i = 0; i < 100; i++) expect(s.next()).toBe(r.next());
});

describe('helpers', () => {
  test('int stays in range and covers it evenly', () => {
    const r = new Rng(1);
    const n = 6, draws = 60_000;
    const counts = new Array(n).fill(0);
    for (let i = 0; i < draws; i++) counts[r.int(n)]++;
    for (const c of counts) expect(Math.abs(c - draws / n)).toBeLessThan(draws / n * 0.05);
  });

  test('range includes both ends', () => {
    const r = new Rng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(r.range(-2, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  test('float in [0, 1), chance near its probability', () => {
    const r = new Rng(5);
    let hits = 0;
    for (let i = 0; i < 20_000; i++) {
      const f = r.float();
      expect(f >= 0 && f < 1).toBe(true);
      if (r.chance(0.25)) hits++;
    }
    expect(Math.abs(hits / 20_000 - 0.25)).toBeLessThan(0.02);
  });

  test('bad arguments throw', () => {
    const r = new Rng(1);
    expect(() => r.int(0)).toThrow(RangeError);
    expect(() => r.int(2.5)).toThrow(RangeError);
    expect(() => r.pick([])).toThrow(RangeError);
  });

  test('freshSeed gives a 32-bit unsigned integer', () => {
    const s = Rng.freshSeed();
    expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true);
  });
});
