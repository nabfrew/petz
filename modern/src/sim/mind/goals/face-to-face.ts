// Two pets come together nose to nose and do something that takes two: they greet each other, pass the time, quarrel. One
// begins (part 1) and goes to the other, which comes into the open, turns to it and waits; then each does its half of a duet.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { Reset, Talk } from '../../body/script-player';
import { Channel } from '../../body/fudgers';
import { normAngle, tdiv } from '../../math/petmath';
import { petDraws, type Brain } from '../brain';
import { distance } from '../directions';
import { Cue } from '../docking';
import { brainOf } from '../events';
import { Bond } from '../feelings';
import { makeUpItsMind } from '../friends';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endPetStep, endStep, succeed } from '../plans';
import { CURSOR, isPet, type Point, type Thing } from '../sprites';
import { ANY_WAY, Attr, Ball, Event, Goal, Move, NO_THROW, Need, Plan, Species, State, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'face-to-face');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
/** What a plan has for a movement that was told of none. */
const NO_MOVE = -1;
const HEAD_TURNS = 2500;
/** For the eyes that hang on somebody: how little it takes to turn the head. */
const ATTENTIVE = 4;
/** How far from the way the other faces: not quite nose to nose. */
export const FACING_IT = [120, 136] as const;

/** Where a ball of another pet is. */
export function ballOfPet(b: Brain, pet: Thing, ball: number): Point {
  const them = brainOf(pet);
  return them ? them.getBallPoint(pet, them.mapFromUBall(ball)) : b.getBallPoint(pet, ball);
}

/** Where a pet's nose is when it stands as usual and looks straight ahead. */
function noseAhead(b: Brain): Point {
  const back = b.saveEnvironment(), { vm } = b;
  b.setHeadTracking(0, null, 0, HEAD_TURNS, 0);
  vm.nbs.head = [0, 0, 0];
  b.resetStack(Reset.AtOnce, 5);
  vm.suppress = 1;
  b.pushUAction(Move.stand);
  vm.popScript();
  vm.popScript();
  const nose = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.nose));
  b.restoreEnvironment(back);
  return nose;
}
/** A place so far in front of another pet's nose. */
export function placeBefore(b: Brain, pet: Thing, far: number): Point {
  const nose = brainOf(pet)?.getNosePointIfFacingForward() ?? b.getSpriteLocation1(pet);
  return b.projectPointGivenRotation(nose, b.getSpriteRotation1(pet), 0, far, 0);
}

/** How much of the scene's edge is no good place for the two. */
const MARGIN = 50;
/** Where it has to go so that it can be seen well; null: it is all right where it is, or a newborn. */
function placeInSight(b: Brain): Point | null {
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), [l, t, r, m] = b.pet.run.playpen;
  const isRight = left > r - MARGIN, isLeft = right < l + MARGIN, isBelow = top > m - MARGIN, isAbove = bottom < t + MARGIN;
  if (!(isRight || isLeft || isBelow || isAbove) || b.getIsNewborn()) return null;
  const [x, y] = b.getSpriteLocation1(b.sprite);
  return [isLeft ? l + MARGIN + b.reach : isRight ? r - MARGIN - b.reach : x, isAbove ? t + MARGIN + b.height : isBelow ? m - MARGIN - b.height : y];
}

// ---------------------------------------------------------------- the duet

/** The two halves of what two pets do together: whichever the other has not taken. */
export interface Duet { mine: number; theirs: number; otherIsDone: boolean }

/** For so many frames it waits for the other to begin. */
const PATIENCE = 98;

/** happened: they are at it, one speaks while the other listens. */
function duet(b: Brain, enter: boolean, exit: boolean): void {
  const them = b.other, other = brainOf(them);
  if (enter) {
    Object.assign(b, { mayLook: b.variant, happened: 0, count: 0, partner: them });
    b.duet.otherIsDone = false;
    b.move = other?.move === b.duet.mine ? b.duet.theirs : b.duet.mine;
    // (a dog plays an empty movement for none, OB-610)
    if (b.move === NO_MOVE && isCat(b)) { b.setPlanStepStatus(Status.failed); return; }
    if (b.move !== 0) b.pushUAction(b.move);
  }
  if (exit) {
    b.stopAnySocialDiversion();
    b.partner = null;
    b.vm.fudge.fudgers[Channel.Rotation]!.setDriftTarget(0);
    return;
  }
  b.comeBackOnScreen();
  const { dialog } = b.vm, theirs = other?.vm.dialog ?? Talk.None;
  if (!b.happened) {
    if ((dialog === Talk.Told && theirs === Talk.Listens) || (dialog === Talk.Listens && theirs === Talk.Told)) b.happened = 1;
    else if (++b.count > PATIENCE) { b.setPlanStepStatus(Status.failed); return; }
  }
  if (b.happened && !b.duet.otherIsDone && theirs !== Talk.Told && theirs !== Talk.Listens) { b.setPlanStepStatus(Status.failed); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.looks)) {
    if (them === CURSOR) b.lookAtUser(); else b.setHeadTracking(1, them, Math.abs(b.getSpriteRotation1(b.sprite)) > 96 ? 1 : 0, HEAD_TURNS, 0);
  }
  if (b.cued(Cue.eats)) {
    b.bio[Need.fullness]!.increment(b.mapTraitToRange(Trait.metabolism, 3, 6));
    b.bio[Need.fatness]!.increment(b.mapTraitToRange(Trait.metabolism, 1, 4));
    b.petzinfo.lastFed = b.timeNow();
  }
  if (!(result & 1)) return;
  if (other?.sm.cur === State.maltoscript) other.duet.otherIsDone = true;
  b.setPlanStepStatus(Status.succeeded);
}

// ---------------------------------------------------------------- to wait for the other

/** What it waits for: that the other is in a state, or (byPlan) carries out a plan. way: how it was turned when it began. */
export interface Waiting { until: number; byPlan: boolean; way: number }
export function waitFor(b: Brain, them: Thing, until: number, move: number, byPlan: boolean): void {
  b.about = them;
  b.move = move;
  b.waiting = { until, byPlan, way: 0 };
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.contactee);
}

/** So near is a nose that sniffs at it, in pixels: it looks after it. */
const TICKLES = 30;
/** happened: the other has begun. count: how often it has done move meanwhile, at most ten times. */
function beContacted(b: Brain, enter: boolean, exit: boolean): void {
  const them = b.about, { waiting: { until, byPlan } } = b, look = (at: Thing): void => b.setHeadTracking(1, at, 1, HEAD_TURNS, 0), giveUp = (): void => b.setPlanStepStatus(Status.failed);
  if (enter) {
    Object.assign(b, { mayLook: 0, happened: 0, count: 0 });
    b.waiting.way = b.rotation;
    look(them);
    b.pushUAction(b.move);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), [l, t, r, m] = b.pet.run.playpen;
  if (left >= r || top >= m || right <= l || bottom <= t || b.waiting.way !== b.rotation) { giveUp(); return; }
  const state = brainOf(them)?.sm.cur ?? -1, plan = byPlan ? b.getActiveGoalOf(them)?.pt.plan ?? -1 : -1, isAtIt = (byPlan ? plan : state) === until;
  if (isAtIt) b.happened = 1;
  if ((b.happened && !isAtIt) || state === State.contactee) { giveUp(); return; }
  if (byPlan && b.happened && plan !== Plan.MountSprite) { b.setPlanStepStatus(Status.succeeded); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (!byPlan && until === State.sniffer) {
    const nose = ballOfPet(b, them, Ball.sniffs);
    if (distance(b.getBallPoint(b.sprite, b.mapFromUBall(Ball.nose)), nose) < TICKLES) {
      b.walkSpot.place(...nose);
      look(b.walkSpot);
      if (b.vm.layeredFramesRemaining(2) === 0) b.pushLayeredUAction(Move.twitch, 2, 2);
    } else look(them);
    b.vm.headTrackAcuteness = ATTENTIVE;
  }
  if (!byPlan && until === State.nipper) b.vm.headTrackAcuteness = ATTENTIVE;
  if (!(result & 1)) return;
  if (++b.count > 10) { giveUp(); return; }
  b.pushUAction(b.move);
  b.popScript();
}

// ---------------------------------------------------------------- plans

const Step = {
  comeUp: 0, wait: 4, waiting: 5, waited: 6, toItsNose: 20, stepUp: 24, tooFar: 27, there: 28,
  comeInSight: 40, comeNear: 44, turn: 48, notTurned: 51, letItCome: 52, letsItCome: 53, met: 56,
} as const;
/** apart: how many pixels are to be left between the noses; from 100 on it does not go up to the other at all. */
export const AT_ITS_SIDE = -2;
const STAYS_AWAY = 100;

/** How often it has tried, with `more` once more. */
const tries = (plan: PlanToken, more = 0): number => (plan.tries = plan.tries + more) as number;

/** The way to turn for the other to come up to it: along the edge of the scene, if it is near one. */
function wayToFace(b: Brain, plan: PlanToken): number {
  const [left, , right] = b.getSpriteDrawRect1(b.sprite), [l, , r] = b.pet.run.playpen, isFree = plan.next === Plan.AffectionToCursor;
  // (from the right half it was perhaps to turn left; but only once in a hundred times does it)
  if (plan.apart === AT_ITS_SIDE) return dice(b).percent(left > tdiv(r - l, 2) + l ? 1 : 0) ? 32 : -32;
  if (r - right < b.reach && !isFree) return 64;
  if (left - l < b.reach && !isFree) return -64;
  return normAngle(b.getAngleBetweenSprites2(b.sprite, plan.sp2) + 128);
}

/** part: 1 for the one that goes, 0 for the one that waits. next: the plan that comes then. */
export function planGetFaceToFace(b: Brain, plan: PlanToken): void {
  const { gm } = b, them = plan.sp2, attend = (): void => { b.vm.headTrackAcuteness = ATTENTIVE; };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.resetStack(Reset.AfterAction, 5);
    plan.tries = 0;
    plan.staysAway = plan.apart >= STAYS_AWAY ? 1 : 0;
    if (plan.part === 0) { gm.setupGoToStep(plan, Step.comeInSight); return; }
  }
  switch (plan.step) {
    case Step.comeUp:
    case Step.comeNear:
      if (b.getAffinity(them)[1][0] === Bond.enemies) b.eyes('mean');
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      if (plan.step === Step.comeUp) {
        b.nearEnough = b.reach;
        b.offBy = 32;
      } else {
        b.nearEnough = b.reach * 2;
        b.looksAtOnWay = them;
      }
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.wait:
      b.waitAndWatchSprite3(them, Move.stand, 0);
      attend();
      break;
    case Step.waiting:
      if (brainOf(them)?.sm.cur === State.contactee) {
        b.resetStack(Reset.Blend, 5);
        if (plan.staysAway) succeed(b); else gm.setupGoToStep(plan, Step.toItsNose);
        return;
      }
      if (tries(plan) > 3) { gm.planFailure(); return; }
      break;
    case Step.waited:
      tries(plan, 1);
      gm.setupGoToStep(plan, Step.wait);
      return;
    case Step.toItsNose:
      b.dockSpot.place(...placeBefore(b, them, plan.apart === AT_ITS_SIDE ? 10 : plan.apart));
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAround = 0;
      b.looksAtOnWay = them;
      if (b.isShelfHere() && b.isSpriteJuxtaposedWithShelf1(them, true) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, true)) b.atLeastAStep = 1;
      b.locomoteToSprite1(b.dockSpot);
      b.screenPart = 2;
      attend();
      break;
    case Step.stepUp:
      plan.goto = Step.comeUp;
      b.lookForward();
      b.eyeTrackSprite1(them);
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = b.mapFromUBall(Ball.nose);
      if (plan.apart === AT_ITS_SIDE) {
        const [x, y] = ballOfPet(b, them, Ball.belly), side = b.getSpriteRotation1(them) > 0 ? 1 : -1;
        b.dockFacing = 40 * side;
        b.dockSpot.place(x + 15 * side, y);
        b.drawnWith = them;
        b.drawnHow = them !== null ? 3 : -1;
      } else b.dockFacing = dice(b).range(...FACING_IT);
      b.dockNear = 20;
      b.bounceDockToSprite2(them, b.mapFromUBall(Ball.place));
      break;
    case Step.tooFar: gm.setupGoToStep(plan, Step.toItsNose); return;
    case Step.there:
    case Step.met: succeed(b); return;

    case Step.comeInSight: {
      const place = placeInSight(b);
      if (place === null) { gm.setupGoToStep(plan, Step.comeNear); return; }
      b.resetLocomoteVariables0();
      b.looksAtOnWay = them;
      b.locomoteToPoint2(...place);
      break;
    }
    case Step.turn: {
      const way = wayToFace(b, plan);
      if (Math.abs(way - b.getSpriteRotation1(b.sprite)) < 25) { gm.setupGoToStep(plan, Step.letItCome); return; }
      b.bounceToRotation1(way);
      if (plan.plan !== Plan.GetFaceToFace) return;
      b.lookAtSprite1(them);
      attend();
      break;
    }
    case Step.notTurned: if (plan.stepTicks14 <= 10) gm.setupGoToStep(plan, Step.turn); else gm.planFailure(); return;
    case Step.letItCome: {
      const { liking, knows: isKnown } = b.getSpriteRelationship(them);
      if (!isKnown) b.eyes('sad');
      plan.tries = 0;
      waitFor(b, them, plan.next, !isKnown ? Move.stand : liking <= 25 ? Move.waitCoolly : Move.waitGladly, true);
      break;
    }
    case Step.letsItCome: {
      const its = isPet(them) ? b.getActiveGoalOf(them) : null;
      if (its && its.pt.plan !== Plan.GetFaceToFace) tries(plan, 1);
      if (tries(plan) > 5) { gm.planFailure(); return; }
      break;
    }
  }
  endPetStep(b, plan, Plan.GetFaceToFace);
}

/** The duet itself: move and theirMove the halves, mayLook whether they may look about meanwhile. */
export function planMaltoscript(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === 0) b.playMaltoUAction4(plan.move, plan.theirMove, plan.mayLook !== 0, plan.sp2);
  else if (plan.step === 4) { succeed(b); return; }
  endStep(b, plan, Plan.Maltoscript);
}

// ---------------------------------------------------------------- goals: first they meet (stage 0), then comes the rest (1)

/** They meet, `far` pixels apart, for that plan; the one that begins calls the other. When both do, one gives in. */
export function meet(b: Brain, goal: GoalToken, far: number, call: number, plan: number): void {
  const { pt, sp2: them } = goal, its = b.getActiveGoalOf(them);
  pt.plan = Plan.GetFaceToFace;
  if (its && its.goal === goal.goal && its.part !== 0) {
    goal.part = 0;
    goal.order3 = -1;
  }
  pt.part = goal.part;
  pt.next = plan;
  if (goal.part === 0) return;
  pt.apart = far;
  b.pushEventTo(them, call, null, b.sprite);
}

/** What it wants worked, or did not: once they have met they go on. */
export function meetThenGoOn(b: Brain, goal: GoalToken): void {
  if (goal.status === Status.succeeded && goal.stage === 0) {
    b.gm.activeGoalToken().status = Status.fresh;
    goal.stage = 1;
    b.gm.updateGoals();
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

/** Any goal that is a meeting and then a plan for both, which begins with letting go of what they have. */
export function meetAndDo(b: Brain, goal: GoalToken, far: number, call: number, plan: number): void {
  if (goal.status !== Status.fresh) meetThenGoOn(b, goal);
  else if (goal.stage === 0) {
    b.detachSprites(NO_THROW, ANY_WAY);
    meet(b, goal, far, call, plan);
  } else if (goal.stage === 1) [goal.pt.plan, goal.pt.part] = [plan, goal.part];
}

export type Halves = readonly [mine: number, theirs: number];
/** Its half of the duet if it begins; else that which the other has left for it. */
function sing(b: Brain, goal: GoalToken, [mine, theirs]: Halves): void {
  const { pt, sp2: them } = goal;
  if (!b.doIKnowOfSprite(them)) makeUpItsMind(b, them);
  if (!b.getAffinity(them)[0]) makeUpItsMind(b, them);
  if (goal.part !== 0) [pt.move, pt.theirMove] = [mine, theirs];
  else {
    // it may have gone on to something else since they met; the original does not ask, and takes over that there is no movement (OB-610)
    const its = b.getActiveGoalOf(them)?.pt;
    if (!its || ((its.move === NO_MOVE || its.theirMove === NO_MOVE) && isOn(fixesOf(b.pet.run), 'OB-610'))) { goal.status = Status.over; return; }
    [pt.move, pt.theirMove] = [its.move, its.theirMove];
  }
  pt.plan = Plan.Maltoscript;
  pt.mayLook = 0;
  goal.givesWay = 1;
}

/** Any goal that is a meeting and one duet. */
export function meetAndSing(b: Brain, goal: GoalToken, halves: Halves, far: number): void {
  if (goal.status !== Status.fresh) meetThenGoOn(b, goal);
  else if (goal.stage === 0) {
    b.detachSprites(NO_THROW, ANY_WAY);
    meet(b, goal, far, Event.meets, Plan.Maltoscript);
  } else if (goal.stage === 1) sing(b, goal, halves);
}

const IDLE: readonly Halves[] = [[311, 312], [313, 314], [321, 322], [323, 324], [339, 340]];
const QUARRELS: readonly Halves[] = [[319, 320], [315, 316], [317, 318]];
const GREETS: Halves = [307, 308], PARENT: Halves = [349, 350], BUDDIES: Halves = [362, 363];
const child = ([mine, theirs]: Halves): Halves => [theirs, mine];

export function idleWithPet(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  meetAndSing(b, goal, IDLE[dice(b).range(1, 5) - 1]!, 20);
}
export function dealWithEnemy(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  meetAndSing(b, goal, QUARRELS[dice(b).range(1, 3) - 1]!, 50);
}
export function greetPet(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  const { sp2: them } = goal, areEnemies = b.getSpriteRelationship(them).bond === Bond.enemies;
  const halves = b.amIAnAdultToYou(them) ? PARENT : b.amIAChildToYou(them) ? child(PARENT) : areEnemies ? QUARRELS[dice(b).percent(50) ? 1 : 2]! : GREETS;
  meetAndSing(b, goal, halves, 50);
}
export function bondWithBuddy(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  meetAndSing(b, goal, BUDDIES, 20);
}

export const METHODS = {
  playMaltoUAction4(mine: number, theirs: number, busy: unknown, them: Thing) {
    this.duet = { mine, theirs, otherIsDone: false };
    this.other = them;
    this.variant = busy ? 1 : 0;
    this.resetStack(Reset.AfterAction, 5);
    this.newState(State.maltoscript);
  },
  getNosePointIfFacingForward() { return noseAhead(this); },
  getOnscreenIfNeeded(): [isNeeded: boolean, Point | null] { const place = placeInSight(this); return [place !== null, place]; },
  amIAChildToYou(them: Thing) { return isPet(them) && !!this.amIAnAdultToYouOf(them, this.sprite); },
  // (for the faithful version's goals that begin with a meeting)
  standardFaceToFaceGoalLogic(goal: GoalToken, mine: number, theirs: number, far: number) { meetAndSing(this, goal, [mine, theirs], far); },
  setupFaceToFaceMaltoscript(goal: GoalToken, far: number, call: number, plan: number) { meet(this, goal, far, call, plan); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = { [State.maltoscript]: duet, [State.contactee]: beContacted };
export const PLANS = { [Plan.GetFaceToFace]: planGetFaceToFace, [Plan.Maltoscript]: planMaltoscript };
export const GOALS = { [Goal.IdleWithPet]: idleWithPet, [Goal.DealWithEnemy]: dealWithEnemy, [Goal.GreetPet]: greetPet, [Goal.BondWithBuddy]: bondWithBuddy };
