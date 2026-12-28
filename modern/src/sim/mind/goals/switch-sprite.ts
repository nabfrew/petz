// A clever dog and a toy that it does not like: it shows it to the player, carries it out of the screen and comes back with
// another, a bone or a stick, which it shows and lays down.
import { minDiffAngle } from '../../body/fudger';
import { tdiv } from '../../math/petmath';
import { putInScene } from '../../toys/holding';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { attributeOf, isSprite, type Point, type Sprite } from '../sprites';
import { WalkFor } from '../walking';
import { ANY_WAY, Attr, Ball, DogAct, Goal, Kind, Move, NO_THROW, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'switches');

/** Out past the nearer side of the scene. */
function placeOutside(b: Brain): Point {
  const [x, y] = b.getSpriteLocation1(b.sprite), [left, , right] = b.pet.run.playpen;
  return [x < left + tdiv(right - left, 2) ? left - 2 * b.reach : right + 2 * b.reach, y];
}

/** By so much for each pixel of the way it may have to turn, at most. */
const TURN_PER_PIXEL = 0.4;
/** The place just within the scene's edge where it shows what it has: at the side it faces, or the one it need not turn much for. */
function placeToShow(b: Brain): Point | null {
  const [l, top, r, bottom] = b.pet.run.playpen, room = tdiv(b.reach, 4), left = l + room, right = r - room;
  if (r - l < 3 * b.reach) return null;
  const [x, at] = b.getSpriteLocation1(b.sprite), facing = b.getSpriteRotation1(b.sprite);
  let y = at < top + b.height ? top + b.height : at;
  if (at > bottom - b.height) y = bottom - b.height;
  const toLeft = Math.abs(minDiffAngle(facing, 64)), toRight = Math.abs(minDiffAngle(facing, -64));
  if (toLeft < 5) return [left, y];
  if (toRight < 5) return [right, y];
  const costOfLeft = x > left ? toLeft / (x - left) : Infinity, costOfRight = x < right ? toRight / (right - x) : Infinity;
  if (Math.min(costOfLeft, costOfRight) >= TURN_PER_PIXEL) return null;
  return [costOfLeft < costOfRight ? left : right, y];
}

/** What dogs bring back is the same for all in a session: settled when it starts (the faithful version's oberon.js), under this name. */
const WHAT_THEY_BRING = 'PlanSwitchSprite+18';
function fetchAnother(b: Brain): Sprite {
  const { run } = b.pet, toy = run.dllNew!(run.statics?.[WHAT_THEY_BRING] === Kind.stick ? 'Stick' : 'Bone');
  run.initToy!(toy, true);
  putInScene(run as never, toy);
  b.attachSprite(toy, b.mapFromUBall(Ball.mouth), 0, -1, null, 1, 0);
  b.setUsed(toy);
  return toy;
}

const Step = {
  toEdge: 36, onItsWay: 37, show: 40, showing: 41, goOut: 44, goingOut: 45, change: 48, showNew: 52, showingNew: 53, shown: 54, layDown: 56, done: 60,
} as const;
/** For so many frames it is out of sight. */
const OUT_OF_SIGHT = 28;

/** waited: how long it has been out. x, y: the place at the edge. x2, y2: the one outside. screenLeft to screenBottom: the size of the scene when it began. */
export function planSwitchSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, { playpen } = b.pet.run;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom] = playpen;
    gm.setupGoToStep(plan, Step.toEdge);
    return;
  }
  const walkTo = (x: number, y: number): void => { b.resetLocomoteVariables0(); b.looksAround = 0; b.locomoteToPoint2(x, y); };
  const hasLostIt = (): boolean => b.getSpriteHoldingSprite1(plan.sp1) !== b.sprite;
  switch (plan.step) {
    case Step.toEdge: {
      const place = placeToShow(b);
      if (place === null) { gm.planFailure(); return; }
      [plan.x, plan.y] = place;
      walkTo(...place);
      break;
    }
    case Step.onItsWay:
    case Step.showing:
    case Step.showingNew: if (hasLostIt()) { gm.planFailure(); return; } break;
    case Step.show: b.playDogAction4Full(DogAct.showWhatItHas, 0, plan.sp1, plan.sp2); break;
    case Step.goOut: {
      const [x, y] = placeOutside(b);
      Object.assign(plan, { times: 0, x2: x, y2: y });
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      if (dice(b).percent(50)) b.walkFor = WalkFor.charging;
      b.locomoteToPoint2(x, y);
      break;
    }
    case Step.goingOut: {
      const [left, top, right, bottom] = b.sprite.rect, [l, t, r, m] = playpen;
      if (left >= r || top >= m || right <= l || bottom <= t) {
        const frames = plan.waited;
        plan.waited = frames + 1;
        if (frames > OUT_OF_SIGHT) { gm.setupGoToStep(plan, Step.change); return; }
      }
      if (hasLostIt()) { gm.planFailure(); return; }
      break;
    }
    case Step.change: {
      const old = b.getHangingSprite();
      b.detachSprites(NO_THROW, ANY_WAY);
      plan.sp1 = gm.activeGoalToken().sp1 = fetchAnother(b);
      if (isSprite(old) && attributeOf(old, Attr.airy) !== 100) b.pet.run.beh[old.id]?.setShouldIBeDeleted?.(b.pet.run, old);
      walkTo(plan.x, plan.y);
      break;
    }
    case Step.showNew:
      b.playDogAction4Full(DogAct.showWhatItHas, 0, plan.sp1, plan.sp2);
      b.lookAtUser();
      break;
    case Step.shown: if (dice(b).percent(50)) { gm.setupGoToStep(plan, Step.done); return; } break;
    case Step.layDown: b.dropSprite2(Move.putDown, null); break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SwitchSprite) return;
  const isResized = [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom].some((v, i) => v !== playpen[i]);
  if (plan.step % 4 === 1 && isResized) gm.planFailure(); else endStep(b, plan, Plan.SwitchSprite);
}

const GET_IT_OUT = 1, TAKE_IT = 2, SWITCH = 3;
/** stage: which part of it. */
export function switchSprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: thing } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(thing)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(thing) ? GET_IT_OUT : b.getHangingSprite() === thing ? SWITCH : TAKE_IT;
    if (goal.stage === GET_IT_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === SWITCH) pt.plan = Plan.SwitchSprite;
    else {
      pt.plan = b.isSpriteBeingHeldByCursor1(thing) ? Plan.SnagHangFromSprite : Plan.PickUpSprite;
      pt.byEnd = pt.keeps = 0;
    }
  } else if (goal.status === Status.succeeded && goal.stage < SWITCH) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = {};
export const PLANS = { [Plan.SwitchSprite]: planSwitchSprite };
export const GOALS = { [Goal.SwitchSprite]: switchSprite };
