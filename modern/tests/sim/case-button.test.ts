// OB-642: a button of the case that the player holds on setting off for a far place, and lets go of on the way: there is no
// case there to see it. It counts as held for good, and with each such time it is drawn one step deeper.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { middle } from '@/sim/toys/geometry';
import { adopt } from '../helpers/adopt';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

const HOME = 'Family Room', FAR = 'Arabia', NOWHERE = [900, 60] as const, FOLD = 4;

describe.skipIf(!haveData)('a button of the case', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const start = async (fixes: Fixes): Promise<TestSession> => {
    const g = await startSession({ fixes, isDrawn: true });
    adopt(g, 'Mutt');
    if (g.s.area !== HOME) g.ob.goToAreaByName(HOME);
    g.frames(5);
    g.ob.shl.nextPetIn = 1e9;
    return g;
  };
  const on = (g: TestSession, i: number): [number, number] => middle(g.ob.case.buttons[i]) as [number, number];
  const pointer = (g: TestSession, what: 'press' | 'release' | 'move', at: readonly [number, number]): void => { g.ob.run[what](...at); g.frames(2); };
  const deep = (g: TestSession, i: number): number => g.ob.case.press[i];
  /** Held here, let go of on the way, and home again. */
  const missed = (g: TestSession, i: number): void => {
    pointer(g, 'press', on(g, i));
    g.ob.goToAreaByName(`${FAR}Trn`);
    g.until(() => g.s.travelling);
    g.frames(3);
    pointer(g, 'release', on(g, i));
    g.until(() => !g.s.travelling);
    g.frames(3);
  };

  test('as in the original it stays down, and at last there is no picture of it', async () => {
    const g = await start(PORT_RULES), pet = g.ob.case.pickSlots.findIndex((who: unknown) => who);
    expect(pet).toBeGreaterThanOrEqual(0);
    missed(g, pet);
    expect(deep(g, pet)).toBe(1);
    expect(() => {
      for (let i = 0; i < 4; i++) { g.ob.goToAreaByName(HOME); g.frames(3); missed(g, pet); }
    }).toThrow(/reading 'bounds'/);
    expect(deep(g, pet)).toBe(2);
  });

  test('fixed: it is up again, did nothing, and works as before', async () => {
    const g = await start(APP_FIXES), { case: box } = g.ob, pet = box.pickSlots.findIndex((who: unknown) => who), act = vi.spyOn(box, 'act');
    for (const i of [pet, FOLD, pet, pet, FOLD]) {
      missed(g, i);
      expect([g.s.area, deep(g, i), box.held[i], box.left[i]]).toEqual([FAR, 0, 0, false]);
      pointer(g, 'move', NOWHERE);
      pointer(g, 'move', on(g, i));
      expect(deep(g, i)).toBe(0);
      expect(act).not.toHaveBeenCalled();
      g.ob.goToAreaByName(HOME);
      g.frames(3);
    }
    // it acts when it is let go of, not when it is pressed; and off the button not at all
    const { size } = box;
    pointer(g, 'press', on(g, FOLD));
    expect([deep(g, FOLD), box.size]).toEqual([1, size]);
    pointer(g, 'move', NOWHERE);
    expect(deep(g, FOLD)).toBe(0);
    pointer(g, 'release', NOWHERE);
    expect(box.size).toBe(size);
    pointer(g, 'press', on(g, FOLD));
    pointer(g, 'release', on(g, FOLD));
    expect([deep(g, FOLD), box.size]).toEqual([0, 1 - size]);
    expect(act).toHaveBeenCalledTimes(1);
  });

  test('fixed: pressed again before it was seen to be up, it only goes down once', async () => {
    const g = await start(APP_FIXES), { case: box } = g.ob, act = vi.spyOn(box, 'act');
    pointer(g, 'press', on(g, FOLD));
    g.ob.goToAreaByName(`${FAR}Trn`);
    g.until(() => g.s.travelling);
    pointer(g, 'release', on(g, FOLD));
    g.until(() => !g.s.travelling);
    g.ob.run.press(...on(g, FOLD));
    g.frames(1);
    expect([deep(g, FOLD), box.held[FOLD]]).toEqual([1, 1]);
    expect(act).not.toHaveBeenCalled();
    pointer(g, 'release', on(g, FOLD));
    expect(deep(g, FOLD)).toBe(0);
    expect(act).toHaveBeenCalledTimes(1);
  });
});
