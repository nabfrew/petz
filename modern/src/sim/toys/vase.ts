// The marble vase: plants that were pulled out can be put into it, those that are not too wide.
import type { Rect, Thing } from '@/sim/mind/sprites';
import { Attr, Kind } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { clamp, shifted } from './geometry';
import { heldAt } from './handled';
import { codeOf } from './host';
import { Color } from './nature';
import { setDrawRect } from './place';
import { Seed, plantOf } from './plant';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';
import { Vessel, insideOf, isInScene, takenAbove } from './vessel';

/** Its opening is so high, and so much narrower at either side. */
const HIGH = 20, NARROWER = 10;
/** What stands in it is held so far from the edge at least. */
const EDGE = 5;

class Vase extends Vessel {
  static override GRAB_CURS = 5;
  static override EOPEN = 3 as const;

  override update(run: ToyRun, t: ToySprite): void {
    this.hostRunUpdate(run, t);
    super.update(run, t);
  }

  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!this.isOverOpening(run, t, thing)) return 0;
    const wide = (r: Rect): number => r[2] - r[0], { live, seed } = plantOf(thing);
    const fits = codeOf(run, thing) instanceof Seed && thing.vars.adj[Attr.kind] === Kind.seed && !live && !seed && wide(t.rect) + 10 > wide(thing.rect);
    return fits && isInScene(run, t) ? 2 : 1;
  }
  moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, _by: Thing): boolean {
    const plant = codeOf(run, thing), s = stateOf(thing);
    this.hostAdd(run, t, thing);
    this.setRects(run, t, thing, true);
    s.grabbable = true;
    if (plant instanceof Seed) {
      Toy.prototype.remInHostExtra.call(plant, run, thing, null, 'GrabbedB');
      plant.setDead(run, thing);
      s.lastHolder = null;
      s.saveable = true;
    }
    run.numberSprites();
    return true;
  }
  override addAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void { super.addAlpoExtra(run, t, child); this.alpoExtraDirty(run, t); }
  override remAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void { super.remAlpoExtra(run, t, child); this.alpoExtraDirty(run, t); }

  protected opening(run: ToyRun, t: ToySprite): Rect {
    const [left, top, right] = t.rect;
    return isInScene(run, t) ? [left + NARROWER, top, right - NARROWER, top + HIGH] : [left, top, right, top];
  }
  setRects(run: ToyRun, t: ToySprite, child: ToySprite, move: boolean): void {
    const [left, top, right, bottom] = insideOf(t);
    let r = child.rect;
    if (move) {
      const [x, y] = heldAt(run, child);
      r = shifted(r, clamp(x, left + EDGE, right - EDGE) - x, Math.max(Math.min(y, bottom), top) - y);
      setDrawRect(run, child, r);
    }
    takenAbove(child, r, bottom);
  }
  protected override placed(run: ToyRun, t: ToySprite, inside: readonly ToySprite[]): void { for (const child of inside) this.isDrawn(run, t, child); }

  /** Its back, what is in it, its front: each group of its pictures has one more for that. */
  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    const strip = t.strip!, film = t.player!, inside = this.inside(t), whole = [strip, t.frame, t.rect[0], t.rect[1]];
    if (!inside.length) return [whole];
    const front = strip.commentIndex(`${film.comment.slice(0, -1)}B`) + film.cur - strip.commentIndex(film.comment);
    return [whole, ...inside.flatMap((child) => this.drawStacked(run, child)), this.front(t, front)];
  }
}

const VASE = 65, MARBLE = 13;
export const VASES: Record<string, ToyModule> = {
  'Marble Vase': toy(Vase, { nature: { kind: VASE, color: Color.gray, stuff: MARBLE, size: 80, weight: 40, roughness: 30, chewy: 5, bouncy: 5 } }),
};
