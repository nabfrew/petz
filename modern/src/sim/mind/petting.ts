// The hand strokes a pet: where, how the pet likes it, and what it learns from it.
//
// A pet that is stroked goes through moods, from pleased to overjoyed, and back when the hand stops. Paws, feet and
// tail it does not like. While it sits on a ledge or in a basket it does not turn to the hand; only the hand moves then.
import { tellGlobal } from '@/sim/session/tips';
import { lookOfCursor } from '@/sim/scene/cursor';
import { looksOf, ruffle, smooth } from '../draw/fur';
import { vetRecord } from '../pet/petinit';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type HandledPet } from './brain';
import { EmotionToken } from './emotions';
import { GoalToken } from './goal-tokens';
import { Taste } from './genes';
import { inRect } from './noticing';
import { CURSOR, getWhatThisSpriteIsHolding, isBasketLike, theCase, type Point, type Rect, type Thing } from './sprites';
import { ANY_WAY, Act, Attr, CatAct, DogAct, Emotion, Goal, HandState, NO_THROW, Need, Priority, Species, Spot, State, Trait, Voice } from './words';
import { distance, handAt, isBrush, pickOne, say } from './hand-and-pet';

const chance = (b: HandledPet): ReturnType<typeof petDraws> => petDraws(b, 'petting');
/** Another pet is being stroked. */
const OTHER_PETTED = 43;

/** How far stroking has brought a pet. */
const Mood = { upset: 1, pleased: 2, happy: 3, lolls: 4, bliss: 5, overjoyed: 6 } as const;
/** As many of its last moods count as it takes for it to be brought on. */
const REMEMBERED = 10;

/**
 * The mood it was in so many looks ago. 0: it has not been stroked for that long, or never (a pet that sits on a ledge
 * is asked before its first stroking has begun).
 */
const mood = (b: HandledPet, ago = 0): number => b.petting.moods[ago] ?? 0;
function setMood(b: HandledPet, now: number): void { b.petting.moods = [now, ...b.petting.moods.slice(0, REMEMBERED - 1)]; }

const isCat = (b: HandledPet): boolean => b.getAdjValue(Attr.species) === Species.cat;
const isDog = (b: HandledPet): boolean => b.getAdjValue(Attr.species) === Species.dog;
export const isPetted = (b: HandledPet): boolean => b.sm.cur >= HandState.petted && b.sm.cur <= HandState.upset;
const holdsBrush = (b: HandledPet): boolean => isBrush(getWhatThisSpriteIsHolding(b, CURSOR));
/** Something it must do now, which stroking does not stop. */
const isBusy = (b: HandledPet): boolean => b.gm.getCurrentGoalOf(-1, null, null, Priority.now) !== null;

// ---------------------------------------------------------------- where the hand is

/** What part of the body each ball belongs to, for stroking; the first is for no ball. */
const CAT_SPOTS = [0, 4, 4, 6, 7, 2, 2, 2, 2, 1, 1, 1, 1, 6, 6, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 7, 7, 1, 1, 2, 2, 2, 6, 6, 3, 3, 2, 2, 2, 2, 2, 4, 4, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4,
  2, 2, 1, 1, 1, 1, 1, 1, 3, 3] as Spot[];
const DOG_SPOTS = [0, 4, 1, 1, 1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 4, 1, 1, 1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 6, 7, 2, 2, 1, 2, 2,
  1, 2, 5, 5, 5, 5, 5, 5, 2, 2] as Spot[];

/** The frontmost ball of the body at a place on the screen, -1 for none. */
export function hitTest(b: HandledPet, rect: Rect, [x, y]: Point): number {
  const { xb } = b.pet, { L } = xb, { balls, radii, bbox } = xb.getCartesian(b.vm.nbs), dx = rect[0] - bbox[0]!, dy = rect[1] - bbox[1]!;
  for (let j = L.numBallz + L.numAddBallz - 1; j >= 0; j--) {
    const i = xb.order[j]!, at = balls[i], r = radii[i]!;
    if (!at || (i >= xb.nb && xb.addActive[i - xb.nb]! <= 0) || L.omit[i]) continue;
    if (Math.abs(at[0]! + dx - x) < r && Math.abs(at[1]! + dy - y) < r) return i;
  }
  return -1;
}

/** The ball that the hand strokes, or that of `nobody`. */
export function pettedBall(b: HandledPet): number {
  const nobody = b.mapFromUBall(0), holds = b.userGrabSprite, at = handAt(b);
  if (!b.shl.leftDown || (holds !== null && !isBrush(holds))) return nobody;
  if (b.isShelfHere() && b.getIsBehindCase() && inRect(at, b.spriteRect(theCase(b.pet.run)?.s ?? null))) return nobody;
  const ball = hitTest(b, b.getSpriteDrawRect1(b.sprite), at);
  return ball < 0 || ball >= b.mapFromUBall(30) || ball === b.mapFromUBall(21) || ball === b.mapFromUBall(20) ? nobody : ball;
}

function pettedSpot(b: HandledPet): Spot {
  const at = pettedBall(b) + 1, spots = isCat(b) ? CAT_SPOTS : isDog(b) ? DOG_SPOTS : null;
  return spots?.[at] ?? Spot.body;
}

/** How far the hand has moved since a while ago. */
const handMoved = (b: HandledPet): number => (b.petting.from === null ? 1 : distance(handAt(b), b.petting.from));

/** The hand has gone, holds still or let go of the button. */
function hasStopped(b: HandledPet): boolean {
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite), { shl } = b;
  if (handMoved(b) === 0 && !holdsBrush(b)) return true;
  const pressed = shl.leftDown || shl.leftBefore || shl.left2Before || shl.left3Before;
  return !(pressed && inRect(handAt(b), [left - 10, top - 10, right + 10, bottom + 10]));
}

// ---------------------------------------------------------------- what the hand shows

/** Gestures of the hand, for its own sprite. */
const Gesture = { stops: 4, stopsToo: 5, strokes: 10, ruffles: 11, scratches: 14 } as const;

function gesture(b: HandledPet, which: number): void {
  const { run } = b.pet, first = which === Gesture.strokes ? 10 : 14;
  run.event?.(null, 'cursor.playSoundIndex', first + chance(b).int(4), 0, 100, 0, 0);
  lookOfCursor(run).pushStoredAction(which);
}

/** Every other frame in which it is done with the last, the hand makes a movement that suits the place. */
function moveHand(b: HandledPet): void {
  const cursor = lookOfCursor(b.pet.run);
  if (!cursor.isCursorStackEmpty() || holdsBrush(b)) return;
  const spot = pettedSpot(b);
  b.strokedSpot = spot;
  if (!b.handPauses) { if (spot !== Spot.nowhere) b.handPauses = 1; return; }
  b.handPauses = 0;
  if (spot === Spot.nowhere) { for (const g of [Gesture.stops, Gesture.stopsToo]) cursor.pushStoredAction(g); return; }
  const pleased = mood(b) === Mood.pleased;
  gesture(b, spot === Spot.body ? Gesture.strokes : spot === Spot.chin ? (pleased ? Gesture.scratches : Gesture.strokes)
    : spot === Spot.paw || spot === Spot.foot ? (pleased ? Gesture.ruffles : Gesture.strokes) : Gesture.ruffles);
}

export function smoothFur(b: HandledPet): void {
  const looks = looksOf(b);
  if (looks !== null) smooth(looks);
}

/** The fur stands on end where the hand is, and lies down again where it was. */
function ruffleFur(b: HandledPet): void {
  const ball = pettedBall(b), nobody = b.mapFromUBall(0), { strokedBalls: balls, ruffled: fuzz } = b;
  if (ball !== balls[0] && ![10, 11, 12, 13, 14].some((n) => ball === b.mapFromUBall(n))) {
    balls.splice(0, 3, ball, balls[0]!, balls[1]!);
    fuzz.splice(1, 2, fuzz[0]!, fuzz[1]!);
  }
  fuzz[0]! += 1;
  if (fuzz[0]! > 7) fuzz[0]! -= 2;
  for (const k of [1, 2]) fuzz[k] = Math.max(0, fuzz[k]! - 1);
  smoothFur(b);
  const looks = looksOf(b);
  if (looks !== null) for (const k of [0, 1, 2]) if (balls[k] !== nobody) ruffle(looks, balls[k], fuzz[k]);
}

// ---------------------------------------------------------------- what a pet learns

/** What it was just doing was good (or not); and so was whatever it holds. */
export function learn(b: HandledPet, about: GoalToken, good: unknown, trifle: unknown, told: unknown): void {
  const { goal } = about;
  if (goal === -1 || (b.gm.registry.goal(goal) as { remembered?: unknown } | null)?.remembered) {
    b.reinforceAssociation(about, good, trifle);
    if (good && !trifle && told) tellGlobal(b.pet.run, 14);
  }
  const held = b.getControlSprite();
  if (held === null || held === about.pt.sp1) return;
  const thing = new GoalToken();
  thing.sp1 = held;
  b.reinforceAssociation(thing, good, trifle);
}

/** It is rewarded: with sp1, by sp2. trifle: a little thing, that mostly passes unnoticed. `really`: sp1 is nobody, but was meant to be somebody. */
export function reward(b: HandledPet, sp1: Thing, sp2: Thing, trifle: unknown, told: unknown, really = false): void {
  if (sp1 === null && sp2 === null && !really) return;
  if (trifle && petDraws(b, 'reward').percent(95)) return;
  learn(b, b.gm.activeGoalToken(), true, trifle, told);
  const them = new GoalToken();
  them.sp1 = sp1;
  them.sp2 = sp2;
  learn(b, them, true, trifle, told);
  if (!trifle) b.emotions.addEmotion(new EmotionToken(Emotion.craving, sp1, sp2 === b.sprite ? CURSOR : sp2, 0, 100));
}

const DAY = 86400;
export function playedWith(b: HandledPet): void {
  const now = b.timeNow(), info = b.petzinfo;
  if (Math.trunc((now - (info.lastPlayed ?? 0)) * (1 / DAY)) > 0) b.bio[Need.neglect]!.decrement(info.playedStep ?? 0);
  vetRecord(b, 'PLAY', 100 - b.getPetBiorhythm2(Need.neglect), 60);
  info.lastPlayed = info.aloneSince = now;
}

// ---------------------------------------------------------------- beginning and end

/** Every frame: does the hand begin to stroke it, and what does the hand do if it does already. */
export function handlePetting(b: HandledPet): void {
  if (b.tugged || !b.gm.processing || b.sm.cur === State.potatoBug) return;
  let onLedge = false;
  if (!isPetted(b) && !b.fellAsleep && !b.strokedInBasket && !b.justTaught && pettedBall(b) !== b.mapFromUBall(0)
    && !(b.depth === -30000 && inRect(b.getSpriteLocation1(b.sprite), b.pettingRect()))) {
    const holds = b.userGrabSprite, state = b.sm.cur, elsewhere = holds === null ? state === HandState.suckles || state === HandState.toyIsTugged : !isBrush(holds);
    onLedge = state === State.onLedge;
    b.strokedBalls = [0, 0, 0].map(() => b.mapFromUBall(0));
    b.ruffled = [0, 0, 0];
    if (!elsewhere && isBasketLike(b.hostAlpo())) { b.resetStack(0, 5); b.strokedInBasket = 1; return; }
    if (!isBusy(b) && !onLedge && !elsewhere) { begin(b, holds); return; }
  }
  if (!isPetted(b) && !b.strokedInBasket && !onLedge) return;
  if (!b.strokedInBasket && !onLedge && isBusy(b)) { stopPetting(b); return; }
  if (b.userGrabSprite !== null && !isBrush(b.userGrabSprite)) return;
  moveHand(b);
  ruffleFur(b);
}

function begin(b: HandledPet, brush: Thing): void {
  reward(b, brush, b.cursorSprite, false, true);
  b.gotPlayedWith();
  if (b.pickSpriteAttitudeState(Taste.pleasure) === 1 && chance(b).percent(75)) b.content = 1;
  if (b.holdsBy !== b.mapFromUBall(3)) b.detachSprites(NO_THROW, ANY_WAY);
  b.f4A79 = 0;
  b.petting.moods = [];
  b.handPauses = 0;
  b.strokedSpot = Spot.body;
  b.number2 = 0;
  tellGlobal(b.pet.run, 0);
  if (b.getIsNewborn()) b.iLoveYouMom(Goal.GoToSprite);
  const spot = pettedSpot(b);
  b.resetStack(1, 5);
  turnTo(b, spot);
}

/** Does it take a swipe at the hand, or shrink from it? */
const strikes = (b: HandledPet): boolean => chance(b).percent(50);

/** The hand strokes it there from now on. */
function turnTo(b: HandledPet, spot: Spot): void {
  if (spot === Spot.paw || spot === Spot.foot || spot === Spot.tail) {
    setMood(b, Mood.upset);
    b.resetStack(1, 5);
    if (spot === Spot.paw) b.pushUAction(Act.pullPawAway);
    else if (spot === Spot.foot) b.pushUAction(Act.pullFootAway);
    else if (!strikes(b)) b.pushUAction(Act.stand);
    else if (isCat(b)) b.pushCatAction(CatAct.swipe);
    else b.pushDogAction(DogAct.snap);
    b.newState(HandState.upset);
    return;
  }
  setMood(b, b.sm.cur === HandState.petted && b.f4A79 ? Mood.happy : Mood.pleased);
  b.f4A79 = 0;
  b.newState(HandState.petted);
}

export function stopPetting(b: HandledPet): void {
  lookOfCursor(b.pet.run).pushTransitionToNeutral(0);
  smoothFur(b);
  if (b.getIsNewborn()) b.vm.fudge.eyelids('closed'); else b.vm.fudge.resetEyelids();
  b.lookForward();
  if (b.gm.activeGoalToken().givesWay && !b.fellAsleep) {
    b.gm.deleteGoal(0, true);
    b.gm.updateGoals();
  } else b.gm.setPlanStepStatus(2);
}

function fallAsleep(b: HandledPet): void {
  b.fellAsleep = 1;
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.gm.addGoal(new GoalToken(Goal.Sleep, Priority.urgent, null, null, 1, 1, 0));
  stopPetting(b);
}

function purr(b: HandledPet, how: number): void {
  if (isDog(b)) return;
  if (!how !== !b.purring) b.pushLayeredUAction(how ? Act.purr : Act.stopPurring, 1, 0);
  b.purring = how;
}

// ---------------------------------------------------------------- it is stroked

export function petted(b: HandledPet, enter: boolean, exit: boolean): void {
  const dice = chance(b), dog = isDog(b), baby = b.getIsNewborn();
  if (enter) {
    b.shl.lastPet = b.sprite;
    b.happened = 0;
    b.petting.from = null;
    b.number2 = 0;
    b.count = 0;
    if (dice.percent(50)) {
      const greets = dog ? Voice.bark : Voice.purr;
      say(b, dice, baby ? [Voice.babyMurmur, Voice.babyMurmurToo] : [greets, greets, greets, Voice.greeting, Voice.greeting]);
    }
    if (!baby) { b.lookAtUser(); b.vm.fudge.eyelids('normal'); } else b.vm.fudge.eyelids('closed');
  }
  if (exit) { if (b.sm.next !== HandState.petted) purr(b, 0); return; }
  const [gone, flags] = b.popScript();
  if (gone) return;
  b.number2 += 1;
  if (b.shl.leftDown) {
    if (!baby && isCat(b) && dice.percent(1)) {
      if (b.purring === 0) purr(b, b.getTraitValue2(b.sprite, Trait.playfulness) >= 50 ? 2 : 1);
      else if (dice.percent(25)) purr(b, 0);
    }
    if (baby) { if (dice.percent(20)) say(b, dice, [Voice.babyMurmur, Voice.babyMurmurToo]); }
    else if (enjoys(b)) return;
  }
  if (b.vm.cur.count - b.vm.cur.cursor < 5 && b.happened === 1) { b.petting.from = handAt(b); b.happened = 0; }
  if (b.number2 === 1 || dice.percent(1)) {
    const other = b.getOtherSuitablePet();
    if (other !== null) b.pushEventTo(other, OTHER_PETTED, null, b.sprite);
  }
  if (flags & 1) nextMovement(b);
}

/** A movement is over: what comes next depends on what the hand has done meanwhile. */
function nextMovement(b: HandledPet): void {
  const dice = chance(b), dog = isDog(b), baby = b.getIsNewborn(), moved = handMoved(b), spot = pettedSpot(b);
  if (!baby && mood(b) === Mood.pleased && dice.percent(30) && spot >= Spot.paw && spot <= Spot.tail) { turnTo(b, spot); return; }
  const stopped = hasStopped(b);
  if (stopped && dice.percent(20)) { if (baby) stopPetting(b); else b.newState(HandState.waitsForMore); return; }
  b.happened = 1;
  if (baby) { b.pushUAction(Act.babyPetted); goOn(b); return; }
  if (isBroughtOn(b) && !stopped) {
    setMood(b, mood(b) + 1);
    if (mood(b) === Mood.happy && dog && dice.percent(50)) setMood(b, mood(b) + 1);
    b.lookForward();
  } else setMood(b, mood(b));
  if (holdsBrush(b)) setMood(b, Mood.pleased);
  const now = mood(b), waits = (...acts: number[]): void => { b.lookAtUser(); b.pushUAction(pickOne(dice, acts)); };
  if (now === Mood.pleased) pleased(b, spot, moved);
  else if (now === Mood.happy) { if (stopped) waits(Act.waitHappily); else b.pushUAction(Act.happy + (moved >= 10 ? 1 : 0)); }
  // (cats do not loll for long: this is bliss to them)
  else if (now === Mood.lolls && !isCat(b)) {
    if (stopped) waits(Act.waitLazily, Act.waitLazilyToo);
    else b.pushUAction(pickOne(dice, [Act.loll, Act.loll, Act.loll, Act.loll, Act.lollToo, Act.lollMore]));
  } else if (now === Mood.lolls || now === Mood.bliss) {
    if (stopped) waits(Act.waitLazily);
    else b.pushUAction(dice.percent(50) ? Act.loll : now === Mood.bliss ? Act.bliss : Act.lollAbout);
  } else if (now === Mood.overjoyed) { b.newState(HandState.afterPetting); return; }
  goOn(b);
}

function goOn(b: HandledPet): void {
  b.count += 1;
  if (!b.popScript()[0]) b.shl.lastPet = b.sprite;
}

/** It has been in the same mood for a while, and playful pets for a shorter one: now it may go on to the next. */
function isBroughtOn(b: HandledPet): boolean {
  const looks = b.mapTraitToRange(Trait.playfulness, 10, 6), now = mood(b);
  for (let i = 1; i < looks; i++) if (mood(b, i) !== now) return false;
  return chance(b).percent(now === Mood.bliss || (now === Mood.lolls && isDog(b)) ? 5 : now === Mood.happy && isDog(b) ? 75 : 15);
}

/** While the button is down: its voice, its eyes. True: it has fallen asleep. */
function enjoys(b: HandledPet): boolean {
  const dice = chance(b), dog = isDog(b), { fudge } = b.vm;
  switch (mood(b)) {
    case Mood.pleased: {
      const lies = [23, 22, 2, 4, 12].some((pose) => b.vm.startPose === b.mapFromUNeutral(pose));
      if (dice.percent(isCat(b) ? 2 : 10) && b.purring === 0) {
        say(b, dice, !lies && b.count >= 3 ? [dog ? Voice.dogPleased : Voice.chat, dog ? Voice.dogHappy : Voice.chatter, Voice.pleased, Voice.murmur] : [Voice.pleased, Voice.murmur]);
      }
      if (dice.percent(5)) { if (dice.int(2) === 0) b.lookAtUser(); else b.lookForward(); }
      if (dice.percent(5)) fudge.eyelids(dice.int(2) === 0 ? 'normal' : 'pleased');
      return false;
    }
    case Mood.happy:
      if (dice.percent(isCat(b) ? 5 : 20)) say(b, dice, [dog ? Voice.dogSighs : Voice.purr, dog ? Voice.dogHappy : Voice.purr, Voice.delighted, Voice.murmur]);
      if (dice.percent(5)) {
        const where = dice.int(3);
        // OB-35: the original looks at the user and, in the same moment, straight ahead again
        if (where === 0) { b.lookAtUser(); if (!isOn(fixesOf(b.pet.run), 'OB-35')) b.lookForward(); }
        else if (where === 1) b.lookAtRandomPoint();
        else b.lookForward();
      }
      if (dice.percent(5)) fudge.eyelids((['normal', 'closed', 'pleased'] as const)[dice.int(3)]!);
      return false;
    case Mood.lolls:
      if (!dice.percent(30)) return false;
      if (dog) say(b, dice, [Voice.dogHappy, Voice.delighted, Voice.dogSighs, Voice.dogHappy, Voice.murmur]);
      else if (dice.percent(20)) say(b, dice, [Voice.purr, Voice.murmur]);
      if (b.number2 <= 280 || !dice.percent(3)) return false;
      break;
    case Mood.bliss: {
      if (!dice.percent(30)) return false;
      const happy = dog ? Voice.dogHappy : Voice.purr;
      say(b, dice, [Voice.warn, happy, happy, dog ? Voice.dogSighs : Voice.purr, Voice.murmur]);
      if (b.number2 <= 630 || !dice.percent(10)) return false;
      break;
    }
    default: return false;
  }
  fallAsleep(b);
  return true;
}

/** In these poses it has a movement of its own for being stroked; `lively`: the next number is the same for a faster hand. */
const IN_POSE: { poses: number[]; act: number; lively: boolean }[] = [
  { poses: [23], act: 0xa7, lively: true }, { poses: [22], act: 0xa9, lively: true }, { poses: [2, 3], act: 0xab, lively: true }, { poses: [12], act: 0xad, lively: false }, { poses: [4], act: 0xae, lively: false }];

/** It is pleased: it leans into the hand, unless that goes too fast. */
function pleased(b: HandledPet, spot: Spot, moved: number): void {
  const dice = chance(b), fast = moved >= 10;
  if (spot === Spot.nowhere) { b.pushUAction(Act.stand); return; }
  const own = b.count < 5 ? IN_POSE.find(({ poses }) => poses.some((pose) => b.vm.startPose === b.mapFromUNeutral(pose))) : undefined;
  if (own) { b.pushUAction(own.act + (own.lively && fast ? 1 : 0)); return; }
  if (dice.percent(b.mapTraitToRange(Trait.energy, 3, 8))) { b.pushUAction(Act.fidget); return; }
  if (spot === Spot.head) b.pushUAction(Act.headPetted + (fast ? 1 : 0));
  else if (spot === Spot.chin) b.pushUAction(Act.chinPetted + (fast ? 1 : 0));
  else if (spot === Spot.rump) b.pushUAction(pickOne(dice, fast ? [Act.rumpPettedFast, Act.rumpPettedFastToo, Act.rumpPettedFastest] : [Act.rumpPetted, Act.rumpPettedToo]));
  else if (moved <= 30) b.pushUAction(fast ? Act.bodyPettedFast : Act.bodyPetted);
  else if (dice.percent(75)) b.pushUAction(Act.tooFast + (dice.percent(50) ? 0 : 1));
  else if (!strikes(b)) b.pushUAction(Act.shrinkBack);
  else {
    b.pushUAction(Act.attention);
    b.setHeadTracking(1, b.cursorSprite, 0, 2500, 0);
    if (isCat(b)) b.pushCatAction(pickOne(dice, [CatAct.swipe, CatAct.swipeToo]));
    else b.pushDogAction(DogAct.snap);
  }
}

// ---------------------------------------------------------------- the hand has stopped

/** What it does while it waits for the hand to go on, by the mood it was in. */
const WAITS: Record<number, number> = { [Mood.pleased]: Act.stand, [Mood.happy]: Act.waitHappily, [Mood.lolls]: Act.waitLazily, [Mood.bliss]: Act.waitLazily, [Mood.overjoyed]: Act.waitLazily };

export function waitsForMore(b: HandledPet, enter: boolean, exit: boolean): void {
  const dice = chance(b), { petting } = b;
  if (enter) {
    petting.before = mood(b);
    b.lookAtUser();
    b.vm.fudge.eyelids((['normal', 'wide_open', 'sad', 'sad'] as const)[dice.int(4)]!);
  }
  if (exit) { b.lookForward(); return; }
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (dice.percent(5)) say(b, dice, [Voice.sing, Voice.pleased, isDog(b) ? Voice.bark : Voice.purr, Voice.chatter]);
  if (!(flags & 1)) return;
  b.lookAtUser();
  const moved = petting.from === null ? 0 : handMoved(b), spot = pettedSpot(b), now = mood(b);
  if (spot && moved && b.shl.leftDown) { turnTo(b, spot); return; }
  if (now <= Mood.upset) { stopPetting(b); return; }
  const patience = b.mapTraitToRange(Trait.independence, 20, 50);
  if ((now !== Mood.pleased && dice.percent(patience)) || dice.percent(Math.trunc(patience / 2))) setMood(b, now - 1);
  const act = WAITS[petting.before];
  if (act !== undefined) b.pushUAction(act);
  b.popScript();
}

export function afterPetting(b: HandledPet, enter: boolean, exit: boolean): void {
  if (enter) {
    b.resetStack(1, 5);
    if (chance(b).percent(50)) { fallAsleep(b); return; }
    b.pushUAction(Act.afterPetting);
  }
  if (exit) { b.vm.fudge.resetEyelids(); return; }
  const [gone, flags] = b.popScript();
  if (!gone && flags & 1) stopPetting(b);
}

export function isUpset(b: HandledPet, _enter: boolean, exit: boolean): void {
  if (exit) { b.vm.fudge.resetEyelids(); return; }
  const [gone, flags] = b.popScript();
  if (gone || !(flags & 1)) return;
  if (mood(b) > Mood.pleased) b.newState(HandState.petted); else stopPetting(b);
}
