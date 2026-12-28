// How a pet comes out of its door. It takes its place behind it; when it is in the mood, and the door is not locked, it
// comes straight out. Otherwise it waits: scratches at the door, looks through the flap, and goes home when it has had enough.
import { isPurebred, tell, tellGlobal, tipsOfPet, type Tip } from '../session/tips';
import { postPhoto } from '../scene/notices';
import { Channel } from '../body/fudgers';
import { Reset } from '../body/script-player';
import { Word } from '../body/script-words';
import type { Door } from '../keeping/door';
import { middle, overlap } from '../toys/geometry';
import { petDraws, pick } from './brain';
import { brainOf } from './events';
import { EMPTY_SPRITE, GoalToken } from './goal-tokens';
import type { Rect, Thing } from './sprites';
import { Ball, Event, Goal, Need, State, Trait } from './words';
import { NO_BABY, babyOf, type ComingPet } from './whereabouts';

const Play = {
  waitsForAName: 0x89, standsBehind: 0x189, withFriendBeyond: 0x261,
  /** Behind the door; sulking, because nobody has looked after it for long. */
  sulks: 0x87, waits: 0x88, leavesSlowly: 0x8a, turnsAway: 0x8b, walksOff: 0x8c,
  /** Out of it: a leap, a run, a walk, and for tall pets another walk. */
  leapsOut: 0x18a, runsOut: 0x18b, walksOut: 0x18c, ducksOut: 0x18d,
} as const;
/** What the movements say at their turning points. */
const Cue = { out: 0, opens: 3, looksAtOther: 4, looks: 5, scratches: 7 } as const;
/** Doors in the Adoption Center are other ones, and its pets nobody's. */
const isAdoptionCenter = (b: Outside): boolean => b.shl.place === 0;
const AFTER_A_MINUTE = 1260;
/** Its place among the sprites while it is in the door. */
const IN_THE_DOOR = 50;
const LOW = -32000;
const LOOKS = 2500, TURNS = 2000;
const AT_THE_DOOR: readonly number[] = [State.preExitDoor, State.waitBehindDoor, State.exitDoor, State.enterDoor];
/** The banner's words for a pet that sulks. */
const SULKS = [16, 17] as const;
const TWO_FAMILIES = [0x3a, 0x15a7, 0x15a8, 'warnsPerformance'] as const;
const SCRATCHES = [16, 4] as const, BUMPS = [0, 8] as const;
/** Where a baby is carried by. */
const NAPE = { cat: 0x24, dog: 0x36 } as const;
/** The rotation, by its place in the original's memory. */
const ROTATION = 0x1e0;
/** How loud a pet is, behind the door and out. */
const MUFFLED = 0x56, LOUD = 0x64;

type Outside = ComingPet & {
  readonly sprite: ComingPet['sprite'] & { z: number };
  readonly shl: ComingPet['shl'] & { screenSaver?: number; frame: number };
  readonly petzinfo: { sulksAt: number };
  getHangingSprite(): Thing;
  petsInArea(): never[];
  setControlSprite(thing: Thing, ball: number, theirBall: number): void;
  hostCarried(other: ComingPet): void;
  petRect(): Rect;
};
const dice = (b: Outside): ReturnType<typeof petDraws> => petDraws(b, 'door');
const others = (b: Outside): number => b.getOtherPetSprites(-1).length;
const sulks = (b: Outside): boolean => b.getPetBiorhythm2(Need.neglect) >= b.petzinfo.sulksAt;

/** It moves with the door. */
function goAlong(b: Outside, door: Door): void {
  const [x, y] = middle(door.rect), [x0, y0] = b.place;
  if (x === x0 && y === y0) return;
  const [mineX, mineY] = b.getSpriteLocation1(b.sprite);
  b.setDrawPoint(mineX + x - x0, mineY + y - y0);
  b.clipRect = [...door.rect];
  b.place = [x, y];
}

// ---------------------------------------------------------------- behind the door

const goBehind = (b: Outside): void => { b.pickDoor()?.moveAlpoInside(b as never); };

export function getsReady(b: Outside, enter: boolean, exit: boolean): void {
  const door = b.pickDoor();
  if (door === null) return;
  if (enter) b.count = 0;
  if (exit) return;
  b.count += 1;
  if (b.count === 2) goBehind(b);
  if (b.newborn || b.infant) {                                         // its mother brings it
    b.moveAlpoToCrib();
    b.resetStack(Reset.AtOnce, 5);
    b.supressNextAutoTransition();
    return;
  }
  let waitsForAName = false;
  if (b.babyId !== NO_BABY) {
    const baby = babyOf(b);
    if (baby !== null && !baby.isShown) waitsForAName = true;
    else if (baby !== null && !baby.tookPlace) { baby.tookPlace = 1; b.tookPlace = 0; }
  } else if (!b.isShown) waitsForAName = true;
  if (waitsForAName) goBehind(b);
  if (!b.tookPlace && !takesItsPlace(b, door, waitsForAName)) return;
  goAlong(b, door);
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (b.variant && b.cued(Cue.opens) && !waitsForAName) door.setOpen(1, 1);
  if (!(flags & 1)) return;
  if (waitsForAName) b.pushUAction(Play.waitsForAName);
  else b.newState(b.variant ? State.exitDoor : State.waitBehindDoor);
}

/** False: another pet is at the door, and one with a baby lets it go first. */
function takesItsPlace(b: Outside, door: Door, waitsForAName: boolean): boolean {
  b.behindDoor = 1;
  const baby = babyOf(b), inTheWay = b.getOtherPetSprites(-1).map(brainOf).some((other) => b.babyId !== NO_BABY && other !== (baby as unknown) && AT_THE_DOOR.includes(other!.sm.cur));
  if (inTheWay) { b.isShown = 0; return false; }
  if (!waitsForAName && b.babyId !== NO_BABY) b.isShown = 1;
  b.tookPlace = 1;
  b.variant = comesAtOnce(b, door) ? 1 : 0;
  b.depth = b.sprite.z = IN_THE_DOOR;
  b.setClip(door.rect, LOW, 0);
  baby?.setClip(door.rect, LOW, 0);
  b.setFudgerNow(ROTATION, 64);
  const [x, y] = middle(door.rect);
  b.setDrawPoint(x + 50, y - 20);
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
  const [ball, toX, toY] = b.variant && !waitsForAName ? [b.mapFromUBall(Ball.frontFoot + 1), door.rect[0] + (isAdoptionCenter(b) ? 40 : 10), door.rect[3] - 10] : [b.mapFromUBall(Ball.nose), x, y + 5];
  b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, TURNS, Word.SetFudgerTarget, Channel.Rotation, 0, Word.AlignBallSetup, ball, toX, toY, Word.End);
  b.place = [x, y];
  b.setHeadTracking(1, b.sprite, 0, LOOKS, 0);
  b.lookAtUser();
  b.pushUAction(waitsForAName ? Play.waitsForAName : Play.standsBehind);
  return true;
}
/** `comesByItself`: it comes by itself, not because it was called or was out already. */
function comesAtOnce(b: Outside, door: Door): boolean {
  const { shl } = b, chance = dice(b);
  if (!shl.fullGame) return others(b) === 0;
  if (!b.comesByItself) return true;
  if (door.locked) return false;
  if (isAdoptionCenter(b)) return true;
  if (sulks(b)) return !chance.percent(75);
  return !chance.percent(shl.frame >= AFTER_A_MINUTE ? 75 : 95);
}

export function waitsBehind(b: Outside, enter: boolean, exit: boolean): void {
  const { shl } = b, door = b.pickDoor(), chance = dice(b), friend = (): Outside | null => brainOf(b.getOtherSuitablePet()) as unknown as Outside | null;
  if (door === null) return;
  if (enter) startsToWait(b, door);
  const { snd: volume } = b.pet as unknown as { snd?: number[] };
  if (volume) volume[0] = exit ? LOUD : MUFFLED;
  if (exit) return;
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (b.cued(Cue.looks) && b.other !== null) b.setHeadTracking(1, b.other, 1, LOOKS, 0);

  if (comesNow(b, door, !!friend()?.behindDoor)) {
    b.resetStack(Reset.Blend, 5);
    b.newState(State.exitDoor);
    return;
  }
  if (b.cued(Cue.scratches) && shl.place) {
    const [first, count] = chance.percent(75) ? SCRATCHES : BUMPS;
    door.playSound(first + chance.int(count));
  }
  if (b.cued(Cue.looks)) b.lookAt(b.other);
  if (b.cued(Cue.looksAtOther) && b.getHangingSprite() !== b.about) b.setHeadTracking(1, b.about, 0, LOOKS, 0);
  if (b.happened && !overlap(b.getSpriteDrawRect1(b.sprite), door.rect)) {
    b.drawnWith = null;
    b.drawnHow = -1;
    b.enterBackyard();
    return;
  }
  if (!(flags & 1)) return;
  const walksOff = (): void => {
    b.vm.pushScriptElements(Word.SetFudgerRate, Channel.Rotation, TURNS, Word.SetFudgerTarget, Channel.Rotation, 32, Word.End);
    b.pushUAction(Play.walksOff);
  };
  if (b.happened) walksOff();
  else if (!chance.percent(60) && !b.notedToo) {
    if (shl.fullGame) {
      b.pushUAction(sulks(b) ? Play.sulks : Play.waits);
      friend()?.pushEvent(Event.faceOff, null, b.sprite);
    } else {
      b.pushUAction(Play.withFriendBeyond);
      if (b.other !== null) {
        brainOf(b.other)!.pushEvent(Event.faceOff, null, b.sprite);
        b.setHeadTracking(1, b.other, 1, LOOKS, 0);
      }
    }
  } else {
    b.happened = 1;                                                       // it has had enough
    if (!chance.percent(25) && !b.notedToo && shl.fullGame) b.pushUAction(Play.leavesSlowly);
    else { b.pushUAction(Play.turnsAway); walksOff(); }
  }
  b.popScript();
}

function startsToWait(b: Outside, door: Door): void {
  const { shl } = b;
  b.happened = 0;
  b.place = middle(door.rect);
  b.noted = !shl.fullGame || (!isAdoptionCenter(b) && b.comesByItself && !door.locked) ? 1 : 0;       // the door is not for it: it comes when that is opened
  const last = shl.lastPet, isIt = (pet: ComingPet | null): boolean => pet !== null && (last === pet || last === pet.sprite);
  if (last !== null && (isIt(b) || isIt(babyOf(b)))) shl.lastPet = null;
  if (!shl.fullGame) {
    b.other = b.getOtherSuitablePet();
    b.pushUAction(Play.withFriendBeyond);
    if (b.other !== null) brainOf(b.other)!.pushEvent(Event.faceOff, null, b.sprite);
  } else {
    const isSulking = sulks(b);
    b.pushUAction(isSulking ? Play.sulks : Play.waits);
    brainOf(b.getOtherSuitablePet())?.pushEvent(Event.faceOff, null, b.sprite);
    if (isSulking) tellGlobal(b.pet.run, pick(dice(b), SULKS)!);
  }
  b.notedToo = 0;
}

/** A pet that waits for nothing opens the door itself; one that is kept waiting comes for a friend at the door, or when the player opens it, if it dares. */
function comesNow(b: Outside, door: Door, friendIsThere: boolean): boolean {
  if (b.happened) return false;
  const isShut = door.state === 0, opens = (): true => { if (isShut) door.setOpen(1, 1); return true; };
  if (!b.noted && !(door.locked && isShut)) return door.locked ? true : opens();
  if (friendIsThere) return opens();
  if (!b.noted || isShut) return false;
  b.resetStack(Reset.AfterAction, 5);
  if (dice(b).percent(b.mapTraitToRange(Trait.confidence, 100, 0)) || (!b.shl.fullGame && others(b) > 0)) { b.notedToo = 1; return false; }
  return true;
}

// ---------------------------------------------------------------- out

export function comesOut(b: Outside, enter: boolean, exit: boolean): void {
  const door = b.pickDoor(), chance = dice(b);
  if (door === null) return;
  if (enter) startsOut(b);
  if (exit) {
    door.setOpen(0, 1);
    b.drawnWith = null;
    b.drawnHow = -1;
    b.clipOn = 0;
    const baby = babyOf(b);
    if (baby !== null) baby.clipOn = 0;
    return;
  }
  b.count += 1;
  if (b.count > 6 && chance.percent(10)) b.makeVocalSound(null, true);
  const [gone, flags] = b.popScript();
  if (gone) return;
  if (b.cued(Cue.out)) isOut(b, door);
  if (b.happened) goAlong(b, door);
  if (flags & 1) b.gm.setGoalProcessing(true);
}

function startsOut(b: Outside): void {
  const { shl } = b, chance = dice(b), { run } = b.pet;
  shl.lastPet = b.sprite;
  b.isOut = 1;
  const says = tipsOfPet(b) as readonly Tip[];
  tell(run, says, isPurebred(b) ? 0 : chance.int(says.length));
  if (b.babyId !== NO_BABY && b.petsInArea().map((s) => brainOf(s) as unknown as ComingPet).some((other) => other.babyId !== NO_BABY && other.petId !== b.petId)) {
    (run as unknown as { session?: { warningWithShutoff(...what: unknown[]): void } }).session?.warningWithShutoff(...TWO_FAMILIES);
  }
  b.happened = 0;
  b.count = 0;
  const [, top, , bottom] = b.petRect(), energy = b.getPetBiorhythm2(Need.energy), isTall = bottom - top > 130 && !!shl.fullGame;
  let how: number = Play.walksOut;
  if (isAdoptionCenter(b)) how = Play.runsOut;
  else if (isTall) how = b.adjSpecies === 0 && energy > 50 && chance.percent(50) ? Play.leapsOut : Play.ducksOut;
  else if (energy > 50 && chance.percent(50)) how = Play.leapsOut;
  else if (energy > 20 && chance.percent(75)) how = Play.runsOut;
  b.pushUAction(how);
}

/** It is in the scene now, and a baby in its mother's mouth. */
function isOut(b: Outside, door: Door): void {
  const baby = babyOf(b);
  b.happened = 1;
  b.place = middle(door.rect);
  b.setClip(door.rect, -20, 0);
  baby?.setClip(door.rect, 0, -20);
  b.behindDoor = 0;
  b.moveAlpoToHere();
  postPhoto(b.pet.run);
  if (baby !== null) {
    baby.behindDoor = 0;
    b.setControlSprite(baby.sprite, b.mapFromUBall(Ball.mouth), baby.adjSpecies === 0 ? NAPE.cat : NAPE.dog);
    b.hostCarried(baby);
  }
  if (!sulks(b)) b.pushEvent(Event.comesOut, null, b.sprite);
  for (const other of b.petsInArea()) if (other !== (b.sprite as unknown)) b.pushEvent(Event.comesOut, null, other);
}

export const STATES = { [State.preExitDoor]: getsReady, [State.waitBehindDoor]: waitsBehind, [State.exitDoor]: comesOut };

// ---------------------------------------------------------------- into the scene

/** A pet begins to live in the scene: behind the door, or, in the screen saver, far off one of the edges. `wasOut`: when the game ended. */
export function arrives(b: Outside, wasOut = false): void {
  const isSaver = !!b.shl?.screenSaver, run = b.pet.run as unknown as { stamp?(s: unknown): void; playpen: Rect };
  if (!isSaver) b.behindDoor = 1;
  b.sprite.z = b.depth;
  b.tookPlace = 0;
  b.comesByItself = wasOut ? 0 : 1;
  run.stamp?.(b.sprite);                                               // (pets are listed in the order in which they came)
  b.moveAlpoToHere();
  const gm = b.gm as { processing: boolean } | null;
  if (!isSaver) {
    if (gm !== null) gm.processing = false;
    b.newState(State.preExitDoor);
    return;
  }
  const [left, top, right, bottom] = run.playpen, chance = petDraws(b, 'saver'), FAR = 10000;
  gm!.processing = true;
  if (chance.percent(50)) {
    const x = chance.range(0, right - left);
    b.setDrawPoint(x, chance.percent(95) ? -FAR : bottom - top + FAR);
  } else {
    const x = chance.percent(50) ? -FAR : right - left + FAR;
    b.setDrawPoint(x, chance.range(0, bottom - top));
  }
  b.pushUAction(1);
  b.gm.addGoal(new GoalToken(Goal.SSIdle, 99, EMPTY_SPRITE, EMPTY_SPRITE, -1, -1, -1));
}
