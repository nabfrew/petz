// Two pets mate: one leads the other to the middle of the ground, they do their dance twice, stand side by side, and then
// the heart covers them. Whether anything comes of it is found out in breeding.ts.
import type { Heart } from '../../scene/heart';
import { petDraws, pick, type Brain } from '../brain';
import { brainOf } from '../events';
import { Reset } from '../../body/script-player';
import { normAngle, tdiv } from '../../math/petmath';
import { ancestryOf, mate as conceiveYoung } from '../../pet/breeding';
import { half } from '../../toys/geometry';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import type { Point } from '../sprites';
import { Attr, Ball, Goal, Move, Need, Plan, Species, State, Voice } from '../words';
import { WalkFor } from '../walking';
import { takeOtherPart } from './flirting';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'mating');

/** Which of the two it is (part). */
const Part = { follows: 0, leads: 1 } as const;

export function mate(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 0;
    goal.pt.plan = Plan.Mate;
    takeOtherPart(b, goal);
    goal.pt.part = goal.part;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

/** (The original has these two and leaves them empty.) */
const nothing = (): void => {};

/** Steps, times four, with some of their phases. The one that follows begins at `letGo`. */
const Step = {
  goThere: 0, going: 1, face: 4, expect: 8, expecting: 9, expected: 10, dance: 12, failed: 15, danced: 16,
  waitForLead: 20, waitingForLead: 21, waitedForLead: 22, besideThem: 24, turn: 28, turned: 30, waitForThem: 40, waitingForThem: 41, waitedForThem: 42,
  heart: 44, done: 48,
  letGo: 52, sniffAfter: 56, sniffing: 57, sniffed: 58, goAfter: 60, goingAfter: 61, toTheirNose: 64, beforeThem: 68, touch: 72, touched: 74, missed: 75,
} as const;
/** Of the one that leads: it has turned by then. */
const HAS_TURNED = 36;
/** The two stand at right angles to us, facing each other, to within so much. */
const SIDEWAYS = 64, NEARLY = 20;
/** How far before the other's nose it goes. */
const BEFORE_NOSE = 15;

/** The middle of the ground. */
function middleOfGround(b: Brain): Point {
  const [left, top, right, bottom] = b.screen(), x = left + tdiv(right - left, 2), horizon = b.areaHorizonAt(x, 0);
  return [x, horizon + tdiv(top + tdiv(bottom - top, 2) - horizon, 2)];
}

function giveUp(b: Brain, plan: PlanToken): void {
  b.resetStackOf(plan.sp2, Reset.AfterAction, 5);
  b.gm.planFailure();
}

export function planMate(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, other = brainOf(them), leads = plan.part === Part.leads, species = b.getAdjValue(Attr.species);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (!leads) { gm.setupGoToStep(plan, Step.letGo); return; }
    b.addGoalTo(them, new GoalToken(Goal.Mate, gm.activeGoalToken().priority, b.sprite, b.sprite, Part.follows, 0, 0));
  }
  const theirs = (): PlanToken | null => { const its = b.getActiveGoalOf(them)?.pt; return its?.plan === plan.plan ? its : null; };
  const at = theirs()?.step ?? null, isVisitor = (): boolean => b.amIHostChar() || !!other?.amIHostChar();
  const waitStep = (step: number): void => gm.setupGoToStep(plan, step);
  switch (plan.step) {
    // the one that leads
    case Step.goThere: {
      if (isVisitor() || (species !== Species.cat && species !== Species.dog)) { giveUp(b, plan); return; }
      b.detachSprites(-1, 666);
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.nearEnough = tdiv(b.reach, 2);
      const spot = middleOfGround(b);
      b.number3 = pick(dice(b), [SIDEWAYS, -SIDEWAYS])!;
      b.facesFrom = SIDEWAYS;
      b.facesTo = -SIDEWAYS;
      b.dockSpot.place(...spot);
      b.locomoteToPoint2(...spot);
      break;
    }
    case Step.going: if (plan.stepTicks14 > 10) { gm.planFailure(); return; } break;
    case Step.face: {
      const off = normAngle(b.getSpriteRotation1(b.sprite) - b.number3);
      if (Math.abs(off) <= NEARLY) { waitStep(Step.expect); return; }
      b.bounceToRotation1(off);
      break;
    }
    case Step.expect: b.waitAndWatchSprite3(them, Move.batEyes, 1); break;
    case Step.expecting:
      if (at !== null && at >= Step.expect && at < Step.waitForLead) { waitStep(Step.dance); return; }
      if (plan.stepTicks14 > 20) { waitStep(Step.failed); return; }
      break;
    case Step.expected: waitStep(Step.expect); return;
    // both
    case Step.dance: b.playMaltoUAction4(...Move.matingDance, 0, them); break;
    case Step.failed: giveUp(b, plan); return;
    case Step.danced:
      if (leads) {
        plan.flag = 1;
        b.number3 = pick(dice(b), [SIDEWAYS, -SIDEWAYS])!;
        if (other) other.number3 = -b.number3;
        waitStep(Step.besideThem);
        return;
      }
      break;
    case Step.waitForLead: b.waitAndWatchSprite3(them, Move.stayClose, 1); break;
    case Step.waitForThem:
      if (!leads) { waitStep(Step.heart); return; }
      b.waitAndWatchSprite3(them, Move.stayClose, 1);
      break;
    case Step.waitingForLead: if (at !== null && at >= HAS_TURNED) { plan.flag = 1; waitStep(Step.besideThem); return; } break;
    case Step.waitingForThem: if (at !== null && at >= Step.heart) { plan.flag = 1; waitStep(Step.heart); return; } break;
    case Step.waitedForLead: waitStep(Step.waitForLead); return;
    case Step.waitedForThem: waitStep(Step.waitForThem); return;
    case Step.besideThem:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      if (dice(b).percent(50)) b.says = Voice.tender;
      b.looksAtOnWay = them;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToPoint2(...middleOfGround(b));
      break;
    case Step.turn: if (Math.abs(b.getSpriteRotation1(b.sprite) - b.number3) > NEARLY) b.bounceToRotation1(b.number3); break;
    case Step.turned: waitStep(Step.waitForThem); return;
    case Step.heart:
      b.number2 = plan.part;
      b.other = them;
      b.move = Move.stayClose;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.conceive);
      break;
    case Step.done: succeed(b); return;
    // the one that follows
    case Step.letGo:
      if (isVisitor()) { giveUp(b, plan); return; }
      b.detachSprites(-1, 666);
      b.gimmeSpace0();
      break;
    case Step.sniffAfter: b.waitAndWatchSprite3(them, Move.waitForMate, 1); break;
    case Step.sniffing:
      if (at !== null && at >= Step.expect && at <= Step.expected) { waitStep(Step.goAfter); return; }
      if (plan.stepTicks14 > 25) { waitStep(Step.failed); return; }
      break;
    case Step.sniffed: waitStep(Step.sniffAfter); return;
    case Step.goAfter:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.nearEnough = b.reach;
      if (dice(b).percent(50)) b.says = Voice.tender;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.goingAfter: if (plan.stepTicks14 > 20) { giveUp(b, plan); return; } break;
    case Step.toTheirNose:
      b.resetLocomoteVariables0();
      b.walkFor = WalkFor.sniffing;
      b.theirBall = (other ?? b).mapFromUBall(Ball.nose);
      b.offBy = 32;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.beforeThem: {
      const nose = other ? other.getNosePointIfFacingForward() : b.getSpriteLocation1(them);
      let [x, y] = b.projectPointGivenRotation(nose, b.getSpriteRotation1(them), 0, BEFORE_NOSE, 0);
      if (b.isPointAboveHorizon1(x, y)) y = b.areaHorizonAt(x, y) + 10;
      b.dockSpot.place(x, y);
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAround = 0;
      b.vm.headTrackAcuteness = 4;
      b.waitsForNothing = 1;
      b.locomoteToSprite1(b.dockSpot);
      break;
    }
    case Step.touch:
      b.lookForward();
      b.eyeTrackSprite1(them);
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = b.mapFromUBall(Ball.nose);
      b.dockFacing = dice(b).range(120, 136);
      b.dockNear = 20;
      b.bounceDockToSprite2(them, b.mapFromUBall(Ball.place));
      break;
    case Step.touched: waitStep(Step.dance); return;
    case Step.missed: waitStep(Step.goAfter); return;
  }
  if (plan.plan !== Plan.Mate) return;
  const phase = plan.step % 4;
  if ((phase === 1 && theirs() === null) || phase === 3) { giveUp(b, plan); return; }
  endStep(b, plan, Plan.Mate);
}

// ---------------------------------------------------------------- the heart

/** From this frame on the two are not to be seen: the heart covers them. */
const COVERED = 7;
const TIRES = 20, SCATTER = 10;
/** The heart needs so much room below. */
const HEART_ROOM = 150;
const CONCEPTION_SOUND = 3;

/** number2: it is the one that led; walkFrames counts frames. */
export function conceive(b: Brain, enter: boolean, exit: boolean): void {
  const { run } = b.pet, other = brainOf(b.other);
  if (enter) {
    b.walkFrames = 0;
    b.happened = 0;
    b.count = 0;
    if (b.move) b.pushUAction(b.move);
    if (b.number2 && other && conceiveYoung(b, other)) showHeart(b, other);
  }
  if (exit) {
    b.isShown = 1;
    b.resetStack(Reset.AtOnce, 5);
    b.pushUAction(Move.walkSlow);
    return;
  }
  if (b.walkFrames === COVERED) {
    b.isShown = 0;
    if (other) other.isShown = 0;
    b.setDrawPoint(...b.place);
  }
  if (b.number2 && !heartOf(run).inArea(run)) b.setPlanStepStatus(Status.succeeded);
  b.walkFrames++;
}

const heartOf = (run: Brain['pet']['run']): Heart => (run.session as unknown as { heart: Heart }).heart;
function showHeart(b: Brain, other: Brain): void {
  const { run } = b.pet, chance = dice(b), [, top, , bottom] = b.screen();
  for (const pet of [b, other]) pet.bio[Need.energy]!.decrement(TIRES);
  run.event?.(null, 'cursor.playSoundIndex', CONCEPTION_SOUND, 0, 100, 0, 0);
  const mine = b.getSpriteLocation1(b.sprite), its = b.getSpriteLocation1(b.other), x = half(its[0], mine[0]), y = half(its[1], mine[1]);
  other.place = [chance.range(-SCATTER, SCATTER) + x, chance.range(-SCATTER, SCATTER) + y];
  b.place = [x, y + HEART_ROOM > bottom ? half(bottom, top) : y];
  // the names on it: hers first
  const names = [b, other].map((pet) => String.fromCharCode(...ancestryOf(pet).name));
  if (!b.petzinfo.female) names.reverse();
  heartOf(run).start(run, b.place, names[0]!, names[1]!, b.getIsDogz() ? 'puppy' : 'kitten');
}

export const STATES = { [State.conceive]: conceive };
export const PLANS = { [Plan.Mate]: planMate, [Plan.PostMating]: nothing };
export const GOALS = { [Goal.Mate]: mate, [Goal.PostMating]: nothing };
