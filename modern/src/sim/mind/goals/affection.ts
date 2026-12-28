// A pet wants to be stroked: it comes to the hand and rubs against it. A dog may sit down before it and ask for it instead,
// and a playful pet leaps up and hangs on to the hand.
import { Reset } from '../../body/script-player';
import { clamp } from '../../toys/geometry';
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { Act, Attr, Ball, Goal, Move, Plan, Species, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'affection');
const isDog = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.dog;
/** The hand has moved since the plan came to it. */
const handMoved = (b: Brain, plan: PlanToken): boolean => { const [x, y] = b.getSpriteLocation1(plan.sp2); return x !== plan.x || y !== plan.y; };
/** No more often than twice. */
const count = (plan: PlanToken): boolean => (plan.times = plan.times + 1) > 2;

// ---------------------------------------------------------------- it rubs against the hand

const Rub = {
  goThere: 0, there: 2,
  leanOn: 4, leaningOn: 5, noReach: 7,
  rub: 8, rubbing: 9, rubbed: 10,
  enjoy: 12, done: 16, handGone: 20, over: 22,
} as const;

export function planAffectionToCursor(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.times = 0;
  }
  switch (plan.step) {
    case Rub.goThere:
      plan.sp2 = b.cursorSprite;
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.locomoteToSprite1(plan.p2);
      break;
    case Rub.there: [plan.x, plan.y] = b.getSpriteLocation1(plan.sp2); break;
    case Rub.leanOn:
      plan.goto = Rub.goThere;
      b.lookForward();
      b.eyeTrackSprite1(plan.sp2);
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.nose);
      b.dockFacing = clamp(b.getSpriteRotation1(b.sprite), -64, 64);
      b.bounceDockToSprite2(plan.sp2, -1);
      break;
    case Rub.leaningOn: if (handMoved(b, plan)) { goTo(Rub.handGone); return; } break;
    case Rub.noReach: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Rub.leanOn); return;
    case Rub.rub:
      if (count(plan)) { goTo(Rub.enjoy); return; }
      b.lookForward();
      b.eyeTrackSprite1(plan.sp2);
      b.playUAction4(Move.rubAgainstHand, 0, plan.sp2, plan.sp2, true);
      break;
    case Rub.rubbing:
      if (!handMoved(b, plan)) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Rub.handGone);
      return;
    case Rub.rubbed: if (plan.stepTicks14 < 10 || dice(b).percent(50)) { goTo(Rub.rub); return; } break;
    case Rub.enjoy: b.playUAction4(Act.straighten, 0, plan.sp2, plan.sp2, true); break;
    case Rub.done: succeed(b); return;
    case Rub.handGone: b.playUAction4(Move.missHand, 0, plan.sp2, plan.sp2, true); break;
    case Rub.over: goTo(Rub.done); return;
  }
  if (plan.plan !== Plan.AffectionToCursor) return;
  if (plan.step % 4 === 1 && plan.ticks14 > 30) gm.planFailure(); else endStep(b, plan, Plan.AffectionToCursor);
}

// ---------------------------------------------------------------- a dog asks for it

const Ask = { goThere: 0, sitDown: 4, noRoom: 7, ask: 8, asking: 9, asked: 10, done: 12 } as const;

export function planWantAttention(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.times = 0;
  }
  switch (plan.step) {
    case Ask.goThere:
      plan.sp1 = b.cursorSprite;
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.locomoteToSprite1(plan.p1);
      break;
    case Ask.sitDown: {
      plan.goto = Ask.goThere;
      b.lookAtUser();
      b.resetDockingVariables0();
      b.ownBall = b.mapFromUBall(Ball.butt);
      const facing = b.getSpriteRotation1(b.sprite);
      b.dockFacing = -128 <= facing && facing <= 0 ? -64 : 64;
      b.bounceDockToSprite2(plan.sp1, -1);
      break;
    }
    case Ask.noRoom: goTo(Ask.ask); return;
    case Ask.ask:
      if (count(plan)) { goTo(Ask.done); return; }
      b.lookForward();
      b.playUAction4(Move.askForAttention, 0, plan.sp1, plan.sp1, true);
      break;
    case Ask.asking:
      if (b.getDistanceToSprite1(plan.sp1) <= b.reach) break;
      b.resetStack(Reset.AfterAction, 5);
      goTo(Ask.goThere);
      return;
    case Ask.asked: if (plan.stepTicks14 < 10 || dice(b).percent(50)) { goTo(Ask.ask); return; } break;
    case Ask.done: succeed(b); return;
  }
  endStep(b, plan, Plan.WantAttention);
}

// ---------------------------------------------------------------- it hangs on to something in the hand, or to the hand

const Hang = { goThere: 0, going: 1, creepUp: 4, creeping: 5, leap: 8, done: 12 } as const;

export function planSnagHangFromSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Hang.goThere:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach * 2;
      if (isDog(b)) b.offBy = 32;
      b.setsOff = dice(b).percent(50) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Hang.going:
    case Hang.creeping: if (!b.isSpriteBeingHeldByCursor1(plan.sp1)) { gm.planFailure(); return; } break;
    case Hang.creepUp:
      if (isDog(b)) { gm.setupGoToStep(plan, Hang.leap); return; }
      b.catStalkSprite1(plan.sp1);
      break;
    case Hang.leap:
      plan.goto = Hang.goThere;
      b.snagPounceOnSprite1(plan.sp1);
      break;
    case Hang.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SnagHangFromSprite) return;
  if (plan.step % 4 === 1 && b.isSpriteInContainer1(plan.sp1)) gm.planFailure(); else endStep(b, plan, Plan.SnagHangFromSprite);
}

export function affectionToCursor(b: Brain, goal: GoalToken): void {
  const chance = dice(b), { pt } = goal;
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  goal.givesWay = 1;
  if (chance.percent(b.mapTraitToRange(Trait.energy, 0, 25)) && chance.percent(b.mapTraitToRange(Trait.playfulness, 0, 25))) {
    pt.plan = Plan.SnagHangFromSprite;
    pt.byEnd = pt.keeps = 0;
    pt.sp1 = goal.sp1 = b.cursorSprite;
  } else pt.plan = isDog(b) && chance.percent(b.mapTraitToRange(Trait.finickiness, 0, 50)) ? Plan.WantAttention : Plan.AffectionToCursor;
}

export const PLANS = { [Plan.AffectionToCursor]: planAffectionToCursor, [Plan.WantAttention]: planWantAttention, [Plan.SnagHangFromSprite]: planSnagHangFromSprite };
export const GOALS = { [Goal.AffectionToCursor]: affectionToCursor };
