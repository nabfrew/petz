// A pet goes out by the pet door: that of the case, or of the Adoption Center. A mother takes the baby in her mouth along.
import type { Brain } from '../brain';
import { distance } from '../directions';
import { Reset } from '../../body/script-player';
import { half } from '../../toys/geometry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { isPet, type Point, type Rect } from '../sprites';
import { Emotion, Goal, Move, Plan, State, Voice } from '../words';

/** Steps, times four: first to a place before the door, then right up to it. */
const Step = { toBefore: 0, walking: 1, toDoor: 4, toDoorWalking: 5, enter: 8, shut: 11, done: 12, puzzled: 16, giveUp: 20 } as const;
/** How far below the middle of the door it walks up to it, and where it waits before: in the Adoption Center to one side. */
const AT_DOOR: Point = [0, 50], BEFORE = { adoptionCenter: [400, 150], case: [0, 300] } as const;

/** Afraid, and with nothing in its mouth, it whimpers on the way. */
function whimper(b: Brain, plan: PlanToken): void {
  if (!plan.isAfraid || b.variant) return;
  b.says = Voice.whimper;
  b.eyes('sad');
}

export function planEnterPetDoor(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.isAfraid = b.getOverallEmotionValue(Emotion.afraid) > 50 ? 1 : 0;
    if (b.babyId !== -1) {
      plan.sp2 = b.findPetById(b.babyId)?.sprite ?? null;
      if (isPet(plan.sp2)) b.variant = 1;
    }
  }
  const isUpTo = plan.step >= Step.toDoor;
  switch (plan.step) {
    case Step.toBefore:
    case Step.toDoor: {
      const door = b.pickDoor();
      if (door === null && !isUpTo) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      if (isUpTo) b.offBy = 32;
      if (door === null) break;
      if (!isUpTo && b.variant && distance(b.getSpriteLocation1(b.sprite), middleOf(door)) >= 4 * b.reach) b.runs = 1;
      aimAt(b, door, isUpTo);
      whimper(b, plan);
      b.screenPart = 2;
      if (isUpTo) b.waitsForNothing = 1;
      b.locomoteToSprite1(b.dockSpot);
      break;
    }
    case Step.walking:
    case Step.toDoorWalking: {
      // the case may be moved meanwhile
      const door = b.pickDoor();
      if (door !== null) aimAt(b, door, isUpTo);
      break;
    }
    case Step.enter:
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.enterDoor);
      break;
    case Step.shut: gm.setupGoToStep(plan, Step.puzzled); return;
    case Step.done: succeed(b); return;
    case Step.puzzled: b.playUAction4(Move.puzzled, 0, plan.sp1, plan.sp1, true); break;
    case Step.giveUp: gm.planFailure(); return;
  }
  endStep(b, plan, Plan.EnterPetDoor);
}

const middleOf = ({ rect: [left, top, right, bottom] }: { readonly rect: Rect }): Point => [half(left, right), half(top, bottom)];

function aimAt(b: Brain, door: { readonly rect: Rect }, isUpTo: boolean): void {
  const [x, y] = middleOf(door), [dx, dy] = isUpTo ? AT_DOOR : b.shl.place ? BEFORE.case : BEFORE.adoptionCenter;
  b.dockSpot.place(x + dx, y + dy);
}

export function enterPetDoor(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (b.amIHostChar()) goal.status = Status.failed;         // a visitor has a way of its own
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.EnterPetDoor;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.EnterPetDoor]: planEnterPetDoor };
export const GOALS = { [Goal.EnterPetDoor]: enterPetDoor };
