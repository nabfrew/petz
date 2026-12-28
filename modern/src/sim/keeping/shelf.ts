// Shelves: the one of the carrying case, and scenery that works the same (src/sim/rooms/shelf.ts). A shelf has slots;
// a toy in a slot shows how it looks when put away, and what fits into another toy there goes into that.
import { draws, type Draws, type HasSession } from '@/sim/context';
import { isBasketLike, type Point, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Event } from '@/sim/mind/words';
import { contains, middle } from '@/sim/toys/geometry';
import { cursorIn } from '@/sim/toys/hand';
import { endFrame } from '@/sim/toys/moving';
import { stateOf } from '@/sim/toys/state';
import type { ToyCode, ToyRun, ToySprite } from '@/sim/toys/types';
import { shelvedRect } from '../stage/scene-file';
import { setComeHere, setShownDirty, takeAway } from '../toys/holding';
import { asHome, asKeeping, containsPet, homeOf, ownerRun, rehome, type Home, type KeepingSession } from './homes';
import { shelfToys } from './records';

/** A shelf: the case's, or a piece of scenery with one. */
export interface Shelved {
  readonly s: Sprite & { vars?: { hosted?: (Sprite | null)[] } };
  readonly nslots: number;
  readonly cols: number;
  readonly rows: number;
  /** 0: the case is folded, 1: it is open. */
  readonly size: number;
  readonly slotRects: readonly Rect[];
  /** Where in its slot a toy lies: not all of them quite in the middle. */
  readonly slotPoints: Point[];
  /** Where toys can be put. */
  readonly toyz: Rect;
  /** The case has the session here, scenery its scene. */
  readonly run: unknown;
  /** The fridge makes a sound. */
  readonly dropSound?: boolean;
  /** Scenery's: a toy has come in. */
  added?(run: Home, t: ToySprite): void;
  fixRects(...how: unknown[]): void;
}

/** What the code of toys that go into others may have besides. */
type ShelfCode = ToyCode & {
  /** The first of its pictures on a shelf; and more to draw there. */
  awayIndex?(run: Home, t: ToySprite): number;
  awayOps?(t: ToySprite): unknown[];
  getMoreRoom?(run: Home, t: ToySprite): boolean;
  moveAlpoInside?(run: Home, t: ToySprite, what: ToySprite, by: Thing): unknown;
  /** It has been put away: a basket empties itself. */
  putStuffInShelf?(run: Home, t: ToySprite, c: Shelved): void;
  doDefaultPhysics?(run: Home, t: ToySprite, letGo: boolean): void;
};
/** What it fits into, and what fits into it: kinds of things; and its picture on the shelf. */
interface ShelfVars { fitsInto?: number; takes?: number; away_frame?: number; cleanup_order?: number; shelf_host?: () => void }
const shelfVars = (t: ToySprite): ShelfVars => t.vars as ShelfVars;
const codeIn = (home: Home | null, t: ToySprite): ShelfCode | null => (home?.beh[t.id] ?? null) as ShelfCode | null;
const asRun = (run: Home): ToyRun => run as unknown as ToyRun;

const sessionOf = (c: Shelved): KeepingSession => {
  const run = c.run as KeepingSession | { session: KeepingSession };
  return 'cribRun' in run ? run : run.session;
};
const dice = (session: unknown): Draws => draws({ session } as HasSession, 'shelf');

// what a pet takes from the shelf moves to its scene (holding.ts cannot import this one: they need each other)
setComeHere((session, t, run) => {
  const its = asKeeping(session), toy = t as ToySprite;
  if (ownerRun(its, toy) !== null) rehome(its, toy, asHome(run));
});

/** A little to the left or right of the middle. */
export const askew = (session: unknown): number => dice(session).int(6) - 3;
const rowPicture = (c: Shelved, slot: number): number => Math.trunc(slot / c.cols) - c.rows + 5;

/** On a shelf toys are dry again; and those that lay about are the first to be put away the next time. */
export function putAway(t: ToySprite): void {
  const v = shelfVars(t);
  if ((v.cleanup_order ?? 1) === 1) v.cleanup_order = 0;
  if (t.vars.adj[Attr.wet] === 1) t.vars.adj[Attr.wet] = 0;
}

/** Out of the scene, the crib or another toy into this slot. */
export function moveAlpoToHost(c: Shelved, run: Home, t: ToySprite, slot: number): void {
  const its = asRun(run);
  if (its.inArea(t)) {
    its.xstage?.fixStage(t);
    its.areaRemove(t);
    its.remInHost(t);
  } else if (run.crib.includes(t)) {
    run.crib.splice(run.crib.indexOf(t), 1);
    its.remInHost(t);
  } else if (t.vars.host_toy) run.beh[t.vars.host_toy.id]?.hostRemove?.(its, t.vars.host_toy, t);

  c.s.vars!.hosted![slot] = t;
  const isCase = !c.added, code = run.beh[t.id];
  if (isCase) { putAway(t); t.vars.in_case = c.s; } else c.added!(run, t);
  if (code) {
    const v = shelfVars(t);
    if (isCase) t.vars.add_host = 'case';
    v.shelf_host = isCase ? () => c.fixRects(true) : () => c.fixRects(run, c.s, true);
    code.addInHostExtra(its, t, isCase ? 2 : c.s.vars!.eopen!);
    delete t.vars.add_host;
    delete v.shelf_host;
  }
  its.renumber();
}

/** From the case into the scene. */
export function moveAlpoToHere(session: KeepingSession & { readonly case: Shelved }, run: Home, t: ToySprite): void {
  const slots = session.case.s.vars!.hosted!, its = asRun(run);
  slots.forEach((s, i) => { if (s === t) slots[i] = null; });
  delete t.vars.in_case;
  rehome(session, t, run);
  const code = run.beh[t.id];
  if (code) {
    t.vars.rem_host = 'case';
    code.remInHostExtra(its, t, null, null);
    delete t.vars.rem_host;
  }
  if (!its.inArea(t)) { its.area.push(t); its.addInHost(t); }
  its.renumber();
}

/** Shows the picture of a put-away toy in its slot. `picture`: which of them, nearer or farther. */
export function moveAwayFrameTo(t: ToySprite, picture: number, slot: Rect, place: Point, session: KeepingSession, run: Home | null = null): void {
  if (!t.away) return;
  const home = ownerRun(session, t), code = codeIn(home, t), its = asRun((home ?? run)!);
  const frame = shelfVars(t).away_frame = (code?.awayIndex ? code.awayIndex(home!, t) : t.away.commentIndex('AwayA')) + picture;
  t.rect = shelvedRect(t.away, frame, slot, place);
  t.vars.moved = true;
  stateOf(t).grabRect = [0, 0, 0, 0];
  if (t.vars.in_case) setShownDirty(its, t, true);
  code?.clipOverride?.(its, t);
  code?.fixRects(its, t, false);
}

const showInSlot = (c: Shelved, t: ToySprite, slot: number, run: Home | null = null): void =>
  moveAwayFrameTo(t, rowPicture(c, slot), c.slotRects[slot]!, c.slotPoints[slot]!, sessionOf(c), run);
/** The shelf has moved. */
export function fixShelf(c: Shelved): void { shelfToys(c).forEach((t, slot) => { if (t !== null) showInSlot(c, t, slot); }); }

export function drawOps(c: Shelved): unknown[] {
  if (c.size !== 1) return [];
  return shelfToys(c).flatMap((t) => {
    const frame = t && shelfVars(t).away_frame;
    if (!t?.away || frame === undefined || frame === null) return [];
    return [['frame', t.away, frame, t.rect.slice(0, 2)], ...codeIn(ownerRun(sessionOf(c), t), t)?.awayOps?.(t) ?? []];
  });
}

/** The toys on it from the last to the first: what the hand does to them; and the end of their frame. */
export function runClicks(c: Shelved, run: Home): void {
  for (const t of shelfToys(c).reverse()) {
    if (t !== null && c.s.vars!.hosted!.includes(t)) codeIn(ownerRun(sessionOf(c), t), t)?.click?.(asRun(run), t);
  }
}
export function runAlways(c: Shelved, run: Home): void {
  for (const t of shelfToys(c).reverse()) {
    if (t === null) continue;
    const code = codeIn(ownerRun(sessionOf(c), t), t);
    if (code?.runAlways) code.runAlways(asRun(run), t); else endFrame(t);
  }
}

/**
 * Whether it takes a toy that is let go here: 0 no, 1 no, but it is in the way, 2 yes. (So does the folded case, where
 * the edge of its shelf, not to be seen then, is under it.)
 */
export function getDropTest(c: Shelved, run: Home, t: ToySprite, isOpen = true): number {
  const its = asRun(run), isOver = (rect: Rect): boolean => contains(rect, middle(t.rect)) || cursorIn(its, rect);
  if (!isOver(c.s.rect)) return 0;
  if (stateOf(t).caseable && !containsPet(t) && isOpen && isOver(c.toyz)) return 2;
  return its.inArea(c.s) ? 1 : 0;
}

/** `what` goes into another toy on the shelf, or that into it: a brush into the Paint Can, the lid onto the present. */
function putInto(c: Shelved, run: Home, toy: ToySprite, what: ToySprite): unknown {
  const slots = c.s.vars!.hosted!, from = homeOf(run, what), home = homeOf(run, toy);
  if (slots.includes(what)) {
    slots.forEach((s, i) => { if (s === what) slots[i] = null; });
    delete what.vars.in_case;
    delete what.vars.host_toy;
    from.beh[what.id]?.remInHostExtra(asRun(from), what, null, null);
  } else takeAway(from, what);
  if (from !== home) rehome(sessionOf(c), what, home);
  return codeIn(home, toy)!.moveAlpoInside!(home, toy, what, null);
}

/** It flies off: `speed` pixels a frame, that way. */
export function spurtFromShelf(run: Home, t: ToySprite, speed: number, heading: number): void {
  Object.assign(stateOf(t), { speed, heading });
  codeIn(run, t)!.doDefaultPhysics!(run, t, true);
}

/** Puts a toy away, in the free slot nearest to where it is. `by`: who does. False: there was no room. */
export function moveAlpoInside(c: Shelved, run: Home, t: ToySprite, by: Thing): unknown {
  const [x, y] = middle(t.rect), slots = c.s.vars!.hosted!, session = sessionOf(c), chance = dice(session), its = asRun(run);
  const nearest = (suits: (in_: ToySprite | null) => boolean): number => {
    let best = -1, least = 32000;
    slots.slice(0, c.nslots).forEach((s, i) => {
      if (!suits(s as ToySprite | null)) return;
      const [slotX, slotY] = middle(c.slotRects[i]!), far = Math.sqrt((slotX - x) ** 2 + (slotY - y) ** 2);
      if (far < least) { least = far; best = i; }
    });
    return best;
  };
  const hasRoom = (s: ToySprite): boolean => { const home = homeOf(run, s); return !!codeIn(home, s)?.getMoreRoom?.(home, s); };
  const { fitsInto = -1, takes = -1 } = shelfVars(t);

  if (fitsInto !== -1) {
    const slot = nearest((s) => s !== null && s.vars.adj[Attr.kind] === fitsInto && hasRoom(s));
    if (slot !== -1) return putInto(c, run, slots[slot] as ToySprite, t);
  }
  let slot = -1;
  if (takes !== -1 && hasRoom(t)) {
    slot = nearest((s) => s !== null && s.vars.adj[Attr.kind] === takes);
    if (slot !== -1) putInto(c, run, t, slots[slot] as ToySprite);
  }
  if (slot === -1) slot = nearest((s) => s === null);
  if (slot === -1) {
    if (by !== null && isBasketLike(by)) spurtFromShelf(run, t, 30, chance.int(256) - 128);
    return false;
  }
  moveAlpoToHost(c, run, t, slot);
  if (by !== null) {
    its.event(t, 'petEventFrom', Event.putAway, by);
    if (c.dropSound) its.sound(c.s, 7 + chance.int(2), 0, 100, 0, 0);
  }
  c.slotPoints[slot] = [askew(session), c.slotPoints[slot]![1]];
  showInSlot(c, t, slot, run);
  codeIn(run, t)?.putStuffInShelf?.(run, t, c);
  return true;
}
