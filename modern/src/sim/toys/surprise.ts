// The Surprise: a present with a lid, which holds pets and toys as a basket does, and the bubble maker that comes in it.
import { postPhoto } from '../scene/notices';
import { brainOf } from '@/sim/mind/events';
import { PetzMatch, isPet, type Point, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Event, Kind, Stuff } from '@/sim/mind/words';
import { Basket } from './basket';
import { setGrabRect } from './box';
import { classOf, type ToyModule } from './describe';
import { clamp, contains, middle, shifted } from './geometry';
import { everything, runClicks, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { wrapped } from './heading';
import { codeOf } from './host';
import { glide, moveTo } from './moving';
import { Color, giveNature } from './nature';
import { setDrawRect } from './place';
import { Sound, diceOf, playFoleySound, playSoundIndex } from './sounds';
import { bringHere } from './spray';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';
import { insideOf, isInScene, takenAbove } from './vessel';

const PRESENT = 24, LID = 25;
const PAPER = Stuff.wood;
/** What the case knows them by, which puts the lid on the present there. */
const fitsTogether = (t: ToySprite, how: { fitsInto?: number; takes?: number }): void => { Object.assign(t.vars, how); };
const isLid = (thing: ToySprite): boolean => thing.vars.adj?.[Attr.kind] === LID;
/** Where what is in it can be: so far from its edges, its lower edge, the bottom. */
const EDGE = 10, DEEP = 20, HIGHER = 5;
/** Its sounds: of the lid that is put on and taken off, and of something put in. */
const LID_ON = [7, 8] as const, LID_OFF = [5, 6] as const, PUT_IN = 9;
/** Taken out of the case it unfolds. */
function unfolds(t: ToySprite, taken: string, held: string): void {
  if (stateOf(t).holder === null || (t.vars.rem_host !== 'case' && t.vars.rem_host !== 'closet')) return;
  t.player!.reset(false);
  t.player!.pushGroup(taken);
  t.player!.pushGroup(held);
  stateOf(t).animated = false;
}

// ---------------------------------------------------------------- the present

class Present extends Basket {
  static DONT_BRING_TO_SCREEN_SAVER = true;
  static override WHOLE = 'TakeOutB';
  static async preload(io: Io, _run: ToyRun, name: string): Promise<void> { for (const strip of ['PRES_W2', 'PRES_W2_AWAY', 'BUBL_B1', 'BUBL_B1_AWAY', 'BUBL_B2']) await preloadStrip(io, name, strip); }

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    fitsTogether(t, { takes: LID });
  }
  /** The bubble maker, and the lid on it. */
  override realFillOnce(run: ToyRun, t: ToySprite, _product: number, refill: boolean): void {
    if (refill) return;
    for (const index of [2, 1]) {
      const child = this.newChild(run, t, index), [x, y] = middle(t.rect);
      moveTo(child, [x, y - 50]);
      this.moveAlpoInside(run, t, child, null);
    }
  }

  private isOpen(t: ToySprite): boolean { return (t.vars.eopen ?? 0) !== 0; }
  /** Its pictures with the lid on, or without. */
  private now(t: ToySprite, group: string): string { return group + (this.isOpen(t) ? 'B' : 'A'); }

  override click(run: ToyRun, t: ToySprite): void {
    if (!this.isOpen(t)) for (const child of this.inside(t)) if (isLid(child)) codeOf(run, child)!.click!(run, child);
    this.hostRunClicks(run, t);                            // (it may be open by now)
    runClicks(run, this, t);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, this.now(t, 'Grabbed')); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void { toyRunClicksDropped(run, this, t, this.now(t, 'Dropped'), this.now(t, 'Resting')); }
  override setUsed(run: ToyRun, t: ToySprite): void {
    const film = t.player!;
    if (film.empty()) { film.pushGroup(this.now(t, 'Used')); film.pushGroup(this.now(t, 'Resting')); }
    this.foley(run, t, Sound.putDown, -1);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite): void {
    unfolds(t, this.now(t, 'TakeOut'), this.now(t, 'Grabbed'));
    Toy.prototype.remInHostExtra.call(this, run, t, this.now(t, 'Grabbed'), this.now(t, 'Resting'));
  }

  override update(run: ToyRun, t: ToySprite): void {
    if (this.isOpen(t)) this.hostRunUpdate(run, t);
    this.alpoRunUpdate(run, t);
    // a pet that is shut in stirs
    if (!this.isOpen(t) && diceOf(run, t, 'moves').percent(2) && t.player!.empty() && this.inside(t).some(isPet)) t.player!.pushGroup('UsedA');
    run.updateFilmstripAndRect(t);
  }

  // ---------------------------------------------------------------- the lid, and what is put in

  override getMoreRoom(_run: ToyRun, t: ToySprite): boolean { return this.isOpen(t); }
  override getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!this.isOverOpening(run, t, thing) || !isInScene(run, t)) return 0;
    return (thing.vars as { presentable?: boolean }).presentable && this.getMoreRoom(run, t) ? 2 : 1;
  }
  override moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite, by: Thing): boolean {
    this.setRects(run, t, thing, true);
    this.isDrawn(run, t, thing);
    if (by != null) playSoundIndex(run, t, isLid(thing) ? diceOf(run, t, 'sounds').range(...LID_ON) : PUT_IN);
    this.hostAdd(run, t, thing);
    const brain = (thing as { pet?: { brain?: { host?: unknown } } }).pet?.brain;
    if (brain) brain.host = t;
    run.numberSprites();
    return true;
  }
  protected override belongsToIt(child: ToySprite): boolean { return isLid(child); }

  private setOpen(run: ToyRun, t: ToySprite, open: boolean): void {
    if (this.isOpen(t) !== open) postPhoto(run);
    t.vars.eopen = open ? 3 : 0;
    (t.vars as { basket?: boolean }).basket = open;
    t.player!.pushGroup(open ? 'RestingB' : 'RestingA');
    run.updateFilmstripAndRect(t);
    if (open) playSoundIndex(run, t, diceOf(run, t, 'sounds').range(...LID_OFF));
  }
  override addAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void {
    if (isLid(child)) this.setOpen(run, t, false);
    super.addAlpoExtra(run, t, child);
    this.alpoExtraDirty(run, t);
  }
  override remAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void {
    if (isLid(child)) this.setOpen(run, t, true);
    super.remAlpoExtra(run, t, child);
    this.alpoExtraDirty(run, t);
  }

  // ---------------------------------------------------------------- where everything is

  protected override opening(run: ToyRun, t: ToySprite): Rect {
    const [left, top, right] = t.rect;
    return isInScene(run, t) ? [left, top - 10, right, top + (this.isOpen(t) ? 30 : 45)] : [left, top, right, top + 10];
  }
  protected override placed(run: ToyRun, t: ToySprite, inside: readonly ToySprite[]): void { for (const child of inside) this.isDrawn(run, t, child); }
  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    super.fixRects(run, t, all);
    setGrabRect(t, [t.rect[0], insideOf(t)[3], t.rect[2], t.rect[3]]);
  }
  override setRects(run: ToyRun, t: ToySprite, child: ToySprite, move: boolean): void {
    const inside = insideOf(t), [left, top, right, bottom] = inside, [presentLeft, presentTop, , presentBottom] = t.rect;
    if (!isInScene(run, t)) { setGrabRect(child, inside); return; }
    let r: Rect = [...child.rect];
    if (move) {
      if (isLid(child)) r = shifted(r, presentLeft - r[0], presentTop - r[1]);
      else {
        if (r[0] < left + EDGE) r = shifted(r, left - r[0] + EDGE, 0);
        if (r[2] > right - EDGE) r = shifted(r, right - r[2] - EDGE, 0);
        if (r[1] > bottom - DEEP) r = shifted(r, 0, bottom - r[1] - DEEP);
        if (r[1] < top - HIGHER) r = shifted(r, 0, top - r[1] - HIGHER);
        if (r[3] > presentBottom - EDGE) r = shifted(r, 0, presentBottom - r[3] - EDGE);
      }
      setDrawRect(run, child, [...r]);
    }
    takenAbove(child, r, bottom);
  }
  override getInBasketPoint(t: ToySprite): Point { const [x, y] = middle(t.rect); return [x, y + 20]; }
  override getCenterLipPoint(t: ToySprite): Point { return middle(t.rect); }
  awayIndex(_run: ToyRun, t: ToySprite): number { return t.away!.commentIndex(this.now(t, 'Away')); }

  /** With the lid on nothing in it can be seen. */
  override drawItems(run: ToyRun, t: ToySprite): unknown[] { return this.isOpen(t) ? super.drawItems(run, t) : [[t.strip, t.frame, t.rect[0], t.rect[1]]]; }
}

/** (Its picture is one of the present's.) */
class Lid extends Toy {
  static nameOf(): string { return 'Surprise Lid'; }
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.name = 'Surprise Lid';
    fitsTogether(t, { fitsInto: PRESENT });
    Object.assign(stateOf(t), { caseable: true, presentable: true });
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, 'PRES_W2', 'PRES_W2_AWAY'); }
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    unfolds(t, 'TakeOutA', 'GrabbedA');
    super.remInHostExtra(run, t, grabbed, resting);
  }
}

// ---------------------------------------------------------------- the bubbles

const MOST_BUBBLES = 40;
/** The bubbles of a session: how many there are, and the wind that they all fly in, since when. */
interface Air { count: number; wind: number; heading: number; blown: number }
const airOf = (run: ToyRun): Air => (run.statics as Record<string, Air>)['Surprise'] ??= { count: 0, wind: 0, heading: 0, blown: 0 };

class BubbleMaker extends Toy {
  static nameOf(): string { return 'Bubble Maker'; }
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.name = 'Bubble Maker';
    Object.assign(stateOf(t), { baskable: true, caseable: true, holeable: true, presentable: true });
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, 'BUBL_B1', 'BUBL_B1_AWAY'); }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty()) {
      t.player!.pushGroup('UsedA');
      if (airOf(run).count < MOST_BUBBLES) this.blow(run, t);
      playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2) + 2);
    }
    run.updateFilmstripAndRect(t);
  }
  private blow(run: ToyRun, t: ToySprite): void {
    const bubble = run.dllNew(t.toy, 3), [x, y] = middle(t.rect), dice = diceOf(run, t, 'bubbles');
    run.initToy(bubble, true);
    moveTo(bubble, [x - 10, y - 18]);
    Object.assign(stateOf(bubble), { speed: 7, heading: dice.int(3) * 0.1 + Math.PI, restX: 0, restY: 0 });
    bringHere(run, bubble);
    if (dice.percent(20)) run.event(bubble, 'petEventFrom', Event.thrown, t);
  }
}

/** There are four sizes, the middle ones and the large more often. */
const SIZES = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3], LETTERS = ['A', 'B', 'C', 'D'];

class Bubble extends Toy {
  static nameOf(): string { return 'Bubble'; }
  private size = 0;
  /** Frames until it bursts. */
  private left: number;
  private bursts = false;
  /** Its own way, on top of the wind's. */
  private speed = 0;
  private heading = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    const air = airOf(run);
    air.count++;
    (t.dlinks ??= []).push(() => { air.count--; });
    t.vars.name = 'Bubble';
    Object.assign(stateOf(t), { saveable: false, grabbable: true, physical: false });
    (t.vars as { inPhotos?: boolean }).inPhotos = false;         // (the menu of toys does without them)
    this.left = diceOf(run, t, 'nature').int(300) + 100;
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, 'BUBL_B2'); }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    const dice = diceOf(run, t, 'nature'), GLASS = 14;
    t.z = 20_000;
    t.flag = true;
    this.size = SIZES[dice.int(SIZES.length)]!;
    if (first) {
      giveNature(run, this, t, dice.percent(65) ? { kind: Kind.frisbee, flies: [90, 100] } : { kind: Kind.ball });
      giveNature(run, this, t, { color: 11, stuff: GLASS, size: [5 * this.size, 5 * this.size + 10], weight: [10, 20], roughness: [1, 5], chewy: [55, 65], soft: [15, 25], throwable: [90, 100], bouncy: [90, 100], rolls: [15, 25], alive: 20 });
    }
    for (const pet of everything(run, 0, new PetzMatch())) (brainOf(pet) as unknown as { learnAboutSprite(thing: Sprite): void } | null)?.learnAboutSprite(t);
  }
  getSpeed(): number { return 1; }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const dice = diceOf(run, t, 'flight'), air = airOf(run), step = (by: number): number => (dice.int(2) ? by : -by);
    this.speed = clamp(step(0.2) + this.speed, 0, 5);
    this.heading = wrapped(step(0.2) + this.heading);
    if (run.tick !== air.blown) {                          // (its heading is never wrapped: OB-172, which nobody sees)
      air.wind = clamp(step(0.1) + air.wind, 0, 3);
      air.heading = step(0.1) + air.heading;
      air.blown = run.tick;
    }
    glide(t, this.speed, this.heading);
    glide(t, air.wind, air.heading);
    if (!this.bursts && (this.left-- === 0 || (contains(t.rect, run.chist[0]!) && dice.percent(75)))) this.burst(run, t);
    if (t.player!.empty()) {
      if (this.bursts) this.vanish(run, t); else t.player!.pushGroup(`Used${LETTERS[this.size]}`);
    }
    run.updateFilmstripAndRect(t);
  }
  private burst(run: ToyRun, t: ToySprite): void {
    this.bursts = true;
    t.player!.reset(false);
    t.player!.pushGroup(`Pop${LETTERS[this.size]}`);
    playSoundIndex(run, t, diceOf(run, t, 'sounds').int(this.size >= 2 ? 6 : 4));
  }
  private vanish(run: ToyRun, t: ToySprite): void {
    const { carrier } = stateOf(t);
    if (isPet(carrier)) (brainOf(carrier) as unknown as { _endControlSprite(): void } | null)?._endControlSprite();
    this.setShouldIBeDeleted(run, t);
  }
  override setUsed(run: ToyRun, t: ToySprite): void { this.burst(run, t); }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void { if (kind !== Sound.pickedUp && kind !== Sound.putDown && kind !== Sound.hits) playFoleySound(run, t, kind, stuff); }
}

const landing = { own: [2, 3], onGround: true } as const, thud = { own: [3, 4], onGround: true } as const, click = { own: 1, onGround: true } as const;
export const SURPRISES: Record<string, ToyModule> = {
  Surprise: {
    T: classOf(Present, { nature: { kind: PRESENT, color: Color.white, stuff: PAPER, size: 100, weight: 40, roughness: 25, chewy: 20 }, sounds: { pickedUp: { own: [0, 2] }, putDown: thud, hits: thud } }),
    CLASSES: {
      1: classOf(Lid, { nature: { kind: LID, color: Color.white, stuff: PAPER, size: 50, weight: 20, roughness: 25, chewy: 20, bouncy: 20 }, sounds: { pickedUp: { own: [0, 1] }, putDown: landing, hits: landing } }),
      2: classOf(BubbleMaker, { nature: { color: Color.blue, stuff: Stuff.plastic, size: [35, 45], weight: [35, 45], roughness: [21, 25], bouncy: [25, 35], messy: [50, 60], rolls: [75, 85] }, sounds: { pickedUp: { own: 0 }, putDown: click, hits: click } }),
      3: Bubble,
    },
  },
};
