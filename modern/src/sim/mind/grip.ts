// What a pet has hold of: a thing in its mouth or between its paws, or another pet, its baby, by the neck. Taking it,
// letting go of it, and what that does to the thing.
import { caseSetUsed } from '../keeping/case';
import { setHoldPoint } from '../toys/handled';
import { setGrabbing } from '../toys/hand';
import { isBehind } from '../toys/behind-case';
import * as hold from '../toys/holding';
import { middle, overlap, shifted } from '../toys/geometry';
import { moveTo } from '../toys/moving';
import type { ToyRun, ToySprite } from '../toys/types';
import { Channel } from '../body/fudgers';
import { Doing } from '../mice/mouse-mind';
import { petDraws, type Brain } from './brain';
import { distance } from './directions';
import { findGrip } from './toy-ends';
import { brainOf } from './events';
import { PointSprite } from './places';
import {
  CURSOR, ChrzMatch, areaHost, attributeOf, collect, controlSprite, getIsBehind, getSpeed, hostSpriteOf, isMouse, isPet, isSprite, isSpriteInContainer, isToy, mouseState, theCase,
  type Rect, type Sprite, type Thing,
} from './sprites';
import { ANY_WAY, Attr, Ball, Kind, NO_THROW, Species, State, Type } from './words';

/** How near to a ball of the body a thing must be to be taken with it, in pixels. */
export const NEAR = 30;
/** The balls that a cat and a dog are carried by, at the scruff. */
const SCRUFF = { [Species.cat]: 36, [Species.dog]: 54 } as Readonly<Record<number, number>>;
export const scruffOf = (pet: Thing): number => SCRUFF[attributeOf(pet, Attr.species)] ?? SCRUFF[Species.dog]!;

/** What is kept with a sprite of what holds it and what it holds. */
interface HoldVars {
  held?: Sprite | null;
  /** Drawn with the body: over each of its balls, and over the whole. */
  ballzStacked?: (Sprite | null)[];
  ballzStacked1?: Sprite | null;
  carrier?: Sprite | null;
  holdingBall?: number;
  carriedHow?: number;
}
interface MouseMind { bio: { setVal(n: number): void }[]; grabber: Thing; detachSprites(): void; setHoldPoint(x: number, y: number): void }

const toyRun = (b: Brain): ToyRun => b.pet.run as unknown as ToyRun;
const varsOf = (s: Sprite): HoldVars => (s.vars ??= {}) as HoldVars;
const mouseOf = (s: Sprite): MouseMind | undefined => (s as { mouseObj?: MouseMind }).mouseObj;
/** Only a place has no properties, and nobody holds one. */
const isThing = (thing: Thing): thing is Sprite => isSprite(thing) && !((thing as unknown) instanceof PointSprite);

export const isAtHome = (thing: Thing): boolean => isMouse(thing) && mouseState(thing) === Doing.waits;
const isInHole = (thing: Thing): boolean => isAtHome(thing) || mouseState(thing) === Doing.peeks;

/** Its head hangs no lower than that; null: as low as its body lets it. */
export function limitHead(b: Brain, lowest: number | null): void {
  b.vm.fudge.fudgers[Channel.HeadTilt]!.setLowerLim(lowest ?? b.pet.xb!.L.headTiltLimits[0]);
}

// ---------------------------------------------------------------- can it be taken

/** Another pet or a mouse has it. */
export const isHeldByAnother = (b: Brain, thing: Thing): boolean =>
  collect(areaHost(b.pet.run), new ChrzMatch(), 0, b.pet.run).some((who) => who !== b.sprite && controlSprite(who) === thing);
export const isInHand = (b: Brain, thing: Thing): boolean => thing !== null && (thing === CURSOR || b.getGrabbingOf(thing) === CURSOR);

/** It is no farther than so much from a ball of the pet's body. */
export function isWithinReach(b: Brain, thing: Thing, ball: number, near: number): boolean {
  const [x, y] = b.getBallPoint(b.sprite, ball), [left, top, right, bottom] = b.getSpriteDrawRect1(thing);
  const its: Rect = left === right && top === bottom ? [left - 1, top - 1, right + 1, bottom + 1] : [left, top, right, bottom];
  return overlap([x - near, y - near, x + near, y + near], its);
}

/** The same, and nothing speaks against taking it: it lies free, and can be carried. */
export function canTake(b: Brain, thing: Thing, ball: number, near: number): boolean {
  if (isHeldByAnother(b, thing) || attributeOf(thing, Attr.size) === 100) return false;
  if (isMouse(thing) ? isInHole(thing) : isSpriteInContainer(b, thing) || (b.sm.cur !== State.snagPouncing && b.getGrabbingOf(thing) === CURSOR)) return false;
  return isWithinReach(b, thing, ball, near);
}

// ---------------------------------------------------------------- taking and letting go

/** Has it from now on. `hangs`: it goes where that ball of the pet goes, held by a ball of its own (-1: anywhere). `stack`: 0 it is drawn with that ball, 1 with the whole body. */
export function startHolding(b: Brain, thing: Sprite, ball: number, hangs: boolean, stack: number, theirBall: number): void {
  if (b.controlSprite !== null) endHolding(b);
  const mine = varsOf(b.sprite);
  b.controlSprite = mine.held = thing;
  if (hangs) {
    if (isPet(thing)) { if (thing.pet.brain) thing.pet.brain.holdsBy = theirBall; } else Object.assign(varsOf(thing), { carrier: b.sprite, holdingBall: theirBall });
    b.hangsFrom = thing;
    b.holdsBy = ball;
    hold.setDirtyRect(toyRun(b), b.sprite, thing.rect, false);
  }
  if (stack === 1) mine.ballzStacked1 = thing;
  else if (stack === 0) mine.ballzStacked = Array.from({ length: ball + 1 }, (_, i) => (i === ball ? thing : mine.ballzStacked?.[i] ?? null));
}

/** Has nothing any more. */
export function endHolding(b: Brain): Sprite | null {
  const held = b.controlSprite;
  Object.assign(varsOf(b.sprite), { ballzStacked: [], ballzStacked1: null, held: null });
  b.hangsFrom = b.controlSprite = null;
  b.holdsBy = -1;
  if (isPet(held)) { if (held.pet.brain) Object.assign(held.pet.brain, { hangsFrom: null, holdsBy: -1 }); } else if (held) hold.endHolding(held);
  return held;
}

/** The one is at the case and the other is not: they cannot get at each other. */
const isCaseBetweenThem = (b: Brain, thing: Thing): boolean => b.isShelfHere() && b.isSpriteJuxtaposedWithShelf1(thing, true) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, true);

/**
 * Takes a thing with a ball of its body, if that is possible. `theirBall`: the ball it takes it by, -1 for any that is free;
 * `byAnEnd`: 1 for one of its ends. `from`: who has it by another. The rest as for startHolding.
 */
export function take(b: Brain, thing: Thing, ball: number, byAnEnd: number, theirBall: number, from: Thing, hangs: boolean, stack: number): void {
  if (!isThing(thing) || b.isSpriteInContainer1(thing) || attributeOf(thing, Attr.size) === 100 || attributeOf(thing, Attr.kind) === Kind.hole) return;
  if ((!isPet(thing) && thing.vars?.grabbable === false) || isCaseBetweenThem(b, thing) || (isMouse(thing) && isInHole(thing))) return;
  b.detachSprites(NO_THROW, ANY_WAY);
  let grip = theirBall;
  if (attributeOf(thing, Attr.body) === 100 && theirBall === -1) {
    findGrip(b, thing, byAnEnd, isPet(from) ? brainOf(from)?.gripBall ?? -1 : -1);
    grip = b.gripBall;
    if (attributeOf(thing, Attr.type) === Type.toy) varsOf(thing).carriedHow = ball === b.mapFromUBall(Ball.frontPaw) ? 1 : 0;
  }
  if (isPet(thing)) thing.pet.brain?.detachSprites(NO_THROW, ANY_WAY);
  else if (isMouse(thing)) {
    mouseOf(thing)!.bio[1]!.setVal(100);                   // it is scared to death
    mouseOf(thing)!.detachSprites();
  } else {
    hold.endHolding(thing);
    setGrabbing(toyRun(b), thing as ToySprite, b.sprite);
    hold.setSpeed(thing, 0);
  }
  startHolding(b, thing, ball, hangs, stack, grip);
  hold.giveTo(toyRun(b), thing, b.sprite);
}

/** Lets go of what it has. `speed`: how fast that flies off then, NO_THROW: it does not; `way`: where to, or ANY_WAY. */
export function letGo(b: Brain, speed: number, way: number): void {
  if (b.controlSprite === null) return;
  const held = endHolding(b)!, run = toyRun(b);
  if (isMouse(held) && mouseOf(held)) mouseOf(held)!.grabber = null;
  if (isToy(held)) { setGrabbing(run, held as unknown as ToySprite, null, b.sprite); hold.setSpeed(held, 0); }
  if (speed !== NO_THROW && !isPet(held) && !isMouse(held)) {
    hold.setSpeed(held, speed);
    hold.setHeading(held, way === ANY_WAY ? petDraws(b, 'lets-go').int(256) - 128 : way);
  }
  hold.putInScene(run, held);
  if (b.carries) b.setPetIAmCarrying(null);
  if (b.drawnWith !== null && b.drawnWith === b.gCasePtr() && isBehind(held, b.pet.run)) return;                 // (CH-16: what it puts down behind the case stays there)
  hold.drawBeside(held, b.sprite, Math.abs(b.getSpriteRotation1(b.sprite)) < 64 ? 3 : 0);
  b.letGoOf = held;
}

/** The baby it carries from now on, or none. The other one hears of it. */
export function carry(b: Brain, baby: Thing): void {
  const before = b.carries ? brainOf(b.carries) : null, now = brainOf(baby);
  if (before) {
    before.carriedBy = 0;
    before.wasDropped = 1;
    before.setGrabbing(null, 0);
  }
  b.carries = isSprite(baby) ? baby : 0;
  if (now) {
    now.carriedBy = b.sprite;
    now.setGrabbing(b.sprite, 0);
  }
  limitHead(b, b.carries ? 30 : null);
}

/** Takes something it has to do with then. */
export function grab(b: Brain, thing: Thing, ball: number, byAnEnd = 0): void {
  b.attachSprite(thing, ball, byAnEnd, -1, null, 1, 0);
  b.setUsed(thing);
}

/** The same, but a pet by the scruff, to carry it. */
export function takeWith(b: Brain, thing: Thing, ball: number, byAnEnd = 0): void {
  if (isPet(thing)) {
    b.attachSprite(thing, ball, 0, scruffOf(thing), null, 1, 0);
    b.setPetIAmCarrying(thing);
  } else grab(b, thing, ball, byAnEnd);
}

// ---------------------------------------------------------------- every frame

/** Brings what it holds to where its mouth or paw is now. */
function bring(b: Brain, thing: Sprite, x: number, y: number): void {
  const run = toyRun(b), mouse = mouseOf(thing), other = brainOf(thing);
  if (mouse) mouse.setHoldPoint(x, y);
  else if (isToy(thing)) setHoldPoint(run, thing as unknown as ToySprite, x, y);
  else if (other && other !== b) {
    const [heldX, heldY] = other.holdsBy > -1 ? other.getBallPoint(other.sprite, other.holdsBy) : middle(thing.rect);
    thing.rect = shifted(thing.rect, x - heldX, y - heldY);
    const vars = Object.assign((thing.vars ??= {}), { moved: true, grabRect: [0, 0, 0, 0] }) as { hostPet?: unknown };
    if (vars.hostPet) hold.setShownDirty(run, thing, true);
  }
}

function bringWhatItHolds(b: Brain): void {
  if (b.holdsBy > -1 && isThing(b.hangsFrom)) bring(b, b.hangsFrom, ...b.getBallPoint(b.sprite, b.holdsBy));
  const held = b.controlSprite;
  if (held === null) return;
  hold.setDirtyRect(toyRun(b), b.sprite, held.rect, false);
  hold.setDirtyRegion(toyRun(b), b.sprite, held, false);
}

// ---------------------------------------------------------------- what brains answer

/** It has to do with it: the toy does what it does when it is used, and nobody has it any more. */
function use(b: Brain, thing: Thing): void {
  const kase = theCase(b.pet.run), run = toyRun(b);
  if (isPet(thing)) thing.pet.brain?.setGrabbing(null, b.sprite as never);
  else if (isMouse(thing)) setGrabbing(run, thing as unknown as ToySprite, null, b.sprite);
  else if (kase !== null && thing === kase.s) caseSetUsed(kase as never, run as never);
  else if (isToy(thing)) hold.use(run, thing, b.sprite);
}

export const METHODS = {
  getControlSprite() { return this.controlSprite; },
  getHangingSprite() { return this.hangsFrom as Sprite | null; },
  amIAttachedToSprite1(thing: Thing) { return this.getControlSprite() === thing; },
  getPetIAmCarrying() { return this.carries || null; },
  setPetIAmCarrying(baby: Thing) { carry(this, baby); },
  updateShiftSprite() { bringWhatItHolds(this); },
  _hold(thing: Sprite, ball: number, shift: number, stack: number, theirBall: number) { startHolding(this, thing, ball, shift === 0, stack, theirBall); },
  _endControlSprite() { return endHolding(this); },
  attachSprite(thing: Thing, ball: number, byAnEnd = 0, theirBall = -1, from: Thing = null, hangs = 1, stack = 0) { take(this, thing, ball, byAnEnd, theirBall, from, !!hangs, stack); },
  detachSprites(speed: number, way: number) { letGo(this, speed, way); },

  isSafeToAttachSprite(thing: Thing, ball: number, near: number) { return canTake(this, thing, ball, near); },
  isPositionSafeToAttachSprite(thing: Thing, ball: number, near: number) { return isWithinReach(this, thing, ball, near); },
  isSpriteBeingHeldByCursor1(thing: Thing) { return isInHand(this, thing); },
  isSpriteBeingHeldByAPetOrMouse1(thing: Thing) { return isHeldByAnother(this, thing); },
  isSpriteBeingHeldBySprite2(thing: Thing, by: Thing) {
    if (by === CURSOR) return isInHand(this, thing);
    return by === this.sprite ? this.getControlSprite() === thing : (isPet(by) || isMouse(by)) && controlSprite(by) === thing;
  },

  setUsed(thing: Thing) { use(this, thing); },
  setSpriteVelocity(thing: Thing, x: number, y: number) {
    const code = isToy(thing) ? toyRun(this).beh[thing.id] ?? null : null;
    if (code !== null) code.setVelocity(thing as unknown as ToySprite, x, y); else if (isThing(thing) && thing.vars) hold.setVelocity(thing, x, y);
  },
  /** Pixels in a frame. */
  getSpriteSpeed1(thing: Thing) {
    if (!isInHand(this, thing)) return Math.trunc(getSpeed(this.pet.run, thing));
    const { handX: x = 0, handY: y = 0, handXBefore: x0 = 0, handYBefore: y0 = 0 } = this.shl;
    return distance([x, y], [x0, y0]);
  },
  /** Out of whatever it is in, into the scene. */
  moveSpriteToHere(thing: Thing) { if (isThing(thing)) hold.putInScene(toyRun(this), thing); },
  setSpriteDrawPoint(thing: Thing, x: number, y: number) { if (isThing(thing)) moveTo(thing as never, [x, y]); },
  hostAlpoOf(thing: Thing) { return isSprite(thing) ? hostSpriteOf(this, thing) : null; },
  getIsBehindCase() { return getIsBehind(this.pet.run, this.sprite, this.gCasePtr()!); },
  caseSetVelocity(x: number, y: number) { theCase(this.pet.run)!.setVelocity(x, y); },
  casePlaySound(sound: number) { this.pet.run.sound!(this.gCasePtr()!, sound, 0, 100, 0, 0); },
} satisfies Record<string, unknown> & ThisType<Brain>;
