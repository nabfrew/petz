// A child that somebody threatens calls its mother: she comes, and goes for that one.
import type { Brain } from '../brain';
import { brainOf } from '../events';
import { getActiveGoal } from '../goal-manager';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { Goal, Move, Plan, Priority } from '../words';

const Step = { call: 0, setOn: 4, done: 8 } as const;

/** sp2: who threatens it. */
export function planDefendMe(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: foe } = plan;
  if (plan.status === Status.fresh) plan.status = Status.running;
  const mother = b.findPetByDependentId(b.motherId ?? -1), hers = brainOf(mother);
  if (!hers) { gm.planFailure(); return; }
  if (plan.step === Step.call || plan.step === Step.setOn) {
    if (getActiveGoal(hers)?.engrossing) { gm.planFailure(); return; }
    hers.gm.addGoal(plan.step === Step.call ? new GoalToken(Goal.GoToSprite, Priority.must, null, b.sprite) : new GoalToken(Goal.Metascript, Priority.must, foe, foe, Move.playFight, 0));
    b.playUAction4(Move.cower, 0, plan.sp1, foe, true);
  } else if (plan.step === Step.done) { succeed(b); return; }
  endStep(b, plan, Plan.DefendMe);
}
export function defendMe(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.DefendMe;
    goal.pt.sp2 = goal.p2;
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.DefendMe]: planDefendMe };
export const GOALS = { [Goal.DefendMe]: defendMe };
