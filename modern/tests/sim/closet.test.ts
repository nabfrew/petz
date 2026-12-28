// The Toy Closet and the Clothes Closet by hand.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { startSession, type TestSession } from '../helpers/session';
import { haveData } from '../helpers/port';

describe.skipIf(!haveData)('a closet', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  test.each([['Toy Closet', 20045, 280], ['Clothes Closet', 20046, 350]])('%s: gives what is taken, takes it back, and tidies up', async (area, tidy, x) => {
    const t: TestSession = await startSession({});
    t.ob.goToAreaByName(area);
    t.until(() => t.s.area === area && !!t.ob.run.closet);
    t.frames(5);
    const { run } = t.ob, things = (): any[] => run.area.filter((q: any) => q?.toy && !q.vars.delete);
    const take = (to: [number, number]): void => {
      t.s.move(x, 195); t.frames(3);
      t.s.press(x, 195, 'left', false); t.frames(3);
      t.s.move(...to); t.frames(3);
      t.s.release(...to, 'left'); t.frames(3);
    };
    take([700, 600]);
    const [first] = things();
    expect(things().length).toBe(1);
    // the same is there again after a while
    take([800, 500]);
    expect(things().length).toBe(1);
    t.frames(20);
    take([800, 500]);
    expect(things().map((q) => q.toy)).toEqual([first.toy, first.toy]);
    t.frames(20);
    take([x, 200]);
    expect(things().length).toBe(2);
    t.s.command(tidy);
    t.frames(5);
    expect(things()).toEqual([]);
    // what the player has seen is not new any more
    expect(t.ob.reg.get(`${area}'s NameInfo`, []).length).toBeGreaterThan(50);
  }, 60_000);
});
