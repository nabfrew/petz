// A pet on a ledge: the jump up, what it does there until it has had enough, and the jump down; also what the tap in the
// kitchen and things to throw down are to a cat up there.
import { fixesOf } from '@/sim/context';
import { Channel } from '../body/fudgers';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import { petDraws, pick, type Brain } from './brain';
import { ahead } from './directions';
import { Cue, bringTo, hopFor } from './docking';
import { Edge } from './edges';
import { GoalToken, Status } from './goal-tokens';
import { NARROW } from './ledges';
import { AdjMatch, M_ALL, T_EQ, attributeOf, isMouse, type Point, type Sprite } from './sprites';
import { Pose } from './walking';
import { Act, Attr, Ball, CatAct, DogAct, Event, Goal, Kind, Move, NO_THROW, Priority, Species, State, Trait, Type, ANY_WAY } from './words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'on ledges');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
/** Up there a pet faces along the ledge. */
const LEFT = 64, RIGHT = -64;
/** How fast the head turns. */
const HEAD_TURNS = 2500;

// ---------------------------------------------------------------- the jump up

/** Which ways a pet may be turned to jump at each edge, the way it ends up, and what it does then. */
const JUMPS: Record<number, { from: number; to: number; way: number; then: number }> = {
  [Edge.leftWall]: { from: 14, to: 114, way: LEFT, then: State.jumpToEdge }, [Edge.rightWall]: { from: -114, to: -14, way: RIGHT, then: State.jumpToEdge },
  [Edge.ceiling]: { from: -50, to: 50, way: 0, then: State.jumpToEdge },
  [Edge.ledgeLeft]: { from: -114, to: -14, way: RIGHT, then: State.jumpToLedge }, [Edge.ledgeRight]: { from: 14, to: 114, way: LEFT, then: State.jumpToLedge },
};
const facesIt = (b: Brain, { from, to }: { from: number; to: number }): boolean => { const facing = b.getSpriteRotation1(b.sprite); return from <= facing && facing <= to; };

/** Turns to the edge it is to jump at. When that does not turn it far enough it gives up. */
export function getReadyToJump(b: Brain, enter: boolean, exit: boolean): void {
  const jump = JUMPS[b.edge]!;
  if (enter) {
    b.setHeadTracking(1, b.dockSpot, 0, HEAD_TURNS, 0);
    if (!b.variant) {
      b.turnsTo = jump.way;
      const isTurnedAway = Math.abs(b.getSpriteRotation1(b.sprite)) >= 64;
      if (!facesIt(b, jump) && isCat(b) && jump.way) b.pushCatAction((jump.way === LEFT) === isTurnedAway ? CatAct.turnRightToJump : CatAct.turnLeftToJump);
      if (dice(b).percent(50)) b.pushUAction(Move.stand);
    }
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  b.turnsTo = jump.way;
  if (facesIt(b, jump)) b.newState(jump.then); else b.setPlanStepStatus(Status.failed);
}

export function jumpToLedge(b: Brain, enter: boolean, exit: boolean): void {
  const foot = b.mapFromUBall(Ball.otherFrontFoot);
  if (enter) {
    const [, [x, y]] = b.getOrientationInfo(foot, b.dockSpot), [left, , right] = b.ledge!.rect;
    if (isCat(b)) b.pushCatAction(CatAct.crouchToJump);
    b.vm.pushScriptElements(Word.AlignFudgerSetup, Channel.Rotation, b.turnsTo, Word.AlignBallSetup, foot, x, y, Word.End);
    if (isCat(b)) b.pushCatAction(right - left < NARROW ? CatAct.landOnNarrow : CatAct.landOnLedge); else b.pushDogAction(DogAct.upToLedge);
    b.petGetsTiredAndHungry(2, 1);
    b.jumpedTo = b.ledge;
    b.place = [x, y];
    b.happened = 0;
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.inPlace)) {
    // (that it is not drawn behind the case)
    if (b.isShelfHere()) Object.assign(b, { drawnWith: b.gCasePtr(), drawnHow: b.gCasePtr() ? 0 : -1, toSort: 1 });
    bringTo(b, foot, b.place);
  }
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** The player has let go of it over a ledge: it lands there and looks down. From then on it minds its own affairs again. */
export function landOnLedge(b: Brain, enter: boolean, exit: boolean): void {
  const foot = b.mapFromUBall(Ball.brow);
  if (enter) {
    b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(b.getSpriteRotation1(b.sprite) >= 0 ? LEFT : RIGHT);
    b.target = [b.getBallPoint(b.sprite, b.mapFromUBall(Ball.hindFoot))[0], b.ledge!.rect[1]];
    b.vm.pushScriptElements(Word.AlignBallSetup, foot, ...b.target, Word.End);
    b.pushUAction(Act.landOnFeet);
  }
  if (exit) return;
  const [played, result] = b.popScript(), { gm } = b;
  if (played) return;
  if (b.cued(1)) bringTo(b, foot, b.target);
  b.setHeadTracking(0, null, 0, HEAD_TURNS, 0);
  const [x, y] = b.getSpriteLocation1(b.sprite);
  b.vm.fudge.setHeadTarget([x, y + 1000], 0);
  if (!(result & 1)) return;
  gm.processing = true;
  const goal = gm.activeGoalToken();
  if (goal.goal === Goal.BeOnLedge && goal.priority === Priority.now) gm.deleteGoal(0, true);
  gm.addGoal(new GoalToken(Goal.BeOnLedge, Priority.now, null, null, 1));
}

// ---------------------------------------------------------------- up there

/** Where it lands when it jumps down, in front of the ledge; null: there is ground right below. */
function placeBelow(b: Brain): Point | null {
  const [fx, fy] = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.frontFoot)), x = fx + (b.getSpriteRotation1(b.sprite) > 0 ? -150 : 150), horizon = b.areaHorizonAt(x, fy + 50);
  return fy + 50 < horizon ? [x, horizon + 50] : null;
}
/** The next movement ends there. */
function aimDown(b: Brain): void {
  const place = placeBelow(b);
  if (place) b.vm.pushScriptElements(Word.AlignFudgerSetup, Channel.Rotation, b.getSpriteRotation1(b.sprite), Word.AlignBallSetup, b.mapFromUBall(Ball.frontFoot), ...place, Word.End);
}
function jumpDown(b: Brain): void {
  aimDown(b);
  if (isCat(b)) b.pushCatAction(b.notedToo ? CatAct.downFromNarrow : CatAct.downFromLedge); else b.pushDogAction(DogAct.downFromLedge);
  b.variant = 1;
}
/** The same in the games that only cats play, on ledges wide enough. */
function jumpDownWide(b: Brain): void {
  aimDown(b);
  b.pushCatAction(CatAct.downFromLedge);
  b.variant = 1;
}

/** Things in the room that do something, as a tap or a fire. */
const doers = (b: Brain): Sprite[] => b.areaCollectHosts(new AdjMatch(M_ALL, [[Attr.type, T_EQ, Type.marker]]), 0);

/** Keeps its feet on the ledge, whose top is a little above the lower edge of the pet: a step of a pixel, or right up. */
function keepOnTop(b: Brain): void {
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), below = bottom - b.ledge!.rect[1] - 20;
  if (b.variant || Math.abs(below) <= 5) return;
  const by = below <= 0 ? 1 : below < 20 ? -1 : -below;
  b.setDrawRect([left, top + by, right, bottom + by]);
}

/** It lets go of what it brought. In the game of throwing things down it flies off to one side. */
function letFall(b: Brain): void {
  const thing = b.getHangingSprite(), chance = dice(b);
  b.detachSprites(NO_THROW, ANY_WAY);
  if (thing === null || b.move !== Move.tossOver) return;
  const way = chance.range(96, 128) * pick(chance, [1, -1])!;
  b.setSpriteVelocity(thing, ...ahead([0, 0], way, isMouse(thing) ? 80 : 50, fixesOf(b.pet.run)));
}

export function beOnLedge(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    const goal = b.gm.activeGoalToken(), ledge = b.ledge!;
    goal.priority = Math.max(goal.priority, Priority.now);
    b.notedToo = ledge.rect[2] - ledge.rect[0] < NARROW ? 1 : 0;
    b.number = b.getSpriteRotation1(b.sprite) > 0 ? LEFT : RIGHT;
    Object.assign(b, { variant: 0, noted: 0, happened: 0, mayLook: 1, number2: 0, number3: 0, attendsTo: null, jumpedTo: ledge, standsOn: ledge });
    ledge.petsOn = (ledge.petsOn ?? 0) + 1;
  }
  if (exit) {
    b.attendsTo = null;
    if (b.standsOn !== null) b.standsOn.petsOn = (b.standsOn.petsOn ?? 0) - 1;
    b.standsOn = null;
    b.stopAnySocialDiversion();
    return;
  }
  const { goal } = b.gm.activeGoalToken();
  if (goal !== Goal.SinkDrink) b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(b.number);
  const [played, result] = b.popScript();
  if (played) return;
  keepOnTop(b);
  if (b.variant && b.cued(Cue.inPlace)) b.happened = 1;
  if (b.cued(Cue.lets)) letFall(b);
  const wants: Wants = { goal, isThirsty: goal === Goal.SinkDrink };
  if ((result & 1) && doNext(b, wants)) return;
  lookAbout(b, wants);
}

/** Its goal, and whether that is the tap; attendsTo is the tap then. */
interface Wants { readonly goal: number; isThirsty: boolean }

/** After every movement it finds something else to do. true: that was all for this frame. */
function doNext(b: Brain, wants: Wants): boolean {
  b.pushEventToAllPetz(Event.chaseMe, null, b.sprite, b.sprite);
  const isMidWalk = b.vm.startPose === b.mapFromUNeutral(Pose.afterSlowWalk);
  let hasRoom = wants.goal !== Goal.GravityGame && hasRoomAhead(b, isMidWalk), faces = true;
  if (wants.goal === Goal.SinkDrink) {
    const [x] = b.getSpriteLocation1(b.sprite), tap = b.attendsTo = doers(b).find((s) => b.getNameOf(s) === 'Sink') ?? null, at = b.getSpriteLocation1(tap);
    wants.isThirsty = tap !== null;
    b.dockSpot.place(...at);
    const facing = b.getSpriteRotation1(b.sprite);
    faces = x < at[0] ? facing <= 0 : facing >= 0;
    if (faces) hasRoom &&= Math.abs(at[0] - x) > b.reach * 1.5;
  }
  if (b.variant) {
    b.setPlanStepStatus(Status.succeeded);
    return true;
  }
  if (b.noted && isCat(b)) {
    b.variant = 1;
    b.pushCatAction(CatAct.downFromNarrow);
  } else if (wants.goal === Goal.GravityGame) {
    throwDown(b);
    b.popScript();
    return true;
  } else if (wants.isThirsty && (!b.getActiveOf(b.attendsTo) || (faces && !hasRoom))) {
    drink(b);
    b.popScript();
    return true;
  } else passTime(b, wants, faces, hasRoom, isMidWalk);
  return b.popScript()[0];
}

/** Would it still be on the ledge after a step or two? */
function hasRoomAhead(b: Brain, isMidWalk: boolean): boolean {
  const [left, , right] = b.ledge!.rect, turned = b.getSpriteRotation1(b.sprite);
  const [x] = b.getBallPointAfterSimulation(b.mapFromUBall(Ball.brow), isMidWalk ? -1 : b.mapFromUAction(Act.settle), b.mapFromUAction(Move.walkSlow), turned, [...b.place], -1);
  return b.number > 0 ? x > left + NARROW : x < right - NARROW;
}

function passTime(b: Brain, { isThirsty }: Wants, faces: boolean, hasRoom: boolean, isMidWalk: boolean): void {
  const chance = dice(b), cat = isCat(b), hasBaby = b.babyId !== -1;
  const hasEnough = hasBaby || (cat && chance.percent(b.notedToo ? 5 : 20)) || (b.getAdjValue(Attr.species) === Species.dog && chance.percent(50));
  if (hasEnough) {
    if (cat || hasBaby || chance.percent(b.mapTraitToRange(Trait.confidence, 50, 100))) jumpDown(b);
    else {
      aimDown(b);
      b.pushDogAction(DogAct.daresNotJump);
    }
  } else if (b.notedToo && cat) {
    if (chance.percent(50)) b.lookAtUser(); else b.lookAtRandomPoint();
    for (let i = 0; i < 5; i++) b.pushCatAction(CatAct.balance);
  } else if (isThirsty) {
    if (!faces) b.pushCatAction(CatAct.turnOnLedge); else b.pushUAction(Move.walkSlow);
  } else if (cat && chance.percent(25) && hasRoom) {
    if (!isMidWalk) b.pushUAction(Act.settle);
    b.pushUAction(Move.walkSlow);
  } else {
    if (cat) b.pushUAction(Move.sitOnLedge); else b.pushDogAction(chance.percent(b.mapTraitToRange(Trait.confidence, 0, 100)) ? DogAct.atEaseOnLedge : DogAct.uneasyOnLedge);
    b.noted = 0;
  }
}

/** Drinks from the tap: a hop to the end of the ledge, a drink, and down. When the water is turned off it goes at once. */
function drink(b: Brain): void {
  if (!b.getActiveOf(b.attendsTo)) {
    b.resetStack(Reset.AfterAction, 5);
    jumpDownWide(b);
    return;
  }
  b.mayLook = 0;
  if (b.number3 === 0) {
    const [left, top] = b.ledge!.rect;
    b.mindsCase = 0;
    b.move = hopFor(b);
    b.target = b.getSpriteLocation1(b.dockSpot);
    b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, 2000, Word.SetFudgerTarget, Channel.Rotation, b.getSpriteRotation1(b.sprite), Word.AlignBallSetup, b.mapFromUBall(Ball.frontFoot), left, top, Word.End);
    b.pushUAction(b.move);
    b.number3 += 1;
  } else if (b.number3 === 1) {
    b.mindsCase = 1;
    b.pushCatAction(CatAct.drinkFromTap);
    b.number3 += 1;
  } else if (b.number3 === 2) jumpDownWide(b);
}

/** Throws down what it has brought, and looks after it. */
function throwDown(b: Brain): void {
  const chance = dice(b);
  b.mayLook = 0;
  if (b.number2 === 0) {
    b.about = b.getWhatThisSpriteIsHolding1(b.sprite);
    if (b.about === null) b.number2 = 3;
  }
  switch (b.number2) {
    case 0:
      b.lookForward();
      b.vm.fudge.fudgers[Channel.HeadTilt]!.setAimTarget(-50);
      b.vm.fudge.fudgers[Channel.HeadCock]!.setAimTarget(chance.range(-20, 20));
      b.pushUAction(Move.stand);
      if (chance.percent(50)) b.number2 += 1;
      break;
    case 1:
      b.move = pick(chance, [Move.putDown, Move.putBabyDown, Move.tossOver])!;
      b.pushUAction(b.move);
      b.number2 += 1;
      break;
    case 2:
      b.lookAtSprite1(b.about);
      b.pushUAction(Move.stand);
      if (chance.percent(50)) b.number2 += 1;
      break;
    case 3: jumpDownWide(b); break;
  }
}

/** It keeps an eye on what goes on: the tap runs no more, it gets wet, something in the room is at work. */
function lookAbout(b: Brain, { isThirsty }: Wants): void {
  if (isThirsty && b.attendsTo !== null && !b.getActiveOf(b.attendsTo)) {
    if (!b.variant) {
      b.resetStack(Reset.AfterAction, 5);
      jumpDownWide(b);
    }
    return;
  }
  const isWet = b.ledgeEvent === Event.sprayed && Math.trunc(b.timeNow() - b.numbSince) < 5 && b.ledgeThing !== null
    && (attributeOf(b.ledgeThing, Attr.hurtsFeelings) === 100 || attributeOf(b.ledgeThing, Attr.kind) === Kind.wateringCan);
  if (isWet) {
    b.resetStack(Reset.AtOnce, 5);
    b.pushUAction(Move.shudder);
    jumpDown(b);
    b.ledgeEvent = -1;
    b.ledgeThing = null;
  }
  if (isThirsty) return;
  if (b.attendsTo !== null && dice(b).int(100) < 1) b.attendsTo = null;
  if (b.attendsTo !== null) return;
  b.attendsTo = doers(b).find((s) => b.getActiveOf(s)) ?? null;
  if (b.attendsTo === null) return;
  b.eyes('normal');
  b.lookAtSprite1(b.attendsTo);
}

export const STATES = { [State.prepareForJump]: getReadyToJump, [State.jumpToLedge]: jumpToLedge, [State.onLedge]: beOnLedge, [State.droppedOntoLedge]: landOnLedge };
