// A pet carries all it can find to a place of its own (hoardAt), one thing after the other. A cat may stay there and guard it.
import { petDraws, pick, type Brain } from '../brain';
import { distance } from '../directions';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { AdjMatch, CASE, M_ALL, T_EQ, T_LE, T_NE, getHostList, isShelfHere, type Point, type Sprite } from '../sprites';
import { Attr, Goal, Kind, Move, Plan, Species, Type } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'hoards');
const hoardOf = (b: Brain): Point => b.hoardAt ?? [0, 0];
/** What lies so near to the place is there already. */
const NEAR = 150;

/** Something to add to it: from the case, or from elsewhere in the scene. */
function somethingToHoard(b: Brain): Sprite | null {
  const chance = dice(b), what = new AdjMatch(M_ALL, [[Attr.type, T_EQ, Type.toy], [Attr.kind, T_NE, Kind.perfume], [Attr.kind, T_NE, Kind.hole], [Attr.size, T_LE, 99]]), inCase: Sprite[] = [];
  if (isShelfHere(b) && chance.percent(50)) getHostList(CASE, inCase, what, 0, b.pet.run);
  return pick(chance, inCase.filter((toy) => !b.isSpriteInStrongContainer1(toy)))
    ?? pick(chance, b.areaCollectHosts(what, 0).filter((toy) => distance(b.getSpriteLocation1(toy), hoardOf(b)) > NEAR));
}

function goToHoard(b: Brain): void {
  b.resetLocomoteVariables0();
  b.looksAround = 0;
  b.locomoteToPoint2(...hoardOf(b));
}

const Carry = { there: 4, onItsWay: 5, putDown: 8, done: 12 } as const;
export function planHoardSprites(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    gm.setupGoToStep(plan, Carry.there);
    return;
  }
  switch (plan.step) {
    case Carry.there: goToHoard(b); break;
    case Carry.onItsWay: if (b.getSpriteHoldingSprite1(plan.sp1) !== b.sprite) { gm.planFailure(); return; } break;
    case Carry.putDown:
      plan.goto = Carry.there;
      b.dropSprite2(Move.putDown, null);
      break;
    case Carry.done: succeed(b); return;
  }
  endStep(b, plan, Plan.HoardSprites);
}

const Guard = { goThere: 0, watch: 4, watched: 6, watchOn: 8, done: 12 } as const;
export function planGuardSprites(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Guard.goThere: goToHoard(b); break;
    case Guard.watch:
    case Guard.watchOn:
      plan.goto = 0;
      b.playUAction4(Move.guard, 0, plan.sp1, b.dockSpot, true);
      break;
    case Guard.watched: if (dice(b).percent(50)) { b.gm.setupGoToStep(plan, Guard.done); return; } break;
    case Guard.done: succeed(b); return;
  }
  endStep(b, plan, Plan.GuardSprites);
}

const CHOOSE = 0, GET_IT_OUT = 1, TAKE_IT = 2, CARRY_IT = 3, GUARD = 4;
export function hoardSprites(b: Brain, goal: GoalToken): void {
  const { pt } = goal, chance = dice(b);
  goal.listens = 1;
  if (goal.status === Status.failed) goal.status = Status.over;
  else if (goal.status === Status.succeeded) {
    if (goal.stage >= GUARD && !chance.percent(90)) { goal.status = Status.over; return; }
    if (goal.stage === CARRY_IT) goal.stage = b.adjSpecies === Species.cat && chance.percent(25) ? GUARD : CHOOSE;
    again(b);
  } else if (goal.status === Status.fresh) {
    if (goal.sp1 !== null && b.isSpriteInStrongContainer1(goal.sp1)) { goal.status = Status.over; return; }
    if (goal.stage === CHOOSE) {
      pt.sp1 = goal.sp1 = somethingToHoard(b);
      if (goal.sp1 === null) { goal.status = Status.over; return; }
    }
    if (goal.stage !== GUARD) goal.stage = b.isSpriteInContainer1(goal.sp1) ? GET_IT_OUT : b.hangsFrom === goal.sp1 ? CARRY_IT : TAKE_IT;
    if (goal.stage === GET_IT_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE_IT) Object.assign(pt, { plan: b.isSpriteBeingHeldByCursor1(goal.sp1) ? Plan.SnagHangFromSprite : Plan.PickUpSprite, byEnd: 0, keeps: 0 });
    else pt.plan = goal.stage === CARRY_IT ? Plan.HoardSprites : Plan.GuardSprites;
  }
}

export const STATES = {};
export const PLANS = { [Plan.HoardSprites]: planHoardSprites, [Plan.GuardSprites]: planGuardSprites };
export const GOALS = { [Goal.HoardSprites]: hoardSprites };
