// The tricks themselves. Each plan is made twice: first (needs 0) it says what it needs, a toy and that in its mouth, for the goal to see to;
// then (needs 3) it does the trick.
import { fixesOf } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { normAngle } from '../../math/petmath';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { Edge } from '../edges';
import { NEXT_STEP, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { AdjMatch, F_ALL, M_ALL, areaHost, attributeOf, collect, type Sprite } from '../sprites';
import { ballishToy, toyToFetch } from '../trick-memory';
import { ANY_WAY, Attr, Ball, Move, NO_THROW, Plan, State } from '../words';
import { Needs, endTreatStep } from './train-tricks';

const letGo = (b: Brain): void => b.detachSprites(NO_THROW, ANY_WAY);
const perform = (b: Brain, plan: PlanToken): void => { b.playUAction4(plan.move, 0, plan.sp1, plan.sp2, true); };
/** For the second time. */
const isReady = (plan: PlanToken): boolean => plan.needs === Needs.nothing;

/** It needs nothing but the treat to look at. */
function needsNothing(b: Brain, plan: PlanToken): void {
  plan.needs = Needs.nothing;
  b.about = plan.sp1;
  succeed(b);
}

// ---------------------------------------------------------------- a movement, on the spot or to one side

const Show = { perform: 0, done: 4 } as const;
export function planPerform(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.needs === Needs.unknown) { needsNothing(b, plan); return; }
  }
  if (plan.step === Show.perform) {
    b.lookAtSprite1(plan.sp1);
    perform(b, plan);
  } else if (plan.step === Show.done) { succeed(b); return; }
  endTreatStep(b, plan, Plan.TrickPerformMetascript);
}

const Sideways = { turn: 0, perform: 4, done: 8 } as const;
/** toFace: which way it is to stand. */
export function planPerformSideways(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.needs === Needs.unknown) { needsNothing(b, plan); return; }
    if (Math.abs(b.getSpriteRotation1(b.sprite) - plan.toFace) <= 16) { b.gm.setupGoToStep(plan, Sideways.perform); return; }
    plan.way = normAngle(petDraws(b, 'performs').range(-16, 16) + plan.toFace);
  }
  switch (plan.step) {
    case Sideways.turn:
      b.lookAtSprite1(plan.sp1);
      b.bounceToRotation1(plan.way);
      break;
    case Sideways.perform:
      b.lookAtSprite1(plan.sp1);
      perform(b, plan);
      break;
    case Sideways.done: succeed(b); return;
  }
  endTreatStep(b, plan, Plan.TrickPerformLeftOrRight);
}

// ---------------------------------------------------------------- with a toy

const FIND = 0, BEGIN = 4;
/** The toy that was shown to it (shownToy), else one of its choice; and what is to be done about that first. */
function findToy(b: Brain, plan: PlanToken, choose: (b: Brain) => Sprite | null, inMouth: boolean): void {
  const { run } = b.pet, low = (n: number): number => n & 0xffff;
  const toy = plan.shownToy === -1 ? choose(b) : collect(areaHost(run), new AdjMatch(M_ALL, []), F_ALL, run).find((s) => low(b.spriteToken(s)) === low(plan.shownToy)) ?? null;
  if (toy === null) { b.gm.planFailure(); return; }
  b.about = toy;
  plan.needs = b.isSpriteInContainer1(toy) ? Needs.toyOut : !inMouth || b.amIAttachedToSprite1(toy) ? Needs.nothing : Needs.toyInMouth;
  succeed(b);
}
function endToyStep(b: Brain, plan: PlanToken, number: number): void {
  if (plan.plan !== number) return;
  const { sp1: toy } = plan, phase = plan.step % 4;
  const isTaken = (): boolean => b.isSpriteInContainer1(toy) || b.isSpriteBeingHeldByCursor1(toy) || b.isSpriteBeingHeldByAPetOrMouse1(toy);
  if (phase === 3 || (phase === 1 && isTaken())) {
    letGo(b);
    b.gm.planFailure();
  } else if (phase === 2) {
    plan.status = NEXT_STEP;
    b.gm.updatePlan(plan);
  }
}
/** The first frame of a plan with a toy; true: it has gone on to the trick. */
function begins(b: Brain, plan: PlanToken): boolean {
  if (plan.status !== Status.fresh) return false;
  plan.status = Status.running;
  if (isReady(plan)) b.gm.setupGoToStep(plan, BEGIN);
  return isReady(plan);
}

const Bounce = { goThere: 4, getOn: 8, missed: 11, perform: 12, done: 16 } as const;
export function planBounceOnToy(b: Brain, plan: PlanToken): void {
  if (begins(b, plan)) return;
  const { sp1: toy } = plan;
  switch (plan.step) {
    case FIND: findToy(b, plan, ballishToy, false); return;
    case Bounce.goThere:
      b.resetLocomoteVariables0();
      Object.assign(b, { headFollows: 1, setsOff: 1, looksAround: 0 });
      b.locomoteToSprite1(plan.p1);
      break;
    case Bounce.getOn:
      plan.goto = 0;
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.frontPaw);
      b.target = [...b.getSpriteLocation1(toy)];
      b.skidorJumpDockToSprite2(toy, Move.leapOnto);
      break;
    case Bounce.missed: b.gm.setupGoToStep(plan, attributeOf(toy, Attr.size) === 100 ? Bounce.done : Bounce.goThere); return;
    case Bounce.perform: perform(b, plan); break;
    case Bounce.done:
      letGo(b);
      succeed(b);
      return;
  }
  endToyStep(b, plan, Plan.TrickBounceOnSprite);
}

const Fetch = { bring: 4, drop: 8, done: 12 } as const;
export function planFetchToy(b: Brain, plan: PlanToken): void {
  if (begins(b, plan)) return;
  switch (plan.step) {
    case FIND: findToy(b, plan, toyToFetch, true); return;
    case Fetch.bring:
      b.resetLocomoteVariables0();
      Object.assign(b, { nearEnough: b.reach, offBy: 64, atLeastAStep: 1 });
      b.locomoteToSprite1(plan.p2);
      b.pushUAction(Move.playBow);
      break;
    case Fetch.drop:
      if (!b.amIAttachedToSprite1(plan.sp1)) { b.gm.setupGoToStep(plan, Fetch.done); return; }
      b.dropSprite2(Move.putDown, null);
      break;
    case Fetch.done: succeed(b); return;
  }
  endToyStep(b, plan, Plan.TrickFetchSprite);
}

const Balance = { perform: 4, done: 8 } as const;
export function planBalanceToy(b: Brain, plan: PlanToken): void {
  if (begins(b, plan)) return;
  switch (plan.step) {
    case FIND: findToy(b, plan, ballishToy, true); return;
    case Balance.perform:
      letGo(b);
      b.attachSprite(plan.sp1, b.mapFromUBall(Ball.frontPaw), 0, -1, null, 1, 0);
      perform(b, plan);
      break;
    case Balance.done:
      letGo(b);
      succeed(b);
      return;
  }
  endToyStep(b, plan, Plan.TrickToyBalance);
}

// ---------------------------------------------------------------- up a wall and down again

/** At the edge `edge` it jumps up, from where it stands, and climbs. */
export function climbAt(b: Brain, edge: number, isReady: boolean): void {
  b.putUtilityAtJumpOnEdge(null, edge);
  b.variant = isReady ? 1 : 0;
  b.edge = edge;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.prepareForJump);
}
/** screenLeft to screenBottom of a plan: the screen it began on. */
export const noteScreen = (b: Brain, plan: PlanToken): void => { [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom] = b.screen(); };
export const isOnOtherScreen = (b: Brain, plan: PlanToken): boolean => b.screen().some((side, i) => side !== [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom][i]);

const Slide = { goThere: 0, isThere: 2, turnToUs: 4, jump: 8, done: 12 } as const;
/** Where it slides: it is on the spot, on the left or the right wall, or as it stands. */
const Where = { onTheSpot: 1, leftWall: 3, rightWall: 4 } as const;
const LEFT = 64, RIGHT = -64;

/** edge: the one it jumps at. */
export function planSlideOnWall(b: Brain, plan: PlanToken): void {
  const { gm } = b, facing = b.getSpriteRotation1(b.sprite), faces = (way: number): boolean => Math.abs(facing - way) < 50;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.needs === Needs.unknown) { needsNothing(b, plan); return; }
    noteScreen(b, plan);
    const [left, , right] = b.screen(), [x, y] = b.getSpriteLocation1(b.sprite), near = b.reach * 2, isAtLeft = x - left < near, isAtRight = right - x < near;
    const jump = (edge: number, isTurned: boolean): void => { plan.edge = edge; gm.setupGoToStep(plan, isTurned ? Slide.jump : Slide.turnToUs); };
    if (plan.where === Where.leftWall) {
      if (isAtLeft) { jump(Edge.leftWall, faces(LEFT)); return; }
      plan.edge = Edge.leftWall;
      b.dockSpot.place(left + near, y);
    } else if (plan.where === Where.rightWall) {
      // (in the original it has to face away from that wall)
      if (isAtRight) { jump(Edge.rightWall, faces(isOn(fixesOf(b.pet.run), 'OB-21') ? RIGHT : LEFT)); return; }
      plan.edge = Edge.rightWall;
      b.dockSpot.place(right - near, y);
    } else {
      if (plan.where !== Where.onTheSpot && isAtLeft && faces(LEFT)) jump(Edge.leftWall, true);
      else if (plan.where !== Where.onTheSpot && isAtRight && faces(RIGHT)) jump(Edge.rightWall, true);
      else jump(Edge.ceiling, faces(0));
      return;
    }
  }
  switch (plan.step) {
    case Slide.goThere:
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.locomoteToSprite1(b.dockSpot);
      break;
    case Slide.isThere: if (faces(plan.edge === Edge.leftWall ? LEFT : RIGHT)) { gm.setupGoToStep(plan, Slide.jump); return; } break;
    case Slide.turnToUs: b.bounceToRotation1(0); break;
    case Slide.jump: climbAt(b, plan.edge, true); break;
    case Slide.done: succeed(b); return;
  }
  if (plan.plan === Plan.TrickSlideOnWall && plan.step % 4 === 1 && isOnOtherScreen(b, plan)) gm.planFailure(); else endStep(b, plan, Plan.TrickSlideOnWall);
}

export const STATES = {};
export const GOALS = {};
export const PLANS = {
  [Plan.TrickBounceOnSprite]: planBounceOnToy, [Plan.TrickFetchSprite]: planFetchToy, [Plan.TrickPerformLeftOrRight]: planPerformSideways,
  [Plan.TrickPerformMetascript]: planPerform, [Plan.TrickSlideOnWall]: planSlideOnWall, [Plan.TrickToyBalance]: planBalanceToy,
};
