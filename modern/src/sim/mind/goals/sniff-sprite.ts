// A dog sniffs at a thing, and sometimes goes on sniffing round it. Any pet washes itself.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { WalkFor } from '../walking';
import { ANY_WAY, Goal, Move, NO_THROW, Plan } from '../words';
import { isBeyondReach } from './pick-up-sprite';

const Step = { goThere: 0, sniff: 4, sniffed: 6, goRound: 8, goingRound: 9, wentRound: 10, done: 12 } as const;
/** So long the whole of it takes at most. */
const LONG_ENOUGH = 15;

export function planSniffSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1, chance = petDraws(b, 'sniffs');
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.goThere:
      if (thing === null) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      b.nearEnough = 50;
      b.offBy = 32;
      b.walkFor = WalkFor.creeping;
      b.looksAround = 0;
      b.screenPart = 2;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.sniff: b.playUAction4(Move.sniffAt, 0, thing, plan.sp2, true); break;
    case Step.sniffed: if (chance.percent(80)) { gm.setupGoToStep(plan, Step.done); return; } break;
    case Step.goRound:
      plan.goto = Step.goThere;
      b.resetLocomoteVariables0();
      b.walkFor = WalkFor.marking;
      b.looksAround = 0;
      b.noFasterThan = -1;                                        // it never is slow enough to be there: it goes round and round
      b.atLeastAStep = 1;
      b.lookForward();
      b.locomoteToSprite1(plan.p1 === null ? b.dockSpot : plan.p1);
      break;
    // since it never is there, the original never looks at the time either: the dog goes on until something else comes up (OB-320)
    case Step.goingRound: if (plan.ticks14 >= LONG_ENOUGH && isOn(fixesOf(b.pet.run), 'OB-320')) { gm.setupGoToStep(plan, Step.done); return; } break;
    case Step.wentRound: if (plan.ticks14 < LONG_ENOUGH || chance.percent(20)) { gm.setupGoToStep(plan, Step.goRound); return; } break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SniffSprite) return;
  if (plan.step % 4 === 1 && thing !== null && isBeyondReach(b, thing)) gm.planFailure(); else endStep(b, plan, Plan.SniffSprite);
}

export function sniffSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.SniffSprite; else overWithPlan(goal);
}

export function groom(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  b.detachSprites(NO_THROW, ANY_WAY);
  goal.givesWay = 1;
  Object.assign(goal.pt, { plan: Plan.Metascript, move: Move.wash, busy: 0, makesRoom: 0 });
}

export const PLANS = { [Plan.SniffSprite]: planSniffSprite };
export const GOALS = { [Goal.SniffSprite]: sniffSprite, [Goal.Groom]: groom };
