// A child attacks a toy as fiercely as it can, and its mother comes to see. Nobody wishes for it: only a mother might, and
// mothers are not asked (goal-filters.ts), so none of this is seen in the game. sp1 is the toy, sp2 the other of the two.
import type { Brain } from '../brain';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle, tdiv } from '../../math/petmath';
import { GoalToken, NEXT_STEP, Status, type PlanToken } from '../goal-tokens';
import { succeed } from '../plans';
import { Ball, Goal, Move, Plan } from '../words';

/** Who begins with it, and who comes along (part). */
const Part = { comes: 0, begins: 1 } as const;
/** Steps, times four, with some of their phases. */
const Step = {
  call: 0, calling: 1, called: 2, toToy: 4, dock: 8, missed: 11, glare: 12, growl: 16, dash: 24, startle: 28, toBelly: 32, play: 36, done: 48,
  come: 52, watch: 56, watching: 57, watched: 58,
} as const;
const HOLDS_STILL = 4;

const doesThisToo = (b: Brain, plan: PlanToken): boolean => b.getActiveGoalOf(plan.sp2)?.pt.plan === plan.plan;

export function planFierceInfant(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: toy, sp2: them } = plan, other = brainOf(them);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part !== Part.begins) { gm.setupGoToStep(plan, Step.come); return; }
    b.addGoalTo(them, new GoalToken(Goal.FierceInfant, gm.activeGoalToken().priority, b.sprite, b.sprite, Part.comes, 0, 0));
  }
  switch (plan.step) {
    case Step.call: plan.times = 0; b.waitAndWatchSprite3(them, Move.rest, 0); break;
    case Step.calling:
      if (doesThisToo(b, plan)) { gm.setupGoToStep(plan, Step.toToy); return; }
      if (plan.stepTicks14 > 15) { gm.planFailure(); return; }
      break;
    case Step.called: gm.setupGoToStep(plan, Step.call); return;
    case Step.missed: gm.setupGoToStep(plan, Step.toToy); return;
    case Step.toToy:
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.nearEnough = b.reach;
      b.offBy = 32;
      b.vm.headTrackAcuteness = HOLDS_STILL;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.dock: {
      plan.goto = 0;
      b.resetDockingVariables0();
      b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.dockSpot.place(...b.getSpriteLocation1(toy));
      b.ownBall = b.mapFromUBall(Ball.pounceSpot);
      const away = normAngle(b.getAngleBetweenSprites2(b.sprite, toy) + 128);
      if (Math.abs(away - b.getSpriteRotation1(b.sprite)) > 25) b.dockFacing = away;
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.glare: b.eyes('wide_open'); b.playUAction4(Move.playFight, 0, toy, them, true); break;
    case Step.growl: b.eyes('mean'); b.playUAction4(Move.playFight, 0, toy, them, true); break;
    case Step.dash: b.notedToo = 1; b.lookForward(); b.playUAction4(Move.pushWithNose, 0, toy, null, true); break;
    case Step.startle: b.playUAction4(Move.startle, 0, toy, them, true); break;
    case Step.toBelly: {
      b.resetDockingVariables0();
      const [x, y] = b.getBallPoint(them, other?.mapFromUBall(Ball.belly) ?? -1), side = b.getSpriteRotation1(them) > 0 ? 1 : -1;
      b.dockFacing = side * 40;
      b.dockSpot.place(x + side * 15, y);
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.play: b.playMaltoUAction4(351, 352, 0, them); break;
    case Step.done: succeed(b); return;
    case Step.come:
      b.eyes('normal');
      b.resetLocomoteVariables0();
      b.looksAround = 1;
      b.nearEnough = tdiv(b.reach, 2);
      b.theirBall = other?.mapFromUBall(Ball.butt) ?? -1;
      b.offBy = 32;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.watch: b.playUAction4(Move.watchChild, 0, toy, them, true); break;
    case Step.watching:
      if (doesThisToo(b, plan) && b.getActiveGoalOf(them)!.pt.step >= Step.play) {
        b.resetStack(Reset.AfterAction, 5);
        gm.setupGoToStep(plan, Step.play);
        return;
      }
      break;
    case Step.watched: gm.setupGoToStep(plan, Step.come); return;
  }
  if (plan.plan !== Plan.FierceInfant) return;
  const phase = plan.step % 4;
  if (phase === 1) { if (b.isSpriteInContainer1(toy) || b.isSpriteBeingHeldByCursor1(them) || other?.behindDoor || !doesThisToo(b, plan)) gm.planFailure(); }
  else if (phase === 2) { plan.status = NEXT_STEP; gm.updatePlan(plan); } else if (phase === 3) gm.planFailure();
}

export function fierceInfant(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.FierceInfant;
    goal.pt.order = goal.pt.order2 = goal.pt.order3 = goal.order;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.FierceInfant]: planFierceInfant };
export const GOALS = { [Goal.FierceInfant]: fierceInfant };
