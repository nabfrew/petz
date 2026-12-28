// A clever cat and a piece of cheese: it lays the cheese before a mouse hole and lies in wait beside it. If the holes are covered it only scratches there.
import { fixesOf } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { tdiv } from '../../math/petmath';
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed, takeHoldOf } from '../plans';
import { lairList, type Point, type Thing } from '../sprites';
import { Doing } from '../../mice/mouse-mind';
import { WalkFor } from '../walking';
import { Goal, Move, Need, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'lures');

/** Chooses one of the mouse holes; dockSpot is before it. */
function chooseHole(b: Brain): boolean {
  const { run } = b.pet, holes = lairList(run);
  if (b.shl.screenSaver || !holes.length) return false;
  const [l, t, r, m] = pick(dice(b), holes)!.rect, [left, top, right, bottom] = run.playpen;
  const x = tdiv(l + r, 2), y = b.areaHorizonAt(x, tdiv(t + m, 2)) + 1;
  if (x < left || x >= right || y < top || y >= bottom) return false;
  b.dockSpot.place(x, y);
  return true;
}
/** Where it lies in wait for what comes out there: at the side where there is room. */
function placeBesideHole(b: Brain): Point | null {
  const [x, y] = b.drawPoint(b.dockSpot), [left, , right] = b.pet.run.playpen, far = b.reach * 3, isRoomLeft = x - left > far, isRoomRight = right - x > far;
  if (!isRoomLeft && !isRoomRight) return null;
  const aside = isRoomLeft && isRoomRight ? pick(dice(b), [far, -far])! : isRoomLeft ? -far : far;
  return [x + aside, y + 50];
}
/** A mouse has come out of its hole; `atAll`: not if it only peeps out. */
const isMouseOut = (b: Brain, atAll: boolean): boolean => b.miceInArea().some((mouse) => { const doing = b.spriteState(mouse); return doing !== Doing.waits && !(atAll && doing === Doing.peeks); });

const Step = {
  sniff: 0, sniffed: 2, goBeside: 4, goingBeside: 5, showBait: 8, showing: 9, toHole: 12, layingThere: 13, layDown: 16, stepBack: 20, steppedBack: 22,
  lieInWait: 24, waiting: 25, waited: 26, seesIt: 28, sawIt: 30, done: 32, toCovered: 56, scratch: 60, giveUp: 64,
} as const;

/** withBait: 0 only to sniff at a hole, 1 with the bait (sp1). x, y: where it waits. x2, y2: before the hole. */
export function planLureMouse(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: bait } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step), hasBait = (): boolean => b.getSpriteHoldingSprite1(bait) === b.sprite;
  const play = (move: number, about: Thing = bait): void => { plan.goto = 0; b.playUAction4(move, 0, about, plan.sp2, true); };
  const beforeHole = (): void => { b.dockSpot.place(plan.x2, plan.y2); };
  const setOffToHole = (): void => {
    plan.goto = 0;
    beforeHole();
    b.resetLocomoteVariables0();
    b.looksAround = 0;
    b.offBy = 64;
  };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.withBait === 1) { goTo(Step.goBeside); return; }
  }
  switch (plan.step) {
    case Step.sniff:
      if (!chooseHole(b)) { gm.planFailure(); return; }
      b.playUAction4(Move.sniffAtHole, 0, bait, b.dockSpot, true);
      break;
    case Step.sniffed:
    case Step.done: succeed(b); return;
    case Step.goBeside: {
      if (b.shl.coversHoles) { goTo(Step.toCovered); return; }
      // (the original took the place before it chose the hole: beside the one of the time before)
      const isFixed = isOn(fixesOf(b.pet.run), 'OB-391');
      if (isFixed && !chooseHole(b)) { gm.planFailure(); return; }
      const place = placeBesideHole(b);
      if (place === null) { gm.planFailure(); return; }
      [plan.x, plan.y] = place;
      if (!isFixed && !chooseHole(b)) { gm.planFailure(); return; }
      const hole = b.drawPoint(b.dockSpot);
      [plan.x2, plan.y2] = hole;
      b.resetLocomoteVariables0();
      b.looksAtOnWay = b.dockSpot;
      b.looksAround = 0;
      [b.facesFrom, b.facesTo] = place[0] < hole[0] ? [-96, -32] : [32, 96];
      b.locomoteToPoint2(...place);
      b.eyes('mean');
      break;
    }
    case Step.goingBeside:
    case Step.showing:
    case Step.layingThere: if (!hasBait()) { gm.planFailure(); return; } break;
    case Step.showBait: play(Move.showBait); break;
    case Step.toHole:
      setOffToHole();
      b.walkFor = WalkFor.hunting;
      b.nearEnough = tdiv(b.reach, 3);
      b.locomoteToSprite1(b.dockSpot);
      break;
    case Step.layDown:
      plan.goto = 0;
      plan.stepsBack = 0;
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.stepBack: play(Move.slink); break;
    case Step.steppedBack: {
      const [left, , right] = b.getSpriteDrawRect1(b.sprite), x = plan.x, isBack = x < b.drawPoint(b.dockSpot)[0] ? left <= x : right >= x;
      if (isBack) break;
      const steps = plan.stepsBack + 1;
      plan.stepsBack = steps;
      if (steps < 4) { goTo(Step.stepBack); return; }
      break;
    }
    case Step.lieInWait: play(Move.lieInWait); break;
    case Step.waiting:
    case Step.waited:
      if (plan.step === Step.waiting && isMouseOut(b, false)) goTo(Step.seesIt);
      // the hungrier, the longer
      else if (plan.stepTicks14 >= b.mapBiorhythmToRange(Need.fullness, 45, 15)) gm.planFailure();
      else goTo(Step.lieInWait);
      return;
    case Step.seesIt: play(Move.stretch); break;
    case Step.sawIt: goTo(Step.seesIt); return;
    case Step.toCovered:
      setOffToHole();
      b.locomoteToSprite1(b.dockSpot);
      break;
    case Step.scratch: play(Move.scratchAtHole, b.dockSpot); break;
    case Step.giveUp: gm.planFailure(); return;
  }
  if (plan.plan === Plan.LureMouse && plan.step % 4 === 1) {
    beforeHole();
    if (isMouseOut(b, true)) { succeed(b); return; }
  }
  endStep(b, plan, Plan.LureMouse);
}

const SNIFF = 0, GET_IT_OUT = 1, TAKE_IT = 2, LAY_IT = 3;
export function lureMouse(b: Brain, goal: GoalToken): void {
  const { pt, sp1: bait } = goal;
  goal.listens = 1;
  if (goal.status === Status.failed || (goal.status === Status.succeeded && goal.stage >= LAY_IT)) goal.status = Status.over;
  else if (goal.status === Status.succeeded) {
    if (goal.stage === SNIFF) goal.stage = GET_IT_OUT;
    goal.status = Status.fresh;
    b.gm.updateGoals();
  } else if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(bait)) { goal.status = Status.over; return; }
    if (goal.stage >= GET_IT_OUT) goal.stage = b.isSpriteInContainer1(bait) ? GET_IT_OUT : b.hangsFrom === bait ? LAY_IT : TAKE_IT;
    if (goal.stage === GET_IT_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE_IT) takeHoldOf(b, pt, bait);
    else {
      pt.plan = Plan.LureMouse;
      pt.withBait = goal.stage === LAY_IT ? 1 : 0;
    }
  }
}

export const STATES = {};
export const PLANS = { [Plan.LureMouse]: planLureMouse };
export const GOALS = { [Goal.LureMouse]: lureMouse };
