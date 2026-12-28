import { describe, expect, it } from 'vitest';
import { petDraws } from '@/sim/mind/brain';
import { Goal, Plan, State } from '@/sim/mind/words';
import { goalAt, planAt, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';

const told = (w: World, what: string): unknown[][] => w.log.filter(([k]) => k === what).map((x) => x.slice(1));

/** The other pet is mostly at it too, or at the other half of it. */
function joined(w: World, roll: Roll, plan: number, goal: number): void {
  if (!roll(4)) return;
  Object.assign(w.other.gm.activeGoalToken(), { goal, order: roll(2), order2: roll(2) });
  Object.assign(w.other.gm.activeGoalToken().pt, { plan, step: roll(60) });
}

describe('two pets in love, against the faithful version', () => {
  it.each([['BattEyes', 'BattEyes', 7], ['ChaseFlirt', 'RunAwayFlirt', 6], ['RunAwayFlirt', 'ChaseFlirt', 12], ['LookAtLover', 'LookAtLover', 4], ['CircleTogether', 'CircleTogether', 2], ['Mate', 'Mate', 19]] as const)('follow the plan %s the same', async (name, theirs, steps) => {
    const goneTo = new Set<unknown>();
    const { fails } = await same(4000, (w, roll) => {
      joined(w, roll, Plan[theirs], Goal[theirs]);
      w.b.number3 = roll(128) - 64;
      planAt(w, roll, Plan[name], steps, (p) => {
        if (roll(6)) p.sp2 = w.other.sprite;
        Object.assign(p, { order: roll(2), order2: roll(12), times: roll(5) });
        if (roll(2)) p.order2 = roll(2);
        if (roll(2)) p.stepTicks14 = roll(30);
        // (what the faithful version draws for nothing: OB-27)
        const chance = petDraws(w.b, 'waste');
        if (name === 'CircleTogether' && w.whose === 'ours' && p.step === 0 && chance.percent(40)) chance.int(2);
      });
      for (const [, step] of told(w, 'setupGoToStep')) goneTo.add(step);
    });
    expect([...fails]).toEqual([]);
    expect(goneTo.size).toBeGreaterThan(1);
  });
  it('take their goals the same', async () => {
    const goals = [Goal.BattEyes, Goal.ChaseFlirt, Goal.RunAwayFlirt, Goal.LookAtLover, Goal.CircleTogether, Goal.LoveEyes, Goal.LickNoses, Goal.Mate, Goal.PostMating];
    const { fails } = await same(4000, (w, roll) => {
      const goal = goals[roll(goals.length)]!;
      w.b.standardFaceToFaceGoalLogic = (_: unknown, ...how: number[]) => { w.log.push(['together', ...how]); };
      joined(w, roll, 0, goal);
      goalAt(w, roll, goal);
    });
    expect([...fails].filter(([why]) => !why.includes('goalsocial.js'))).toEqual([]);
  });
  it('end behind the heart the same', async () => {
    const { fails, seen } = await same(400, (w, roll) => stateFor(w, roll, State.conceive, 9, (b) => { b.other = w.other.sprite; b.number2 = 0; b.setDrawPoint = (...at: number[]) => { w.log.push(['moves', ...at]); }; }));
    expect([...fails]).toEqual([]);
    expect([...seen].some((s) => s.startsWith('moves'))).toBe(true);
  });
});

it('OB-28: the look at the lover is about what the goal is about', () => {
  for (const on of [false, true]) {
    const w = world('ours', 3, { 'OB-28': on }), p = w.b.gm.activeGoalToken().pt, about: unknown[] = [];
    Object.assign(p, { plan: Plan.LookAtLover, step: 0, status: 1, sp1: w.b.sprite, sp2: w.other.sprite, order: 0 });
    w.b.playUAction4 = (_: number, __: number, first: unknown, second: unknown) => { about.push(first, second); };
    w.plans[Plan.LookAtLover]!(w.b, p);
    expect(about).toEqual([on ? w.b.sprite : w.other.sprite, w.other.sprite]);
  }
});
