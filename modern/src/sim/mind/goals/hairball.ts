// It has a hairball: goes aside, retches, usually brings it up, and washes itself.
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { ANY_WAY, Goal, Move, NO_THROW, Plan } from '../words';

const Step = { goAside: 0, retch: 4, bringUp: 8, lookAtIt: 12, wash: 16, done: 20 } as const;
/** So far from the edges of the scene. */
const MARGIN = 100;

export function planHairball(b: Brain, plan: PlanToken): void {
  const chance = petDraws(b, 'hairball'), play = (move: number, next: number): void => { plan.goto = next; b.playUAction4(move, 0, plan.sp1, plan.sp2, true); };
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.goAside: {
      const [left, top, right, bottom] = b.screen();
      b.resetLocomoteVariables0();
      Object.assign(b, { facesFrom: -64, facesTo: 64, setsOff: chance.percent(25) ? 1 : 0 });
      const y = chance.range(top + MARGIN, bottom - MARGIN);
      b.locomoteToPoint2(chance.range(left + MARGIN, right - MARGIN), y);
      break;
    }
    case Step.retch: play(Move.retch, 0); break;
    case Step.bringUp:
      if (chance.percent(10)) { b.gm.setupGoToStep(plan, Step.wash); return; }
      play(Move.hairball, 0);
      break;
    case Step.lookAtIt: b.waitAndWatchSprite3(plan.sp1, Move.stand, 0); break;
    case Step.wash: play(Move.wash, Step.done); break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.Hairball);
}

export function hairball(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    b.detachSprites(NO_THROW, ANY_WAY);
    goal.pt.plan = Plan.Hairball;
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.Hairball]: planHairball };
export const GOALS = { [Goal.Hairball]: hairball };
