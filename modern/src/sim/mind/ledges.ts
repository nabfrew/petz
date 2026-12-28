// Ledges: window sills, shelves and the like that pets can be on. Most belong to the room or to a stool; the carrying case
// has one along its top.
import { ledgeWithId, ledgesOf } from '../rooms/ledges';
import { State } from './words';
import { Edge } from './edges';
import { petDraws, type Brain, type PetLedge } from './brain';
import { Reset } from '../body/script-player';
import { CASE, isPet, isSprite, type Rect, type Run, type Sprite, type Thing } from './sprites';

/** A cat walks along anything narrower on tiptoe. */
export const NARROW = 50;
const isEmpty = ([left, top, right, bottom]: Rect): boolean => left > right || top > bottom;

/** The ledges of a room that pets like to be on. The original meant to let cats have the others too, but never does (OB-480). */
export const ledgesHere = (run: Run): PetLedge[] => (ledgesOf(run as never) as PetLedge[]).filter((l) => l.forPets);

interface CaseWithTop { readonly s: Sprite; readonly ledge?: Rect | null }
const TOPS = new WeakMap<CaseWithTop, PetLedge>();
/** The top of the case: it is always where the case is. There is none while the case is folded up. */
function topOf(kase: CaseWithTop): PetLedge {
  let top = TOPS.get(kase);
  if (!top) TOPS.set(kase, top = { get rect(): Rect { return kase.ledge ? [...kase.ledge] : [1, 1, 0, 0]; }, reachDown: 0, forPets: 1, petsOn: 0, interested: [] });
  return top;
}

/** To the ledge: a jump up at one of its sides. */
function jumpUp(b: Brain, ledge: PetLedge, edge: number): void {
  b.ledge = ledge;
  b.putUtilityAtJumpOnEdge(ledge, edge);
  b.edge = edge;
  b.variant = 0;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.prepareForJump);
}
function sitOn(b: Brain): void {
  b.resetStack(Reset.AfterAction, 5);
  b.newState(State.onLedge);
}

export const METHODS = {
  getLedgeList() { return ledgesHere(this.pet.run); },
  ownLedgeOf(thing: Thing): PetLedge | null {
    const { run } = this.pet, kase = (run.case ?? null) as CaseWithTop | null;
    return kase !== null && (thing === CASE || thing === kase.s) ? topOf(kase) : null;
  },
  ledgeOf(thing: Thing): PetLedge | null {
    if (!isSprite(thing)) return null;
    if (thing === this.sprite) return this.standsOn;
    if (isPet(thing)) return thing.pet!.brain?.standsOn ?? null;
    return ledgeWithId(this.pet.run as never, (thing.vars as { ledge?: number | null } | undefined)?.ledge ?? null) as PetLedge | null;
  },

  beOnLedge1(ledge: PetLedge) {
    this.about = null;
    this.ledge = ledge;
    sitOn(this);
  },
  jumpToLedge2(ledge: PetLedge, edge: number) {
    this.about = null;
    jumpUp(this, ledge, edge);
  },
  /** Up on a thing. */
  jumpToSpriteLedge2(thing: Thing, edge: number) {
    this.about = thing;
    const ledge = this.ledge = this.ownLedgeOf(thing);
    if (ledge === null || isEmpty(ledge.rect)) return;
    if (!ledge.interested.includes(this.sprite)) ledge.interested.push(this.sprite);
    jumpUp(this, ledge, edge);
  },
  sitOnSpriteLedge1(thing: Thing) {
    this.about = thing;
    this.ledge = this.ownLedgeOf(thing);
    if (this.ledge !== null && !isEmpty(this.ledge.rect)) sitOn(this);
  },

  /** The place dockSpot is where a jump at an edge is to end: up on the wall, or a little way in from the side of the ledge. */
  putUtilityAtJumpOnEdge(ledge: PetLedge | null, edge: number) {
    let [x, y] = this.getSpriteLocation1(this.sprite);
    const [screenLeft, , screenRight] = this.screen();
    if (edge === Edge.leftWall || edge === Edge.rightWall || edge === Edge.ceiling) {
      if (edge !== Edge.ceiling) x = edge === Edge.leftWall ? screenLeft : screenRight;
      y -= 150 + petDraws(this, 'edges').int(100);
    } else if (edge === Edge.ledgeLeft) [x, y] = [ledge!.rect[0] + 50, ledge!.rect[1]];
    else if (edge === Edge.ledgeRight) [x, y] = [ledge!.rect[2] - 50, ledge!.rect[1]];
    this.dockSpot.place(x, y);
  },

  /** It is on, as a tap or a fire can be. */
  getActiveOf(thing: Thing): boolean {
    if (!isSprite(thing) || isPet(thing)) return false;
    const prop = (this.pet.run.beh as Record<string, { getActive?(run: Run, thing: Sprite): unknown }> | undefined)?.[thing.id];
    return !!prop?.getActive?.(this.pet.run, thing);
  },
  getNameOf(thing: Thing): string { return isSprite(thing) ? (thing.vars as { name?: string } | undefined)?.name ?? '' : ''; },
  eyesNormal() { this.eyes('normal'); },
} satisfies Record<string, unknown> & ThisType<Brain>;

/** What every pet starts with. */
export const FIELDS = { ledge: null, edge: 0, jumpedTo: null, standsOn: null, notedToo: 0, number: 0, number2: 0, number3: 0, attendsTo: null, ledgeEvent: -1, ledgeThing: null };
