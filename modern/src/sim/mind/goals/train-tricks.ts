// The player holds out a treat: the pet comes, waits for a gesture and tries a trick. If it was the right one it is given the treat, and
// remembers. (The tricks: perform-trick.ts.)
import { cursorOf, lookOfCursor } from '../../scene/cursor';
import { tellGlobal } from '../../session/tips';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { distance } from '../directions';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import type { Sprite } from '../sprites';
import { chooseTrick, learn } from '../trick-memory';
import { ANY_WAY, Ball, Goal, Move, NO_THROW, Plan, State } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'training');
/** What the banner says: it has seen the treat (five ways), it does the trick with a toy, it has had enough. */
const Banner = { sees: 1, withToy: 13, refuses: 11 } as const;

/** How far the thing in the hand is from its nose; null: there is none. */
function fromNose(b: Brain): { treat: Sprite; far: number } | null {
  const nose = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.nose)), treat = b.getWhatThisSpriteIsHolding1(b.cursorSprite);
  return treat && { treat, far: distance(nose, b.getSpriteLocation1(treat)) };
}

// ---------------------------------------------------------------- waiting for a gesture

const Step = { come: 0, isThere: 2, turn: 4, notTurned: 7, wait: 8, waiting: 9, waited: 10, understands: 12, choose: 16, eat: 40, missed: 43, hasEaten: 44 } as const;
const AT_ITS_NOSE = 10, WAITS = 3;

/** tried: how many tricks it has already. gesture, sp3: the one it was shown, and the toy it was made at. */
export function planTrickPreWait(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: treat } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step), chance = dice(b);
  const understands = (gesture: number, toy: Sprite | null): void => {
    // it was not that, then
    if (plan.tried > 0) learn(b, false);
    plan.gesture = gesture;
    plan.sp3 = toy;
  };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.waited = 0;
    tellGlobal(b.pet.run, Banner.sees + chance.int(5));
  }
  switch (plan.step) {
    case Step.come:
      plan.gesture = -1;
      plan.sp3 = null;
      b.detachSprites(NO_THROW, ANY_WAY);
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach;
      b.locomoteToSprite1(plan.p2);
      b.pushUAction(Move.strut);
      break;
    case Step.isThere:
      plan.way = chance.range(-20, 20);
      if (Math.abs(b.getSpriteRotation1(b.sprite)) < 40) { goTo(Step.wait); return; }
      break;
    case Step.turn:
      b.bounceToRotation1(plan.way);
      if (plan.plan !== Plan.TrickPreWait) return;
      b.lookAtSprite1(treat);
      break;
    case Step.notTurned: goTo(Step.wait); return;
    case Step.wait:
      b.lookAtSprite1(treat);
      b.playUAction4(plan.tried !== 0 ? Move.asksForItAgain : Move.asksForIt, 0, treat, plan.sp2, true);
      break;
    case Step.waiting: {
      const held = fromNose(b);
      if (held === null) { gm.planFailure(); return; }
      if (held.far < AT_ITS_NOSE) { goTo(Step.eat); return; }
      if (b.getDistanceToSprite1(treat) > b.reach * 3) { goTo(Step.come); return; }
      const { lesson: gesture, ball: toy } = cursorOf(b.pet.run);
      if (gesture === -1) break;
      understands(gesture, toy);
      b.resetStack(Reset.Blend, 5);
      goTo(Step.understands);
      return;
    }
    case Step.waited: {
      const times = plan.waited + 1;
      plan.waited = times;
      if (times <= WAITS) { goTo(Step.wait); return; }
      understands(0, null);
      goTo(Step.choose);
      return;
    }
    case Step.understands: b.waitAndWatchSprite3(treat, Move.understandsGesture, 0); break;
    case Step.choose: {
      const { plan: how, movement, turnOrToy } = chooseTrick(b, treat, plan.gesture, plan.sp3);
      Object.assign(gm.activeGoalToken(), { move: movement, wayOrToy: turnOrToy, trickPlan: how });
      succeed(b);
      return;
    }
    case Step.eat:
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.eatFromHand);
      break;
    case Step.missed: goTo(Step.come); return;
    case Step.hasEaten:
      if (b.trick !== -1) learn(b, true);
      succeed(b);
      return;
  }
  endTreatStep(b, plan, Plan.TrickPreWait);
}

/** At the end of a plan's frame, for what is about the treat: it is over when that is put into something. */
export function endTreatStep(b: Brain, plan: PlanToken, number: number): void {
  if (plan.plan === number && plan.step % 4 === 1 && b.isSpriteInContainer1(plan.sp1)) b.gm.planFailure(); else endStep(b, plan, number);
}

const SNAPS = 2, SNAPS_AT = 20;
/** It snaps at the treat in the hand; if that has been drawn back it gets nothing. */
function eatFromHand(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.vm.resetLayeredAction(0);
    b.pushLayeredUAction(Move.snap, 1, 0);
    b.pushUAction(Move.stand);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [played, result] = b.popScript();
  if (played) return;
  const held = (b.vm.cueLayer >> SNAPS) & 1 ? fromNose(b) : null;
  if (held !== null && held.far < SNAPS_AT) {
    b.attachSprite(held.treat, b.mapFromUBall(Ball.mouth), 0, -1, null, 1, 0);
    b.ingestSprite(held.treat);
    b.hasEaten = b.mayLook = b.justTaught = 1;
    lookOfCursor(b.pet.run).pushTransitionToNeutral(0);
    b.setPlanStepStatus(Status.succeeded);
  } else if (result & 1) b.setPlanStepStatus(Status.failed);
}

// ---------------------------------------------------------------- the goal

const Part = { wait: 0, prepare: 1, getToyOut: 2, takeToy: 3, perform: 4, refuse: 5 } as const;
/** What a trick plan says it needs first (needs): its toy out of what it is in, in the mouth, or nothing. */
export const Needs = { unknown: 0, toyOut: Part.getToyOut - 1, toyInMouth: Part.takeToy - 1, nothing: Part.perform - 1 } as const;

/** What it goes on to when something has worked; petzinfo.slights: how many more times it will not listen. */
function next(b: Brain, goal: GoalToken): number {
  if (goal.stage === Part.wait || goal.stage === Part.getToyOut || goal.stage === Part.takeToy) return Part.prepare;
  if (goal.stage !== Part.prepare) return goal.stage <= Part.refuse ? Part.wait : goal.stage;
  if ((b.petzinfo.slights ?? 0) > 0 && dice(b).percent(90)) {
    b.petzinfo.slights! -= 1;
    return Part.refuse;
  }
  return goal.pt.needs >= Needs.toyOut && goal.pt.needs <= Needs.nothing ? goal.pt.needs + 1 : Part.prepare;
}

/** move, wayOrToy, trickPlan: the trick it has chosen. tries: how many it has tried. about: the toy for it. */
export function trainTricks(b: Brain, goal: GoalToken): void {
  const { pt } = goal, trick = (needs: number): void => { Object.assign(pt, { plan: goal.trickPlan, move: goal.move, order2: goal.wayOrToy, needs }); };
  goal.listens = 1;
  if (goal.status === Status.failed) goal.status = Status.over;
  else if (goal.status === Status.succeeded) {
    if (!b.isSpriteBeingHeldBySprite2(goal.sp1, goal.sp2)) { goal.status = Status.over; return; }
    goal.stage = next(b, goal);
    again(b);
  } else if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    switch (goal.stage) {
      case Part.wait:
        if (goal.tries === 0) Object.assign(b, { treatShown: 0, gestureShown: -1, trick: -1 });
        pt.plan = Plan.TrickPreWait;
        pt.tried = goal.tries;
        goal.tries += 1;
        break;
      case Part.prepare:
        trick(Needs.unknown);
        b.about = null;
        break;
      case Part.getToyOut:
        pt.plan = Plan.SwatSprite;
        pt.sp1 = b.about;
        break;
      case Part.takeToy:
        Object.assign(pt, { plan: Plan.PickUpSprite, byEnd: 0, keeps: 0 });
        pt.sp1 = b.about;
        break;
      case Part.perform:
        trick(Needs.nothing);
        pt.sp1 = b.about;
        tellGlobal(b.pet.run, Banner.withToy);
        break;
      case Part.refuse:
        Object.assign(pt, { plan: Plan.Metascript, move: Move.refusesTrick, busy: 0, makesRoom: 0 });
        b.trick = -1;
        goal.tries = 0;
        tellGlobal(b.pet.run, Banner.refuses);
        break;
    }
  }
}

export const STATES = { [State.eatFromHand]: eatFromHand };
export const PLANS = { [Plan.TrickPreWait]: planTrickPreWait };
export const GOALS = { [Goal.TrainTricks]: trainTricks };
