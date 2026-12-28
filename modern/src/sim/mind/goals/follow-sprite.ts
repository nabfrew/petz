// A pet goes after somebody or something and watches it for a while. near: how near it comes, -1 as near as usual; watchesWith: the
// movement for that; tells: 1 the other is told.
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { isPet, isRooted } from '../sprites';
import { Event, Goal, Move, Plan, Voice } from '../words';

const Step = { goThere: 0, watch: 4, watching: 5, watched: 6 } as const;

export function planFollowSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = petDraws(b, 'follows'), them = plan.sp1;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.tells === 1) b.pushEventTo(them, Event.followed, null, b.sprite);
    plan.lasts = chance.range(10, 20);
  }
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      if (plan.near !== -1) b.nearEnough = plan.near;
      if (plan.watchesWith === Move.speak) {
        b.says = Voice.growl;
        b.setsOff = 0;
      } else b.setsOff = plan.ticks14 === 0 && chance.percent(50) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.watch:
      plan.goto = Step.goThere;
      b.waitAndWatchSprite3(them, plan.watchesWith, 1);
      break;
    case Step.watching: if (!b.isLocomotionTargetReached(them)) { gm.setupGoToStep(plan, Step.goThere); return; } break;
    case Step.watched: {
      const theirs = isPet(them) ? b.getActiveGoalOf(them)?.pt : null, areMutual = theirs?.plan === plan.plan && theirs.step >> 2 === plan.step >> 2;
      if (areMutual || plan.stepTicks14 > 5) succeed(b); else gm.setupGoToStep(plan, Step.watch);
      return;
    }
  }
  if (plan.plan !== Plan.FollowSprite) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(them) && !isRooted(them)) { gm.planFailure(); return; }
    if (plan.ticks14 >= plan.lasts) { succeed(b); return; }
  }
  endStep(b, plan, Plan.FollowSprite);
}

/** sp2, if there is one, is whom it follows. */
export function followSprite(_b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  pt.plan = Plan.FollowSprite;
  if (goal.sp2 !== null) {
    pt.sp1 = goal.p2;
    goal.sp1 = goal.sp2;
  }
  Object.assign(pt, { near: goal.near, watchesWith: goal.watchesWith, tells: goal.tells });
}

export const PLANS = { [Plan.FollowSprite]: planFollowSprite };
export const GOALS = { [Goal.FollowSprite]: followSprite };
