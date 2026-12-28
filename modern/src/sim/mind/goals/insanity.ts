// A pet goes mad for a while: it runs about, rolls away, runs into the case or out of the door.
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '../brain';
import { ahead } from '../directions';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { tdiv } from '../../math/petmath';
import { contains } from '../../toys/geometry';
import { GoalToken, NEXT_STEP, Status, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { dropToyFromCase } from '../walking';
import { Ball, Emotion, Goal, Move, Plan, Species, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'mad');

// ---------------------------------------------------------------- about the screen

/** Steps, times four. */
const Mad = { rave: 0, raved: 4, dash: 16, dashing: 17, skid: 20, dashOn: 24, dashOnce: 28, calmDown: 32 } as const;

function dashAcross(b: Brain): void {
  const [left, top, right, bottom] = b.screen(), chance = dice(b), y = top + tdiv(bottom - top, 2), x = left + tdiv(right - left, 2);
  const to = chance.range(y - 100, y + 100);
  b.locomoteToPoint2(chance.range(x - 100, x + 100), to);
}

/** calms: 1 only to calm down. */
export function planInsanity(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.dashesOn = 0;
    plan.status = Status.running;
    if (plan.calms === 1) { gm.setupGoToStep(plan, Mad.calmDown); return; }
    if (chance.percent(50)) { plan.dashesOn = 1; gm.setupGoToStep(plan, Mad.dash); return; }
  }
  const stopsAfter = (percent: number): void => { if (chance.percent(percent)) plan.dashesOn = 0; };
  switch (plan.step) {
    case Mad.rave: b.playUAction4(Move.rave, 0, plan.sp1, plan.sp2, true); break;
    case Mad.raved: succeed(b); return;
    case Mad.dash: stopsAfter(20); dashAcross(b); break;
    case Mad.dashing: if (plan.stepTicks14 > 7) { succeed(b); return; } break;
    case Mad.skid: b.playUAction4(Move.recoil, 0, plan.sp1, plan.sp2, true); break;
    case Mad.dashOn: stopsAfter(40); dashAcross(b); break;
    case Mad.dashOnce: plan.dashesOn = 0; dashAcross(b); break;
    case Mad.calmDown: b.playUAction4(Move.calmDown, 0, plan.sp1, plan.sp2, true); break;
  }
  if (plan.plan !== Plan.Insanity) return;
  const phase = plan.step % 4;
  if (phase === 3) gm.planFailure();
  if (phase !== 2) return;
  if (plan.step > Mad.dash && plan.dashesOn === 0 && plan.calms === 0) gm.setupGoToStep(plan, Mad.raved);
  else if (plan.step < Mad.dashOnce) { plan.status = NEXT_STEP; gm.updatePlan(plan); } else succeed(b);
}

// ---------------------------------------------------------------- into the case

const Case = { run: 56, running: 57, hit: 60, staggered: 62, done: 64 } as const;
/** So far inside the case its nose is when it hits. */
const INSIDE = 20;

export function planBounceOffShelf(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.isAfraid = b.getOverallEmotionValue(Emotion.afraid) > 50 ? 1 : 0;
    gm.setupGoToStep(plan, Case.run);
    return;
  }
  switch (plan.step) {
    case Case.run:
      if (!b.isShelfHere()) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      b.looksAround = 0;
      b.noFasterThan = -1;
      b.runs = 1;
      b.says = b.adjSpecies === Species.dog ? Voice.whine : Voice.cry;
      b.locomoteToSprite1(b.caseSprite());
      b.eyes('closed');
      break;
    case Case.running: {
      const [left, top, right, bottom] = b.spriteRect(b.caseSprite()), nose = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.nose));
      if (contains([left + INSIDE, top + INSIDE, right - INSIDE, bottom - INSIDE], nose) && Math.abs(b.getSpriteRotation1(b.sprite)) > 75) {
        gm.setupGoToStep(plan, Case.hit);
        return;
      }
      if (plan.stepTicks14 > 5) { gm.planFailure(); return; }
      break;
    }
    case Case.hit: {
      const facing = b.getSpriteRotation1(b.sprite);
      b.caseSetVelocity(...ahead([0, 0], facing, 25, fixesOf(b.pet.run)));
      b.casePlaySound(chance.int(7) + 5);
      if (gm.activeGoalToken().goal === Goal.Insanity && !b.isShelfMinimized()) dropToyFromCase(b);
      b.resetStack(Reset.AtOnce, 5);
      b.supressNextAutoTransition();
      if (facing !== 0 && Math.abs(facing) < 75) b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(facing > 0 ? chance.range(90, 100) : chance.range(-100, -90));
      b.playUAction4(Move.bump, 0, plan.sp1, plan.sp2, true);
      break;
    }
    case Case.staggered: if (chance.percent(80)) { gm.setupGoToStep(plan, Case.run); return; } break;
    case Case.done: succeed(b); return;
  }
  endStep(b, plan, Plan.BounceOffShelf);
}

// ---------------------------------------------------------------- the goal

const RAVING = 0, CALMING_DOWN = 1;

/** Then it stands still for a moment. */
function comeToItself(b: Brain, goal: GoalToken): void {
  b.gm.activeGoalToken().status = Status.over;
  b.gm.addGoal(new GoalToken(Goal.Pause, goal.priority));
  b.gm.updateGoals();
}

function choosePlan(b: Brain): number {
  const chance = dice(b);
  if (chance.percent(5) && !b.amIHostChar()) return Plan.EnterPetDoor;
  if (b.shl.place && (b.adjSpecies !== Species.cat || chance.percent(20))) return Plan.BounceOffShelf;
  return chance.percent(35) ? Plan.PotatoBug : Plan.Insanity;
}

export function insanity(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === RAVING || goal.stage === CALMING_DOWN) {
      pt.plan = goal.stage === CALMING_DOWN ? Plan.Insanity : choosePlan(b);
      if (pt.plan === Plan.Insanity) [pt.order, pt.order2, pt.calms] = [goal.order, goal.order2, goal.stage];
      goal.order = goal.order2 = goal.order3 = -1;
      return;
    }
  }
  if (goal.status === Status.failed) comeToItself(b, goal);
  else if (goal.status === Status.fresh || goal.status === Status.succeeded) {
    if (goal.stage < CALMING_DOWN) { goal.stage++; again(b); } else comeToItself(b, goal);
  }
}

export const PLANS = { [Plan.Insanity]: planInsanity, [Plan.BounceOffShelf]: planBounceOffShelf };
export const GOALS = { [Goal.Insanity]: insanity };
