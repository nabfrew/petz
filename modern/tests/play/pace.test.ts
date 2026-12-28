// The 4.0 and 4.2 modes on the real engine: what is counted in frames takes as many frames in both,
// what is read off the clock takes as much time in both.
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { EngineAdapter, PetView } from '@play/adapter';
import type { Pace } from '@/core/pace';
import type { RunReport, RunSpec } from '@play/run';
import { haveData } from '../helpers/port';

// the engine is only imported when it is there
let adapter: Promise<EngineAdapter> | null = null;
const port = (): Promise<EngineAdapter> => (adapter ??= import('@play/port-adapter').then((m) => m.portAdapter()));
afterEach(() => { vi.restoreAllMocks(); });

describe.skipIf(!haveData)('a session in 4.0 and in 4.2', () => {
  test('a walk is the same frame by frame; the same time costs a sick pet the same', async () => {
    // The engine seeds its random numbers from the clock, which would make two different walks.
    const { PortNumbers } = await import('@/sim/math/petmath');
    const srand = PortNumbers.prototype.srand;
    vi.spyOn(PortNumbers.prototype, 'srand').mockImplementation(function (this: unknown) { return srand.call(this, 1); });
    const play = async (pace: Pace, frames: number): Promise<{ steps: unknown[]; sick: number[] }> => {
      const s = await (await port()).createSession({ seed: 1, pace, pets: [{ breed: 'Labrador', needs: { sickness: 90 } }] });
      const steps: unknown[] = [], sick: number[] = [];
      for (let f = 0; f < frames; f++) {
        await s.prepare();
        s.step();
        const p: PetView = s.pets()[0]!;
        steps.push([p.state, p.action, p.actionFrame, ...p.rect]);
        sick.push(p.need('sickness'));
        if (f % 100 === 99) await new Promise((r) => setTimeout(r, 0));
      }
      return { steps, sick };
    };
    const a = await play('4.0', 700), b = await play('4.2', 420);
    expect(new Set(a.steps.slice(0, 350).map((s) => (s as string[])[0])).size).toBeGreaterThan(3);     // (out of the door, walking, sitting down)
    expect(b.steps.slice(0, 350)).toEqual(a.steps.slice(0, 350));
    // 21 seconds in both. A sick pet gets better by a point every five seconds or so.
    expect(a.sick.at(-1)).toBeLessThan(88);
    expect(Math.abs(b.sick.at(-1)! - a.sick.at(-1)!)).toBeLessThanOrEqual(1);
    expect(a.sick[419]! - b.sick[419]!).toBeGreaterThanOrEqual(1);
  });

  test('two sessions at once do not disturb each other', async () => {
    const { runSession } = await import('@play/run');
    const play = async (pace: Pace): Promise<RunReport> => {
      const spec: RunSpec = { seed: 5, pace, pets: [{ breed: 'Calico' }], frames: 250, sampleEvery: 50 };
      const { report } = await runSession(await port(), spec);
      expect(report.error).toBeNull();
      return report;
    };
    const alone = [await play('4.0'), await play('4.2')];
    expect(alone[0]!.pets).not.toEqual(alone[1]!.pets);
    expect(await Promise.all([play('4.0'), play('4.2')])).toEqual(alone);
  });
});
