// A pet that comes out greets the player. And two pets in the Adoption Center show off at each other.
import { petDraws, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { Goal, Move, Plan } from '../words';

const COME = 0, GREET = 1;

export function greetUser(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    if (goal.stage === COME) {
      pt.plan = Plan.GoToSprite;
      pt.sp1 = b.cursorSprite;
      [pt.arrival, pt.howNear, pt.order3] = [0, b.reach, 1];
    } else if (goal.stage === GREET) {
      pt.plan = Plan.Metascript;
      [pt.move, pt.busy, pt.makesRoom] = [b.shl.fullGame ? Move.greet : Move.greetInSaver, 1, 1];
    }
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) {
    if (goal.stage < GREET) { goal.stage++; again(b); } else goal.status = Status.over;
  }
}

export function adoptionKitFaceoff(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.AdoptionKitFaceoff;
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

const Step = { goBeside: 0, goUpTo: 4, showOff: 8, showedOff: 10, done: 12 } as const;
const BESIDE = [200, 100] as const, ONCE_MORE = 75;

export function planAdoptionKitFaceoff(b: Brain, plan: PlanToken): void {
  const { sp2: them } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.times = 0;
  }
  switch (plan.step) {
    case Step.goBeside: {
      b.resetLocomoteVariables0();
      const [x, y] = b.getSpriteLocation1(them);
      b.offBy = 128;
      b.looksAtOnWay = them;
      b.locomoteToPoint2(x + BESIDE[0], y + BESIDE[1]);
      if (plan.plan === Plan.AdoptionKitFaceoff) b.lookAtSprite1(them);
      break;
    }
    case Step.goUpTo:
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.locomoteToSprite1(plan.p2);
      break;
    case Step.showOff: b.playUAction4(Move.faceOff, 0, them, them, true); break;
    case Step.showedOff: if (petDraws(b, 'faceoff').percent(ONCE_MORE)) { b.gm.setupGoToStep(plan, Step.showOff); return; } break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.AdoptionKitFaceoff);
}

export const PLANS = { [Plan.AdoptionKitFaceoff]: planAdoptionKitFaceoff };
export const GOALS = { [Goal.GreetUser]: greetUser, [Goal.AdoptionKitFaceoff]: adoptionKitFaceoff };
