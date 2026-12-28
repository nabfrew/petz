// The pig, the only breed with a mind of its own.
import { describe, expect, test } from 'vitest';
import { Need, Occasion, Priority, Region } from '@/sim/mind/words';
import { haveData } from '../helpers/port';
import { Dice, pet, scene } from '../helpers/mind';

describe.skipIf(!haveData)('the pig', () => {
  test('roots about; other dogs do not', async () => {
    const { portAdapter } = await import('@play/port-adapter'), { runSession } = await import('@play/run');
    const adapter = await portAdapter(), done = new Map<string, Set<string>>();
    for (const [breed, rooms] of [['Pig', ['Kitchen']], ['Bulldog', ['Back Yard']]] as const) {
      const all = new Set<string>();
      for (const area of rooms) {
        const { report } = await runSession(adapter, { seed: 1, pets: [{ breed, needs: { fullness: 40 } }], area, frames: 2500,
          toys: [{ toy: 'Ruby', at: [450, 600] }, { toy: 'Tennis Ball', at: [650, 600] }] });
        expect(report.error).toBeNull();
        for (const goal of Object.keys(report.pets[0]!.goals)) all.add(goal);
      }
      done.set(breed, all);
    }
    expect([...done.get('Pig')!]).toContain('rooting');
    for (const goal of ['rooting', 'pigRollOnGround', 'pigPushWithNose', 'make a mess']) expect([...done.get('Bulldog')!]).not.toContain(goal);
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
});
