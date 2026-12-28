// A mother carries her newborn to a bed, puts it there and settles it; the baby has the goal too, for its part in that.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { tdiv } from '../../math/petmath';
import { GoalToken, NEXT_STEP, Status, type PlanToken } from '../goal-tokens';
import { again, succeed } from '../plans';
import type { Sprite } from '../sprites';
import { ANY_WAY, Ball, BedPart, Goal, Move, NO_THROW, Plan, Priority } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'bed');
const letGo = (b: Brain): void => b.detachSprites(NO_THROW, ANY_WAY);

/** Steps, times four, with some of their phases. */
const Step = { toBed: 0, onTheWay: 1, dock: 4, docking: 5, missed: 7, putDown: 8, settle: 12, liesDown: 16, done: 20, wait: 24, waiting: 25, waited: 26 } as const;
/** How near the bed is near enough. */
const NEAR = 20;
/** After so many misses she puts it down where she stands. */
const TRIES = 2;

/**
 * tries: how often it has missed the bed. A bed that stands near the horizon cannot be docked at: the ground ends before the mother is far enough
 * back, and she tried for ever. She never got as far in the original, which has no mother begin with this (OB-14).
 */
export function planPutToBed(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: bed, sp2: them } = plan, other = brainOf(them), mended = isOn(fixesOf(b.pet.run), 'OB-14');
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part !== BedPart.mother) { gm.setupGoToStep(plan, Step.wait); return; }
    // newborns wriggle, which comes before this: with its mother's own priority the baby would go on with that, and she give up at once
    const priority = mended ? Priority.must : gm.activeGoalToken().priority;
    b.addGoalTo(them, new GoalToken(Goal.PutToBed, priority, b.sprite, b.sprite, BedPart.baby, 0, 0));
    if (mended) plan.tries = 0;
  }
  switch (plan.step) {
    case Step.toBed:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.onTheWay: if (plan.stepTicks14 >= 20) { gm.setupGoToStep(plan, Step.putDown); return; } break;
    case Step.dock:
      plan.goto = 0;
      b.resetDockingVariables0();
      b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.ownBall = b.mapFromUBall(Ball.putsDownAt);
      b.dockFacing = dice(b).range(32, 64);
      b.dockNear = NEAR;
      b.bounceDockToSprite2(bed, -1);
      break;
    case Step.docking: if (plan.stepTicks14 >= 15) { gm.setupGoToStep(plan, Step.putDown); return; } break;
    case Step.missed: {
      const misses = mended ? plan.tries + 1 : 0;
      if (mended) plan.tries = misses;
      gm.setupGoToStep(plan, misses >= TRIES ? Step.putDown : Step.toBed);
      return;
    }
    case Step.putDown:
      if (other) { other.drawnWith = bed; other.drawnHow = bed !== null ? 3 : -1; }
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.settle: {
      const isRare = dice(b).int(100) < 1;
      if (isRare && !b.getIsNewbornOf(them as Sprite | null) && !b.getIsNewborn()) b.playMaltoUAction4(...Together.tuckIn, 0, them);
      else b.playMaltoUAction4(...Together.nuzzle, 0, them);
      break;
    }
    case Step.liesDown:
      if (plan.part !== BedPart.baby) { gm.setupGoToStep(plan, Step.done); return; }
      b.playUAction4(Move.dozeOff, 0, bed, them, true);
      break;
    case Step.done: succeed(b); return;
    case Step.wait:
      plan.goto = 0;
      b.waitAndWatchSprite3(them, Move.idleCat, 1);
      break;
    case Step.waiting: {
      const its = b.getActiveGoalOf(them);
      if (its && its.pt.step >= Step.settle) gm.setupGoToStep(plan, Step.settle);
      else if (plan.stepTicks14 > 10) gm.planFailure();
      else gm.setupGoToStep(plan, Step.wait);
      return;
    }
    case Step.waited: gm.setupGoToStep(plan, Step.wait); return;
  }
  if (plan.plan !== Plan.PutToBed) return;
  const phase = plan.step % 4;
  if (phase === 1) {
    const isMother = plan.part === BedPart.mother;
    if (b.getActiveGoalOf(them)?.goal !== Goal.PutToBed || (isMother && plan.step < Step.putDown && b.getPetIAmCarrying() !== them)
      || (isMother && (b.isSpriteInContainer1(bed) || b.getSpriteHoldingSprite1(bed) !== null))) gm.planFailure();
  } else if (phase === 2) {
    plan.status = NEXT_STEP;
    gm.updatePlan(plan);
  } else if (phase === 3) {
    b.resetStackOf(them, Reset.AfterAction, 5);
    gm.planFailure();
  }
}
/** What the two do together: the movement of the mother and that of the baby. */
const Together = { tuckIn: [353, 354], nuzzle: [355, 356] } as const;

const EMPTY_THE_BED = 0, FETCH_IT = 1, PUT_TO_BED = 2;

/** sp1: the bed. part: whose (BedPart). */
export function putToBed(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (b.isSpriteInStrongContainer1(goal.sp1)) { goal.status = Status.over; return; }
    goal.stage = goal.part === BedPart.baby ? PUT_TO_BED : b.isSpriteInContainer1(goal.sp1) ? EMPTY_THE_BED : b.getPetIAmCarrying() === goal.sp2 ? PUT_TO_BED : FETCH_IT;
    if (goal.stage !== PUT_TO_BED) letGo(b);
    if (goal.stage !== FETCH_IT) pt.sp1 = goal.sp1;
    if (goal.stage !== EMPTY_THE_BED) pt.sp2 = goal.sp2;
    if (goal.stage === EMPTY_THE_BED) pt.plan = Plan.SwatSprite;
    else if (goal.stage === FETCH_IT) { pt.plan = Plan.CarryPet; [pt.purpose, pt.onlyTake, pt.pinsDown] = [0, 1, 0]; }
    else { pt.plan = Plan.PutToBed; [pt.part, pt.order2, pt.order3] = [goal.part, goal.order2, goal.order3]; }
  } else if (goal.status === Status.succeeded && goal.stage < PUT_TO_BED) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) {
    if (goal.status === Status.failed) letGo(b);
    b.eyes('normal');
    goal.status = Status.over;
  }
}

export const PLANS = { [Plan.PutToBed]: planPutToBed };
export const GOALS = { [Goal.PutToBed]: putToBed };
