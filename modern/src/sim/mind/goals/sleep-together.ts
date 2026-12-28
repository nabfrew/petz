// Two that love each other, or a child and its parent, sleep side by side: the one finds a place and lies down, the other comes to it.
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endPetStep, overWithPlan, succeed } from '../plans';
import type { Thing } from '../sprites';
import { Ball, Event, Goal, Move, Plan } from '../words';
import { ballOfPet } from './face-to-face';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'sleeps beside');

/** The one is drawn behind the other. */
function drawBehind(b: Brain | null, other: Thing): void {
  if (b) Object.assign(b, { drawnWith: other, drawnHow: other !== null ? 3 : -1 });
}

const Step = {
  findPlace: 0, isThere: 2, turn: 4, notTurned: 7, sleep: 8, sleeping: 9, slept: 12, disturbed: 24, wokeUp: 28,
  wait: 40, comeNear: 44, comingNear: 45, lieDown: 48, missed: 51, sleepToo: 52, sleepingToo: 53, sleptToo: 56,
} as const;
/** inPlace: they do this where they are, and the other is told what to do, not asked. */
const AT_ONCE = 1;

/** part: 0 for the one that comes to the other. isTired: 1 when they are very tired. */
export function planSleepTogether(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step), isTired = plan.isTired !== 0;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === 0) { goTo(Step.wait); return; }
    if (plan.inPlace === AT_ONCE) { goTo(Step.sleep); return; }
  }
  const sleep = (): void => b.playUAction4(isTired ? Move.sleepDeeply : Move.sleep, 0, them, them, true);
  switch (plan.step) {
    case Step.findPlace: {
      const chance = dice(b), room = b.reach * 2, [left, , right, bottom] = b.screen();
      b.resetLocomoteVariables0();
      b.setsOff = chance.percent(25) ? 1 : 0;
      const x = chance.range(left + room, right - room);
      b.locomoteToPoint2(x, chance.range(b.areaHorizonAt(x, 0) + room, bottom - room));
      break;
    }
    case Step.isThere:
      if (Math.abs(b.getSpriteRotation1(b.sprite)) < 32) { goTo(Step.sleep); return; }
      plan.way = dice(b).range(-32, 32);
      break;
    case Step.turn:
      b.lookForward();
      b.bounceToRotation1(plan.way);
      break;
    case Step.notTurned: if (plan.stepTicks14 <= 10) goTo(Step.turn); else gm.planFailure(); return;
    case Step.sleep:
      if (plan.inPlace === AT_ONCE) b.addGoalTo(them, new GoalToken(Goal.SleepTogether, gm.activeGoalToken().priority, b.sprite, b.sprite, 0, plan.isTired, plan.inPlace));
      else b.pushEventTo(them, isTired ? Event.comeAndSleepDeeply : Event.comeAndSleep, null, b.sprite);
      sleep();
      break;
    case Step.sleepToo: sleep(); break;
    case Step.sleeping:
    case Step.sleepingToo: if (plan.inPlace === AT_ONCE && b.getSpriteHoldingSprite1(plan.sp1) !== null) { goTo(Step.disturbed); return; } break;
    case Step.slept:
    case Step.wokeUp:
    case Step.sleptToo: succeed(b); return;
    case Step.disturbed:
      b.resetStack(Reset.AtOnce, 5);
      b.supressNextAutoTransition();
      b.playUAction4(Move.startle, 0, plan.sp1, them, true);
      break;

    case Step.wait:
      b.playUAction4(Move.stand, 0, them, them, true);
      b.eyes('tired');
      break;
    case Step.comeNear:
      b.resetLocomoteVariables0();
      Object.assign(b, { looksAround: 0, nearEnough: b.reach, setsOff: 1, offBy: 32, along: -2 * b.reach });
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.comingNear: if (plan.stepTicks14 > 5) { gm.planFailure(); return; } break;
    case Step.lieDown: {
      plan.goto = Step.wait;
      const chance = dice(b), itsWay = b.getSpriteRotation1(them);
      const [mine, theirs] = chance.percent(50) ? [Ball.frontFoot, Ball.otherFrontFoot] : [Ball.otherFrontFoot, Ball.frontFoot], isOther = theirs === Ball.otherFrontFoot;
      if (isOther ? itsWay < 0 : itsWay > 0) drawBehind(b, them); else drawBehind(brainOf(them), b.sprite);
      b.dockSpot.place(...b.projectPointGivenRotation(ballOfPet(b, them, theirs), itsWay, isOther ? 10 : -10, 0, 0));
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = b.mapFromUBall(mine);
      b.dockNear = 20;
      b.dockFacing = chance.range(-15, 15);
      b.bounceDockToSprite2(them, b.mapFromUBall(Ball.place));
      break;
    }
    case Step.missed: goTo(Step.comeNear); return;
  }
  endPetStep(b, plan, Plan.SleepTogether);
}

export function sleepTogether(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    Object.assign(goal.pt, { plan: Plan.SleepTogether, part: goal.part, isTired: goal.isTired });
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.SleepTogether]: planSleepTogether };
export const GOALS = { [Goal.SleepTogether]: sleepTogether };
