// A pet has been spoken to (commands.ts), or heard something: it turns to the player with its head cocked, shows what it
// makes of it and perhaps goes on to do as it is told; and what it does about praise and blame.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '../brain';
import { cockHead } from '../commands';
import { tdiv } from '../../math/petmath';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { Emotion, Goal, Move, Plan, Show, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'sound');
/** It lets go of what it holds, not for some frames though. */
const drops = (b: Brain, from: number, to: number): void => b.detachSprites(dice(b).range(from, to), 666);

const LISTEN = 0, DO_IT = 1;

/**
 * sp1: what the word is about. move: shows it has heard; but for "come here" (howNear, the distance, is set) the
 * plan that comes after (thenPlan), and then order3 is the second order of that. The quick-witted skip the first part, in the original also when there is
 * no plan: then the movement counted as one (OB-50).
 */
export function reactToSound(b: Brain, goal: GoalToken): void {
  const { pt } = goal, hasPlan = !!goal.howNear;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    if (goal.stage === LISTEN) {
      drops(b, 5, 10);
      const isQuick = dice(b).percent(b.mapTraitToRange(Trait.intelligence, 10, 50));
      if (isQuick && goal.sp1 !== null && (hasPlan || !isOn(fixesOf(b.pet.run), 'OB-50'))) goal.stage++;
    }
    if (goal.stage === LISTEN) {
      drops(b, 5, 10);
      pt.plan = Plan.ReactToSound;
      pt.move = hasPlan ? Move.isCalled : goal.move;
      return;
    }
    if (goal.stage === DO_IT) {
      b.lookAtSprite1(goal.sp1);
      pt.plan = goal.thenPlan;
      [pt.order, pt.order2] = [goal.howNear, goal.order3];
      return;
    }
  }
  if (goal.status === Status.fresh || goal.status === Status.succeeded) {
    if (hasPlan && goal.stage < DO_IT && goal.sp1 !== null) { goal.stage++; again(b); } else goal.status = Status.over;
  } else if (goal.status === Status.failed) b.gm.activeGoalToken().status = Status.over;
}

/** isPraised: or blamed. (After praise the original gives the number of a feeling where the plan wants a movement: that one just stands there: CH-23.) */
export function reactToYesNo(b: Brain, goal: GoalToken): void {
  const { pt } = goal, SHOW = 0, ENJOY = 1;
  goal.listens = 0;
  if (goal.status === Status.fresh && goal.stage === SHOW) {
    if (goal.isPraised) { pt.plan = Plan.Metascript; pt.move = Move.isPraised; }
    else {
      drops(b, 10, 20);
      pt.plan = Plan.Sprayed;
      [pt.move, pt.busy] = [Move.startle, 0];
    }
  } else if (goal.status === Status.fresh && goal.stage === ENJOY) {
    pt.plan = Plan.Emotional;
    [pt.move, pt.turnsFirst] = [Emotion.happy, 0];
    if (isOn(fixesOf(b.pet.run), 'CH-23')) pt.move = Show.delight;
  } else if (goal.status === Status.fresh || goal.status === Status.succeeded) {
    if (goal.isPraised && goal.stage === SHOW) { goal.stage = ENJOY; again(b); } else goal.status = Status.over;
  } else if (goal.status === Status.failed) b.gm.activeGoalToken().status = Status.over;
}

const Step = { show: 0, showing: 1, done: 4, turn: 8, turned: 10 } as const;
const FACES_AWAY = 95;
/** In fourteenths of a second or so. */
const LONG_AGO = 7;

/**
 * move: the movement. Over when the word was said too long ago.
 */
export function planReactToSound(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.lasts = chance.range(5, 12);
    b.eyes('wide_open');
    if (Math.abs(b.getSpriteRotation1(b.sprite)) > FACES_AWAY && chance.percent(70)) { gm.setupGoToStep(plan, Step.turn); return; }
  }
  const word = b.voice[0], ago = word ? tdiv(b.frame() - word.frame, 14) : plan.ticks14 + 1;
  plan.times -= 1;
  switch (plan.step) {
    case Step.show:
      cockHead(b);
      b.playUAction4(plan.move, 1, plan.sp1, plan.sp2, true);
      break;
    case Step.done: succeed(b); return;
    case Step.turn:
      b.lookAtUser();
      if (chance.percent(50)) b.bounceToRotation1(b.getSpriteRotation1(b.sprite) < 0 ? chance.range(-64, 0) : chance.range(0, 64));
      else b.playUAction4(Move.turnRound, 1, plan.sp1, plan.sp2, true);
      break;
    case Step.turned: gm.setupGoToStep(plan, Step.show); return;
  }
  if (plan.plan === Plan.ReactToSound && plan.step % 4 === 1 && ago > LONG_AGO) gm.planFailure();
  else endStep(b, plan, Plan.ReactToSound);
}

export const PLANS = { [Plan.ReactToSound]: planReactToSound };
export const GOALS = { [Goal.ReactToSound]: reactToSound, [Goal.ReactToYesNo]: reactToYesNo };
