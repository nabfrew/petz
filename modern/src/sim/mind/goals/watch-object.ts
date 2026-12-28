// It goes up to something pretty and looks at it.
import type { Brain } from '../brain';
import { Status, type GoalToken } from '../goal-tokens';
import { again, overWithPlan } from '../plans';
import { Goal, Move, Plan } from '../words';

const GO_THERE = 0, WATCH = 1;
export function watchObject(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === GO_THERE) {
      pt.sp1 = goal.p1;
      Object.assign(pt, { plan: Plan.GoToSprite, arrival: 0, howNear: 2 * b.reach, order3: 1 });
    } else if (goal.stage === WATCH) {
      b.lookAtSprite1(goal.sp1);
      Object.assign(pt, { plan: Plan.Metascript, move: Move.admire, busy: 1, makesRoom: 0 });
    } else goal.status = Status.over;
  } else if (goal.status === Status.succeeded && goal.stage === GO_THERE) {
    goal.stage = WATCH;
    again(b);
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = {};
export const GOALS = { [Goal.WatchObject]: watchObject };
