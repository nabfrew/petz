// A child is unhappy and its parent comes to comfort it.
import { tdiv } from '../../math/petmath';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endPetStep, overWithPlan, succeed } from '../plans';
import { Event, Goal, Move, Plan } from '../words';

const Step = { look: 0, looked: 2, goThere: 4, stay: 8, stayed: 10, done: 12, isSad: 40, call: 44, calling: 45, called: 46, isWith: 48, wasWith: 50, comforted: 52 } as const;

/** part: 1 for the parent, 0 for the child. */
export function planComfortPet(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, other = brainOf(them), goTo = (step: number): void => gm.setupGoToStep(plan, step), chance = petDraws(b, 'comforts');
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === 0) {
      other?.pushEvent(Event.comfortMe, null, b.sprite);
      goTo(Step.isSad);
      return;
    }
  }
  switch (plan.step) {
    case Step.look:
    case Step.stay: b.waitAndWatchSprite3(them, Move.stand, 0); break;
    case Step.looked: if (chance.percent(50)) { goTo(Step.look); return; } break;
    case Step.goThere:
      b.resetLocomoteVariables0();
      Object.assign(b, { looksAround: 0, nearEnough: tdiv(b.reach, 2), offBy: 32 });
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.stayed: if (chance.percent(50)) { goTo(Step.stay); return; } break;
    case Step.done:
    case Step.comforted: succeed(b); return;
    case Step.isSad:
      b.playUAction4(Move.stand, 0, plan.sp1, them, true);
      b.eyes('sad');
      break;
    case Step.call: b.playUAction4(Move.callForHelp, 0, plan.sp1, them, true); break;
    case Step.calling:
      if (b.getDistanceToSprite1(them) >= b.reach) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Step.isWith);
      return;
    case Step.called: goTo(Step.call); return;
    case Step.isWith: b.waitAndWatchSprite3(them, Move.looksAtPresent, 0); break;
    case Step.wasWith: if (chance.percent(50)) { goTo(Step.isWith); return; } break;
  }
  // (the child waits a moment for the other to begin)
  const isAlone = other?.gm.activeGoalToken().pt.plan !== Plan.ComfortPet && (plan.step < Step.isSad || plan.step >= Step.call);
  if (plan.plan === Plan.ComfortPet && plan.step % 4 === 1 && isAlone) gm.planFailure(); else endPetStep(b, plan, Plan.ComfortPet);
}

export function comfortPet(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  const isParent = !!b.amIAnAdultToYou(goal.sp2), isChild = !!brainOf(goal.sp2)?.amIAnAdultToYou(b.sprite);
  goal.givesWay = 1;
  goal.pt.plan = Plan.ComfortPet;
  if (isParent === isChild) goal.status = Status.over; else goal.pt.part = isParent ? 1 : 0;
}

export const STATES = {};
export const PLANS = { [Plan.ComfortPet]: planComfortPet };
export const GOALS = { [Goal.ComfortPet]: comfortPet };
