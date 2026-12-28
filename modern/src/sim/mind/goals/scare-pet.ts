// A pet hides at the upper edge of the ground, creeps up on another one from behind and startles it. The other gets the
// same goal: it wanders off, sits there and suspects nothing.
import { petDraws, type Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { half, overlap } from '../../toys/geometry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endPetStep, succeed } from '../plans';
import { Event, Goal, Move, Plan } from '../words';
import { WalkFor } from '../walking';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'scare');

const Part = { victim: 0 } as const;
/** Steps, times four, with some of their phases: of the one that scares, and of the other. */
const Step = {
  hide: 0, lurk: 4, lurked: 6, creep: 8, creeping: 9, charge: 12, charging: 13, startle: 16, flee: 20, done: 24,
  wander: 40, wandered: 42, turnToUs: 44, missedTurn: 47, sit: 48, satThere: 50, stare: 52, stared: 54, over: 56,
} as const;
/** How far from the corners it hides, and how far the other may be turned from us to be crept up on. */
const CORNER = [50, 20] as const, TURNED_AWAY = 50;

/** Into one of the upper corners. */
function toCorner(b: Brain): void {
  const [left, top, right] = b.pet.run.playpen, x = dice(b).percent(50) ? left + CORNER[0] : right - CORNER[0];
  b.locomoteToPoint2(x, top + CORNER[1]);
  b.eyes('mean');
}

export function planScarePet(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === Part.victim) { gm.setupGoToStep(plan, Step.wander); return; }
    b.pushEventTo(them, Event.beScared, null, b.sprite);
  }
  const theirs = (): PlanToken | null => b.getActiveGoalOf(them)?.pt ?? null;
  const isPastThem = (): boolean => b.getSpriteLocation1(b.sprite)[1] > b.getSpriteLocation1(them)[1];
  switch (plan.step) {
    case Step.hide:
      b.resetLocomoteVariables0();
      b.looksAtOnWay = them;
      toCorner(b);
      break;
    case Step.lurk: b.waitAndWatchSprite3(them, Move.stand, 0); break;
    case Step.lurked:
      if ((theirs()?.step ?? -1) >= Step.sit && chance.percent(50)) {
        b.resetStack(Reset.AfterAction, 5);
        gm.setupGoToStep(plan, Step.creep);
      } else gm.setupGoToStep(plan, Step.lurk);
      return;
    case Step.creep:
      if (Math.abs(b.getSpriteRotation1(them)) > TURNED_AWAY) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.nearEnough = b.reach;
      b.offBy = 32;
      b.walkFor = WalkFor.hunting;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.creeping: if (isPastThem()) { gm.planFailure(); return; } break;
    case Step.charge:
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.nearEnough = 0;
      b.offBy = 32;
      b.walkFor = WalkFor.charging;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.charging:
      if (overlap(b.getSpriteDrawRect1(b.sprite), b.getSpriteDrawRect1(them))) {
        b.resetStack(Reset.AfterAction, 5);
        gm.setupGoToStep(plan, Step.startle);
        return;
      }
      if (isPastThem()) { gm.planFailure(); return; }
      break;
    case Step.startle: b.playUAction4(Move.startleThem, 0, them, them, true); break;
    case Step.flee:
      b.resetLocomoteVariables0();
      b.looksAtOnWay = them;
      b.runs = 1;
      toCorner(b);
      break;
    case Step.done: case Step.over: succeed(b); return;
    // the other
    case Step.wander: {
      b.resetLocomoteVariables0();
      b.setsOff = chance.percent(25) ? 1 : 0;
      const size = b.reach, [left, top, right, bottom] = b.pet.run.playpen;
      const y = chance.range(half(top, bottom), bottom - size), x = chance.range(left + size, right - size);
      b.locomoteToPoint2(x, y);
      break;
    }
    case Step.wandered:
      if (Math.abs(b.getSpriteRotation1(b.sprite)) < 32) { gm.setupGoToStep(plan, Step.sit); return; }
      plan.way = chance.range(-32, 32);
      break;
    case Step.turnToUs:
      b.lookForward();
      b.bounceToRotation1(plan.way);
      break;
    case Step.missedTurn: if (plan.stepTicks14 > 10) gm.planFailure(); else gm.setupGoToStep(plan, Step.turnToUs); return;
    case Step.sit: b.playUAction4(Move.suspectNothing, 0, them, them, true); break;
    case Step.satThere: gm.setupGoToStep(plan, (theirs()?.step ?? -1) >= Step.flee ? Step.stare : Step.sit); return;
    case Step.stare:
      b.content = 0;
      b.waitAndWatchSprite3(them, Move.stand, 0);
      b.eyes('mean');
      break;
    case Step.stared: if (chance.percent(50)) { gm.setupGoToStep(plan, Step.stare); return; } break;
  }
  if (plan.plan === Plan.ScarePet && plan.step % 4 === 1 && plan.step > 0 && theirs()?.plan !== plan.plan) { gm.planFailure(); return; }
  endPetStep(b, plan, Plan.ScarePet);
}

export function scarePet(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.ScarePet;
    goal.pt.part = goal.part;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.ScarePet]: planScarePet };
export const GOALS = { [Goal.ScarePet]: scarePet };
