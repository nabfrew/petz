// The player pulls at what a dog holds in its mouth, or another pet does. The dog pulls back, turns with the pull,
// lets go at some time, or hangs on to the toy when the player has torn it away.
import { setGrabbing } from '../toys/hand';
import { setHoldPoint } from '@/sim/toys/handled';
import type { ToyRun, ToySprite } from '@/sim/toys/types';
import { normAngle } from '@/sim/math/petmath';
import { Channel } from '../body/fudgers';
import { petDraws, type HandledPet } from './brain';
import { brainOf } from './events';
import { inRect } from './noticing';
import { attributeOf, isBasketLike, isMouse, isPet, isToy, type Point, type Thing } from './sprites';
import { ANY_WAY, Act, Attr, HandState, NO_THROW, Priority, Species, Trait, Voice } from './words';
import { angleFrom, distance, handAt, moveBy } from './hand-and-pet';

const chance = (b: HandledPet): ReturnType<typeof petDraws> => petDraws(b, 'tugging');
/** The pose in which it pulls with all four feet. */
const BRACED = 15;
/** holdsBy: it holds something in its mouth. */
const inMouth = (b: HandledPet): boolean => b.holdsBy === b.mapFromUBall(3);
const braced = (b: HandledPet): boolean => b.vm.startPose === b.mapFromUNeutral(BRACED);
const pulledByHand = (b: HandledPet): boolean => b.about === b.cursorSprite;
/** The pet that pulls at the other end. */
const other = (b: HandledPet): HandledPet | null => brainOf(b.about) as HandledPet | null;

/** The hand has it from now on. */
export function handTakes(b: HandledPet, thing: Thing): void {
  const { handX: x, handY: y } = b.shl, run = b.pet.run as unknown as ToyRun;
  if (isMouse(thing)) {
    const mouse = (thing as unknown as { mouseObj: { setGrabbing(who: Thing): void; setHoldPoint(x: number, y: number): void } }).mouseObj;
    mouse.setGrabbing(b.cursorSprite);
    mouse.setHoldPoint(x, y);
  } else if (isToy(thing)) {
    setGrabbing(run, thing as ToySprite, b.cursorSprite, null);
    setHoldPoint(run, thing as ToySprite, x, y);
  }
}

/** Every frame: does the hand take hold of what the pet has? */
export function handleUserTugging(b: HandledPet): void {
  if (b.tugged) {
    if (b.gm.getCurrentGoalOf(-1, null, null, Priority.now) !== null) endTug(b, false);
    return;
  }
  const thing = b.getControlSprite();
  if (thing === null || isPet(thing) || !b.shl.leftDown || b.shl.leftBefore || !inRect(handAt(b), b.getSpriteDrawRect1(thing))) return;
  const dice = chance(b);
  const gives = dice.percent(b.mapTraitToRange(Trait.independence, 80, 0)) && dice.percent(b.mapTraitToRange(Trait.naughtiness, 100, 0));
  if (inMouth(b) && b.getAdjValue(Attr.species) !== Species.cat && !isBasketLike(b.hostAlpo()) && !gives) {
    b.tugged = 1;
    b.about = b.cursorSprite;
    b.resetStack(1, 5);
    b.newState(HandState.isTugged);
    return;
  }
  b.detachSprites(NO_THROW, ANY_WAY);
  handTakes(b, thing);
  b.mapAndPlayPetSound(Voice.warn);
}

export function endTug(b: HandledPet, goOn: boolean): void {
  if (!b.tugged) return;
  b.tugged = 0;
  b.gripBall = -1;
  if (!goOn) return;
  b.resetStack(0, 5);
  b.gm.setGoalProcessing(true);
}

/** The one that is drawn in front of the other while two pets pull. */
export function inFrontOfOther(b: HandledPet): void {
  const they = other(b);
  if (they !== null) { they.drawnWith = null; they.drawnHow = -1; }
  b.drawnWith = b.about;
  b.drawnHow = b.about !== null ? 2 : -1;
  b.toSort = 1;
}

function startTug(b: HandledPet): void {
  b.gm.setGoalProcessing(false);
  b.mayLook = 0;
  b.tugged = 1;
  if (!pulledByHand(b) && Math.abs(b.getSpriteRotation1(b.sprite)) > 64) inFrontOfOther(b);
  const toy = pulledByHand(b) ? b.hangsFrom : other(b)?.getHangingSprite() ?? null, at = b.getSpriteLocation1(toy);
  b.tug = { toy, at, from: at, turned: b.getSpriteRotation1(b.sprite) };
  b.lookForward();
  b.eyeTrackSprite1(b.about, true);
  if (b.isThisADogLieDownNeutral(b.vm.startPose)) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushUAction(Act.riseToTug);
  }
  b.move = Act.tug;
  b.pushUAction(Act.attention);
  b.pushUAction(Act.tug);
  b.mapAndPlayPetSound(Voice.tugs);
  b.variant = 0;
  b.count = 0;
}

export function isTugged(b: HandledPet, enter: boolean, exit: boolean): void {
  const dice = chance(b);
  if (enter) startTug(b);
  if (exit) {
    b.drawnWith = null;
    b.drawnHow = -1;
    b.vm.turnsByItself = 1;
    if (![HandState.startsToHang, HandState.tugEnds, HandState.tugs].some((next) => next === b.sm.next)) endTug(b, false);
    return;
  }
  if (dice.percent(25)) b.mapAndPlayPetSound(Voice.tugs);
  const [gone, flags] = b.popScript();
  if (gone) return;
  const { tug } = b, byHand = pulledByHand(b);
  tug.at = b.getSpriteLocation1(tug.toy);
  const pull = angleFrom(tug.from, tug.at), far = distance(tug.from, tug.at);
  if (byHand ? !b.shl.leftDown && !b.shl.leftBefore : other(b)?.sm.cur !== HandState.tugs) {
    if (far <= 10 || b.move === Act.tugLoose) { endTug(b, true); return; }
    b.move = Act.tugWon + (byHand ? 1 : 0);
    b.newState(HandState.tugEnds);
    return;
  }
  const askew = Math.abs(normAngle(tug.turned - pull));
  if (byHand && ((askew > 90 && braced(b)) || far > 30)) { tornAway(b); return; }
  if (byHand) {
    if (far > 20 || askew > 60) {
      const to = pull + 128, now = tug.turned + 128;
      tug.turned = normAngle(now + Math.max(-2, Math.min(2, to - now)) - 128);
      tug.from = tug.at;
    }
    b.vm.turnsByItself = 0;
    const turn = b.vm.fudge.fudgers[Channel.Rotation]!;
    turn.setAimRate(600);
    turn.setAimTarget(tug.turned);
  }
  if (flags & 1 && !goOnTugging(b)) return;
  followToy(b);
}

/** The player has it. Some dogs do not let go, though, and hang from it. */
function tornAway(b: HandledPet): void {
  const { toy } = b.tug;
  b.detachSprites(NO_THROW, ANY_WAY);
  handTakes(b, toy);
  // (the original takes the answer to a question, yes or no, for the percentage)
  if (b.canISnagHang() && chance(b).percent(b.mapTraitToRange(Trait.playfulness, 75, 25) !== 0 && attributeOf(toy, Attr.body) !== 100 ? 1 : 0)) {
    b.about = toy;
    b.newState(HandState.startsToHang);
    return;
  }
  b.resetStack(1, 5);
  endTug(b, true);
}

/** Another movement. False: it has let go, or pulls the other now. */
function goOnTugging(b: HandledPet): boolean {
  const dice = chance(b), byHand = pulledByHand(b), they = isPet(b.about), { toy } = b.tug;
  if (dice.percent(byHand && b.count === 0 ? b.mapTraitToRange(Trait.playfulness, 20, 75) : b.mapTraitToRange(Trait.playfulness, 5, 30))) {
    if (byHand) { b.detachSprites(NO_THROW, ANY_WAY); handTakes(b, toy); }
    endTug(b, true);
    return false;
  }
  if (they && dice.percent(25)) { takeOver(b, toy); return false; }
  if (they && other(b)?.move !== Act.tugTheOther && dice.percent(50)) b.move = Act.tugHarder + (dice.percent(50) ? 0 : 1);
  else {
    b.move = Act.tug + (b.variant ? 8 : 0);
    b.variant = 0;
  }
  b.pushUAction(b.move);
  if (b.popScript()[0]) return false;
  b.count++;
  return true;
}

/** Now it is this one that pulls at the other. */
function takeOver(b: HandledPet, toy: Thing): void {
  other(b)?.detachSprites(NO_THROW, ANY_WAY);
  b.attachSprite(toy, b.mapFromUBall(3), 1, -1, b.about, 1, 0);
  b.mapAndPlayPetSound(Voice.tugs);
  b.pushUAction(Act.takeOverTug);
  b.newState(HandState.tugs);
}

/** The mouse is put there. (Only a script has one that can be moved.) */
export function putCursor(b: HandledPet, x: number, y: number): void {
  const run = b.pet.run as { at?: Point };
  if ('at' in run) run.at = [x, y];
}

/** Mouth and toy stay together: one of them moves. */
function followToy(b: HandledPet): void {
  const { toy } = b.tug, mouth = b.getBallPoint(b.sprite, b.mapFromUBall(3)), { shl } = b;
  if (pulledByHand(b)) {
    if (braced(b)) { moveBy(b, shl.handX - shl.handXBefore, shl.handY - shl.handYBefore); return; }
    b.setSpriteDrawPoint(toy, mouth[0], mouth[1]);
    putCursor(b, ...b.getSpriteLocation1(toy));
    moveBy(b, 0, 0);
    return;
  }
  const end = toy !== null && attributeOf(toy, Attr.body) === 100 && b.gripBall >= 0 ? b.getBallPoint(toy as never, b.gripBall) : b.getSpriteLocation1(toy);
  const dx = end[0] - mouth[0], dy = end[1] - mouth[1];
  const near = braced(b) && other(b)?.move !== Act.tugTheOther && Math.abs(dx) <= 5 && Math.abs(dy) <= 5;
  moveBy(b, near ? 0 : dx, near ? 0 : dy);
}

export function tugEnds(b: HandledPet, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = 0;
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.vm.resetLayeredAction(0);
    hush(b);
    b.pushUAction(b.move);
  }
  if (exit) { if (!b.happened) endTug(b, false); return; }
  const [gone, flags] = b.popScript();
  if (gone || !(flags & 1)) return;
  b.happened = 1;
  endTug(b, true);
}

/** All sounds that it makes stop. */
export function hush(b: HandledPet): void { b.pet.run.event?.(b.sprite, 'sound_stop_mine'); }

export function startsToHang(b: HandledPet, enter: boolean, exit: boolean): void {
  if (enter) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushUAction(Act.letGoAndHang);
  }
  if (exit) { if (b.sm.next !== HandState.hangsOnToy) endTug(b, false); return; }
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (flags & 1) b.newState(HandState.hangsOnToy); else b.snagHangDraw();
}
