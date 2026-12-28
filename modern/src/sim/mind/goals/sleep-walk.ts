// A dog walks in its sleep: it gets up with its eyes shut, may take something near it and lay it down in the middle of the scene, walks
// about and lies down again.
import { tdiv } from '../../math/petmath';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { attributeOf, hostSpriteOf, type Sprite } from '../sprites';
import { Attr, Goal, Move, Plan, Species } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'sleepwalks');

const Step = { carry: 0, carrying: 1, putDown: 4, done: 8 } as const;
/** Carries a thing (sp1) to place. atOnce: 1 to put it down here. */
export function planDropZone(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.atOnce === 1) { gm.setupGoToStep(plan, Step.putDown); return; }
  }
  switch (plan.step) {
    case Step.carry:
      plan.goto = Step.done;
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 3);
      b.looksAround = 0;
      b.locomoteToPoint2(...b.place);
      break;
    case Step.carrying:
      if (b.getSpriteHoldingSprite1(plan.sp1) !== b.sprite) { gm.planFailure(); return; }
      if (plan.stepTicks14 >= 10) { gm.setupGoToStep(plan, Step.putDown); return; }
      break;
    case Step.putDown:
      plan.goto = Step.done;
      if (plan.sp1 === null || !b.amIAttachedToSprite1(plan.sp1)) { gm.planFailure(); return; }
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.DropZone);
}

/** A thing that lies about not far from it; most often it sees the nearest. */
function toyNearby(b: Brain): Sprite | null {
  const chance = dice(b), reach = Math.trunc(2 * b.reach);
  for (const toy of b.getAllToys(null, true, true)) {
    if (b.isSpriteInStrongContainer1(toy) || b.getSpriteHoldingSprite1(toy) !== null) continue;
    const isNear = hostSpriteOf(b, toy) === null && b.getDistanceToSprite1(toy) <= reach;
    if (isNear && chance.percent(90) && attributeOf(toy, Attr.size) !== 100) return toy;
  }
  return null;
}

const GET_UP = 0, TAKE = 1, CARRY = 2, WALK = 3, LIE_DOWN = 4;
/** walks: 1 while it walks about. tries: how often it has looked for something to take. */
export function sleepWalk(b: Brain, goal: GoalToken): void {
  const { pt } = goal, chance = dice(b), play = (move: number): void => { pt.plan = Plan.Metascript; pt.move = move; }, walk = (): void => { play(Move.walkAsleep); goal.walks = 1; };
  const about = (thing: Sprite | null): void => { pt.sp1 = goal.sp1 = thing; };
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    if (b.adjSpecies !== Species.dog) { goal.status = Status.over; return; }
    b.eyes('closed');
    b.lookForward();
    goal.givesWay = 1;
    Object.assign(pt, { plan: -1, order: 0, order2: 0, order3: 0 });
    switch (goal.stage) {
      case GET_UP: play(Move.getUpAsleep); break;
      case TAKE: {
        let toy: Sprite | null = null;
        while (toy === null && ++goal.tries < 10) toy = b.getCloseToy(null);
        if (toy === null || chance.percent(60)) { walk(); return; }
        const [left, top, right, bottom] = b.screen(), x = chance.range(-30, 30) + tdiv(right - left, 2) + left;
        b.place = [x, chance.range(-30, 30) + tdiv(bottom - top, 2) + top];
        b.attendsTo = toy;
        about(toy);
        pt.plan = Plan.PickUpSprite;
        break;
      }
      case CARRY:
        about(b.attendsTo as Sprite | null);
        pt.plan = Plan.DropZone;
        break;
      case WALK: walk(); break;
      case LIE_DOWN: play(Move.lieDownAsleep); break;
    }
  } else if (goal.status === Status.succeeded) {
    if (goal.walks === 1) {
      goal.walks = 0;
      goal.stage = LIE_DOWN;
    } else if (goal.stage === LIE_DOWN) {
      if (!chance.percent(10)) { goal.status = Status.over; return; }
      goal.stage = WALK;
    } else if (goal.stage === CARRY) goal.stage = chance.percent(50) ? WALK : LIE_DOWN;
    else goal.stage += 1;
    again(b);
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

export const METHODS = {
  getCloseToy() { return toyNearby(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = {};
export const PLANS = { [Plan.DropZone]: planDropZone };
export const GOALS = { [Goal.SleepWalk]: sleepWalk };
