// The plan to walk to somebody or something, which other goals and scenes use, and the goal that is nothing but that.
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { overlap } from '../../toys/geometry';
import { normAngle, tdiv } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { Goal, Plan } from '../words';
import { postPhoto } from '../../scene/notices';

/** What it does when it is there (arrival): it gives a turn to one side; it goes to a place beside it. Any other number: nothing. */
const Arrival = { turnAside: -3, dockBeside: -4 } as const;
/** Steps of the plan, times four (PlanToken.step). */
const WALK = 0, THERE = 1, ARRIVED = 2, TURN_ASIDE = 8, DOCK = 12;
const DONE = [4, 10, 14];
/** The ball that comes to the place beside it. */
const DOCKING_BALL = 24;

const windowChanged = (b: Brain, plan: PlanToken): boolean => b.screen().some((side, i) => side !== [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom][i]);

/** A host that is on its way out has left the screen: it is put away. */
function leaveIfGone(b: Brain): boolean {
  if (!b.amIHostChar() || !b.notedToo || overlap(b.screen(), b.spriteRect(b.sprite))) return false;
  b.areaSetHostCharacterInfo();
  b.setShouldIBeDeleted();
  postPhoto(b.pet.run);
  return true;
}

/** howNear: how near it is to come. arrival: 1 for facing it and looking closely, else what it does on arrival (Arrival). */
export function planGoToSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = petDraws(b, 'go-to');
  if (plan.status === Status.fresh) {
    if (plan.sp1 === null) {
      if (plan.sp2 === null) { gm.planFailure(); return; }
      plan.sp1 = plan.sp2;
    }
    plan.status = Status.running;
    [plan.screenLeft, plan.screenTop, plan.screenRight, plan.screenBottom] = b.screen();
  }
  if (plan.step === WALK) {
    b.resetLocomoteVariables0();
    if (plan.arrival === 1) {
      b.vm.headTrackAcuteness = 4;
      b.offBy = 32;
    }
    b.nearEnough = plan.howNear;
    b.waitsForNothing = 1;
    b.locomoteToSprite1(plan.p1);
  } else if (plan.step === THERE) leaveIfGone(b);
  else if (plan.step === ARRIVED) {
    if (!leaveIfGone(b)) {
      if (plan.arrival === Arrival.turnAside) { gm.setupGoToStep(plan, TURN_ASIDE); return; }
      if (plan.arrival === Arrival.dockBeside) { gm.setupGoToStep(plan, DOCK); return; }
    }
  } else if (DONE.includes(plan.step)) {
    b.handleRewarded(gm.activeGoalToken().sp1);
    gm.planSuccess();
    return;
  } else if (plan.step === TURN_ASIDE) b.bounceToRotation1(pick(chance, [64, -64])!);
  else if (plan.step === DOCK) {
    plan.goto = 0;
    b.resetDockingVariables0();
    b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
    const [left, top] = b.getSpriteLocation1(plan.sp1), x = left + chance.range(10, 20), y = top + chance.range(10, 20);
    if (b.isPointAboveHorizon1(x, y)) b.bounceToRotation1(normAngle(b.getSpriteRotation1(plan.sp1) + 128));
    else {
      b.dockSpot.place(x, y);
      b.ownBall = b.mapFromUBall(DOCKING_BALL);
      b.bounceDockToSprite2(b.dockSpot, -1);
    }
  }
  if (plan.plan !== Plan.GoToSprite) return;
  const phase = plan.step % 4;
  if ((b.amIHostChar() && b.notedToo && phase === 1 && windowChanged(b, plan)) || phase === 3) { gm.planFailure(); return; }
  if (phase === 2) {
    plan.status = Status.over;
    gm.updatePlan(plan);
  }
}

/** near: 0 or -1 for half its length. Never wished for, only given. */
export function goToSprite(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    const { pt } = goal;
    pt.plan = Plan.GoToSprite;
    pt.sp1 = goal.p1;
    pt.sp2 = goal.p2;
    pt.arrival = 1;
    pt.howNear = goal.near !== 0 && goal.near !== -1 ? goal.near : tdiv(b.reach, 2);
    pt.order3 = 1;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) b.gm.activeGoalToken().status = Status.over;
}

export const PLANS = { [Plan.GoToSprite]: planGoToSprite };
export const GOALS = { [Goal.GoToSprite]: goToSprite };
