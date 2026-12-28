// A pet that has been scolded over a toy brings it back; it turns up its nose at somebody; it goes and looks at what the
// player has put into the scene.
import type { Brain } from '../brain';
import { tdiv } from '../../math/petmath';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { Goal, Move, Plan } from '../words';

const Step = { toHand: 0, drop: 4, hangHead: 8, done: 12 } as const;
/** While it walks: it whimpers, with its head low. */
const WHIMPERS = 22, HEAD_LOW = 112;

export function planBringToyInShame(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.toHand:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach;
      b.setsOff = 1;
      b.says = WHIMPERS;
      b.posture = HEAD_LOW;
      b.locomoteToSprite1(b.cursorSprite);
      b.eyes('sad');
      break;
    case Step.drop:
      plan.goto = Step.hangHead;
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.hangHead: b.playUAction4(Move.hangHead, 0, plan.sp1, plan.sp1, true); break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.BringToyInShame && plan.step % 4 === 1 && b.isSpriteInContainer1(plan.sp1)) b.gm.planFailure();
  else endStep(b, plan, Plan.BringToyInShame);
}

const TAKE = 0, BRING = 1;

export function bringToyInShame(b: Brain, goal: GoalToken): void {
  const { pt, sp1: toy } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (b.isSpriteInContainer1(toy) || b.isSpriteBeingHeldByCursor1(toy)) { goal.status = Status.over; return; }
    goal.stage = b.getHangingSprite() === toy ? BRING : TAKE;
    if (goal.stage === TAKE) { pt.plan = Plan.PickUpSprite; pt.byEnd = pt.keeps = 0; } else pt.plan = Plan.BringToyInShame;
  } else if (goal.status === Status.succeeded && goal.stage === TAKE) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export function snubSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.SnubSprite;
    if (goal.sp2 !== null) { goal.pt.sp1 = goal.p2; goal.sp1 = goal.sp2; }
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export function propUsed(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    pt.plan = Plan.GoToSprite;
    pt.sp1 = goal.p1;
    pt.sp2 = goal.p2;
    pt.arrival = 1;
    pt.howNear = tdiv(b.reach, 2);
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) b.gm.activeGoalToken().status = Status.over;
}

export const PLANS = { [Plan.BringToyInShame]: planBringToyInShame };
export const GOALS = { [Goal.BringToyInShame]: bringToyInShame, [Goal.SnubSprite]: snubSprite, [Goal.PropUsed]: propUsed };
