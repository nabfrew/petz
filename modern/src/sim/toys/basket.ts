// A basket: pets climb into it and sleep there, and toys can be put in. Both can be seen in it, behind its front.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Point, Rect, Thing } from '@/sim/mind/sprites';
import { Kind, Stuff } from '@/sim/mind/words';
import { setGrabRect } from './box';
import { toy, type ToyModule } from './describe';
import { middle, shifted } from './geometry';
import { Color } from './nature';
import { setDrawRect } from './place';
import { unfold } from './soft';
import { stateOf } from './state';
import type { ToyRun, ToySprite, ToyVars } from './types';
import { Vessel, insideOf, isInScene, takenAbove } from './vessel';

/** Where its opening is, and how high. */
const DOWN = 55, HIGH = 40;
/** What is in it stays so far from its sides, and may stand out so far below. */
const EDGE = 20, BELOW = 10;
/** What the case takes last when it is tidied up. */
const LAST = 2;

/** The present (surprise.ts) is one too. */
export class Basket extends Vessel {
  static override EOPEN = 3 as const;
  /** The last of its pictures that has no front of its own to go with it. */
  static WHOLE = 'TakeOutA';

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    const v = t.vars as ToyVars & { basket?: boolean; cleanup_order?: number };
    v.basket = true;
    // OB-254: the original means to put toys away before the baskets, but asks these in a way they do not answer
    if (isOn(fixesOf(run as never), 'OB-254')) v.cleanup_order = LAST;
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.hostRunUpdate(run, t);
    this.alpoRunUpdate(run, t);
    if (stateOf(t).holder !== null && t.player?.empty()) t.player.pushGroup('GrabbedA');
    run.updateFilmstripAndRect(t);
  }

  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    unfold(t);
    super.remInHostExtra(run, t, grabbed, resting);
  }

  // ---------------------------------------------------------------- putting in and taking out

  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!this.isOverOpening(run, t, thing) || !run.inArea(t)) return 0;
    return (thing.vars as { baskable?: boolean }).baskable && this.getMoreRoom(run, t) ? 2 : 1;
  }

  /** A toy or a pet. */
  moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, _by: Thing): boolean {
    this.setRects(run, t, thing, true);
    this.hostAdd(run, t, thing);
    const brain = (thing as { pet?: { brain?: { host?: unknown } } }).pet?.brain;
    if (brain) brain.host = t;
    run.renumber();
    return true;
  }

  // ---------------------------------------------------------------- where everything is

  protected opening(run: ToyRun, t: ToySprite): Rect {
    const [left, top, right] = t.rect;
    return isInScene(run, t) ? [left, top + DOWN, right, top + DOWN + HIGH] : [left, top, right, top];
  }
  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    super.fixRects(run, t, all);
    const [left, top, right] = t.rect;
    setGrabRect(t, isInScene(run, t) ? [left, top, right, insideOf(t)[1]] : [0, 0, 0, 0]);
  }

  /** Between its sides. */
  setRects(run: ToyRun, t: ToySprite, child: ToySprite, move: boolean): void {
    const [left, top, right, bottom] = insideOf(t);
    let r: Rect = [...child.rect];
    if (move) {
      if (r[0] < left + EDGE) r = shifted(r, left - r[0] + EDGE, 0);
      if (r[2] > right - EDGE) r = shifted(r, right - r[2] - EDGE, 0);
      if (r[1] > bottom - EDGE) r = shifted(r, 0, bottom - r[1] - EDGE);
      if (r[1] < top) r = shifted(r, 0, top - r[1]);
      if (r[3] > bottom + BELOW) r = shifted(r, 0, bottom - r[3] + BELOW);
      setDrawRect(run, child, [...r]);
    }
    takenAbove(child, r, bottom);
  }

  /** Where a pet lies in it, and where it steps over the edge. (The pets' basket, petbasket.js, asks for these.) */
  getInBasketPoint(t: ToySprite): Point { const [x, y] = middle(t.rect); return [x, y + 50]; }
  getCenterLipPoint(t: ToySprite): Point { const [x, y] = middle(t.rect); return [x, y + 35]; }

  /** Its back, what is in it, its front. */
  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    const strip = t.strip!, group = strip.commentIndex(t.player?.comment ?? '');
    const pictures: unknown[] = [[strip, t.frame, t.rect[0], t.rect[1]], ...this.inside(t).flatMap((child) => this.drawStacked(run, child))];
    if (group > strip.commentIndex((this.constructor as typeof Basket).WHOLE)) pictures.push(this.front(t, t.frame + strip.commentCount(group)));
    return pictures;
  }
}

export const BASKETS: Record<string, ToyModule> = {
  'Wicker Basket': toy(Basket, { nature: { kind: Kind.basket, color: Color.brown, stuff: Stuff.wood, size: 100, weight: 40, roughness: 30, chewy: 20, bouncy: 20 },
    sounds: { pickedUp: { own: [3, 4] }, putDown: { own: [0, 2], onGround: true }, hits: { own: [0, 2], onGround: true } } }),
};
