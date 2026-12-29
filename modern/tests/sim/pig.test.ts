// The pig, the only breed with a mind of its own.
import { describe, expect, test } from 'vitest';
import { DataValue } from '@/sim/mind/genes';
import { Attr, Need, Occasion, Priority, Region } from '@/sim/mind/words';
import { haveData } from '../helpers/port';
import { Dice, pet, scene, toy } from '../helpers/mind';

describe.skipIf(!haveData)('the pig', () => {
  test('roots about', async () => {
    const { portAdapter } = await import('@play/port-adapter'), { runSession } = await import('@play/run');
    const { report } = await runSession(await portAdapter(), { seed: 1, pets: [{ breed: 'Pig', needs: { fullness: 40 } }], area: 'Kitchen', frames: 4000,
      toys: [{ toy: 'Ruby', at: [450, 600] }, { toy: 'Tennis Ball', at: [650, 600] }], script: [{ until: { goal: 'rooting' }, within: 4000 }], endsWithScript: true });
    expect([report.error, report.script.status]).toEqual([null, 'done']);
  }, 120_000);

  test('at its hungriest it roots before anything else; it never does while it is tiny or a mother, and nobody else does', async () => {
    await import('@engine/petbrain.js' as string);                   // (its modules load each other in circles)
    const { WISHES } = await import('@/sim/mind/pig'), run = scene(new Dice(1));
    const wish = (more: { full?: number; energy?: number; isPig?: boolean; tiny?: boolean; mother?: boolean } = {}, occasion: number = Occasion.idle): unknown => {
      const needs = { [Need.fullness]: more.full ?? 60, [Need.energy]: more.energy ?? 60 };
      const b = pet(run, 'pig', 200, 100, { isPig: more.isPig ?? true, babyId: more.mother ? 7 : -1, shl30: () => 1, getIsNewborn: () => !!more.tiny, getIsInfant: () => false,
        getPetBiorhythm2: (n: number) => needs[n] });
      return WISHES.root(b, occasion, -1, null, null)?.slice(0, 2) ?? null;
    };
    expect(wish()).toEqual([75, Priority.normal]);
    expect(wish({ full: 5 })).toEqual([90, Priority.urgent]);
    expect(wish({ full: 5, energy: 10 })).toEqual([75, Priority.normal]);
    for (const no of [wish({ isPig: false }), wish({ tiny: true }), wish({ mother: true }), wish({}, Occasion.between)]) expect(no).toBeNull();

    // it rolls where a room has ground for that
    const onGround = (rects: number[][], isPig = true): unknown => WISHES.roll(pet(run, 'pig', 200, 100, { isPig, babyId: -1, shl30: () => 1, getIsNewborn: () => false, getIsInfant: () => false,
      getPetBiorhythm2: (n: number) => (n === Need.sickness ? 0 : 60), getAdjRegion: (n: number) => (n === Region.roll ? rects : []) }), Occasion.idle, -1, null, null)?.slice(0, 2) ?? null;
    expect([onGround([[0, 500, 300, 600]]), onGround([]), onGround([[0, 500, 300, 600]], false)]).toEqual([[100, Priority.urgent], null, null]);
  });

  test('other dogs have none of its wishes, where a pig has them all', async () => {
    await import('@engine/petbrain.js' as string);
    const { WISHES } = await import('@/sim/mind/pig'), run = scene(new Dice(1)), ball = toy('ball', 300, 100, { [Attr.type]: 6, [Attr.size]: 30 });
    const wishes = (isPig: boolean): boolean[] => {
      const b = pet(run, 'pig', 200, 100, { isPig, babyId: -1, shl: { screenSaver: 0 }, shl30: () => 1, getIsNewborn: () => false, getIsInfant: () => false, getPetBiorhythm2: (n: number) => (n === Need.sickness ? 0 : 60),
        getAdjRegion: () => [[0, 500, 300, 600]], findSmallDesktopToy: () => ball, spriteAttitudeValue: () => 60, getSpriteRelationship: () => ({ liking: 60, knows: 1, bond: 1, courtship: 0 }), getTraitValue2: () => 50, genomeBehaviorAttitude: () => new DataValue(50, 5), getSpriteAttitude: () => new DataValue(50, 5) });
      return Object.values(WISHES).map((wish) => wish(b, Occasion.idle, -1, null, null) !== null);
    };
    expect(Object.keys(WISHES)).toHaveLength(4);
    expect([wishes(true), wishes(false)]).toEqual([[true, true, true, true], [false, false, false, false]]);
  });
});
