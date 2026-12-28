import { describe, expect, it } from 'vitest';
import { Status } from '@/sim/mind/goal-tokens';
import { Goal, Plan, Priority, State } from '@/sim/mind/words';
import { goalAt, planAt, same, stateFor, world } from '../helpers/two-minds';

/** What was said of this kind, in the order it was said. */
const told = (w: { log: unknown[][] }, what: string): unknown[][] => w.log.filter(([k]) => k === what).map((x) => x.slice(1));

describe('mothers and babies, against the faithful version', () => {
  it.each([['CarryPet', 9], ['GroomCapturedSprite', 3], ['PutToBed', 6], ['FierceInfant', 14], ['SuckleSprite', 5]] as const)('follow the plan %s the same', async (name, steps) => {
    const { fails, seen } = await same(1500, (w, roll) => planAt(w, roll, Plan[name], steps));
    expect([...fails]).toEqual([]);
    expect([...seen].filter((s) => s.startsWith('setupGoToStep')).length).toBeGreaterThan(name === 'GroomCapturedSprite' ? -1 : 2);
  });
  it('nurse the same', async () => {
    const goneTo = new Set<unknown>();
    const { fails, seen } = await same(3000, (w, roll) => {
      const theirs = w.other.gm.activeGoalToken().pt;
      if (roll(4)) Object.assign(theirs, { plan: Plan.Nurse, step: roll(50) });
      theirs.nextMove = 357 + roll(2);
      planAt(w, roll, Plan.Nurse, 12, (p) => {
        if (roll(4)) p.sp2 = w.other.sprite;
        Object.assign(p, { order: roll(2), flag: roll(2), nextMove: 357 + roll(2) });
        if (p.order === 1 && !roll(4)) p.nextMove = 0;               // she has not lain down yet
        if (p.step === 1) p.stepTicks14 = roll(16);
        if (p.step === 24 && p.order === 0) { p.sp2 = w.other.sprite; theirs.plan = Plan.Nurse; }
      });
      for (const [, step] of told(w, 'setupGoToStep')) goneTo.add(step);
    });
    expect([...fails]).toEqual([]);
    expect([...goneTo].sort((a, b) => Number(a) - Number(b))).toEqual([12, 20, 24, 27, 32, 36, 40, 51]);
    expect(seen).toContain('newState');
  });
  it.each([['Mothering', 5], ['NewbornCrawl', 6]] as const)('follow the plan %s the same', async (name, steps) => {
    const { fails, seen } = await same(3000, (w, roll) => planAt(w, roll, Plan[name], steps, (p) => {
      p.times = roll(13);
      if (roll(2)) p.order = [0, -2][roll(2)];
      if (roll(2)) w.b.screen = () => [400, 0, 600, 400];
    }));
    expect([...fails]).toEqual([]);
    expect([...seen].filter((s) => s.startsWith('playUAction4') || s.startsWith('planFailure') || s.startsWith('newState')).length).toBeGreaterThan(0);
  });
  it('see to a child, wriggle, make a nest and play together the same', async () => {
    const goals = [Goal.Mothering, Goal.MotheringGroom, Goal.Nesting, Goal.NewbornWriggle, Goal.Nurse, Goal.AdultAndChildTogether];
    const { fails } = await same(6000, (w, roll) => {
      w.b.gm.setActiveGoalStatus = (status: number) => { w.b.gm.activeGoalToken().status = status; };
      w.b.standardFaceToFaceGoalLogic = (_: unknown, ...how: number[]) => { w.log.push(['together', ...how]); };
      goalAt(w, roll, goals[roll(goals.length)]!);
    });
    expect([...fails]).toEqual([]);
  });
  it('take their goals the same', async () => {
    const goals = [Goal.CarryPet, Goal.GroomCapturedSprite, Goal.PutToBed, Goal.FierceInfant, Goal.SuckleSprite];
    const { fails } = await same(3000, (w, roll) => goalAt(w, roll, goals[roll(goals.length)]!));
    expect([...fails]).toEqual([]);
  });
  it.each(['carryPetDock', 'sucklingStand', 'sucklingOnBack', 'newbornCrawl'] as const)('move the same: %s', async (state) => {
    const { fails, seen } = await same(1500, (w, roll) => stateFor(w, roll, State[state], 8, (b) => {
      if (state === 'newbornCrawl') { b.walksTo = b.other = w.other.sprite; if (roll(2)) w.other.number = -5; }
      else if (state === 'carryPetDock') b.about = [w.other.sprite, w.baby.sprite][roll(2)];
      else { b.bottle = w.toys[roll(5)]; b.about = w.toys[roll(5)]; if (roll(2)) b.isSpriteBeingHeldByCursor1 = () => true; b.needs[1] = roll(2) ? 100 : 40; }
    }));
    expect([...fails]).toEqual([]);
    expect(seen).toContain('setPlanStepStatus');
  });
  it('ask for their mother the same', async () => {
    const { fails, seen } = await same(400, (w, roll) => w.b.iLoveYouMom([Goal.FollowSprite, Goal.Pause, Goal.CarryPet, Goal.EnterPetDoor, Goal.GoToSprite][roll(5)]));
    expect([...fails]).toEqual([]);
    expect([...seen].some((s) => s.startsWith('baby: addGoal'))).toBe(true);
  });
});

describe('mothers and babies', () => {
  /** A plan of the pet's that is about the baby, at a step. */
  function busy(plan: number, step: number, fixes: Record<string, boolean>, orders: object = {}) {
    const w = world('ours', 3, fixes), p = w.b.gm.activeGoalToken().pt;
    Object.assign(p, { plan, step, sp1: null, sp2: w.baby.sprite, status: Status.running, order: 0, order2: 0, order3: 0, ticks: 0, stepTicks: 0, times: 0, ...orders });
    return { w, p, go: (at: number): void => { p.step = at; w.plans[plan]!(w.b, p); } };
  }

  it('a mother who does not get to her baby in time stands about for a moment and gives up; a baby whose mother has not lain down gives up', () => {
    // (neither goes round in circles until the stack is full)
    for (const together of [false, true]) {
      const at = (step: number, order: number): ReturnType<typeof busy> => {
        const all = busy(Plan.Nurse, step, {}, { order });
        all.p.stepTicks14 = 16;
        if (together) Object.assign(all.w.baby.gm.activeGoalToken().pt, { plan: Plan.Nurse, step: 24, nextMove: 0 });
        return all;
      };
      const late = at(1, 1);
      late.go(1);
      expect(told(late.w, 'setupGoToStep').map(([, step]) => step)).toEqual([27]);
      const mother = at(24, 1);
      mother.go(24);
      expect([told(mother.w, 'planFailure').length, told(mother.w, 'setupGoToStep').length, told(mother.w, 'newState').length]).toEqual([0, 0, 1]);
      const baby = at(24, 0);
      baby.go(24);
      expect([told(baby.w, 'planFailure').length, told(baby.w, 'setupGoToStep').length]).toEqual([1, 0]);
    }
  });
  it('OB-24: gives up after some tries to take hold', () => {
    const tries = (on: boolean): number => {
      const { w, go } = busy(Plan.CarryPet, 0, { 'OB-24': on });
      let n = 0;
      for (; n < 20 && !told(w, 'planFailure').length; n++) { go(0); go(11); }
      return n;
    };
    expect([tries(false), tries(true)]).toEqual([20, 4]);
  });
  it('OB-62: does not take hold of the baby that it has in its mouth', () => {
    for (const [on, order2, order3, step] of [[false, 1, 0, undefined], [true, 1, 0, 36], [true, 1, 1, 28], [true, 0, 0, 16]] as const) {
      const { w, go } = busy(Plan.CarryPet, 0, { 'OB-62': on }, { status: Status.fresh, order2, order3 });
      w.b.getPetIAmCarrying = () => w.baby.sprite;
      go(0);
      expect(told(w, 'setupGoToStep')[0]?.[1]).toBe(step);
      expect(told(w, 'locomoteToSprite1').length).toBe(on ? 0 : 1);
    }
  });
  it('OB-340: carries the baby where it is meant to be, unless somebody has that', () => {
    for (const [on, taken, goes] of [[false, false, false], [true, false, true], [true, true, false]]) {
      const { w, p, go } = busy(Plan.CarryPet, 16, { 'OB-340': on! });
      p.sp1 = w.toys[0]!;
      w.b.isSpriteInContainer1 = () => false;
      w.b.getSpriteHoldingSprite1 = () => (taken ? w.other.sprite : null);
      go(16);
      expect(told(w, 'locomoteToSprite1')).toEqual(goes ? [['Toy0']] : []);
      expect(told(w, 'locomoteToPoint2').length).toBe(goes ? 0 : 1);
    }
  });
  it('OB-14: puts the baby down where it stands when it cannot get to the bed', () => {
    const misses = (on: boolean): unknown[] => {
      const { w, p, go } = busy(Plan.PutToBed, 7, { 'OB-14': on }, { order: 1 });
      p.sp1 = w.toys[0]!;
      for (let i = 0; i < 3; i++) go(7);
      return told(w, 'setupGoToStep').map((x) => x[1]);
    };
    expect(misses(false)).toEqual([0, 0, 0]);
    expect(misses(true)).toEqual([0, 8, 8]);
  });
  it('OB-14: the baby leaves its wriggling for being put to bed', () => {
    for (const on of [false, true]) {
      const { w, p, go } = busy(Plan.PutToBed, 0, { 'OB-14': on }, { order: 1 }), given: { goal: number; priority: number }[] = [];
      w.b.addGoalTo = (_: unknown, goal: never) => { given.push(goal); };
      w.b.gm.activeGoalToken().priority = Priority.urgent;
      p.sp1 = w.toys[0]!;
      p.status = Status.fresh;
      go(0);
      expect(given.map((g) => [g.goal, g.priority])).toEqual([[Goal.PutToBed, on ? Priority.must : Priority.urgent]]);
    }
  });
  it("OB-32: the newborn goes by its mother's belly all the time", () => {
    for (const on of [false, true]) {
      const w = world('ours', 3, { 'OB-32': on }), { b } = w, balls: number[] = [], was = b.getBallPoint.bind(b);
      b.mapFromUBall = (n: number) => n + 40;
      b.getBallPoint = (of: unknown, ball: number) => { balls.push(ball); return was(of, ball); };
      b.popScript = () => [false, 1];
      b.walksTo = b.other = w.other.sprite;
      b.notedToo = 0;
      w.states[State.newbornCrawl]!(b, true, false);
      for (let i = 0; i < 5; i++) { b.notedToo = 0; w.states[State.newbornCrawl]!(b, false, false); }
      expect(balls.includes(16)).toBe(!on);
      expect(balls).toContain(56);
    }
  });
});
