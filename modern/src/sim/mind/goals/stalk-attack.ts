// A cat hunts something: it runs off to a corner to watch it from there, creeps up, leaps at it, and plays with what it has
// caught. A mouse it may carry about, or toss into the air.
import { Reset } from '../../body/script-player';
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { CURSOR, isMouse, type Thing } from '../sprites';
import { Act, Ball, Goal, Move, Need, Plan, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'hunts');

const Step = {
  keepAway: 0, keepingAway: 1,
  sight: 4, creepUp: 8, leap: 12, missed: 15,
  caught: 16, triumphed: 18, play: 20, done: 24,
  // a mouse
  mouse: 36, playedWithMouse: 38, takeInMouth: 40, taken: 42,
  carryAbout: 44, carriedAbout: 46, showHand: 48, shown: 50,
  putUnderPaw: 52, toss: 56, tossed: 58,
} as const;

/** Off to the corner that is farthest from it, with an eye on it. */
function keepAway(b: Brain, prey: Thing): void {
  const [x, y] = b.targetACornerToAvoidSprite(prey);
  b.looksAtOnWay = prey;
  b.facesFrom = -96;
  b.facesTo = 96;
  b.setsOff = dice(b).percent(50) ? 1 : 0;
  b.locomoteToPoint2(x, y);
  b.pushUAction(Act.attention);
}

/** A mouse knows who has it. */
function tellMouse(b: Brain, prey: Thing): void {
  const mind = isMouse(prey) ? (prey as { mouseObj?: { grabber: Thing } }).mouseObj : null;
  if (mind) mind.grabber = b.sprite;
}

/** Takes it from the one place to the other. */
function takeInto(b: Brain, prey: Thing, ball: number, move: number): void {
  b.resetPickUpVariables0();
  b.takesWith = b.mapFromUBall(ball);
  b.pickUpSprite4(prey, move, null, 0);
}

export function planStalkAttackSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b), prey = plan.sp1, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    b.resetStack(Reset.AfterAction, 5);
    plan.status = Status.running;
    if (b.amIAttachedToSprite1(prey) && b.holdsBy === b.mapFromUBall(Ball.mouth)) { goTo(Step.carryAbout); return; }
  }
  switch (plan.step) {
    case Step.keepAway:
    case Step.keepingAway:
      if (plan.step === Step.keepAway) {
        b.resetLocomoteVariables0();
        if (chance.percent(50)) { goTo(Step.creepUp); return; }
        keepAway(b, prey);
      }
      if (b.getDistanceToSprite1(prey) < 3 * b.reach) { goTo(Step.creepUp); return; }
      if (b.isSpriteInContainer1(prey)) { gm.planFailure(); return; }
      break;
    case Step.sight: b.preStalkSprite1(prey); break;
    case Step.creepUp:
      b.catStalkSprite1(prey);
      b.pushUAction(Act.attention);
      break;
    case Step.leap:
      plan.goto = Step.creepUp;
      b.resetDockingVariables0();
      b.pounceOnSprite1(prey);
      break;
    case Step.missed: if (b.getPetBiorhythm2(Need.energy) > 50 && chance.percent(75)) goTo(Step.creepUp); else gm.planFailure(); return;
    case Step.caught:
      if (gm.activeGoalToken().goal === Goal.Eat && chance.percent(80)) { goTo(Step.done); return; }
      if (chance.percent(20)) { goTo(isMouse(prey) ? Step.mouse : Step.play); return; }
      b.playUAction4(Move.triumph, 0, prey, plan.sp2, true);
      break;
    case Step.triumphed: if (isMouse(prey)) { goTo(Step.mouse); return; } break;
    case Step.play: b.playUAction4(pick(chance, [Move.shake, Move.batAtIt, Move.rollWithIt])!, 0, prey, plan.sp2, true); break;
    case Step.done: succeed(b); return;

    case Step.mouse:
      if (chance.percent(b.mapTraitToRange(Trait.playfulness, 90, 60))) { goTo(chance.percent(50) ? Step.toss : Step.takeInMouth); return; }
      b.playUAction4(Move.batAtIt, 0, prey, plan.sp2, true);
      break;
    case Step.playedWithMouse: if (chance.percent(75)) { goTo(Step.done); return; } break;
    case Step.takeInMouth: takeInto(b, prey, Ball.mouth, Move.takeFromPaw); break;
    case Step.taken: tellMouse(b, prey); break;
    case Step.carryAbout: {
      b.resetLocomoteVariables0();
      b.atLeastAStep = 1;
      b.setsOff = chance.percent(25) ? 1 : 0;
      const [left, top, right, bottom] = b.screen(), y = chance.range(top, bottom);
      b.locomoteToPoint2(chance.range(left, right), y);
      break;
    }
    case Step.carriedAbout: if (chance.percent(25)) { goTo(Step.putUnderPaw); return; } break;
    case Step.showHand: b.waitAndWatchSprite3(CURSOR, Move.stand, 0); break;
    case Step.shown: if (chance.percent(50)) { goTo(chance.percent(50) ? Step.done : Step.carryAbout); return; } break;
    case Step.putUnderPaw: takeInto(b, prey, Ball.frontPaw, Move.holdDown); break;
    case Step.toss: b.throwSprite1(Move.toss); break;
    case Step.tossed: goTo(Step.done); return;
  }
  if (plan.plan !== Plan.StalkAttackSprite) return;
  const isLost = plan.step >= Step.caught && plan.step < Step.done && !b.amIAttachedToSprite1(prey);
  if (plan.step % 4 === 1 && (b.isSpriteInContainer1(prey) || isLost)) gm.planFailure(); else endStep(b, plan, Plan.StalkAttackSprite);
}

export function stalkAttackSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.StalkAttackSprite; else overWithPlan(goal);
}

export const PLANS = { [Plan.StalkAttackSprite]: planStalkAttackSprite };
export const GOALS = { [Goal.StalkAttackSprite]: stalkAttackSprite };
