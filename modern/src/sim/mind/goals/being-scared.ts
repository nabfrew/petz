// A pet gets away from somebody or something: into a corner, behind the case, and a cat up a wall that can be climbed.
import { petDraws, pick, type Brain } from '../brain';
import { distance } from '../directions';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { isPet } from '../sprites';
import { AT_THE_BACK } from '../fidgets';
import { WalkFor } from '../walking';
import { ANY_WAY, Ball, Goal, Move, NO_THROW, Plan, Species, State, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'flee');
const isDog = (b: Brain): boolean => b.adjSpecies === Species.dog;
const isTooClose = (b: Brain, { sp1 }: PlanToken): boolean => b.getDistanceToSprite1(sp1) < 2 * b.reach;

/** Whom it runs from, and how: `yelps` for a dog's yelp at the start. */
function flee(b: Brain, plan: PlanToken, yelps: boolean): void {
  b.looksAtOnWay = plan.sp1;
  b.walkFor = WalkFor.hiding;
  b.says = yelps && isDog(b) ? Voice.yelp : Voice.whimper;
}
function yelpOnlyOnce(b: Brain, plan: PlanToken): void {
  if (plan.stepTicks14 <= 1 || b.says !== Voice.yelp) return;
  b.says = Voice.whimper;
  plan.yelps = 0;
}

// ---------------------------------------------------------------- into a corner

/** Steps, times four. It cowers for a moment or goes at once, and watches from the corner. */
const Away = { cower: 0, cowering: 1, run: 4, running: 5, watch: 8, watching: 9, watched: 10 } as const;

export function planRunAwayFromSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.getSpriteHoldingSprite1(plan.sp1) === b.sprite) b.detachSprites(NO_THROW, ANY_WAY);
  }
  switch (plan.step) {
    case Away.cower:
      plan.watchMove = isDog(b) ? Move.stand : pick(chance, [Move.crouch, Move.stretch, Move.stand])!;
      if (isTooClose(b, plan) || chance.percent(70)) { gm.setupGoToStep(plan, Away.run); return; }
      b.playUAction4(Move.sulk, 0, plan.sp1, plan.sp2, true);
      break;
    case Away.cowering:
      if (!isTooClose(b, plan)) break;
      b.resetStack(Reset.Blend, 5);
      gm.setupGoToStep(plan, Away.run);
      return;
    case Away.run: {
      b.resetLocomoteVariables0();
      const [x, y] = b.targetACornerToAvoidSprite(plan.sp1);
      flee(b, plan, plan.yelps !== 0);
      b.resetStack(Reset.AfterAction, 5);
      b.locomoteToPoint2(x, y);
      b.pushUAction(Move.shrinkBack);
      break;
    }
    case Away.running: yelpOnlyOnce(b, plan); break;
    case Away.watch:
      plan.yelps = 0;
      b.waitAndWatchSprite3(plan.sp1, plan.watchMove, 0);
      break;
    case Away.watching:
      if (!isTooClose(b, plan)) break;
      b.resetStack(Reset.AfterAction, 5);
      gm.setupGoToStep(plan, Away.cower);
      return;
    case Away.watched: gm.setupGoToStep(plan, Away.watch); return;
  }
  if (plan.plan !== Plan.RunAwayFromSprite) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(plan.sp1)) { succeed(b); return; }
    if (plan.ticks14 > 10 && !(isPet(plan.sp1) && b.activeGoalIdOf(plan.sp1) === Goal.ChaseSprite)) { succeed(b); return; }
  }
  endStep(b, plan, Plan.RunAwayFromSprite);
}

// ---------------------------------------------------------------- behind the case

const Hide = { go: 0, going: 1, stay: 4, staying: 5, stayed: 8 } as const;

export function planHideBehindSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.staysFor = chance.range(15, 30);
  }
  switch (plan.step) {
    case Hide.go:
      b.resetLocomoteVariables0();
      plan.watchMove = isDog(b) ? Move.stand : pick(chance, [Move.crouch, Move.idleCat, Move.stand])!;
      flee(b, plan, plan.yelps === 1);
      b.touching = 1;
      b.headsForCase = b.caseSprite();
      b.setZ(AT_THE_BACK);
      b.screenPart = 2;
      b.locomoteToSprite1(b.headsForCase);
      b.resetStack(Reset.Blend, 5);
      b.pushUAction(Move.shrinkBack);
      break;
    case Hide.going: yelpOnlyOnce(b, plan); break;
    case Hide.stay:
      plan.goto = 0;
      b.waitAndWatchSprite3(plan.sp1, plan.watchMove, 0);
      break;
    case Hide.staying:
      if (b.amIOverlappingWithSprite1(b.headsForCase)) break;
      gm.setupGoToStep(plan, Hide.go);
      return;
    case Hide.stayed:
      if (plan.ticks14 >= plan.staysFor) succeed(b); else gm.setupGoToStep(plan, Hide.stay);
      return;
  }
  if (plan.plan !== Plan.HideBehindSprite) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(plan.sp1)) { succeed(b); return; }
    // the other has gone behind there too
    if ((plan.sp1 === b.sprite ? b : brainOf(plan.sp1))?.depth === AT_THE_BACK) { gm.planFailure(); return; }
  }
  endStep(b, plan, Plan.HideBehindSprite);
}

// ---------------------------------------------------------------- a cat, up the wall

/** happened: it hangs up there; count: for so many movements. */
export function hangFromCeiling(b: Brain, begins: boolean, ends: boolean): void {
  const { vm } = b, chance = dice(b);
  if (begins) {
    b.happened = b.count = 0;
    b.resetStack(Reset.Blend, 5);
    b.setHeadTracking(0, b.about, 0, 2000, 0);
    vm.reverseHeadTrack = 1;
    b.eyes('sad');
    b.resetStack(Reset.AtOnce, 5);
    b.supressNextAutoTransition();
    const [x] = b.getSpriteLocation1(b.sprite), [, top] = b.screen();
    b.turnsTo = b.getSpriteRotation1(b.sprite) <= 0 ? -64 : 64;
    vm.pushScriptElements(Word.AlignFudgerSetup, Channel.Rotation, b.turnsTo, Word.End);
    vm.pushScriptElements(Word.AlignBallSetup, b.mapFromUBall(Ball.frontFoot), x, top, Word.End);
    b.pushUAction(Move.jumpToCeiling);
  }
  if (ends) {
    vm.reverseHeadTrack = 0;
    b.lookForward();
    return;
  }
  if (b.happened && b.about !== null && distance(b.getSpriteLocation1(b.about), b.getSpriteLocation1(b.sprite)) < b.reach) { b.setPlanStepStatus(Status.failed); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (!b.happened) {
    const [, y] = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.frontFoot)), below = y - b.screen()[1];
    if (below > 0) { const [dx, dy] = b.getDrawPoint(); b.alpoSetDrawPoint(dx, dy - below); }
  }
  b.happened = 1;
  if (++b.count > 3 && chance.percent(20)) { b.setPlanStepStatus(Status.succeeded); return; }
  if (chance.percent(30)) b.mapAndPlayPetSound(Voice.whimper);
  b.pushUAction(b.getSpriteRotation1(b.sprite) === 64 && chance.percent(20) ? Move.dangle : Move.hang);
  b.popScript();
}

const JUMP = 0, JUMPED = 4;
export function planJumpToCeiling(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === JUMP) {
    b.about = plan.sp1;
    b.resetStack(Reset.AfterAction, 5);
    b.newState(State.catJumpToCeiling);
  } else if (plan.step === JUMPED) { succeed(b); return; }
  endStep(b, plan, Plan.JumpToCeiling);
}

// ---------------------------------------------------------------- the goal

/** sp2, or else sp1: from whom. yelps: as `flee` says. */
export function runAwayFromSprite(b: Brain, goal: GoalToken): void {
  const { pt } = goal, chance = dice(b);
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (goal.sp1 === b.sprite) { goal.status = Status.over; return; }
    if (goal.sp2 !== null) { pt.sp1 = goal.p2; goal.sp1 = goal.sp2; }
    if (!isDog(b) && b.areaGetHasClimbableWalls() && b.sm.cur !== State.catJumpToCeiling && chance.percent(25)) { pt.plan = Plan.JumpToCeiling; return; }
    pt.yelps = goal.yelps;
    pt.plan = b.isShelfHere() && !b.amIOverlappingWithSprite1(b.caseSprite()) && chance.percent(25) ? Plan.HideBehindSprite : Plan.RunAwayFromSprite;
  } else if (goal.status === Status.succeeded) goal.status = Status.over;
  else if (goal.status === Status.failed) {
    if (b.isSpriteInContainer1(goal.sp1) || ++goal.tries > 3) goal.status = Status.over; else again(b);
  }
}

export const STATES = { [State.catJumpToCeiling]: hangFromCeiling };
export const PLANS = { [Plan.RunAwayFromSprite]: planRunAwayFromSprite, [Plan.HideBehindSprite]: planHideBehindSprite, [Plan.JumpToCeiling]: planJumpToCeiling };
export const GOALS = { [Goal.RunAwayFromSprite]: runAwayFromSprite };
