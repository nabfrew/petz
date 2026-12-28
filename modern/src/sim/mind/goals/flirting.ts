// Two pets in love: they bat their eyes at each other, one lets itself be chased, they walk in circles together, look at
// each other. One of the two has the idea and gives the other the same goal, or the other half of it.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, pick, type Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { tdiv } from '../../math/petmath';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { Goal, Move, Plan, Voice } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'flirt');

/** Whose idea it was (part in all of these). */
const Part = { joins: 0, starts: 1 } as const;
const hasEnded = (goal: GoalToken): boolean => goal.status === Status.succeeded || goal.status === Status.failed;

// ---------------------------------------------------------------- the two of them

/** What the other does at present. */
const theirs = (b: Brain, plan: PlanToken): GoalToken | null => b.getActiveGoalOf(plan.sp2);
const doesThisToo = (b: Brain, plan: PlanToken): boolean => theirs(b, plan)?.pt.plan === plan.plan;

/** The other is to join in. `aboutMe`: the goal has this pet for both of its sprites, not only for the second. */
function askThem(b: Brain, plan: PlanToken, goal: number, aboutMe: boolean, howLong = 0): void {
  b.addGoalTo(plan.sp2, new GoalToken(goal, b.gm.activeGoalToken().priority, aboutMe ? b.sprite : null, b.sprite, Part.joins, howLong, 0));
}

/** When both have had the same idea, this one takes the other part. */
export function takeOtherPart(b: Brain, goal: GoalToken, part: 'order' | 'order2' = 'order'): void {
  const their = b.getActiveGoalOf(goal.sp2);
  if (their?.goal === goal.goal && their[part] === goal[part]) goal[part] = their[part] === Part.joins ? Part.starts : Part.joins;
}

// ---------------------------------------------------------------- batting eyes

/** Face to face, or from where they are; `starts`: it was this one's idea. */
export function battEyes(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    pt.plan = Plan.BattEyes;
    takeOtherPart(b, goal, 'order2');
    [pt.together, pt.starts, pt.order3] = [goal.together, goal.starts, goal.order3];
  } else if (hasEnded(goal)) goal.status = Status.over;
}

const Bat = { goThere: 0, makeRoom: 4, hasRoom: 6, bat: 8, batAgain: 12, done: 16, expect: 20, expecting: 21, waitTurn: 24, waiting: 25, waited: 26 } as const;

/** together: 1 for both, else it does it alone; starts: whose idea it was (Part). */
export function planBattEyes(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan, together = plan.together === 1, starts = together && plan.starts === Part.starts;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (starts) b.addGoalTo(them, new GoalToken(Goal.BattEyes, gm.activeGoalToken().priority, null, b.sprite, 1, Part.joins, 0));
    plan.step = together && !starts ? Bat.waitTurn : Bat.goThere;
  }
  switch (plan.step) {
    case Bat.goThere:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.looksAround = 0;
      b.setsOff = 0;
      b.nearEnough = b.reach * 2;
      b.says = Voice.tender;
      b.locomoteToSprite1(plan.p2);
      break;
    case Bat.makeRoom: b.gimmeSpace0(); break;
    case Bat.hasRoom: gm.setupGoToStep(plan, starts ? Bat.expect : Bat.bat); return;
    case Bat.bat: case Bat.batAgain:
      b.lookAtSprite1(them);
      b.playUAction4(Move.batEyes, 0, plan.sp1, them, true);
      break;
    case Bat.done:
      if (starts) b.resetStackOf(them, Reset.AfterAction, 5);
      succeed(b);
      return;
    case Bat.expect:
      plan.goto = 0;
      b.waitAndWatchSprite3(them, Move.linger, 1);
      break;
    case Bat.expecting:
      if (doesThisToo(b, plan)) { gm.setupGoToStep(plan, Bat.bat); return; }
      if (plan.stepTicks14 > 8) { gm.setupGoToStep(plan, Bat.done); return; }
      break;
    case Bat.waitTurn:
      plan.goto = Bat.waitTurn;
      b.waitAndWatchSprite3(them, Move.linger, 1);
      break;
    case Bat.waiting:
      if (doesThisToo(b, plan) && theirs(b, plan)!.pt.step >= Bat.bat) { gm.setupGoToStep(plan, Bat.bat); return; }
      if (plan.stepTicks14 > 10) { gm.setupGoToStep(plan, Bat.done); return; }
      break;
    case Bat.waited: gm.setupGoToStep(plan, Bat.waitTurn); return;
  }
  if (plan.plan !== Plan.BattEyes) return;
  if (plan.step % 4 === 1 && together && !doesThisToo(b, plan)) {
    b.resetStackOf(them, Reset.AfterAction, 5);
    gm.planFailure();
    return;
  }
  endStep(b, plan, Plan.BattEyes);
}

// ---------------------------------------------------------------- one runs away, the other after it

function inTwoParts(plan: number, matters: 0 | 1) {
  return (b: Brain, goal: GoalToken): void => {
    goal.listens = 1;
    if (goal.status === Status.fresh) {
      goal.givesWay = matters;
      goal.pt.plan = plan;
      takeOtherPart(b, goal);
      goal.pt.part = goal.part;
    } else if (hasEnded(goal)) goal.status = Status.over;
  };
}
export const chaseFlirt = inTwoParts(Plan.ChaseFlirt, 0);
export const runAwayFlirt = inTwoParts(Plan.RunAwayFlirt, 1);

const Chase = { makeRoom: 0, flirt: 4, bat: 8, batting: 9, batted: 10, follow: 12, ask: 16, asking: 17, asked: 18, done: 20 } as const;

export function planChaseFlirt(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan;
  if (plan.status === Status.fresh) plan.status = Status.running;
  const runs = (): GoalToken | null => { const its = theirs(b, plan); return its?.goal === Goal.RunAwayFlirt ? its : null; };
  switch (plan.step) {
    case Chase.makeRoom: b.gimmeSpace0(); break;
    case Chase.flirt:
      b.lookAtSprite1(them);
      b.playUAction4(Move.flirt, 0, plan.sp1, them, true);
      break;
    case Chase.bat: b.playUAction4(Move.batEyes, 0, plan.sp1, them, true); break;
    case Chase.batting: case Chase.asking:
      // the other is off, for the first or the second time
      if ((runs()?.pt.step ?? -1) >= (plan.step === Chase.batting ? Flee.run : Flee.runAgain)) {
        b.resetStack(Reset.Blend, 5);
        gm.setupGoToStep(plan, Chase.follow);
        return;
      }
      break;
    case Chase.batted: gm.setupGoToStep(plan, Chase.bat); return;
    case Chase.follow:
      b.resetLocomoteVariables0();
      b.looksAtOnWay = them;
      b.offBy = 32;
      b.atLeastAStep = 1;
      b.says = pick(dice(b), [Voice.chat, Voice.sigh, Voice.purr])!;
      b.locomoteToSprite1(plan.p2);
      b.pushUAction(Move.strut);
      break;
    case Chase.ask:
      b.lookAtSprite1(them);
      b.playUAction4(Move.follow, 0, plan.sp1, them, true);
      break;
    case Chase.asked: gm.setupGoToStep(plan, runs() ? Chase.ask : Chase.done); return;
    case Chase.done: succeed(b); return;
  }
  if (plan.plan !== Plan.ChaseFlirt) return;
  if (plan.step % 4 === 1 && theirs(b, plan)?.pt.plan !== Plan.RunAwayFlirt) { gm.planFailure(); return; }
  endStep(b, plan, Plan.ChaseFlirt);
}

const Flee = {
  flirt: 0, goThere: 4, going: 5, makeRoom: 8, playCoy: 12, playedCoy: 14, run: 16, runOn: 20, ranOn: 22, comeBack: 24, lookBack: 28, runAgain: 32, runMore: 36, ranMore: 38,
  lastLook: 40, done: 44,
} as const;
const RUNS = 2;

/** To the corner that is farthest from the other. */
function runFromThem(b: Brain, plan: PlanToken, getReady: () => void): void {
  b.resetLocomoteVariables0();
  const corner = b.targetACornerToAvoidSprite(plan.sp2);
  b.looksAtOnWay = plan.sp2;
  b.atLeastAStep = 1;
  b.says = Voice.purr;
  getReady();
  b.locomoteToPoint2(...corner);
}

/** runs: how often it has run on. */
export function planRunAwayFlirt(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.runs = 0;
    if (plan.part === Part.starts) askThem(b, plan, Goal.ChaseFlirt, true);
  }
  const isChased = (): boolean => theirs(b, plan)?.goal === Goal.ChaseFlirt;
  const hasBreathFor = (percent: number): boolean => plan.runs <= RUNS && dice(b).percent(percent);
  switch (plan.step) {
    case Flee.flirt: case Flee.lastLook:
      if (plan.step === Flee.flirt) b.eyes('pleased');
      b.playUAction4(Move.flirt, 0, plan.sp1, them, true);
      break;
    case Flee.goThere:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach * 3;
      b.looksAtOnWay = them;
      b.offBy = 32;
      b.says = Voice.tender;
      b.locomoteToSprite1(plan.p2);
      break;
    case Flee.going: if (plan.stepTicks14 > 5) { gm.setupGoToStep(plan, Flee.makeRoom); return; } break;
    case Flee.makeRoom: b.gimmeSpace0(); break;
    case Flee.playCoy:
      b.lookAtSprite1(them);
      b.playUAction4(Move.playCoy, 0, plan.sp1, them, true);
      break;
    case Flee.playedCoy: gm.setupGoToStep(plan, isChased() ? Flee.run : Flee.playCoy); return;
    case Flee.run: runFromThem(b, plan, () => { plan.runs = 0; }); break;
    case Flee.runOn: runFromThem(b, plan, () => {}); break;
    case Flee.ranOn: if (hasBreathFor(40)) { gm.setupGoToStep(plan, Flee.runOn); return; } break;
    case Flee.comeBack: {
      const [isAway, to] = b.getOnscreenIfNeeded();
      if (!isAway) { gm.setupGoToStep(plan, Flee.lookBack); return; }
      b.resetLocomoteVariables0();
      b.locomoteToPoint2(...to!);
      break;
    }
    case Flee.lookBack:
      b.lookAtSprite1(them);
      b.playUAction4(Move.flirt, 0, plan.sp1, them, true);
      break;
    case Flee.runAgain: runFromThem(b, plan, () => b.resetStack(Reset.AfterAction, 5)); break;
    case Flee.runMore: runFromThem(b, plan, () => { b.resetStack(Reset.AfterAction, 5); plan.runs = plan.runs + 1; }); break;
    case Flee.ranMore: if (hasBreathFor(25)) { gm.setupGoToStep(plan, Flee.runAgain); return; } break;
    case Flee.done: succeed(b); return;
  }
  if (plan.plan !== Plan.RunAwayFlirt) return;
  if (plan.step % 4 === 1 && plan.ticks14 > 10 && !isChased()) { succeed(b); return; }
  endStep(b, plan, Plan.RunAwayFlirt);
}

// ---------------------------------------------------------------- looking at the other

export function lookAtLover(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  takeOtherPart(b, goal);
  goal.pt.part = goal.part;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.LookAtLover;
  } else if (hasEnded(goal)) goal.status = Status.over;
}

const Look = { look: 0, done: 4, expect: 8, expecting: 9, enough: 12 } as const;

export function planLookAtLover(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === Part.starts) {
      askThem(b, plan, Goal.LookAtLover, true);
      gm.setupGoToStep(plan, Look.expect);
      return;
    }
  }
  switch (plan.step) {
    case Look.look:
      b.lookAtSprite1(them);
      // OB-28: the original gives the other for both of the sprites that the movement is about
      b.playUAction4(Move.flirt, 0, isOn(fixesOf(b.pet.run), 'OB-28') ? plan.sp1 : them, them, true);
      break;
    case Look.done: case Look.enough: succeed(b); return;
    case Look.expect:
      plan.goto = 0;
      b.waitAndWatchSprite3(them, pick(dice(b), [Move.linger, Move.stand])!, 1);
      break;
    case Look.expecting:
      if (doesThisToo(b, plan)) { gm.setupGoToStep(plan, Look.look); return; }
      if (plan.stepTicks14 > 4) { gm.setupGoToStep(plan, Look.enough); return; }
      break;
  }
  endStep(b, plan, Plan.LookAtLover);
}

// ---------------------------------------------------------------- in circles

/** For so long, in fourteens of frames, at a time. */
const ROUND = [8, 12] as const;

export function circleTogether(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    b.eyes('pleased');
    goal.givesWay = 0;
    pt.plan = Plan.CircleTogether;
    pt.part = goal.part;
    pt.roundLength = goal.roundLength === -1 ? dice(b).range(...ROUND) : goal.roundLength;
    pt.order3 = goal.order3;
    pt.rounds = 0;
  } else if (hasEnded(goal)) goal.status = Status.over;
}

const Circle = { walk: 0, walking: 1, bat: 4, batted: 6 } as const;
const ROUNDS = 3;

/** roundLength: in fourteens of frames; rounds: how many it has made. */
export function planCircleTogether(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp2: them } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.part === Part.starts) askThem(b, plan, Goal.CircleTogether, true, plan.roundLength);
  }
  switch (plan.step) {
    case Circle.walk:
      plan.goto = 0;
      b.resetLocomoteVariables0();
      // (the original means to have it chat or sigh now and then, and forgets it again at once: OB-27)
      b.offBy = 32;
      b.looksAtOnWay = them;
      b.noFasterThan = -1;
      b.nearEnough = tdiv(b.reach, 2);
      plan.rounds = plan.rounds + 1;
      b.says = Voice.tender;
      b.locomoteToSprite1(plan.p2);
      break;
    case Circle.walking: if (plan.stepTicks14 >= plan.roundLength) { gm.setupGoToStep(plan, Circle.bat); return; } break;
    case Circle.bat:
      plan.goto = Circle.bat;
      b.lookAtSprite1(them);
      b.playUAction4(Move.batEyes, 0, plan.sp1, them, true);
      break;
    case Circle.batted: {
      const rounds = plan.rounds;
      if (rounds < ROUNDS && dice(b).percent((ROUNDS + 1 - rounds) * 20)) gm.setupGoToStep(plan, Circle.walk); else succeed(b);
      return;
    }
  }
  if (plan.plan !== Plan.CircleTogether) return;
  if (plan.step % 4 === 1 && !doesThisToo(b, plan)) { succeed(b); return; }
  endStep(b, plan, Plan.CircleTogether);
}

// ---------------------------------------------------------------- face to face

export function loveEyes(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  b.standardFaceToFaceGoalLogic(goal, ...Move.loveEyes, 20);
}
export function lickNoses(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  b.standardFaceToFaceGoalLogic(goal, ...Move.lickNoses, 0);
}

export const PLANS = {
  [Plan.BattEyes]: planBattEyes, [Plan.ChaseFlirt]: planChaseFlirt, [Plan.RunAwayFlirt]: planRunAwayFlirt, [Plan.LookAtLover]: planLookAtLover, [Plan.CircleTogether]: planCircleTogether,
};
export const GOALS = {
  [Goal.BattEyes]: battEyes, [Goal.ChaseFlirt]: chaseFlirt, [Goal.RunAwayFlirt]: runAwayFlirt, [Goal.LookAtLover]: lookAtLover, [Goal.CircleTogether]: circleTogether,
  [Goal.LoveEyes]: loveEyes, [Goal.LickNoses]: lickNoses,
};
