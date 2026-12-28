// A pet in the Wicker Basket: it jumps in or is let go of over it, and then lies on its edge or sits in it, looks out,
// ducks now and then, and comes out again. Only what of it is above the front of the basket is drawn.
import { petDraws, pick, type Brain } from './brain';
import { brainOf } from './events';
import { GoalToken, Status } from './goal-tokens';
import { CURSOR, hostSpriteOf, type Point, type Rect, type Sprite, type Thing } from './sprites';
import { Age, Ball, Goal, Need, Priority, State } from './words';
import { Channel } from '../body/fudgers';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import { directionTo } from './directions';
import { behOf } from '../keeping/homes';
import { setGrabbing } from '../toys/hand';

export interface BasketPet extends Brain {
  getOtherPetInBasket(basket: Sprite): Sprite | null;
  /** How it is in it, and at which side. */
  basketHow: number;
  basketSide: number;
  clipOn?: number;
  setClip(rect: Rect, top: number, bottom: number): void;
  moveAlpoToHere(): void;
}
/** (`halfOut`: it is never that.) */
const How = { notAtAll: 0, onEdge: 1, sits: 2, halfOut: 3 } as const;
const Side = { middle: 1, left: 2, right: 3 } as const;
const Play = {
  duck: 0x120, duckFromHalfOut: 0x121, sinkIn: 0x122, fallOnEdge: 0x123, climbEdge: 0x124, jumpOut: 0x126, jumpIn: 0x11f, lieOnEdge: 0x127, lieOnEdgeInSaver: 0x25f, halfOut: 0x128,
  watch: 0x129, look: 0x12a, doze: 0x12b, nudge: 0x12c, nudgeBack: 0x12d,
} as const;
/** A cat's movement while it naps. */
const NAP = 0x5b6;
/** Neutral poses of one that is down in the basket. */
const DUCKED = [24, 25] as const;
/** The part of a basket's edge it hangs over with, and what of the pet is there. */
const HUNG_BY = Ball.hindPaw, SAT_BY = Ball.chest;

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'basket');
const basketOf = (b: Brain): Sprite => b.about as Sprite;

interface BasketCode { getInBasketPoint(basket: Sprite): Point; getCenterLipPoint(basket: Sprite): Point; moveAlpoInside(run: unknown, basket: Sprite, who: Sprite, by: Thing): void }
/** What a basket does; it may be in a scene that the pet has left. */
const codeOf = (b: Brain, basket: Sprite): BasketCode => behOf(b.pet.run as never, basket) as unknown as BasketCode;
/** Where one that is in it that way has its place. */
function placeIn(b: BasketPet, how = b.basketHow): Point {
  const basket = basketOf(b), code = codeOf(b, basket);
  return [...(how === How.onEdge ? code.getCenterLipPoint(basket) : code.getInBasketPoint(basket))];
}
const goInside = (b: Brain, by: Thing): void => codeOf(b, basketOf(b)).moveAlpoInside(b.pet.run, basketOf(b), b.sprite, by);
const companion = (b: BasketPet): Sprite | null => b.getOtherPetInBasket(basketOf(b));
const sideOf = (pet: Sprite | null): number => (brainOf(pet) as BasketPet | null)?.basketSide ?? 0;

/** Keeps it there while the basket moves. */
function hold(b: BasketPet): void {
  const [x, y] = placeIn(b), [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(b.basketHow === How.onEdge ? HUNG_BY : SAT_BY)), [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite);
  b.setDrawRect([left + x - bx, top + y - by, right + x - bx, bottom + y - by]);
}

const AROUND = 300, FRONT = 50, NO_TOP = -32000;
function clip(b: BasketPet, on: boolean): void {
  if (!on) { b.clipOn = 0; return; }
  const [left, top, right, bottom] = b.getSpriteDrawRect1(basketOf(b));
  b.setClip([left - AROUND, top - AROUND, right + AROUND, bottom - FRONT], NO_TOP, 0);
}

/** How it would go in; 0: not at all, somebody is in there. */
export function howInBasket(b: BasketPet, basket: Sprite): number {
  if (!b.shl.fullGame) return How.onEdge;
  const age = b.getPetBiorhythm2(Need.age), who = b.getOtherPetInBasket(basket);
  if (who) return age <= Age.adult && (brainOf(who)?.getPetBiorhythm2(Need.age) ?? 0) <= Age.adult ? How.sits : How.notAtAll;
  if (b.getSpriteLocation1(b.sprite)[1] > b.getSpriteLocation1(basket)[1]) return How.sits;
  if (age > Age.adult) return How.onEdge;
  return dice(b).percent(50) ? How.onEdge : How.sits;
}

/** The next thing it does in there. `ducked`: it comes up first. */
function passTime(b: BasketPet, ducked: boolean): void {
  const chance = dice(b), quiet = (move: number): void => { b.lookForward(); b.pushUAction(move); };
  if (b.basketHow === How.onEdge) b.pushUAction(b.shl.fullGame ? Play.lieOnEdge : Play.lieOnEdgeInSaver);
  else if (b.basketHow === How.halfOut) {
    if (ducked) b.pushUAction(Play.duckFromHalfOut);
    b.pushUAction(Play.halfOut);
  } else if (b.basketHow === How.sits) {
    b.lookForward();
    if (ducked) b.pushUAction(Play.duck);
    if (b.shl.fullGame && b.gm.getCurrentGoalOf(Goal.CatNap, null, null, 0)) { b.lookForward(); b.pushCatAction(NAP); return; }
    if (b.getPetBiorhythm2(Need.energy) < 50 && chance.percent(10)) quiet(Play.doze);
    else if (companion(b) && chance.percent(25)) quiet(b.basketSide !== Side.left ? Play.nudgeBack : Play.nudge);
    else if (chance.percent(20)) {
      b.lookAtSprite1(CURSOR);
      b.pushUAction(Play.watch);
      b.pushUAction(Play.watch);
    } else b.pushUAction(Play.look);
  }
}

const alignTo = (b: Brain, ball: number, at: Point): number[] => [Word.AlignBallSetup, ball, ...at, Word.End];
const face = (b: Brain, way: number): void => b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(way);
const showPaws = (b: Brain): void => b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);

/** count: frames until it is over the edge. happened: it is in. */
function jumpsIn(b: BasketPet, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = b.count = 0;
    const how = b.basketHow = howInBasket(b, basketOf(b));
    if (how === How.notAtAll) { b.setPlanStepStatus(Status.failed); return; }
    let way = 0;
    if (how === How.onEdge) {
      b.basketSide = Side.middle;
      b.target = placeIn(b);
      showPaws(b);
    } else {
      b.basketSide = companion(b) ? pick(dice(b), [Side.left, Side.right])! : Side.middle;
      b.target = placeIn(b);
      const from = b.getSpriteLocation1(b.sprite);
      if (from[0] !== b.target[0] || from[1] !== b.target[1]) way = directionTo(from, b.target);
    }
    b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, 2000, Word.SetFudgerTarget, Channel.Rotation, way, ...alignTo(b, b.mapFromUBall(how === How.onEdge ? HUNG_BY : SAT_BY), b.target));
    b.pushUAction(how === How.onEdge ? Play.climbEdge : Play.jumpIn);
  }
  if (exit) { clip(b, false); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(0)) {
    const [x, y] = placeIn(b);
    if (x !== b.target[0] || y !== b.target[1]) { b.setPlanStepStatus(Status.succeeded); return; }      // it has been moved away
    b.count = b.basketHow === How.onEdge ? 3 : 1;
    if (b.adjSpecies === 1) b.count = b.basketHow === How.onEdge ? 6 : 3;
  }
  if (b.count > 0 && --b.count <= 0) {
    b.detachSprites(10, 666);
    goInside(b, b.sprite);
    b.happened = 1;
  }
  if (b.happened) { clip(b, true); hold(b); }
  if (b.cued(7)) setGrabbing(b.pet.run as never, basketOf(b) as never, null, b.sprite);
  if (result & 1) {
    face(b, 0);
    b.lookForward();
    b.newState(State.peekFromBasket);
  }
}

/** count: how often it has looked. strokedInBasket: the hand has stroked it. */
const STAYS = 2;
function looksOut(b: BasketPet, enter: boolean, exit: boolean): void {
  const chance = dice(b);
  if (enter) {
    b.count = 0;
    if (b.basketHow !== How.onEdge) b.basketHow = How.sits;
    const isDucked = DUCKED.some((pose) => b.vm.startPose === b.mapFromUNeutral(pose));
    if (isDucked) {
      b.resetStack(Reset.AtOnce, 5);
      b.supressNextAutoTransition();
      const [x, y] = placeIn(b, How.sits), aside = { [Side.middle]: 0, [Side.left]: -20, [Side.right]: 20 }[b.basketSide];
      if (aside !== undefined) b.setDrawPoint(x + aside, y - 20);
    }
    passTime(b, isDucked);
  }
  if (exit) { b.strokedInBasket = 0; clip(b, false); return; }
  clip(b, true);
  const [played, result] = b.popScript();
  if (played) return;
  // the middle is no place for two
  const makesRoom = b.basketSide === Side.middle && companion(b) !== null;
  if (makesRoom) b.resetStack(Reset.AfterAction, 5);
  if (b.strokedInBasket) { b.eyes('normal'); b.lookAtUser(); }
  if (!(result & 1)) return;
  b.count++;
  if (b.babyId !== -1) { b.newState(State.jumpOutOfBasket); return; }                          // it has a baby to look after
  if (b.count > STAYS && chance.percent(25) && b.basketHow !== How.halfOut && !(b.shl.place === 0 && b.shl.dialogsOpen)) { b.newState(State.jumpOutOfBasket); return; }
  if (makesRoom || b.basketHow === How.halfOut || (b.basketHow !== How.onEdge && chance.percent(5))) { b.newState(State.endPeekFromBasket); return; }
  passTime(b, false);
  b.popScript();
}

/** happened: it comes up again. count: how long it has been down. */
const DOWN = 9;
function ducks(b: BasketPet, enter: boolean, exit: boolean): void {
  const chance = dice(b);
  if (enter) {
    b.happened = chance.percent(25) ? 1 : 0;
    b.count = 0;
    if (b.basketHow >= How.onEdge && b.basketHow <= How.halfOut) {
      if (b.basketHow !== How.onEdge) b.pushUAction(b.basketHow === How.sits ? Play.duck : Play.duckFromHalfOut);
      b.pushUAction(Play.duck);
    }
  }
  if (exit) { b.lookForward(); clip(b, false); return; }
  const who = companion(b);
  if (who && sideOf(who) === Side.middle) {
    if (b.basketSide !== Side.middle) { b.happened = 1; return; }                                       // the other has to move
    b.basketSide = pick(chance, [Side.left, Side.right])!;
  }
  clip(b, true);
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (who && b.basketSide === Side.middle) {
    b.basketHow = How.sits;
    b.basketSide = sideOf(who) !== Side.right ? Side.right : Side.left;
  }
  if (b.happened) { b.newState(State.peekFromBasket); return; }
  if (b.count === 0) b.setUsed(basketOf(b));
  if (++b.count > DOWN) { if (chance.percent(50)) b.happened = 1; else b.count = 0; }
  if (b.happened) b.newState(State.peekFromBasket);
}

/** happened: it is out. */
function jumpsOut(b: BasketPet, enter: boolean, exit: boolean): void {
  if (enter) {
    clip(b, true);
    b.happened = 0;
    b.resetStack(Reset.Blend, 5);
    if (b.basketHow >= How.onEdge && b.basketHow <= How.halfOut) b.pushUAction(b.basketHow === How.onEdge ? Play.climbEdge : Play.jumpOut);
    return;
  }
  if (exit) {
    b.strokedInBasket = 0;
    clip(b, false);
    b.drawnWith = null;
    b.drawnHow = -1;
    return;
  }
  if (!b.happened) clip(b, true);
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(0)) {
    b.moveAlpoToHere();
    (b.pet.run as unknown as { numberSprites(): void }).numberSprites();
    b.happened = 1;
    clip(b, false);
    b.drawnWith = b.about;
    b.drawnHow = b.about !== null ? 3 : -1;
  }
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** The hand has let go of it over the basket. count: frames so far. happened: it lies in it. */
function falls(b: BasketPet, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = b.count = 0;
    b.detachSprites(10, 666);
    face(b, 0);
    b.lookForward();
    const how = b.basketHow = howInBasket(b, basketOf(b));
    goInside(b, CURSOR);
    if (how === How.notAtAll) return;
    if (how === How.onEdge) {
      b.basketSide = Side.middle;
      b.target = placeIn(b);
      showPaws(b);
    } else {
      const who = companion(b), [x, y] = b.getSpriteLocation1(basketOf(b));
      b.basketSide = who ? sideOf(who) === Side.left ? Side.right : Side.left : Side.middle;
      b.setDrawPoint(x, y - 20);
      b.target = placeIn(b);
    }
    b.vm.pushScriptElements(...alignTo(b, b.mapFromUBall(how === How.onEdge ? HUNG_BY : SAT_BY), b.target));
    b.pushUAction(how === How.onEdge ? Play.fallOnEdge : Play.sinkIn);
    if (how !== How.onEdge) b.pushUAction(Play.duck);
  }
  if (exit) { clip(b, false); return; }
  if (b.basketHow !== How.onEdge && b.count <= 1) b.setDrawPoint(b.getSpriteLocation1(basketOf(b))[0], b.getSpriteLocation1(b.sprite)[1]);
  b.count++;
  clip(b, true);
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(7)) { setGrabbing(b.pet.run as never, basketOf(b) as never, null, b.sprite); b.happened = 1; }
  if (b.happened && b.basketHow !== How.onEdge) hold(b);
  if (!(result & 1)) return;
  const { gm } = b, now = gm.activeGoalToken();
  gm.processing = true;
  if (now.goal === Goal.InBasket && now.priority === Priority.now) gm.deleteGoal(0, true);
  gm.addGoal(new GoalToken(Goal.InBasket, Priority.now, b.about, null, 0, -1, -1));
}

/** The toy it lies in (a basket), or the pet that holds it (a wrestler, a mother); null: it stands in the scene itself. */
export function whatHolds(b: Brain): Sprite | null {
  const vars = b.sprite.vars as { host_toy?: Sprite | null } | undefined;
  return vars?.host_toy ?? hostSpriteOf(b, b.sprite);
}

export const STATES = {
  [State.droppedInBasket]: falls, [State.jumpIntoBasket]: jumpsIn, [State.peekFromBasket]: looksOut, [State.endPeekFromBasket]: ducks, [State.jumpOutOfBasket]: jumpsOut,
};
