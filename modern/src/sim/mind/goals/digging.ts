// Pets dig: a dog buries what it has in its mouth, or digs up what lies in a hole.
import { makeHoleHere } from '../../toys/dug';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, pick, type Brain } from '../brain';
import { isCaseBetween } from '../case-edge';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle } from '../../math/petmath';
import { contains } from '../../toys/geometry';
import { NULL, Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, overWithPlan, succeed, takeHoldOf } from '../plans';
import { AdjMatch, M_ALL, Match, T_EQ, attributeOf, hostOf, isSprite, type Sprite, type Thing } from '../sprites';
import { WalkFor } from '../walking';
import { ANY_WAY, Attr, Ball, Goal, Kind, Move, Plan, Region } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'dig');

// ---------------------------------------------------------------- holes

const holes = (b: Brain): Sprite[] => b.areaCollectHosts(new AdjMatch(M_ALL, [[Attr.kind, T_EQ, Kind.hole]]), 0);
/** One that is open; else, when there are some already, any of them. */
export function holeToBuryIn(b: Brain): Sprite | null {
  const all = holes(b);
  return all.find((h) => attributeOf(h, Attr.size) > 0) ?? (all.length >= 2 ? pick(dice(b), all) : null);
}
/** The first with something in it. */
export const holeToDigUp = (b: Brain): Sprite | null =>
  holes(b).find((h) => { const host = hostOf(h, b.pet.run); return host !== null && new Match(M_ALL).countMatch(host.children.filter((c) => c !== null)) > 0; }) ?? null;

// ---------------------------------------------------------------- the plan

/** What it is for (purpose). */
const For = { diggingUp: 0, burying: 1 } as const;
/** Steps, times four, with some of their phases. A step that fails goes back to one of the first. */
const Step = {
  avoidCase: 0, avoidingCase: 1, avoidedCase: 2, toHole: 4, atHole: 6, dock: 8, missed: 11, dig: 12, dug: 14, take: 16, tookIt: 18,
  avoidCaseAgain: 20, avoidingCaseAgain: 21, avoidedCaseAgain: 22, toHoleAgain: 24, turnToFill: 28, fill: 32, filled: 34, done: 36,
} as const;
/** The hole is so deep, or full, at this `size`. */
const DEEP = 100;
/** How far it may turn at the hole, either way. */
const TURN = 64;

const theCaseOf = (b: Brain): Sprite | null => (b.pet.run.case ? b.caseSprite() : null);

/** Nobody can dig under the case: it goes to a corner first. */
function leaveCase(b: Brain): void {
  b.resetLocomoteVariables0();
  b.locomoteToPoint2(...b.targetACornerToAvoidSprite(theCaseOf(b)));
}
function hasLeftCase(b: Brain): boolean {
  if (b.amIOverlappingWithSprite1(theCaseOf(b)) || !contains(b.screen(), b.getSpriteLocation1(b.sprite))) return false;
  b.drawnWith = b.gCasePtr();
  b.drawnHow = b.drawnWith !== null ? 0 : -1;
  b.resetStack(Reset.AfterAction, 5);
  return true;
}

/** The hole it is about: one that is there, else a new one somewhere in the loose ground. */
function findHole(b: Brain, plan: PlanToken): boolean {
  if (plan.sp2 !== null) return true;
  plan.sp2 = holeToBuryIn(b);
  if (plan.sp2 !== null) return true;
  const chance = dice(b), ground = pick(chance, b.getAdjRegion(Region.dirt) ?? []);
  if (ground) {
    plan.x = chance.range(ground[0], ground[2]);
    plan.y = chance.range(ground[1], ground[3]);
    const made = makeHoleHere(b.pet.run, plan.x, plan.y);
    if (made !== null) { plan.sp2 = made; return true; }
    b.detachSprites(5, ANY_WAY);
  }
  b.gm.planFailure();
  return false;
}

function dockAtHole(b: Brain, plan: PlanToken, hole: Thing, ball: number, rotation: number, near?: number): void {
  b.resetDockingVariables0();
  b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
  b.ownBall = b.mapFromUBall(ball);
  b.dockFacing = rotation;
  if (near !== undefined) b.dockNear = near;
  b.bounceDockToSprite2(hole, -1);
  if (plan.plan === Plan.Dig) b.lookAtSprite1(hole);
}

/** sp1: the thing. sp2: the hole. facing: the way it is turned while it digs. */
export function planDig(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (!findHole(b, plan)) return;
  }
  const hole = plan.sp2, size = (): number => attributeOf(hole, Attr.size);
  switch (plan.step) {
    case Step.avoidCase:
    case Step.avoidCaseAgain:
      if (!b.isShelfHere()) { gm.setupGoToStep(plan, plan.step === Step.avoidCase ? Step.toHole : Step.toHoleAgain); return; }
      leaveCase(b);
      break;
    case Step.avoidingCase: if (hasLeftCase(b)) { gm.setupGoToStep(plan, Step.toHole); return; } break;
    case Step.avoidingCaseAgain: if (hasLeftCase(b)) { gm.setupGoToStep(plan, Step.toHoleAgain); return; } break;
    case Step.avoidedCase:
    case Step.avoidedCaseAgain: gm.planFailure(); return;
    case Step.toHole:
      plan.goto = Step.avoidCase;
      b.resetLocomoteVariables0();
      if (plan.purpose === For.diggingUp) {
        b.walkFor = WalkFor.marking;
        b.looksAround = 0;
        b.lookForward();
      }
      b.setsOff = chance.percent(25) ? 1 : 0;
      b.offBy = 32;
      b.facesFrom = -96;
      b.facesTo = 96;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.atHole: plan.facing = chance.range(-TURN, TURN); break;
    case Step.dock:
      plan.goto = Step.avoidCase;
      dockAtHole(b, plan, hole, Ball.digsWith, plan.facing);
      if (plan.plan !== Plan.Dig) return;
      break;
    case Step.missed:
      // with the case between it and the hole it never gets there; in the original it tries again all the same (OB-351)
      if (plan.stepTicks14 > 10 || (isOn(fixesOf(b.pet.run), 'OB-351') && isCaseBetween(b, hole))) gm.planFailure();
      else gm.setupGoToStep(plan, Step.dock);
      return;
    case Step.dig:
      plan.goto = Step.avoidCase;
      b.playUAction4(Move.dig, 0, plan.sp1, hole, true);
      break;
    case Step.dug:
      if (size() < DEEP) {
        if (chance.percent(10)) {
          plan.facing = chance.range(-TURN, TURN);
          gm.setupGoToStep(plan, Step.dock);
        } else gm.setupGoToStep(plan, Step.dig);
        return;
      }
      break;
    case Step.take: {
      plan.goto = Step.avoidCase;
      if (plan.purpose === For.burying) { b.dropSprite2(Move.dropInHole, hole); break; }
      const found = b.myGet1AlpoByAdj(false, hole, -1);
      if (found === null) { gm.setupGoToStep(plan, Step.turnToFill); return; }
      plan.sp1 = found;
      b.pickUpSprite4(found, Move.takeOutOfHole, hole, 0);
      break;
    }
    case Step.tookIt: gm.setupGoToStep(plan, Step.turnToFill); return;
    case Step.toHoleAgain:
      plan.goto = Step.avoidCaseAgain;
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.turnToFill:
      plan.goto = Step.avoidCaseAgain;
      dockAtHole(b, plan, hole, Ball.fillsWith, normAngle(b.getSpriteRotation1(b.sprite) + chance.range(-TURN, TURN)), 5);
      if (plan.plan !== Plan.Dig) return;
      break;
    case Step.fill:
      plan.goto = Step.avoidCaseAgain;
      b.playUAction4(Move.fillHole, 0, plan.sp1, hole, true);
      break;
    case Step.filled: if (size() > 0) { gm.setupGoToStep(plan, Step.fill); return; } break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.Dig && plan.step % 4 === 1 && plan.purpose !== For.diggingUp && plan.step < Step.take && !b.amIAttachedToSprite1(plan.sp1)) gm.planFailure();
  else endStep(b, plan, Plan.Dig);
}

// ---------------------------------------------------------------- the goals

const GET_OUT = 0, TAKE = 1, BURY = 2;

/** sp1: what is to be buried. */
export function burySprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: thing } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    const host = isSprite(thing) ? b.hostAlpoOf(thing) : null, isInHole = host !== null && attributeOf(host, Attr.kind) === Kind.hole;
    goal.stage = isInHole ? BURY : b.isSpriteInContainer1(thing) ? GET_OUT : b.getHangingSprite() !== thing ? TAKE : BURY;
    if (goal.stage === GET_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE) takeHoldOf(b, pt, thing);
    else {
      pt.plan = Plan.Dig;
      pt.sp2 = NULL;
      pt.purpose = For.burying;
    }
  } else if (goal.status === Status.succeeded && goal.stage < BURY) again(b);
  else overWithPlan(goal);
}

export function digUpSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.pt.plan = Plan.Dig;
    goal.pt.purpose = For.diggingUp;
  } else overWithPlan(goal);
}

export const PLANS = { [Plan.Dig]: planDig };
export const GOALS = { [Goal.BurySprite]: burySprite, [Goal.DigUpSprite]: digUpSprite };
