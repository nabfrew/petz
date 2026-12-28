// An expecting mother makes herself a bed of something: she empties it, lies down on it, and sleeps there.
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken } from '../goal-tokens';
import { again } from '../plans';
import { Goal, Plan } from '../words';

const EMPTY_IT = 0, LIE_DOWN = 1, SLEEP = 2;

/** sp1: the bed. */
function nesting(b: Brain, goal: GoalToken): void {
  const { pt, sp1: bed } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (b.isSpriteInStrongContainer1(bed)) { goal.status = Status.over; return; }
    if (b.isSpriteInContainer1(bed)) goal.stage = EMPTY_IT; else if (goal.stage < SLEEP) goal.stage = LIE_DOWN;
    if (goal.stage === EMPTY_IT) {
      pt.plan = Plan.SwatSprite;
      pt.sp1 = goal.p1;
    } else if (goal.stage === LIE_DOWN) {
      pt.plan = Plan.SleepOnSprite;
      pt.sp1 = goal.p1;
      [pt.move, pt.onlySettles, pt.onBed] = [0, 1, 0];
    } else if (goal.stage === SLEEP) {
      pt.plan = Plan.SleepTogether;
      [pt.part, pt.isTired, pt.inPlace] = [1, petDraws(b, 'nesting').percent(70) ? 1 : 0, 1];
    }
  } else if (goal.status === Status.succeeded && goal.stage < SLEEP) {
    goal.stage++;
    again(b);
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const GOALS = { [Goal.Nesting]: nesting };
