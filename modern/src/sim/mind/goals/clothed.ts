// What a pet says to something it has been dressed in.
import { petDraws, type Brain } from '../brain';
import { isFineWith, isTooFineFor } from '../feelings';
import { Status, type GoalToken } from '../goal-tokens';
import { overWithPlan } from '../plans';
import { Goal, Move, Plan, Trait } from '../words';

export function clothed(b: Brain, goal: GoalToken): void {
  const { pt } = goal, trait = (t: number): number => b.getTraitValue2(b.sprite, t);
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  if (b.getIsNewborn()) { goal.status = Status.over; return; }
  goal.givesWay = 1;
  const likesIt = isFineWith(b, goal.sp1) && !isTooFineFor(b, goal.sp1) && trait(Trait.finickiness) <= 75 && (trait(Trait.patience) >= 10 || !petDraws(b, 'clothed').percent(25));
  Object.assign(pt, { plan: Plan.Metascript, move: likesIt ? Move.likesClothes : trait(Trait.kindness) < 50 ? Move.hatesClothes : Move.bearsClothes, busy: 0, makesRoom: 0 });
  goal.sp1 = pt.sp1 = null;
}

export const STATES = {};
export const PLANS = {};
export const GOALS = { [Goal.Clothed]: clothed };
