// A pet brings somebody (sp2) a present (sp1): gets it out of what it is in, takes it, carries it there and puts it down. It may then
// push it nearer with its nose, which it also does with things just so.
import { tdiv } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, overWithPlan, succeed, takeHoldOf } from '../plans';
import { attributeOf, getSpeed } from '../sprites';
import { HEAD_SPEED } from '../walking';
import { ANY_WAY, Attr, Ball, Goal, Move, NO_THROW, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'gives');

// ---------------------------------------------------------------- it carries it there

const Bring = { take: 0, carry: 4, putDown: 8, watch: 12, watched: 14, done: 16 } as const;

/** once: 0 when it may wait there again and again. */
export function planBringSpriteToSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.holdsBy === b.mapFromUBall(Ball.mouth)) { gm.setupGoToStep(plan, Bring.carry); return; }
  }
  switch (plan.step) {
    case Bring.take:
      b.resetPickUpVariables0();
      b.pickUpSprite4(plan.sp1, Move.takeFromPaw, null, 0);
      break;
    case Bring.carry:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p2);
      break;
    case Bring.putDown:
      plan.goto = Bring.carry;
      if (!b.amIAttachedToSprite1(plan.sp1)) { gm.setupGoToStep(plan, Bring.watch); return; }
      b.dropSprite2(Move.putDown, null);
      break;
    case Bring.watch: b.waitAndWatchSprite3(plan.sp2, Move.stand, 0); break;
    case Bring.watched: if (dice(b).percent(75) && plan.once === 0) { gm.setupGoToStep(plan, Bring.watch); return; } break;
    case Bring.done: succeed(b); return;
  }
  if (plan.plan !== Plan.BringSpriteToSprite) return;
  if (plan.step % 4 === 1 && plan.step < Bring.putDown && !b.amIAttachedToSprite1(plan.sp1)) gm.planFailure(); else endStep(b, plan, Plan.BringSpriteToSprite);
}

// ---------------------------------------------------------------- it pushes it with its nose

const Push = { goThere: 0, dock: 4, docked: 6, noRoom: 7, push: 8, watch: 12, watching: 13, watched: 14, again: 16, done: 20, giveUp: 24 } as const;

/** Of the brain, number3 counts its tries to get at it; `pushes` of the plan how often it has pushed. */
export function planPushWithNose(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.number3 = 0;
    if (attributeOf(thing, Attr.size) === 100) { gm.planFailure(); return; }
  }
  switch (plan.step) {
    case Push.goThere:
      b.detachSprites(NO_THROW, ANY_WAY);
      b.resetLocomoteVariables0();
      b.headFollows = 1;
      b.offBy = 32;
      b.locomoteToSprite1(plan.p1);
      break;
    case Push.dock:
      plan.goto = Push.goThere;
      b.resetDockingVariables0();
      b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.dockSpot.place(...b.getSpriteLocation1(thing));
      b.ownBall = b.mapFromUBall(Ball.pounceSpot);
      b.setHeadTracking(1, thing, 1, HEAD_SPEED, 0);
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    case Push.docked: b.number3 = 0; break;
    case Push.noRoom:
      if (b.number3 < 3) {
        b.number3 += 1;
        goTo(Push.goThere);
      } else goTo(Push.giveUp);
      return;
    case Push.push:
      b.notedToo = 1;
      b.lookForward();
      if (b.getDistanceToSprite1(thing) > b.reach) { goTo(Push.giveUp); return; }
      b.playUAction4(Move.pushWithNose, 0, thing, plan.sp2, true);
      plan.pushes = plan.pushes + 1;
      break;
    case Push.watch:
      b.lookAtSprite1(thing);
      b.waitAndWatchSprite3(thing, pick(dice(b), [Move.idleCat, Move.look])!, 1);
      break;
    case Push.watching:
      if (getSpeed(b.pet.run, thing) === 0) { goTo(Push.again); return; }
      if (plan.stepTicks14 >= 10) { goTo(Push.giveUp); return; }
      break;
    case Push.watched: goTo(Push.watch); return;
    case Push.again: {
      b.notedToo = 0;
      const pushes = plan.pushes;
      if (plan.sp2 === null && pushes < 4 && dice(b).percent((16 - pushes) * 5)) { goTo(Push.goThere); return; }
      break;
    }
    case Push.done: succeed(b); return;
    case Push.giveUp: gm.planFailure(); return;
  }
  if (plan.plan !== Plan.PushWithNose) return;
  const isTaken = plan.step % 4 === 1 && thing !== null && (b.getSpriteHoldingSprite1(thing) !== null || b.isSpriteInContainer1(thing));
  if (isTaken) gm.planFailure(); else endStep(b, plan, Plan.PushWithNose);
}

const GET_OUT = 0, TAKE = 1, BRING = 2, PUSH = 3;

export function giveGiftSolo(b: Brain, goal: GoalToken): void {
  const { pt, sp1: gift } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(gift)) { goal.status = Status.over; return; }
    if (goal.stage !== PUSH) goal.stage = b.isSpriteInContainer1(gift) ? GET_OUT : b.getHangingSprite() === gift ? BRING : TAKE;
    if (goal.stage === GET_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE) takeHoldOf(b, pt, gift);
    else if (goal.stage === BRING) {
      pt.plan = Plan.BringSpriteToSprite;
      pt.once = goal.once;
    } else {
      pt.plan = Plan.PushWithNose;
      pt.copySprites(goal);
      pt.pushes = 0;
    }
  } else if (goal.status === Status.succeeded && goal.stage < BRING) again(b);
  else if (goal.status === Status.succeeded && goal.stage === BRING && dice(b).percent(50)) {
    goal.stage = PUSH;
    again(b);
  } else overWithPlan(goal);
}

/** It pushes what lies there (sp2, else sp1) with its nose, to somebody. */
export function pushWithNose(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status !== Status.fresh) {
    if (goal.status === Status.succeeded) b.eyes('normal');
    overWithPlan(goal);
  } else if (b.isSpriteInStrongContainer1(goal.sp1)) goal.status = Status.over;
  else {
    Object.assign(pt, { plan: Plan.PushWithNose, times: 0 });
    pt.sp1 = goal.sp2 ?? goal.sp1;
    pt.sp2 = goal.p2;
  }
}

export const PLANS = { [Plan.BringSpriteToSprite]: planBringSpriteToSprite, [Plan.PushWithNose]: planPushWithNose };
export const GOALS = { [Goal.GiveGiftSolo]: giveGiftSolo, [Goal.PushWithNose]: pushWithNose };
