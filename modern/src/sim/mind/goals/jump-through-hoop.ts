// The player holds up a hoop: it goes up to it, places itself before it and jumps through.
import { tdiv } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import type { Thing } from '../sprites';
import { Ball, Goal, Move, Plan } from '../words';

const Step = { goThere: 0, isThere: 2, lineUp: 4, liningUp: 5, notInLine: 7, jump: 8, jumping: 9, done: 12, giveUp: 16 } as const;

/** The half of the hoop before the pet and the half behind it: which is which changes as it goes through. */
function drawHalves(b: Brain, hoop: Thing, isThrough: boolean): void {
  b.drawnWith = hoop;
  b.drawnHow = hoop === null ? -1 : (b.dockFacing === 64) !== isThrough ? 2 : 1;
  b.toSort = 1;
}

/** x, y: where the hoop was. times: how often it was moved; then for how many frames the pet has been jumping. */
export function planJumpThroughHoop(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: hoop } = plan, chance = petDraws(b, 'hoop');
  if (plan.status === Status.fresh) {
    plan.times = 0;
    plan.status = Status.running;
  }
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.isThere: [plan.x, plan.y] = b.getSpriteLocation1(hoop); break;
    case Step.lineUp: {
      const isLeftward = b.getSpriteRotation1(b.sprite) > 0, [x, y] = b.getSpriteLocation1(hoop);
      plan.goto = 0;
      b.lookForward();
      b.eyeTrackSprite1(hoop);
      b.resetDockingVariables0();
      b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.dockFacing = chance.range(-10, 10) + (isLeftward ? 64 : -64);
      b.ownBall = b.mapFromUBall(isLeftward ? Ball.nose : Ball.docking);
      b.dockSpot.place(x, y + 25);
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.liningUp: {
      const [x, y] = b.getSpriteLocation1(hoop), moved = plan.times;
      if (x === plan.x && y === plan.y) break;
      if (moved <= 2 && !chance.percent(70)) {
        plan.times = moved + 1;
        gm.setupGoToStep(plan, Step.goThere);
      } else gm.setupGoToStep(plan, Step.giveUp);
      return;
    }
    case Step.notInLine: if (plan.stepTicks14 > 10) gm.planFailure(); else gm.setupGoToStep(plan, Step.lineUp); return;
    case Step.jump:
      plan.times = 0;
      drawHalves(b, hoop, false);
      b.playUAction4(Move.jumpThrough, 0, hoop, plan.sp2, true);
      break;
    case Step.jumping: {
      const frames = plan.times + 1;
      plan.times = frames;
      if (frames > 2) drawHalves(b, hoop, true);
      break;
    }
    case Step.done: succeed(b); return;
    case Step.giveUp: gm.planFailure(); return;
  }
  if (plan.plan === Plan.JumpThroughHoop && plan.step % 4 === 1 && !b.isSpriteBeingHeldByCursor1(hoop)) gm.planFailure(); else endStep(b, plan, Plan.JumpThroughHoop);
}

export function jumpThroughHoop(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    if (!b.isSpriteBeingHeldByCursor1(goal.sp1)) goal.status = Status.over;
    else if (goal.stage === 0) {
      goal.pt.plan = Plan.JumpThroughHoop;
      goal.pt.sp1 = goal.p1;
    }
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = {};
export const PLANS = { [Plan.JumpThroughHoop]: planJumpThroughHoop };
export const GOALS = { [Goal.JumpThroughHoop]: jumpThroughHoop };
