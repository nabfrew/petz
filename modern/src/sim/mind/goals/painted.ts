// A pet is painted, or sees that another is: it turns its side to it and lets itself be tickled.
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { Goal, Move, Plan, State } from '../words';

/** count: how often it has laughed since the last of the paint. */
function isTickled(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.pushUAction(b.painted ? Move.tickled : Move.tickledOn);
    b.count = 0;
  }
  if (exit) return;
  if (b.painted) {
    b.resetStack(Reset.AfterAction, 5);
    b.pushUAction(Move.tickled);
  }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  b.count += 1;
  if (b.count > 2) b.setPlanStepStatus(Status.succeeded); else b.pushUAction(Move.tickledOn);
}

const Step = { turn: 0, notTurned: 3, stay: 4, done: 8 } as const;
export function planPainted(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.turn: {
      const facing = b.getSpriteRotation1(b.sprite), chance = petDraws(b, 'painted'), way = facing < 0 ? chance.range(-70, -50) : chance.range(50, 70);
      if (Math.abs(way - facing) < 25) { gm.setupGoToStep(plan, Step.stay); return; }
      b.bounceToRotation1(way);
      if (plan.plan !== Plan.Painted) return;
      b.lookAtSprite1(plan.sp1);
      break;
    }
    case Step.notTurned: if (plan.stepTicks14 > 10) gm.planFailure(); else gm.setupGoToStep(plan, Step.turn); return;
    case Step.stay:
      b.about = plan.sp1;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.painted);
      break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.Painted);
}
export function painted(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status !== Status.fresh) overWithPlan(goal);
  else if (b.getIsNewborn()) goal.status = Status.over;
  else {
    goal.givesWay = 1;
    goal.pt.plan = Plan.Painted;
  }
}

export const STATES = { [State.painted]: isTickled };
export const PLANS = { [Plan.Painted]: planPainted };
export const GOALS = { [Goal.Painted]: painted };
