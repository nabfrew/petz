// A pet takes another in its mouth, mostly a mother her baby: it goes there, waits until the other stands still, takes it
// by the neck and carries it off. How a mother washes a baby, and what a baby in need asks its mother for, is here too.
import { isOn, type DeviationId } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, pick, type Brain } from '../brain';
import { isCaseBetween } from '../case-edge';
import { brainOf } from '../events';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { tdiv } from '../../math/petmath';
import { middle, overlap } from '../../toys/geometry';
import { GoalToken, NEXT_STEP, Status, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import type { Point, Sprite } from '../sprites';
import { ANY_WAY, Ball, Event, Goal, Move, NO_THROW, Plan, State } from '../words';
import { WalkFor } from '../walking';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'carry');
const fixed = (b: Brain, id: DeviationId): boolean => isOn(fixesOf(b.pet.run), id);
const letGo = (b: Brain): void => b.detachSprites(NO_THROW, ANY_WAY);

// ---------------------------------------------------------------- the mouth at the neck

/** Pixels that the other may move meanwhile; how far above its neck it takes hold. */
const STEADY = 15, ABOVE = 20;
const Cue = { there: 0 } as const;
const neckOf = (b: Brain): Point => b.getBallPoint(b.about, brainOf(b.about)?.mapFromUBall(Ball.neck) ?? -1);

function dockAtNeck(b: Brain, enter: boolean, exit: boolean): void {
  const them = b.about, mouth = b.mapFromUBall(Ball.mouth);
  if (enter) {
    [b.neckX, b.neckY] = neckOf(b);
    if (isCaseBetween(b, them)) b.move = Move.stand;
    else {
      b.place = [b.neckX, b.neckY - ABOVE];
      b.vm.pushScriptElements(Word.AlignBallSetup, mouth, ...b.place, Word.End);
      b.move = Move.hop;
    }
    b.pushUAction(b.move);
  }
  if (exit) return;
  const [x, y] = neckOf(b);
  if (Math.abs(x - b.neckX) > STEADY || Math.abs(y - b.neckY) > STEADY) { b.setPlanStepStatus(Status.failed); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.there)) {
    const at = b.getBallPoint(b.sprite, mouth), [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), dx = b.place[0] - at[0], dy = b.place[1] - at[1];
    b.setDrawRect([left + dx, top + dy, right + dx, bottom + dy]);
  }
  if (result & 1) b.setPlanStepStatus(b.move === Move.stand ? Status.failed : Status.succeeded);
}

// ---------------------------------------------------------------- the plan

/** What the plan is for (purpose): to take the other up, or to carry off what it has already. */
export const Carry = { take: 0, away: 1 } as const;
/** Steps, times four, with some of their phases. */
const Step = {
  goThere: 0, going: 1, isThere: 2, wait: 4, waiting: 5, waited: 6, dock: 8, missed: 11, pickUp: 12, hasIt: 14, dropped: 15,
  carry: 16, carrying: 17, putDown: 20, isDown: 24, lookUp: 28, holdDown: 32, done: 36,
} as const;
const TRIES = 3;
/** Poses in which the other can be taken up: on its feet, or lying in one way. */
const STILL = [1, 2, 23];
/** Off the edges of the screen, and off the door. */
const MARGIN = 300, ASIDE = [50, 100] as const;

/** Once it is out of the picture it comes back in by itself; then it goes on with the other in its mouth. */
function isLost(b: Brain, plan: PlanToken): boolean {
  if (overlap(b.getSpriteDrawRect1(b.sprite), b.screen())) return false;
  plan.cameBack = b.comeBackOnScreen() ? 1 : 0;
  if (plan.cameBack) b.gm.setupGoToStep(plan, Step.carry);
  return !!plan.cameBack;
}

/**
 * Somebody holds the place it is to be carried to, or it is shut away. In the original "nobody" counted as somebody
 * (OB-340): whatever place was given, the other was never carried there.
 */
const isTaken = (b: Brain, plan: PlanToken): boolean =>
  plan.sp1 !== null && (!fixed(b, 'OB-340') || b.isSpriteInContainer1(plan.sp1) || b.getSpriteHoldingSprite1(plan.sp1) !== null);

/** Where to with it: to the place that was given; else away from the door it came out of; else anywhere. */
function setOff(b: Brain, plan: PlanToken): void {
  const chance = dice(b), [left, top, right, bottom] = b.screen();
  b.resetLocomoteVariables0();
  b.headFollows = 1;
  b.atLeastAStep = 1;
  if (plan.sp1 !== null) {
    b.nearEnough = tdiv(b.reach, 2);
    b.locomoteToSprite1(plan.p1);
  } else if (plan.purpose === Carry.away) {
    const aside = (): number => { const ahead = chance.range(...ASIDE), back = chance.range(-ASIDE[1], -ASIDE[0]); return pick(chance, [back, ahead])!; };
    let [x, y] = middle(b.pickDoor()?.rect ?? [left, top, right, bottom]);
    x += aside();
    y += aside();
    if (x - left <= MARGIN) x += MARGIN;
    if (right - x <= MARGIN) x -= MARGIN;
    if (y - top <= MARGIN) y += MARGIN;
    if (bottom - y <= MARGIN) y -= MARGIN;
    b.walkFor = WalkFor.carrying;
    b.nearEnough = b.reach;
    if (plan.cameBack) b.setsOff = 1;
    b.locomoteToPoint2(x, y);
  } else {
    const y = chance.range(top, bottom);
    b.locomoteToPoint2(chance.range(left, right), y);
  }
}

/**
 * onlyTake: 1 when it is only to take it up. pinsDown: 1 and then to hold it down with a paw. tries: to take hold. In the
 * original every try counted as the first (OB-24), and a mother tried again to take the baby that hung from her mouth
 * already, for which it mostly hangs too far off (OB-62): for ever.
 */
export function planCarryPet(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, other = brainOf(them);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.notedToo = 0;
    plan.cameBack = 0;
    if (fixed(b, 'OB-24')) plan.tries = 0;
    if (plan.purpose === Carry.away) { gm.setupGoToStep(plan, Step.carry); return; }
    if (fixed(b, 'OB-62') && them !== null && b.getPetIAmCarrying() === them) {
      gm.setupGoToStep(plan, plan.onlyTake !== 1 ? Step.carry : plan.pinsDown === 1 ? Step.lookUp : Step.done);
      return;
    }
  }
  switch (plan.step) {
    case Step.goThere:
      if (!fixed(b, 'OB-24')) plan.tries = 0;
      b.resetLocomoteVariables0();
      b.headFollows = 1;
      b.screenPart = 2;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.going: if (isLost(b, plan)) return; break;
    case Step.isThere: if (plan.onlyTake === 1) { gm.setupGoToStep(plan, Step.dock); return; } break;
    case Step.wait: b.waitAndWatchSprite3(them, Move.stand, 1); break;
    case Step.waiting:
      if ((other && STILL.some((pose) => other.vm.startPose === other.mapFromUNeutral(pose))) || b.getIsNewbornOf(them as Sprite | null)) {
        b.resetStack(Reset.AfterAction, 5);
        gm.setupGoToStep(plan, Step.dock);
        return;
      }
      if (isLost(b, plan)) return;
      break;
    case Step.waited: if (plan.stepTicks14 > 15) gm.planFailure(); else gm.setupGoToStep(plan, Step.wait); return;
    case Step.dock:
      b.resetDockingVariables0();
      b.about = them;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.carryPetDock);
      break;
    case Step.missed: {
      const tries = plan.tries + 1;
      plan.tries = tries;
      if (tries > TRIES) gm.planFailure(); else gm.setupGoToStep(plan, Step.goThere);
      return;
    }
    case Step.pickUp:
      plan.goto = 0;
      b.resetPickUpVariables0();
      b.pickUpSprite4(them, Move.takeByNeck, 0, 0);
      break;
    case Step.hasIt: if (plan.onlyTake === 1) { gm.setupGoToStep(plan, plan.pinsDown === 1 ? Step.lookUp : Step.done); return; } break;
    case Step.dropped: if (plan.ticks14 < 20) gm.setupGoToStep(plan, Step.goThere); else gm.planFailure(); return;
    case Step.carry:
      plan.goto = 0;
      if (isTaken(b, plan)) plan.sp1 = null;
      setOff(b, plan);
      break;
    case Step.carrying:
      if (isTaken(b, plan)) { plan.sp1 = null; gm.setupGoToStep(plan, Step.carry); return; }
      if (plan.stepTicks14 > 8 && plan.purpose === Carry.away) { gm.setupGoToStep(plan, Step.putDown); return; }
      break;
    case Step.putDown:
      plan.goto = 0;
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.isDown:
      if (plan.sp1 !== null) other?.pushEvent(Event.dropIn, plan.sp1, null);
      succeed(b);
      return;
    case Step.lookUp:
      if (dice(b).percent(50)) b.lookAtUser();
      b.playUAction4(Move.look, 0, plan.sp1, them, true);
      break;
    case Step.holdDown:
      b.resetPickUpVariables0();
      b.lookForward();
      b.takesWith = b.mapFromUBall(Ball.frontPaw);
      if (other) other.noted = 1;
      b.pickUpSprite4(them, Move.holdDown, 0, 0);
      break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.CarryPet) return;
  const phase = plan.step % 4;
  if (phase === 1) { if (b.isSpriteInContainer1(them) || b.isSpriteBeingHeldByCursor1(them) || other?.behindDoor) gm.planFailure(); }
  else if (phase === 2) { plan.status = NEXT_STEP; gm.updatePlan(plan); } else if (phase === 3) gm.planFailure();
}

export function carryPet(_b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    pt.plan = Plan.CarryPet;
    [pt.purpose, pt.onlyTake, pt.pinsDown] = [goal.purpose, goal.onlyTake, 0];
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

// ---------------------------------------------------------------- washing the baby

const Wash = { hold: 0, lick: 4, take: 8, done: 12 } as const;

export function planGroomCapturedSprite(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Wash.hold: b.playUAction4(Move.holdDown, 0, plan.sp1, plan.sp2, true); break;
    case Wash.lick:
      b.lookAtSprite1(plan.sp2);
      b.playUAction4(Move.lick, 0, plan.sp1, plan.sp2, true);
      break;
    case Wash.take:
      b.resetPickUpVariables0();
      b.pickUpSprite4(plan.sp2, Move.takeFromPaw, 0, 0);
      break;
    case Wash.done: succeed(b); return;
  }
  endStep(b, plan, Plan.GroomCapturedSprite);
}

const TAKE = 0, WASH = 1, BRING_BACK = 2;

export function groomCapturedSprite(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  const carryOut = (plan: number, ...orders: [number, number, number]): void => { pt.plan = plan; pt.sp2 = goal.sp2; [pt.purpose, pt.onlyTake, pt.pinsDown] = orders; };
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === TAKE) { letGo(b); carryOut(Plan.CarryPet, Carry.take, 1, 1); }
    else if (goal.stage === WASH) { b.lookAtSprite1(goal.sp2); carryOut(Plan.GroomCapturedSprite, Move.lick, 1, 0); }
    else if (goal.stage === BRING_BACK) carryOut(Plan.CarryPet, Carry.away, 0, 0);
  } else if (goal.status === Status.succeeded && goal.stage < BRING_BACK) { goal.stage++; again(b); }
  else if (goal.status === Status.succeeded || goal.status === Status.failed) { letGo(b); goal.status = Status.over; }
}

// ---------------------------------------------------------------- what a baby asks for

/** It calls its mother, who leaves off whatever she does. `goal`: to follow it, to stay, to carry it off (or out of the door), else to come. */
export function callMother(b: Brain, goal: number): void {
  const mother = b.findPetById(b.motherId), me = b.sprite;
  if (!mother) return;                              // (the original ends with an error: OB-400)
  const { gm } = mother, ask = (what: number, priority: number, ...orders: number[]): void => gm.addGoal(new GoalToken(what, priority, null, me, ...orders));
  gm.deleteAllGoalsBeyondIndex(-1, false);
  letGo(mother);
  if (goal === Goal.FollowSprite) ask(Goal.FollowSprite, 99, 0, Move.speak);
  else if (goal === Goal.Pause) gm.addGoal(new GoalToken(Goal.Pause, 99, null, null, 3));
  else if (goal === Goal.CarryPet || goal === Goal.EnterPetDoor) {
    if (goal === Goal.CarryPet) ask(Goal.CarryPet, 99, Carry.take, 0, 0);
    ask(Goal.CarryPet, 100, Carry.take, 1);
    ask(Goal.EnterPetDoor, 99);
  } else ask(Goal.GoToSprite, 99);
  mother.lookAtSprite1(me);
}

export const STATES = { [State.carryPetDock]: dockAtNeck };
export const PLANS = { [Plan.CarryPet]: planCarryPet, [Plan.GroomCapturedSprite]: planGroomCapturedSprite };
export const GOALS = { [Goal.CarryPet]: carryPet, [Goal.GroomCapturedSprite]: groomCapturedSprite };
