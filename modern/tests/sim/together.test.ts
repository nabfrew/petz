import { describe, expect, it } from 'vitest';
import { anything, goalAt, planAt, same, type Roll, type World } from '../helpers/two-minds';
import { Goal, Plan } from '@/sim/mind/words';

/** Mostly it is about the other pet, which may be at the same. */
function setUp(w: World, roll: Roll, plans: number[] = []): void {
  for (const b of [w.b, w.other, w.baby]) {
    b.reach = 40 + roll(80);
    b.height = 40 + roll(60);
    b.personality.matrix = { affinities: [] };
    if (b !== w.b) Object.assign(b.gm.activeGoalToken().pt, { plan: plans.length && roll(4) ? plans[roll(plans.length)] : roll(111), step: roll(60) });
  }
  if (roll(4)) w.other.controlSprite = w.other.f32FC = w.other.sprite.vars.held = w.toys[roll(5)];
  w.run.statics = { 'PlanSwitchSprite+18': roll(2) ? 4 : 29 };
}
const PRESENTS = (w: World, roll: Roll): void => {
  const given = w.toys.slice(0, roll(5));
  for (const b of [w.b, w.other]) {
    if (w.whose === 'ours') b.presents = [...given];
    else { b.f48F0 = undefined; b.f48F0 = new (w as any).List(); b.f48F0.clear = function () { this.slots = []; this.length = 0; }; for (const t of given) b.f48F0.push(t); }
  }
};

describe('what pets do about each other and their toys, against the faithful version', () => {
  it.each(['DefendToy', 'SwitchSprite', 'ShowOff', 'GroomOther', 'SniffPet', 'SleepTogether', 'GivingGiftsTogether'] as const)('the goal %s', async (name) => {
    const { fails } = await same(600, (w, roll) => {
      const goal = Goal[name], run = w.goals[goal];
      setUp(w, roll);
      return goalAt({ ...w, goals: { [goal]: (b: never, g: any) => { g.sp2 = roll(5) ? w.other.sprite : w.baby.sprite; if (roll(2)) w.other.gm.activeGoalToken().goal = goal; g.stage = roll(4); run(b, g); } } } as World, roll, goal);
    });
    expect([...fails]).toEqual([]);
  });
  it.each([['DefendToy', 2], ['SwitchSprite', 15], ['SleepTogether', 15], ['GivingGifts', 19]] as const)('the plan %s', async (name, steps) => {
    const { GiftList } = await import('@port/goalmore.js');
    const { fails, seen } = await same(100 * steps, (w, roll) => {
      const plan = Plan[name], run = w.plans[plan];
      setUp(w, roll, [plan]);
      (w as any).List = GiftList;
      PRESENTS(w, roll);
      if (roll(3) === 0) w.b.sprite.rect = w.b.sprite.rect.map((v: number, i: number) => (i % 2 ? v : v + (roll(2) ? 1100 : -1100))) as never;
      const out = planAt({ ...w, plans: { [plan]: (b: never, p: any) => {
        if (name !== 'DefendToy' || roll(4)) p.sp2 = w.other.sprite;
        if (roll(2)) p.sp1 = w.b.controlSprite;
        p.order3 = roll(2);
        p.times = roll(6) ? roll(5) : 30;
        if (roll(2)) [p.screenLeft, p.screenTop, p.screenRight, p.screenBottom] = w.run.playpen;
        run(b, p);
        // (the faithful version notes where it stood when it chose a present, for nothing)
        if (name === 'GivingGifts') p.x = p.y = 0;
      } } } as World, roll, plan, steps);
      return [out, w.whose === 'ours' ? w.b.presents : w.b.f48F0.slots.slice(0, w.b.f48F0.length), w.whose === 'ours' ? w.other.presents : w.other.f48F0.slots.slice(0, w.other.f48F0.length)];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
  });
});
