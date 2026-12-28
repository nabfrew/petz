// Two cats fight in earnest: after an ambush one has the other by the belly and swings it about, now one and now the other,
// until they fly apart. It is like wrestling (wrestle.ts), and as there each has its half of the movements.
import { petDraws, pick, type Brain } from '../brain';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle } from '../../math/petmath';
import { around, contains } from '../../toys/geometry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endPetStep, succeed } from '../plans';
import { isPet, type Thing } from '../sprites';
import { Ball, Event, Goal, Move, Plan, Priority, State, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'cat fight');
const partner = (b: Brain): Brain | null => brainOf(b.about);
const theirState = (b: Brain): number => partner(b)?.sm.cur ?? -1;

// ---------------------------------------------------------------- the goal and its plan

const AMBUSH = 0, FIGHT = 1, AFTERWARDS = 2;
const Part = { attacked: 0 } as const;

/** fights: 1 to begin with the fight. */
export function catFight(b: Brain, goal: GoalToken): void {
  const { gm } = b, { pt, sp2: them } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.part === Part.attacked && goal.fights !== 0 && goal.stage === AMBUSH) goal.stage = FIGHT;
    if (goal.stage === AMBUSH) {
      pt.plan = Plan.AmbushPet;
      const its = isPet(them) ? b.getActiveGoalOf(them) : null;
      // not if both want to begin
      if (!isPet(them) || (its?.goal === Goal.CatFight && its.part === goal.part)) { goal.status = Status.over; return; }
      [pt.part, pt.fights] = [goal.part, goal.fights];
    } else if (goal.stage === FIGHT) {
      goal.priority = Priority.now;
      pt.plan = Plan.CatFight;
      pt.part = goal.part;
    } else if (goal.stage === AFTERWARDS) {
      gm.deleteAllGoalsBeyondIndex(0, false);
      goal.priority = Priority.urgent;
      pt.plan = Plan.Metascript;
      [pt.move, pt.busy, pt.makesRoom] = [Move.wash, 0, 0];
    }
  } else if (goal.status === Status.succeeded && (goal.stage === FIGHT || (goal.stage === AMBUSH && pt.fights !== 0))) {
    goal.stage++;
    again(b);
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

const Step = { attack: 0, fought: 4, isAttacked: 40, wasAttacked: 44 } as const;
/** The pose of one that has got hold of another. */
const GRIPS = 16;

/** The step is repeated until they have ended it (fighting). */
export function planCatFight(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.fighting = 1;
    if (plan.part === Part.attacked) { gm.setupGoToStep(plan, Step.isAttacked); return; }
  }
  switch (plan.step) {
    case Step.attack:
      if (b.vm.startPose !== b.mapFromUNeutral(GRIPS)) { gm.planFailure(); return; }
      if (!b.fighting) { gm.setupGoToStep(plan, Step.fought); return; }
      plan.goto = Step.attack;
      b.pushEventTo(plan.sp2, Event.foughtWith, null, b.sprite);
      fightWith(b, plan.sp2, State.catFighter);
      break;
    case Step.fought: case Step.wasAttacked: succeed(b); return;
    case Step.isAttacked:
      if (!b.fighting) { gm.setupGoToStep(plan, Step.wasAttacked); return; }
      fightWith(b, plan.sp2, State.catFightee);
      break;
  }
  endPetStep(b, plan, Plan.CatFight);
}

function fightWith(b: Brain, them: Thing, state: number): void {
  b.about = them;
  b.happened = 0;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(state);
}

// ---------------------------------------------------------------- the fight itself

/** What the one that has the other does, up to which number of 101, and what becomes of the other. */
const SWINGS = [[30, 0x10b], [60, 0x10c], [101, 0x10d]] as const;
const IS_SWUNG: Record<number, number> = { 0x10b: 0x10e, 0x10c: 0x10f, 0x10d: 0x110 };
/** How far a frame. */
const SWING = 5;
const NOISE = 10, LOUD = [Voice.screech, Voice.caterwaul, Voice.wail], AT_FIRST = [Voice.yip, Voice.wail];
/** From so many movements on it may end; off the scene so often it does. */
const ENOUGH = 3, TOO_FAR = 2;
/** Of 100: the one that is held drops what it carries; it turns the tables. */
const DROPS = 25, TURNS = 25;

const atOnce = (b: Brain): void => { b.resetStack(Reset.AtOnce, 5); b.supressNextAutoTransition(); };
const face = (b: Brain, way: number): void => b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(normAngle(way));
/** By the belly, with its front paw. */
const grip = (b: Brain): void => b.attachSprite(b.about, b.mapFromUBall(Ball.frontPaw), 0, partner(b)?.mapFromUBall(Ball.belly) ?? -1, null, 1, 0);
function scream(b: Brain, how: readonly number[]): void {
  b.vm.resetLayeredAction(0);
  b.mapAndPlayPetSound(pick(dice(b), how)!);
}

/** It is over. `has`: the plan has worked. */
function endFight(b: Brain, has: boolean): void {
  if (!b.fighting) return;
  b.fighting = 0;
  if (isPet(b.getControlSprite())) b.detachSprites(-1, 666);
  if (has) { b.resetStack(Reset.AfterAction, 5); b.setPlanStepStatus(Status.succeeded); }
}

/** variant: the other has not followed yet. */
function nextSwing(b: Brain): number {
  b.variant = 1;
  const roll = dice(b).int(101);
  return SWINGS.find(([below]) => roll < below)![1];
}
function followSwing(b: Brain): number {
  const master = partner(b);
  if (!master?.variant) return 0;
  master.variant = 0;
  return IS_SWUNG[master.move] ?? 0;
}

/** happened: they have been at it already. count: movements so far. number2: how often it was off the scene. */
function hasTheOther(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b);
  if (enter) {
    b.mayLook = 0;
    b.variant = 0;
    b.lookForward();
    if (!b.happened) {
      atOnce(b);
      grip(b);
      scream(b, AT_FIRST);
    }
    b.happened = 1;
    b.move = nextSwing(b);
    b.number2 = b.count = b.fightTurn = 0;
    b.number = chance.range(-1, 1);
    b.pushUAction(Move.hiss);
    b.pushUAction(b.move);
  }
  if (exit) { if (b.sm.next !== State.catFightee && b.sm.next !== State.catFightEnd) endFight(b, false); return; }
  if (!enter) {
    const state = theirState(b);
    if (state === State.catFighter) { atOnce(b); b.newState(State.catFightee); return; }
    if (state !== State.catFightee) { b.newState(State.catFightEnd); return; }
  }
  const [played, result] = b.popScript();
  if (played) return;
  b.fightTurn = SWING;
  if (chance.percent(NOISE)) scream(b, LOUD);
  if (!(result & 1)) return;
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), [l, t, r, m] = b.pet.run.playpen;
  if (left < l || right > r || top < t || bottom > m) b.number2++;
  if ((chance.percent(50) || b.number2 > TOO_FAR) && b.count > ENOUGH) { b.newState(State.catFightEnd); return; }
  const isInTheAir = (pet: Thing): boolean => b.isPointAboveHorizon1(b.getSpriteLocation1(pet)[0], b.getSpriteDrawRect1(pet)[3]);
  if (isInTheAir(b.sprite) && isInTheAir(b.about)) { b.newState(State.catFightEnd); return; }
  b.move = nextSwing(b);
  if (b.number !== 0) b.number = pick(chance, [-1, 1])!;
  b.pushUAction(b.move);
  if (!b.popScript()[0]) b.count++;
}

/** A toy that they roll over, it takes into its mouth; out of the case it tears it, and the case shakes. */
function grabToy(b: Brain): void {
  const chance = dice(b), there = around(b.spriteRect(b.sprite), b.getSpriteDrawRect1(b.about)), kase = b.caseSprite();
  for (const toy of b.getAllToys(null, true, true)) {
    if (!contains(there, b.getSpriteLocation1(toy))) continue;
    if (kase !== null && b.isShelfHere() && b.hostAlpoOf(toy) === kase && !b.isShelfMinimized()) {
      b.moveSpriteToHere(toy);
      const push = [chance.range(-20, 20), chance.range(-20, 20)] as const;
      b.caseSetVelocity(...push);
      b.casePlaySound(chance.int(7) + 5);
    }
    if (b.hostAlpoOf(toy) === null) {
      b.attachSprite(toy, b.mapFromUBall(Ball.mouth), 0, -1, null, 1, 0);
      b.setUsed(toy);
      return;
    }
  }
}

function isHeld(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b), other = partner(b);
  if (enter) {
    b.mayLook = 0;
    b.count = 0;
    b.lookForward();
    if (!b.happened) {
      atOnce(b);
      face(b, (other?.rotation ?? 0) + 64);
      scream(b, AT_FIRST);
    }
    b.happened = 1;
    b.move = followSwing(b);
    if (b.move !== 0) { b.pushUAction(b.move); b.pushUAction(Move.hiss); }
  }
  if (exit) { if (b.sm.next !== State.catFighter && b.sm.next !== State.catFightEnd) endFight(b, false); return; }
  if (b.getControlSprite() !== null && chance.percent(DROPS)) b.detachSprites(300, 666);
  if (theirState(b) !== State.catFighter) { b.newState(State.catFightEnd); return; }
  const swing = other?.fightTurn ?? 0;
  if (swing !== 0) face(b, b.rotation + swing);
  const [played, result] = b.popScript();
  if (played) return;
  if (chance.percent(NOISE)) scream(b, LOUD);
  if (!(result & 1)) return;
  if (b.getControlSprite() === null) grabToy(b);
  b.move = followSwing(b);
  if (chance.percent(TURNS) && b.move !== 0) {
    atOnce(b);
    other?.detachSprites(-1, 666);
    grip(b);
    b.newState(State.catFighter);
    return;
  }
  if (b.move !== 0) {
    b.pushUAction(b.move);
    if (b.popScript()[0]) return;
  }
  b.count++;
}

function fliesApart(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.detachSprites(-1, 666);
    atOnce(b);
    b.pushUAction(Move.endFight);
    scream(b, AT_FIRST);
  }
  if (exit) { endFight(b, true); return; }
  const [played, result] = b.popScript();
  if (!played && result & 1) endFight(b, true);
}

export const STATES = { [State.catFighter]: hasTheOther, [State.catFightee]: isHeld, [State.catFightEnd]: fliesApart };
export const PLANS = { [Plan.CatFight]: planCatFight };
export const GOALS = { [Goal.CatFight]: catFight };
