// The player's hand on toys: picking one up, carrying it, letting it go or throwing it, and hanging it on a wall.
//
// Every frame each toy looks at the hand by itself (`click`), the frontmost first. A click counts once: whoever
// takes it marks it as taken (`takeClick`), and a hand that holds something takes nothing else.
import { isOn } from '@/core/fixes';
import { tellOfToy, tipsOfToy } from '@/sim/session/tips';
import { THROWN, Toy } from './toy';
import { partOf } from '../draw/region';
import { asHome, asKeeping, ownerRun } from '../keeping/homes';
import { getDropTest, moveAlpoInside, moveAlpoToHere, type Shelved } from '../keeping/shelf';
import { announceLetGo, announceTaken, setHoldPoint } from './handled';
import { putInScene } from './holding';
import { lookOfCursor } from '@/sim/scene/cursor';
import { Attr } from '@/sim/mind/words';
import { CURSOR, F_OPEN, getHostList, isPet, isToy, Match, PetzMatch, controlSprite, type Container, type Point, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { draws, fixesOf } from '@/sim/context';
import { contains, isEmpty, middle, overlap, shifted } from './geometry';
import { lengthOf } from './heading';
import { clipToPlaypen } from './place';
import { Sound, diceOf } from './sounds';
import { Motion, stateOf } from './state';
import type { ToyCode, ToyRun, ToySprite } from './types';

/** What is in the hand is in front of everything; what hangs on a wall behind it. */
export const IN_THE_HAND = 10000;
export const ON_THE_WALL = -50000;
/** Nothing is thrown faster. */
const FASTEST = 200;

// ---------------------------------------------------------------- the hand

export const buttonDown = (run: ToyRun): boolean => !!run.button;
/** The button went down in this frame. */
export const pressFrame = (run: ToyRun): boolean => !!run.button && !run.buttonPrev;
const rightPressed = (run: ToyRun): boolean => !!run.rhist[0] && !run.rhist[1];
export const cursorIn = (run: Pick<ToyRun, 'cursor'>, rect: Rect): boolean => run.cursor != null && contains(rect, run.cursor);
/** Somebody has taken this frame's click. */
export const clickTaken = (run: ToyRun): boolean => run.vars.sUserStop === run.tick;
export function takeClick(run: ToyRun, sprite: Sprite): void { run.vars.sUserStop = run.tick; run.vars.sUserStopSprite = sprite; }
/** What the hand holds. */
export const inHand = (run: ToyRun): Sprite | null => run.vars.sUserGrab ?? null;
const isFree = (run: ToyRun, t: ToySprite): boolean => stateOf(t).holder === null && inHand(run) === null && !clickTaken(run);
/** How far the hand moved in this frame. */
export const distance = ({ chist: [[x, y], [x0, y0]] }: { chist: [Point, Point] }): number => lengthOf(x0 - x, y0 - y);

/** The click was meant for something: for ten frames a double click does not whistle for the pets. */
export function clickMeant(run: ToyRun): void {
  const shell = run.shl ?? Object.values(run.beh ?? {}).map((b) => (b?.brain as { shl?: ToyRun['shl'] } | undefined)?.shl).find((shl) => shl);
  if (shell) shell.clickedOn = 10;
}

/** The hand clicks on a toy that only wants to be clicked on. */
export function wasClicked(run: ToyRun, t: ToySprite): boolean {
  if (!isFree(run, t) || !pressFrame(run) || !cursorIn(run, t.rect)) return false;
  takeClick(run, t);
  clickMeant(run);
  return true;
}

/** The cursor takes the shape of a hand that holds this. */
export function grabCursor(run: ToyRun, code: Pick<ToyCode, 'getGrabCurs'>, t: ToySprite): void {
  const cursor = lookOfCursor(run);
  cursor.jumpCutToCursor(0);
  cursor.pushTransitionToNeutral(code.getGrabCurs(t));
}

/** A gesture of the hand, some with a sound. */
export function playCursorAnimation(run: ToyRun, t: ToySprite, gesture: number): void {
  const first = gesture === 10 ? 10 : gesture === 11 || gesture === 14 ? 14 : 0;
  if (first) run.event(t, 'cursor.playSoundIndex', first + draws(run as never, 'hand/sounds').int(4));
  lookOfCursor(run).pushStoredAction(gesture);
}

// ---------------------------------------------------------------- holding

export const getGrabbing = (t: ToySprite): Thing => stateOf(t).holder;
/** Somebody took it, or let go of it, since the last frame. */
export const justTaken = (t: ToySprite): boolean => stateOf(t).holder !== null && stateOf(t).lastHolder === null;
export const justLetGo = (t: ToySprite): boolean => stateOf(t).holder === null && stateOf(t).lastHolder !== null;

/** Somebody holds it from now on, or with null nobody. `who`: who let go of it, for the pets that hear of it. */
export function setGrabbing(run: ToyRun, t: ToySprite, holder: Thing, who: Thing = null): void {
  const s = stateOf(t);
  if (s.holder === CURSOR && inHand(run) !== null) run.vars.sUserGrab = null;
  if (holder === CURSOR) {
    run.vars.sUserGrab = t;
    (t.vars as { handKnown?: number }).handKnown = 0;              // (the carrying case: where the hand has it is to be measured again)
    s.depthBefore = t.z;
    t.z = IN_THE_HAND;
    t.flag = true;
    if (t.zfix != null) { s.zNeighbour = null; s.zMode = -1; t.zfix = t.zmode = null; }
  }
  if (holder === null || holder === undefined) t.z = s.depthBefore;
  else { s.wasInAir = false; s.motion = Motion.floor; }
  s.holder = holder;
  s.releasedBy = who;
}

/** Out of the toy it is in, into the scene. */
export function takeOut(run: ToyRun, t: ToySprite): void {
  const host = t.vars.host_toy;
  if (!host) return;
  const home: ToyRun = ((run.session ? ownerRun(asKeeping(run.session), host) : null) as ToyRun | null) ?? run;
  home.beh[host.id]!.hostRemove!(home, host, t, run);
  if (!run.inArea(t)) { run.area.push(t); run.addInHost(t); }
  run.renumber();
}

/** From the shelf, out of another toy, or from a pet's mouth (which goes on holding on to it) into the scene. */
function intoTheOpen(run: ToyRun, t: ToySprite): void {
  if (t.vars.in_case) moveAlpoToHere(run.session as never, asHome(run), t);
  else if (t.vars.host_toy) takeOut(run, t);
  else if (t.vars.hostPet) putInScene(run, t);
}

/** It is where the hand can really move it: in the scene or on its way there, with a pet, or lying openly in a basket. */
export const hostEopen3 = (run: ToyRun, t: ToySprite): boolean =>
  run.inArea(t) || run.crib.includes(t) || !!t.vars.hostPet || t.vars.host_toy?.vars.eopen === 3;

type Handled = Pick<ToyCode, 'getAdj' | 'getGrabCurs' | 'setVelocity' | 'runClicksClicked' | 'runClicksGrabbed' | 'runClicksDropped'>;

/** What a toy makes of the hand in a frame. */
export function runClicks(run: ToyRun, code: Handled, t: ToySprite): void {
  const s = stateOf(t);
  s.lastHolder = s.releasedBy ?? s.holder;
  s.releasedBy = null;
  if ((s.grabbable as unknown) === false) return;
  if (isFree(run, t)) {
    if (cursorIn(run, t.rect)) {
      if (run.inArea(t)) takeClick(run, t);
      if (rightPressed(run)) code.runClicksClicked(run, t);
    }
    if (cursorIn(run, isEmpty(s.grabRect) ? t.rect : s.grabRect) && pressFrame(run)) {
      setGrabbing(run, t, CURSOR);
      grabCursor(run, code, t);
      if (code.getAdj(t, 4) === -1) intoTheOpen(run, t);
      clickMeant(run);
    }
  }
  if (s.holder === CURSOR && !buttonDown(run)) letGo(run, code, t);
  if (justTaken(t) && hostEopen3(run, t)) code.runClicksGrabbed(run, t, null);
  if (justLetGo(t) && hostEopen3(run, t)) code.runClicksDropped(run, t, null, null);
}

/** Out of the hand, with the speed that has. */
function letGo(run: ToyRun, code: Handled, t: ToySprite): void {
  const s = stateOf(t), [[x, y], [x0, y0]] = run.chist as [Point, Point];
  setGrabbing(run, t, null);
  lookOfCursor(run).pushTransitionToNeutral(0);
  code.setVelocity(t, x - x0, y - y0);
  s.speed = s.speed < 0.5 ? 0 : Math.min(s.speed, FASTEST);
  if (s.speed < THROWN) dropInto(run, t);
}

// ---------------------------------------------------------------- putting things into things

/** Whether something wants what is let go of over it. blocks: no, but it is in the way of what is behind it. */
const Offer = { nothing: 0, blocks: 1, takes: 2 } as const;
/** What takes things: the case's shelf, boxes, the closets, the wagon's shelves. */
type Taker = Sprite & { dropTest?(run: ToyRun, t: ToySprite): number; moveInside?(run: ToyRun, t: ToySprite, by: Thing): void };

function offer(run: ToyRun, taker: Taker, t: ToySprite): number {
  const theCase = run.case ?? null, isCase = taker === theCase?.s;
  if (isCase && theCase?.shelf) return getDropTest(theCase as Shelved, asHome(run), t);
  if (taker.dropTest) return taker.dropTest(run, t);
  if (!taker.rect || !(contains(taker.rect, middle(t.rect)) || cursorIn(run, taker.rect)) || !run.inArea(taker)) return Offer.nothing;
  return isCase ? Offer.takes : Offer.blocks;
}

/** Let go of slowly it goes into what is under it, the frontmost first. */
function dropInto(run: ToyRun, t: ToySprite): void {
  for (const taker of everything(run, F_OPEN).reverse() as Taker[]) {
    if (taker === t) continue;
    const answer = offer(run, taker, t);
    if (answer === Offer.blocks) return;
    if (answer !== Offer.takes) continue;
    if (run.case?.shelf && taker === run.case.s) moveAlpoInside(run.case as Shelved, asHome(run), t, CURSOR);
    else if (taker.moveInside) taker.moveInside(run, t, CURSOR);
    else run.event(t, 'dropTestTBD', taker.id ?? null);
    return;
  }
}

/** Everything in the scene that matches, and as the flags (sprites.ts, F_...) say what is in it. */
export function everything(run: ToyRun, flags = 0, match = new Match()): Sprite[] {
  const scene: Container = { children: run.area, eopen: 3 }, found: Sprite[] = [];
  getHostList(scene, found, match, flags, run as never);
  return found;
}

/** The hand has it, or a pet. */
export const isHeld = (run: ToyRun, thing: Sprite): boolean => stateOf(thing).holder === CURSOR || everything(run, 0, new PetzMatch()).some((pet) => controlSprite(pet) === thing);

// ---------------------------------------------------------------- what a toy does when it is taken and let go

/** It moves with a strip of its own (and not with a body of balls, or as part of another toy). */
const hasStrip = (code: Pick<ToyCode, 'getAdj'>, t: ToySprite): boolean => stateOf(t).animated && !!t.player && code.getAdj(t, Attr.body) === -1;
type Sounding = Pick<ToyCode, 'getAdj' | 'foley'>;

export function toyRunClicksGrabbed(run: ToyRun, code: Sounding, t: ToySprite, group?: string | null): void {
  announceTaken(run, code, t);
  tellOfToy(run, t);
  if (!hasStrip(code, t)) return;
  t.player!.reset(true);
  t.player!.pushGroup(group || 'GrabbedA');
  run.updateFilmstripAndRect(t);
}

/** CH-15: a toy with more than one thing to say says any of them when it is taken; in the original only ever the first. */
export function tellAny(run: ToyRun, t: ToySprite): void {
  const { length } = tipsOfToy(run, t);
  if (length > 1 && isOn(fixesOf(run), 'CH-15')) tellOfToy(run, t, diceOf(run, t, 'says').int(length));
}

export function toyRunClicksDropped(run: ToyRun, code: Sounding, t: ToySprite, dropped?: string | null, resting?: string | null): void {
  announceLetGo(run, code, t);
  if (!hasStrip(code, t)) { clipToPlaypen(run, t); return; }
  t.player!.reset(false);
  t.player!.pushGroup(dropped || 'DroppedA');
  t.player!.pushGroup(resting || 'RestingA');
}

/** The rectangle it would have with another frame of its strip. */
export function moveFrameRect(t: ToySprite, frame: number): Rect {
  const now = t.strip!.bounds(t.player!.cur);
  return shifted(t.strip!.bounds(frame), t.rect[0] - now[0], t.rect[1] - now[1]);
}

// ---------------------------------------------------------------- hanging things on walls

/** The hand can take it. Of the scenery only what says so. */
export function getGrabable(thing: Thing | undefined): boolean {
  if (thing === null || typeof thing !== 'object') return false;
  return !!(thing.vars?.grabbable ?? (isToy(thing) || isPet(thing)));
}

const walls = new WeakMap<object, { count: number; bound: Rect; rectList(): Rect[] }>();
const WALL = 3;

/** It is let go of quietly at a free place that is wall all over. overScenery false: not even over a piece of scenery. */
export function wallMountTest(run: ToyRun, t: ToySprite, rect: Rect, overScenery = true): boolean {
  if (everything(run).some((other) => other !== t && !(overScenery && !getGrabable(other)) && overlap(other.rect, rect))) return false;
  if (stateOf(t).speed > 1 || !run.inArea(t)) return false;
  if (!walls.has(run.sc)) walls.set(run.sc, partOf(run.sc as never, WALL));
  const wall = walls.get(run.sc)!, [left, top, right, bottom] = wall.bound;
  const inside = (x: number, y: number): boolean => left <= x && x <= right && top <= y && y <= bottom;
  if (!wall.count || !inside(rect[0], rect[1]) || !inside(rect[2], rect[3])) return false;
  // (parts of the wall that lie over each other count twice)
  let covered = 0;
  const area = (r: Rect): number => (r[3] - r[1]) * (r[2] - r[0]);
  return wall.rectList().some((q) => {
    if (overlap(rect, q)) covered += area([Math.max(rect[0], q[0]), Math.max(rect[1], q[1]), Math.min(rect[2], q[2]), Math.min(rect[3], q[3])]);
    return covered >= area(rect);
  });
}

/** Clocks and pictures: on a wall they stay, elsewhere they fall. */
export function wallMountDropped(run: ToyRun, code: Sounding, t: ToySprite, rect: Rect, dropped: string | null, resting: string | null): void {
  const s = stateOf(t), hangs = wallMountTest(run, t, rect);
  s.physical = !hangs;
  t.z = hangs ? ON_THE_WALL : 0;
  if (hangs) { t.flag = true; code.foley(run, t, Sound.used, -1); }
  toyRunClicksDropped(run, code, t, hangs ? 'MountedA' : dropped, hangs ? 'HangingA' : resting);
}

// ---------------------------------------------------------------- every toy can do this

const HANDLING = {
  click(this: Toy, run: ToyRun, t: ToySprite): void { runClicks(run, this, t); },
  runUpdateGrabbed(this: Toy, run: ToyRun, t: ToySprite): void { setHoldPoint(run, t, ...run.chist[0]!); },
  /** The right button does nothing to most toys. */
  runClicksClicked(): void {},
  runClicksGrabbed(this: Toy, run: ToyRun, t: ToySprite, group: string | null): void { toyRunClicksGrabbed(run, this, t, group); },
  runClicksDropped(this: Toy, run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void { toyRunClicksDropped(run, this, t, dropped, resting); },
  setGrabbing,
};
Object.assign(Toy.prototype, HANDLING);
