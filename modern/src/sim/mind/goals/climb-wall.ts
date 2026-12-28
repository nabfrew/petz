// A pet jumps at a wall, or at nothing in particular straight ahead ("the ceiling"), and climbs about there; a dog only scrambles. On
// the desktop it does so by itself; in the rooms it is a trick (perform-trick.ts).
import { tdiv, xround } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { petDraws, pick, type Brain } from '../brain';
import { Edge } from '../edges';
import { DataValue } from '../genes';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { Attr, Ball, CatAct, DogAct, Goal, Need, Plan, Species, State, Voice } from '../words';
import { climbAt, isOnOtherScreen, noteScreen } from './perform-trick';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'climbs');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
/** Up it goes as often as it is lively. */
const isLively = (b: Brain): boolean => dice(b).percent(b.getPetBiorhythm2(Need.energy));
const upOrDown = (b: Brain): number => (isLively(b) ? CatAct.climbUp : CatAct.slipDown);

// ---------------------------------------------------------------- the jump, and up the wall

/** happened: it has lost the wall, as the screen has changed. */
function jumpToEdge(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    const foot = b.mapFromUBall(Ball.frontFoot), [, [x, y]] = b.getOrientationInfo(foot, b.dockSpot);
    b.happened = 0;
    if (isCat(b)) b.pushCatAction(CatAct.crouchToClimb);
    b.vm.pushScriptElements(Word.AlignFudgerSetup, Channel.Rotation, b.turnsTo, Word.End);
    if (b.edge !== Edge.ceiling) b.vm.pushScriptElements(Word.AlignBallSetup, foot, x, y, Word.End);
    if (isCat(b)) b.pushCatAction(CatAct.leapUpWall); else b.pushDogAction(DogAct.leapUpWall);
    b.petGetsTiredAndHungry(2, 1);
    b.region = [...b.screen()];
  }
  if (exit) return;
  if (!b.happened && b.edge !== Edge.leftWall && b.screen().some((side, i) => side !== b.region[i])) {
    b.mapAndPlayPetSound(Voice.yip);
    b.happened = 1;
    b.resetStack(Reset.AfterAction, 5);
    b.setPlanStepStatus(Status.failed);
    return;
  }
  const [played, result] = b.popScript();
  if (!played && result & 1) b.newState(State.crawlUpEdge);
}

/** It comes down with that and stands. */
function comeDown(b: Brain): void {
  b.happened = 1;
  b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(1));
}

/** There is room for it that way. */
function hasRoom(b: Brain, way: number): boolean {
  const its = b.spriteRect(b.sprite), room = tdiv(b.reach, 2), [left, top, right, bottom] = b.screen();
  switch (way) {
    case CatAct.climbUp: return its[1] - top > room;
    case CatAct.climbRight: return right - its[2] > room;
    case CatAct.climbLeft: return its[0] - left > room;
    case CatAct.climbDown: return bottom - its[3] > room;
    default: return false;
  }
}
/** Those who love to climb do not come down so soon: they go every way there is, some steps each. count: steps left; number2: how many ways. */
function climbAbout(b: Brain): void {
  const chance = dice(b), turns = (way: number, percent: number): boolean => hasRoom(b, way) && b.climbs !== way && chance.percent(percent);
  b.lookForward();
  if (b.count === 0 || !hasRoom(b, b.climbs)) {
    b.pushCatAction(CatAct.hangOn);
    b.count = chance.range(2, 8);
    b.number2 += 1;
    if (b.number2 > 3 && chance.percent(25)) comeDown(b);
    else if (turns(CatAct.climbUp, 20)) b.climbs = CatAct.climbUp;
    else if (turns(CatAct.climbDown, 25)) b.climbs = CatAct.climbDown;
    else if (turns(CatAct.climbLeft, 50)) b.climbs = CatAct.climbLeft;
    else b.climbs = b.climbs === CatAct.climbRight ? pick(chance, [CatAct.climbUp, CatAct.climbDown, CatAct.climbLeft])! : CatAct.climbRight;
  }
  if (b.happened) return;
  b.pushCatAction(b.climbs);
  b.count -= 1;
}
/** The others go on for a few steps at a time, and slip. */
function climbOn(b: Brain): void {
  const chance = dice(b);
  if (chance.percent(20)) b.pushCatAction(CatAct.looksRoundOnWall); else b.lookForward();
  if (!chance.percent(90) || b.getSpriteScreenArea(b.sprite) === 3) { comeDown(b); return; }
  let steps = chance.range(1, 4);
  if (chance.percent(25)) {
    if (chance.percent(tdiv(100 - b.getPetBiorhythm2(Need.energy), 2))) {
      b.climbs = CatAct.hangOn;
      steps = 1;
    } else b.climbs = chance.percent(25) ? CatAct.hangOnToo : upOrDown(b);
  } else if (chance.percent(25)) b.climbs = pick(chance, [CatAct.climbRight, CatAct.climbLeft, CatAct.climbDown])!;
  for (let i = 0; i < steps; i++) b.pushCatAction(b.climbs);
}
const LOVES_IT = new DataValue(100, 1);

/** climbs: which way it goes now. happened: this is the last of it. */
function climb(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.mayLook = 1;
    b.happened = 0;
    b.climbs = isCat(b) ? upOrDown(b) : DogAct.scrambleUp;
    b.petGetsTiredAndHungry(2, 1);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (b.happened) { b.setPlanStepStatus(Status.succeeded); return; }
  if (!isCat(b)) {
    b.pushDogAction(b.climbs);
    b.happened = dice(b).percent(50) ? 1 : 0;
  } else {
    const isInTheOpen = b.edge === Edge.ceiling, fromTop = b.getSpriteLocation1(b.sprite)[1] - b.screen()[1];
    if (!isInTheOpen && b.height < fromTop && fromTop < 3 * b.height) { b.newState(State.crawlAlongCeiling); return; }
    if (b.matchAttitude(LOVES_IT, 5) && isInTheOpen) climbAbout(b); else climbOn(b);
  }
  b.popScript();
}

/** Along the top, from the wall it has come up. count: how many steps. */
function crawlAlongTop(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b), [left, top, right] = b.screen(), [x] = b.getSpriteLocation1(b.sprite);
  if (enter) {
    b.count = 0;
    b.mayLook = 1;
    b.happened = 0;
    const at = x > left + tdiv(right - left, 2) ? right - b.reach * 1.5 : left + b.reach * 1.5;
    b.vm.pushScriptElements(Word.AlignBallSetup, b.mapFromUBall(Ball.frontFoot), xround(at), top, Word.End);
    b.petGetsTiredAndHungry(2, 1);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (b.happened) { b.setPlanStepStatus(Status.succeeded); return; }
  if (chance.percent(25)) b.pushCatAction(CatAct.looksRoundOnWall); else b.lookForward();
  const goesOn = chance.percent(80) || b.count === 0;
  const [nowAt] = b.getSpriteLocation1(b.sprite);
  if (goesOn && left < nowAt && nowAt < right) {
    b.count += 1;
    if (b.count > 4 && isLively(b)) b.pushCatAction(CatAct.swingFromTop);
    else b.pushCatAction(chance.percent(20) && b.edge === Edge.leftWall ? CatAct.dangleFromTop : CatAct.crawlOnTop);
  } else {
    comeDown(b);
    if (chance.percent(50)) b.pushCatAction(CatAct.landFromTop);
  }
  b.popScript();
}

// ---------------------------------------------------------------- for its own sake

/** The wall it stands close to and faces, else the open; dockSpot is up there. */
function closestEdge(b: Brain): number {
  const [x, y] = b.getSpriteLocation1(b.sprite), [left, , right] = b.screen(), near = 2 * b.reach, facing = b.getSpriteRotation1(b.sprite);
  const edge = left < x && x < left + near && Math.abs(64 - facing) < 50 ? Edge.leftWall : right - near < x && x < right && Math.abs(-64 - facing) < 50 ? Edge.rightWall : Edge.ceiling;
  b.dockSpot.place(edge === Edge.leftWall ? left : edge === Edge.rightWall ? right : x, y - dice(b).int(100) - 150);
  return edge;
}

const Step = { goThere: 0, jump: 4, done: 8 } as const;
/** atOnce: 1 to jump from where it is. */
export function planClimbWall(b: Brain, plan: PlanToken): void {
  const { gm } = b, chance = dice(b);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    noteScreen(b, plan);
    if (plan.atOnce === 1) { gm.setupGoToStep(plan, Step.jump); return; }
    plan.edge = pick(chance, [Edge.rightWall, Edge.leftWall, Edge.ceiling])!;
  }
  switch (plan.step) {
    case Step.goThere: {
      const [edge, at, from, to] = b.tryToTargetAnEdge6(plan.edge, 1, null);
      plan.edge = edge;
      if (edge === Edge.none || at === null) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      b.facesFrom = from;
      b.facesTo = to;
      b.setsOff = chance.percent(50) ? 1 : 0;
      b.locomoteToPoint2(...at);
      break;
    }
    case Step.jump:
      if (plan.atOnce === 1) {
        b.edge = closestEdge(b);
        b.variant = 1;
        b.resetStack(Reset.AfterAction, 5);
        b.newState(State.prepareForJump);
      } else climbAt(b, plan.edge, false);
      break;
    case Step.done: succeed(b); return;
  }
  if (plan.plan === Plan.ClimbWall && plan.step % 4 === 1) { if (isOnOtherScreen(b, plan)) gm.planFailure(); } else endStep(b, plan, Plan.ClimbWall);
}

const TRIES = 4;
export function climbWall(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.pt.atOnce = goal.atOnce;
    goal.pt.plan = Plan.ClimbWall;
  } else if (goal.status === Status.failed && goal.atOnce === 0 && ++goal.tries < TRIES) again(b);
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.jumpToEdge]: jumpToEdge, [State.crawlUpEdge]: climb, [State.crawlAlongCeiling]: crawlAlongTop };
export const PLANS = { [Plan.ClimbWall]: planClimbWall };
export const GOALS = { [Goal.ClimbWall]: climbWall };
