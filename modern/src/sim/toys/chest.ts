// The treasure chest on the beach: a click on its latch opens and closes it, and small toys can be put in.
import { postPhoto } from '../scene/notices';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Point, Rect } from '@/sim/mind/sprites';
import { Attr, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { contains, middle } from './geometry';
import { clickTaken, cursorIn, getGrabbing, inHand, moveFrameRect, pressFrame, runClicks } from './hand';
import { heldAt } from './handled';
import { ToyHost, codeOf, hostName, initHost, registry } from './host';
import { moveTo } from './moving';
import { Color } from './nature';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import type { Oberon, ToyRun, ToySprite } from './types';

/** So many toys fit in, none of them as big as this. */
const ROOM = 4, BIG = 100;
/** Frames until the lid is up. */
const OPENING = 3;

class Chest extends ToyHost {
  static override EOPEN = 0 as const;
  /** Frames until it is open or closed; 0: nothing moves. */
  private lid = 0;
  /** Where it was held last, and how far that is from where it was before. */
  private held: Point | null = null;
  private way: Point = [0, 0];

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
    t.moveInside = (scene, thing) => { this.hostAdd(scene, t, thing); };
  }
  override initHostStuff(run: ToyRun, t: ToySprite): void { initHost(run, t, 0, (product, refill) => this.realFillOnce(run, t, product, refill)); }

  // OB-160: it is closed when the game starts again. Was it open when that ended, then what is saved is the place of
  // the picture with the lid up, and the original puts the lower one in the middle of that: not where it stood.
  private closedKey(t: ToySprite): string { return `${hostName(t)}'s Closed Rect`; }
  loadToyz(run: ToyRun, t: ToySprite): void {
    const reg = registry(run), closed = reg?.get<Rect | null>(this.closedKey(t), null);
    if (reg && closed) {
      if (isOn(fixesOf(run as never), 'OB-160')) t.rect = [...closed];
      reg.delete(this.closedKey(t));
    }
    this.loadHosted(run, t);
  }
  destroy(ob: Oberon, run: ToyRun, t: ToySprite): void {
    if (isOn(fixesOf(run as never), 'OB-160') && ob.shl.saves && ob.shl.fullGame && this.isOpen(t)) ob.reg.set(this.closedKey(t), this.part(t, 'RestingA'));
    this.saveHosted(ob, run, t);
  }

  isOpen(t: ToySprite): boolean { return !!t.vars.eopen; }
  /** Where a part of it is: some of the pictures in its strip are there only for that. */
  private part(t: ToySprite, name: string): Rect { return moveFrameRect(t, t.strip!.commentIndex(name)); }

  // ---------------------------------------------------------------- the lid

  override click(run: ToyRun, t: ToySprite): void {
    if (t.player!.empty() && getGrabbing(t) === null && inHand(run) === null && !clickTaken(run) && pressFrame(run) && cursorIn(run, this.part(t, 'LatchLoc'))) {
      this.turnLatch(run, t);
      return;
    }
    this.hostRunClicks(run, t);
    runClicks(run, this, t);
  }
  private turnLatch(run: ToyRun, t: ToySprite): void {
    const open = this.isOpen(t), group = open ? 'CloseA' : 'OpenA', strip = t.strip!;
    t.player!.pushGroup(group);
    if (!open) stateOf(t).grabbable = false;               // open it cannot be carried
    this.lid = open ? strip.commentCount(strip.commentIndex(group)) - 2 : OPENING;
    playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2) + (open ? 0 : 2));
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const [x, y] = heldAt(run, t);
    this.way = this.held ? [x - this.held[0], y - this.held[1]] : [0, 0];
    this.held = [x, y];
    if (this.lid > 0 && --this.lid === 0) {
      postPhoto(run);
      if (this.isOpen(t)) stateOf(t).grabbable = true;
      t.vars.eopen = this.isOpen(t) ? 0 : 2;
    }
    run.updateFilmstripAndRect(t);
  }

  // ---------------------------------------------------------------- what is in it

  /** That goes with it. */
  override fixRects(_run: ToyRun, t: ToySprite): void {
    if (!t.vars.moved) return;
    for (const child of this.hosted(t)) {
      if (child === null) continue;
      const [x, y] = middle(child.rect);
      moveTo(child, [x + this.way[0], y + this.way[1]]);
    }
  }
  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    const space = this.part(t, 'ContainArea'), high = (r: Rect): number => r[3] - r[1];
    if (!this.isOpen(t) || !(high(thing.rect) < high(space)) || this.hosted(t).filter((child) => child !== null).length >= ROOM) return 0;
    return contains(space, middle(thing.rect)) && (codeOf(run, thing)?.getAdj(thing, Attr.size) ?? BIG) < BIG ? 2 : 0;
  }
  override setUsed(run: ToyRun, t: ToySprite): void { if (!this.isOpen(t)) super.setUsed(run, t); }

  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    const strip = t.strip!, [left, top] = t.rect, pictures: unknown[] = [[strip, t.frame, left, top]];
    if (!this.isOpen(t)) return pictures;
    for (const child of this.hosted(t)) if (child !== null) pictures.push(...this.drawStacked(run, child));
    const front = this.part(t, 'FrontA');
    return [...pictures, [strip, strip.commentIndex('FrontA'), front[0], front[1], true]];
  }
}

const CHEST = 63;
export const CHESTS: Record<string, ToyModule> = {
  'Treasure Chest': toy(Chest, { nature: { kind: CHEST, color: Color.brown, stuff: Stuff.wood, size: 100, weight: [50, 60], roughness: [50, 54] } }),
};
