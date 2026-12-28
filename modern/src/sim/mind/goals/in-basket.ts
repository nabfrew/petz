// A pet lies in a basket: it jumps in, looks out of it and comes out again (the states of that are the basket's).
import { Reset } from '../../body/script-player';
import type { Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { inside } from '../inside';
import { again, endStep, succeed } from '../plans';
import { Goal, Move, Plan, Priority, State } from '../words';

const Step = { wait: 0, waited: 2, goThere: 4, getIn: 8, done: 12 } as const;
/** basketHow of the brain: it looks out over the edge. */
const LOOKS_OUT = 1;

/** comesOut: 1 to come out at once. isIn: it is in the basket already. */
export function planInBasket(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: basket } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step), isTaken = (): boolean => b.getSpriteHoldingSprite1(basket) !== null;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.isIn = inside(b, b.sprite, basket) ? 1 : 0;
    if (plan.isIn) { goTo(Step.getIn); return; }
    if (isTaken()) { goTo(Step.goThere); return; }
  }
  switch (plan.step) {
    case Step.wait: b.waitAndWatchSprite3(basket, Move.stand, 0); break;
    case Step.waited:
      if (!isTaken()) break;
      if (plan.stepTicks14 <= 10) goTo(Step.wait); else gm.planFailure();
      return;
    case Step.goThere: {
      const [x, y] = b.getSpriteLocation1(basket);
      b.resetLocomoteVariables0();
      b.offBy = 128;
      b.looksAtOnWay = basket;
      b.locomoteToPoint2(x, y - 200);
      if (plan.plan !== Plan.InBasket) return;
      b.lookAtSprite1(basket);
      break;
    }
    case Step.getIn:
      gm.activeGoalToken().priority = Priority.now;
      b.about = basket;
      b.resetStack(Reset.AfterAction, 5);
      if (plan.comesOut === 1) b.newState(State.endPeekFromBasket);
      else if (!plan.isIn) b.newState(State.jumpIntoBasket);
      else b.newState(b.basketHow === LOOKS_OUT ? State.peekFromBasket : State.endPeekFromBasket);
      break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.InBasket) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(basket)) { gm.planFailure(); return; }
    if (isTaken() && plan.step >= Step.goThere && plan.step < Step.getIn) { goTo(Step.wait); return; }
  }
  endStep(b, plan, Plan.InBasket);
}

const GET_IT_OUT = 0, IN = 1;
export function inBasket(b: Brain, goal: GoalToken): void {
  const { pt, sp1: basket } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.priority = Priority.urgent;
    if (b.isSpriteInStrongContainer1(basket)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(basket) ? GET_IT_OUT : IN;
    pt.plan = goal.stage === IN ? Plan.InBasket : Plan.SwatSprite;
    if (goal.stage === IN) pt.comesOut = goal.comesOut;
  } else if (goal.status === Status.succeeded && goal.stage === GET_IT_OUT) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = {};
export const PLANS = { [Plan.InBasket]: planInBasket };
export const GOALS = { [Goal.InBasket]: inBasket };
