import { describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { Fudger, minDiffAngle } from '@/sim/body/fudger';
import { Channel, channelsOf, newFudgers, stepFudgers } from '@/sim/body/fudgers';
import { freshBodyState } from '@/sim/body/body-state';

const run = (f: Fudger, steps: number, input = 0): number[] => { const out = []; for (let i = 0, v = input; i < steps; i++) out.push(v = f.feed(v)); return out; };

describe('a fudger', () => {
  test('gathers speed, brakes and stops on its target', () => {
    const f = new Fudger('size', 0);
    f.setDefaultAimRate(1000, 3, 90, 0);
    f.setAimTarget(60);
    const way = run(f, 40), steps = way.map((v, i) => v - (way[i - 1] ?? 0));
    expect(way.at(-1)).toBe(60);
    expect(steps[0]).toBeLessThan(steps[2]!);
    expect(Math.max(...steps)).toBeLessThanOrEqual(10);
    f.reset();
    expect(run(f, 40, 60).at(-1)).toBe(0);
  });

  test('turns an angle the shorter way, a neck never through the back, and keeps to its limits', () => {
    expect([minDiffAngle(120, -120), minDiffAngle(-120, 120), minDiffAngle(0, 128)]).toEqual([16, -16, 128]);
    const turn = (kind: 'angle' | 'neck'): number[] => { const f = new Fudger(kind, 0); f.setDefaultAimRate(1000, 3, 90, 0); f.setAimTarget(-120); return run(f, 80, 120); };
    expect(turn('angle').some((v) => Math.abs(v) < 100)).toBe(false);
    expect(turn('neck').some((v) => Math.abs(v) < 5)).toBe(true);
    const f = new Fudger('size', 0);
    f.setDefaultAimRate(1000, 3, 90, 0); f.setUpperLim(25); f.setAimTarget(60);
    expect(run(f, 30).at(-1)).toBe(25);
  });

  test('goes at once, drifts, lines up in a number of steps, and swings to rest', () => {
    const f = new Fudger('angle', null);
    f.setFudgerNow(33);
    expect(run(f, 3)).toEqual([33, 33, 33]);
    f.setDriftTarget(-4);
    expect(run(f, 3, 33)).toEqual([29, 25, 21]);
    f.setupAlign(0); f.alignOverStepsGo(7);
    expect(run(f, 9, 21).slice(-3)).toEqual([0, 0, 0]);
    f.setSwingTarget(0, 60); f.setSwingTarget(50, 60);
    const swing: number[] = [];
    for (let i = 0, v = 0; i < 200; i++) { swing.push(v = f.feed(v)); f.setSwingTarget(50, 60); }
    expect(Math.max(...swing)).toBeGreaterThan(10);
    expect(Math.min(...swing)).toBeLessThan(0);
    expect(Math.abs(swing.at(-1)!)).toBeLessThan(3);
  });

  test('does what the faithful version\'s does, whatever it is told', async () => {
    const port = await import('@port/fudger.js');
    const r = new Rng(3), kinds = ['size', 'angle', 'neck'] as const;
    for (let k = 0; k < 1500; k++) {
      const mode = r.range(0, 2), a = new Fudger(kinds[mode], 0), b = new port.Fudger();
      b.initFudger('', mode); b.defTarget = 0;
      const rate = [r.range(100, 6000), r.range(1, 4), 90, r.range(0, 4)] as const;
      for (const f of [a, b]) { f.setDefaultAimRate(...rate); f.setLowerLim(-90); f.setUpperLim(90); f.reset(); }
      let v = r.range(-128, 128);
      const log: string[] = [];
      for (let i = 0; i < 60; i++) {
        if (r.chance(0.12)) {
          const x = r.range(-150, 150), n = r.range(1, 12), what = r.range(0, 8);
          log.push(`${i}: ${what} ${x} ${n}`);
          for (const f of [a, b]) {
            if (what === 0) f.setFudgerNow(x);
            else if (what === 1) { f.setupAlign(x); f.alignOverStepsGo(n); } else if (what === 2) f.setDriftTarget(n - 6);
            else if (what === 3) f.reset();
            else if (what === 4) f.setAimRate(n * 300);
            else if (what === 5) f.aimOff = n % 2;
            else if (what === 6) { if (f === a) a.setSwingTarget(x, n * 10); else b.setSwingTarget(x, 0, n * 10, 0.2); }
            else if (what === 7) { if (f === a) a.decayToTarget(x, n); else b.decayToTarget(0, x, n); } else f.setAimTarget(x);
          }
        }
        // the movement itself moves the number now and then
        if (r.chance(0.1)) v += r.range(-5, 5);
        const is = a.feed(v), was = b.feed(v);
        if (is !== was) throw new Error(`kind ${mode}, rate ${rate}, step ${i}: ${is}, the faithful version's ${was}; ${log.join('; ')}`);
        v = is;
      }
    }
  });
});

describe('the fudgers of a body', () => {
  test('a script names one or several', () => {
    expect([channelsOf(3), channelsOf(59), channelsOf(62), channelsOf(-1)]).toEqual([[3], [Channel.RightLid, Channel.LeftLid], [], []]);
  });

  test('are set up as the faithful version\'s, and move the same numbers of the same bodies', async () => {
    const port = await import('@port/fudger.js'), r = new Rng(4);
    for (const [mode, kind] of (['pet', 'mouse', 'toy'] as const).entries()) {
      const a = newFudgers(), b = port.makeFudgers('script'), x = freshBodyState(), y = freshBodyState();
      expect(a.length).toBe(b.length);
      for (const [i, f] of a.entries()) {
        expect([f.target, f.aimOff, f.state === 'aim', f.low, f.high], `${i}`).toEqual([b[i].target, b[i].aimOff, b[i].state === 2, b[i].lo < -1e9 ? -Infinity : b[i].lo, b[i].hi > 1e9 ? Infinity : b[i].hi]);
      }
      for (let i = 0; i < 300; i++) {
        if (r.chance(0.3)) { const k = r.pick([...a.keys()].filter((n) => (b[n].defTarget === 0 || n === 6 || n === 7))), t = r.range(-90, 90); a[k]!.setAimTarget(t); b[k].setAimTarget(t); }
        stepFudgers(kind, [80, 110], a, x);
        port.updateFudgers({ mode, linez118fc: 80, linez11900: 110, morph: Array(15).fill(-1) }, b, y);
        expect(x).toEqual(y);
      }
    }
  });
});
