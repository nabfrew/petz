// A visitor of a far place walks to its middle, leaves its present there and goes out at a side. Also here: how a pet
// comes into a scene that it has not been in.
import { petDraws, type Brain } from '../brain';
import { half } from '../../toys/geometry';
import { horizonAt } from '../../toys/place';
import { tdiv } from '../../math/petmath';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { isPet, type Point, type Sprite } from '../sprites';
import { Goal, Move, Plan, State } from '../words';

type Dice = ReturnType<typeof petDraws>;

const Part = { toTheMiddle: 0, drop: 1, bow: 2, leave: 3 } as const;
/** So many percent go right through. */
const STAYS_NOT = 50;

function hostPassThrough(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (goal.stage === Part.toTheMiddle) pt.plan = Plan.GoToOpenArea;
    else if (goal.stage === Part.drop) Object.assign(pt, { plan: Plan.DropZone, sp1: goal.p1, atOnce: 1 });
    else if (goal.stage === Part.bow) Object.assign(pt, { plan: Plan.Metascript, sp1: goal.p2, move: Move.greet, busy: 1, makesRoom: 0 });
    else if (goal.stage === Part.leave) {
      const [x, y] = b.place = b.getAnyOffEdgePoint(b.sprite);
      b.setDockSpot(x, y);
      b.notedToo = 1;
      Object.assign(pt, { plan: Plan.GoToSprite, sp1: b.dockSpot, arrival: b.reach });
    }
  } else if (goal.status === Status.succeeded) {
    if (goal.stage >= Part.leave) { goal.status = Status.over; return; }
    if (goal.stage === Part.toTheMiddle && petDraws(b, 'visit').percent(STAYS_NOT)) goal.stage = Part.leave; else goal.stage++;
    again(b);
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

const Go = { there: 0, isThere: 4 } as const;
/** So near to the middle. */
const MIDDLE = 100;

function planGoToOpenArea(b: Brain, plan: PlanToken): void {
  const number = plan.plan;
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === Go.there) {
    b.resetLocomoteVariables0();
    b.runs = 1;
    const [left, top, right, bottom] = b.pet.run.playpen, dice = petDraws(b, 'visit');
    const about = (from: number, to: number): number => dice.range(half(from, to) - MIDDLE, half(from, to) + MIDDLE);
    const y = about(top, bottom);
    b.locomoteToPoint2(about(left, right), y);
  } else if (plan.step === Go.isThere) { succeed(b); return; }
  endStep(b, plan, number);
}

const Drop = { goThere: 0, going: 1, drop: 4, done: 8 } as const;
/** It lets go after so many frames at the latest. */
const LATEST = 10;

/** atOnce: 1 to do it here. sp1: what it carries. */
function planDropZone(b: Brain, plan: PlanToken): void {
  const { gm } = b, number = plan.plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.atOnce === 1) { gm.setupGoToStep(plan, Drop.drop); return; }
  }
  switch (plan.step) {
    case Drop.goThere:
      plan.goto = Drop.done;
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 3);
      b.looksAround = 0;
      b.locomoteToPoint2(...(b.place as Point));
      break;
    case Drop.going:
      if (b.getSpriteHoldingSprite1(plan.sp1) !== b.sprite) { gm.planFailure(); return; }
      if (plan.stepTicks14 >= LATEST) { gm.setupGoToStep(plan, Drop.drop); return; }
      break;
    case Drop.drop:
      plan.goto = Drop.done;
      if (plan.sp1 === null || !b.amIAttachedToSprite1(plan.sp1)) { gm.planFailure(); return; }     // (it brings nothing)
      b.dropSprite2(Move.putDown, null);
      break;
    case Drop.done: succeed(b); return;
  }
  endStep(b, plan, number);
}

// ---------------------------------------------------------------- places outside the scene

/** How far outside, and how far from the walls a pet is put down. */
const OUTSIDE = 500, WALL = 50;

/** At the height it stands at, beyond one of the sides. */
export function placeOutside(b: Brain, of: Sprite | null | undefined): Point {
  const it = isPet(of) && of !== b.sprite ? of.pet.brain as unknown as Brain : b, [left, , right] = b.pet.run.playpen, y = it.getSpriteLocation1(it.sprite)[1];
  return petDraws(b, 'outside').percent(50) ? [left - 2 * it.reach, y] : [right + 2 * it.reach, y];
}

/** It is outside, to the left, and will come in. */
export function comeFromOutside(b: Brain & { hoardAt?: Point; resetPet(): void; enterBackyard(): void }): void {
  if (b.behindDoor) { b.enterBackyard(); return; }
  b.resetPet();
  const dice: Dice = petDraws(b, 'outside'), { run } = b.pet, [left, top, right, bottom] = run.playpen;
  const x = dice.int(right - left - 2 * WALL) + left + WALL;
  b.hoardAt = [x, dice.int(bottom - top - 2 * WALL) + top + WALL];
  b.setDrawPoint(left - OUTSIDE, dice.range(horizonAt(run as never, left), bottom));
  b.settlesIn = State.preExitDoor;
}

export const PLANS = { [Plan.GoToOpenArea]: planGoToOpenArea, [Plan.DropZone]: planDropZone };
export const GOALS = { [Goal.HostPassThrough]: hostPassThrough };
