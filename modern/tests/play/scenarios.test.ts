// Behaviour the runner must be able to show on the faithful version, with explicit outcomes; and that a
// session is fully decided by its spec.
import { describe, expect, test } from 'vitest';
import type { EngineAdapter } from '@play/adapter';
import type { RunReport, RunSpec } from '@play/run';
import { haveData } from '../helpers/port';

// the engine is only imported when it is there
let adapter: Promise<EngineAdapter> | null = null;
const port = (): Promise<EngineAdapter> => (adapter ??= import('@play/port-adapter').then((m) => m.portAdapter()));

async function play(spec: RunSpec): Promise<RunReport> {
  const { runSession } = await import('@play/run');
  const { report } = await runSession(await port(), spec);
  expect(report.error).toBeNull();
  expect(report.script.status).toBe('done');
  return report;
}

describe.skipIf(!haveData)('headless sessions', () => {
  test('the same spec gives the same report, whatever ran in between', async () => {
    const spec: RunSpec = { seed: 7, pets: [{ breed: 'Calico' }, { breed: 'Labrador' }], frames: 400, sampleEvery: 50 };
    const first = await play(spec);
    const other = await play({ ...spec, seed: 8 });
    expect(await play(spec)).toEqual(first);
    expect(other.pets).not.toEqual(first.pets);
    expect(first.pets.map((p) => [p.name, p.breed, p.species]).sort()).toEqual([['Pet1', 'Calico', 'cat'], ['Pet2', 'Labrador', 'dog']]);
  });

  test('a hungry pet eats from a bowl of food; a full one does not', async () => {
    const at = (fullness: number, more: Pick<RunSpec, 'frames' | 'script' | 'endsWithScript'>): Promise<RunReport> => play({ seed: 2, pets: [{ breed: 'Calico', needs: { fullness } }],
      toys: [{ toy: 'Green Cat Food Bowl', at: [400, 650] }], ...more });
    // (some come to it at once, some only when they have done other things)
    const hungry = (await at(5, { frames: 6000, endsWithScript: true, script: [{ until: { need: 'fullness', above: 50 }, within: 6000 }] })).pets[0]!;
    const full = (await at(100, { frames: 1500 })).pets[0]!;
    expect(hungry.goals.Eat!.chosen).toBeGreaterThan(0);
    expect(hungry.states.eatDrinkFromBowl!.frames).toBeGreaterThan(100);
    expect(full.goals.Eat).toBeUndefined();
    expect(full.needs.fullness.at(-1)!).toBeLessThanOrEqual(100);
  }, 180_000);

  test('the right button picks a pet up and lets it down again', async () => {
    const r = await play({ seed: 1, pets: [{ breed: 'Labrador' }], frames: 400, script: [
      { until: { inPlay: true } },
      { wait: 60, do: { move: { on: 'Pet1' } } },
      { wait: 1, do: { press: { on: 'Pet1' }, button: 'right' } },
      { until: { state: 'held' }, within: 10 },
      { wait: 20, do: { move: [500, 300] } },
      { wait: 20, do: { release: [500, 300], button: 'right' } },
      { until: { state: 'dropped' }, within: 20 },
    ] });
    expect(r.pets[0]!.states.held!.frames).toBeGreaterThanOrEqual(40);
  });

  test('the Go To menu changes the area, and the pet comes along', async () => {
    const r = await play({ seed: 1, pets: [{ breed: 'Labrador' }], frames: 700, script: [
      { at: 300, do: { command: 11011 } },
      { until: { area: 'Kitchen', inPlay: true }, within: 200 },
    ] });
    expect(r.areas.map((a) => a.area)).toEqual(['Family Room', 'Kitchen']);
    // one pet, not a second one in the second area; its file is written when the game is left
    expect(r.pets).toHaveLength(1);
    expect(r.saved.map((s) => s.name)).toContain('Pet1');
  });

  // The engine's brain sees what drawing does to the animations, so leaving out the picture must
  // leave out nothing else (port-adapter.ts, withoutPixels). Lines are drawn with random numbers;
  // here they are given back after each drawing, and then the two must be the same to the last bit.
  test('a session without the picture is the same game as one with it', async () => {
    const { Oberon } = await import('@engine/oberon.js');
    const create = Oberon.create;
    const spec: RunSpec = { seed: 3, pets: [{ breed: 'Calico', needs: { fullness: 10 } }, { breed: 'Labrador' }], frames: 400, sampleEvery: 50,
      toys: [{ toy: 'Green Cat Food Bowl', at: [400, 650] }], script: [{ at: 250, do: { command: 11011 } }] };
    const plain = await play(spec);
    try {
      Oberon.create = async function (...args: unknown[]) {
        const ob = await create.apply(this, args), draw = ob.xstage.drawSprites;
        ob.xstage.drawSprites = function (...a: unknown[]) {
          const s = ob.rng.s, r = draw.apply(this, a);
          ob.rng.s = s;
          return r;
        };
        return ob;
      };
      const drawn = await play({ ...spec, draw: true });
      expect({ ...drawn, spec: null }).toEqual({ ...plain, spec: null });
    } finally {
      Oberon.create = create;
    }
  });
});
