// Food that is not good enough for it: it goes up to it, turns up its nose and goes off into a corner. It may think better of it on the way.
import { tdiv } from '../../math/petmath';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { directionTo, turnBetween } from '../directions';
import { Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { isMouse, isRooted } from '../sprites';
import { Event, Goal, Move, Plan, Species } from '../words';

const HEAD_TURNS = 2500;
const Step = { goThere: 0, sniff: 4, sniffed: 6, refuse: 8, refused: 10, goOff: 12, isOff: 14, done: 16, changesItsMind: 20 } as const;

/** Into a corner away from the food, which is noted. */
function goOff(b: Brain, plan: PlanToken): void {
  b.resetLocomoteVariables0();
  const [x, y] = b.targetACornerToAvoidSprite(plan.sp1);
  [plan.x, plan.y] = [x, y];
  Object.assign(b, { runs: 1, says: Move.slink, looksAtOnWay: plan.sp1 });
  b.locomoteToPoint2(x, y);
}

/** x, y: the corner. */
export function planSnubSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: food } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.goThere:
      b.eyes('mean');
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.sniff:
    case Step.refuse:
      b.playUAction4(plan.step === Step.sniff ? Move.sniffsFood : Move.refusesFood, 0, food, plan.sp2, true);
      b.setHeadTracking(1, food, 1, HEAD_TURNS, 0);
      break;
    case Step.sniffed:
    case Step.refused:
    case Step.isOff: {
      if (gm.activeGoalToken().goal === Goal.Eat && b.meetFoodFinickinessRequirement(food)) { goTo(Step.changesItsMind); return; }
      if (plan.step === Step.refused && petDraws(b, 'snubs').percent(50)) { goTo(Step.done); return; }
      if (plan.step === Step.isOff) {
        const [x, y] = b.targetACornerToAvoidSprite(food);
        if (x !== plan.x || y !== plan.y) { goTo(Step.goOff); return; }
      }
      break;
    }
    case Step.goOff: goOff(b, plan); break;
    case Step.changesItsMind: b.pushEvent(Event.dropIn, food, null); succeed(b); return;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SnubSprite) return;
  if (plan.step % 4 === 1 && b.isSpriteInContainer1(food) && !isRooted(food)) gm.planFailure(); else endStep(b, plan, Plan.SnubSprite);
}

// ---------------------------------------------------------------- the snub that is remembered

const Fussy = { turnUpNose: 0, turnedUpNose: 2, goThere: 4, isThere: 6, sniff: 8, sniffed: 10, refuse: 12, refused: 14, goOff: 16, isOff: 18, done: 20, changesItsMind: 24 } as const;

/** It has the food before it, near enough to turn up its nose where it stands. */
function hasBeforeIt(b: Brain, food: PlanToken['sp1']): boolean {
  const way = directionTo(b.getSpriteLocation1(b.sprite), b.getSpriteLocation1(food));
  return turnBetween(b.getSpriteRotation1(b.sprite), way) <= 32 && b.getDistanceToSprite1(food) < 2 * b.reach;
}

/**
 * CH-13: the snub that was made for eating, and that nothing asks for in the original. With the food before it the pet turns up its
 * nose at once; and it keeps in mind when that was (snubbedAt), so that it bats away what is offered too soon again (eat.ts).
 * x, y: the corner.
 */
export function planSnubSpriteFinicky(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: food } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step), chance = petDraws(b, 'fussy snubs');
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.resetStack(Reset.AfterAction, 5);
    goTo(hasBeforeIt(b, food) ? Fussy.turnUpNose : Fussy.goThere);
    return;
  }
  const isGoodNow = (): boolean => gm.activeGoalToken().goal === Goal.Eat && b.meetFoodFinickinessRequirement(food);
  switch (plan.step) {
    case Fussy.turnUpNose:
      b.setHeadTracking(0, null, 0, HEAD_TURNS, 0);
      // (cats have no such movement, only the one for a refusal)
      b.playUAction4(b.adjSpecies === Species.cat ? Move.refusesFood : Move.turnsUpNose, 0, food, plan.sp2, true);
      b.eyeTrackSprite1(food);
      break;
    case Fussy.turnedUpNose:
      b.snubbedAt = b.timeNow();
      goTo(isGoodNow() ? Fussy.changesItsMind : chance.percent(50) ? Fussy.refuse : Fussy.done);
      return;
    case Fussy.goThere:
      b.eyes('mean');
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.nearEnough = isMouse(food) ? 2 * b.reach : tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Fussy.isThere: b.snubbedAt = b.timeNow(); break;
    case Fussy.sniff:
    case Fussy.refuse:
      b.playUAction4(plan.step === Fussy.sniff ? Move.sniffsFood : Move.refusesFood, 0, food, plan.sp2, true);
      b.setHeadTracking(1, food, 1, HEAD_TURNS, 0);
      break;
    case Fussy.sniffed:
    case Fussy.refused:
    case Fussy.isOff: {
      if (isGoodNow()) { goTo(Fussy.changesItsMind); return; }
      if (plan.step === Fussy.refused && chance.percent(50)) { goTo(Fussy.done); return; }
      if (plan.step === Fussy.isOff) {
        const [x, y] = b.targetACornerToAvoidSprite(food);
        if (x !== plan.x || y !== plan.y) { goTo(Fussy.goOff); return; }
      }
      break;
    }
    case Fussy.goOff: goOff(b, plan); break;
    case Fussy.changesItsMind: b.pushEvent(Event.dropIn, food, null); succeed(b); return;
    case Fussy.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SnubSpriteFinicky) return;
  if (plan.step % 4 === 1 && b.isSpriteInContainer1(food)) gm.planFailure(); else endStep(b, plan, Plan.SnubSpriteFinicky);
}

export const STATES = {};
export const PLANS = { [Plan.SnubSprite]: planSnubSprite, [Plan.SnubSpriteFinicky]: planSnubSpriteFinicky };
export const GOALS = {};
