// Another pet has got hold of its toy: it holds on to the other end and tugs, as long as that one does.
import { Reset } from '../../body/script-player';
import type { Brain } from '../brain';
import { brainOf } from '../events';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { CURSOR, attributeOf } from '../sprites';
import { findGrip } from '../toy-ends';
import { Attr, Goal, Plan, State } from '../words';

const Step = { tug: 0, done: 4 } as const;

export function planDefendToy(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === Step.tug) {
    const thief = plan.sp2, its = brainOf(thief), toy = its?.getHangingSprite() ?? null;
    if (toy === null) { b.gm.setupGoToStep(plan, Step.done); return; }
    b.resetStack(Reset.AfterAction, 5);
    b.about = thief;
    if (thief !== CURSOR && attributeOf(toy, Attr.body) === 100) findGrip(b, toy, 1, its!.gripBall);
    b.newState(State.tuggee);
  } else if (plan.step === Step.done) { succeed(b); return; }
  endStep(b, plan, Plan.DefendToy);
}

export function defendToy(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.DefendToy;
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.DefendToy]: planDefendToy };
export const GOALS = { [Goal.DefendToy]: defendToy };
