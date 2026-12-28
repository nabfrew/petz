// A mother (or whoever feels like one) sees to a child: she goes to it, bends over it from the front or from behind her,
// and watches it.
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { Ball, Goal, Move, Plan, Trait, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'mothering');

/** Which end of the child it is about (end). */
const End = { face: 0, back: -2 } as const;
/** Steps, times four, with some of their phases. */
const Step = { toChild: 0, onTheWay: 1, before: 4, goingBefore: 5, bend: 8, missed: 11, watch: 12, done: 16 } as const;
/** In fourteens of frames: from then on she may think better of a walk; from then on anything is enough. */
const LONG_ENOUGH = 10;
/** How far in front of the nose she stands to see to its back; how far beside its belly she puts hers, and how she is turned for it. */
const ASIDE = 10, BESIDE = 15, TURNED = 40;

function planMothering(b: Brain, plan: PlanToken): void {
  const { gm } = b, number = plan.plan, child = plan.sp2, chance = dice(b), seesBack = plan.end === End.back;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.toChild:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAtOnWay = child;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.onTheWay: case Step.goingBefore:
      // (the independent sooner)
      if (plan.stepTicks14 > LONG_ENOUGH && chance.percent(b.mapTraitToRange(Trait.independence, 3, 8))) { succeed(b); return; }
      break;
    case Step.before: {
      b.detachSprites(-1, 666);
      const nose = brainOf(child)?.getNosePointIfFacingForward() ?? b.getSpriteLocation1(child);
      b.dockSpot.place(...b.projectPointGivenRotation(nose, b.getSpriteRotation1(child), 0, seesBack ? ASIDE : plan.end, 0));
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAround = 0;
      b.says = Voice.tender;
      b.locomoteToSprite1(b.dockSpot);
      b.vm.headTrackAcuteness = 4;
      break;
    }
    case Step.bend:
      b.lookForward();
      b.eyeTrackSprite1(child);
      b.resetDockingVariables0();
      b.ownBall = b.dockBall = b.mapFromUBall(Ball.nose);
      if (seesBack) {
        const [x, y] = b.getBallPoint(child, b.mapFromUBallOf(child, Ball.belly)), side = b.getSpriteRotation1(child) < 1 ? -1 : 1;
        b.dockFacing = side * TURNED;
        b.dockSpot.place(x + side * BESIDE, y);
        b.drawnWith = child;
        b.drawnHow = child !== null ? 3 : -1;
      } else b.dockFacing = chance.range(120, 136);
      b.dockNear = 20;
      b.bounceDockToSprite2(child, b.mapFromUBall(Ball.place));
      break;
    case Step.missed: gm.setupGoToStep(plan, Step.toChild); return;
    // (the goal MotheringGroom has a movement of its own, watchesWith, that the original forgets to play)
    case Step.watch: b.playUAction4(Move.watchChild, 0, plan.sp1, child, true); break;
    case Step.done: succeed(b); return;
  }
  if (number === plan.plan && plan.step % 4 === 1 && plan.ticks14 > LONG_ENOUGH) { succeed(b); return; }
  endStep(b, plan, number);
}

function see(end: (b: Brain) => number, movement: number) {
  return (b: Brain, goal: GoalToken): void => {
    goal.listens = 0;
    if (goal.status === Status.fresh) {
      goal.givesWay = 1;
      goal.pt.plan = Plan.Mothering;
      goal.pt.sp2 = goal.p2;
      goal.pt.end = end(b);
      goal.pt.watchesWith = movement;
    } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
  };
}

export const PLANS = { [Plan.Mothering]: planMothering };
export const GOALS = {
  [Goal.Mothering]: see((b) => (dice(b).percent(50) ? End.face : End.back), Move.watchChild),
  [Goal.MotheringGroom]: see(() => End.back, Move.groomChild),
};
