// A pet after its prey: it watches it, creeps up to it, leaps at it and, if it gets it, has it between its paws. A cat also
// leaps at what the hand holds up and hangs on to that.
import { fixesOf } from '@/sim/context';
import { Channel } from '../body/fudgers';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import { normAngle } from '../math/petmath';
import { contains, overlap, shifted } from '../toys/geometry';
import { petDraws, pick, type Brain, type HandledPet } from './brain';
import { ahead, directionTo, distance, goingOn } from './directions';
import { Cue, aimAt, start } from './docking';
import { NEAR, grab, isHeldByAnother, limitHead } from './grip';
import { Status } from './goal-tokens';
import { isOnScreen } from './places';
import { CURSOR, attributeOf, isMouse, type Point, type Thing } from './sprites';
import { HEAD_SPEED, Pose, isStandingAs } from './walking';
import { Act, Attr, Ball, CatAct, Move, Species, State, Trait } from './words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'hunting');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
const isDog = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.dog;
const placeOf = (b: Brain, thing: Thing): Point => b.getSpriteLocation1(thing);
const farOff = (b: Brain, thing: Thing): number => distance(placeOf(b, b.sprite), placeOf(b, thing));
/** Farther than that it does not leap, by its own length. */
const FAR = 3;

const watchIt = (b: Brain): void => b.setHeadTracking(1, b.about, 0, HEAD_SPEED, 0);

// ---------------------------------------------------------------- creeping up

/** It has seen it, and gets ready. */
export function sightPrey(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    watchIt(b);
    b.pushUAction(Act.attention);
    b.pushCatAction(CatAct.crouch);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (farOff(b, b.about) < FAR * b.reach) b.resetStack(Reset.Blend, 5);
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** Close enough, before it and on the screen: now it leaps, unless it loses heart or cannot get up there. */
function decide(b: Brain, off: number): 'leap' | 'cannot' | 'on' {
  if (b.getSpriteScreenArea(b.about) === 3 || Math.abs(off) >= 40 || farOff(b, b.about) > FAR * b.reach) return 'on';
  if (b.getTraitValue2(b.sprite, Trait.confidence) <= 20 && dice(b).percent(50)) { b.pushCatAction(CatAct.wiggle); return 'on'; }
  return b.isSpriteAboveHorizon1(b.about) ? 'cannot' : 'leap';
}

/** Creeps on, towards the prey or to the edge of the ground below it. */
function creep(b: Brain): void {
  if (b.creeps === -1) b.creeps = pick(dice(b), [CatAct.creepLow, CatAct.creep, CatAct.creep, CatAct.creep])!;
  b.vm.fudge.fudgers[Channel.Rotation]!.setAimRate(100);
  let to = b.about;
  if (b.isSpriteAboveHorizon1(to)) {
    const [x, y] = placeOf(b, to);
    b.walkSpot.place(x, b.areaHorizonAt(x, y));
    to = b.walkSpot;
  }
  b.vm.pushScriptElements(Word.TargetSprite, b.spriteToken(to), 5, 5, 3, Word.End);
  b.pushCatAction(b.creeps);
}

/** A cat creeps up to its prey, stops, listens, and goes on, until it is close enough to leap. */
export function stalk(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    watchIt(b);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.crouching));
    b.creeps = -1;
    limitHead(b, 0);
  }
  if (exit) {
    b.vm.target = null;
    b.vm.fudge.fudgers[Channel.Rotation]!.reset();
    limitHead(b, null);
    return;
  }
  const [played, result] = b.popScript(), chance = dice(b);
  if (played || !(result & 1)) return;
  const turn = directionTo(placeOf(b, b.sprite), placeOf(b, b.about)) - b.getSpriteRotation1(b.sprite), off = normAngle(turn);
  if (Math.abs(off) > 100) {
    b.pushCatAction(CatAct.turnRound);
    b.pushCatAction(CatAct.crouchAgain);
    b.popScript();
    return;
  }
  const next = decide(b, off);
  if (next === 'leap') { b.setPlanStepStatus(Status.succeeded); return; }
  if (!overlap(b.spriteRect(b.sprite), b.screen())) b.rotation = directionTo(placeOf(b, b.sprite), placeOf(b, b.about));
  if (chance.percent(25) && attributeOf(b.about, Attr.food) === 100) b.pushLayeredUAction(Move.fidget, 1, 0);
  if (chance.percent(90) && next !== 'cannot') {
    b.count = 0;
    if (chance.percent(80)) creep(b);
    else {
      b.creeps = -1;
      b.pushCatAction(turn < 0 ? CatAct.sneakRight : CatAct.sneakLeft);
    }
    b.petGetsTiredAndHungry(1, 1);
  } else {
    if (next === 'cannot' && b.count++ > 2 && chance.percent(50)) { b.setPlanStepStatus(Status.failed); return; }
    b.pushCatAction(CatAct.lieInWait);
    b.creeps = -1;
  }
  b.popScript();
}

// ---------------------------------------------------------------- the leap

/** A cat that lies in wait crouches first. */
function crouchToLeap(b: Brain): void {
  if (isCat(b) && !isStandingAs(b, Pose.crouching) && isStandingAs(b, Pose.lyingInWait)) b.pushCatAction(CatAct.getUpToLeap);
}

/** How many frames after the start of the leap a dog lands: more when it has to stop running first. */
function leapTakes(b: Brain): number {
  if (!isDog(b)) return 11;
  return (isStandingAs(b, Pose.afterWalk) ? 17 : 14) + (isStandingAs(b, Pose.afterRun) ? 12 : 0) + (isStandingAs(b, Pose.afterScamper) ? 15 : 0);
}

/** Where the prey will be. */
function whereItWillBe(b: Brain): Point {
  const prey = b.about;
  if (b.isSpriteBeingHeldByCursor1(prey)) return placeOf(b, prey);
  if (isMouse(prey)) return ahead(placeOf(b, prey), (prey as { mouseObj?: { vm: { nbs: { rot?: number } } } }).mouseObj?.vm.nbs.rot ?? 0, 50, fixesOf(b.pet.run));
  return goingOn(b.getSpriteDrawPointLog(prey, 0), b.getSpriteDrawPointLog(prey, 1), leapTakes(b));
}

function leap(b: Brain): void {
  const from = placeOf(b, b.sprite), to = whereItWillBe(b), far = distance(from, to), inHand = b.isSpriteBeingHeldByCursor1(b.about);
  if (far > FAR * b.reach || b.isPointAboveHorizon1(...to) || (inHand && !isOnScreen(b, to))) { b.pushUAction(Move.stand); return; }
  const way = directionTo(from, to), isSideways = (d: number): boolean => 32 < Math.abs(d) && Math.abs(d) < 96;
  const aside = isSideways(b.getSpriteRotation1(b.sprite)) && isSideways(way);
  crouchToLeap(b);
  aimAt(b, way, b.mapFromUBall(isDog(b) && !inHand && !isMouse(b.about) ? Ball.frontPaw : Ball.frontFoot), to);
  if (!isCat(b)) { if (isDog(b)) b.pushUAction(Move.leapAt); } else if (far <= 200) b.pushUAction(dice(b).percent(50) ? Move.leapNear : Move.leapNearToo);
  else b.pushUAction(aside ? Move.leapAside : Move.leapAt);
  b.petGetsTiredAndHungry(5, 1);
}

/** Leaps at it, and has it between its paws if it lands on it. */
export function pounce(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) leap(b);
  if (exit) return;
  const [played, result] = b.popScript(), paw = b.mapFromUBall(Ball.frontPaw);
  if (played) return;
  if (b.cued(Cue.bites) && b.isSafeToAttachSprite(b.about, paw, NEAR)) grab(b, b.about, paw);
  if (result & 1) b.setPlanStepStatus(b.getHangingSprite() === b.about ? Status.succeeded : Status.failed);
}

// ---------------------------------------------------------------- it hangs from what the hand holds

/** With what it holds on: a cat with its paw, a dog with its teeth. */
const holdsOnWith = (b: Brain): number => b.mapFromUBall(isCat(b) ? Ball.frontPaw : Ball.mouth);

export function leapToHang(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    crouchToLeap(b);
    if (isStandingAs(b, Pose.leaping)) b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.standing));
    b.vm.pushScriptElements(Word.AlignBallSetup, holdsOnWith(b), ...placeOf(b, b.about), Word.End);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(Pose.leaping));
    b.petGetsTiredAndHungry(5, 1);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (b.isSafeToAttachSprite(b.about, holdsOnWith(b), NEAR)) b.newState(State.snagHanging); else b.setPlanStepStatus(Status.failed);
}

/** Its body goes where the hand is, so that it hangs from it by the paw. */
function hangFromHand(b: Brain): void {
  const ball = b.mapFromUBall(isCat(b) ? Ball.frontFoot : Ball.mouth), { xb } = b.pet, [x, y] = b.getBallPoint(b.sprite, ball), [toX, toY] = placeOf(b, CURSOR);
  const size = xb ? ((xb.base[ball]! + xb.fat[ball]!) * b.vm.nbs.ball_scale) >> 8 : 0;
  b.setDrawRect(shifted(b.pet.s.rect, toX - x, toY + Math.trunc(size / 2) - y));
}

/** Hangs on, for as long as the button is down and the hand on the screen; then it drops down with the thing. */
export function hangOn(b: HandledPet, enter: boolean, exit: boolean): void {
  const { vm } = b, rotation = vm.fudge.fudgers[Channel.Rotation]!, thing = b.about, paw = holdsOnWith(b), chance = dice(b);
  if (enter) {
    vm.pushScriptElements(Word.EnableSwing, b.spriteToken(thing), Word.End);
    vm.turnsByItself = 0;
  }
  if (exit) {
    vm.pushScriptElements(Word.ThrowMe, Word.End);
    for (const channel of [Channel.Tilt, Channel.Roll]) vm.fudge.fudgers[channel]!.state = 'idle';
    rotation.setDriftTarget(0);
    vm.turnsByItself = 1;
    if (b.tugged) b.cleanUpAfterTugging(0);
    return;
  }
  const [played, result] = b.popScript();
  if (played) return;
  const isInside = b.isSpriteInContainer1(thing), isLost = isInside || !contains(b.screen(), b.drawPoint(CURSOR));
  if (!isLost && b.shl.leftDown && !b.isSafeToAttachSprite(thing, paw, NEAR)) {
    if (result & 1) {
      if (chance.percent(10)) { b.setPlanStepStatus(thing === CURSOR ? Status.succeeded : Status.failed); return; }
      rotation.setDriftTarget(chance.range(-5, 5));
      b.pushUAction(Move.dangleFromHand);
      if (b.popScript()[0]) return;
    }
    hangFromHand(b);
    return;
  }
  if (!isLost && thing !== null && !isHeldByAnother(b, thing) && attributeOf(thing, Attr.size) !== 100) grab(b, thing, paw);
  b.resetStack(Reset.AtOnce, 5);
  if (b.tugged) b.cleanUpAfterTugging(1); else b.setPlanStepStatus(isLost ? Status.failed : Status.succeeded);
}

export const STATES = {
  [State.preStalking]: sightPrey, [State.catStalking]: stalk, [State.pouncing]: pounce, [State.snagPouncing]: leapToHang, [State.snagHanging]: hangOn,
};

export const METHODS = {
  preStalkSprite1(prey: Thing) { start(this, State.preStalking, prey); },
  catStalkSprite1(prey: Thing) { start(this, State.catStalking, prey); },
  pounceOnSprite1(prey: Thing) { start(this, State.pouncing, prey); },
  snagPounceOnSprite1(prey: Thing) { start(this, State.snagPouncing, prey); },
  snagHangDraw() { hangFromHand(this); },
  /** (Every breed can.) */
  canIPounce() { return true; },
} satisfies Record<string, unknown> & ThisType<Brain>;
