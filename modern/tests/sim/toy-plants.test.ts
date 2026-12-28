// Seeds, what grows out of them, and the carrot that is the snowman's nose. Here is what is
// different from the faithful version, and what is seldom reached by playing.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { TestSession } from '../helpers/session';
import { APP_FIXES } from '@/core/fixes';
import { startSession } from '../helpers/session';
import { haveData } from '../helpers/port';

const TOTAL = 'Carrot IDTotal Key';
describe.skipIf(!haveData)('seeds', () => {
  let g: TestSession, run: any, ob: any;
  beforeAll(async () => {
    g = await startSession();
    ob = g.ob;
    ob.goToAreaByName('Snow Scene');
    g.until(() => g.s.area === 'Snow Scene');
    run = ob.run;
    for (const name of ['Carrot Seeds', 'Daisy Seeds']) await run.loadToy(ob.io, name);
  }, 60_000);
  afterAll(() => { vi.unstubAllGlobals(); });

  const withFixes = <T>(fixes: object, what: () => T): T => {
    const before = ob.fixes;
    ob.fixes = fixes;
    try { return what(); } finally { ob.fixes = before; }
  };
  /** One that is there when the game starts (what the case and the scenes do with what was saved). */
  const comesBack = (packet: string, at: readonly [number, number] = [0, 0]): { t: any; code: any; shown: string[] } => {
    const t = run.dllNew(packet, 1), shown: string[] = [], player = run.newPlayer.bind(run);
    run.newPlayer = (sprite: any) => {
      player(sprite);
      const push = sprite.player.pushGroup.bind(sprite.player);
      sprite.player.pushGroup = (group: string) => { shown.push(group); push(group); };
    };
    t.rect = [at[0] - 10, at[1] - 5, at[0] + 10, at[1] + 5];
    run.initToy(t, false);
    delete run.newPlayer;
    return { t, code: run.beh[t.id], shown };
  };
  /** The game ends, for this one. */
  const kept = (t: any, code: any): void => { const down = ob.shl.ending; ob.shl.ending = 1; code.destroy(ob, run, t); ob.shl.ending = down; };
  const nose = (i: number, at: number[], way: number): void => {
    ob.reg.set(`Carrot ${i}'s Physical`, false); ob.reg.set(`Carrot ${i}'s Orientation`, way); ob.reg.set(`Carrot ${i}'s Location`, at); ob.reg.set(TOTAL, i + 1);
  };

  test('what was planted is all but full grown the next time, and grows on', () => {
    const { t, code } = comesBack('Daisy Seeds', [500, 500]);
    expect(t.vars).toMatchObject({ live: true, rooted: true, grabbable: false, saveable: true });
    for (let i = 0; i < 1100; i++) code.runAlways(run, t);
    expect(t.vars.grabbable).toBe(true);
    code.runClicksGrabbed(run, t, null);
    expect(t.vars).toMatchObject({ live: false, rooted: false, saveable: false });
  });

  test('a pet eats it bite by bite, and it grows again', () => {
    const { t, code } = comesBack('Daisy Seeds', [500, 500]), left = [code.getEatenSize()];
    while (!code.eat(run, t)) left.push(code.getEatenSize());
    expect(left).toEqual([80, 70, 60, 50, 40, 30, 20, 10]);
    expect(code.getEatenSize()).toBe(0);
    expect([-90, 0, 24, 90].map((angle) => code.getEatOffset(angle))).toEqual([[12, -5], [0, -5], [-6, -5], [-12, -5]]);
    expect(code.setRush(run, t, 3)).toBe(3);
  });

  test('OB-55: a flower of the first kind has pictures for its first two stages', () => {
    const { t, code, shown } = comesBack('Daisy Seeds', [500, 500]);
    code.kind = 0; code.stage = 4;
    const rests = (fixes: object): string | undefined => withFixes(fixes, () => { t.player.reset(true); shown.length = 0; code.setUsed(run, t); return shown.at(-1); });
    expect(rests({})).toBe('PlantedDE');
    expect(rests(APP_FIXES)).toBe('PlantedAE');
    expect(t.strip.commentIndex('PlantedDE')).toBe(-1);
    expect(t.strip.commentIndex('PlantedAE')).toBeGreaterThan(-1);
  });

  test('OB-66: a nose sticks in the snowman the way it was, whichever way that was', () => {
    const back = (way: number, fixes: object): string[] => withFixes(fixes, () => { nose(0, [150, 180], way); return comesBack('Carrot Seeds', [150, 180]).shown; });
    expect([back(3, {}), back(3, APP_FIXES)]).toEqual([['UsedBD'], ['UsedBD']]);
    expect(back(0, {})).toEqual(['UsedBE']);
    expect(back(0, APP_FIXES)).toEqual(['UsedBA']);
  });

  test('OB-67: a nose is written down once, so that the newest counts', () => {
    const twice = (fixes: object): [number, string[]] => withFixes(fixes, () => {
      nose(0, [150, 180], 3);
      const first = comesBack('Carrot Seeds', [150, 180]);
      first.code.way = 5;                                            // taken off and stuck in again
      kept(first.t, first.code);
      return [ob.reg.get(TOTAL, 0), comesBack('Carrot Seeds', [150, 180]).shown];
    });
    expect(twice({})).toEqual([2, ['UsedBD']]);
    expect(twice(APP_FIXES)).toEqual([1, ['UsedBF']]);
  });

  test('OB-67: with two noses the other one keeps its own', () => withFixes(APP_FIXES, () => {
    nose(0, [150, 180], 3); nose(1, [170, 110], 1);
    const first = comesBack('Carrot Seeds', [150, 180]);
    expect(ob.reg.get(TOTAL, 0)).toBe(1);
    expect(comesBack('Carrot Seeds', [170, 110]).shown).toEqual(['UsedBB']);
    expect(ob.reg.get(TOTAL, -1)).toBe(0);
    kept(first.t, first.code);
    expect(comesBack('Carrot Seeds', [150, 180]).shown).toEqual(['UsedBD']);
  }));

  test('OB-68: a carrot that is let go of beside the snowman falls out of the hand', () => {
    const dropped = (fixes: object): string[] => withFixes(fixes, () => {
      const { t, code, shown } = comesBack('Carrot Seeds', [600, 500]);
      code.runClicksGrabbed(run, t, null);
      shown.length = 0;
      code.runClicksDropped(run, t, null, null);
      return shown;
    });
    expect(dropped({})).toEqual(['GrabbedB', 'RestingB']);
    expect(dropped(APP_FIXES)).toEqual(['DroppedB', 'RestingB']);
  });
});
