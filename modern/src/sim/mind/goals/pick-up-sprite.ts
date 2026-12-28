// A pet gets hold of a thing: goes to it and picks it up, or leaps on it when it moves. What lies on the ground below a ledge
// a dog reaches for from up there.
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { attributeOf, isMouse, isPet, type Thing } from '../sprites';
import { WalkFor } from '../walking';
import { ANY_WAY, Age, Attr, Ball, Move, NO_THROW, Need, Plan, Species, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'picks-up');
const isDog = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.dog;

// ---------------------------------------------------------------- from a ledge

/** The steps that both plans have for it. */
const Ledge = { goToEdge: 36, dock: 40, noRoom: 43, reachDown: 44, done: 48 } as const;

/** What it has to do about the ledge that a thing is on: nothing special, reach down for it, or let it be; only grown dogs can. */
function whatOfLedge(b: Brain, plan: PlanToken): 'none' | 'reach' | 'cannot' {
  const ledge = b.ledgeOf(plan.sp1);
  if (ledge === null) return 'none';
  if (!isDog(b) || b.getPetBiorhythm2(Need.age) < Age.juvenile) return 'cannot';
  plan.ledge1 = ledge;
  return ledge.reachDown ? 'reach' : 'none';
}

/** A step of these: whether the plan is over with it. */
function reachFromLedge(b: Brain, plan: PlanToken): boolean {
  const thing = plan.sp1;
  switch (plan.step) {
    case Ledge.goToEdge: {
      if (plan.plan === Plan.PickUpSprite) plan.goto = 0;
      const [x, y] = b.getSpriteLocation1(thing), beside = x - 25;
      b.dockSpot.place(beside, b.areaHorizonAt(beside, y) + 5);
      b.resetLocomoteVariables0();
      b.facesFrom = 100;
      b.facesTo = -100;
      b.looksAtOnWay = thing;
      b.locomoteToSprite1(b.dockSpot);
      return false;
    }
    case Ledge.dock:
      plan.goto = 0;
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.frontFoot);
      b.dockFacing = 128;
      b.bounceDockToSprite2(b.dockSpot, -1);
      return false;
    case Ledge.noRoom: if (plan.stepTicks14 > 10) b.gm.planFailure(); else b.gm.setupGoToStep(plan, Ledge.dock); return true;
    case Ledge.reachDown:
      plan.goto = 0;
      b.leanOnLedge2(plan.ledge1, thing);
      return false;
    case Ledge.done: succeed(b); return true;
  }
  return false;
}

// ---------------------------------------------------------------- it picks it up

const Step = {
  goThere: 0, going: 1, there: 2,
  /** From its walk, when all fits; or with a hop. */
  glide: 4, glided: 6, glideFailed: 7, dock: 8, dockFailed: 11,
  pickUp: 12, pickedUp: 14, pounce: 16, pounceFailed: 19,
  fromPaw: 20, fromPawTaken: 22,
  /** Another has it: it waits. */
  waitForIt: 24, waiting: 25, waited: 26, done: 28,
} as const;
/** waited: how long. keeps: 0 to have it; 1 to keep it to itself: to eat it. byEnd: which end to take it by. */

/** It is going to eat it, and then there is nothing the plan or its goal could be about. A pet or a mouse is not eaten. */
function forgetIfEaten(b: Brain, plan: PlanToken): void {
  if (plan.keeps === 1 && (isPet(plan.sp1) || isMouse(plan.sp1))) plan.keeps = 0;
  if (plan.keeps !== 1) { plan.goto = Step.goThere; return; }
  const goal = b.gm.activeGoalToken();
  if (plan.sp1 === goal.sp1 && goal.sp1 !== null) goal.sp1 = null;
  if (plan.sp1 !== null) plan.sp1 = null;
}

function walkToIt(b: Brain, plan: PlanToken): void {
  const thing = plan.sp1;
  b.detachSprites(NO_THROW, ANY_WAY);
  b.resetLocomoteVariables0();
  b.setsOff = dice(b).percent(10) ? 1 : 0;
  if (b.areWeAsleep()) b.says = 0;
  if (plan.keeps === 0) b.walkFor = WalkFor.sniffing;
  b.headFollows = 1;
  if (!b.canISnagHang() && b.getSpriteHoldingSprite1(thing) !== null) b.offBy = 32;
  if (plan.triedBefore && b.isShelfHere() && b.isSpriteJuxtaposedWithShelf1(thing, true) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, true)) b.atLeastAStep = 1;
  b.screenPart = 2;
  b.locomoteToSprite1(plan.p1);
}

export function planPickUpSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  /** What cannot snatch a thing away waits for it to be let go. */
  const snatches = b.canISnagHang();
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.triedBefore = 0;
  }
  switch (plan.step) {
    case Step.goThere: {
      const ledge = thing === null ? 'cannot' : whatOfLedge(b, plan);
      if (ledge === 'cannot') { gm.planFailure(); return; }
      if (ledge === 'reach') { goTo(Ledge.goToEdge); return; }
      if (b.amIAttachedToSprite1(thing)) {
        if (b.holdsBy === b.mapFromUBall(Ball.mouth)) { goTo(Step.done); return; }
        if (b.holdsBy === b.mapFromUBall(Ball.frontPaw)) { goTo(Step.fromPaw); return; }
      }
      walkToIt(b, plan);
      break;
    }
    case Step.going: if (b.mayGlide === 1 && b.getSpriteSpeed1(thing) === 0) { goTo(Step.glide); return; } break;
    case Step.there: {
      const holder = snatches ? null : b.getSpriteHoldingSprite1(thing);
      if (holder !== null && holder !== b.sprite) {
        plan.waited = 0;
        goTo(Step.waitForIt);
      } else goTo(b.getSpriteSpeed1(thing) > 5 && b.canIPounce() ? Step.pounce : Step.dock);
      return;
    }
    case Step.glide:
      plan.goto = Step.goThere;
      b.resetDockingVariables0();
      b.dockTakes = 1;
      b.blendDockToSprite1(thing);
      break;
    case Step.glided:
    case Step.pickedUp:
    case Step.fromPawTaken: goTo(Step.done); return;
    case Step.glideFailed: goTo(Step.goThere); return;
    case Step.dockFailed:
    case Step.pounceFailed:
      plan.triedBefore = 1;
      goTo(Step.goThere);
      return;
    case Step.dock:
      plan.goto = Step.goThere;
      b.resetDockingVariables0();
      b.dockMove = Move.leanIn;
      b.bounceDockToSprite2(thing, -1);
      break;
    case Step.pickUp:
    case Step.fromPaw: {
      if (plan.step === Step.pickUp && thing === null) { gm.planFailure(); return; }
      b.resetPickUpVariables0();
      b.takesByEnd = plan.byEnd;
      forgetIfEaten(b, plan);
      const isLying = plan.step === Step.fromPaw && isDog(b) && b.isThisADogLieDownNeutral(b.vm.startPose);
      b.pickUpSprite4(thing, plan.step === Step.pickUp ? Move.takeByNeck : isLying ? Move.takeFromPawLying : Move.takeFromPaw, null, plan.keeps !== 0);
      break;
    }
    case Step.pounce:
      plan.goto = Step.goThere;
      b.resetDockingVariables0();
      b.pounceOnSprite1(thing);
      break;
    case Step.waitForIt: b.playUAction4(Move.waitForIt, 0, thing, plan.sp2, true); break;
    case Step.waiting:
      if (b.getSpriteHoldingSprite1(thing) === null || b.getDistanceToSprite1(thing) > b.reach * 2) {
        b.resetStack(Reset.AfterAction, 5);
        goTo(Step.goThere);
        return;
      }
      plan.waited = plan.waited + 1;
      if (plan.waited > 14 * b.mapTraitToRange(Trait.independence, 8, 2)) {
        b.resetStack(Reset.AfterAction, 5);
        gm.planFailure();
        return;
      }
      break;
    case Step.waited: goTo(Step.waitForIt); return;
    case Step.done: succeed(b); return;
    default: if (reachFromLedge(b, plan)) return;
  }
  if (plan.plan !== Plan.PickUpSprite) return;
  if (plan.step % 4 === 1 && plan.sp1 !== null) {
    const holder = b.getSpriteHoldingSprite1(plan.sp1);
    if (holder !== b.sprite && (b.isSpriteInContainer1(plan.sp1) || (holder !== null && snatches))) { gm.planFailure(); return; }
  }
  endStep(b, plan, Plan.PickUpSprite);
}

// ---------------------------------------------------------------- it leaps on it

const Leap = { goNear: 0, pounce: 4, missed: 7, done: 8 } as const;

export function planCaptureSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (attributeOf(thing, Attr.size) === 100) { gm.planFailure(); return; }
  }
  switch (plan.step) {
    case Leap.goNear: {
      const ledge = whatOfLedge(b, plan);
      if (ledge === 'cannot') { gm.planFailure(); return; }
      if (ledge === 'reach') { gm.setupGoToStep(plan, Ledge.goToEdge); return; }
      b.resetLocomoteVariables0();
      b.headFollows = 1;
      b.offBy = 64;
      b.screenPart = 2;
      b.setsOff = dice(b).percent(10) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    }
    case Leap.pounce:
      plan.goto = Leap.goNear;
      b.resetDockingVariables0();
      b.pounceOnSprite1(thing);
      break;
    case Leap.missed: gm.setupGoToStep(plan, Leap.goNear); return;
    case Leap.done: succeed(b); return;
    default: if (reachFromLedge(b, plan)) return;
  }
  if (plan.plan !== Plan.CaptureSprite) return;
  if (plan.step % 4 === 1 && isBeyondReach(b, thing)) gm.planFailure(); else endStep(b, plan, Plan.CaptureSprite);
}
/** It is in something, or another has it. */
export function isBeyondReach(b: Brain, thing: Thing): boolean {
  const holder = b.getSpriteHoldingSprite1(thing);
  return b.isSpriteInContainer1(thing) || (holder !== null && holder !== b.sprite);
}

export const PLANS = { [Plan.PickUpSprite]: planPickUpSprite, [Plan.CaptureSprite]: planCaptureSprite };
