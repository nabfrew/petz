// What a pet does with nothing to do: it lets the time pass, a cat with a moment of its own; and the pause between two goals.
import { petDraws, type Brain } from '../brain';
import type { Answer, Filter } from '../goal-registry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { Reset } from '../../body/script-player';
import { Channel } from '../../body/fudgers';
import { Emotion, Goal, Move, Occasion, Plan, Priority, State } from '../words';

// ---------------------------------------------------------------- a cat's moment

/** What it does with its body: stands, and later one or the other. */
const { stand: STAND, look: LOOK, idleCat: STRETCH } = Move;
const HEAD: readonly number[] = [Channel.HeadRotation, Channel.HeadTilt];

/** It looks at one place after the other in some corner of the screen, now and then at the player, its head to one side. */
export function catMoment(b: Brain, begins: boolean, ends: boolean): void {
  const chance = petDraws(b, 'cat-moment'), { fudge } = b.vm, tilt = fudge.fudgers[Channel.HeadCock]!;
  if (begins) {
    const [left, top, right, bottom] = b.pet.run.playpen;
    const patience = chance.int(3) + 1, x0 = chance.int((right - left) || 1) + left, y0 = chance.int((bottom - top) || 1) + top;
    const x1 = chance.int(90) + x0, y1 = chance.int(90) + y0;
    b.count = b.happened = 0;
    b.mayLook = 1;
    b.moment = { lookIn: 0, move: STAND, patience, corner: [x0, y0, x1 === x0 ? x1 + 1 : x1, y1 === y0 ? y1 + 1 : y1] };
  }
  if (ends) {
    b.stopAnySocialDiversion();
    tilt.reset();
    b.lookForward();
    return;
  }
  const [played, result] = b.popScript(), m = b.moment;
  if (played) return;
  if (b.comeBackOnScreen()) { b.setPlanStepStatus(Status.succeeded); return; }
  if (m.lookIn > 0) m.lookIn--;
  else {
    b.count++;
    m.lookIn = chance.int(40) + 9;
    if (chance.percent(75)) {
      const [left, top, right, bottom] = m.corner, x = chance.int(right - left) + left, y = chance.int(bottom - top) + top;
      b.target = [x, y];
      b.lookForward();
      for (const channel of HEAD) fudge.fudgers[channel]!.setAimRate(2500);
      fudge.setHeadTarget([x, y], 0);
    } else b.lookAtUser();
    if (chance.percent(70)) {
      tilt.setAimRate(2000);
      tilt.setAimTarget(chance.int(20) - 10);
    }
    if (b.count > 5 && chance.percent(40)) m.move = m.move === LOOK ? STRETCH : LOOK;
  }
  if (!(result & 1)) return;
  if (b.happened) { b.setPlanStepStatus(Status.succeeded); return; }
  if (m.patience < b.count && chance.percent(b.count > 4 ? 90 : 25)) b.happened = 1;
  b.pushUAction(b.happened ? STAND : m.move);
  b.popScript();
}
/** A moment as it goes: frames until it looks elsewhere, what it does meanwhile, how many looks it takes at least, where it looks. */
export interface Moment { lookIn: number; move: number; patience: number; corner: readonly [left: number, top: number, right: number, bottom: number] }

const BEGIN = 0, DONE = 4;

export function planCatMoment(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === BEGIN) {
    b.resetStack(Reset.AfterAction, 5);
    b.newState(State.catMoment);
  } else if (plan.step === DONE) { succeed(b); return; }
  endStep(b, plan, Plan.CatMoment);
}

// ---------------------------------------------------------------- the goals

const whenIdle: Filter = (b, occasion, _event, sp1, sp2): Answer =>
  (!b.newborn && occasion === Occasion.idle && sp1 === null && sp2 === null ? [50, Priority.normal] : null);

/** repeats: how often it does so again, 0 for once. */
function isToRepeat(goal: GoalToken): boolean {
  if (goal.repeats === 0 || goal.tries >= goal.repeats) return false;
  goal.status = Status.fresh;
  goal.tries++;
  return true;
}

export function idle(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  const { pt: plan, status } = goal;
  if (status === Status.fresh) {
    goal.givesWay = 1;
    if (b.adjSpecies === 0 && petDraws(b, 'idle').percent(50)) { plan.plan = Plan.CatMoment; return; }
    const once = goal.repeats === 0;
    plan.plan = Plan.Metascript;
    plan.move = b.vm.env.shl30 === 0 ? Move.idleInSaver : once ? Move.idle : Move.idleOn;
    plan.busy = once ? 1 : 0;
    plan.makesRoom = 0;
  } else if (status === Status.succeeded || status === Status.failed) {
    if (status === Status.succeeded && isToRepeat(goal)) b.gm.updateGoals();
    goal.status = Status.over;
  }
}

export function pause(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  const { pt: plan, status } = goal, feels = (...any: number[]): boolean => any.some((e) => b.getOverallEmotionValue(e) > 50);
  if (status === Status.fresh) {
    goal.givesWay = 1;
    b.resetStack(Reset.Blend, 5);
    plan.plan = Plan.Metascript;
    plan.move = feels(Emotion.afraid, Emotion.sad, Emotion.ashamed) ? Move.restSadly : feels(Emotion.angry, Emotion.jealous) ? Move.restAngrily : Move.rest;
    plan.busy = 1;
    plan.makesRoom = 0;
  } else if (status === Status.succeeded && isToRepeat(goal)) b.gm.updateGoals();
  else if (status === Status.succeeded || status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.catMoment]: catMoment };
export const PLANS = { [Plan.CatMoment]: planCatMoment };
export const FILTERS = { [Goal.Idle]: whenIdle };
export const GOALS = { [Goal.Idle]: idle, [Goal.Pause]: pause };
