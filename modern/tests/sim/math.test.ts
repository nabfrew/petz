import { describe, expect, test } from 'vitest';
import * as ours from '@/sim/math/petmath';
import * as x87 from '@/sim/math/x87';
import { Rng } from '@/core/random';

describe('whole-number arithmetic', () => {
  test('rounds halves away from zero and divides toward it, never to -0', () => {
    expect([2.5, -2.5, 2.4, -2.4, 0, -0.2].map(ours.xround)).toEqual([3, -3, 2, -2, 0, 0]);
    expect([ours.tdiv(-7, 2), ours.tdiv(7, -2), ours.tdiv(-1, 2)]).toEqual([-3, -3, 0]);
  });

  test('the clock goes by the session\'s frames', () => {
    expect(ours.timeGetTime({ tick: 100, session: { uptime: 17, frameMs: 50 } as never })).toBe(5017);
    expect(ours.timeGetTime({ tick: 100 })).toBe(3000);
  });

  test('is the faithful version\'s', async () => {
    const port = await import('@port/petmath.js');
    expect(ours.COS).toEqual(port.COS);
    expect(ours.SIN).toEqual(port.SIN);
    const r = new Rng(1);
    for (let i = 0; i < 20_000; i++) {
      const a = r.range(-100_000, 100_000), b = r.range(1, 3000) * (r.chance(0.5) ? 1 : -1), x = a / 7;
      expect([ours.tdiv(a, b), ours.xround(x), ours.normAngle(a), ours.s16(a), ours.s8(a), ours.atanAngle(a, b)])
        .toEqual([port.tdiv(a, b), port.xround(x), port.normAngle(a), port.s16(a), port.s8(a), port.atanAngle(a, b)].map((v) => v + 0));
    }
  });

  test('the faithful version\'s one stream has the faithful version\'s numbers', async () => {
    const { MsvcRand } = await import('@port/petmath.js'), seeds = [1, 0, 0x7fffffff, 0xffffffff];
    const draw = (stream: { rand(): number; srand(seed: number): void }): number[] => [...Array.from({ length: 1000 }, () => stream.rand()), stream.srand(-5), ...Array.from({ length: 50 }, () => stream.rand())] as number[];
    for (const seed of seeds) expect(draw(new ours.PortNumbers(seed))).toEqual(draw(new MsvcRand(seed)));
  });

  test('sines and arc tangents are the faithful version\'s but for the last bits', async () => {
    const port = await import('@port/x87.js');
    const r = new Rng(2);
    for (let i = 0; i < 500; i++) {
      const a = r.float() * 20 - 10, b = r.float() * 20 - 10;
      for (const f of ['sinMul', 'cosMul', 'atan2'] as const) expect(ours && x87[f](a, b)).toBeCloseTo(port[f](a, b), 11);
    }
  });
});
