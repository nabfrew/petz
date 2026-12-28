import { describe, expect, it } from 'vitest';
import { anything, goalAt, planAt, really, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';
import { planBeOnLedge } from '@/sim/mind/goals/be-on-ledge';
import { madeFor } from '@play/port-names';
import { Status } from '@/sim/mind/goal-tokens';
import { Goal, Plan, State } from '@/sim/mind/words';

const JUMPS = ['jumpToLedge2', 'jumpToSpriteLedge2', 'beOnLedge1', 'sitOnSpriteLedge1'];
/** A room with ledges, a top to the case, and props that are on or off; one of them may be the sink. */
function setUp(w: World, roll: Roll): void {
  const { b, run } = w, rects = Array.from({ length: roll(4) }, () => { const x = roll(700), y = roll(500); return [x, y, x + (roll(3) ? 60 + roll(300) : 30), y + 20]; });
  run.ledges = rects.map((r, i) => [i, r]);
  run.sc.ledges = rects.map((rect) => ({ rect, args: [0, roll(4) ? 1 : 0] }));
  if (run.case) run.case.ledge = roll(4) ? [300, 200 + roll(50), 500, 260] : [1, 1, 0, 0];
  else b.isSpriteInShelf1 = () => false;
  for (const [i, t] of w.toys.entries()) {
    if (i > 1) continue;
    t.vars!.adj![0] = roll(3) ? 5 : 6;
    (t.vars as { name?: string }).name = roll(3) ? 'Sink' : 'Fire';
    const on = roll(3) > 0;
    run.beh[t.id] = { getActive: () => on };
  }
  const hanging = roll(3);
  b.canISnagHang = () => hanging > 0;
  Object.assign(b, { reach: 40 + roll(80), height: 40 + roll(60), edge: [1, 2, 5, 6, 7][roll(5)], numbSince: 1000000 - roll(8), ledgeEvent: [-1, 14][roll(2)], ledgeThing: anything(w, roll), hangsFrom: roll(3) ? null : [w.toys[2], w.mouse][roll(2)] });
  const list = b.getLedgeList();
  b.ledge = list.length ? list[roll(list.length)] : (w.b.ownLedgeOf('case') ?? madeFor(w.whose, 'ledge', { rect: [100, 300, 400, 320], forPets: 1, petsOn: 0, interested: [] }));
}

describe('pets on ledges, against the faithful version', () => {
  it.each(['BeOnLedge', 'GravityGame', 'SinkDrink'] as const)('the goal %s', async (name) => {
    const { fails } = await same(500, (w, roll) => { setUp(w, roll); if (roll(3)) w.b.gm.activeGoalToken().pt.step = roll(4); return goalAt(w, roll, Goal[name]); });
    expect([...fails]).toEqual([]);
  });
  it('the plan to go up', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      setUp(w, roll);
      const run = w.plans[Plan.BeOnLedge], goal = [Goal.BeOnLedge, Goal.GravityGame, Goal.SinkDrink][roll(3)]!, onCase = roll(3), nowhere = roll(2), up = roll(2), ledge = w.b.ledge;
      return planAt({ ...w, plans: { [Plan.BeOnLedge]: (b: any, p: any) => {
        b.gm.activeGoalToken().goal = goal;
        if (!onCase) p.sp1 = 'case'; else if (nowhere) p.sp1 = null;
        Object.assign(p, { ledge1: ledge, isUp: up });
        run(b, p);
      } } } as World, roll, Plan.BeOnLedge, 4);
    });
    expect([...fails]).toEqual([]);
    for (const what of ['planFailure', 'locomoteToPoint2', 'newState 43', 'newState 48', 'handleRewarded4', 'setupGoToStep']) expect([...seen].some((s) => s.startsWith(what)), what).toBe(true);
  });
  it.each(['prepareForJump', 'jumpToLedge', 'onLedge', 'droppedOntoLedge'] as const)('%s', async (name) => {
    const { fails, seen } = await same(name === 'onLedge' ? 2500 : 600, (w, roll) => {
      setUp(w, roll);
      const { b } = w, pop = b.vm.petPopScript, goal = b.gm.activeGoalToken(), g = [Goal.BeOnLedge, Goal.GravityGame, Goal.SinkDrink][roll(3)]!;
      b.vm.petPopScript = () => { if (roll(2)) b.vm.cueMain |= 1 << [0, 1, 3][roll(3)]!; return pop(); };
      b.vm.startPose = roll(2) ? 0 : b.mapFromUNeutral(8);
      if (name === 'onLedge') goal.goal = g; else if (roll(2)) Object.assign(goal, { goal: Goal.BeOnLedge, priority: 100 });
      return [stateFor(w, roll, State[name], 14, () => { if (!roll(3)) b.move = 80; }), b.ledge.petsOn, b.standsOn?.rect];
    });
    expect([...fails]).toEqual([]);
    const what = { prepareForJump: ['newState 47', 'setPlanStepStatus 4'], jumpToLedge: ['setPlanStepStatus 3'], onLedge: ['setPlanStepStatus 3', 'setSpriteVelocity', 'pushEventToAllPetz'], droppedOntoLedge: ['addGoal', 'deleteGoal'] }[name];
    for (const one of what) expect([...seen].some((s) => s.startsWith(one)), one).toBe(true);
  });
  it('begins it, and knows of ledges and props, the same', async () => {
    const { fails } = await same(800, (w, roll) => {
      setUp(w, roll);
      really(w, ...JUMPS);
      const { b } = w, ledges = b.getLedgeList(), thing = roll(3) ? 'case' : anything(w, roll), edge = [1, 2, 5, 6, 7][roll(5)];
      const how = roll(5);
      if (how === 4) b.putUtilityAtJumpOnEdge(b.ledge, edge);
      else if (JUMPS[how]!.includes('Sprite')) b[JUMPS[how]!](thing, edge);
      else b[JUMPS[how]!](b.ledge, edge);
      if (w.toys[2]) (w.toys[2].vars as { ledge?: number | null }).ledge = roll(3) ? null : roll(4);
      return [ledges.map((l: any) => [l.rect, l.interested]), [...w.toys, thing, b.sprite].map((t) => [b.getActiveOf(t), b.getNameOf(t), b.ledgeOf(t)?.rect, b.ownLedgeOf(t)?.rect]), b.ledge?.interested];
    });
    expect([...fails]).toEqual([]);
  });
});

describe('OB-31', () => {
  it('a pet looks at the middle of the ledge that it goes to', () => {
    const looksAt = (fixes: Record<string, boolean>): unknown => {
      const w = world('ours', 3, fixes), plan = w.b.gm.activeGoalToken().pt;
      w.run.ledges = [[0, [400, 300, 600, 320]]];
      w.run.sc.ledges = [{ rect: [400, 300, 600, 320], args: [0, 1] }];
      Object.assign(w.b, { reach: 40, height: 40 });
      Object.assign(plan, { plan: Plan.BeOnLedge, sp1: null, step: 0, status: Status.running });
      planBeOnLedge(w.b, plan);
      return w.b.looksAtOnWay.rect.slice(0, 2);
    };
    expect(looksAt({})).toEqual([100, 340]);
    expect(looksAt({ 'OB-31': true })).toEqual([500, 340]);
  });
});
