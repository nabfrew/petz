// Two pets wrestle: one creeps up on the other, leaps on it and gets a grip, and then they roll over each other, now one
// on top and now the other, until one of them has had enough. The one on top (the wrestler) says what is done next, the
// other (the wrestlee) follows: each has its half of the movement.
import { petDraws, pick, type Brain } from '../brain';
import { isCaseBetween } from '../case-edge';
import { brainOf } from '../events';
import { Bond } from '../feelings';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { normAngle } from '../../math/petmath';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { again, endPetStep, succeed } from '../plans';
import { attributeOf, isPet, type Point, type Thing } from '../sprites';
import { NO_TURN } from '../docking';
import { ANY_WAY, Attr, Ball, Event, Goal, Move, NO_THROW, Plan, Species, State } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'wrestle');
const isIn = (b: Brain, pose: number): boolean => b.vm.startPose === b.mapFromUNeutral(pose);

// ---------------------------------------------------------------- getting a grip

/** Pixels that the other may move meanwhile: more for a leap. */
const STEADY = { leap: 30, other: 15 } as const;
const Cue = { there: 0, turnedOver: 2 } as const;

/** It stretches until a ball of its body, dockBall, is where one of the other's, dockAtBall, is; dockFacing: turned so far away from the way that one is. */
function bounceToContact(b: Brain, enter: boolean, exit: boolean): void {
  const them = b.about;
  if (enter) {
    b.dockWas = [...b.getSpriteLocation1(them)];
    const spot: Point = [...b.getBallPoint(them, b.dockAtBall)];
    if (isCaseBetween(b, them)) b.move = Move.stand;
    else {
      if (b.dockFacing !== NO_TURN) b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, 2000, Word.SetFudgerTarget, Channel.Rotation, normAngle(b.getSpriteRotation1(them) + b.dockFacing), Word.End);
      if (b.dockBall === b.mapFromUBall(Ball.docking)) b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.vm.pushScriptElements(Word.AlignBallSetup, b.dockBall, ...spot, Word.End);
    }
    b.pushUAction(b.move);
    b.place = spot;
  }
  if (exit) { b.vm.fudge.fudgers[Channel.Rotation]!.reset(); return; }
  const may = b.move === Move.pounce ? STEADY.leap : STEADY.other, now = b.getSpriteLocation1(them);
  if (now.some((v, i) => Math.abs(v - b.dockWas[i]!) > may)) { b.setPlanStepStatus(Status.failed); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.there)) {
    const at = b.getBallPoint(b.sprite, b.dockAtBall), [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), dx = b.place[0] - at[0], dy = b.place[1] - at[1];
    b.setDrawRect([left + dx, top + dy, right + dx, bottom + dy]);
  }
  if (result & 1) b.setPlanStepStatus(b.move === Move.stand ? Status.failed : Status.succeeded);
}

/** Leaps so on the other. */
export function bounceOnto(b: Brain, them: Thing, move: number): void {
  b.about = them;
  b.move = move;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.bounceContactDock);
}

// ---------------------------------------------------------------- rolling about

/** Lying on the other, under it, on its feet over it, on its back below it: the poses between two movements. */
const Pose = { grips: 16, onTop: 17, under: 18, over: 19, below: 20, walking: 5 } as const;

/** What the one on top does and what the other does with it. */
const Hold = { roll: 0xe6, shake: 0xe8, letUp: 0xec, bite: 0xee, kick: 0xf0, push: 0xf1, pull: 0xf2, press: 0xf3, comeDown: 0xfd } as const;
const SUFFERS: Record<number, number> = {
  [Hold.roll]: 0xe7, [Hold.shake]: 0xe9, [Hold.letUp]: 0xf5, [Hold.bite]: 0xed, [Hold.kick]: 0xef, [Hold.push]: 0xf6, [Hold.pull]: 0xf7, [Hold.press]: 0xf8, [Hold.comeDown]: 0xfb,
};
const SHAKEN = 0xe9;
/** Of 101: up to which number it does which. */
type Chances = readonly (readonly [below: number, move: number])[];
const ON_TOP: Chances = [[30, Hold.roll], [60, Hold.shake], [101, Hold.letUp]];
const OVER: Chances = [[15, Hold.press], [30, Hold.push], [55, Hold.pull], [60, Hold.bite], [65, Hold.kick], [101, Hold.comeDown]];

/** The one below turns the two of them over; what the other does then. */
const Turn = { fromUnder: 0xeb, fromUnderFar: 0xfc, fromBelow: 0xf9 } as const;
const TURNED: Record<number, number> = { [Turn.fromUnder]: 0xea, [Turn.fromUnderFar]: 0xfa, [Turn.fromBelow]: 0xf4 };

/** Growls and squeals, times in a hundred frames. */
const NOISE = { shaking: 10, turning: 10, else: 2 } as const, SQUEAL = 9;
/** From so many turns on it may have had enough. */
const ENOUGH = { onTop: 2, below: 3 }, HAS_ENOUGH = 5;

const partner = (b: Brain): Brain | null => brainOf(b.about);
const theirState = (b: Brain): number => partner(b)?.sm.cur ?? -1;
/** How they are at it: in earnest or for fun. */
const attitude = (b: Brain): number => (b.getSpriteRelationship(b.about).bond === Bond.enemies ? Move.hiss : Move.playBow);
/** The young do not stay below for long. */
const turnsOver = (b: Brain): number => (b.getIsAdult() ? 25 : 80);
const maybeSqueal = (b: Brain, percent: number): void => { if (dice(b).percent(percent)) b.mapAndPlayPetSound(SQUEAL); };

/** It is drawn by itself again. */
const standsApart = (b: Brain): void => {
  b.drawnWith = null;
  b.drawnHow = -1;
  b.setZ(50);
};
const atOnce = (b: Brain): void => {
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
};
const face = (b: Brain, way: number): void => b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(normAngle(way));
/** By the neck, with its front paws. */
const grip = (b: Brain, theirNeck: number): void => b.attachSprite(b.about, b.mapFromUBall(Ball.frontPaw), 0, theirNeck, null, 1, 0);
const neckOf = (pet: Brain | null): number => pet?.mapFromUBall(Ball.belly) ?? -1;

/** What it does next, as it lies or stands. */
function nextHold(b: Brain): number {
  b.variant = 1;
  const roll = dice(b).int(101), chances = isIn(b, Pose.onTop) ? ON_TOP : isIn(b, Pose.over) ? OVER : [];
  return chances.find(([below]) => roll < below)?.[1] ?? 0;
}
/** Its half of what the other does, if that has just begun something. */
function followHold(b: Brain): number {
  const master = partner(b);
  if (!master?.variant) return 0;
  master.variant = 0;
  return SUFFERS[master.move] ?? 0;
}

/** It is over: they let go of each other. `has`: the plan has worked. */
export function endWrestling(b: Brain, has: unknown): void {
  if (!b.wrestling) return;
  b.wrestling = 0;
  if (isPet(b.getControlSprite())) b.detachSprites(NO_THROW, ANY_WAY);
  if (has) { b.resetStack(Reset.AfterAction, 5); b.setPlanStepStatus(Status.succeeded); }
}

/** happened: they have been at it already. number: which way it swings the other when it shakes it, shakes by how much. count: movements so far. number2: they are off the scene. */
function onTop(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b);
  if (enter) {
    b.mayLook = 0;
    standsApart(b);
    b.variant = 0;
    b.lookForward();
    if (b.happened) b.move = nextHold(b);
    else {
      atOnce(b);
      grip(b, neckOf(partner(b)));
      b.move = Move.grab;
    }
    b.happened = 1;
    b.number2 = b.count = b.shakes = 0;
    b.number = chance.range(-1, 1);
    b.pushUAction(attitude(b));
    b.pushUAction(b.move);
  }
  if (exit) { if (b.sm.next !== State.wrestleSwitch) endWrestling(b, false); return; }
  if (!enter) {
    const state = theirState(b);
    if (state === State.wrestleSwitch) { b.newState(State.wrestleSwitch); return; }
    if (state !== State.wrestlee) { endWrestling(b, true); return; }
  }
  const [played, result] = b.popScript(), shakes = b.move === Hold.shake;
  if (played) return;
  b.shakes = 0;
  if (shakes && b.number !== 0 && chance.percent(50)) {
    b.shakes = chance.range(1, 5) * b.number;
    face(b, b.shakes + b.rotation);
  }
  maybeSqueal(b, shakes ? NOISE.shaking : NOISE.else);
  if (!(result & 1)) return;
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), [l, t, r, m] = b.pet.run.playpen;
  if (left < l || right > r || top < t || bottom > m) b.number2++;
  if ((chance.percent(HAS_ENOUGH) && b.count >= ENOUGH.onTop) || b.number2 > 0) { endWrestling(b, true); return; }
  b.move = nextHold(b);
  if (b.number !== 0) b.number = pick(chance, [-1, 1])!;
  b.pushUAction(b.move);
  if (!b.popScript()[0]) b.count++;
}

function below(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b);
  if (enter) {
    b.mayLook = 0;
    b.count = 0;
    standsApart(b);
    b.lookForward();
    if (b.happened) b.move = followHold(b);
    else {
      atOnce(b);
      b.move = Move.isGrabbed;
      face(b, (partner(b)?.rotation ?? 0) - 64);
    }
    b.happened = 1;
    if (b.move !== 0) { b.pushUAction(b.move); b.pushUAction(attitude(b)); }
  }
  if (exit) { if (b.sm.next !== State.wrestleSwitch) endWrestling(b, false); return; }
  if (!([State.wrestler, State.wrestleSwitch, State.nipToWrestle] as number[]).includes(theirState(b))) { endWrestling(b, true); return; }
  const swing = partner(b)!.shakes;
  if (swing) face(b, b.rotation + swing);
  const [played, result] = b.popScript();
  if (played) return;
  maybeSqueal(b, b.move === SHAKEN ? NOISE.shaking : NOISE.else);
  if (!(result & 1)) return;
  if (chance.percent(HAS_ENOUGH) && b.count >= ENOUGH.below) { endWrestling(b, true); return; }
  b.move = followHold(b);
  if (chance.percent(turnsOver(b)) && b.move !== 0) { b.newState(State.wrestleSwitch); return; }
  if (b.move !== 0) {
    b.pushUAction(b.move);
    if (b.popScript()[0]) return;
  }
  b.count++;
}

/** The one below turns them over; onTop: this is the other one. */
function turnOver(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    atOnce(b);
    if (isIn(b, Pose.onTop) || isIn(b, Pose.over)) {
      b.onTop = 1;
      b.move = TURNED[partner(b)?.move ?? 0] ?? 0;
    } else if (isIn(b, Pose.under)) {
      b.onTop = 0;
      b.move = dice(b).percent(turnsOver(b)) ? Turn.fromUnder : Turn.fromUnderFar;
    } else if (isIn(b, Pose.below)) {
      b.onTop = 0;
      b.move = Turn.fromBelow;
    }
    if (b.move === 0) { endWrestling(b, true); return; }
    b.pushUAction(b.move);
  }
  if (exit) { if (b.sm.next !== State.wrestler && b.sm.next !== State.wrestlee) endWrestling(b, false); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.turnedOver) && !b.onTop) {
    const other = partner(b);
    other?.detachSprites(NO_THROW, ANY_WAY);
    grip(b, neckOf(other));
  }
  const state = theirState(b);
  if (!enter && !([State.wrestleSwitch, State.nipToWrestle, State.wrestler, State.wrestlee] as number[]).includes(state)) { endWrestling(b, true); return; }
  if (b.onTop && state === State.wrestler) {
    atOnce(b);
    b.newState(State.wrestlee);
    return;
  }
  maybeSqueal(b, NOISE.turning);
  if (result & 1 && !b.onTop) b.newState(State.wrestler);
}

/** With whom; on top or below. */
function wrestleWith(b: Brain, pet: Thing, isOnTop: boolean): void {
  b.about = pet;
  b.happened = 0;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(isOnTop ? State.wrestler : State.wrestlee);
}

// ---------------------------------------------------------------- plans: the ambush, the fight

/** Steps, times four, with phase 2 of some. */
const Ambush = { creep: 0, closer: 4, leap: 8, landed: 10, missed: 11, pounce: 12, pounced: 14, getReady: 28, isReady: 30, done: 32, isAmbushed: 40, wasAmbushed: 44 } as const;

/** part: 0 for the one that is attacked. fights: at the end 1 when it wants to go on and wrestle. */
export function planAmbushPet(b: Brain, plan: PlanToken): void {
  const { gm } = b, pet = plan.sp2, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.areEnemies = b.getSpriteRelationship(pet).bond === Bond.enemies ? 1 : 0;
    b.resetStack(Reset.AfterAction, 5);
    if (plan.part === 0) { gm.setupGoToStep(plan, Ambush.isAmbushed); return; }
  }
  switch (plan.step) {
    case Ambush.creep:
    case Ambush.closer:
      plan.times = 0;
      b.resetLocomoteVariables0();
      if (plan.step === Ambush.creep) b.setsOff = plan.ticks14 === 0 && chance.percent(50) ? 1 : 0;
      b.offBy = plan.step === Ambush.creep ? 64 : 32;
      b.looksAround = 0;
      b.locomoteToSprite1(plan.p2);
      if (plan.areEnemies) b.pushUAction(Move.hiss);
      break;
    case Ambush.leap:
      if (!isIn(b, Pose.walking)) { gm.setupGoToStep(plan, Ambush.getReady); return; }
      b.resetDockingVariables0();
      b.dockBall = b.mapFromUBall(Ball.frontPaw);
      b.dockAtBall = neckOf(brainOf(pet));
      b.dockFacing = NO_TURN;
      b.lookForward();
      b.bounceContactDockToSprite2(pet, Move.pounce);
      break;
    case Ambush.landed: {
      // else it only throws itself at the other; two cats never leave it at that
      const goesOn = chance.percent(80) || (b.adjSpecies === Species.cat && pet !== null && attributeOf(pet, Attr.species) === Species.cat);
      plan.fights = goesOn ? 1 : 0;
      if (goesOn) { gm.setupGoToStep(plan, Ambush.done); return; }
      b.pushEventTo(pet, Event.leaptOn, null, b.sprite);
      gm.setupGoToStep(plan, Ambush.pounce);
      return;
    }
    case Ambush.missed: gm.planFailure(); return;
    case Ambush.pounce: b.playUAction4(Move.pounceOn, 0, plan.sp1, pet, true); break;
    case Ambush.pounced: gm.setupGoToStep(plan, Ambush.done); return;
    case Ambush.getReady: b.playUAction4(Move.getReady, 0, plan.sp1, pet, true); break;
    case Ambush.isReady: gm.setupGoToStep(plan, Ambush.leap); return;
    case Ambush.done:
    case Ambush.wasAmbushed: succeed(b); return;
    case Ambush.isAmbushed:
      atOnce(b);
      b.lookAtSprite1(pet);
      b.playUAction4(Move.ambushed, 0, plan.sp1, pet, true);
      break;
  }
  endPetStep(b, plan, Plan.AmbushPet);
}

const Fight = { onTop: 0, fought: 4, below: 40, foughtBelow: 44 } as const;

/** part: 0 for the one that is attacked. The step is repeated until they have ended it (wrestling). */
export function planWrestlePet(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.wrestling = 1;
    if (plan.part === 0) { gm.setupGoToStep(plan, Fight.below); return; }
  }
  switch (plan.step) {
    case Fight.onTop:
      if (!isIn(b, Pose.grips)) { gm.planFailure(); return; }
      if (!b.wrestling) { gm.setupGoToStep(plan, Fight.fought); return; }
      plan.goto = Fight.onTop;
      b.pushEventTo(plan.sp2, Event.wrestledWith, null, b.sprite);
      wrestleWith(b, plan.sp2, true);
      break;
    case Fight.below:
      if (!b.wrestling) { gm.setupGoToStep(plan, Fight.foughtBelow); return; }
      plan.goto = Fight.below;
      wrestleWith(b, plan.sp2, false);
      break;
    case Fight.fought:
    case Fight.foughtBelow: succeed(b); return;
  }
  endPetStep(b, plan, Plan.WrestlePet);
}

// ---------------------------------------------------------------- the goal

const AMBUSH = 0, FIGHT = 1;

/** part: 0 for the one that is attacked. fights: 1 to begin with the fight. */
export function wrestlePet(b: Brain, goal: GoalToken): void {
  const { pt, sp2: pet } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === AMBUSH && goal.part === 0 && goal.fights !== 0) goal.stage = FIGHT;
    if (goal.stage === AMBUSH) {
      pt.plan = Plan.AmbushPet;
      const its = isPet(pet) && pet !== b.sprite ? b.getActiveGoalOf(pet) : null;
      // not if both want to begin
      if (!isPet(pet) || pet === b.sprite || (its?.goal === Goal.WrestlePet && its.part === goal.part)) { goal.status = Status.over; return; }
      [pt.part, pt.fights] = [goal.part, goal.fights];
    } else if (goal.stage === FIGHT) {
      pt.plan = Plan.WrestlePet;
      pt.part = goal.part;
    }
  } else if (goal.status === Status.succeeded && goal.stage === AMBUSH && pt.fights !== 0) {
    goal.stage = FIGHT;
    again(b);
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.bounceContactDock]: bounceToContact, [State.wrestler]: onTop, [State.wrestlee]: below, [State.wrestleSwitch]: turnOver };
export const PLANS = { [Plan.AmbushPet]: planAmbushPet, [Plan.WrestlePet]: planWrestlePet };
export const GOALS = { [Goal.WrestlePet]: wrestlePet };
