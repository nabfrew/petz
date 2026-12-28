// Fetch: a pet waits for somebody, the player or another pet, to throw a toy (sp1; sp2 is who has it), runs after it, catches it
// or picks it up, and brings it back. Some dogs would rather be chased for it. The thing may also float down from above.
import { Reset } from '../../body/script-player';
import { tdiv } from '../../math/petmath';
import { petDraws, pick, type Brain } from '../brain';
import { distance, goingOn } from '../directions';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, overWithPlan, succeed } from '../plans';
import { CURSOR, attributeOf, isPet, type Point, type Thing } from '../sprites';
import { Pose, WalkFor, isStandingAs } from '../walking';
import { Act, Attr, DogAct, Event, Goal, Move, Plan, Species, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'fetch');
const isDog = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.dog;

const Step = {
  goNear: 0, goingNear: 1,
  beg: 4, begging: 5, begged: 6,
  /** The toy is moved fast in the hand: a dog hops for it. */
  hop: 8, hopping: 9, hopped: 10,
  chase: 12, chasing: 13, reached: 14,
  catchIt: 16, catching: 17, caught: 18, missed: 19,
  bringBack: 20, broughtBack: 22, giveBack: 24, gaveBack: 26,
  waitForThrow: 28, waitingForThrow: 29, waited: 30,
  /** It has it, or lies in wait by it, and wants to be chased. */
  tease: 32, teasing: 33, snatch: 36, snatchFailed: 39, runOff: 40, lookBack: 44, lookingBack: 45, lookedBack: 46,
  pounce: 48, pounceFailed: 51, takeFromPaw: 52, takingFromPaw: 53, taken: 54, takeFailed: 55,
  // something that sails through the air
  getUnder: 56, gettingUnder: 57, watchIt: 60, watchingIt: 61, watchedIt: 62, leap: 64, leaping: 65, leapt: 66, leapFailed: 67, pause: 68, paused: 70,
  done: 72, dockAt: 76, dockFailed: 79, pickUp: 80, pickedUp: 82,
} as const;
/** Of the plan's notes: asked: how often for a throw. wantsChase: to be run after. */

/** Where a thing is, as two notes of a plan keep it. */
const isStillAt = (b: Brain, thing: Thing, x: unknown, y: unknown): boolean => { const at = b.getSpriteLocation1(thing); return at[0] === x && at[1] === y; };
/** After a while each good catch may be the last. */
const hasHadEnough = (b: Brain, plan: PlanToken): boolean => plan.ticks14 > 15 && dice(b).percent(b.mapTraitToRange(Trait.independence, 3, 8));

function takeWithMouth(b: Brain, toy: Thing, move: number): void {
  b.resetPickUpVariables0();
  b.pickUpSprite4(toy, move, null, 0);
}

/** A place below a toy that sails through the air, where it may come down. */
function placeUnder(b: Brain, toy: Thing): Point {
  const [left, , right] = b.screen(), margin = 2 * b.reach, middle = left + tdiv(right - left, 2), hasRoom = left + margin <= right - margin;
  const x = hasRoom ? dice(b).range(left + margin, right - margin) : middle;
  return [x, b.getSpriteLocation1(toy)[1] + b.reach];
}

export function planPlayFetch(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b), { sp1: toy, sp2: thrower } = plan;
  const isHeld = (): boolean => b.isSpriteBeingHeldBySprite2(toy, thrower), hasIt = (): boolean => b.amIAttachedToSprite1(toy);
  const goTo = (step: number): void => gm.setupGoToStep(plan, step);
  /** The same, without playing the present movement to its end. */
  const breakOff = (step: number): void => { b.resetStack(Reset.Blend, 5); goTo(step); };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (toy === null || attributeOf(toy, Attr.size) === 100) { gm.planFailure(); return; }
    plan.wantsChase = chance.percent(20) && isDog(b) ? 1 : 0;
    b.lookAtSprite1(toy);
    if (!isHeld()) { goTo(Step.chase); return; }
  }
  switch (plan.step) {
    // ---- the other has the toy
    case Step.goNear:
      if (hasIt()) { goTo(Step.bringBack); return; }
      b.resetLocomoteVariables0();
      b.nearEnough = 2 * b.reach;
      b.locomoteToSprite1(plan.p1);
      b.pushUAction(Move.playBow);
      break;
    case Step.goingNear:
    case Step.hopping: if (!isHeld()) { breakOff(Step.chase); return; } break;
    case Step.beg:
      plan.goto = Step.goNear;
      b.lookAtSprite1(toy);
      b.playUAction4(begs(b), 1, toy, thrower, true);
      break;
    case Step.begging:
      if (!b.isLocomotionTargetReached(toy)) { goTo(Step.goNear); return; }
      if (!isHeld()) { breakOff(Step.chase); return; }
      if (isDog(b) && b.getSpriteSpeed1(toy) > 100) { breakOff(Step.hop); return; }
      break;
    case Step.begged:
      if (isPet(thrower)) b.pushEventTo(thrower, Event.throwForMe, null, b.sprite);
      if (isHeld()) { breakOff(Step.beg); return; }
      break;
    case Step.hop: b.pushDogAction(DogAct.hopForIt); break;
    case Step.hopped:
    case Step.missed: breakOff(Step.goNear); return;

    // ---- after it
    case Step.chase:
      if (hasIt()) { goTo(Step.bringBack); return; }
      if (attributeOf(toy, Attr.flies) >= 50 && b.getSpriteSpeed1(toy) > 0) { goTo(Step.getUnder); return; }
      b.resetLocomoteVariables0();
      b.runsAfterFast = 1;
      b.noFasterThan = -1;
      if (b.canIPounce()) b.walkFor = WalkFor.fetching;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.chasing:
      if (b.endsWith !== -1) { goTo(Step.catchIt); return; }
      if (isHeld()) { breakOff(Step.goNear); return; }
      if (b.isSpriteBeingHeldByAPetOrMouse1(toy) || b.isSpriteBeingHeldByCursor1(toy)) { breakOff(Step.bringBack); return; }
      if (b.getSpriteSpeed1(toy) < 5) {
        b.walkFor = 0;
        b.noFasterThan = 5;
      }
      break;
    case Step.reached: goTo(b.canIPounce() ? Step.pounce : Step.dockAt); return;
    case Step.catchIt:
      plan.goto = Step.goNear;
      b.resetDockingVariables0();
      b.skidorJumpDockToSprite2(toy, b.endsWith);
      break;
    case Step.catching:
    case Step.leaping: if (isHeld()) { goTo(Step.goNear); return; } break;
    case Step.caught: if (hasHadEnough(b, plan)) { succeed(b); return; } break;
    case Step.pounce:
      plan.goto = Step.goNear;
      b.resetDockingVariables0();
      b.pounceOnSprite1(toy);
      break;
    case Step.takeFromPaw: takeWithMouth(b, toy, Move.takeFromPaw); break;
    case Step.takingFromPaw: if (!hasIt()) { goTo(Step.goNear); return; } break;
    case Step.taken:
    case Step.pickedUp: goTo(Step.bringBack); return;
    case Step.dockAt:
      b.resetDockingVariables0();
      b.dockMove = Move.leanIn;
      b.bounceDockToSprite2(toy, -1);
      break;
    case Step.snatch:
    case Step.pickUp: takeWithMouth(b, toy, Move.takeByNeck); break;
    case Step.snatchFailed:
    case Step.pounceFailed:
    case Step.takeFailed:
    case Step.dockFailed: goTo(Step.goNear); return;

    // ---- back with it
    case Step.bringBack:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach;
      b.atLeastAStep = 1;
      b.offBy = 64;
      b.locomoteToSprite1(plan.p2);
      b.pushUAction(Move.playBow);
      break;
    case Step.broughtBack:
      if (!hasIt()) {
        plan.asked = 0;
        breakOff(Step.waitForThrow);
        return;
      }
      if (plan.wantsChase && chance.percent(50)) { goTo(Step.tease); return; }
      break;
    case Step.giveBack:
      if (!hasIt()) { goTo(Step.waitForThrow); return; }
      if (thrower === CURSOR) b.dropSprite2(Move.putDown, null); else b.throwSprite1(Move.tossOver);
      break;
    case Step.gaveBack:
      if (hasHadEnough(b, plan)) { succeed(b); return; }
      if (plan.wantsChase) {
        [plan.toyX, plan.toyY] = b.getSpriteLocation1(toy);
        [plan.throwerX, plan.throwerY] = b.getSpriteLocation1(thrower);
        goTo(Step.tease);
        return;
      }
      plan.asked = 0;
      break;
    case Step.waitForThrow: {
      [plan.x, plan.y] = b.getSpriteLocation1(toy);
      if (chance.percent(20)) { b.playUAction4(Act.straighten, 0, toy, thrower, true); break; }
      const asks = begs(b);
      b.playUAction4(pick(chance, [asks, Move.wait])!, 1, toy, thrower, true);
      break;
    }
    case Step.waitingForThrow: {
      if (isHeld()) { breakOff(Step.goNear); return; }
      if (distance([plan.x, plan.y], b.getSpriteLocation1(toy)) <= b.reach) break;
      const holder = b.getSpriteHoldingSprite1(toy);
      if (holder === null) { goTo(Step.chase); return; }
      if (!isPet(holder) || b.getActiveGoalOf(holder)?.pt.plan !== Plan.PlayFetch) { gm.planFailure(); return; }
      break;
    }
    case Step.waited:
      if (isPet(thrower)) b.pushEventTo(thrower, Event.throwForMe, null, b.sprite);
      plan.asked = plan.asked + 1;
      goTo(plan.asked >= 2 && chance.percent(b.mapTraitToRange(Trait.independence, 25, 75)) ? Step.done : Step.waitForThrow);
      return;

    // ---- it wants to be chased
    case Step.tease: b.playDogAction4Full(DogAct.tease, 1, toy, thrower); break;
    case Step.teasing:
      if (isHeld() || (!hasIt() && !isStillAt(b, toy, plan.toyX, plan.toyY))) { breakOff(Step.goNear); return; }
      if (!isStillAt(b, thrower, plan.throwerX, plan.throwerY) && b.getDistanceToSprite1(thrower) < 200) {
        if (hasIt()) goTo(Step.runOff); else breakOff(Step.snatch);
        return;
      }
      if (chance.percent(5)) { goTo(Step.done); return; }
      break;
    case Step.runOff:
      b.resetLocomoteVariables0();
      b.runs = 1;
      b.looksAtOnWay = thrower;
      b.locomoteToPoint2(...b.targetACornerToAvoidSprite(thrower));
      break;
    case Step.lookBack: b.waitAndWatchSprite3(thrower, Move.stand, 1); break;
    case Step.lookingBack: if (b.getDistanceToSprite1(thrower) < 2 * b.reach) { goTo(chance.percent(50) ? Step.runOff : Step.lookedBack); return; } break;
    case Step.lookedBack:
      plan.wantsChase = 0;
      goTo(Step.bringBack);
      return;

    // ---- the toy sails through the air
    case Step.getUnder: {
      b.resetLocomoteVariables0();
      const at = placeUnder(b, toy);
      b.runs = 1;
      b.looksAround = 0;
      b.locomoteToPoint2(...at);
      if (plan.plan !== Plan.PlayFetch) return;
      b.lookAtSprite1(toy);
      break;
    }
    case Step.gettingUnder: if (b.getSpriteSpeed1(toy) <= 0) { goTo(Step.chase); return; } break;
    case Step.watchIt: b.waitAndWatchSprite3(toy, Move.lookUp, 0); break;
    case Step.watchingIt: {
      if (b.getSpriteSpeed1(toy) <= 0) { breakOff(Step.chase); return; }
      const [x, y] = b.getSpriteLocation1(b.sprite), [toyX, toyY] = b.getSpriteLocation1(toy), above = y - toyY;
      if (isDog(b) && above < 2 * b.reach && Math.abs(x - toyX) < b.reach && isStandingAs(b, Pose.lying)) { breakOff(Step.leap); return; }
      if (above > 2 * b.reach || above < 25) { goTo(Step.getUnder); return; }
      if (isHeld()) { breakOff(Step.goNear); return; }
      break;
    }
    case Step.watchedIt: goTo(Step.watchIt); return;
    case Step.leap:
      plan.goto = Step.goNear;
      b.resetDockingVariables0();
      b.target = goingOn(b.getSpriteDrawPointLog(toy, 0), b.getSpriteDrawPointLog(toy, 1), 7);
      b.skidorJumpDockToSprite2(toy, Move.leapToCatch);
      break;
    case Step.leapt: if (hasHadEnough(b, plan)) succeed(b); else goTo(Step.bringBack); return;
    case Step.leapFailed: goTo(Step.pause); return;
    case Step.pause: b.waitAndWatchSprite3(toy, Move.stand, 0); break;
    case Step.paused: goTo(Step.getUnder); return;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.PlayFetch) return;
  if (plan.step % 4 === 1 && b.isSpriteInContainer1(toy)) gm.planFailure(); else endStep(b, plan, Plan.PlayFetch);
}
const begs = (b: Brain): number => (b.getIsAdult() ? Move.begForThrow : Move.begForThrowYoung);

const GET_OUT = 0, FETCH = 1;

/** What lies in something is knocked out of it first. */
export function playFetch(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(goal.sp1)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(goal.sp1) ? GET_OUT : FETCH;
    goal.pt.plan = goal.stage === GET_OUT ? Plan.SwatSprite : Plan.PlayFetch;
  } else if (goal.status === Status.succeeded && goal.stage < FETCH) again(b);
  else overWithPlan(goal);
}

export const PLANS = { [Plan.PlayFetch]: planPlayFetch };
export const GOALS = { [Goal.PlayFetch]: playFetch };
