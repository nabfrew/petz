// OB-640: on the way to a far place (a picture for a second or two) there is no carrying case, and so no door. A pet that
// comes out of the case by itself just then stays behind in the passage: unseen, out for the game, and not to be called.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { State } from '@/sim/mind/words';
import { PrefixedStorage } from '@/platform/storage';
import { adopt } from '../helpers/adopt';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

const NEVER = 1e9, HOME = 'Family Room', FIRST_WAY = 57, NEXT_WAY = 29;
/** What a pet is made of is loaded again after each that is made. */
const loaded = (): Promise<void> => new Promise((go) => { setTimeout(go, 60); });
const storage = (values: Map<string, string>): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
  getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');

describe.skipIf(!haveData)('on the way to a far place', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** The player's own pets that there are, by the places they are in. */
  const own = (g: TestSession): any[] => g.ob.allPets().filter((b: any) => g.ob.adopted.some((e: any) => e.id === b.petId));
  const whereAll = (g: TestSession): string[] => own(g).filter((b) => b.pet.run.area.includes(b.pet.s)).map((b) => b.pet.run.name);
  const setOff = (g: TestSession, place: string): void => { g.ob.goToAreaByName(`${place}Trn`); g.until(() => g.s.travelling); };
  const arrive = (g: TestSession): void => { g.until(() => !g.s.travelling); };
  const allInside = async (g: TestSession): Promise<void> => {
    for (const b of own(g)) b.setShouldIBeDeleted();
    g.ob.shl.nextPetIn = NEVER;
    g.frames(3);
    expect(own(g)).toEqual([]);
    await loaded();
  };
  /** (By chance a pet can wait behind the door until it has enough, and go home again: here nobody does.) */
  const comesStraightOut = (g: TestSession): void => { g.until(() => { for (const b of own(g)) if (b.sm.cur === State.waitBehindDoor) b.noted = 0; return g.s.petsOut.length > 0; }); };

  test.each([['as in the original', PORT_RULES, false], ['fixed', APP_FIXES, true]] as const)('OB-640: nobody comes out of the case (%s)', async (_what, fixes: Fixes, fixed) => {
    const g = await startSession({ fixes }), { ob } = g;
    adopt(g, 'Mutt', 'Tabby');
    for (const [place, due, last] of [['Arabia', 1, FIRST_WAY], ['Arabia', 15, NEXT_WAY], ['Arabia', NEXT_WAY, NEXT_WAY], ['Wild West', FIRST_WAY, FIRST_WAY]] as const) {
      if (g.s.area !== HOME) { ob.goToAreaByName(HOME); g.frames(5); }
      await allInside(g);
      setOff(g, place);
      const { shl } = ob, passage = ob.run, calls = JSON.stringify(ob.streams.state().calling);
      Object.assign(shl, { nextPetIn: due, lastCameAt: -10_000 });
      let frames = 0;
      while (g.s.travelling) {
        g.frames(1);
        frames++;
        if (own(g).length) shl.nextPetIn = NEVER;
      }
      expect(frames).toBe(last + 1);                                        // (and one in which the place changes)
      expect(g.s.area).toBe(place);
      if (fixed) {
        // the countdown stood still, and goes on from here
        expect([own(g).length, shl.nextPetIn]).toEqual([0, due]);
        expect(calls).toBeDefined();
        expect(JSON.stringify(ob.streams.state().calling)).toBe(calls);        // (and nothing was thrown for it)
        g.frames(due - 1);
        expect(own(g)).toEqual([]);
        g.until(() => own(g).length > 0);
        expect(shl.nextPetIn).toBeGreaterThan(100);
        shl.nextPetIn = NEVER;
        comesStraightOut(g);
        expect(whereAll(g)).toEqual([ob.run.name]);
      } else {
        const [b] = own(g);
        const isLost = (): void => { expect([passage.area.includes(b.pet.s), b.sm.cur, b.behindDoor, g.s.petsOut]).toEqual([true, State.preExitDoor, 1, []]); };
        isLost();
        g.frames(500);
        g.s.command(b.petId);                                                 // called, by the menu of the case
        g.frames(200);
        isLost();
        ob.goToAreaByName(HOME); g.frames(200);
        isLost();
        expect(own(g)).toEqual([b]);
      }
    }
  }, 180_000);

  test.each([['as in the original', PORT_RULES, false], ['fixed', APP_FIXES, true]] as const)('OB-640: the two that were out when the game ended both come back, also when the player sets off at once (%s)', async (_what, fixes: Fixes, fixed) => {
    const values = new Map<string, string>(), first = await startSession({ fixes, registry: storage(values) });
    adopt(first, 'Mutt', 'Tabby');
    first.s.quit();
    vi.unstubAllGlobals();
    const g = await startSession({ fixes, registry: storage(values), files: (first.s as any).opts.files }), { shl } = g.ob;
    expect(shl.petsOut).toEqual([3000, 3001]);
    shl.nextPetIn = NEVER;                                                    // (only those two)
    g.until(() => own(g).length === 1);
    expect(g.ob.tick).toBe(1);
    g.until(() => g.s.petsOut.length === 1);                                  // the first is out; the second is due in frame 56
    expect(g.ob.tick).toBeLessThan(50);
    shl.nextPetIn = NEVER;
    setOff(g, 'Arabia');
    arrive(g);
    expect(g.ob.tick).toBeGreaterThan(56);
    expect(own(g)).toHaveLength(fixed ? 1 : 2);
    shl.nextPetIn = NEVER;
    g.frames(56);
    expect(own(g)).toHaveLength(2);
    expect(shl.petsOut).toEqual([0, 0]);
    g.frames(300);
    const out = g.s.petsOut.map((p) => p.name).sort();
    expect(out).toEqual(fixed ? ['Mutt 0', 'Tabby 1'] : [expect.any(String)]);
  }, 120_000);

  test('nobody gets into the passage in another way: called just before, coming out, at the door, out, in the hand', async () => {
    const g = await startSession({ fixes: APP_FIXES }), { ob } = g, [cat] = adopt(g, 'Tabby');
    const travel = (): void => {
      setOff(g, 'Arabia');
      const passage = ob.run;
      while (g.s.travelling) { expect(passage.area.filter((s: any) => s.pet)).toEqual([]); g.frames(1); ob.shl.nextPetIn = NEVER; }
      expect(passage.area.filter((s: any) => s.pet)).toEqual([]);
      g.frames(30);
      for (const b of own(g)) expect(ob.run.area).toContain(b.pet.s);
    };
    // in the hand, by its neck
    ob.shl.nextPetIn = NEVER;
    const neck = (): [number, number] => cat.getBallPoint(cat.sprite, cat.mapFromUBall(2));
    g.s.move(...neck()); g.frames(1); g.s.press(...neck(), 'right', false); g.frames(2);
    expect([cat.sm.cur, cat.userGrabSprite === cat.sprite]).toEqual([State.held, true]);
    travel();
    expect(own(g)).toEqual([cat]);
    g.s.release(...neck(), 'right');
    g.frames(5);
    expect(cat.userGrabSprite).toBeNull();
    // called: so many frames before the player leaves. (Whoever is still at the door then goes back into the case.)
    let left = 0;
    for (const before of [0, 1, 2, 10, 40, 200]) {
      ob.goToAreaByName(HOME); g.frames(5);
      await allInside(g);
      g.s.command(3000);
      ob.shl.nextPetIn = NEVER;
      g.frames(before);
      expect(own(g)).toHaveLength(1);
      travel();
      if (own(g).length) left++;
      else { await loaded(); g.s.command(3000); ob.shl.nextPetIn = NEVER; g.until(() => g.s.petsOut.length === 1); }  // (and can be called again)
    }
    expect(left).toBeGreaterThan(1);
    // there are no menus there with a pet to be called in them
    setOff(g, 'Arabia');
    const ids = (items: readonly any[]): number[] => items.flatMap((i) => [i.id, ...(i.items ? ids(i.items) : [])]);
    expect([...g.s.menuBar().flatMap((m) => ids(g.s.menu(m.index))), ...ids(g.s.goToMenu())].filter((id) => id >= 3000 && id < 4000)).toEqual([]);
  }, 180_000);
});
