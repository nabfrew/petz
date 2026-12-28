// The paint can and its brush. What is under the brush in the hand, or under a can that is used, takes on their colour:
// the fur of a pet there, a mouse as a whole. A click with the right button on the can offers all colours.
import type { Filmstrip } from '@/sim/body/filmstrip';
import { furAt, paintFur, paintFurOfBall, showPaint } from '@/sim/draw/paint';
import { takePortrait } from '@/sim/draw/portrait';
import { brainOf } from '@/sim/mind/events';
import type { Brain } from '@/sim/mind/brain';
import { ChrzMatch, CURSOR, getIsBehind, isMouse, isPet, type Openness, type Point, type Rect, type Thing } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Attr, Event } from '@/sim/mind/words';
import { setGrabRect } from './box';
import { classOf, type ToyModule } from './describe';
import { contains, middle } from './geometry';
import { everything, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { codeOf, hostName, registry } from './host';
import { fixSessionId } from './number';
import { setShownDirty } from './holding';
import { moveTo } from './moving';
import { Color, type Nature } from './nature';
import { Sound } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, Oberon, ToyRun, ToySprite } from './types';
import { Vessel, insideOf } from './vessel';

// ---------------------------------------------------------------- colours

/** Each has ten shades in a row in the palette, from 10 on. The strips are drawn in this one. */
const SHADES = 10, DRAWN_IN = 7, COLORS = 14;
const shadesOf = (color: number): number => SHADES * color + 10;
/** The numbers of the colours in the menu begin here. */
const FIRST_ITEM = 100;
/** What a click on the can asks the player for: a colour. */
const ASK_COLOR = 9;

function recoloured(strip: Filmstrip | null, color: number): Filmstrip | null {
  if (!strip) return null;
  const from = shadesOf(DRAWN_IN), by = shadesOf(color) - from;
  const pixels = new Uint8Array(strip.flm).map((pixel) => (pixel >= from && pixel < from + SHADES ? pixel + by : pixel));
  return Object.assign(Object.create(Object.getPrototypeOf(strip) as object) as Filmstrip, strip, { flm: pixels });
}

/** The colour of a can or a brush, which is kept from one game to the next. */
class Paint {
  color = DRAWN_IN;
  private strips: [Filmstrip | null, Filmstrip | null] | null = null;
  private key(t: ToySprite): string { return `${hostName(t)}'s Paint Color`; }
  load(run: ToyRun, t: ToySprite): number { fixSessionId(run, t); return registry(run)?.get(this.key(t), this.color) ?? this.color; }
  save(ob: Oberon, t: ToySprite): void {
    if (!(ob.shl.saves && ob.shl.fullGame) || !stateOf(t).saveable) return;
    if (ob.shl.ending) ob.reg.set(this.key(t), this.color); else ob.reg.delete(this.key(t));
  }
  wear(t: ToySprite, color: number): void {
    const [strip, away] = this.strips ??= [t.strip, t.away];
    this.color = color;
    t.strip = recoloured(strip, color);
    t.away = recoloured(away, color);
  }
}

/** While the hand wiggles as wildly as this, nothing is painted. */
const WILD = 5880;
/** A mouse is painted by this ball: its body. */
const MOUSE_BALL = 9;
/** For the pets' pictures in the menus: this one is to be made anew. */
const PORTRAIT = 0xf3;

/** Paints what is at that place, the frontmost. False: nothing was. */
function paintAt(run: ToyRun, t: ToySprite, at: Point, color: number): boolean {
  const saver = !!(run.session?.shl as { screenSaver?: unknown } | undefined)?.screenSaver;
  if (Number((run.vars as { cursorWiggles?: number }).cursorWiggles ?? 0) > WILD && !saver) return false;
  const thing = everything(run, 0, new ChrzMatch()).reverse().find(({ rect }) => contains(rect, at)), theCase = run.case?.s;
  if (!thing || (theCase && getIsBehind(run as never, thing, theCase) && contains(theCase.rect, at))) return false;
  if (isMouse(thing)) {
    const mouse = (thing as { mouseObj?: { drawer: Parameters<typeof showPaint>[0] } | null }).mouseObj;
    if (mouse) { paintFurOfBall(mouse.drawer, MOUSE_BALL, color, saver); showPaint(mouse.drawer); }
    run.event(thing, 'painted', MOUSE_BALL, color);
    return true;
  }
  const brain = isPet(thing) ? brainOf(thing) as Brain | null : null;
  if (!brain) return false;
  const kind = furAt(brain as never, thing.rect, at), { pet } = thing as unknown as { pet: { drawer: Parameters<typeof showPaint>[0] } };
  if (kind < 0 || (saver && !(thing.vars as { onlyVisiting?: unknown }).onlyVisiting)) return false;
  paintFur(pet.drawer, kind, color, saver);
  showPaint(pet.drawer);
  run.event(thing, 'painted', kind, color);
  brain.pushEvent(Event.sprayed, t, stateOf(t).holder ?? CURSOR);
  if (!saver) { run.event(thing, 'createHeadShot', PORTRAIT); takePortrait(pet as never); }
  return true;
}
function splash(run: ToyRun, code: Toy, t: ToySprite): void {
  if (stateOf(t).holder !== null && t.player?.empty()) t.player.pushGroup('UsedA');
  code.foley(run, t, Sound.scratched, -1);
}

// ---------------------------------------------------------------- the can

const CAN = 20, BRUSH = 19;
/** So high its mouth is, on a shelf and elsewhere. */
const MOUTH = { shelf: 15, scene: 30 };
/** Frames until it can paint again. */
const PAUSE = 14;

export class PaintCan extends Vessel {
  static override GRAB_CURS = 5;
  static override EOPEN = 2 as const;
  private readonly paint = new Paint();
  private pause = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    (t.vars as { takes?: number }).takes = BRUSH;           // (the case puts a brush into it by this)
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    this.setColor(run, t, this.paint.load(run, t));
  }
  override realFillOnce(run: ToyRun, t: ToySprite, _product: number, refill: boolean): void { if (!refill) this.moveAlpoInside(run, t, this.newChild(run, t), null); }
  override destroy(ob: Oberon, run: ToyRun, t: ToySprite): void { this.paint.save(ob, t); super.destroy(ob, run, t); }
  override freed(ob: Oberon, run: ToyRun, t: ToySprite): void { this.paint.save(ob, t); super.freed(ob, run, t); }

  getColor(): number { return this.paint.color; }
  /** (The game's menu calls it too.) */
  setColor(run: ToyRun, t: ToySprite, color: number): void {
    this.paint.wear(t, color);
    for (const child of this.inside(t)) { const code = codeOf(run, child); if (code instanceof Brush) code.setColor(run, child, color); }
    setShownDirty(run, t, true);
  }
  override runClicksClicked(run: ToyRun, t: ToySprite): void {
    const ob = run.session!, [, top, right, bottom] = t.rect;
    ob.shl.paintCan = t;
    ob.pushRequest(ASK_COLOR, { menu: 'paint', at: [right - 3, tdiv(top + bottom, 2)],
      items: Array.from({ length: COLORS }, (_, i) => ({ id: FIRST_ITEM + i, text: '', swatch: Array.from({ length: SHADES }, (__, shade) => shadesOf(i) + shade), current: i === this.paint.color })) });
  }

  // ---------------------------------------------------------------- with its brush, and without

  private isFull(t: ToySprite): boolean { return this.inside(t).length > 0; }
  private now(t: ToySprite, group: string): string { return group + (this.isFull(t) ? 'B' : 'A'); }
  protected override belongsToIt(child: ToySprite): boolean { return child.vars.adj[Attr.kind] === BRUSH; }
  override getMoreRoom(_run: ToyRun, t: ToySprite): boolean { return !this.isFull(t); }
  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!this.isOverOpening(run, t, thing)) return 0;
    if (codeOf(run, thing) instanceof Brush && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }
  moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, by: Thing): boolean {
    this.putInMouth(t, thing);
    if (by !== null) this.foley(run, t, Sound.used, -1);
    this.hostAdd(run, t, thing);
    return true;
  }
  private show(run: ToyRun, t: ToySprite, group: string): void { t.player?.pushGroup(group); run.updateFilmstripAndRect(t); }
  override addAlpoExtra(run: ToyRun, t: ToySprite): void { this.show(run, t, 'RestingB'); }
  override remAlpoExtra(run: ToyRun, t: ToySprite): void { this.show(run, t, 'RestingA'); this.foley(run, t, Sound.slides, -1); }
  override remInHostExtra(run: ToyRun, t: ToySprite): void { super.remInHostExtra(run, t, this.now(t, 'Grabbed'), this.now(t, 'Resting')); }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, this.now(t, 'Grabbed')); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void { toyRunClicksDropped(run, this, t, this.now(t, 'Dropped'), this.now(t, 'Resting')); }
  awayIndex(_run: ToyRun, t: ToySprite): number { return t.away!.commentIndex(this.isFull(t) ? 'AwayA' : 'AwayB'); }

  protected opening(_run: ToyRun, t: ToySprite): Rect {
    const [left, top, right] = t.rect;
    return [left, top, right, top + (t.vars.in_case ? MOUTH.shelf : MOUTH.scene)];
  }
  private putInMouth(t: ToySprite, thing: ToySprite): void { moveTo(thing, middle(insideOf(t))); setGrabRect(thing, insideOf(t)); }
  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    (t.vars as unknown as { inside: Rect }).inside = this.opening(run, t);   // (it may be on a shelf now, and not have moved)
    super.fixRects(run, t, all);
  }
  setRects(run: ToyRun, t: ToySprite, child: ToySprite, move: boolean): void {
    if (move) { moveTo(child, middle(insideOf(t))); this.childSetDirty(run, t, child); }
    setGrabRect(child, insideOf(t));
    this.isDrawn(run, t, child);
  }

  // ---------------------------------------------------------------- painting

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    this.pause = Math.max(this.pause - 1, 0);
    run.updateFilmstripAndRect(t);
  }
  override setUsed(run: ToyRun, t: ToySprite, who: Thing = null): void {
    if (this.pause === 0 && paintAt(run, t, middle(t.rect), this.paint.color)) {
      this.pause = PAUSE;
      splash(run, this, t);
    }
    super.setUsed(run, t, who);
  }
}

// ---------------------------------------------------------------- the brush

/** Where its tip is, from its middle. */
const TIP: Point = [-18, -10];

class Brush extends Toy {
  static nameOf(): string { return 'Paint Brush'; }
  static async preload(io: Io, _run: ToyRun, can: string): Promise<void> { for (const strip of ['PBRU_X1', 'PBRU_X1_AWAY']) await preloadStrip(io, can, strip); }
  private readonly paint = new Paint();
  private pause = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.name = 'Paint Brush';
    (t.vars as { fitsInto?: number }).fitsInto = CAN;
    Object.assign(stateOf(t), { baskable: true, caseable: true, holeable: true, presentable: true });
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, 'PBRU_X1', 'PBRU_X1_AWAY'); }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    this.setColor(run, t, this.paint.load(run, t));
  }
  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void { this.paint.save(ob, t); }
  freed(ob: Oberon, _run: ToyRun, t: ToySprite): void { this.paint.save(ob, t); }

  setColor(run: ToyRun, t: ToySprite, color: number): void { this.paint.wear(t, color); setShownDirty(run, t, true); }
  /** Back in a can it is dipped into its paint. */
  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    super.addInHostExtra(run, t, openness);
    const host = t.vars.host_toy, can = host ? codeOf(run, host) : null;
    if (can instanceof PaintCan) this.setColor(run, t, can.getColor());
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    this.pause = Math.max(this.pause - 1, 0);
    if (stateOf(t).holder !== null) this.stroke(run, t);
    run.updateFilmstripAndRect(t);
  }
  override setUsed(run: ToyRun, t: ToySprite, who: Thing = null): void { this.stroke(run, t); super.setUsed(run, t, who); }
  private stroke(run: ToyRun, t: ToySprite): void {
    const [x, y] = middle(t.rect);
    if (this.pause !== 0 || !paintAt(run, t, [x + TIP[0], y + TIP[1]], this.paint.color)) return;
    this.pause = t.strip!.commentCount(t.strip!.commentIndex('UsedA'));
    splash(run, this, t);
  }
}

const PAINT = 23;
const nature = (kind: number, roughness: readonly [number, number]): Nature => ({ kind, color: Color.orange, stuff: PAINT, size: [75, 85], weight: [75, 85], roughness, clothing: [5, 15], bouncy: [15, 25], messy: [15, 25], paint: 100, wet: [10, 20] });
const CLANK = { own: [2, 3], onGround: true } as const, SPLASH = { own: [8, 9] } as const;
export const PAINT_CANS: Record<string, ToyModule> = {
  'Paint Can': {
    T: classOf(PaintCan, { nature: nature(CAN, [28, 32]), sounds: { pickedUp: { own: [4, 7] }, putDown: CLANK, hits: CLANK, slides: { own: 1 }, used: { own: 0 }, scratched: SPLASH } }),
    CLASSES: { 1: classOf(Brush, { nature: nature(BRUSH, [32, 36]), sounds: { scratched: SPLASH } }) },
  },
};
