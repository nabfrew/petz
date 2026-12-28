// A pet gets to know a thing it has not met before: it goes near, looks at it, and may pounce on it. The hand it sniffs.
import { petDraws, type Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { clamp } from '../../toys/geometry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { attributeOf, isMouse, isRooted } from '../sprites';
import { Attr, Ball, Event, Goal, Kind, Move, Plan, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'investigate');

/** Steps, times four. */
const Step = {
  goNear: 0, goingNear: 1, near: 2,
  watch: 4, watching: 5, watched: 6,
  /** Then it may pounce on it, and play with it for a moment. */
  goClose: 8, goingClose: 9, close: 10, pounce: 12, missed: 15, play: 16, playing: 17,
  known: 20,
  // the hand
  goToHand: 24, atHand: 26, sniffAt: 28, sniffingAt: 29, noReach: 31, sniff: 32, sniffing: 33, sniffed: 34,
} as const;
/** With these it is done at once. */
const NOTHING_TO_SEE: number[] = [Kind.bottle, Kind.tug, Kind.teaser];

/** The hand has moved since the plan came to it. */
const handMoved = (b: Brain, plan: PlanToken): boolean => { const [x, y] = b.getSpriteLocation1(plan.sp1); return x !== plan.x || y !== plan.y; };

export function planInvestigateSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b), goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.sp1Null) { gm.planFailure(); return; }
    if (NOTHING_TO_SEE.includes(attributeOf(plan.sp1, Attr.kind))) { goTo(Step.known); return; }
    plan.times = 0;
  }
  const it = plan.sp1, isTaken = (): boolean => b.getSpriteHoldingSprite1(it) !== null;
  switch (plan.step) {
    case Step.goNear:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.setsOff = 1;
      b.nearEnough = b.reach * 2;
      b.waitsForNothing = 1;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.goingNear:
    case Step.goingClose: if (plan.stepTicks14 > 15 && isMouse(it)) { goTo(Step.known); return; } break;
    case Step.near: if (it === b.cursorSprite) { goTo(Step.goToHand); return; } break;
    case Step.watch:
      if (chance.percent(b.mapTraitToRange(Trait.confidence, 0, 50)) && attributeOf(it, Attr.size) < 100 && !isRooted(it) && !isTaken()) { goTo(Step.goClose); return; }
      plan.goto = 0;
      b.waitAndWatchSprite3(it, chance.percent(b.mapTraitToRange(Trait.confidence, 75, 25)) ? Move.watchWarily : Move.watch, 1);
      break;
    case Step.watching:
      if (b.isLocomotionTargetReached(it)) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Step.goNear);
      return;
    case Step.watched: if (chance.percent(50) || isTaken() || isRooted(it)) { goTo(Step.known); return; } break;
    case Step.goClose:
      b.resetLocomoteVariables0();
      b.headFollows = 1;
      b.offBy = 32;
      b.looksAround = 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.close: if (!b.canIPounce() || attributeOf(it, Attr.size) === 100) { goTo(Step.known); return; } break;
    case Step.pounce:
      plan.goto = 0;
      if (isTaken()) { goTo(Step.goNear); return; }
      b.resetDockingVariables0();
      b.pounceOnSprite1(it);
      break;
    case Step.missed: goTo(Step.goClose); return;
    case Step.play:
      plan.goto = 0;
      b.playUAction4(Move.shake, 0, it, plan.sp2, true);
      break;
    case Step.playing: if (!b.amIAttachedToSprite1(it)) { goTo(Step.known); return; } break;
    case Step.known:
      b.learnAboutSprite(it);
      b.pushEvent(Event.dropIn, it, null);
      succeed(b);
      return;

    case Step.goToHand:
      if (it !== b.cursorSprite) plan.sp1 = b.cursorSprite;
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.atHand: [plan.x, plan.y] = b.getSpriteLocation1(it); break;
    case Step.sniffAt:
      plan.goto = Step.goToHand;
      b.lookForward();
      b.eyeTrackSprite1(it);
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.nose);
      b.dockFacing = clamp(b.getSpriteRotation1(b.sprite), -64, 64);
      b.bounceDockToSprite2(it, -1);
      break;
    case Step.sniffingAt: if (handMoved(b, plan)) { goTo(Step.known); return; } break;
    case Step.noReach: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Step.sniffAt); return;
    case Step.sniff:
      plan.times = plan.times + 1;
      if (plan.times > 1) { goTo(Step.known); return; }
      b.lookForward();
      b.eyeTrackSprite1(it);
      b.playUAction4(Move.sniffHand, 0, it, it, true);
      break;
    case Step.sniffing:
      if (!handMoved(b, plan)) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Step.goToHand);
      return;
    case Step.sniffed: goTo(plan.stepTicks14 < 10 || chance.percent(50) ? Step.sniff : Step.known); return;
  }
  if (plan.plan !== Plan.InvestigateSprite) return;
  if (plan.step % 4 === 1 && plan.sp1 !== b.cursorSprite && b.isSpriteInContainer1(plan.sp1) && !isRooted(plan.sp1)) { gm.planFailure(); return; }
  endStep(b, plan, Plan.InvestigateSprite);
}

const PEEK_IN = 0, GO_THERE = 1;

/** Never wished for, only given. Something in a box it first swats at; from a closed one it stays away. */
export function investigateSprite(b: Brain, goal: GoalToken): void {
  const isFixed = isRooted(goal.sp1);
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(goal.sp1) && !isFixed) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(goal.sp1) && !isFixed ? PEEK_IN : GO_THERE;
    goal.pt.plan = goal.stage === PEEK_IN ? Plan.SwatSprite : Plan.InvestigateSprite;
  } else if (goal.status === Status.succeeded) {
    if (goal.stage >= GO_THERE) goal.status = Status.over; else again(b);
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.InvestigateSprite]: planInvestigateSprite };
export const GOALS = { [Goal.InvestigateSprite]: investigateSprite };
