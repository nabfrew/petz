// Boxes: treats, seeds, lumps of coal, things for the tree. There is always one more in them: when the last is
// taken out, the next is there. What came out can be put back, and is gone then.
import type { Rect, Thing } from '@/sim/mind/sprites';
import { Attr } from '@/sim/mind/words';
import { contains, middle } from './geometry';
import { cursorIn } from './hand';
import { ToyHost, initHost } from './host';
import { moveTo } from './moving';
import type { OwnSounds } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, ToyRun, ToySprite, ToyVars } from './types';

/** What says of a thing that it goes back into the box it came out of. */
type Fits = 'tboxable' | 'sboxable';
type BoxVars = ToyVars & { inside: Rect };
const insideOf = (t: ToySprite): Rect => (t.vars as BoxVars).inside;

/** The part of a thing that the hand can take. */
export function setGrabRect(t: ToySprite, rect: Rect): void { stateOf(t).grabRect = [...rect]; }

/** The fields in capitals say what is in it. */
export class Box extends ToyHost {
  static override GRAB_CURS = 5;
  /** The kind (Attr.kind) of what is in it, and which class of the toy's file that is. */
  static ITEM_CODE = 33;
  static ITEM_INDEX = 1;
  static ABLE: Fits = 'tboxable';
  /** How far down from its top edge its opening reaches, on the shelf of the case and elsewhere. */
  static CASE = 20;
  static FLOOR = 25;
  private get kind(): typeof Box { return this.constructor as typeof Box; }

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(t.vars, { inside: [0, 0, 0, 0], hosted: [], eopen: 1 });
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
    t.moveInside = (scene, thing, by) => { this.moveAlpoInside(scene, t, thing, by); };
  }

  override initHostStuff(run: ToyRun, t: ToySprite): void {
    initHost(run, t, 1, (product, refill) => this.realFillOnce(run, t, product, refill));
    this.getNew(run, t);
  }
  getNew(run: ToyRun, t: ToySprite): void { this.moveAlpoInside(run, t, this.newChild(run, t, this.kind.ITEM_INDEX), null); }

  /** `by`: who puts it in; null: it is one of its own, made just now. */
  moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, by: Thing): boolean {
    if (thing.vars.adj[Attr.kind] === this.kind.ITEM_CODE && by !== null) {
      run.beh[thing.id]?.setShouldIBeDeleted(run, thing);
      return true;
    }
    moveTo(thing, middle(insideOf(t)));
    setGrabRect(thing, insideOf(t));
    this.hostAdd(run, t, thing);
    return true;
  }

  override remAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void {
    if (this.hosted(t).every((c) => c === null)) this.getNew(run, t);
    super.remAlpoExtra(run, t, child);
  }

  /** Does it take what is let go of here? See hand.ts, `Offer`. */
  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    const opening = insideOf(t);
    if (!contains(opening, middle(thing.rect)) && !cursorIn(run, opening)) return 0;
    if ((thing.vars as Partial<Record<Fits, boolean>>)[this.kind.ABLE] && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }
  getMoreRoom(_run: ToyRun, _t: ToySprite): boolean { return true; }
  inCase(_run: ToyRun, t: ToySprite): boolean { return !!t.vars.in_case; }

  /** What is in it is behind its front: only at the opening can it be taken. */
  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    const v = t.vars as BoxVars, inside = this.hosted(t).filter((c) => c !== null);
    if (v.moved || all) {
      v.moved = false;
      const [left, top, right] = t.rect;
      v.inside = [left, top, right, top + (this.inCase(run, t) ? this.kind.CASE : this.kind.FLOOR)];
      for (const child of inside) {
        moveTo(child, middle(v.inside));
        this.childSetDirty(run, t, child);
      }
    }
    const topmost = inside.at(-1);
    if (topmost) setGrabRect(topmost, v.inside);
  }
}

/** Cardboard: it rustles. */
export const CARDBOARD: OwnSounds = { pickedUp: { own: [4, 5] }, putDown: { own: [0, 3], onGround: true }, hits: { own: [0, 3], onGround: true } };

/** What comes out of a box can go back into one, and is not there again when the game is started again. */
export function comesFromBox(t: ToySprite, treat = true, seed = true, holeable = true, saveable = false): void {
  Object.assign(t.vars, { sboxable: seed, tboxable: treat });
  Object.assign(stateOf(t), { holeable, saveable });
}

/** A treat. Which one is data: `STRIP` is its picture, in the files of the box. */
export class Treat extends Toy {
  static STRIP = '';
  static TITLE = '';
  /** Scenes ask for these when they make one. */
  static nameOf(): string { return this.TITLE; }
  static preload(io: Io, _run: ToyRun, box: string): Promise<void> { return preloadStrip(io, box, this.STRIP); }

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    comesFromBox(t);
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, (this.constructor as typeof Treat).STRIP); }
}
