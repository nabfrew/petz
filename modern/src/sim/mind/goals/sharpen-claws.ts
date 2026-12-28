// A cat sharpens its claws: on a scratching post, on the case, or at a spot of the scene that is good for it.
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { Edge } from '../edges';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { attributeOf, type Point, type Rect, type Thing } from '../sprites';
import { Attr, Ball, Event, Goal, Kind, Move, Plan } from '../words';

const Step = { goThere: 0, getUp: 4, slipped: 7, scratch: 8, done: 12 } as const;
/** Of the plan's notes: thingLeft to thingBottom where the thing was, edge the side of it. */
const wasAt = (plan: PlanToken): unknown[] => [plan.thingLeft, plan.thingTop, plan.thingRight, plan.thingBottom];

/** To which side of it, and which way it may face there; null when there is no room. */
function placeBeside(b: Brain, plan: PlanToken): [at: Point, from: number, to: number] | null {
  const thing = plan.sp1, rect = b.getSpriteDrawRect1(thing), ledge = b.ownLedgeOf(thing);
  [plan.thingLeft, plan.thingTop, plan.thingRight, plan.thingBottom] = rect;
  if (ledge === null) return null;
  const [side, , from, to] = b.tryToTargetAnEdge6(Edge.eitherSide, 0, ledge);
  plan.edge = side;
  return side === Edge.none ? null : [[side === Edge.ledgeLeft ? rect[0] - b.reach : rect[2] + b.reach, rect[3]], from, to];
}

/** Where its head is to be so that it can put its paws high up on it, and which way it is turned then. */
function getUpAt(b: Brain, thing: Thing, side: unknown): [at: Point, way: number] {
  const [left, top, right, bottom]: Rect = b.getSpriteDrawRect1(thing), isLeft = side === Edge.ledgeLeft, way = isLeft ? -64 : 64;
  const isPost = attributeOf(thing, Attr.kind) === Kind.post, x = isPost ? b.getSpriteLocation1(thing)[0] + (isLeft ? -10 : 10) : isLeft ? left : right;
  const [headX, headY] = b.getBallPointAfterSimulation(b.mapFromUBall(Ball.brow), b.mapFromUAction(Move.reachUp), -1, way, [x, top + 20], b.mapFromUBall(Ball.frontFoot));
  return [[headX, Math.max(headY, bottom - 20)], way];
}

export function planSharpenClawsOnSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1, isMerePlace = thing === b.dockSpot;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.slips = 0;
  }
  switch (plan.step) {
    case Step.goThere: {
      b.resetLocomoteVariables0();
      const [x, y] = isMerePlace ? b.drawPoint(thing) : [0, 0], where = isMerePlace ? [[x, y + 50], 100, -100] as const : placeBeside(b, plan);
      if (where === null) { gm.planFailure(); return; }
      [, b.facesFrom, b.facesTo] = where;
      b.setsOff = petDraws(b, 'scratches').percent(50) ? 1 : 0;
      b.looksAtOnWay = thing;
      b.locomoteToPoint2(...where[0] as Point);
      break;
    }
    case Step.getUp: {
      let way = 128;
      if (!isMerePlace) {
        b.drawnWith = thing;
        b.drawnHow = thing !== null ? 3 : -1;
        const [at, turned] = getUpAt(b, thing, plan.edge);
        b.dockSpot.place(...at);
        way = turned;
      }
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.brow);
      b.dockFacing = way;
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.slipped:
      plan.slips = plan.slips + 1;
      gm.setupGoToStep(plan, plan.slips > 2 ? Step.done : Step.getUp);
      return;
    case Step.scratch: b.playUAction4(Move.sharpenClaws, 1, thing, plan.sp2, true); break;
    case Step.done:
      if (!isMerePlace) b.pushEvent(Event.dropIn, thing, null);
      succeed(b);
      return;
  }
  if (plan.plan !== Plan.SharpenClawsOnSprite) return;
  if (plan.step % 4 === 1 && !isMerePlace) {
    if (thing !== b.gCasePtr() && b.isSpriteInContainer1(thing)) { gm.planFailure(); return; }
    const now = b.getSpriteDrawRect1(thing), then = wasAt(plan);
    if ([0, 1, 2].some((i) => now[i] !== then[i])) {        // it was moved
      b.resetStack(Reset.AfterAction, 5);
      gm.setupGoToStep(plan, Step.goThere);
      return;
    }
  }
  endStep(b, plan, Plan.SharpenClawsOnSprite);
}

export function sharpenClawsOnSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  goal.givesWay = 1;
  goal.pt.plan = Plan.SharpenClawsOnSprite;
}

export const PLANS = { [Plan.SharpenClawsOnSprite]: planSharpenClawsOnSprite };
export const GOALS = { [Goal.SharpenClawsOnSprite]: sharpenClawsOnSprite };
