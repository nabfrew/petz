// Two that love each other give each other presents: the one fetches a toy that has not been given yet and lays it before the
// other, which thanks for it and looks at it. Then they change parts, or the other goes off with what it has got.
import { tdiv } from '../../math/petmath';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endPetStep, succeed } from '../plans';
import type { Thing } from '../sprites';
import { ANY_WAY, Ball, Event, Goal, Move, NO_THROW, Plan } from '../words';
import { ballOfPet, meetAndDo } from './face-to-face';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'presents');

const Step = {
  ready: 0, choose: 4, fetch: 8, isNear: 10, pounce: 12, missed: 15, take: 16, carry: 20, lineUp: 24, notInLine: 27, layDown: 28, give: 32, given: 34,
  hop: 56, notThere: 59, pickUp: 60, tookIt: 62,
  wait: 40, waiting: 41, waited: 42, thank: 44, watch: 48, watching: 49, watched: 50, look: 52, looked: 54, done: 72,
} as const;
const stepOf = (them: Thing): number => brainOf(them)?.gm.activeGoalToken().pt.step ?? -1;

/** part: 0 for the one that is given to first. facing: how it stood when it began. given: how many presents there have been. */
export function planGivingGifts(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, other = brainOf(them), goTo = (step: number): void => gm.setupGoToStep(plan, step), nose = b.mapFromUBall(Ball.nose);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.presents = [];
    plan.given = 0;
    plan.facing = b.getSpriteRotation1(b.sprite);
    b.detachSprites(NO_THROW, ANY_WAY);
    if (plan.part === 0) {
      b.dockSpot.place(...ballOfPet(b, them, Ball.nose));
      other?.dockSpot.place(...b.getBallPoint(b.sprite, nose));
      goTo(Step.wait);
      return;
    }
  }
  switch (plan.step) {
    case Step.ready:
    case Step.wait: b.waitAndWatchSprite3(them, Move.stand, 0); break;
    case Step.choose: {
      b.toys = b.getAllToys(null, false, true);
      const present = b.toys.find((toy) => !b.presents.includes(toy));
      if (present) plan.sp1 = present;
      goTo(present ? Step.fetch : Step.done);
      return;
    }
    case Step.missed:
    case Step.notThere: goTo(Step.fetch); return;
    case Step.fetch:
      b.resetLocomoteVariables0();
      b.setsOff = 1;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.isNear: if (!b.canIPounce()) { goTo(Step.hop); return; } break;
    case Step.pounce:
      b.resetDockingVariables0();
      b.pounceOnSprite1(plan.sp1);
      break;
    case Step.take:
      b.resetPickUpVariables0();
      b.pickUpSprite4(plan.sp1, Move.takeFromPaw, null, 0);
      break;
    case Step.carry:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAround = 0;
      b.locomoteToSprite1(b.dockSpot);
      break;
    case Step.lineUp:
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = nose;
      b.dockFacing = plan.facing;
      b.dockNear = 20;
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    case Step.notInLine:
    case Step.tookIt: goTo(Step.carry); return;
    case Step.layDown: b.dropSprite2(Move.putDown, null); break;
    case Step.give:
      b.presents.push(plan.sp1);
      other?.presents.push(plan.sp1);
      plan.given++;
      b.playUAction4(Move.givesPresent, 0, plan.sp1, them, true);
      break;
    case Step.hop:
      plan.goto = 0;
      b.resetDockingVariables0();
      b.dockMove = Move.leanIn;
      b.bounceDockToSprite2(plan.sp1, -1);
      break;
    case Step.pickUp:
      b.resetPickUpVariables0();
      b.takesByEnd = plan.part;
      b.pickUpSprite4(plan.sp1, Move.takeByNeck, null, 0);
      break;

    case Step.waiting:
      if (stepOf(them) >= Step.carry && stepOf(them) < Step.wait) { b.resetStack(Reset.AfterAction, 5); goTo(Step.thank); return; }
      break;
    case Step.given:
    case Step.waited: goTo(Step.wait); return;
    case Step.thank: b.playUAction4(Move.thanks, 0, plan.sp1, them, true); break;
    case Step.watch: b.waitAndWatchSprite3(them, Move.idleCat, 0); break;
    case Step.watching: if (stepOf(them) >= Step.give) { b.resetStack(Reset.AfterAction, 5); goTo(Step.look); return; } break;
    case Step.watched: goTo(Step.watch); return;
    case Step.look: b.playUAction4(Move.looksAtPresent, 0, plan.sp1, them, true); break;
    case Step.looked:
      if (dice(b).percent(50)) {
        gm.deleteAllGoalsBeyondIndex(0, false);
        // (it has not counted this one yet: this is the one it has just been given)
        b.pushEvent(Event.dropIn, b.presents[plan.given] ?? null, null);
        goTo(Step.done);
        return;
      }
      plan.given++;
      goTo(Step.choose);
      return;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.GivingGifts) return;
  if (plan.step % 4 === 1) {
    const isFetching = plan.step >= Step.fetch && plan.step < Step.wait;
    if ((plan.step >= Step.choose && other?.gm.activeGoalToken().pt.plan !== Plan.GivingGifts) || (isFetching && (b.isSpriteInContainer1(plan.sp1) || b.isSpriteBeingHeldByCursor1(plan.sp1)))) { gm.planFailure(); return; }
  }
  endPetStep(b, plan, Plan.GivingGifts);
}

export function givingGiftsTogether(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  meetAndDo(b, goal, 20, Event.givesPresents, Plan.GivingGifts);
}

export const STATES = {};
export const PLANS = { [Plan.GivingGifts]: planGivingGifts };
export const GOALS = { [Goal.GivingGiftsTogether]: givingGiftsTogether };
