// A pet goes for the toy that another one has in its mouth, snatches it, and the two pull at it (the other's half of that
// is in tugging.ts).
import { petDraws, type Brain, type HandledPet } from '../brain';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle } from '../../math/petmath';
import { overlap } from '../../toys/geometry';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { attributeOf, type Rect, type Sprite, type Thing } from '../sprites';
import { inFrontOfOther } from '../tugging';
import { Act, Attr, Ball, Event, Goal, Move, Plan, State, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'steal');

export function stealToy(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.StealToy;
  else if (goal.status === Status.succeeded) goal.status = Status.over;
  else if (goal.status === Status.failed) {
    goal.status = Status.over;
    if (!b.isSpriteBeingHeldByCursor1(goal.sp1)) b.gm.addGoal(new GoalToken(Goal.ChewOnSprite, goal.priority, goal.sp1, null));
  }
}

const Step = {
  goThere: 8, going: 9, isThere: 10, glide: 12, glided: 14, missedGlide: 15, reach: 20, missedReach: 23, snatch: 24, done: 28,
} as const;

/** What puts the pet's mouth (or paw) to the toy: gliding from the walk, or stretching from where it stands. */
function reachWith(b: Brain): void {
  b.resetDockingVariables0();
  b.ownBall = b.mapFromUBall(Ball.snatching);
}

/** sp1: the toy, sp2: who has it. */
export function planStealToy(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    gm.setupGoToStep(plan, Step.goThere);
    return;
  }
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
      b.ownBall = b.mapFromUBall(Ball.snatching);
      b.offBy = 64;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.going: if (b.mayGlide === 1) { gm.setupGoToStep(plan, Step.glide); return; } break;
    case Step.isThere: case Step.missedGlide: gm.setupGoToStep(plan, Step.reach); return;
    case Step.glide:
      plan.goto = Step.goThere;
      reachWith(b);
      b.about = b.walkSpot as unknown as Thing;
      b.resetStack(Reset.Blend, 5);
      b.newState(State.blendDock);
      break;
    case Step.glided: gm.setupGoToStep(plan, Step.snatch); return;
    case Step.reach:
      plan.goto = Step.goThere;
      reachWith(b);
      b.dockNear = 25;
      b.dockFacing = 128;
      b.dockAtBall = -1;
      b.about = plan.sp1;
      b.other = plan.sp2;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.bounceDock);
      break;
    case Step.missedReach: gm.setupGoToStep(plan, Step.goThere); return;
    case Step.snatch:
      plan.goto = Step.done;
      b.resetStack(Reset.AfterAction, 5);
      b.about = plan.sp2;
      b.newState(State.stealToyAttempt);
      break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.StealToy && plan.step % 4 === 1 && b.isSpriteInContainer1(plan.sp1)) { gm.planFailure(); return; }
  endStep(b, plan, Plan.StealToy);
}

// ---------------------------------------------------------------- it snatches it

const NEAR = 30;
const heldByThem = (b: Brain): Sprite | null => brainOf(b.about)?.getHangingSprite() ?? null;

/** Its mouth is so near to it. */
function isInReach(b: Brain, toy: Thing): boolean {
  const [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.mouth)), [left, top, right, bottom] = b.getSpriteDrawRect1(toy);
  const it: Rect = left === right && top === bottom ? [left - 1, top - 1, right + 1, bottom + 1] : [left, top, right, bottom];
  return overlap([x - NEAR, y - NEAR, x + NEAR, y + NEAR], it);
}

/** snatches: the toy. */
function snatches(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.snatches = heldByThem(b);
    if (b.snatches === null) { b.setPlanStepStatus(Status.failed); return; }
    b.setHeadTracking(1, b.snatches, 1, 2500, 0);
    b.vm.headTrackAcuteness = 4;
    b.pushUAction(Move.snatch);
  }
  if (exit) return;
  const [played, result] = b.popScript(), toy = b.snatches ?? null, them = b.about;
  if (played) return;
  if (heldByThem(b) !== toy) { b.setPlanStepStatus(Status.failed); return; }
  if (!(result & 1)) return;
  if (!isInReach(b, toy)) { b.setPlanStepStatus(Status.failed); return; }
  brainOf(them)?.detachSprites(-1, 666);
  b.attachSprite(toy, b.mapFromUBall(Ball.mouth), 1, -1, them, 1, 0);
  b.setUsed(toy);
  b.pushEventTo(them, Event.toyThreatened, toy, b.sprite);
  b.newState(State.tugger);
}

// ---------------------------------------------------------------- it pulls

/** Its answers to how the other pulls; what it does by itself. */
const Pull = { tug: 0xcd, jerk: 0xce, letsOtherHave: 0xcf, isJerked: 0xd9, isJerkedToo: 0xda, wins: 0xd5 } as const;
const ANSWERS: Record<number, number> = { [Act.tugHarder]: Pull.isJerked, [Act.tugHarder + 1]: Pull.isJerkedToo };
const GROWLS = 25;

const AS_IT_IS = 666;

/** Toys drawn as balls turn with the head. */
function turnToy(b: Brain): void {
  const toy = b.getHangingSprite();
  if (toy === null || attributeOf(toy, Attr.body) !== 100) return;
  const way = normAngle(b.getSpriteRotation1(b.sprite) + (b.gripEnd ?? 0) + b.vm.nbs.head[0]!);
  b.pet.run.beh[toy.id]?.body?.(toy).setXyzRotation(AS_IT_IS, way, AS_IT_IS, true);
}

function pulls(b: HandledPet, enter: boolean, exit: boolean): void {
  const chance = dice(b), them = brainOf(b.about);
  if (enter) {
    b.gm.setGoalProcessing(false);
    b.mayLook = 0;
    b.tugged = 1;
    b.lookForward();
    b.eyeTrackSprite1(b.about);
    if (Math.abs(b.getSpriteRotation1(b.sprite)) > 64) inFrontOfOther(b);
    b.pushUAction(Move.hiss);
    b.move = Pull.tug;
    b.pushUAction(Pull.tug);
    b.mapAndPlayPetSound(Voice.tugs);
  }
  if (exit) {
    if (b.drawnWith !== null) b.drawnWith = null;
    b.drawnHow = -1;
    if (b.sm.next !== State.tuggee && b.sm.next !== State.tugEnd) b.cleanUpAfterTugging(0);
    return;
  }
  if (chance.percent(GROWLS)) b.mapAndPlayPetSound(Voice.tugs);
  turnToy(b);
  const [played, result] = b.popScript();
  if (played) return;
  if (!enter) {
    const state = them?.sm.cur ?? -1;
    if (state === State.tugger) {
      // the other has pulled it over: now that one leads
      b.resetStack(Reset.AtOnce, 5);
      b.supressNextAutoTransition();
      b.move = Pull.letsOtherHave;
      b.pushUAction(Pull.letsOtherHave);
      b.newState(State.tuggee);
      return;
    }
    if (state !== State.tuggee) {
      b.move = chance.percent(50) ? Pull.wins : Move.stand;
      b.newState(State.tugEnd);
      return;
    }
  }
  const answer = ANSWERS[them?.move ?? 0];
  if (answer !== undefined && b.move !== answer) { b.resetStack(Reset.AtOnce, 5); b.supressNextAutoTransition(); }
  if (result & 1) {
    b.move = answer ?? (chance.percent(50) ? Pull.jerk : Pull.tug);
    b.pushUAction(b.move);
    b.popScript();
  }
}

export const STATES = { [State.stealToyAttempt]: snatches, [State.tugger]: pulls };
export const PLANS = { [Plan.StealToy]: planStealToy };
export const GOALS = { [Goal.StealToy]: stealToy };
