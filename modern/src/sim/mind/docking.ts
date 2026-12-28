// The last step to a thing: one hop or slide that puts the pet's mouth or paw in just the right place; and the hop on the
// spot that turns it round. A plan calls `resetDockingVariables0`, says what is special about it, and starts it.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { Channel } from '../body/fudgers';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import { normAngle } from '../math/petmath';
import { petDraws, type Brain } from './brain';
import { distance } from './directions';
import { NEAR, grab, takeWith } from './grip';
import { Status } from './goal-tokens';
import { attributeOf, isPet, type Point, type Thing } from './sprites';
import { HEAD_SPEED, Pose } from './walking';
import { Attr, Ball, Kind, Move, Need, State, Trait } from './words';

/** What the scripts say has happened (Brain.cued). */
export const Cue = { inPlace: 0, bites: 2, lets: 3, looksAtIt: 4, looks: 5, pawLands: 7, eats: 17 } as const;
/** How fast it turns during a leap. */
const TURNS_FAST = 2000;
/** For dockFacing: it may face any way at the end. */
export const NO_TURN = -999;

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'docking');

/** Does something about a thing from now on. */
export function start(b: Brain, state: number, thing: Thing, how: number = Reset.AfterAction): void {
  b.about = thing;
  b.resetStack(how, 5);
  b.newState(state);
}

/** The next movement turns it that way, and brings a ball of its body to a place. */
export function aimAt(b: Brain, way: number, ball: number, [x, y]: Point): void {
  b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, TURNS_FAST, Word.SetFudgerTarget, Channel.Rotation, way, Word.AlignBallSetup, ball, x, y, Word.End);
}

/** Puts the pet where that ball of its is exactly at the place. */
export function bringTo(b: Brain, ball: number, [x, y]: Point): void {
  const [bx, by] = b.getBallPoint(b.sprite, ball), [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), dx = x - bx, dy = y - by;
  b.setDrawRect([left + dx, top + dy, right + dx, bottom + dy]);
}

/** A docking like any other: the plan then says what is different. */
function anyDocking(b: Brain): void {
  Object.assign(b, { dockMove: Move.stand, dockTakes: 0, dockBall: b.mapFromUBall(Ball.docking), dockAtBall: b.mapFromUBall(Ball.butt), dockFacing: NO_TURN, dockAside: 0, dockBelow: 0, ownBall: b.mapFromUBall(Ball.mouth), dockNear: 2, other: null });
}

/** A grown pet hops its own way; so do some of the young. */
export const hopFor = (b: Brain): number => (b.getIsAdult() || !dice(b).percent(50) ? Move.hop : Move.hopYoung);

// ---------------------------------------------------------------- a hop to a place

/** Where that ball of a thing is; -1: the thing itself, in front of the horizon if it stands right on it. */
function placeAt(b: Brain, thing: Thing, ball: number): Point {
  if (ball !== -1) return ball === b.mapFromUBall(Ball.place) ? b.getSpriteLocation1(b.dockSpot) : b.getBallPoint(thing, ball);
  const [x, y] = b.getSpriteLocation1(thing), horizon = b.areaHorizonAt(x, y);
  return [x, horizon > y && b.getSpriteDrawRect1(thing)[3] >= horizon ? horizon + 1 : y];
}
function dockingPlace(b: Brain): Point {
  const [x, y] = placeAt(b, b.about, b.dockAtBall);
  return [x + b.dockAside, y + b.dockBelow];
}

/** The way it is to face at the end. */
function facingThere(b: Brain): number {
  if (b.dockFacing !== NO_TURN) return isPet(b.other) ? b.getSpriteRotation1(b.other) + b.dockFacing : b.dockFacing;
  const [x, y] = b.target, facing = b.getSpriteRotation1(b.sprite);
  if (y - b.areaHorizonAt(x, y) >= 50) return b.getAngleBetweenSprites2(b.about, b.sprite);
  // far at the back there is no room behind the thing: it turns its back to us
  if (facing >= 0) return facing < 96 ? dice(b).range(96, 127) : facing;
  return facing > -96 ? dice(b).range(-127, -96) : facing;
}

/** Hops so that its mouth, or whatever ball ownBall is, comes to the place. It works out beforehand where its front foot is then. */
export function hopToPlace(b: Brain, enter: boolean, exit: boolean): void {
  const foot = b.mapFromUBall(Ball.frontFoot);
  if (enter) {
    b.mindsCase = 0;
    dice(b).int(100);                                      // (tossed in vain)
    b.move = hopFor(b);
    b.target = dockingPlace(b);
    const isAcross = b.isShelfHere() && b.isSpriteJuxtaposedWithShelf1(b.sprite, true) !== b.isSpriteJuxtaposedWithShelf1(b.about, true);
    if (isAcross || b.isPointAboveHorizon1(...b.target)) b.move = Move.stand;
    else {
      const way = normAngle(facingThere(b));
      b.place = b.getBallPointAfterSimulation(foot, b.mapFromUAction(b.dockMove), -1, way, [...b.target], b.ownBall);
      aimAt(b, way, foot, b.place);
    }
    b.pushUAction(b.move);
  }
  if (exit) { b.mindsCase = 1; return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.inPlace)) {
    bringTo(b, foot, b.place);
    if (attributeOf(b.about, Attr.kind) === Kind.pillow) b.setUsed(b.about);
  }
  if (!(result & 1)) return;
  const isStillThere = distance(b.target, dockingPlace(b)) <= b.dockNear, isInPlace = distance(b.place, b.getBallPoint(b.sprite, foot)) <= 15;
  b.setPlanStepStatus(isStillThere && isInPlace && b.move !== Move.stand ? Status.succeeded : Status.failed);
}

// ---------------------------------------------------------------- from a walk into standing, or into a leap

/** Comes to a stand from its walk; with dockTakes it takes the thing on the way. */
export function comeToStand(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.target = [...b.getSpriteLocation1(b.about)];
    if (b.dockTakes) b.pushLayeredUAction(Move.snap, 1, 0);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.standing));
  }
  if (exit) return;
  const [played, result] = b.popScript(), thing = b.about;
  if (played) return;
  const bites = (result & 1) || b.cued(Cue.bites) || ((b.vm.cueLayer >> Cue.bites) & 1);
  if (b.dockTakes && bites && b.isSafeToAttachSprite(thing, b.ownBall, NEAR)) takeWith(b, thing, b.ownBall);
  if (!(result & 1)) return;
  const hasNothing = b.getHangingSprite() === null && (b.carries || null) !== thing;
  b.setPlanStepStatus(hasNothing && (b.dockTakes || !b.isPositionSafeToAttachSprite(thing, b.ownBall, NEAR)) ? Status.failed : Status.succeeded);
}

/** A clumsy one leaps past the thing, and so does a young one often. */
function willMiss(b: Brain): boolean {
  const skill = b.getTraitValue2(b.sprite, Trait.acrobatics), isYoung = b.getPetBiorhythm2(Need.age) < 30 && skill < 75, chance = dice(b);
  if (b.move !== Move.leapToCatch) return false;
  const clumsy = chance.percent(10) || (skill < 20 && chance.percent(90)) || isYoung;
  const misses = clumsy && skill > 25 ? chance.percent(b.mapTraitToRange(Trait.acrobatics, 100, 0)) : clumsy;
  if (misses && isYoung) chance.range(1, 3);               // (it was to get better at it by that)
  return misses;
}

/** Slides or leaps to catch a thing that comes flying. */
export function leapToCatch(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.vm.pushScriptElements(Word.AlignBallSetup, b.ownBall, ...b.target, Word.End);
    b.pushUAction(b.move);
    b.variant = willMiss(b) ? 1 : 0;
    if (b.variant) b.pushUAction(Move.landAfterMiss);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.bites) && !b.variant && b.isSafeToAttachSprite(b.about, b.ownBall, 50)) {
    grab(b, b.about, b.ownBall);
    b.setPlanStepStatus(Status.succeeded);
  } else if (result & 1) b.setPlanStepStatus(Status.failed);
}

// ---------------------------------------------------------------- a hop on the spot

/**
 * Turns round to turnsTo in one hop. For some turns that is too short, and the original takes it for a failure when the
 * pet has not come round to the last degree. That is so with one long turn in five: it may lack a tenth of a full turn, but most
 * often only a few degrees (OB-321).
 */
export function hopRound(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, TURNS_FAST, Word.SetFudgerTarget, Channel.Rotation, b.turnsTo, Word.End);
    b.move = hopFor(b);
    b.pushUAction(b.move);
  }
  if (exit) { b.vm.fudge.fudgers[Channel.Rotation]!.reset(); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  b.setPlanStepStatus(b.vm.nbs.rot === b.turnsTo || isOn(fixesOf(b.pet.run), 'OB-321') ? Status.succeeded : Status.failed);
}

export const STATES = {
  [State.blendDock]: comeToStand, [State.bounceDock]: hopToPlace, [State.skidorJumpDock]: leapToCatch, [State.bounceToRotation]: hopRound,
};

export const METHODS = {
  resetDockingVariables0() { anyDocking(this); },
  bounceDockToSprite2(thing: Thing, ball: number) {
    this.other = thing;
    this.dockAtBall = ball;
    start(this, State.bounceDock, thing);
  },
  blendDockToSprite1(thing: Thing) { start(this, State.blendDock, thing, Reset.Blend); },
  skidorJumpDockToSprite2(thing: Thing, move: number) {
    this.move = move;
    start(this, State.skidorJumpDock, thing, Reset.Blend);
  },
  bounceToRotation1(way: number) {
    this.turnsTo = way;
    this.resetStack(Reset.AfterAction, 5);
    this.newState(State.bounceToRotation);
  },
  eyeTrackSprite1(thing: Thing, nobody = false) { this.setHeadTracking(nobody && thing === null ? 0 : 1, thing, 0, HEAD_SPEED, 1); },
} satisfies Record<string, unknown> & ThisType<Brain>;
