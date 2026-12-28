// The hand picks a pet up, carries it about and puts it down or throws it. Also when a pet carries another: the one
// that is carried does the same things. And the way through the door that a pet is put down at.
import { tellGlobal } from '@/sim/session/tips';
import { clothedBallAt } from '../clothes/dressing';
import { takeOffByHand } from '../clothes/garment-toy';
import { clickInMouth, drawBeside, updateInMouth } from '../toys/holding';
import { lookOfCursor } from '@/sim/scene/cursor';
import { postPhoto } from '../scene/notices';
import * as sines from '../math/x87';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { cosT, normAngle, sinT, tdiv } from '@/sim/math/petmath';
import { middle, overlap, shifted } from '@/sim/toys/geometry';
import { clipToPlaypen } from '@/sim/toys/place';
import type { ToyRun, ToySprite } from '@/sim/toys/types';
import { Channel } from '../body/fudgers';
import { Word } from '../body/script-words';
import { petDraws, type Brain, type HandledPet, type PetDoor, type PetLedge } from './brain';
import { EmotionToken } from './emotions';
import { areWeAsleep } from './goal-manager';
import { GoalToken } from './goal-tokens';
import { ledgesHere } from './ledges';
import { angleFrom, distance, moveBy, pickOne, say } from './hand-and-pet';
import { inRect } from './noticing';
import { hitTest } from './petting';
import { AdjMatch, CURSOR, isBasketLike, isPet, isShelfHere, isSpriteInContainer, isToy, M_ALL, Match, T_GE, theCase, type Sprite, type Thing } from './sprites';
import { hush } from './tugging';
import { ANY_WAY, Act, Attr, CatAct, Emotion, Event, Goal, HandState, NO_THROW, Need, Priority, Species, State, Trait, Voice } from './words';

const chance = (b: HandledPet, use: 'held' | 'dropped' | 'door' = 'held'): ReturnType<typeof petDraws> => petDraws(b, use);
/** The scene's depth for what the hand holds, for a pet at the very back, and for one that has just been put down. */
const IN_THE_HAND = 10000, AT_THE_BACK = -30000, PUT_DOWN = 50, BEFORE_THE_CASE = 20000;
/** Balls of the body: those it is taken by, its nose, its mouth and its hind part. */
const Ball = { nose: 1, scruff: 2, mouth: 3, belly: 4, footLeft: 6, footRight: 8, bottom: 15 } as const;

const isCat = (b: HandledPet): boolean => b.getAdjValue(Attr.species) === Species.cat;
const fudger = (b: HandledPet, channel: number): HandledPet['vm']['fudge']['fudgers'][number] => b.vm.fudge.fudgers[channel]!;
const ballAt = (b: HandledPet, ball: number): [number, number] => b.getBallPoint(b.sprite, b.mapFromUBall(ball));
const placeOf = (b: HandledPet): [number, number] => b.getSpriteLocation1(b.sprite);
const turnedAs = (b: HandledPet): number => b.getSpriteRotation1(b.sprite);
/** The pet that carries it, and the one it carries itself. */
const carrierOf = (b: HandledPet): HandledPet | null => (b.carriedBy && isPet(b.carriedBy) ? (b.carriedBy.pet.brain as HandledPet | null | undefined) ?? null : null);
const carriedBy = (b: HandledPet): Sprite | null => b.carries || null;
const looksAfter = (b: HandledPet): boolean => b.babyId !== -1;
function onlyGoal(b: Brain, goal: GoalToken): void {
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.gm.addGoal(goal);
}

// ---------------------------------------------------------------- the hand takes it

interface ClickRun { readonly name?: string; readonly tick: number; readonly vars: { sUserGrab?: Sprite | null; sUserStop?: number; sUserStopSprite?: Sprite } }
const clicksOf = (b: HandledPet): ClickRun => b.pet.run as unknown as ClickRun;

/** Every frame: does the hand click on it? */
export function runClicks(b: HandledPet): void {
  clickInMouth(b.pet.run as never, b.pet.s);
  click(b);
  if (b.carriedBy && b.sm.cur !== State.held) b.newState(State.held);
}

function click(b: HandledPet): void {
  const { shl, pet: { run, s } } = b, scene = clicksOf(b), { vars } = scene, at: [number, number] = [shl.handX, shl.handY];
  if (b.heldBy !== null || (vars.sUserGrab ?? null) !== null || vars.sUserStop === scene.tick || !inRect(at, s.rect)) return;
  const left = shl.leftDown && !shl.leftBefore, right = shl.rightDown && !shl.rightBefore, undress = left && !right && scene.name === 'Clothes_Closet' && !b.behindDoor;
  const ball: number = undress ? clothedBallAt(b.pet.xb, s.rect, b.vm.nbs, at, 10) : hitTest(b, [...s.rect], at);
  if (ball < 0) return;
  if (run.area.includes(s)) { vars.sUserStop = scene.tick; vars.sUserStopSprite = s; }
  if (undress) takeOffByHand(run as never, b.pet as never, ball);
  if (!right || b.behindDoor || b.carriedBy) return;
  const kase = theCase(run)?.s;
  if (b.depth === AT_THE_BACK && isShelfHere(b) && kase && inRect(b.getDrawPoint(), kase.rect)) return;
  const size = tdiv(b.vm.nbs.pet_scale * 150, b.pet.xb.L.defaultScales[0]), [x, y] = ballAt(b, Ball.scruff), l = x - tdiv(size, 2), t = y - tdiv(size, 2);
  if (inRect(at, [l, t, l + size, t + size]) && letsItself(b)) {
    b.setGrabbing(CURSOR, 0);
    b.newState(State.held);
  }
}

/** A pet that walks in its sleep or rolls about is hard to take up. */
const letsItself = (b: HandledPet): boolean =>
  (b.sm.cur === HandState.sleepWalk ? chance(b).percent(10) : b.sm.cur === State.potatoBug ? chance(b).percent(20) : true);

export function setGrabbing(b: HandledPet, holder: Thing): void {
  const { s } = b.pet, { vars } = clicksOf(b);
  if (b.heldBy === CURSOR) vars.sUserGrab = null;
  if (holder === CURSOR) {
    vars.sUserGrab = s;
    b.depthBefore = (s as ToySprite).z;
    b.setZ(IN_THE_HAND);
    s.flag = true;
    b.drawnWith = null;
    b.drawnHow = -1;
  }
  if (holder === null) b.setZ(b.depthBefore);
  b.heldBy = holder;
}

/** What it holds goes first, then the pet itself goes where the hand is. */
export function followHand(b: HandledPet): void {
  updateInMouth(b.pet.run as never, b.pet.s);
  if (b.heldBy === CURSOR) setHoldPoint(b, b.shl.handX, b.shl.handY);
}

/** The place it is held by goes there: what it holds itself something with, or its middle. */
export function setHoldPoint(b: HandledPet, x: number, y: number): void {
  const [midX, midY] = middle(b.pet.s.rect), [heldX, heldY] = b.holdsBy > -1 ? b.getBallPoint(b.sprite, b.holdsBy) : [midX, midY];
  setDrawPoint(b, midX + x - heldX, midY + y - heldY);
}

export function setDrawPoint(b: HandledPet, x: number, y: number): void {
  const { s, run } = b.pet, [midX, midY] = middle(s.rect), vars = (s.vars ??= {}) as { moved?: boolean; grabRect?: number[] };
  s.rect = shifted(s.rect, x - midX, y - midY);
  vars.moved = true;
  vars.grabRect = [0, 0, 0, 0];
  if (run.area.includes(s)) clipToPlaypen(run as unknown as ToyRun, s as ToySprite);
}

// ---------------------------------------------------------------- it hangs from the hand

/** The sleepiness at which it sleeps, and at which it nods. */
const ASLEEP = 100, NODS = 50;

export function held(b: HandledPet, enter: boolean, exit: boolean): void {
  const size = ballSize(b, b.mapFromUBall(Ball.scruff)), carried = b.carriedBy !== 0, tame = b.getTraitValue2(b.sprite, Trait.kindness) === 100;
  if (enter) startToHang(b, carried, tame);
  if (exit) {
    b.stopAnySocialDiversion();
    if (!carried) lookOfCursor(b.pet.run).pushTransitionToNeutral(0);
    if (b.sm.next !== State.dropped) {
      fudger(b, Channel.Rotation).setDriftTarget(0);
      b.vm.turnsByItself = 1;
      fudger(b, Channel.Tilt).reset();
      fudger(b, Channel.Roll).reset();
    }
    b.vm.swing = null;
    b.setGrabbing(null, 0);
    return;
  }
  if (b.wasDropped || (!carried && !b.shl.rightDown)) { letGo(b); return; }
  let atDoor = false;
  const turn = fudger(b, Channel.Rotation);
  if (carried) {
    b.vm.turnsByItself = 0;
    turn.setAimTarget(normAngle(b.getSpriteRotation1(b.carriedBy as Sprite) + 64));
  } else if (isNearDoor(b)) {
    b.vm.turnsByItself = 0;
    turn.setAimTarget(turnedAs(b) > 0 ? 128 : -128);
    b.happened = 0;
    atDoor = true;
  } else if (!b.happened) {
    turn.setDriftTarget(chance(b).percent(50) ? chance(b).range(-3, -1) : chance(b).range(1, 3));
    b.happened = 1;
  }
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (flags & 1) hangOn(b, carried, tame, atDoor);
  const [x, y] = ballAt(b, Ball.scruff);
  if (!carried) { moveBy(b, b.shl.handX - x, b.shl.handY + tdiv(size, 2) - y); return; }
  // (its own ball by the carrier's number of a mouth: OB-33, kept)
  const [toX, toY] = b.getBallPoint(b.sprite, carrierOf(b)?.mapFromUBall(Ball.mouth) ?? -1);
  moveBy(b, toX - x, toY - y + (isCat(b) ? tdiv(size, 2) : 0));
}

const ballSize = (b: HandledPet, ball: number): number => ((b.pet.xb.base[ball]! + b.pet.xb.fat[ball]!) * b.vm.nbs.ball_scale) >> 8;

function letGo(b: HandledPet): void {
  b.resetStack(2, 5);
  b.vm.suppress = 1;
  b.newState(State.dropped);
}

function startToHang(b: HandledPet, carried: boolean, tame: boolean): void {
  b.gm.setGoalProcessing(false);
  b.cameToCase = 0;
  b.shl.lastPet = b.sprite;
  b.drawnWith = null;
  b.drawnHow = -1;
  b.mayLook = tame ? 0 : 1;
  b.happened = b.shakenInHand = b.drowsiness = b.strokedInBasket = 0;
  b.resetStack(2, 5);
  b.vm.suppress = 1;
  b.vm.target = null;
  b.noted = carried ? 0 : 1;
  if (!carried) {
    const cursor = lookOfCursor(b.pet.run);
    cursor.jumpCutToCursor(0);
    cursor.pushTransitionToNeutral(1);
  }
  if (b.getHangingSprite() !== null && b.holdsBy !== b.mapFromUBall(Ball.mouth)) b.detachSprites(50, ANY_WAY);
  // it lets go of a pet it carries, unless that is the baby it looks after
  if (carriedBy(b) && (!looksAfter(b) || b.findPetByDependentId(b.babyId) !== b.carries)) b.detachSprites(NO_THROW, ANY_WAY);
  if (isSpriteInContainer(b, b.sprite)) b.moveSpriteToHere(b.sprite);
  b.vm.resetLayeredAction(0);
  hush(b);
  if (areWeAsleep(b) && !looksAfter(b)) {
    b.vm.fudge.eyelids('closed');
    b.pushUAction(Act.takenUpAsleep);
    if (tame) b.mapAndPlayPetSound(Voice.snore);
    b.drowsiness = ASLEEP;
  } else if (b.getIsNewborn()) b.pushUAction(carried && !isInMouth(b) ? Act.babyHangs : Act.babyTakenUp);
  else b.pushUAction(Act.takenUp);
  b.vm.pushScriptElements(Word.EnableSwing, b.spriteToken(carried ? b.carriedBy as Sprite : b.cursorSprite), Word.End);
  b.vm.turnsByItself = 0;
  b.lookForward();
  b.count = b.variant = b.number = 0;
  // a baby that somebody else than its mother takes up calls for her
  if (b.getIsDependent() && (!carried || b.carriedBy !== b.findPetByDependentId(b.motherId))) b.iLoveYouMom(Goal.FollowSprite);
}

/** The pet that carries it has it between its teeth; true too when nobody is known to carry it. */
const isInMouth = (b: HandledPet): boolean => { const c = carrierOf(b); return c === null || c.holdsBy === b.mapFromUBall(Ball.mouth); };

/** The baby it looks after is not with it, and far off. */
function isBabyFar(b: HandledPet): boolean {
  const baby = b.findPetByDependentId(b.babyId);
  return baby !== carriedBy(b) && distance(b.getSpriteLocation1(baby), placeOf(b)) > b.reach * 2;
}

const isFearless = (b: HandledPet): boolean => b.getTraitValue2(b.sprite, Trait.confidence) === 100;

/** Another movement while it hangs. */
function hangOn(b: HandledPet, carried: boolean, tame: boolean, atDoor: boolean): void {
  const dice = chance(b), { fudge } = b.vm;
  const afraid = b.getOverallEmotionValue(Emotion.afraid) > 50 || (dice.percent(b.mapTraitToRange(Trait.confidence, 25, 0)) && !isFearless(b));
  const angry = b.getOverallEmotionValue(Emotion.angry) > 50;
  const willful = b.getTraitValue2(b.sprite, Trait.independence) >= 50 && dice.percent(90);
  if (tame) b.drowsiness = dice.percent(65) ? ASLEEP : 65;
  if (looksAfter(b) && isBabyFar(b)) {
    b.mapAndPlayPetSound(Voice.grumble);
    b.pushUAction(Act.reachForBaby);
    if (b.count >= 1) { b.number2 = 1; letGo(b); }
  } else if (carried) {
    fudge.eyelids('closed');
    b.pushUAction(b.getIsNewborn() && !isInMouth(b) ? Act.babyCarried : Act.babyHangs);
    b.number = 0;
  } else if (b.getIsNewborn()) { fudge.eyelids('closed'); b.pushUAction(Act.babyHangs); }
  else hangGrown(b, afraid, angry, willful, atDoor);
  b.count += 1;
  b.shakenInHand = 0;
}

/** It is afraid, cross, or wants down by now; or it gets sleepy. */
function hangGrown(b: HandledPet, afraid: boolean, angry: boolean, willful: boolean, atDoor: boolean): void {
  const dice = chance(b), { fudge } = b.vm, dog = !isCat(b) && b.getAdjValue(Attr.species) === Species.dog, isLong = b.count > 10;
  const wriggle = (): void => { b.pushUAction(Act.wriggle); b.number = 0; };
  if ((afraid || (willful && isLong) || atDoor) && dice.percent(90) && b.drowsiness === 0) {
    if (afraid) { fudge.eyelids('sad'); say(b, dice, [Voice.whimper, dog ? Voice.whine : Voice.cry, Voice.yip]); }
    else if (dice.percent(50)) { fudge.eyelids('mean'); b.mapAndPlayPetSound(Voice.grumble); }
    wriggle();
    return;
  }
  if (!afraid && (angry || (atDoor && b.count > 4)) && dice.percent(75) && b.drowsiness === 0) {
    fudge.eyelids('mean');
    say(b, dice, [Voice.growl, Voice.mean, dog ? Voice.snarl : Voice.hiss]);
    wriggle();
    return;
  }
  if (b.shakenInHand) {                                          // it was shaken
    const frightened = dice.percent(b.mapTraitToRange(Trait.confidence, 100, 0)) && !isFearless(b);
    b.emotions.addEmotion(new EmotionToken(frightened ? Emotion.afraid : Emotion.angry, CURSOR, CURSOR, 0, 90));
    say(b, dice, [Voice.whimper, Voice.wail, Voice.grumble]);
    struggle(b);
    return;
  }
  if ((willful || isLong) && dice.percent(75) && b.drowsiness === 0) {
    if (dice.percent(30)) b.mapAndPlayPetSound(Voice.grumble);
    struggle(b);
    return;
  }
  b.number += 1;
  if (b.number === 5 && dice.percent(tdiv(100 - b.getPetBiorhythm2(Need.age), 3))) {
    b.drowsiness = Math.min(b.drowsiness + 50, ASLEEP);
    b.number = 0;
  }
  if (b.drowsiness === ASLEEP) {
    fudge.eyelids('closed');
    b.lookForward();
    b.pushUAction(Act.hangAsleep);
    if (dice.percent(20)) b.mapAndPlayPetSound(Voice.snore);
    else if (dice.percent(20)) b.mapAndPlayPetSound(Voice.snort);
    else if (dice.percent(10)) { fudge.eyelids('tired'); b.drowsiness = 0; }
  } else if (b.drowsiness >= NODS) { fudge.eyelids('tired'); b.pushUAction(Act.hangTired); } else b.pushUAction(Act.hang);
}

function struggle(b: HandledPet): void {
  b.vm.fudge.eyelids('mean');
  b.pushUAction(Act.struggle);
  b.number = 0;
  b.drowsiness = 0;
}

// ---------------------------------------------------------------- what is where it is put down

/** Near the door of the case, or one of the scene. */
function isNearDoor(b: HandledPet): boolean {
  const door = b.pickDoor();
  return door !== null && distance(placeOf(b), middle(door.rect)) < 75;
}

class BasketMatch extends Match { protected override test(s: Sprite): boolean { return isBasketLike(s); } }

function basketThere(b: HandledPet): Sprite | null {
  const at = placeOf(b);
  return b.areaCollectHosts(new BasketMatch(), 0).find((basket) => { const [l, t, r, bottom] = b.getSpriteDrawRect1(basket); return inRect(at, [l, t - 50, r, bottom - 50]); }) ?? null;
}

/** A ledge that both its front feet are over. */
function ledgeThere(b: HandledPet): PetLedge | null {
  const [left] = ballAt(b, Ball.footLeft), [right, foot] = ballAt(b, Ball.footRight), over = (x: number, l: PetLedge): boolean => l.rect[0] - 20 < x && x < l.rect[2] + 20;
  return ledgesHere(b.pet.run).find((l) => over(left, l) && over(right, l) && l.rect[1] - 150 < foot && foot < l.rect[1]) ?? null;
}

const SOFT = new AdjMatch(M_ALL, [[Attr.size, T_GE, 75], [Attr.soft, T_GE, 75]]);
function pillowThere(b: HandledPet): Sprite | null {
  const x = b.getDrawPoint()[0], y = b.pet.s.rect[3] + 15;
  return b.areaCollectHosts(SOFT, 0).find((p) => { const [l, t, r, bottom] = b.getSpriteDrawRect1(p); return inRect([x, y], [l, t, r, bottom + 40]); }) ?? null;
}

/** A clumsy pet lands among the toys, and they roll away. */
function scatterToys(b: HandledPet): void {
  const at = placeOf(b), { run } = b.pet;
  for (const t of b.getAllToys(null, true, true)) {
    if (t === null || b.getDistanceToSprite1(t) >= 100 || !run.area.includes(t) || !isToy(t) || !(t.vars?.grabbable ?? true)) continue;
    const [x, y] = b.getSpriteLocation1(t), dx = x - at[0], dy = y - at[1], vars = (t.vars ??= {}) as { heading?: number; speed?: number };
    vars.heading = dx === 0 && dy === 0 ? 0 : sines.atan2(dy, dx);
    vars.speed = 5;
    b.setUsed(t);
  }
}

// ---------------------------------------------------------------- it is dropped

/** Something the hand did is over: it goes on with what it was at. */
const goOn = (b: HandledPet, afresh: boolean): void => { if (afresh && !b.gm.processing) b.gm.setGoalProcessing(true); else b.gm.setPlanStepStatus(3); };

export function dropped(b: HandledPet, enter: boolean, exit: boolean): void {
  const atCase = b.isSpriteJuxtaposedWithShelf1(b.sprite, true);
  if (enter && startToFall(b, atCase)) return;
  if (exit) {
    b.stopAnySocialDiversion();
    b.drowsiness = 0;
    b.justLetGo = 0;
    b.setZ(PUT_DOWN);
    return;
  }
  if (!enter) b.justLetGo = 0;
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (b.getIsNewborn()) sinkDown(b);
  if (atCase) b.setZ(BEFORE_THE_CASE);
  if (b.cued(0)) {
    b.droppedOn = pillowThere(b);
    if (b.droppedOn !== null) { drawBeside(b.droppedOn, b.sprite, 0); b.setUsed(b.droppedOn); }
  }
  if (b.cued(6) && b.getTraitValue2(b.sprite, Trait.acrobatics) === 0) {
    b.droppedOn = pillowThere(b);
    if (b.droppedOn === null) { b.detachSprites(NO_THROW, ANY_WAY); scatterToys(b); }
  }
  if (!(flags & 1)) return;
  if (b.move === Act.fall) {
    const [, top, , bottom] = b.pet.s.rect, [x, y] = b.getDrawPoint(), above = b.areaHorizonAt(x, y) - y;
    b.move = above > tdiv(bottom - top, 3) || atCase || (b.sprite.vars?.speed ?? 0) > 10 ? Act.fall : Act.landFromFall;
    b.pushUAction(b.move);
    b.popScript();
  } else if (b.drowsiness !== ASLEEP && !b.getIsNewborn() && b.gm.activeGoalToken().goal !== Goal.PutToBed) b.newState(HandState.givesWay);
  else goOn(b, true);
}

/** What becomes of it where it was let go. True: it does something else than fall. */
function startToFall(b: HandledPet, atCase: boolean): boolean {
  b.move = 0;
  fudger(b, Channel.Rotation).setDriftTarget(0);
  b.vm.turnsByItself = 1;
  b.mayLook = 1;
  b.justLetGo = 1;
  b.place = ballAt(b, Ball.bottom);
  if (b.amIHostChar() && isNearDoor(b)) hostLeaves(b);
  const abandoned = looksAfter(b) && dropMother(b);
  if (b.getIsNewborn()) {
    const mother = b.findPetById(b.motherId)?.sprite ?? null;
    if (distance(placeOf(b), b.getSpriteLocation1(mother)) > tdiv(b.reach, 2)) b.iLoveYouMom(Goal.GoToSprite);
  }
  if (b.getIsDependent() && isNearDoor(b) && !b.wasDropped) {
    tellGlobal(b.pet.run, 18);
    b.iLoveYouMom(Goal.EnterPetDoor);
    if (b.getIsInfant()) onlyGoal(b, new GoalToken(Goal.Pause, Priority.must, null, null, 5));
  }
  if (isNearDoor(b) && !b.getIsDependent() && !abandoned && !b.amIHostChar()) {
    b.vm.turnsByItself = 1;
    fudger(b, Channel.Rotation).setFudgerNow(128);
    b.popScript();
    if (looksAfter(b)) b.variant = 1;                       // it takes the baby with it
    b.newState(State.enterDoor);
    return true;
  }
  const basket = basketThere(b);
  if (basket !== null && b.getInitialBasketPeekType(basket) && !b.getIsDependent() && !looksAfter(b)) {
    b.about = basket;
    b.newState(HandState.droppedInBasket);
    return true;
  }
  const ledge = b.ledge = ledgeThere(b);
  if (ledge !== null && ledge.rect[0] <= ledge.rect[2] && ledge.rect[1] <= ledge.rect[3] && !b.getIsNewborn() && !looksAfter(b)) {
    if (!ledge.interested.includes(b.sprite)) ledge.interested.push(b.sprite);
    b.newState(HandState.droppedOnLedge);
    return true;
  }
  if (looksAfter(b)) {
    const baby = b.findPetById(b.babyId)?.sprite;
    if (baby && baby === b.carries) onlyGoal(b, new GoalToken(Goal.CarryPet, Priority.must, null, baby, 1));
  }
  fallAsThrown(b, atCase);
  return false;
}

/** A host that is put down at the door goes home. */
function hostLeaves(b: HandledPet): void {
  b.place = b.getAnyOffEdgePoint(b.sprite);
  b.setDockSpot(...b.place);
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.detachSprites(5, ANY_WAY);
  b.notedToo = 1;
  b.gm.addGoal(new GoalToken(Goal.GoToSprite, Priority.must, b.dockSpot, null, b.reach));
}

/** One that looks after a baby goes back to it, or takes it along through the door: true then. */
function dropMother(b: HandledPet): boolean {
  const baby = b.findPetById(b.babyId), it = baby?.sprite ?? null;
  if (!isNearDoor(b)) {
    if (distance(placeOf(b), b.getSpriteLocation1(it)) > 2 * b.reach) b.gm.addGoal(new GoalToken(Goal.GoToSprite, Priority.must, null, it));
    return false;
  }
  if (it === carriedBy(b)) return false;
  tellGlobal(b.pet.run, 19);
  if (baby === null) return true;
  if (baby.getIsInfant()) {
    baby.gm.deleteAllGoalsBeyondIndex(-1, false);
    baby.detachSprites(NO_THROW, ANY_WAY);
    baby.gm.addGoal(new GoalToken(Goal.Pause, Priority.must, null, null, 5));
  }
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.lookAtUser();
  b.gm.addGoal(new GoalToken(Goal.EnterPetDoor, Priority.must, null, it));
  b.gm.addGoal(new GoalToken(Goal.CarryPet, Priority.now, null, it, 0, 1));
  return true;
}

/** How it falls and lands, by how fast the hand moved. */
function fallAsThrown(b: HandledPet, atCase: boolean): void {
  const { shl } = b, dx = shl.handX - shl.handXBefore, dy = shl.handY - shl.handYBefore, thrown = distance([dx, dy], [0, 0]), grown = !b.getIsNewborn(), cat = isCat(b);
  let speed = thrown, atWall = false;
  if (cat && grown && thrown > 40 && thrown < 150) {
    // OB-34: the original goes on with how far to the right the hand moved, so to the left is never fast
    speed = isOn(fixesOf(b.pet.run), 'OB-34') ? Math.abs(dx) : dx;
    const lands = placeOf(b)[0] + 3 * dx, [left, , right] = b.pet.run.playpen, turned = turnedAs(b);
    atWall = (turned > 0 && Math.abs(lands - left) < b.reach) || (turned < 0 && Math.abs(lands - right) < b.reach);
  }
  if (!atWall) b.vm.pushScriptElements(Word.ThrowMe, Word.End);
  const [, top, , bottom] = b.pet.s.rect, [x, y] = b.getDrawPoint();
  const upwards = Math.abs(angleFrom([shl.handXBefore, shl.handYBefore], [shl.handX, shl.handY])) > 80;
  if (b.areaHorizonAt(x, y) - y > tdiv(bottom - top, 2) || atCase || (upwards && speed > 50)) {
    b.move = Act.fall;
    b.pushUAction(Act.fall);
  }
  if (atWall) { hitWall(b); return; }
  if (b.move === Act.fall) return;
  if (cat && grown && Math.abs(speed) > 30) { b.pushCatAction(pickOne(chance(b, 'dropped'), [CatAct.twistInAir, CatAct.twistInAirToo])); return; }
  const low = b.pet.run.playpen[3] - placeOf(b)[1] < b.height * 4;
  if (!low && grown && landsBadly(b)) { b.pushUAction(Act.landBadly); return; }
  if (b.drowsiness === ASLEEP) {
    b.pushUAction(Act.putDownAsleep);
    onlyGoal(b, new GoalToken(Goal.Sleep, Priority.urgent, null, null, 1, 1, 0));
    return;
  }
  if (grown) { b.pushUAction(Act.landOnFeet); return; }
  b.vm.fudge.eyelids('closed');
  if (b.notedToo === 1) { b.notedToo = 0; b.pushUAction(Act.babyLeaves); }
  else if (b.noted === 1) { b.noted = 0; b.pushUAction(Act.putDownAsleep); }
  else b.pushUAction(Act.babyPutDown);
}

/** A newborn sinks into its place, a pixel a frame. */
function sinkDown(b: HandledPet): void {
  b.vm.fudge.eyelids('closed');
  if (b.move === Act.fall || b.move === Act.landFromFall || b.isSpriteAboveHorizon1(b.sprite)) return;
  b.place = [b.place[0], b.place[1] + 1];
  const [x, y] = ballAt(b, Ball.bottom);
  moveBy(b, b.place[0] - x, b.place[1] - y);
}

/** The clumsy, the full, the fat, and now and then a lazy cat. */
function landsBadly(b: HandledPet): boolean {
  const dice = chance(b, 'dropped'), trait = (t: number): number => b.getTraitValue2(b.sprite, t), fat = b.getPetBiorhythm2(Need.fatness);
  if (trait(Trait.acrobatics) === 0) return true;
  if (b.getPetBiorhythm2(Need.fullness) > 98 && dice.percent(10)) return true;
  if (fat > 75 && dice.percent(Math.trunc(10 * (fat * 0.01)))) return true;
  return isCat(b) && dice.percent(25) && trait(Trait.energy) < 20 && trait(Trait.playfulness) > 80 && trait(Trait.independence) < 20;
}

/** A cat that is thrown against the side of the scene gets there with its feet first and slides down. */
function hitWall(b: HandledPet): void {
  b.vm.swing = null;
  fudger(b, Channel.MoveX).reset();
  fudger(b, Channel.MoveY).reset();
  const [left, , right] = b.pet.run.playpen, isLeft = turnedAs(b) > 0;
  b.vm.pushScriptElements(Word.AlignFudgerSetup, Channel.Rotation, isLeft ? 64 : -64, Word.AlignFudgerSetup, Channel.Roll, 0, Word.AlignFudgerSetup, Channel.Tilt, 0,
    Word.AlignBallSetup, b.mapFromUBall(Ball.belly), isLeft ? left + 4 : right - 4, placeOf(b)[1] + b.height, Word.End);
  b.pushCatAction(CatAct.hitWall);
  b.pushCatAction(CatAct.slideDownWall);
  say(b, chance(b, 'dropped'), [Voice.yip, Voice.growl, Voice.grumble, Voice.wail]);
}

// ---------------------------------------------------------------- put down: it makes room, and settles

/** They stand in each other's way, on the screen. */
function isTooClose(b: HandledPet, pet: Sprite): boolean {
  if (b.hostAlpoOf(pet) !== null) return false;
  const mine = b.getSpriteDrawRect1(b.sprite), its = b.getSpriteDrawRect1(pet), screen = b.screen();
  return overlap(mine, its) && its[3] - mine[1] > 50 && (inRect(middle(mine), screen) || inRect(middle(its), screen));
}

export function givesWay(b: HandledPet, enter: boolean, exit: boolean): void {
  const idle = !b.gm.processing;
  if (enter) {
    b.happened = 0;
    // OB-370: of the pets that are not directly in the scene the original looks at the first only
    const others = b.getOtherPetSprites(-1), all = [...b.otherPets(), ...(isOn(fixesOf(b.pet.run), 'OB-370') ? others : others.slice(0, 1))];
    b.tooClose = all.find((p) => p !== b.sprite && p !== b.carries && isTooClose(b, p)) ?? null;
    if (b.tooClose !== null) {
      b.setHeadTracking(1, b.tooClose, 0, 2500, 0);
      b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(9));
    } else if (idle && settles(b)) return;
  }
  if (exit) { if (b.tooClose === null) b.stopAnySocialDiversion(); return; }
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (flags & 1 && b.tooClose !== null) {
    if (isTooClose(b, b.tooClose)) {
      b.pushUAction(b.getIsAdult() ? Act.stepForward : Act.childStepsForward);
      if (b.popScript()[0]) return;
    } else b.tooClose = null;
  }
  if (b.tooClose === null && !b.happened) { b.happened = 1; goOn(b, idle); }
}

/** True: it goes to sleep on the pillow it was dropped on. */
function settles(b: HandledPet): boolean {
  const dice = chance(b, 'dropped'), pillow = b.droppedOn, tired = b.getPetBiorhythm2(Need.energy);
  b.droppedOn = null;
  if (pillow !== null && b.gm.activeGoalToken().priority <= Priority.urgent) {
    b.gm.addGoal(new GoalToken(Goal.Sleep, Priority.urgent, pillow, null, tired < 40 ? 1 : 0, 0, 1));
    goOn(b, true);
    return true;
  }
  b.mayLook = 1;
  const [left, , right] = b.pet.run.playpen, isLeft = placeOf(b)[0] < left + tdiv(right - left, 2) ? 1 : 0;
  if (Math.abs(turnedAs(b)) > 96 && dice.percent(75)) {
    b.pushUAction((tired >= 50 ? Act.turnBack : Act.turnBackTired) + isLeft);
    b.pushUAction(Act.settle);
  } else if (dice.percent(75)) b.pushUAction(Act.straighten);
  return false;
}

// ---------------------------------------------------------------- through the door

const isMine = (b: HandledPet, who: unknown): boolean => who === b || who === b.sprite;

export function entersDoor(b: HandledPet, enter: boolean, exit: boolean): void {
  const door = b.pickDoor(), { shl } = b, vm = b.vm;
  let baby: HandledPet | null = null;
  if (!exit && looksAfter(b)) {
    baby = b.findPetById(b.babyId);
    if (carriedBy(b) !== (baby?.sprite ?? null)) { b.gm.setPlanStepStatus(4); return; }   // she has left it behind
  }
  if (door === null) return;
  if (enter) startThroughDoor(b, door);
  if (exit) return;
  if (b.happened) {
    if (shl.dialogsOpen) return;
    b.drawnWith = null;
    b.drawnHow = -1;
    b.enterBackyard();
    return;
  }
  const [x, y] = middle(door.rect);
  if (x !== b.place[0] || y !== b.place[1]) {            // the case has moved: it goes along
    const [mineX, mineY] = placeOf(b);
    b.alpoSetDrawPoint(mineX + x - b.place[0], mineY + y - b.place[1]);
    b.clipRect = [...door.rect];
    b.place = [x, y];
  }
  const [gone, flags] = b.popScript();
  if (gone || !(flags & 1)) return;
  if (b.move === Act.bumpIntoDoor) {
    b.gm.setGoalProcessing(true);
    b.gm.setPlanStepStatus(4);
    return;
  }
  if (b.move === Act.walkToDoor && door.locked && !looksAfter(b)) { bumpInto(b); return; }
  b.move = Act.stepForward;
  b.pushUAction(Act.stepForward);
  const takesBaby = baby !== null && b.variant ? baby : null, tilt = fudger(b, Channel.Tilt);
  if (b.count === 1) {
    door.moveAlpoInside(b);
    vm.turnsByItself = 0;
    fudger(b, Channel.Rotation).setDriftTarget(2);
    door.setOpen(0, 1);
    if (isMine(b, shl.lastPet)) shl.lastPet = b.getOtherSuitablePet();
    if (takesBaby) takesBaby.isOut = 0;
    b.isOut = 0;
    postPhoto(b.pet.run);
    for (const pet of takesBaby ? [b, takesBaby] : [b]) b.pushEventToAllPetz(Event.putAway, pet.sprite, pet.sprite, pet.sprite);
  }
  if (b.count === 0) {
    for (const pet of takesBaby ? [b, takesBaby] : [b]) { pet.behindDoor = 1; pet.setClip(door.rect, -32000, 0); }
    fudger(b, Channel.Rotation).setFudgerNow(128);
    tilt.aimOff = 0;
    tilt.setAimTarget(10);
    if (shl.place) {
      for (const size of [Channel.BallScale, Channel.PetScale]) {       // it grows smaller
        fudger(b, size).setDefaultAimRate(200, 3, 90, 0);
        fudger(b, size).aimOff = 0;
        fudger(b, size).setAimTarget(-30);
      }
    }
    door.setOpen(2, 1);
  } else if (!overlap(door.rect, b.getSpriteDrawRect1(b.sprite))) b.happened = 1;
  b.count++;
}

function startThroughDoor(b: HandledPet, door: PetDoor): void {
  const fromHand = !b.gm.processing;
  if (!looksAfter(b)) b.detachSprites(75, 90);
  b.count = 0;
  b.happened = 0;
  b.gm.setGoalProcessing(false);
  if (fromHand) { b.resetStack(2, 5); b.supressNextAutoTransition(); }
  const [x, y] = middle(door.rect);
  b.lookForward();
  b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, 2000, Word.SetFudgerTarget, Channel.Rotation, turnedAs(b) > 0 ? 128 : -128,
    Word.AlignBallSetup, b.mapFromUBall(Ball.nose), x, fromHand ? y + 20 : y - 20, Word.End);
  b.move = fromHand ? Act.fromHandToDoor : Act.walkToDoor;
  b.pushUAction(b.move);
  b.place = [x, y];
}

/** The door is locked: its nose hits it, and gives the case a push. */
function bumpInto(b: HandledPet): void {
  b.resetStack(2, 5);
  b.supressNextAutoTransition();
  b.move = Act.bumpIntoDoor;
  b.pushUAction(Act.bumpIntoDoor);
  const way = normAngle(turnedAs(b));
  b.detachSprites(75, 90);
  const kase = theCase(b.pet.run) as unknown as { setVelocity(x: number, y: number): void; playCaseSound(run: unknown, sound: number): void };
  kase.setVelocity(-tdiv(sinT(way) * 25, 256) + 0, tdiv(cosT(way) * 25, 256));
  kase.playCaseSound(b.pet.run, 5 + chance(b, 'door').int(7));
  b.popScript();
}

