// A pet plays with a toy: swats at it, leaps on it or picks it up, and plays with what it has caught; or it chews on it.
import { tdiv } from '../../math/petmath';
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed, takeHoldOf, tryAgain } from '../plans';
import { CURSOR, attributeOf, isMouse, isRooted, type Thing } from '../sprites';
import { ANY_WAY, Attr, Ball, Goal, Kind, Move, Plan, Species, Stuff, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'plays');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
const isDog = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.dog;

function takeInto(b: Brain, toy: Thing, ball: number, move: number): void {
  b.resetPickUpVariables0();
  b.takesWith = ball;
  b.pickUpSprite4(toy, move, null, 0);
}

// ---------------------------------------------------------------- with what it has between its paws

const Captured = { takeInPaw: 0, play: 4, done: 8 } as const;

/** move: how it plays. */
export function planPlayWithCapturedSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, paw = b.mapFromUBall(Ball.frontPaw);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.holdsBy === paw) { gm.setupGoToStep(plan, Captured.play); return; }
  }
  if (plan.step === Captured.takeInPaw) takeInto(b, plan.sp1, paw, Move.holdDown);
  else if (plan.step === Captured.play) b.playUAction4(plan.move, 0, plan.sp1, plan.sp2, true);
  else if (plan.step === Captured.done) { succeed(b); return; }
  if (plan.plan !== Plan.PlayWithCapturedSprite) return;
  if (plan.step % 4 === 1 && !b.amIAttachedToSprite1(plan.sp1)) gm.planFailure(); else endStep(b, plan, Plan.PlayWithCapturedSprite);
}

// ---------------------------------------------------------------- it chews on it

const Chew = { goSomewhere: 0, there: 2, turn: 4, turnFailed: 7, choose: 8, take: 12, chew: 16, chewed: 18, takeInMouth: 20, done: 22 } as const;
/** Of the plan's notes: way: how it turns; holdsWith: the ball it has the toy at; nextMove: the movement it takes it with. */

/** To the middle of the screen, more or less. */
function wayInward(b: Brain): number {
  const [x, y] = b.getSpriteLocation1(b.sprite), [left, top, right, bottom] = b.screen(), midX = left + tdiv(right - left, 2), midY = top + tdiv(bottom - top, 2);
  if (y <= midY) return x <= midX ? -32 : 32;
  return x <= midX ? -64 : 64;
}

/** With its mouth alone, as only lively dogs do, or with the toy between its paws; wood it likes to work on. */
function chooseHow(b: Brain, plan: PlanToken): void {
  const chance = dice(b), mouth = isDog(b) && chance.percent(b.mapTraitToRange(Trait.energy, 10, 50));
  plan.chewMove = mouth ? Move.chewInMouth : chance.percent(attributeOf(plan.sp1, Attr.stuff) === Stuff.wood ? 90 : 50) ? Move.chewHard : Move.chewBetweenPaws;
  plan.holdsWith = b.mapFromUBall(mouth ? Ball.mouth : Ball.frontPaw);
  if (b.holdsBy !== plan.holdsWith) plan.nextMove = mouth ? Move.takeFromPaw : Move.holdDown;
}

export function planChewOnSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b), toy = plan.sp1, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.chewMove = plan.times = 0;
  }
  switch (plan.step) {
    case Chew.goSomewhere: {
      b.resetLocomoteVariables0();
      b.setsOff = chance.percent(25) ? 1 : 0;
      const [left, top, right, bottom] = b.screen(), y = chance.range(top, bottom);
      b.locomoteToPoint2(chance.range(left, right), y);
      break;
    }
    case Chew.there: {
      plan.ticks14 = 0;
      const way = wayInward(b);
      plan.way = way;
      if (Math.abs(b.getSpriteRotation1(b.sprite) - way) < 32) { goTo(Chew.choose); return; }
      plan.way = chance.range(way - 32, way + 32);
      break;
    }
    case Chew.turn:
      b.lookForward();
      b.bounceToRotation1(plan.way);
      break;
    case Chew.turnFailed: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Chew.turn); return;
    case Chew.choose:
      if (plan.chewMove !== 0 && !chance.percent(10)) { goTo(Chew.chew); return; }
      chooseHow(b, plan);
      if (b.holdsBy === plan.holdsWith) { goTo(Chew.chew); return; }
      break;
    case Chew.take:
      plan.goto = Chew.goSomewhere;
      takeInto(b, toy, plan.holdsWith, plan.nextMove);
      break;
    case Chew.chew:
      plan.goto = Chew.goSomewhere;
      b.playUAction4(plan.chewMove, 0, toy, plan.sp2, false);
      break;
    case Chew.chewed:
      if (plan.ticks14 < 45 || chance.percent(b.mapTraitToRange(Trait.energy, 75, 25))) { goTo(Chew.choose); return; }
      if (b.holdsBy === b.mapFromUBall(Ball.mouth)) { succeed(b); return; }
      break;
    case Chew.takeInMouth: takeInto(b, toy, b.mapFromUBall(Ball.mouth), Move.takeFromPaw); break;
    case Chew.done: succeed(b); return;
  }
  if (plan.plan !== Plan.ChewOnSprite) return;
  if (plan.step % 4 === 1 && (b.isSpriteInContainer1(toy) || !b.amIAttachedToSprite1(toy))) gm.planFailure(); else endStep(b, plan, Plan.ChewOnSprite);
}

// ---------------------------------------------------------------- the goals

const GET_OUT = 0, TAKE = 1, PLAY = 2, SHOW = 3;
/** How fast it lets the toy fly off when it has had enough. */
const TOSS = 10;

function endPlay(b: Brain, goal: GoalToken): void {
  b.detachSprites(TOSS, ANY_WAY);
  goal.status = Status.over;
}

export function chewOnSprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: toy } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(toy)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(toy) ? GET_OUT : b.getHangingSprite() === toy ? PLAY : TAKE;
    if (goal.stage === GET_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE) takeHoldOf(b, pt, toy);
    else pt.plan = Plan.ChewOnSprite;
  } else if (goal.status === Status.succeeded) {
    if (goal.stage < PLAY) again(b); else endPlay(b, goal);
  } else if (goal.status === Status.failed) tryAgain(b, goal);
}

/** The plan by which it has a go at a toy that lies free. */
function haveAGo(b: Brain, toy: Thing): number {
  const chance = dice(b);
  if (attributeOf(toy, Attr.size) === 100 || (attributeOf(toy, Attr.kind) === Kind.quirk && chance.percent(90))) return Plan.SwatSprite;
  if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(toy)) return isCat(b) && chance.percent(75) ? Plan.SwatSprite : Plan.SnagHangFromSprite;
  if (isCat(b)) return chance.percent(75) ? Plan.SwatSprite : Plan.StalkAttackSprite;
  return (!chance.percent(25) && b.canIPounce()) || b.ledgeOf(toy) !== null ? Plan.CaptureSprite : Plan.SwatSprite;
}

/** How it plays with what it has. */
function gameWith(b: Brain, toy: Thing): number {
  const chance = dice(b);
  if (isDog(b)) return chance.percent(50) ? Move.shake : Move.shakeHard;
  if (!isCat(b)) return chance.percent(20) ? Move.shake : Move.playOddly;
  if (!isMouse(toy) && attributeOf(toy, Attr.alive) < 50) return pick(chance, [Move.shake, Move.kickIt, Move.rollWithIt, Move.batAtIt])!;
  return chance.percent(75) ? Move.triumph : Move.batAtIt;
}

export function playWithSprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: toy } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(toy) && !isRooted(toy)) { goal.status = Status.over; return; }
    if (b.isSpriteInContainer1(toy) || isRooted(toy)) goal.stage = GET_OUT;
    else goal.stage = b.getHangingSprite() !== toy ? TAKE : dice(b).percent(50) ? PLAY : SHOW;
    if (goal.stage === GET_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE) pt.plan = haveAGo(b, toy);
    else if (goal.stage === PLAY) {
      pt.plan = Plan.PlayWithCapturedSprite;
      pt.move = gameWith(b, pt.sp1);
    } else {
      pt.plan = Plan.BringSpriteToSprite;
      pt.sp2 = goal.sp2 = CURSOR;
    }
  } else if (goal.status === Status.succeeded) {
    if (goal.stage < PLAY || pt.plan === Plan.SwatSprite) again(b); else endPlay(b, goal);
  } else if (goal.status === Status.failed) tryAgain(b, goal);
}

export const PLANS = { [Plan.PlayWithCapturedSprite]: planPlayWithCapturedSprite, [Plan.ChewOnSprite]: planChewOnSprite };
export const GOALS = { [Goal.ChewOnSprite]: chewOnSprite, [Goal.PlayWithSprite]: playWithSprite };
