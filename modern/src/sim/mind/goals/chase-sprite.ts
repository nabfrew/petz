// A pet chases somebody or something, growling. Another pet it challenges first, and waits for it to run.
import { Reset } from '../../body/script-player';
import type { Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed, tryAgain } from '../plans';
import { isPet } from '../sprites';
import { Act, Event, Goal, Move, Plan, Voice } from '../words';

const Step = { challenge: 0, challenging: 1, challenged: 2, chase: 4, caughtUp: 8, bothering: 9, done: 12 } as const;

/** challenges: 1 for a pet. (So near, in pixels, it means to stop at the end, which it never is.) */
export function planChaseSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, them = plan.sp1;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    gm.setupGoToStep(plan, isPet(them) && plan.challenges === 1 ? Step.challenge : Step.chase);
    return;
  }
  switch (plan.step) {
    case Step.challenge:
      b.pushEventTo(them, Event.scared, null, b.sprite);
      b.lookAtSprite1(them);
      b.playUAction4(Move.speak, 0, them, plan.sp2, true);
      break;
    case Step.challenging:
      if (b.getActiveGoalOf(them)?.goal !== Goal.RunAwayFromSprite) break;
      b.resetStack(Reset.Blend, 5);
      gm.setupGoToStep(plan, Step.chase);
      return;
    case Step.challenged: if (plan.stepTicks14 > 5) gm.planFailure(); else gm.setupGoToStep(plan, Step.challenge); return;
    case Step.chase:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.runs = b.atLeastAStep = 1;
      b.says = Voice.growl;
      b.locomoteToSprite1(plan.p1);
      b.pushUAction(Act.attention);
      break;
    case Step.caughtUp:
      b.playUAction4(Move.speak, 0, them, plan.sp2, true);
      if (plan.plan !== Plan.ChaseSprite) return;
      b.lookAtSprite1(them);
      break;
    case Step.bothering: if (b.getDistanceToSprite1(them) < plan.challenges) { gm.planFailure(); return; } break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.ChaseSprite) return;
  if (plan.step % 4 === 1 && b.isSpriteInContainer1(plan.sp1)) gm.planFailure(); else endStep(b, plan, Plan.ChaseSprite);
}

/** sp2, if there is one, is whom it chases. */
export function chaseSprite(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    pt.plan = Plan.ChaseSprite;
    if (goal.sp2 !== null) {
      pt.sp1 = goal.p2;
      goal.sp1 = goal.sp2;
    }
    pt.challenges = isPet(goal.sp1) ? 1 : 0;
  } else if (goal.status === Status.failed) tryAgain(b, goal);
  else overWithPlan(goal);
}

export const PLANS = { [Plan.ChaseSprite]: planChaseSprite };
export const GOALS = { [Goal.ChaseSprite]: chaseSprite };
