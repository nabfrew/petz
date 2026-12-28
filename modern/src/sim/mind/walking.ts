// How a pet walks: up to a sprite or to a place, round the case if that is in the way, in steps of one movement each,
// the gait of which is chosen anew every time by how far it is, how the pet feels and what it is walking for. On the
// way it looks about, says something, trips, bumps into toys and into the case.
//
// A plan calls `resetLocomoteVariables0`, sets what is special about this walk (the fields nearEnough to looksAtOnWay of the brain,
// see WalkOrders) and then `locomoteToSprite1` or `locomoteToPoint2`. When the pet has got there the plan's step has succeeded.
import { isHidden } from '../toys/behind-case';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { Channel } from '../body/fudgers';
import type { Fudger } from '../body/fudger';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import { BREEDS } from '../looks/breeds';
import { normAngle, tdiv } from '../math/petmath';
import { contains, overlap } from '../toys/geometry';
import { petDraws, pick, type Brain } from './brain';
import { ahead, directionTo, distance, goingOn, turnBetween } from './directions';
import { traitOf } from './feelings';
import { areWeAsleep, getActiveGoal } from './goal-manager';
import { GoalToken, NULL, Status, type MaybeNobody } from './goal-tokens';
import { isOnScreen, newSpot } from './places';
import { attributeOf, getAllToys, getSpeed, getSpriteHoldingSprite, hostSpriteOf, isPet, isRooted, isShelfHere, theCase, CURSOR, type Point, type Rect, type Sprite, type Thing } from './sprites';
import { Taste } from './genes';
import { ANY_WAY, Age, Attr, Ball, Emotion, Event, Goal, Move, NO_THROW, Need, Plan, Priority, Species, State, Trait } from './words';

/** What a walk is for, as far as it is walked in a way of its own (walkFor). */
export const WalkFor = {
  /** The first two may glide from the walk into standing in just the right place. */
  sniffing: 1, fetching: 2,
  riding: 3, marking: 4, creeping: 5, hunting: 6, charging: 7, hiding: 8, carrying: 9,
} as const;

/** What a plan says about a walk before it starts it. */
export interface WalkOrders {
  /** It is there when so near: between the two bodies, or between their middles when byMiddles. */
  nearEnough: number;
  byMiddles: number;
  /** ... and faces a way between these two, no more than so far off the way to what it walks to. */
  facesFrom: number;
  facesTo: number;
  offBy: number;
  /** ... in this part of the screen (getSpriteScreenArea), 0 for any; 1 will always do. */
  screenPart: number;
  /** ... touching it, if this is set, and it is not faster than that. */
  touching: number;
  noFasterThan: number;
  /** It walks at least one step, even if it is there already. */
  atLeastAStep: number;
  /** It sets off with a movement of its own. */
  setsOff: number;
  /** It may look at other things on the way. */
  looksAround: number;
  /** It runs; it runs when what it is after is fast. */
  runs: number;
  runsAfterFast: number;
  /** It does not wait for something to come up again that has gone behind the edge of the ground. */
  waitsForNothing: number;
  /** What it says on the way, 0 for whatever it feels like. */
  says: number;
  /** One of WalkFor, 0 for nothing special. */
  walkFor: number;
  /** How it turns its head to what it walks to. */
  headFollows: number;
  /** Not to the sprite itself but beside it, and along the way it faces. */
  aside: number;
  along: number;
  /** To that ball of the other pet; which of its own balls is to come to the place, when it glides there. */
  theirBall: number;
  ownBall: number;
  /** It may carry itself in the way of its breed, or in that one. */
  mayPose: number;
  posture: number;
}

/** What a walk remembers from one frame to the next. */
export interface Walk {
  /** Where the pet is, and where it was in the frame before. */
  here: Point;
  before: Point;
  /** The case is in the way: it walks round it first. */
  roundCase: boolean;
  /** It will not glide into its place any more. */
  settled: boolean;
  /** For that: it was near, how near it came to where the thing will be, and how near its ball would have come. */
  wasNear: boolean;
  nearest: number;
  ballNearest: number;
}

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'walk');
export const HEAD_SPEED = 2500;
/** Pixels per frame. */
const FAST = 5;
const fudger = (b: Brain, channel: number): Fudger => b.vm.fudge.fudgers[channel]!;
const isEngrossed = (b: Brain): boolean => !!getActiveGoal(b)?.engrossing;
const feelsAfraid = (b: Brain): boolean => b.getOverallEmotionValue(Emotion.afraid) > 50;
const holdsInMouth = (b: Brain): boolean => b.holdsBy === b.mapFromUBall(Ball.mouth);
export const isStandingAs = (b: Brain, ...poses: number[]): boolean => poses.some((p) => b.vm.startPose === b.mapFromUNeutral(p));

/** The poses that movements begin and end in, alike for cats and dogs (mapFromUNeutral). */
export const Pose = { standing: 1, afterWalk: 5, afterSlowWalk: 8, afterRun: 9, afterScamper: 10, lying: 11, crouching: 12, lyingInWait: 13, leaping: 14 } as const;
const WALKING = [Pose.afterWalk, Pose.afterSlowWalk, Pose.afterRun, Pose.afterScamper];
/** The species' own numbers for them, cat and dog; the rest are poses of other occasions. */
const POSES = [
  [-1, 130, 116, 116, 67, 146, -1, -1, 148, 40, 40, 130, 24, 129, 122, 170, 172, 174, 175, 176, 177, 12, 61, 118, 1, 5, -1, 163, 166],
  [-1, 61, 47, 49, 25, 67, 105, 95, 74, 17, 18, 37, -1, 60, 57, 70, 0, 81, 82, 91, 92, 6, 53, 52, 125, 150, 66, -1, -1],
];

// ---------------------------------------------------------------- what a walk starts with

/** Before a pet's first walk. */
export function initWalking(b: Brain): void {
  Object.assign(b, {
    reach: 130, height: 70, walkFrames: 0, atCaseEdge: 0, catnip: null, controlSprite: null, gait: 0, poseNow: 0, walksTo: null, walksToPlace: true, number: 0, number3: 0,
    walkSpot: newSpot('walk to', 0x4ae, b.pet), caseSpot: newSpot('round the case', 0x4b0, b.pet), dockSpot: newSpot('dock at', 0x4af, b.pet),
    walk: { here: [0, 0], before: [0, 0], roundCase: false, settled: true, wasNear: false, nearest: 0, ballNearest: 0 } satisfies Walk,
  });
  anyWalk(b);
}

/** A walk like any other: the plan then says what is different. */
function anyWalk(b: Brain): void {
  const usual: WalkOrders = {
    nearEnough: b.reach, byMiddles: 0, facesFrom: -128, facesTo: 128, offBy: 128, screenPart: 1, touching: 0, noFasterThan: 10000, atLeastAStep: 0, setsOff: 0, looksAround: 1, runs: 0, runsAfterFast: 0,
    waitsForNothing: 0, says: 0, walkFor: 0, headFollows: 0, aside: 0, along: 0, theirBall: b.mapFromUBall(Ball.none), ownBall: b.mapFromUBall(Ball.mouth), mayPose: 1, posture: 0,
  };
  Object.assign(b, usual);
  b.mayGlide = 0;
  b.endsWith = -1;
  b.poseNow = 0;
  b.gait = 0;
  Object.assign(b.walk, { here: [0, 0], before: [0, 0], roundCase: false });
  b.looksAtOnWay = null;
  b.looksAtEmpty = false;
}

/** Sets off. */
function setOff(b: Brain): void {
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.locomote);
}

/** The step of the goal SwitchSprite that is being carried out: some of them lead out of the screen, or must not be run. -1 for any other goal. */
function switchStep(b: Brain): number {
  const { plan, step } = b.gm.activeGoalToken().pt;
  return plan === Plan.SwitchSprite && step % 4 < 2 ? Math.trunc(step / 4) : -1;
}
const leavesScreen = (step: number): boolean => step === 11 || step === 12;
const comesFromOutside = (step: number): boolean => step === 13;
const isCalmStep = (step: number): boolean => step === 9;

/** Turns its head to what it walks to. In the case it looks up to it. */
const headTo = (b: Brain, thing: Thing): void => b.setHeadTracking(1, thing, b.isSpriteInShelf1(thing) ? 1 : b.headFollows, HEAD_SPEED, 0);

/** The start of a walk: maybe a movement to set off with. */
export function startWalking(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    const [left, right] = b.vm.nbs.lids;
    if (left === 100 && right === 100 && !areWeAsleep(b)) b.vm.fudge.resetEyelids();
    // it cannot walk with something between its paws
    if (b.controlSprite !== null && !holdsInMouth(b) && b.holdsBy !== b.mapFromUBall(Ball.neck)) b.detachSprites(NO_THROW, ANY_WAY);
    b.mayLook = b.looksAround && !b.carries ? 1 : 0;
    if (b.walksTo === null && b.walksToPlace) walkToPlace(b);
    b.variant = 1;
    const chance = dice(b);
    if (b.setsOff && b.getSpriteScreenArea(b.sprite) === 1 && !isEngrossed(b)) b.pushUAction(favoriteStart(b) ?? Move.setOff);
    if (feelsAfraid(b)) b.eyes('sad');
    if (b.carries) b.eyeTrackSprite1(b.walksTo);
    else if (b.walkFor !== WalkFor.marking) { if (chance.percent(75)) headTo(b, b.walksTo); else b.lookAtUser(); }
    b.setsOff = 0;
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (!played && result & 1) b.newState(State.performLocomote);
}

/** Some pets have a trick of their own that they now and then set off with. */
function favoriteStart(b: Brain): number | null {
  const trick = b.pickSpriteAttitudeState(Taste.pleasure);
  return trick >= 8 && trick <= 24 && dice(b).percent(10) ? trick + 0x23c : null;
}

/** It walks to a place, not to a sprite: within the screen, unless the plan is to leave it. */
function walkToPlace(b: Brain): void {
  const step = switchStep(b);
  if (!b.shl.screenSaver && !leavesScreen(step) && !comesFromOutside(step) && !isCalmStep(step)) {
    const [left, top, right, bottom] = b.screen(), [x, y] = b.target;
    b.target = [Math.min(Math.max(x, left), right), Math.min(Math.max(y, top), bottom)];
  }
  b.walksTo = b.walkSpot;
  b.walkSpot.place(...b.target);
}

// ---------------------------------------------------------------- frame by frame

export function walk(b: Brain, enter: boolean, exit: boolean): void {
  const area = b.getSpriteScreenArea(b.sprite), step = switchStep(b), w = b.walk;
  if (enter) {
    b.walkFrames = b.count = b.happened = 0;
    Object.assign(w, { wasNear: false, nearest: 10000, ballNearest: 10000, settled: b.walkFor !== WalkFor.sniffing });
    b.mayLook = b.looksAround && !b.carries && !areWeAsleep(b) ? 1 : 0;
    lookAhead(b, 0);
  }
  if (exit) {
    b.stopAnySocialDiversion();
    stopPosture(b);
    b.vm.target = null;
    fudger(b, Channel.Rotation).reset();
    return;
  }
  const there = b.getSpriteLocation1(b.walksTo), here = b.getSpriteLocation1(b.sprite);
  w.before = w.here;
  w.here = here;
  const aim = aimOf(b, there, step);
  if (b.walkFor === WalkFor.riding) catchOnTheRun(b, aim.at, here);
  if (!w.roundCase && isCaseInTheWay(b)) goRoundCase(b);
  const to = w.roundCase ? b.caseSpot : aim.at;
  const [played, result] = b.popScript();
  if (played || (!w.settled && !w.roundCase && glidesIntoPlace(b))) return;
  saySomething(b);
  if (!(result & 1)) { b.walkFrames++; return; }

  // a step is over: the next one, unless it has got there
  brushPast(b);
  const near = !b.touching || b.amIOverlappingWithSprite1(b.walksTo), slow = b.noFasterThan >= getSpeed(b.pet.run, b.walksTo);
  if (!overlap(b.getSpriteDrawRect1(b.sprite), b.screen()) && !leavesScreen(step) && !comesFromOutside(step)) {
    b.vm.nbs.rot = directionTo(here, there);                 // out of sight it just turns
  } else {
    if (!w.roundCase && leapsAfterToy(b)) return;
    if ((w.settled || b.walkFrames === 0 || w.roundCase) && b.isLocomotionTargetReached(to)
      && (area === b.screenPart || area === 1 || b.screenPart === 0 || w.roundCase) && !(b.atLeastAStep && b.count === 0)) {
      if (aim.below && !b.isSpriteInShelf1(b.walksTo)) { b.newState(State.waitBelowHorizon); return; }
      if (w.roundCase) w.roundCase = false;
      else if (near && slow) { b.setPlanStepStatus(Status.succeeded); return; }
    }
  }
  const far = distance(there, here);
  takeStep(b, area, to, far, chooseGait(b, area, to, far, step));
}

/** Where it is to go at the moment: to the sprite, or to the nearest place on the ground within the screen. `below`: the sprite is behind the edge of the ground. */
function aimOf(b: Brain, [x, y]: Point, step: number): { at: Sprite; below: boolean } {
  const target = b.walksTo as Sprite, spot = b.walkSpot;
  let at = target, below = false;
  const go = (px: number, py: number): void => { spot.place(px, py); at = spot; };
  if (!b.shl.screenSaver && !leavesScreen(step) && !comesFromOutside(step)) {
    const [left, top, right, bottom] = b.screen(), r = b.getSpriteDrawRect1(target);
    const inX = r[2] < left ? left : r[0] > right ? right : x, inY = r[3] < top ? top : r[1] > bottom ? bottom : y;
    const outside = r[2] < left || r[0] > right || r[3] < top || r[1] > bottom;
    const ground = b.areaHorizonAt(inX, inY);
    if (ground > r[3]) { below = !b.waitsForNothing; go(inX, ground); } else if (outside) go(inX, inY);
  }
  if (!isPet(target)) return { at, below };
  if (b.aside || b.along) go(...b.projectPointGivenRotation(b.getSpriteLocation1(target), b.getSpriteRotation1(target), b.aside, b.along, 1));
  if (b.theirBall !== b.mapFromUBall(Ball.none)) {
    go(...b.getBallPoint(target, b.theirBall));
    b.setHeadTracking(1, spot, 1, HEAD_SPEED, 0);
  }
  return { at, below };
}

const isCaseInTheWay = (b: Brain): boolean => {
  const inCase = b.isSpriteInShelf1(b.walksTo);
  if (inCase && isShelfHere(b)) {
    const me = b.spriteRect(b.sprite), kase = b.spriteRect(theCase(b.pet.run)!.s);
    if (overlap(me, kase) && kase[3] - me[3] > 10) return true;
  }
  return b.atCaseEdge !== 0 && (!inCase || b.atCaseEdge !== 1);
};

/** Round the side of the case where there is more room, first; it says that it is a nuisance. */
function goRoundCase(b: Brain): void {
  b.walk.roundCase = true;
  const [left, , right] = b.screen(), kase = b.getSpriteDrawRect1(theCase(b.pet.run)?.s ?? null);
  const x = kase[0] - left > right - kase[2] ? kase[0] - 100 : kase[2] + 100, y = kase[3] - (b.atCaseEdge === 1 ? 60 : 0);
  b.caseSpot.place(x, Math.max(y, b.areaHorizonAt(x, y) + 25));
  b.mapAndPlayPetSound(dice(b).percent(50) ? 7 : 9);
}

/** Now and then it says something, or looks up at the treat it is being taught with. */
function saySomething(b: Brain): void {
  const chance = dice(b), { goal, sp1, sp2 } = b.gm.activeGoalToken();
  if (b.says) {
    // (one of the sounds is a long one, and made again and again)
    if (chance.percent(10) || b.says === 0x21) b.mapAndPlayPetSound(b.says);
  } else if (chance.percent(3)) {
    const isTreat = goal === Goal.TrainTricks && sp1 !== null && attributeOf(sp1, Attr.treat) >= 75 && attributeOf(sp1, Attr.food) > 0;
    if (isTreat) b.pushLayeredUAction(Move.fidget, 1, 0); else b.makeVocalSound(sp2);
  }
}

/** Running into another pet, chest first. */
function brushPast(b: Brain): void {
  if (!([Move.run, Move.scamper, Move.dashAway, Move.trotOut] as number[]).includes(b.gait)) return;
  const other = b.getOtherSuitablePet();
  if (other === null) return;
  const chest = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.chest));
  if (!b.amIAChildToYou(other) && contains(b.spriteRect(other), chest)) b.pushEventTo(other, Event.runInto, null, b.sprite);
}

/** Near enough, facing the right way and facing it. */
function hasReached(b: Brain, thing: Thing): boolean {
  if (thing === null) return false;
  const { roundCase } = b.walk, { sprite } = b;
  const [limit, from, to, off, middles] = roundCase ? [b.reach, -128, 128, 128, 0] : [b.nearEnough, b.facesFrom, b.facesTo, b.offBy, b.byMiddles];
  const here = b.getSpriteLocation1(sprite), width = (s: Thing): number => { const r = b.getSpriteDrawRect1(s); return tdiv(r[2] - r[0], 2); };
  let far = distance(b.getSpriteLocation1(thing), here);
  if (!middles) far -= width(thing) + width(sprite);
  if (far > limit) return false;
  const facing = b.getSpriteRotation1(sprite);
  // what is higher up can only be reached from the front
  const facesRight = b.isSpriteInShelf1(thing) || b.isSpriteAboveHorizon1(thing) ? Math.abs(facing) >= 64 : from <= facing && facing <= (from > to ? to + 256 : to);
  // (even when `thing` is a place on the way, it is to face what it walks to in the end)
  return facesRight && turnBetween(facing, directionTo(here, b.getSpriteLocation1(b.walksTo))) <= off;
}

// ---------------------------------------------------------------- moving targets

/** Where it will be itself, if it goes on like this. */
const willBe = (b: Brain, frames: number): Point => goingOn(b.walk.here, b.walk.before, frames);
const theyWillBe = (b: Brain, thing: Thing, frames: number): Point => goingOn(b.getSpriteDrawPointLog(thing, 0), b.getSpriteDrawPointLog(thing, 1), frames);

/** A pet that wants to ride on something fast: where to jump on. */
function catchOnTheRun(b: Brain, to: Sprite, here: Point): void {
  if (!isStandingAs(b, Pose.afterWalk) || b.isSpriteBeingHeldByCursor1(to) || getSpeed(b.pet.run, to) < FAST) return;
  const p = theyWillBe(b, to, b.adjSpecies === Species.dog ? 10 : 12);
  if (isOnScreen(b, p) && turnBetween(directionTo(here, p), b.getSpriteRotation1(b.sprite)) < 90 && distance(p, here) < 2 * b.reach) {
    b.target = p;
    b.endsWith = Move.catchNow;
  }
}

/** How many frames a leap or a slide takes until the toy is caught. */
const LEAP_FRAMES: Partial<Record<number, number>> = { [Move.slide]: 15, [Move.leapLeft]: 9, [Move.slideYoung]: 7, [Move.leapYoung]: 9, [Move.leapYoungFar]: 8 };
const leapFrames = (move: number): number => LEAP_FRAMES[move] ?? 10;
/** Up to this age a dog leaps like a young one. */
const YOUNG_LEAPER = 25;

/** The leap or slide that would catch a toy which is about to be at `toy`; `known`: the one that was thought of. 0: none would. */
function catchingMove(b: Brain, me: Point, toy: Point, known: number): number {
  const chance = dice(b), age = b.getPetBiorhythm2(Need.age), young = age <= YOUNG_LEAPER;
  const way = directionTo(b.getSpriteLocation1(b.sprite), toy), far = distance(toy, me);
  const running = isStandingAs(b, young ? Pose.afterScamper : Pose.afterRun);
  if (Math.abs(way) > 96 && toy[1] < me[1] && far < 400 && running) {
    if (known) return known;
    if (age < 5 && chance.percent(50)) return 0;
    if (young && chance.percent(b.mapTraitToRange(Trait.acrobatics, 100, 50))) return 0;
    const well = chance.percent(b.mapTraitToRange(Trait.acrobatics, 0, 100));
    if (young) return well ? Move.leapYoungFar : Move.leapYoung;
    return well ? pick(chance, [Move.leapLeft, Move.leapRight])! : Move.leap;
  }
  if (turnBetween(b.getSpriteRotation1(b.sprite), way) >= 32 || !running) return 0;
  const move = known || (young ? Move.slideYoung : Move.slide);
  return far < leapFrames(move) * 10 ? move : 0;
}

/** A dog that fetches takes a flying toy with a leap. */
function leapsAfterToy(b: Brain): boolean {
  if (b.walkFrames <= 0 || b.walkFor !== WalkFor.fetching || b.adjSpecies !== Species.dog) return false;
  const attempt = (frames: number, known: number): [number, Point] => {
    const toy = theyWillBe(b, b.walksTo, frames);
    return [isOnScreen(b, toy) ? catchingMove(b, willBe(b, frames), toy, known) : 0, toy];
  };
  const [first] = attempt(10, 0);
  if (!first) return false;
  const [move, place] = attempt(leapFrames(first), first);   // again, now that it is known how long it takes
  if (!move) return false;
  b.target = place;
  b.endsWith = move;
  return true;
}

/** Where its ball would be if it came to a stand now. */
function whenStanding(b: Brain): Point {
  const back = b.saveEnvironment();
  b.resetStack(Reset.Blend, 5);
  b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.standing));
  for (let i = 0; i < 1000 && !(b.vm.popScript() & 1); i++);
  const at = b.getBallPoint(b.sprite, b.ownBall);
  b.restoreEnvironment(back);
  return at;
}

/**
 * To sniff at something, a pet does not walk up to it and then get into position: when it is close it tries out where it
 * would come to a stand, and glides into the place when that is right.
 */
function glidesIntoPlace(b: Brain): boolean {
  const w = b.walk, give = (): false => { w.settled = true; return false; };
  if (b.walkFor !== WalkFor.sniffing && b.walkFor !== WalkFor.fetching) return give();
  if (isStandingAs(b, Pose.afterRun, Pose.afterScamper, Pose.standing)) return false;
  const at = theyWillBe(b, b.walksTo, isStandingAs(b, Pose.afterWalk) ? 4 : 15), here = b.getSpriteLocation1(b.sprite);
  const far = distance(at, here), NEAR = 75, EXACT = 30;
  if (far < NEAR) {
    if (far <= w.nearest) { w.nearest = far; w.wasNear = true; } else if (w.wasNear) return give();
  }
  if (isOnScreen(b, at) && far < NEAR && turnBetween(b.getSpriteRotation1(b.sprite), directionTo(here, at)) < 32) {
    b.happened = 1;
    const off = distance(whenStanding(b), at);
    if (off < EXACT) {
      b.target = at;
      b.mayGlide = 1;
      return true;
    }
    if (off > w.ballNearest) return give();
    w.ballNearest = off;
    return false;
  }
  return b.happened ? give() : false;
}

// ---------------------------------------------------------------- gaits

/** A gait, how fast the pet can turn in it (null: as before) and whether its breed's way of carrying itself shows. */
interface Gait { readonly move: number; readonly turning: number | null; readonly posture?: boolean }
const Gaits = {
  run: { move: Move.run, turning: 800 }, scamper: { move: Move.scamper, turning: 800 },
  walk: { move: Move.walk, turning: 600, posture: true }, toddle: { move: Move.toddle, turning: null, posture: true },
  walkSlow: { move: Move.walkSlow, turning: 100, posture: true }, toddleSlow: { move: Move.toddleSlow, turning: null, posture: true },
  creep: { move: Move.creep, turning: 100, posture: true },
  walkFat: { move: Move.walkFat, turning: 600 }, walkFatSlow: { move: Move.walkFatSlow, turning: 100 },
} satisfies Record<string, Gait>;
const GAIT_FOR: Partial<Record<number, Gait>> = {
  [WalkFor.marking]: { move: Move.sniffAlong, turning: 100 }, [WalkFor.charging]: { move: Move.charge, turning: 100 },
  [WalkFor.hiding]: { move: Move.dashAway, turning: 800 }, [WalkFor.riding]: { move: Move.walk, turning: 600 },
  [WalkFor.creeping]: Gaits.creep, [WalkFor.hunting]: Gaits.creep,
};
/** Something it does instead of a step. */
const onTheSpot = (move: number): Gait => ({ move, turning: null });

const isClumsy = (b: Brain): boolean => traitOf(b, Trait.acrobatics) === 0 || b.infant;

function chooseGait(b: Brain, area: number, to: Sprite, far: number, step: number): Gait {
  const chance = dice(b), clumsy = isClumsy(b), goal = b.gm.activeGoalToken().goal, need = (n: Need): number => b.getPetBiorhythm2(n);
  const running = need(Need.age) > Age.adult && !clumsy ? Gaits.run : Gaits.scamper;
  const inSight = area === 1, steady = isStandingAs(b, ...WALKING);
  if (isStandingAs(b, Pose.lying) && turnBetween(b.getSpriteRotation1(b.sprite), b.getAngleBetweenSprites2(to, b.sprite)) > 64) return onTheSpot(Move.trotOut);
  if (chance.percent(tdiv(need(Need.catnip), 4)) && inSight) {
    if (b.pickSpriteAttitudeState(Taste.catnip) !== 0 && chance.percent(50)) { b.handleCatnipped(true); return onTheSpot(0); }
    if (b.catnip !== null) b.spritePlayFoleySound(b.catnip, 5, -1);
    return onTheSpot(Move.catnip);
  }
  if (b.runs || (b.runsAfterFast && getSpeed(b.pet.run, to) >= FAST)) return running;
  if (area === 3 && !leavesScreen(step) && !b.runsAfterFast && b.walkFor !== WalkFor.hiding) return Gaits.walk;
  // with another pet in its mouth it is careful
  if (b.carries && b.babyId === -1 && goal !== Goal.EnterPetDoor) return Gaits.creep;
  const own = GAIT_FOR[b.walkFor];
  if (own) return own;

  /** An itch or a cough, the more often the worse it is; the others may catch it. */
  const plagued = (n: Need): boolean => chance.percent(tdiv(need(n) - 50, 2)) && steady && !feelsAfraid(b) && inSight && !b.carries;
  if (!isEngrossed(b) && need(Need.fleas) >= 50 && plagued(Need.fleas)) { b.infectOthers(0); return onTheSpot(Move.scratch); }
  if (need(Need.sickness) >= 50 && !holdsInMouth(b) && plagued(Need.sickness)) { b.infectOthers(0); return onTheSpot(Move.cough); }
  if ((need(Need.fullness) > 98 || need(Need.fatness) > 95) && chance.percent(3) && inSight) return onTheSpot(Move.burp);
  if (far > (b.runsAfterFast ? 250 : 300) && !isCalmStep(step) && need(Need.energy) > b.mapTraitToRange(Trait.energy, 40, 20) && need(Need.fatness) < 90) {
    return need(Need.age) >= Age.adult && !clumsy ? Gaits.run : Gaits.scamper;
  }
  if (chance.percent(10) && feelsAfraid(b) && steady && inSight) return onTheSpot(Move.sulk);
  const energy = need(Need.energy), shy = far < 500 && traitOf(b, Trait.confidence) <= 20, isChild = need(Need.age) < Age.adult;
  if (!feelsAfraid(b) && (energy < 10 || (far < 250 && energy < 30) || shy)) {
    if (isChild && chance.percent(10)) return Gaits.toddleSlow;
    if (shy) hangHead(b);
    return Gaits.walkSlow;
  }
  if (need(Need.fatness) > 90 || b.petzinfo?.litterGenes) return far < 250 ? Gaits.walkFatSlow : Gaits.walkFat;
  return isChild && chance.percent(10) ? Gaits.toddle : Gaits.walk;
}

function hangHead(b: Brain): void {
  b.eyes('sad');
  stopPosture(b);
  if (!b.vm.layeredFramesRemaining(1)) b.pushLayeredUAction(Move.sadPosture, 1, 1);
}

/** Does it, with what may go wrong. */
function takeStep(b: Brain, area: number, to: Sprite, far: number, gait: Gait): void {
  const chance = dice(b), clumsy = isClumsy(b), isDog = b.adjSpecies === Species.dog, age = b.getPetBiorhythm2(Need.age), minds = !isEngrossed(b);
  let { move, posture = false } = gait;
  b.gait = move;
  if (gait.turning !== null) fudger(b, Channel.Rotation).setAimRate(gait.turning);
  if (isStandingAs(b, Pose.standing) && move === Move.walk && b.variant) {
    // what is close by it turns to first
    const way = b.getAngleBetweenSprites2(to, b.sprite), turn = normAngle(b.getSpriteRotation1(b.sprite) - way);
    if (Math.abs(turn) > 20 && far < 2 * b.reach) {
      b.number2 = way;
      b.number3 = turn;
      b.newState(State.spinOnAFoot);
      return;
    }
  }
  b.variant = 1;
  if (minds) {
    const trips = chance.percent((clumsy ? 25 : 10) - tdiv(age, 12)) && isStandingAs(b, ...WALKING) && area === 1;
    if (trips && move === Move.scamper && age < YOUNG_LEAPER) move = pick(chance, [Move.tumble, Move.rollOver, Move.rollOver])!;
    else if (trips && move === Move.run) { b.newState(State.tripAndSkid); return; }
    // (what it does from here on goes by the gait it has now, so after a bump into the case nothing else happens)
    const hitsCase = (ball: number): boolean => clumsy && (move === Move.scamper || move === Move.run) && isIntoCase(b, ball);
    if (hitsCase(b.mapFromUBall(Ball.nose)) && chance.percent(25)) {
      move = Move.bump;
      b.gait = move;
      knockToyOutOfCase(b);
      posture = true;
    }
    // the original forgets that the number of the ball depends on the species, and asks for another one (OB-220)
    if (isDog && hitsCase(isOn(fixesOf(b.pet.run), 'OB-220') ? b.mapFromUBall(Ball.nose) : Ball.nose) && chance.percent(60)) {
      move = Move.bump;
      b.gm.addGoal(new GoalToken(Goal.Metascript, Priority.must, theCase(b.pet.run)!.s, null, 0x1d0, 0, 0));
      posture = true;
    }
    if (!clumsy && move === Move.scamper && age >= Age.juvenile && isDog && chance.percent(b.mapTraitToRange(Trait.acrobatics, 0, 10))) move = Move.hopAlong;
  }
  b.gait = move;
  b.vm.pushScriptElements(Word.TargetSprite, b.spriteToken(to), b.reach, b.height, 3, Word.End);
  if (move !== 0) {
    if (posture && b.mayPose) startPosture(b, b.posture || ownPosture(b)); else stopPosture(b);
    if (b.poseNow && !b.vm.layeredFramesRemaining(1)) b.pushLayeredUAction(b.poseNow, 1, 1);
    if (!(clumsy && isDog)) b.pushUAction(move);
    else if (areWeAsleep(b)) {
      b.eyes('closed');
      b.pushDogAction(far < 2 * b.reach ? 0xbc : 0x54a);
    } else {
      const stumbles = move === Move.walkSlow ? Move.stumbleSlow : move === Move.walk ? Move.stumble : null;
      if (stumbles && chance.percent(60)) { b.gait = 0; b.pushUAction(stumbles); } else b.pushUAction(move);
    }
    b.count++;
  }
  if (([Move.run, Move.scamper] as number[]).includes(b.gait) || chance.percent(20)) getTired(b, 1, 1);
  bumpToys(b);
  if (b.popScript()[0]) return;
  lookAhead(b, far);
  b.walkFrames++;
}

/** Walking costs strength, and makes a pet hungry and thin. */
function getTired(b: Brain, energy: number, food: number): void {
  const chance = dice(b);
  if (chance.percent(b.mapTraitToRange(Trait.energy, 10, 5))) b.bio[Need.energy]!.decrement(energy);
  if (!chance.percent(food === 1 ? 10 : 15)) return;
  b.bio[Need.fullness]!.decrement(food);
  if (chance.percent(50)) b.bio[Need.fatness]!.decrement(food);
}

// ---------------------------------------------------------------- how it carries itself, where it looks

/** The ways to carry itself: how each begins and ends. While one lasts it is played over and over on top of the walk. */
const POSTURES: Partial<Record<number, readonly [begin: number, end: number]>> = { 103: [102, 104], 106: [105, 107], 109: [108, 110], 112: [111, 113] };
const ownPosture = (b: Brain): number => BREEDS[b.pet.drawer?.breed ?? '']?.gait ?? 0;

function startPosture(b: Brain, posture: number): void {
  if (b.poseNow !== 0 || !posture) return;
  const begin = POSTURES[posture]?.[0];
  if (begin) b.pushLayeredUAction(begin, 1, 1);
  b.poseNow = posture;
}
function stopPosture(b: Brain): void {
  if (!b.poseNow) return;
  const end = POSTURES[b.poseNow]?.[1];
  if (end) b.pushLayeredUAction(end, 1, 1);
  b.poseNow = 0;
}

/** On a longer way a finicky pet carries its nose high and others look at the player now and then. */
function lookAhead(b: Brain, far: number): void {
  const FAR = 300;
  if (b.looksAtOnWay !== null || b.looksAtEmpty) headTo(b, b.looksAtOnWay);
  else if (traitOf(b, Trait.finickiness) > 50 && far > FAR) {
    b.eyeTrackSprite1(null, true);
    for (const [channel, angle] of [[Channel.HeadRotation, 0], [Channel.HeadTilt, 42], [Channel.HeadCock, 0]] as const) fudger(b, channel).setAimTarget(angle);
    b.eyes('tired');
  } else if (b.carries) b.eyeTrackSprite1(null, true);
  else if (b.walkFor === WalkFor.marking) b.lookForward();
  else if (b.walksTo === CURSOR || (far > FAR && dice(b).percent(50))) b.lookAtUser();
  else headTo(b, b.walksTo);
}

// ---------------------------------------------------------------- what is in its way

/** It kicks the loose toys it walks over, which most of them answer in some way. */
export function bumpToys(b: Brain): void {
  const kase = theCase(b.pet.run)?.s ?? null, [left, top, right, bottom] = b.spriteRect(b.sprite), chance = dice(b);
  if (isShelfHere(b) && b.getIsBehindCase() && overlap(b.spriteRect(kase), [left, top, right, bottom])) return;
  const feet: Rect = [left + 10, top + 10, right - 10, bottom - 10];
  for (const toy of getAllToys(b)) {
    if (toy === b.walksTo || getSpriteHoldingSprite(b, toy) !== null || attributeOf(toy, Attr.size) >= 100 || hostSpriteOf(b, toy) !== null) continue;
    if (!overlap(feet, b.getSpriteDrawRect1(toy)) || (isOn(fixesOf(b.pet.run), 'CH-16') && b.toHide.includes(toy) && isHidden(b.pet.run, toy))) continue;      // (CH-16: not those it has just hidden)
    if (!isRooted(toy)) {
      const speed = chance.range(5, 15), way = b.getSpriteRotation1(b.sprite) + chance.range(-40, 40);
      b.setSpriteVelocity(toy, ...ahead([0, 0], way, speed, fixesOf(b.pet.run)));
    }
    if (chance.percent(80)) b.setUsed(toy);
  }
}

/** That ball of it is well inside the case, and it runs away from us. */
function isIntoCase(b: Brain, ball: number): boolean {
  if (!isShelfHere(b)) return false;
  const [left, top, right, bottom] = b.spriteRect(theCase(b.pet.run)!.s);
  return contains([left + 20, top + 20, right - 20, bottom - 20], b.getBallPoint(b.sprite, ball)) && Math.abs(b.getSpriteRotation1(b.sprite)) > 75
    && isStandingAs(b, ...WALKING);
}

/** It runs into the case so that something falls out. */
function knockToyOutOfCase(b: Brain): void {
  if (!isShelfHere(b)) return;
  const chance = dice(b), facing = b.getSpriteRotation1(b.sprite);
  b.resetStack(Reset.AtOnce, 5);
  b.vm.suppress = 1;
  if (facing !== 0 && Math.abs(facing) < 75) fudger(b, Channel.Rotation).setFudgerNow(facing > 0 ? chance.range(90, 100) : chance.range(-100, -90));
  b.caseSetVelocity(...ahead([0, 0], facing, 25));
  b.casePlaySound(chance.int(7) + 5);
  dropToyFromCase(b);
}

/** One of the toys in the open case, if any, falls out, some way to either side. */
export function dropToyFromCase(b: Brain): void {
  const kase = theCase(b.pet.run)?.s ?? null, chance = dice(b);
  const toy = getAllToys(b, true, null, null, true).find((t) => chance.percent(90) && kase !== null && hostSpriteOf(b, t) === kase && !b.isShelfMinimized());
  if (!toy) return;
  b.moveSpriteToHere(toy);
  const fling = (): number => { const right = chance.range(35, 50), left = chance.range(-50, -35); return pick(chance, [left, right])!; };
  const x = fling(), y = fling();
  b.setSpriteVelocity(toy, x, y);
  b.setUsed(toy);
}

// ---------------------------------------------------------------- the other states of a walk

/** Turns on the spot to the way it is to go. */
export function spinRound(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    const turn = b.number3, far = Math.abs(turn) > 64;
    b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, 1000, Word.SetFudgerTarget, Channel.Rotation, b.number2, Word.End);
    b.pushUAction(turn <= 0 ? (far ? Move.spinLeftFar : Move.spinLeft) : far ? Move.spinRightFar : Move.spinRight);
  }
  if (exit) { fudger(b, Channel.Rotation).reset(); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  b.variant = 0;
  b.newState(State.performLocomote);
}

/** What the scripts say has happened (Brain.cued). */
const Cue = { falls: 12 } as const;

/** Falls over its own feet, slides on in some direction, and may lose what it carries. */
export function tripAndSkid(b: Brain, enter: boolean, exit: boolean): void {
  const rotation = fudger(b, Channel.Rotation), straight = (): void => { rotation.setDriftTarget(0); rotation.aimOff = 1; };
  if (enter) { b.happened = 0; b.pushUAction(Move.tripAndSkid); }
  if (exit) { straight(); return; }
  const [played, result] = b.popScript(), chance = dice(b);
  if (played) return;
  if (b.cued(Cue.falls)) {
    if (chance.percent(15)) b.detachSprites(Ball.nose, b.getSpriteRotation1(b.sprite));
    rotation.aimOff = 0;
    rotation.setDriftTarget(chance.int(8) - 4);
  }
  if (!(result & 1)) return;
  if (!b.happened) straight();
  b.newState(State.performLocomote);
}

/** What it wants is behind the edge of the ground: it waits for a while whether it comes up again. */
export function waitForItToComeUp(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) { b.pushUAction(Move.stand); lookAhead(b, 0); b.number = 0; }
  if (exit) return;
  const [x, y] = b.getSpriteLocation1(b.walksTo), chance = dice(b);
  if (b.areaHorizonAt(x, y) < y) {
    b.resetStack(Reset.AfterAction, 5);
    b.newState(State.performLocomote);
    return;
  }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (b.number++ > 2 && chance.percent(25)) { b.setPlanStepStatus(Status.failed); return; }
  b.pushUAction(Move.stand);
  if (chance.percent(50)) lookAhead(b, 0); else b.lookAtUser();
  b.popScript();
}

export const WALKING_STATES = {
  [State.locomote]: startWalking, [State.performLocomote]: walk, [State.spinOnAFoot]: spinRound, [State.tripAndSkid]: tripAndSkid,
  [State.waitBelowHorizon]: waitForItToComeUp,
};

// ---------------------------------------------------------------- what brains answer

export const METHODS = {
  initLocomote() { initWalking(this); },
  resetLocomoteVariables0() { anyWalk(this); },
  locomoteToPoint2(x: number, y: number) {
    this.target = [x, y];
    this.walksTo = null;
    this.walksToPlace = true;
    setOff(this);
  },
  /** (nobody found: to the place it was last to go to) */
  locomoteToSprite1(thing: MaybeNobody) {
    this.walksToPlace = thing === NULL;
    this.walksTo = thing === NULL ? null : thing as Thing;
    setOff(this);
  },
  mapFromUNeutral(pose: number) { return POSES[this.adjSpecies]![pose]!; },
  isLocomotionTargetReached(thing: Thing) { return hasReached(this, thing); },
  bumpAnyToys() { bumpToys(this); },
  petGetsTiredAndHungry(energy: number, food: number) { getTired(this, energy, food); },
  _asleep() { return this.gm !== null && areWeAsleep(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;
