// Can the comparison be trusted? Its false alarms on made-up sessions, where thousands of
// comparisons cost nothing; then on real ones, the faithful version against itself and against a changed port.
import { describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import type { Pace } from '@/core/pace';
import type { RunReport } from '@play/run';
import { compare, compareRuns, FAMILIES, measure, type Measures, type Observation } from '@play/compare';
import { FOR_RELEASE, haveData } from '../helpers/port';

// Sessions like the game's: many measures, mostly rare (often 0), skewed and tied to each other
// through the pet's character.
function madeUp(rng: Rng, shift = 0): Observation {
  const m = Object.fromEntries(FAMILIES.map((f) => [f, new Map<string, number>()])) as Measures;
  const character = rng.float();
  for (const f of ['goals chosen', 'actions'] as const) {
    for (let k = 0; k < 30; k++) {
      const often = (k % 5) + 0.3, u = rng.float();
      const v = u < 0.4 / often ? 0 : Math.round(-Math.log(1 - rng.float()) * often * (0.5 + character) * 4);
      m[f].set(`m${k}`, v + (k === 4 && f === 'actions' ? shift : 0));
    }
  }
  return { stratum: 's', measures: m };
}

describe('the comparison', () => {
  test('calls two sets of the same kind different as often as its level says', () => {
    const rng = new Rng(5), level = 0.1, trials = 400;
    let alarms = 0;
    for (let i = 0; i < trials; i++) {
      const set = (): Observation[] => Array.from({ length: 8 }, () => madeUp(rng));
      if (compare(set(), set(), { level, shuffles: 199, seed: i }).different) alarms++;
    }
    // 40 expected; three standard deviations (18) either way
    expect(alarms).toBeGreaterThan(22);
    expect(alarms).toBeLessThan(58);
  });

  test('finds the one measure that changed among many, and says which', () => {
    const rng = new Rng(6);
    const c = compare(Array.from({ length: 12 }, () => madeUp(rng)), Array.from({ length: 12 }, () => madeUp(rng, 40)));
    expect(c.different).toBe(true);
    expect(c.differences.filter((d) => d.p <= c.level).map((d) => d.measure)).toEqual(['m4']);
    expect(c.differences[0]!.detectable).toBeLessThan(40);
  });

  test('refuses sets that cannot tell anything', () => {
    const rng = new Rng(7), some = (n: number): Observation[] => Array.from({ length: n }, () => madeUp(rng));
    expect(() => compare(some(3), some(3))).toThrow(/too few/);
    expect(() => compare(some(8), some(8).map((o) => ({ ...o, stratum: 't' })))).toThrow(/only in one/);
  });

  test('refuses to mix the paces of 4.0 and 4.2, and knows that 4.0 is the default', () => {
    const run = (seed: number, pace?: Pace): RunReport => ({ spec: { seed, frames: 10, pets: [], ...(pace ? { pace } : {}) }, frames: 10, advanced: 10,
      pets: [], sounds: { bell: seed % 3 }, script: { status: 'done', steps: [] }, error: null }) as unknown as RunReport;
    const some = (from: number, pace?: Pace): RunReport[] => Array.from({ length: 8 }, (_, i) => run(from + i, pace));
    expect(() => compareRuns(some(1), some(11, '4.2'))).toThrow(/different paces \(4\.0 and 4\.2\)/);
    expect(() => compareRuns([...some(1), run(9, '4.2')], [...some(11), run(19, '4.2')])).toThrow(/different paces/);
    expect(compareRuns(some(1), some(11, '4.0')).sessions).toEqual([8, 8]);
    // the same count over the same frames is a slower rate when the frames are longer
    expect(measure(run(1)).sounds.get('bell')! / measure(run(1, '4.2')).sounds.get('bell')!).toBeCloseTo(50 / 30);
  });
});

describe.skipIf(!FOR_RELEASE || !haveData)('the comparison on real sessions', () => {
  // Small, to be quick: this size sees a changed need, but often misses a goal that is gone.
  // What it takes to see how much: scripts/play-sanity.mjs.
  test('the faithful version is like itself, and a port whose pets get hungry faster is not', async () => {
    const { bundle } = await import('../support/bundle.mjs');
    const { runMany } = await import('@play/pool');
    // The faithful version's engine alone, which stays the same: this is about the comparison. On ours, every change
    // of the engine plays other sessions, and one set in a hundred would be a false alarm.
    const engine = process.env.PETZ_ENGINE;
    process.env.PETZ_ENGINE = 'port';
    const built = await bundle({ port: 'tests/play/runner/worker-main.ts', perturbed: 'tests/play/perturbed-worker.ts' })
      .finally(() => { if (engine === undefined) delete process.env.PETZ_ENGINE; else process.env.PETZ_ENGINE = engine; });
    try {
      process.env.PETZ_PERTURB = 'hungrier';
      const reports = async (from: number, file: string) => (await runMany(Array.from({ length: 8 }, (_, i) => ({ seed: from + i, pets: [{ breed: 'Calico' }], frames: 2000 })), file)).map((d) => d.report);
      const a = await reports(1, built.files.port!), b = await reports(101, built.files.port!), changed = await reports(201, built.files.perturbed!);
      expect(a[0]!.engine.name).toBe('faithful');
      // level 0.01: at 0.05, one harmless change of the engine in twenty would fail this
      expect(compareRuns(a, b, { level: 0.01 }).different).toBe(false);
      const c = compareRuns([...a, ...b], changed, { level: 0.01 });
      expect(c.different).toBe(true);
      expect(c.differences.filter((d) => d.p <= c.level).map((d) => d.measure)).toContain('Calico: fullness, part 4');
      expect(() => compareRuns(a, a)).toThrow(/there twice/);
    } finally {
      built.remove();
    }
  }, 300_000);   // half a minute, but several on a busy machine
});
