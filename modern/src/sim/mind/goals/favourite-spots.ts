// What a pet does in parts of a scene that are good for it (Region): basks in the sun, rolls on the ground, runs to and fro, watches the clouds.
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import type { Rect } from '../sprites';
import { tdiv } from '../../math/petmath';
import { Goal, Move, Plan, Region } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'spots');

/** It goes there, does one thing after the other and is done. `goThere` answers whether there is such a place. */
function goAndDo(b: Brain, plan: PlanToken, which: number, goThere: () => boolean, ...moves: number[]): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  const { step } = plan;
  if (step === 0) { if (!goThere()) { b.gm.planFailure(); return; } }
  else if (step === 4 * moves.length + 4) { succeed(b); return; }
  else if (step % 4 === 0 && step <= 4 * moves.length) {
    plan.goto = 0;
    if (which === Plan.WatchClouds) b.lookForward();
    b.playUAction4(moves[step / 4 - 1]!, 0, plan.sp1, plan.sp2, true);
  }
  endStep(b, plan, which);
}
function walkInto(b: Brain, plan: PlanToken, region: number, facesUs: boolean): boolean {
  const spot = b.pickAreaRegionRect(region), chance = dice(b);
  if (spot === null) return false;
  const x = chance.range(spot[0], spot[2]), y = chance.range(spot[1], spot[3]);
  [plan.x, plan.y] = [x, y];
  b.resetLocomoteVariables0();
  if (facesUs) [b.facesFrom, b.facesTo] = [-64, 64];
  b.locomoteToPoint2(x, y);
  return true;
}

export const planRollOnGround = (b: Brain, plan: PlanToken): void => goAndDo(b, plan, Plan.RollOnGround, () => walkInto(b, plan, Region.roll, false), Move.rollAbout);
export const planSunYourself = (b: Brain, plan: PlanToken): void => goAndDo(b, plan, Plan.SunYourself, () => walkInto(b, plan, Region.sun, true), Move.stand, Move.bask);

/** Below the horizon, near the middle, with its back to us. */
export const planWatchClouds = (b: Brain, plan: PlanToken): void => goAndDo(b, plan, Plan.WatchClouds, () => {
  if (!b.getAdjRegion(Region.clouds).length) return false;
  b.resetLocomoteVariables0();
  [b.facesFrom, b.facesTo] = [100, -100];
  const [left, , right] = b.screen(), x = dice(b).range(-200, 200) + tdiv(right - left, 2) + left, y = b.areaHorizonAt(x, plan.y) + 30;
  [plan.x, plan.y] = [x, y];
  b.locomoteToPoint2(x, y);
  return true;
}, Move.watchClouds);

const Run = { choose: 0, across: 4, isAcross: 6, done: 8 } as const;
/** region: the place. x: the side it runs to; at least for fifteen fourteens of frames, then as long as it likes. */
export function planRunAround(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === Run.choose) {
    if (b.pickAreaRegionRect(Region.runAround) === null) { gm.planFailure(); return; }
    plan.x = pick(dice(b), [b.region[0]!, b.region[2]!])!;
    gm.setupGoToStep(plan, Run.across);
    return;
  }
  if (plan.step === Run.across) {
    const [left, top, right, bottom] = b.region as Rect;
    plan.goto = 0;
    b.resetLocomoteVariables0();
    Object.assign(b, { runs: 1, nearEnough: b.reach * 2, screenPart: 2 });
    const x = plan.x === left ? right : left, y = pick(dice(b), [top, bottom])!;
    [plan.x, plan.y] = [x, y];
    b.locomoteToPoint2(x, y);
  } else if (plan.step === Run.isAcross) {
    if (plan.ticks14 < 15 || dice(b).percent(50)) { gm.setupGoToStep(plan, Run.across); return; }
  } else if (plan.step === Run.done) { succeed(b); return; }
  endStep(b, plan, Plan.RunAround);
}

const goalOf = (plan: number) => (_b: Brain, goal: GoalToken): void => {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = plan;
  } else overWithPlan(goal);
};

export const METHODS = {
  /** One of the places of that kind in the scene, by chance. */
  pickAreaRegionRect(region: number): Rect | null {
    const all = this.getAdjRegion(region);
    return all.length ? (this.region = [...all[dice(this).int(all.length)]!]) as Rect : null;
  },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = {};
export const PLANS = { [Plan.RollOnGround]: planRollOnGround, [Plan.SunYourself]: planSunYourself, [Plan.WatchClouds]: planWatchClouds, [Plan.RunAround]: planRunAround };
export const GOALS = {
  [Goal.RollOnGround]: goalOf(Plan.RollOnGround), [Goal.SunYourself]: goalOf(Plan.SunYourself), [Goal.WatchClouds]: goalOf(Plan.WatchClouds), [Goal.RunAround]: goalOf(Plan.RunAround),
};
