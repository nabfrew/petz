// Another pet has run into it: it staggers aside, away from where the push came from, and a cat gives the other a look.
import type { Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { ANY_WAY, Ball, Goal, Move, NO_THROW, Plan, Species } from '../words';

/** Steps, times four, with phase 2 of the first. */
const Step = { stagger: 0, staggered: 2, glare: 4, done: 8 } as const;

/** Where it is hit, as the two are turned. */
function staggerFrom(turn: number): number {
  if (Math.abs(turn) < 32) return Move.staggerAhead;
  if (Math.abs(turn) > 32 && Math.abs(turn) < 96) return turn < 0 ? Move.staggerLeft : Move.staggerRight;
  return Move.staggerBack;
}

export function planNudged(b: Brain, plan: PlanToken): void {
  const { gm } = b, by = plan.sp2, isCat = b.adjSpecies === Species.cat;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.stagger:
      if (b.holdsBy !== b.mapFromUBall(Ball.mouth)) b.detachSprites(NO_THROW, ANY_WAY);
      b.resetStack(Reset.AtOnce, 5);
      b.supressNextAutoTransition();
      b.playUAction4(staggerFrom(b.getSpriteRotation1(by) - b.getSpriteRotation1(b.sprite)), 0, by, by, true);
      if (isCat && plan.plan === Plan.Nudged) b.lookAtSprite1(by);
      break;
    case Step.staggered: if (isCat) { gm.setupGoToStep(plan, Step.done); return; } break;
    case Step.glare:
      b.lookAtSprite1(by);
      b.playUAction4(Move.glare, 0, by, by, true);
      break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.Nudged);
}

export function nudged(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) { goal.givesWay = 1; goal.pt.plan = Plan.Nudged; }
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.Nudged]: planNudged };
export const GOALS = { [Goal.Nudged]: nudged };
