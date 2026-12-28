// What most plans end with.
import type { Brain } from './brain';
import { brainOf } from './events';
import { NEXT_STEP, Status, type GoalToken, type PlanToken } from './goal-tokens';
import type { Thing } from './sprites';
import { Plan } from './words';

/** The plan has worked. */
export function succeed(b: Brain): void {
  b.handleRewarded(b.gm.activeGoalToken().sp1);
  b.gm.planSuccess();
}

/**
 * At the end of what a plan does in a frame: when its step has worked it goes on to the next, when it has not the plan
 * has failed. `plan`: the number of the plan; what it did may already have brought another in its place.
 */
export function endStep(b: Brain, token: PlanToken, plan: number): void {
  if (token.plan !== plan) return;
  const phase = token.step % 4;
  if (phase === 2) {
    token.status = NEXT_STEP;
    b.gm.updatePlan(token);
  } else if (phase === 3) b.gm.planFailure();
}

/** The same for what two pets do together: on the way to the other it is over as soon as that one cannot be got at. */
export function endPetStep(b: Brain, token: PlanToken, plan: number): void {
  const { sp2: other } = token;
  if (token.plan === plan && token.step % 4 === 1 && (b.isSpriteInContainer1(other) || b.isSpriteBeingHeldByCursor1(other) || brainOf(other)?.behindDoor)) b.gm.planFailure();
  else endStep(b, token, plan);
}

/** The goal is carried out once more from the beginning: it is told so at once. */
export function again(b: Brain): void {
  b.gm.activeGoalToken().status = Status.fresh;
  b.gm.updateGoals();
}

/** Most goals come to an end with their plan, however that ended. */
export function overWithPlan(goal: GoalToken): void {
  if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

/** It did not work, and the pet tries once more: three times over, and only while the thing can be got at. */
export function tryAgain(b: Brain, goal: GoalToken): void {
  const isOutOfReach = b.isSpriteInContainer1(goal.sp1) || b.isSpriteAboveHorizon1(goal.sp1);
  if (!isOutOfReach) goal.tries += 1;
  if (isOutOfReach || goal.tries > 3) goal.status = Status.over; else again(b);
}

/** The way it gets hold of a thing that is in nothing: it picks it up, or leaps at it when the player holds it. */
export function takeHoldOf(b: Brain, plan: PlanToken, thing: Thing): void {
  plan.plan = b.canISnagHang() && b.isSpriteBeingHeldByCursor1(thing) ? Plan.SnagHangFromSprite : Plan.PickUpSprite;
  plan.byEnd = plan.keeps = 0;
}
