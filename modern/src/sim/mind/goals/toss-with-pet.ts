// Two pets throw a toy to each other. The one that has it stands in the corner and calls the other, which places itself so that its paws
// are where the toy comes down; then they throw and catch in turns.
import { normAngle, tdiv } from '../../math/petmath';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed, takeHoldOf } from '../plans';
import type { Point, Thing } from '../sprites';
import { ANY_WAY, Ball, Event, Goal, Move, NO_THROW, Plan, State } from '../words';

const HEAD_TURNS = 2500;
const letGo = (b: Brain): void => b.detachSprites(NO_THROW, ANY_WAY);
const takeInPaws = (b: Brain): void => b.attachSprite(b.about, b.mapFromUBall(Ball.frontPaw), 0, -1, null, 1, 0);

/** Its first pose and the one it throws from, by the numbers that both kinds have poses for. */
const Pose = { stands: 1, isReady: 26 } as const;

/** happened: it has it between its paws and throws. */
function toss(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = b.vm.startPose === b.mapFromUNeutral(Pose.isReady) ? 1 : 0;
    if (b.happened) b.pushUAction(Move.throwUp); else b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.stands));
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  letGo(b);
  if (b.happened) { b.newState(State.tossee); return; }
  b.happened = 1;
  takeInPaws(b);
  b.pushUAction(Move.sitUpToThrow);
  b.pushUAction(Move.throwUp);
  b.popScript();
}

/** The other has so much of its throw left when the toy is on its way. */
const ON_ITS_WAY = 4;
/** happened: it has looked at least once. */
function wait(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = 0;
    b.setHeadTracking(1, b.about, 1, HEAD_TURNS, 0);
    b.pushUAction(Move.idleCat);
  }
  if (exit) return;
  const [played, result] = b.popScript(), other = brainOf(b.other);
  if (played) return;
  if (b.happened && other?.sm.cur === State.tosser && other.happened) {
    b.lookForward();
    if (other.vm.cur.count - other.vm.cur.cursor === ON_ITS_WAY) { b.newState(State.tosseeCatch); return; }
  }
  if (!(result & 1)) return;
  b.happened = 1;
  b.pushUAction(Move.idleCat);
  b.popScript();
}

/** count: for how many frames. */
function catchIt(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.count = 0;
    b.resetStack(Reset.AtOnce, 5);
    b.supressNextAutoTransition();
    b.pushUAction(Move.catchToss);
    b.pushUAction(Move.sitDownWithIt);
  }
  if (exit) return;
  b.count += 1;
  if (b.count === 2) {
    b.lookForward();
    const other = brainOf(b.other);
    if (other) letGo(other);
    takeInPaws(b);
    b.setUsed(b.about);
  }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (petDraws(b, 'tosses').percent(15)) b.setPlanStepStatus(Status.succeeded); else b.newState(State.tosser);
}

/** Where a ball of its body is at the end of a throw when `own` was at a place at its beginning. */
const inTheThrow = (b: Brain, facing: number, at: Point, ball: number, own: number): Point =>
  b.getBallPointAfterSimulation(b.mapFromUBall(ball), b.mapFromUAction(Move.wholeToss), -1, facing, at, b.mapFromUBall(own));

const Step = {
  toCorner: 0, turn: 4, notTurned: 7, call: 8, watch: 12, wait: 16, waiting: 17, waited: 18, play: 20, done: 24,
  measure: 40, goThere: 44, lineUp: 48, notInLine: 51, playToo: 52, playedToo: 56,
} as const;

/** part: 0 for the one that is called. place of both: where the toy comes down. */
export function planTossSpriteWithPet(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: toy, sp2: them } = plan, other = brainOf(them), goTo = (step: number): void => gm.setupGoToStep(plan, step);
  const tryAgain = (step: number): void => { if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(step); };
  const begin = (what: Thing): void => {
    b.other = them;
    b.resetStack(Reset.AfterAction, 5);
    const hasIt = what !== null && b.amIAttachedToSprite1(what);
    b.about = hasIt ? what : b.getWhatThisSpriteIsHolding1(them);
    b.newState(hasIt ? State.tosser : State.tossee);
  };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === 0) { goTo(Step.measure); return; }
  }
  switch (plan.step) {
    case Step.toCorner: {
      const [left, , , bottom] = b.pet.run.playpen;
      plan.goto = 0;
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToPoint2(left + 50, bottom - 150);
      break;
    }
    case Step.turn:
      if (Math.abs(-64 - b.getSpriteRotation1(b.sprite)) < 10) { goTo(Step.call); return; }
      b.bounceToRotation1(-64);
      break;
    case Step.notTurned: tryAgain(Step.turn); return;
    case Step.call:
      b.place = inTheThrow(b, b.getSpriteRotation1(b.sprite), b.getBallPoint(b.sprite, b.mapFromUBall(Ball.brow)), Ball.frontPaw, Ball.brow);
      b.pushEventTo(them, Event.throwsTo, toy, b.sprite);
      goTo(Step.watch);
      return;
    case Step.watch:
    case Step.wait: b.waitAndWatchSprite3(them, Move.stand, 0); break;
    case Step.waiting:
      if (!other || other.gm.activeGoalToken().pt.step < Step.playToo) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Step.play);
      return;
    case Step.waited: goTo(Step.wait); return;
    case Step.play: begin(toy); break;
    case Step.done:
    case Step.playedToo: succeed(b); return;

    case Step.measure: {
      const facing = normAngle(b.getSpriteRotation1(them) + 128);
      plan.facing = facing;
      b.place = inTheThrow(b, facing, other ? [other.place[0], other.place[1]] : [0, 0], Ball.brow, Ball.frontPaw);
      goTo(Step.goThere);
      return;
    }
    case Step.goThere:
      plan.goto = 0;
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 2);
      b.looksAtOnWay = them;
      b.locomoteToPoint2(...b.place);
      break;
    case Step.lineUp:
      b.dockSpot.place(...b.place);
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = b.mapFromUBall(Ball.brow);
      b.dockFacing = plan.facing;
      b.bounceDockToSprite2(b.dockSpot, -1);
      if (plan.plan !== Plan.TossSpriteWithPet) return;
      b.lookAtSprite1(them);
      break;
    case Step.notInLine: tryAgain(Step.lineUp); return;
    case Step.playToo: begin(null); break;
  }
  if (plan.plan !== Plan.TossSpriteWithPet) return;
  if (plan.step % 4 !== 1) { endStep(b, plan, Plan.TossSpriteWithPet); return; }
  const isOutOfReach = (thing: Thing): boolean => b.isSpriteInContainer1(thing) || b.isSpriteBeingHeldByCursor1(thing);
  if (isOutOfReach(them) || other?.behindDoor || (plan.step >= Step.wait && other?.gm.activeGoalToken().pt.plan !== Plan.TossSpriteWithPet) || isOutOfReach(toy)) gm.planFailure();
}

const GET_IT_OUT = 0, TAKE_IT = 1, TOSS = 2;
/** Gets hold of a thing by what stands between: out of what it is in, then into its mouth. True: it has it. */
export function getHoldFirst(b: Brain, goal: GoalToken): boolean {
  const { pt, sp1: thing } = goal;
  goal.stage = b.isSpriteInContainer1(thing) ? GET_IT_OUT : b.hangsFrom !== thing ? TAKE_IT : TOSS;
  if (goal.stage === GET_IT_OUT) pt.plan = Plan.SwatSprite; else if (goal.stage === TAKE_IT) takeHoldOf(b, pt, thing);
  return goal.stage === TOSS;
}
/** part: 0 for the one that is called. */
export function tossSpriteWithPet(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.part !== 0 && b.isSpriteInStrongContainer1(goal.sp1)) { goal.status = Status.over; return; }
    if (goal.part !== 0 && !getHoldFirst(b, goal)) return;
    goal.stage = TOSS;
    goal.pt.plan = Plan.TossSpriteWithPet;
    goal.pt.part = goal.part;
  } else if (goal.status === Status.succeeded && goal.stage < TOSS) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.tosser]: toss, [State.tossee]: wait, [State.tosseeCatch]: catchIt };
export const PLANS = { [Plan.TossSpriteWithPet]: planTossSpriteWithPet };
export const GOALS = { [Goal.TossSpriteWithPet]: tossSpriteWithPet };
