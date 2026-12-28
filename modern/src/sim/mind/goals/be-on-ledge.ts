// A pet goes up on a ledge and stays there a while: for its own sake, for a cat also to throw things down or to drink from
// the kitchen's tap.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { tdiv } from '../../math/petmath';
import { petDraws, type Brain, type PetLedge } from '../brain';
import { Edge } from '../edges';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { ledgesHere } from '../ledges';
import { again, endStep, succeed, takeHoldOf } from '../plans';
import type { Thing } from '../sprites';
import { ANY_WAY, Goal, NO_THROW, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'goes on ledges');

const Step = { walk: 0, walking: 1, jump: 4, jumping: 5, jumped: 6, stay: 8, stayed: 12 } as const;

/** The ledge to go to: the thing's own, the one by the tap, or any. */
function chooseLedge(b: Brain, thing: Thing): PetLedge | null {
  if (thing !== null) { const own = b.ownLedgeOf(thing); return own?.forPets ? own : null; }
  const ledges = ledgesHere(b.pet.run);
  if (b.gm.activeGoalToken().goal === Goal.SinkDrink) return ledges[1] ?? null;
  return ledges.length ? ledges[dice(b).int(ledges.length)]! : null;
}

/** Walks to where it can jump up, and looks at the ledge meanwhile. false: there is no way. */
function walkThere(b: Brain, plan: PlanToken): boolean {
  const ledge = chooseLedge(b, plan.sp1);
  if (ledge === null) return false;
  plan.ledge1 = ledge;
  b.resetLocomoteVariables0();
  const [side, at, from, to] = b.tryToTargetAnEdge6(Edge.eitherSide, 1, ledge);
  plan.edge = side;
  if (at === null) return false;
  b.facesFrom = from;
  b.facesTo = to;
  if (b.gm.activeGoalToken().goal === Goal.SinkDrink) b.atLeastAStep = 1; else b.setsOff = dice(b).percent(50) ? 1 : 0;
  const [left, top, right] = ledge.rect, half = tdiv(right - left, 2);
  b.dockSpot.place(isOn(fixesOf(b.pet.run), 'OB-31') ? left + half : half, top + 40);
  b.looksAtOnWay = b.dockSpot;
  b.locomoteToPoint2(...at);
  return true;
}

export function planBeOnLedge(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.isUp = 0;
    if (plan.isThere === 1) {
      plan.ledge1 = b.ledge;
      plan.isUp = 1;
      gm.setupGoToStep(plan, Step.stay);
      return;
    }
  }
  switch (plan.step) {
    case Step.walk: if (!walkThere(b, plan)) { gm.planFailure(); return; } break;
    case Step.walking:
    case Step.jumping: {
      // the case has been moved meanwhile
      const own = thing !== null ? b.ownLedgeOf(thing) : null;
      if (own && String(own.rect) !== String((plan.ledge1 as PetLedge).rect)) { gm.setupGoToStep(plan, Step.walk); return; }
      break;
    }
    case Step.jump:
      if (thing === null) b.jumpToLedge2(plan.ledge1 as PetLedge, plan.edge);
      else {
        b.drawnWith = thing;
        b.drawnHow = 3;
        b.jumpToSpriteLedge2(thing, plan.edge);
      }
      plan.isUp = 1;
      break;
    case Step.jumped: if (plan.staysUp === 0) { succeed(b); return; } break;
    case Step.stay:
      if (!plan.isUp) { gm.planFailure(); return; }
      plan.isUp = 0;
      if (thing === null) b.beOnLedge1(plan.ledge1 as PetLedge); else b.sitOnSpriteLedge1(thing);
      break;
    case Step.stayed: succeed(b); return;
  }
  if (plan.plan !== Plan.BeOnLedge) return;
  if (plan.step % 4 === 1 && thing !== b.gCasePtr() && b.isSpriteInContainer1(thing)) gm.planFailure(); else endStep(b, plan, Plan.BeOnLedge);
}

export function beOnLedge(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    Object.assign(goal.pt, { plan: Plan.BeOnLedge, staysUp: 1, isThere: goal.isThere });
    goal.pt.sp2 = goal.p1;
  } else if (goal.status === Status.succeeded) goal.status = Status.over;
  else if (goal.status === Status.failed) {
    // (it could not walk there)
    if (b.gm.activeGoalToken().pt.step !== Step.walk + 3) goal.tries += 1;
    else { goal.status = Status.over; return; }
    if (goal.tries > 3) goal.status = Status.over; else again(b);
  }
}

/** What a cat does with a thing in the game of throwing it down: it hits at it until it is out of the case, gets hold of it, takes it up. */
const Game = { hitIt: 0, getIt: 1, takeItUp: 2 } as const;
export function gravityGame(b: Brain, goal: GoalToken): void {
  const { sp1: thing, pt: plan } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(thing)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(thing) ? Game.hitIt : b.getHangingSprite() === thing ? Game.takeItUp : Game.getIt;
    if (goal.stage === Game.getIt) { takeHoldOf(b, plan, thing); return; }
    goal.givesWay = goal.stage === Game.takeItUp ? 1 : 0;
    if (goal.stage === Game.hitIt) plan.plan = Plan.SwatSprite;
    else {
      plan.plan = Plan.BeOnLedge;
      plan.isThere = 0;
      plan.sp1 = null;
    }
  } else if (goal.status === Status.succeeded) {
    if (goal.stage >= Game.takeItUp && !dice(b).percent(80)) goal.status = Status.over; else again(b);
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

/** Goes up to the kitchen's tap to drink. */
export function sinkDrink(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    b.detachSprites(NO_THROW, ANY_WAY);
    goal.pt.plan = Plan.BeOnLedge;
    goal.pt.sp1 = null;
    goal.pt.isThere = 0;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.BeOnLedge]: planBeOnLedge };
export const GOALS = { [Goal.BeOnLedge]: beOnLedge, [Goal.GravityGame]: gravityGame, [Goal.SinkDrink]: sinkDrink };
