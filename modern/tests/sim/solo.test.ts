import { describe, expect, it } from 'vitest';
import { anything, goalAt, planAt, really, same, stateFor, type Roll, type World } from '../helpers/two-minds';
import { SpriteBowl } from '@port/toybeh/_sprite_bowl.js';
import { Allele } from '@/sim/mind/genes';
import { Goal, Plan, State } from '@/sim/mind/words';

/** Some things are food: bowls, mugs, plants. What the pet likes is a real gene. */
function setUp(w: World, roll: Roll): void {
  for (const b of [w.b, w.other, w.baby]) {
    b.reach = 40 + roll(80);
    const likes = Array.from({ length: 41 }, (_, i) => new Allele(i === 40 ? roll(100) : roll(5) ? 1 << roll(9) : -1, 0, 100, 1, 0, true));
    Object.defineProperty(b, 'getSpriteAttitude', { value: (i: number) => likes[i] });
    b.hangsFrom = b.controlSprite;
    b.motherId = roll(3) - 1;
  }
  for (const toy of w.toys) {
    if (roll(2)) Object.assign((toy as any).vars.adj, { 2: [5, 5, 31, 1][roll(4)], 7: [0, 1, 2, 3, 6, 7, 14][roll(7)], 13: roll(90), 16: roll(3) * 50, 17: roll(3) * 50, 8: roll(101), 23: roll(101) });
    const kind = roll(5), left = roll(4) * 10, isMedicated = roll(2) > 0, more = roll(2) > 0, note = (what: string) => (...a: unknown[]) => { w.log.push([`${what} ${toy.id}`, ...a.slice(2).map((x) => (typeof x === 'object' ? 0 : Number(x)))]); };
    const plate = { getEatenSize: () => left, getFullyEatenSize: () => 10, eat: note('bite'), getEatOffset: (a: number) => [a, 7] };
    const code = [{}, plate, { ...plate, getMedicated: () => isMedicated, setMedicated: note('cured') }, { DRINKABLE: true, getEatOffset: (a: number) => [3, a], doDrink: note('drinks'), isMoreToDrink: () => more }, plate][kind]!;
    w.run.beh[toy.id] = kind === 2 && w.whose === 'port' ? Object.assign(Object.create(SpriteBowl.prototype), code) : code;
  }
}
const holds = (b: any, thing: unknown): void => { b.controlSprite = b.f32FC = b.sprite.vars.held = b.hangsFrom = thing; };
const food = (w: World, roll: Roll): unknown => (roll(6) ? w.toys[roll(5)] : anything(w, roll));

describe('how a pet sleeps, eats and amuses itself, against the faithful version', () => {
  it.each(['Eat', 'Sleep', 'Hairball', 'RollOnGround', 'RunAround', 'SunYourself', 'WatchClouds'] as const)('the goal %s', async (name) => {
    const { fails } = await same(500, (w, roll) => {
      setUp(w, roll);
      return goalAt({ ...w, goals: { [Goal[name]]: (b: any, g: any) => { if (roll(3)) g.sp1 = food(w, roll); if (roll(4) === 0) holds(b, g.sp1); g.stage = roll(5); w.goals[Goal[name]](b, g); } } } as World, roll, Goal[name]);
    });
    expect([...fails]).toEqual([]);
  });
  it.each([['EatCapturedSprite', 2], ['EatDrinkFromBowl', 18], ['SnubSprite', 5], ['Hairball', 5], ['RollOnGround', 2], ['RunAround', 2], ['SunYourself', 3], ['WatchClouds', 2], ['SleepOnSprite', 6]] as const)('the plan %s', async (name, steps) => {
    const { fails, seen } = await same(80 * steps + 150, (w, roll) => {
      setUp(w, roll);
      if (roll(3) === 0) w.b.gm.activeGoalToken().goal = Goal.Eat;
      return planAt({ ...w, plans: { [Plan[name]]: (b: any, p: any) => { if (w.b.gm.activeGoalToken().goal !== Goal.Eat && roll(3) === 0) w.b.gm.activeGoalToken().goal = Goal.Eat; if (roll(3)) p.sp1 = food(w, roll); w.plans[Plan[name]](b, p); } } } as World, roll, Plan[name], steps);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
  });
  it.each(['eatCapturedSprite', 'eatDrinkFromBowl'] as const)('%s', async (name) => {
    const { fails, seen } = await same(700, (w, roll) => {
      setUp(w, roll);
      const { b } = w, pop = b.vm.petPopScript, isStill = roll(3) > 0;
      b.vm.petPopScript = () => { if (roll(2)) b.vm.cueMain |= 1 << [0, 2, 4, 17][roll(4)]!; return pop(); };
      return stateFor(w, roll, State[name], 12, () => {
        b.about = food(w, roll);
        if (isStill && b.about?.rect) b.about.rect = [400, 0, 460, 690];
        b.vm.nbs.rot = roll(256) - 128;
        if (roll(2)) holds(b, w.toys[0]);
        if (roll(3) === 0) b.needs[1] = 100;
      });
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('setPlanStepStatus 3');
    expect(seen).toContain('setPlanStepStatus 4');
  });
  it('eats with the same effect, and finds the same things fit to eat', async () => {
    const { fails, seen } = await same(1200, (w, roll) => {
      setUp(w, roll);
      const thing = food(w, roll);
      really(w, 'ingestSprite');
      const out = [w.b.meetFoodFinickinessRequirement(thing), w.b.getIsAtBreedableAge(), w.b.isSpriteDirectlyInArea(thing), w.b.pickAreaRegionRect(roll(11))];
      w.b.ingestSprite(thing);
      return [...out, w.b.content, w.b.petzinfo.lastFed];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('pushEvent 14');
  });
});
