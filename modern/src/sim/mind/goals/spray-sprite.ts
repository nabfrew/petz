// It fetches a spray, takes it to another pet and drops it beside it.
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { Ball, Goal, Move, Plan } from '../words';
import { getHoldFirst } from './toss-with-pet';

const Step = { goThere: 0, lineUp: 4, notInLine: 7, drop: 8, done: 12 } as const;

export function planSpraySprite(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.lineUp: {
      const [x, y] = b.getSpriteLocation1(plan.sp2);
      plan.goto = 0;
      b.dockSpot.place(x + b.reach, y);
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.nose);
      b.dockFacing = petDraws(b, 'sprays').range(32, 64);
      b.dockNear = 20;
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.notInLine: if (plan.stepTicks14 > 10) gm.planFailure(); else gm.setupGoToStep(plan, Step.lineUp); return;
    case Step.drop:
      plan.goto = 0;
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.SpraySprite && plan.step % 4 === 1 && plan.step < Step.drop && !b.amIAttachedToSprite1(plan.sp1)) gm.planFailure(); else endStep(b, plan, Plan.SpraySprite);
}

const SPRAY = 2;
export function spraySprite(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (b.isSpriteInStrongContainer1(goal.sp1)) goal.status = Status.over; else if (getHoldFirst(b, goal)) goal.pt.plan = Plan.SpraySprite;
  } else if (goal.status === Status.succeeded && goal.stage < SPRAY) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = {};
export const PLANS = { [Plan.SpraySprite]: planSpraySprite };
export const GOALS = { [Goal.SpraySprite]: spraySprite };
