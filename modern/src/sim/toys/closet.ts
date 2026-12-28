// The Toy Closet and the Clothes Closet: every toy or garment there is, five to a column. The hand takes a new one out
// each time, and what is put back is gone. Two buttons move the columns along; what is new since the player's last
// visit has a badge and hangs in the middle.
import { lookOfCursor } from '@/sim/scene/cursor';
import { WAIT } from '@/sim/scene/cursor-shape';
import { tellOfToy } from '@/sim/session/tips';
import { endFrame } from './moving';
import { containsPet } from '../keeping/homes';
import type { Filmstrip } from '../body/filmstrip';
import { tdiv } from '../math/petmath';
import { CURSOR, ClotMatch, F_AREAS, ToyzMatch, areaHost, collect, isClot, isToy, type Rect, type Sprite, type Thing } from '../mind/sprites';
import { setDirty, setDirtyRect } from '../stage/dirty';
import type { CasePart, Strip } from '../stage/parts';
import { contains, middle, shifted } from './geometry';
import { clickTaken, cursorIn, grabCursor, inHand, setGrabbing } from './hand';
import { Sound } from './sounds';
import { Registry as OwnRegistry } from '../keeping/registry';
import { Downloads } from '../session/installed';
import type { Oberon, Registry, ToyRun, ToySprite } from './types';

/** `above`: how far above the bottom of its row a thing hangs, from the top row down. */
const CLOSETS = {
  Toy_Closet: { name: 'Toy Closet', clothing: false, above: [7, 8, 10, 10, 10] },
  Clothes_Closet: { name: 'Clothes Closet', clothing: true, above: [10, 10, 10, 11, 12] },
} as const;
export type ClosetName = keyof typeof CLOSETS;

const COLUMNS = 8, ROWS = 5, CELLS = COLUMNS * ROWS;
/** After so many frames there is another one in the place of what was taken. */
const REFILLED = 14;
/** The columns move once in so many frames. */
const PACE = 4;
/** Clothes have numbers from here on. */
const FIRST_GARMENT = 15000;
/** What `flags` of an entry says: it is the game's own, and it can be in a closet. */
const OWN = 1, FOR_CLOSETS = 2;
const Sounds = { moves: 0, refilled: 1 } as const;

/** One of the game's toys, as its list has it; `extra`: something that comes with one. */
interface Entry { id: number; name: string; module: string; flags: number; extra?: string }
type Shell = { showsHourglass?: number; clickedOn?: number };
export type ClosetRun = ToyRun & {
  closet?: Closet | null; closetDownloads?: { toyz: Entry[] };
  loadToy(io: unknown, name: string): Promise<void>;
};

const entriesFor = (all: { toyz: Entry[] }, clothing: boolean): Entry[] => all.toyz.filter((e) => e.flags & FOR_CLOSETS && e.id >= FIRST_GARMENT === clothing);
const listOf = (run: ClosetRun): { toyz: Entry[] } => (run.session as { downloads?: { toyz: Entry[] } } | null | undefined)?.downloads ?? run.closetDownloads!;
/** The names under which the registry knows what the player has seen. */
function fileOf({ module, name }: Entry): string {
  const folder = module.split('/')[0]!;
  return `\\Resource\\${folder}\\${name}.${folder === 'Clothes' ? 'clo' : 'toy'}`;
}

/** Loads all that is in it, since things are made inside a frame. */
export async function preloadCloset(io: unknown, run: ClosetRun, closet: ClosetName): Promise<void> {
  if (!run.session) run.closetDownloads = await Downloads.load(io as never, run.st.product ?? 2);
  await Promise.all(entriesFor(listOf(run), CLOSETS[closet].clothing).map((e) => run.loadToy(io, e.name)));
}

interface Hanging { entry: Entry; isNew: boolean; strip: Filmstrip | null }
/** `held`: the mouse button went down on it and is still down; `off`: but the hand is beside it. */
interface Button { rect: Rect; picture: number; step: -1 | 1; held: boolean; off: boolean }

export class Closet {
  private readonly clothing: boolean;
  private readonly name: string;
  private readonly above: readonly number[];
  private readonly strip: Filmstrip;
  private hanging: Hanging[] | null = null;
  /** The column at the left; there are empty ones at both ends. */
  private first = 0;
  /** Frames until a cell is full again. */
  private readonly empty = new Array<number>(CELLS).fill(0);
  private readonly cells: Rect[];
  private readonly inside: Rect;
  /** With what hangs over the edge. */
  private readonly drawn: Rect;
  private readonly buttons: Button[];
  private heldFor = 0;
  private readonly ownShell: Shell = {};
  private readonly ownRegistry: Registry = new OwnRegistry();

  constructor(private readonly run: ClosetRun, private readonly s: Sprite & { readonly strip: Filmstrip; readonly frame: number }, closet: ClosetName) {
    ({ name: this.name, clothing: this.clothing, above: this.above } = CLOSETS[closet]);
    const strip = this.strip = s.strip, now = strip.bounds(s.frame), [dx, dy] = [s.rect[0] - now[0], s.rect[1] - now[1]];
    const placeOf = (picture: string): Rect => shifted(strip.bounds(strip.commentIndex(picture)) as Rect, dx, dy);
    const [left, top, right, bottom] = this.inside = placeOf('ToysA'), wide = tdiv(right - left, COLUMNS - 1) + 1, high = tdiv(bottom - top, ROWS) + 1;
    this.drawn = [left, top, right, bottom + 20];
    // (of the first and the last column only a half is to be seen)
    this.cells = Array.from({ length: CELLS }, (_, i): Rect => shifted([0, 0, wide, high], wide * tdiv(i, ROWS) - tdiv(wide, 2) - 2 + left, high * (i % ROWS) + top));
    this.buttons = ([['ButtA', -1], ['ButtB', 1]] as const).map(([name, step]) => ({ rect: placeOf(name), picture: strip.commentIndex(name), step, held: false, off: false }));
    Object.assign(s.vars!, { clipable: false, grabbable: false, physical: false, saveable: false, hosted: [], eopen: 0 });
    s.sid ??= 1000;
    Object.assign(s, { caseDraw: () => this.drawOps(), dropTest: (at: ToyRun, t: ToySprite) => this.dropTest(at, t), moveInside: (at: ToyRun, t: ToySprite, by: Thing) => this.putBack(at, t, by) });
    run.closet = this;
  }

  /** The cursor asks whether something was loaded. */
  shl(): Shell { return (this.run.shl as Shell | undefined) ?? this.ownShell; }
  private get registry(): Registry { return this.run.session?.reg ?? this.ownRegistry; }

  // ---------------------------------------------------------------- every frame

  runAlways(run: ClosetRun, s: Sprite): void {
    endFrame(s);
    if (!this.hanging) { this.fill(run); setDirty(s); }
    this.empty.forEach((frames, i) => {
      if (frames === 1) { this.sound(Sounds.refilled); setDirty(s); }
      this.empty[i] = Math.max(frames - 1, 0);
    });
  }
  update(): void {}

  private sound(index: number): void { this.run.sound(this.s, index, 0, 100, 0, 0); }

  /** Hangs up everything: what the player has seen on both sides of what is new. */
  private fill(run: ClosetRun): void {
    run.event(this.s, 'cursor', 'JumpCutToCursor', -99);
    lookOfCursor(run).jumpCutToCursor(WAIT);
    const { registry } = this, count = `${this.name}'s ListSize`, files = `${this.name}'s NameInfo`;
    const seen = registry.get<string[]>(files, []).slice(0, Math.max(registry.get(count, 0), 0)), all = entriesFor(listOf(run), this.clothing);
    const known = all.filter((e) => seen.includes(fileOf(e))), fresh = all.filter((e) => !known.includes(e)), half = tdiv(known.length + 1, 2);
    this.hanging = [...known.slice(0, half), ...fresh, ...known.slice(half)].map((entry) => ({
      entry, isNew: fresh.includes(entry) && !(entry.flags & OWN), strip: (run.toyKit.get(entry.name) as { away?: Filmstrip } | undefined)?.away ?? null,
    }));
    seen.push(...fresh.map(fileOf));
    if (seen.length) { registry.set(count, seen.length); registry.set(files, seen); } else { registry.delete(count); registry.delete(files); }
    this.first = tdiv(tdiv(all.length, ROWS), 2) - tdiv(COLUMNS, 2);
    this.shl().showsHourglass = 1;                                     // (the hourglass can go)
  }

  // ---------------------------------------------------------------- the hand

  click(run: ClosetRun, s: Sprite): void {
    if (inHand(run) !== null || (clickTaken(run) && run.vars.sUserStopSprite !== s)) { for (const b of this.buttons) this.release(b); return; }
    if (run.button && !run.buttonPrev) this.pressed(run);
    else if (!run.button && run.buttonPrev) for (const b of this.buttons) this.release(b);
    for (const b of this.buttons) {
      if (!b.held) continue;
      if (b.off === cursorIn(run, b.rect)) { b.off = !b.off; this.showAgain(b.rect); }
      if (this.heldFor++ % PACE === 0) this.scroll(b.step);
    }
  }

  private pressed(run: ClosetRun): void {
    if (cursorIn(run, this.inside)) this.cells.some((cell, i) => cursorIn(run, cell) && !this.empty[i] && !!this.at(i) && this.take(run, i));
    for (const b of this.buttons) {
      if (!cursorIn(run, b.rect)) { this.release(b); continue; }
      this.shl().clickedOn = 10;                                  // (it was meant for this: no pet is called)
      Object.assign(b, { held: true, off: false });
      this.heldFor = 0;
      this.showAgain(b.rect);
    }
  }
  private release(b: Button): void {
    if (b.held) this.showAgain(b.rect);
    b.held = false;
  }
  private showAgain(rect: Rect): void { setDirtyRect(this.s, rect); }

  private scroll(step: -1 | 1): void {
    const last = tdiv(this.hanging!.length, ROWS) - 1, to = step < 0 ? Math.max(this.first - 1, 2 - COLUMNS) : Math.min(this.first + 1, last);
    if (to !== this.first) { this.sound(Sounds.moves); this.showAgain(this.drawn); }
    this.first = to;
    this.empty.fill(0);
  }

  private at(cell: number): Hanging | undefined { return this.hanging?.[this.first * ROWS + cell]; }

  /** The hand holds a new one of what hangs there. */
  private take(run: ClosetRun, cell: number): true {
    const hanging = this.at(cell)!, { entry } = hanging, t = run.dllNew(entry.name, (entry.extra ?? 0) as number);
    run.initToy(t, true);
    const code = run.beh[t.id]!;
    tellOfToy(run, t);
    setGrabbing(run, t, CURSOR);
    code.foley(run, t, Sound.pickedUp, -1);
    grabCursor(run, code, t);
    this.passThrough(run, t);
    this.shl().clickedOn = 10;
    this.empty[cell] = REFILLED;
    hanging.isNew = false;
    setDirty(this.s);
    run.event(this.s, 'closetTake', entry.name);
    return true;
  }

  /** Into the closet and out of it: toys do things then, such as filling themselves. */
  private passThrough(run: ClosetRun, t: ToySprite): void {
    const code = run.beh[t.id]!, waiting = run.crib.indexOf(t);
    if (waiting >= 0) { run.crib.splice(waiting, 1); run.remInHost(t); }
    t.vars.add_host = 'closet';
    code.addInHostExtra(run, t, 0);
    delete t.vars.add_host;
    t.vars.rem_host = 'closet';
    code.remInHostExtra(run, t, null, null);
    delete t.vars.rem_host;
    run.area.push(t);
    run.addInHost(t);
    run.renumber();
  }

  // ---------------------------------------------------------------- what is put back

  /** 0: it is not over the closet, 1: the closet does not want it, 2: it does (hand.ts). */
  private dropTest(run: ToyRun, t: ToySprite): number {
    if (!contains(this.inside, middle(t.rect)) && !cursorIn(run, this.inside)) return 0;
    const { caseable = true, saveable = true } = t.vars as { caseable?: boolean; saveable?: boolean };
    return (caseable || !saveable) && !containsPet(t) ? 2 : 1;
  }
  private putBack(run: ToyRun, t: ToySprite, by: Thing): void {
    if (!(this.clothing ? isClot(t) : isToy(t))) return;
    const code = run.beh[t.id]!;
    code.setShouldIBeDeleted(run, t);
    if (by !== null) code.foley(run, t, Sound.putDown, -1);
  }
  /** All that lies about in the scene goes back. */
  clearUp(run: ToyRun): void {
    const lying = collect(areaHost(run as never), this.clothing ? new ClotMatch() : new ToyzMatch(), F_AREAS, run as never) as ToySprite[];
    for (const t of lying) if (this.clothing || (run.beh[t.id]!.getAdj(t, 4) === -1 && !containsPet(t))) this.putBack(run, t, null);
  }

  // ---------------------------------------------------------------- drawn

  drawOps(): CasePart[] {
    const row = (i: number): number => i % ROWS;
    /** In the middle of the cell, with one edge where the thing hangs. */
    const picture = (strip: Filmstrip, frame: number, i: number, edge: 'top' | 'bottom'): CasePart => {
      const rect = strip.bounds(frame) as Rect, cell = this.cells[i]!, line = cell[3] - this.above[row(i)]!;
      return ['clipframe', strip as Strip, frame, shifted(rect, middle(cell)[0] - middle(rect)[0], line - rect[edge === 'top' ? 1 : 3]), this.drawn];
    };
    const cells = this.cells.flatMap((_, i) => { const hanging = this.at(i); return hanging ? [{ i, hanging }] : []; }), badge = this.strip.commentIndex('NewsA');
    return [
      ...cells.flatMap(({ i, hanging: { strip } }) => (strip && !this.empty[i] ? [picture(strip, strip.commentIndex('AwayA') + row(i), i, 'bottom')] : [])),
      ...cells.flatMap(({ i, hanging }) => (hanging.isNew && i >= ROWS && i < CELLS - ROWS ? [picture(this.strip, badge + row(i), i, 'top')] : [])),
      ...this.buttons.map((b): CasePart => ['clipframe', this.strip as Strip, b.picture + (b.held && !b.off ? 1 : 0), b.rect, b.rect]),
    ];
  }
}

/** The menu's "Clean Up". */
export function clearUpCloset(session: Oberon & { find(name: string): { run?: ClosetRun | null } | null; readonly run: ToyRun }, closet: ClosetName): void {
  session.find(CLOSETS[closet].name)?.run?.closet?.clearUp(session.run);
}
