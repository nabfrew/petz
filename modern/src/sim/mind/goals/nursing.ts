// A mother nurses her baby: she goes to it, lies down beside it and waits until it has crawled to her. Both have the plan,
// each its own part of it, and each goes by how far the other has come.
import { petDraws, type Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import type { Thing } from '../sprites';
import { Ball, Goal, Move, NursePart, Plan, Priority } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'nursing');

/** Steps, times four, with some of their phases: hers, what they do together, and the baby's. */
const Step = {
  toBaby: 0, onTheWay: 1, dock: 4, turn: 8, sit: 12, lieDown: 16, lie: 20, lying: 21, lain: 22,
  nurse: 24, noNursing: 27, done: 28,
  wait: 32, waiting: 33, waited: 34, wake: 36, crawl: 40, crawling: 41, arrive: 44, arriving: 45, arrived: 46, giveUp: 48, noMilk: 51,
} as const;
/** After a break it is over: neither part can be taken up in the middle. */
const BEGINS: readonly number[] = [Step.toBaby, Step.turn, Step.sit, Step.lieDown, Step.lie, Step.nurse, Step.wait, Step.wake, Step.crawl, Step.arrive];

/** She docks a little behind the baby. */
const BEHIND = 55;
/** She walks for so long at most, and lies and waits so long; so does the baby crawl. In fourteens of frames. */
const WALKS = 15, WAITS = 20;
/** Turned by less than this from how she wants to lie, she stays as she is. */
const TURNED_ENOUGH = 25;

/** What she does on either side: she lies down, lies there, nurses. `mark`: number, by which the baby knows the side. */
const Side = {
  right: { mark: -5, lie: Move.lieForNursingRight, nurse: Move.nurseRight },
  left: { mark: -6, lie: Move.lieForNursingLeft, nurse: Move.nurseLeft },
} as const;

/** They do not get together: the other is left to itself, and the goal has failed. */
function giveUp(b: Brain, plan: PlanToken): void {
  b.resetStackOf(plan.sp2, Reset.AfterAction, 5);
  b.gm.planFailure();
}

/** part: whose (NursePart). onSide: she lies on her side, not on her belly. nextMove: the movement she nurses with, 0 before she has lain down. */
export function planNurse(b: Brain, plan: PlanToken): void {
  const { gm } = b, number = plan.plan, { sp1, sp2: them } = plan, chance = dice(b), isMother = plan.part === NursePart.mother;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (!isMother) { gm.setupGoToStep(plan, Step.wait); return; }
    b.addGoalTo(them, new GoalToken(Goal.Nurse, gm.activeGoalToken().priority, b.sprite, b.sprite));
  }
  const theirs = b.getActiveGoalOf(them)?.pt, together = theirs?.plan === plan.plan;
  const haveReached = (step: number): boolean => together && theirs!.step >= step;
  const nextTo = (thing: Thing): void => { b.drawnWith = thing; b.drawnHow = thing !== null ? 3 : -1; };
  const play = (move: number): void => { b.playUAction4(move, 0, sp1, them, true); };
  const goTo = (step: number): void => { gm.setupGoToStep(plan, step); };
  if (BEGINS.includes(plan.step)) plan.goto = Step.giveUp;
  switch (plan.step) {
    case Step.toBaby:
      b.detachSprites(-1, 666);
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAtOnWay = them;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.onTheWay: if (plan.stepTicks14 > WALKS) { goTo(Step.noNursing); return; } break;
    case Step.dock: {
      const [x, y] = b.getSpriteLocation1(them);
      b.dockSpot.place(x, y - BEHIND);
      plan.onSide = chance.percent(50) ? 1 : 0;
      b.ownBall = b.mapFromUBall(plan.onSide ? Ball.belly : Ball.nose);
      b.headFollows = 1;
      b.dockNear = 0;
      b.facesFrom = -64;
      b.facesTo = 64;
      b.bounceDockToSprite2(b.dockSpot, -1);
      break;
    }
    case Step.turn: {
      b.eyeTrackSprite1(them);
      b.resetDockingVariables0();
      const now = b.getSpriteRotation1(b.sprite), way = plan.onSide ? (now < 0 ? chance.range(-70, -50) : chance.range(50, 70)) : chance.range(-20, 20);
      if (Math.abs(way - now) < TURNED_ENOUGH) { goTo(Step.sit); return; }
      b.lookForward();
      b.bounceToRotation1(way);
      break;
    }
    case Step.sit: play(Move.sitForNursing); break;
    case Step.lieDown: {
      const turned = b.getSpriteRotation1(b.sprite);
      if (!isMother) { play(0); break; }
      const side = (plan.onSide ? turned > 0 : !chance.percent(50)) ? Side.right : Side.left;
      b.number = side.mark;
      plan.nextMove = side.nurse;
      play(side.lie[plan.onSide ? 1 : 0]);
      break;
    }
    case Step.lie:
      if (chance.percent(25)) b.lookAtSprite1(them);
      else if (chance.percent(25)) b.lookAtUser();
      play(plan.nextMove === Side.right.nurse ? Move.waitForNurslingRight : Move.waitForNurslingLeft);
      break;
    case Step.lying:
      if (haveReached(Step.arrive)) { goTo(Step.nurse); return; }
      if (plan.stepTicks14 > WAITS || !together) { goTo(Step.noNursing); return; }
      break;
    case Step.lain: goTo(Step.lie); return;
    case Step.nurse: {
      // `noNursing` was meant to end it, but a step is always begun at its beginning: so she nurses a baby that is not
      // there yet all the same, for as long as the movement takes. Before she has lain down there is no such movement (0):
      // then she stands about for a moment before she fails.
      let movement = plan.nextMove;
      if (!isMother) {
        if (!together) { giveUp(b, plan); return; }
        nextTo(sp1);
        movement = theirs!.nextMove;
        if (!movement) { giveUp(b, plan); return; }           // (the original would go round in circles here; its mothers have always lain down by now)
      }
      b.playMaltoUAction4(movement, Move.isNursed, 0, them);
      break;
    }
    case Step.noNursing: case Step.giveUp: giveUp(b, plan); return;
    case Step.done: succeed(b); return;

    case Step.wait: play(Move.waitForMother); break;
    case Step.waiting:
      if (haveReached(Step.lie)) { goTo(Step.wake); return; }
      if (!together) { goTo(Step.noMilk); return; }
      break;
    case Step.waited: goTo(Step.wait); return;
    case Step.wake:
      b.resetStack(Reset.AfterAction, 5);
      nextTo(sp1);
      play(Move.smellsMilk);
      break;
    case Step.crawl:
      nextTo(sp1);
      b.theirBall = b.mapFromUBallOf(them, Ball.belly);
      b.crawlToSprite1(them);
      break;
    case Step.crawling: if (plan.stepTicks14 > WAITS || !together) { goTo(Step.noMilk); return; } break;
    case Step.arrive:
      nextTo(sp1);
      play(Move.smellsMilk);
      break;
    case Step.arriving: if (haveReached(Step.nurse)) { goTo(Step.nurse); return; } break;
    case Step.arrived: goTo(Step.crawl); return;
  }
  endStep(b, plan, number);
}

/** Nothing but the most pressing things may come between. */
function nurse(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    const now = b.gm.activeGoalToken();
    now.priority = Math.max(now.priority, Priority.now);
    goal.givesWay = 0;
    goal.pt.plan = Plan.Nurse;
    goal.pt.part = b.getIsNewborn() ? NursePart.baby : NursePart.mother;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.Nurse]: planNurse };
export const GOALS = { [Goal.Nurse]: nurse };
