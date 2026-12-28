import { describe, expect, it } from 'vitest';
import { anything, goalAt, planAt, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';
import { Goal, Plan, State } from '@/sim/mind/words';

/** The other pet is at something that may go with what this one does. */
function setUp(w: World, roll: Roll, states: number[] = [], plans: number[] = []): void {
  for (const b of [w.b, w.other, w.baby]) {
    b.vm.dialog = roll(5);
    b.personality.matrix = { affinities: [] };
    b.reach = 40 + roll(80);
    b.height = 40 + roll(60);
    b.rotation = roll(200) - 100;
    b.move = [0, 254, 256, 258, 260, 262, 71, 1, 311][roll(9)];
    b.notedToo = roll(2);
    if (states.length) b.sm.cur = states[roll(states.length)]!;
    const nips = roll(4) > 0;
    if (w.whose === 'ours') Object.assign(b, { nips, duet: { mine: 0, theirs: 0, otherIsDone: false }, waiting: { until: 0, byPlan: false, way: 0 } }); else Object.assign(b, { f4990: nips ? 1 : 0, f4911: 0 });
    const goal = b.gm.activeGoalToken();
    if (b !== w.b) Object.assign(goal, { goal: roll(2) ? w.b.gm.activeGoalToken().goal : goal.goal, order: roll(2) });
    if (b !== w.b) Object.assign(goal.pt, { plan: plans.length ? plans[roll(plans.length)] : roll(111), order: 311, order2: 312 });
    if (roll(3) === 0) b.sprite.rect = b.sprite.rect.map((v: number) => v - 300);
  }
  if (!w.run.case) w.b.isSpriteInShelf1 = () => false;
}
/** Mostly it is about the other pet. */
const them = (w: World, roll: Roll): unknown => (roll(5) ? w.other.sprite : anything(w, roll));

describe('two pets face to face, against the faithful version', () => {
  it.each(['IdleWithPet', 'DealWithEnemy', 'GreetPet', 'BondWithBuddy', 'NipAtPet'] as const)('the goal %s', async (name) => {
    const { fails, seen } = await same(600, (w, roll) => {
      const goal = Goal[name], run = w.goals[goal];
      setUp(w, roll);
      return goalAt({ ...w, goals: { [goal]: (b: never, g: any) => { g.sp2 = roll(5) ? w.other.sprite : w.baby.sprite; if (roll(2)) w.other.gm.activeGoalToken().goal = goal; g.stage = roll(3); run(b, g); } } } as World, roll, goal);
    });
    expect([...fails]).toEqual([]);
    expect([...seen].some((s) => s.startsWith('pushEventTo'))).toBe(true);
  });
  it.each([['nothing to sing', { order: -1, order2: -1 }], ['only half of something', { order: 0, order2: -1 }], ['no goal at all', null]] as const)('a pet that is to join in finds %s, and gives up', (_, left) => {
    const w = world('ours', 5, { 'OB-610': true }), { b } = w, goal = b.gm.activeGoalToken();
    Object.assign(w.other.gm.activeGoalToken().pt, { plan: 47, ...left });
    if (!left) b.getActiveGoalOf = () => null;
    Object.assign(goal, { goal: Goal.IdleWithPet, status: 0, order: 0, stage: 1, sp2: w.other.sprite });
    goal.pt.plan = -1;
    w.goals[Goal.IdleWithPet](b, goal);
    expect([goal.status, goal.pt.plan]).toEqual([5, -1]);
  });
  it('or, as in the original, takes over that there is nothing: a cat fails then, a dog does an empty movement (OB-610)', async () => {
    const w = world('ours', 5), { b } = w, goal = b.gm.activeGoalToken();
    Object.assign(w.other.gm.activeGoalToken().pt, { plan: 47, order: -1, order2: -1 });
    Object.assign(goal, { goal: Goal.IdleWithPet, status: 0, order: 0, stage: 1, sp2: w.other.sprite });
    w.goals[Goal.IdleWithPet](b, goal);
    expect([goal.status, goal.pt.plan, goal.pt.order, goal.pt.order2]).toEqual([0, Plan.Maltoscript, -1, -1]);
    const { fails, seen } = await same(200, (world, roll) => {
      setUp(world, roll);
      const theirs = world.whose === 'ours' ? { duet: { mine: -1, theirs: -1, otherIsDone: false } } : { f3E7C: -1, f3E80: -1 };
      return stateFor(world, roll, State.maltoscript, 0, () => { world.b.other = world.other.sprite; Object.assign(world.b, theirs); });
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('setPlanStepStatus 4');
  });
  it('and sings what the other has begun', () => {
    const w = world('ours', 5), { b } = w, goal = b.gm.activeGoalToken();
    Object.assign(w.other.gm.activeGoalToken().pt, { plan: Plan.Maltoscript, order: 311, order2: 312 });
    Object.assign(goal, { goal: Goal.IdleWithPet, status: 0, order: 0, stage: 1, sp2: w.other.sprite });
    w.goals[Goal.IdleWithPet](b, goal);
    expect([goal.status, goal.pt.plan, goal.pt.order, goal.pt.order2]).toEqual([0, Plan.Maltoscript, 311, 312]);
  });
  it.each([['GetFaceToFace', 15], ['Maltoscript', 2], ['NipAtPet', 12]] as const)('the plan %s', async (name, steps) => {
    const { fails, seen } = await same(200 * steps, (w, roll) => {
      const plan = Plan[name], run = w.plans[plan];
      setUp(w, roll, [State.contactee, State.nippee], [Plan.GetFaceToFace, plan]);
      return planAt({ ...w, plans: { [plan]: (b: never, p: any) => { p.sp2 = them(w, roll); p.order3 = [-2, 20, 50, 120][roll(4)]; p.order2 = [2, 51, 61, 0][roll(4)]; p.stepTicks14 = roll(20); run(b, p); } } } as World, roll, plan, steps);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
  });
  it.each(['maltoscript', 'contactee', 'nipper', 'nippee', 'nipToWrestle'] as const)('%s', async (name) => {
    const { fails, seen } = await same(1500, (w, roll) => {
      setUp(w, roll, [State.nipper, State.nippee, State.nipToWrestle, State.wrestler, State.maltoscript, State.contactee]);
      const { b } = w, pop = b.vm.petPopScript;
      b.vm.petPopScript = () => { if (roll(2)) b.vm.cueMain |= 1 << [2, 5, 17][roll(3)]!; if (!roll(6)) { w.other.vm.dialog = roll(5); b.vm.dialog = roll(5); } if (!roll(5)) w.other.sm.cur = [76, 77, 78, 73][roll(4)]!; return pop(); };
      return stateFor(w, roll, State[name], 8, () => {
        b.about = b.other = them(w, roll);
        const until = [State.sniffer, State.nipper, Plan.NipAtPet, 51][roll(4)]!, byPlan = roll(2) > 0, mine = roll(2) ? 311 : 254, theirs = 312;
        if (roll(2)) w.other.gm.activeGoalToken().pt.plan = until;
        if (w.whose === 'ours') Object.assign(b, { waiting: { until, byPlan, way: 0 }, duet: { mine, theirs, otherIsDone: false } }); else Object.assign(b, { f3C94: until, f3C98: byPlan ? 1 : 0, f3E7C: mine, f3E80: theirs });
        b.sm.next = [State.nipper, State.nippee, State.nipToWrestle, State.wrestler, 0][roll(5)]!;
        if (roll(3) === 0) w.other.sprite.rect = [...b.sprite.rect];
        b.vm.nbs.rot = roll(256) - 128;
        b.noted = roll(2);
        if (roll(2)) w.other.vm.nbs.rot = b.vm.nbs.rot > 0 ? b.vm.nbs.rot - 128 : b.vm.nbs.rot + 128;
      });
    });
    expect([...fails]).toEqual([]);
    const what = { maltoscript: 'setPlanStepStatus 3', contactee: 'setPlanStepStatus 3', nipper: 'newState 78', nippee: 'newState 76', nipToWrestle: 'newState 73' }[name];
    expect(seen).toContain(what);
  });
  it('looks for a place in sight, and sees where the nose will be, the same', async () => {
    const { fails } = await same(300, (w, roll) => {
      setUp(w, roll);
      w.b.sprite.rect = w.b.sprite.rect.map((v: number, i: number) => v + (i % 2 ? roll(3) * 400 - 400 : roll(3) * 600 - 600)) as never;
      const back = JSON.stringify(w.b.vm.nbs);
      const out = [w.b.getOnscreenIfNeeded(), w.b.getNosePointIfFacingForward(), w.b.amIAChildToYou(w.other.sprite), w.baby.amIAChildToYou(w.b.sprite)];
      Object.assign(w.b.vm.nbs, JSON.parse(back));
      return out;
    });
    expect([...fails]).toEqual([]);
  });
});
