// What things stand or lie in and can still be seen: a basket, a vase, the present, the paint can. Its opening is a
// part of where it is drawn; what is in it stays there when it is moved.
import { asHome } from '../keeping/homes';
import { loadOne, saved } from '../keeping/records';
import { moveAlpoInside, type Shelved } from '../keeping/shelf';
import type { Rect, Thing } from '@/sim/mind/sprites';
import { setGrabRect } from './box';
import { contains, middle } from './geometry';
import { cursorIn, moveFrameRect, takeOut } from './hand';
import { ToyHost, hostName, initHost, registry } from './host';
import { setDirtyRect, setDirtyRegion } from './holding';
import { moveTo } from './moving';
import { stateOf } from './state';
import type { Oberon, ToyRun, ToySprite, ToyVars } from './types';

type VesselVars = ToyVars & { inside: Rect };
export const insideOf = (t: ToySprite): Rect => (t.vars as VesselVars).inside;
const isThere = (s: ToySprite | null): s is ToySprite => s !== null;
/** In a scene, or on its way there: not on a shelf, in another toy or with a pet. */
export const isInScene = (run: ToyRun, t: ToySprite): boolean => run.inArea(t) || run.crib.includes(t);

/**
 * What is in it goes where it went since the frame began. (Moved twice in one frame it would go the first way
 * twice, OB-253, which nothing does.)
 */
export function followLog(t: ToySprite, inside: readonly ToySprite[]): void {
  const [before] = stateOf(t).trail;
  if (!t.vars.moved || !before) return;
  const [x0, y0] = middle(before), [x1, y1] = middle(t.rect);
  for (const child of inside) {
    const [x, y] = middle(child.rect);
    moveTo(child, [x + x1 - x0, y + y1 - y0]);
  }
}

export abstract class Vessel extends ToyHost {
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(t.vars, { inside: [0, 0, 0, 0], hosted: [], eopen: this.openness });
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
    t.moveInside = (scene, thing, by) => { this.moveAlpoInside(scene, t, thing, by); };
  }
  private get openness(): 0 | 1 | 2 | 3 { return (this.constructor as typeof ToyHost).EOPEN as 0 | 1 | 2 | 3; }
  protected inside(t: ToySprite): ToySprite[] { return this.hosted(t).filter(isThere); }

  override initHostStuff(run: ToyRun, t: ToySprite): void { initHost(run, t, this.openness, (product, refill) => this.realFillOnce(run, t, product, refill)); }
  /** What was in it when the game ended. */
  loadToyz(run: ToyRun, t: ToySprite): void {
    const kept = registry(run);
    if (kept) for (const record of saved(kept, hostName(t))) this.moveAlpoInside(run, t, loadOne(asHome(run), record), null);
  }
  destroy(ob: Oberon, run: ToyRun, t: ToySprite): void { this.saveHosted(ob, run, t); }

  // ---------------------------------------------------------------- putting in and taking out

  /** See hand.ts: 0 not here, 1 it stays outside, 2 it goes in. */
  abstract getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number;
  getMoreRoom(_run: ToyRun, _t: ToySprite): boolean { return true; }
  protected isOverOpening(run: ToyRun, t: ToySprite, thing: ToySprite): boolean { return contains(insideOf(t), middle(thing.rect)) || cursorIn(run, insideOf(t)); }
  /** `by`: who puts it in; null: it was in there. */
  abstract moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, by: Thing): boolean;

  /** While there is a pet in it, it is drawn anew in every frame, as pets are. */
  override addAlpoExtra(_run: ToyRun, t: ToySprite, child: ToySprite): void { t.xsAlways = Number(t.xsAlways ?? 0) + Number(child.xsAlways ?? 0); }
  override remAlpoExtra(_run: ToyRun, t: ToySprite, child: ToySprite): void { t.xsAlways = Number(t.xsAlways ?? 0) - Number(child.xsAlways ?? 0); }

  /** It is part of the thing: it does not leave it on the shelf. */
  protected belongsToIt(_child: ToySprite): boolean { return false; }
  /** It goes into the case: what is in it goes there too, or stays outside. */
  putStuffInShelf(run: ToyRun, t: ToySprite, theCase: unknown): void {
    for (const child of this.inside(t)) if (!this.belongsToIt(child) && !(stateOf(child).caseable && moveAlpoInside(theCase as Shelved, asHome(run), child, t))) takeOut(run, child);
  }

  // ---------------------------------------------------------------- where everything is

  /** Where its opening is now. */
  protected abstract opening(run: ToyRun, t: ToySprite): Rect;
  /** Moves something in it to where it can be (`move`), and lets the hand take only what of it can be seen. */
  abstract setRects(run: ToyRun, t: ToySprite, child: ToySprite, move: boolean): void;
  /** They are all where they are to be. */
  protected placed(_run: ToyRun, _t: ToySprite, _inside: readonly ToySprite[]): void {}

  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    const inside = this.inside(t);
    followLog(t, inside);
    const fresh = all || !!t.vars.moved;
    if (fresh) {
      t.vars.moved = false;
      (t.vars as VesselVars).inside = this.opening(run, t);
    }
    for (const child of inside) if (child.toy) this.setRects(run, t, child, fresh);
    this.placed(run, t, inside);
  }
  /** It is drawn with the vessel: that it changed needs no drawing of its own. */
  protected isDrawn(run: ToyRun, t: ToySprite, child: ToySprite): void {
    setDirtyRect(run, t, child.rect, false);
    setDirtyRegion(run, t, child, false);
  }

  /** So much of the picture that is shown as is in front of what is in it: frame `front` of its strip. */
  protected front(t: ToySprite, front: number): unknown[] {
    const [left, top] = moveFrameRect(t, front);
    return [t.strip!, front, left, top, true];
  }
}

/** The part of something in a vessel that is above `bottom` can be taken. */
export const takenAbove = (child: ToySprite, [left, top, right]: Rect, bottom: number): void => setGrabRect(child, [left, top, right, bottom]);
