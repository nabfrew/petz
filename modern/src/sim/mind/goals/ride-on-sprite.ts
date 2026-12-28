// A pet jumps on a toy with wheels, or a rolling one, and rides on it as long as it runs.
import { Channel } from '../../body/fudgers';
import { Word } from '../../body/script-words';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { distance } from '../directions';
import { Cue } from '../docking';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { getSpeed } from '../sprites';
import { WalkFor } from '../walking';
import { Ball, Goal, Move, Plan, State, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'rides');
/** The toy must run so fast. */
const SPEED = 5;
const drift = (b: Brain, by: number): void => { b.number = by; b.vm.fudge.fudgers[Channel.Rotation]!.setDriftTarget(by); };

/** happened: it stands on the toy. count: how many rounds. variant: it jumps off. number: how fast it turns on it. */
function ride(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b), toy = b.about, rotation = b.vm.fudge.fudgers[Channel.Rotation]!;
  if (enter) {
    b.happened = b.variant = b.count = 0;
    rotation.aimOff = 0;
    drift(b, 0);
    b.drawnWith = toy;
    b.drawnHow = toy !== null ? 3 : -1;
    b.vm.pushScriptElements(Word.AlignBallSetup, b.mapFromUBall(Ball.frontPaw), ...b.target, Word.End);
    b.pushUAction(Move.catchNow);
  }
  if (exit) {
    b.drawnWith = null;
    b.drawnHow = -1;
    rotation.setDriftTarget(0);
    rotation.aimOff = 1;
    return;
  }
  if (chance.percent(10)) b.makeVocalSound(null, true);
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.inPlace)) {
    if (distance(b.target, b.getSpriteLocation1(toy)) > 25) { b.setPlanStepStatus(Status.failed); return; }
    b.happened = 1;
    b.lookAtUser();
  }
  if (b.cued(Cue.lets)) b.happened = 0;
  if (b.happened) {
    const [toX, toY] = b.getSpriteLocation1(toy), [pawX, pawY] = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.frontPaw)), [x, y] = b.drawPoint(b.sprite);
    b.alpoSetDrawPoint(x + toX - pawX, y + toY - pawY);
  }
  if (!(result & 1)) return;
  if (b.variant) { b.setPlanStepStatus(Status.succeeded); return; }
  b.count += 1;
  if (getSpeed(b.pet.run, toy) < SPEED || b.count > 3) {
    if (!(b.getTraitValue2(b.sprite, Trait.acrobatics) > 50 && chance.percent(75))) { b.setPlanStepStatus(Status.succeeded); return; }
    b.variant = 1;
    b.pushUAction(Move.leapOff);
  }
  if (chance.percent(10)) b.lookAtRandomPoint(); else if (chance.percent(10)) b.lookAtUser();
  if (!b.variant) b.pushUAction(Move.ride);
  drift(b, chance.percent(10) ? Math.min(b.number + 1, 5) : chance.percent(10) ? Math.max(b.number - 1, -5) : b.number);
  b.popScript();
}

const Step = { runAfter: 0, running: 1, noChance: 2, jumpOn: 4, missed: 7, done: 8 } as const;
/** tries: how often it has missed. */
export function planRideOnSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: toy } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.tries = 0;
  }
  switch (plan.step) {
    case Step.runAfter:
      b.resetLocomoteVariables0();
      b.walkFor = WalkFor.riding;
      b.noFasterThan = -1;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.running:
      if (b.endsWith !== -1) { gm.setupGoToStep(plan, Step.jumpOn); return; }
      if (b.getSpriteSpeed1(toy) < SPEED) { gm.planFailure(); return; }
      break;
    case Step.noChance: gm.planFailure(); return;
    case Step.jumpOn:
      plan.goto = 0;
      b.resetStack(Reset.Blend, 5);
      b.about = toy;
      b.newState(State.jumpOnAndRideSprite);
      break;
    case Step.missed: {
      const misses = plan.tries + 1;
      plan.tries = misses;
      if (misses >= 2 && dice(b).percent(50)) gm.planFailure(); else gm.setupGoToStep(plan, Step.runAfter);
      return;
    }
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.RideOnSprite && plan.step % 4 === 1 && (b.isSpriteInContainer1(toy) || b.getSpriteHoldingSprite1(toy) !== null)) gm.planFailure();
  else endStep(b, plan, Plan.RideOnSprite);
}

/** tries: 1 when it could not and gives the toy a push instead. */
export function rideOnSprite(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) goal.pt.plan = goal.tries ? Plan.SwatSprite : Plan.RideOnSprite;
  else if (goal.status === Status.failed && goal.tries === 0 && b.getSpriteHoldingSprite1(goal.sp1) === null) {
    if (dice(b).percent(50)) goal.tries = 1;
    again(b);
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.jumpOnAndRideSprite]: ride };
export const PLANS = { [Plan.RideOnSprite]: planRideOnSprite };
export const GOALS = { [Goal.RideOnSprite]: rideOnSprite };
