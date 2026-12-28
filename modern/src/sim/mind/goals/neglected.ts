// A pet nobody looks after: it turns to the player and hangs its head; or it is lonely, howls, and is glad of anybody who comes, whom it follows.
import { tellGlobal } from '../../session/tips';
import { Reset } from '../../body/script-player';
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, overWithPlan, succeed } from '../plans';
import { Goal, Move, Need, Plan, Show } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'neglected');

const Reproach = { turn: 0, hangHead: 4, done: 8 } as const;
/** The banner has two texts for it. */
const BANNERS = [16, 17];

export function planActNeglected(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Reproach.turn:
      b.eyes('sad');
      if (Math.abs(b.getSpriteRotation1(b.sprite)) < 96) { gm.setupGoToStep(plan, Reproach.hangHead); return; }
      b.playUAction4(dice(b).percent(50) ? Move.turnBackSadly : Move.turnBackSadlyLeft, 0, plan.sp1, plan.sp1, true);
      break;
    case Reproach.hangHead:
      tellGlobal(b.pet.run, pick(dice(b), BANNERS)!);
      b.playUAction4(Move.puzzled, 0, plan.sp1, plan.sp1, true);
      break;
    case Reproach.done: succeed(b); return;
  }
  if (plan.step % 4 === 1 && b.getPetBiorhythm2(Need.neglect) < b.petzinfo.sulksAt) {
    b.resetStack(Reset.AfterAction, 5);
    succeed(b);
    return;
  }
  endStep(b, plan, Plan.ActNeglected);
}
export function actNeglected(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.ActNeglected;
    goal.pt.sp1 = goal.pt.sp2 = b.cursorSprite;
  } else overWithPlan(goal);
}

const Lonely = { turn: 0, notTurned: 3, howl: 4, howling: 5, howled: 6, isGlad: 8, done: 12 } as const;

/** sp1: who has come. attendsTo of the brain: the pet that was there when it began. */
export function planLonely(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step), hasCome = (who: PlanToken['sp1']): void => {
    plan.sp1 = who;
    b.resetStack(Reset.Blend, 5);
    goTo(Lonely.isGlad);
  };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.howls = 0;
    b.attendsTo = b.getOtherSuitablePet();
  }
  switch (plan.step) {
    case Lonely.turn: {
      const way = dice(b).range(-10, 10);
      if (Math.abs(way - b.getSpriteRotation1(b.sprite)) < 25) { goTo(Lonely.howl); return; }
      b.bounceToRotation1(way);
      b.lookForward();
      break;
    }
    case Lonely.notTurned: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Lonely.turn); return;
    case Lonely.howl:
      b.playUAction4(Show.fright, 0, plan.sp1, plan.sp2, true);
      b.eyes('sad');
      break;
    case Lonely.howling: {
      // the hand has been moved just now
      if ((b.pet.run.vars.cursorWiggles ?? 0) < 10) { hasCome(b.cursorSprite); return; }
      const other = b.attendsTo ? null : b.getOtherSuitablePet();
      if (other !== null) { hasCome(other); return; }
      break;
    }
    case Lonely.howled: {
      const times = plan.howls + 1;
      plan.howls = times;
      if (times < 3 || dice(b).percent(75)) goTo(Lonely.howl); else gm.planFailure();
      return;
    }
    case Lonely.isGlad:
      b.playUAction4(Move.thanks, 0, plan.sp1, plan.sp2, true);
      if (plan.sp1 === b.cursorSprite) b.lookAtUser();
      else if (plan.plan === Plan.Lonely) b.lookAtSprite1(plan.sp1);
      else return;
      b.eyes('normal');
      break;
    case Lonely.done:
      gm.activeGoalToken().sp1 = plan.sp1;
      succeed(b);
      return;
  }
  endStep(b, plan, Plan.Lonely);
}
const HOWL = 0, FOLLOW = 1;
export function lonely(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === HOWL) pt.plan = Plan.Lonely;
    else if (goal.stage === FOLLOW) Object.assign(pt, { plan: Plan.FollowSprite, near: b.reach, watchesWith: Move.thanks, tells: 0 });
  } else if (goal.status === Status.succeeded && goal.stage < FOLLOW) {
    goal.stage += 1;
    again(b);
  } else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.ActNeglected]: planActNeglected, [Plan.Lonely]: planLonely };
export const GOALS = { [Goal.ActNeglected]: actNeglected, [Goal.Lonely]: lonely };
