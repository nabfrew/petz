// A tug of war: a pet takes hold of the other end of what the player holds out to it, or asks another pet to pull. (The player pulling at
// what a pet has in its mouth: tugging.ts.)
import { showBall } from '../../draw/fur';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { petDraws, type Brain } from '../brain';
import { distance } from '../directions';
import { NEXT_STEP, Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { findToy } from '../find-toys';
import { startHolding } from '../grip';
import { again, succeed } from '../plans';
import { T_EQ, isPet, isSprite, type Point, type Sprite, type Thing } from '../sprites';
import { ANY_WAY, Attr, Ball, DogAct, Event, Goal, Kind, Move, NO_THROW, Plan, Species, State, Voice } from '../words';
import { fromMouth } from './suckle';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'tug of war');

// ---------------------------------------------------------------- it pulls

/** The end of the toy that it bites on, which is not seen while it does. */
const BITTEN = 13;
/** What the toy is told: by whom it is held, and how. */
const PULLED = 3, HELD = 1;
const varsOf = (toy: Thing): Record<string, unknown> => (isSprite(toy) ? (toy.vars ??= {}) as Record<string, unknown> : {});

interface TuggedToy { constructor: { HAND_BALL?: number } }
/** Where the hand has the toy. */
function handEnd(b: Brain, toy: Thing): Point {
  const its = isSprite(toy) ? b.pet.run.beh[toy.id] as TuggedToy | null | undefined : null;
  return b.getBallPoint(toy, its?.constructor.HAND_BALL ?? 16);
}
/** How far the toy is drawn out. */
const stretchOf = (toy: Thing): number => (toy as { ballz?: { vm: { nbs: { scale_xyz: number[] } } | null } | null } | null)?.ballz?.vm?.nbs.scale_xyz[2] ?? 0;

/** move: the pull it is at: easy, slack, strong, as strong as can be. */
const Pull = { easy: Move.pulls, slack: Move.pullsSlack, strong: Move.isPulled, strongest: Move.isPulledHard } as const;
const EASED: Readonly<Record<number, number>> = { [Pull.slack]: Pull.easy, [Pull.strongest]: Pull.strong };

const bite = (b: Brain): void => { b.vm.resetLayeredAction(0); b.pushLayeredUAction(Move.snap, 1, 0); };
/** variant: the toy is its own now. */
function letGoOf(b: Brain): void {
  if (!b.variant) b.detachSprites(NO_THROW, ANY_WAY);
  const toy = b.pullsAt;
  if (toy !== null) {
    Object.assign(varsOf(toy), { puller: 0, carriedHow: b.hangsFrom === toy ? HELD : 0 });
    showBall(toy, BITTEN, true);
  }
  for (const channel of [Channel.HeadCock, Channel.RightLid, Channel.LeftLid]) b.vm.fudge.fudgers[channel]!.reset();
}
/** It is over, and it shows that: happened. */
function end(b: Brain, move: number): void {
  b.happened = 1;
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
  b.pushUAction(move);
}
/** With one of the two on its way to it already it is certain; else it may be. */
const comesTo = (b: Brain, surely: number, perhaps: number): boolean => b.move === surely || (b.move === perhaps && dice(b).percent(50));

function pull(b: Brain, enter: boolean, exit: boolean): void {
  const hand = b.cursorSprite, mouth = b.mapFromUBall(Ball.mouth), chance = dice(b);
  if (enter) {
    b.happened = b.variant = b.count = 0;
    b.pullsAt = b.about;
    Object.assign(varsOf(b.pullsAt), { puller: b.sprite, carriedHow: PULLED });
    startHolding(b, b.pullsAt as Sprite, mouth, false, 0, BITTEN);
    showBall(b.pullsAt, BITTEN, false);
    b.lookAtSprite1(hand);
    b.eyes('mean');
    bite(b);
    b.move = Pull.easy;
    b.pushUAction(Pull.easy);
  }
  if (exit) { letGoOf(b); return; }
  const toy = b.pullsAt, at = b.getBallPoint(b.sprite, mouth), handAt = handEnd(b, toy);
  // how much farther away the hand is than the end of the toy it holds
  const strain = distance(at, b.drawPoint(hand)) - distance(at, handAt), stretch = stretchOf(toy);
  if (!b.happened) {
    if (chance.percent(5) && b.vm.layeredFramesRemaining(2) === 0 && b.getAdjValue(Attr.species) === Species.dog) b.vm.pushLayeredAction(DogAct.growlWithMouthFull, -1, 1, 2, -1);
    if (chance.percent(10)) b.mapAndPlayPetSound(Voice.tugs);
    if (!b.isSpriteBeingHeldByCursor1(toy)) {
      // the player has let go
      b.attachSprite(toy, mouth, 1, -1, b.about, 1, 0);
      b.variant = 1;
      varsOf(toy).carriedHow = HELD;
      if (!comesTo(b, Pull.slack, Pull.easy)) { b.setPlanStepStatus(Status.succeeded); return; }
      end(b, Move.tugWon);
    }
    if (strain > 50 || stretch > 30) {
      if (!comesTo(b, Pull.strongest, Pull.strong)) {
        bite(b);
        b.setPlanStepStatus(Status.succeeded);
        return;
      }
      end(b, Move.tugLost);
      letGoOf(b);
    }
  }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (b.happened) { b.setPlanStepStatus(Status.succeeded); return; }
  if (strain < 0 && stretch === 0) b.move = b.move === Pull.easy ? Pull.slack : Pull.easy;
  else if (strain <= 20 && stretch <= 0) b.move = EASED[b.move] ?? b.move;
  else if (b.move === Pull.strong) {
    b.move = Pull.strongest;
    b.vm.fudge.fudgers[Channel.Rotation]!.setAimRate(100);
    b.vm.pushScriptElements(Word.TargetSprite, b.spriteToken(hand), b.reach, b.height, 3, Word.End);
  } else b.move = Pull.strong;
  b.pushUAction(b.move);
  if (b.move === Pull.strongest) b.vm.pushScriptElements(Word.TargetSprite, 0, 0, 0, 0, Word.End);
  b.popScript();
}

// ---------------------------------------------------------------- the plan

const Step = {
  goThere: 0, wait: 4, waiting: 5, waited: 6, bite: 8, done: 12,
  goToPet: 44, turn: 48, notTurned: 51, ask: 52, asking: 53, asked: 54, answered: 56,
} as const;
const CLOSE = 20;

/** sp1: the toy. sp2: the pet it is to ask, if it is one. */
export function planTugOnSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: toy, sp2: them } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.asked = 0;
    if (isPet(them)) { goTo(Step.goToPet); return; }
  }
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      Object.assign(b, { facesFrom: -64, facesTo: 64, offBy: 64, setsOff: dice(b).percent(50) ? 1 : 0 });
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.wait:
      b.waitAndWatchSprite3(toy, Move.waitsToBite, 0);
      b.eyes('mean');
      break;
    case Step.waiting:
      if (!b.isSpriteBeingHeldByCursor1(toy)) { gm.planFailure(); return; }
      if (!b.isLocomotionTargetReached(toy)) { goTo(Step.goThere); return; }
      if (fromMouth(b, toy) < CLOSE) { goTo(Step.bite); return; }
      break;
    case Step.waited: goTo(Step.wait); return;
    case Step.bite:
      plan.goto = 0;
      b.about = toy;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.userTugToyTugging);
      break;
    case Step.done:
    case Step.answered: succeed(b); return;
    case Step.goToPet:
      if (b.getAffinity(them)[1][0] === 0) b.eyes('mean');
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.nearEnough = b.reach * 2;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.turn: {
      // away from the side of the room, that there is room for the other
      const way = b.pet.run.playpen[2] - b.getSpriteDrawRect1(b.sprite)[2] >= b.reach ? -64 : 64;
      if (Math.abs(way - b.getSpriteRotation1(b.sprite)) < 25) { goTo(Step.ask); return; }
      b.bounceToRotation1(way);
      if (plan.plan !== Plan.TugOnSprite) return;
      b.lookAtSprite1(them);
      b.vm.headTrackAcuteness = 4;
      break;
    }
    case Step.notTurned: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Step.turn); return;
    case Step.ask:
      b.pushEventTo(them, Event.stealing, null, b.sprite);
      b.waitAndWatchSprite3(them, Move.waitGladly, 0);
      break;
    case Step.asking: if (plan.asked > 5) { gm.planFailure(); return; } break;
    case Step.asked:
      plan.asked = plan.asked + 1;
      goTo(Step.ask);
      return;
  }
  if (plan.plan !== Plan.TugOnSprite) return;
  const phase = plan.step % 4;
  if (phase === 3 || (phase === 1 && b.isSpriteInContainer1(toy))) gm.planFailure();
  else if (phase === 2) {
    plan.status = NEXT_STEP;
    gm.updatePlan(plan);
  }
}

const GET_IT_OUT = 0, TAKE_IT = 1, TUG = 2;
/** isMine: 1 when the toy is its own. */
export function tugOnSprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: toy } = goal, holder = b.getSpriteHoldingSprite1(toy);
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(toy)) { goal.status = Status.over; return; }
    if (b.isSpriteInContainer1(toy)) goal.stage = GET_IT_OUT;
    else {
      goal.stage = holder === null ? TAKE_IT : TUG;
      goal.isMine = holder === null || holder === b.sprite ? 1 : 0;
    }
    if (goal.stage === GET_IT_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE_IT) Object.assign(pt, { plan: Plan.PickUpSprite, byEnd: 1, keeps: 0 });
    else {
      goal.givesWay = 1;
      pt.plan = Plan.TugOnSprite;
    }
  } else if ((goal.status === Status.succeeded && goal.stage < TUG) || (goal.status === Status.failed && holder === b.cursorSprite)) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const METHODS = {
  /** Something to pull at, or at least a stick. */
  findTugToy() { return findToy(this, [[Attr.kind, T_EQ, Kind.tug]]) ?? findToy(this, [[Attr.kind, T_EQ, Kind.stick]]); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = { [State.userTugToyTugging]: pull };
export const PLANS = { [Plan.TugOnSprite]: planTugOnSprite };
export const GOALS = { [Goal.TugOnSprite]: tugOnSprite };
