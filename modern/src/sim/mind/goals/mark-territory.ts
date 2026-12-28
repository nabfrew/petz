// A pet marks what is its own: where another has done so, or else anywhere. It sniffs about there for a while first.
import { petDraws, type Brain } from '../brain';
import { tdiv } from '../../math/petmath';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import type { Point } from '../sprites';
import { mark, strongestMark } from '../territory';
import { WalkFor } from '../walking';
import { Goal, Move, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'marks');
const Step = { goThere: 0, sniffAbout: 4, sniffing: 5, mark: 8, done: 12 } as const;
const FROM_EDGE = 100;

function somewhere(b: Brain): Point {
  const [left, top, right, bottom] = b.screen(), w = right - left, h = bottom - top;
  if (w < 2 * FROM_EDGE || h < 2 * FROM_EDGE) return [left + tdiv(w, 2), top + tdiv(h, 2)];
  return [dice(b).range(FROM_EDGE, w - FROM_EDGE), dice(b).range(FROM_EDGE, h - FROM_EDGE)];
}

export function planMarkTerritory(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    [plan.x2, plan.y2] = strongestMark(b) ?? somewhere(b);
  }
  const x = plan.x2, y = plan.y2;
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.walkFor = WalkFor.marking;
      b.looksAround = 0;
      b.setsOff = dice(b).percent(25) ? 1 : 0;
      b.lookForward();
      b.locomoteToPoint2(x, y);
      break;
    case Step.sniffAbout:
      plan.ticks = 0;
      plan.sniffsFor = dice(b).range(1, 10);
      b.resetLocomoteVariables0();
      b.walkFor = WalkFor.marking;
      b.looksAround = 0;
      b.noFasterThan = -1;                                        // it never is slow enough to be there: it goes round and round
      b.locomoteToPoint2(x, y);
      break;
    case Step.sniffing: if (plan.ticks14 >= plan.sniffsFor) { b.gm.setupGoToStep(plan, Step.mark); return; } break;
    case Step.mark:
      mark(b, b.getSpriteLocation1(b.sprite), 100);
      b.playUAction4(Move.mark, 1, plan.sp1, plan.sp2, true);
      break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.MarkTerritory);
}

export function markTerritory(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.MarkTerritory; else overWithPlan(goal);
}

export const PLANS = { [Plan.MarkTerritory]: planMarkTerritory };
export const GOALS = { [Goal.MarkTerritory]: markTerritory };
