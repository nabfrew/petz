// The boxes with lights and with ornaments, and what is in them. A click on one of the places in a box takes one of
// that kind out. They hang on the Christmas tree (xmas-tree.ts, which keeps those itself), the lights on walls
// too, and blink there.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Rect, Sprite } from '@/sim/mind/sprites';
import { Attr, Event, Stuff } from '@/sim/mind/words';
import { tdiv } from '@/sim/math/petmath';
import { Box } from './box';
import { classOf, type ToyModule } from './describe';
import { contains, middle, overlap } from './geometry';
import { ON_THE_WALL, clickMeant, clickTaken, cursorIn, everything, getGrabbing, inHand, pressFrame, toyRunClicksDropped, wallMountTest } from './hand';
import { ToyHost, initHost, registry } from './host';
import { Color, giveNature, type Nature } from './nature';
import { Sound, diceOf, playFoleySound, playSoundIndex } from './sounds';
import { recordOf, stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, Oberon, ToyRun, ToySprite } from './types';

export const LIGHT = 43, ORNAMENT = 42, TREE = 44;
const DECORATIONS = [LIGHT, ORNAMENT];

export const codeOf = (thing: Sprite | null): number | null => (thing !== null && typeof thing === 'object' && 'toy' in thing ? (thing.vars as { adj: number[] }).adj[Attr.kind]! : null);
export const withCodes = (run: ToyRun, codes: readonly (number | null)[]): ToySprite[] => everything(run).filter((thing) => codes.includes(codeOf(thing))) as ToySprite[];

interface Decoration {
  /** Which of its box's kinds it is. */
  kind: number;
  /** It hangs on a tree. */
  onTree: boolean;
  /** Of a light: the frames since it went on, or, below 0, off; and how long either takes, 1 to 5. */
  blink: number;
  pace: number;
}
/** The tree (xmas-tree.ts) reads and writes these. */
export const decorationOf = recordOf<Decoration>({ kind: () => 0, onTree: () => false, blink: () => 0, pace: () => 1 });

// ---------------------------------------------------------------- the boxes

class XmasBox extends Box {
  static override GRAB_CURS = 4;
  /** The places in it, as wide as `less` than their share, side by side from `left`, the last ones higher up. */
  static CELLS: { count: number; less: number; left: number; higher: number } = { count: 1, less: 0, left: 0, higher: 0 };
  static UNDER_CASE = true;
  private get own(): typeof XmasBox { return this.constructor as typeof XmasBox; }

  /** (It makes what is wanted when it is wanted.) */
  override initHostStuff(run: ToyRun, t: ToySprite): void { initHost(run, t, 1, (product, refill) => this.realFillOnce(run, t, product, refill)); }
  override remAlpoExtra(run: ToyRun, t: ToySprite, child: ToySprite): void { ToyHost.prototype.remAlpoExtra.call(this, run, t, child); }
  override getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    const { inside } = t.vars as unknown as { inside: Rect };
    if (!contains(inside, middle(thing.rect)) && !cursorIn(run, inside)) return 0;
    if (codeOf(thing) === this.own.ITEM_CODE && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }

  private cells([left, top, right, bottom]: Rect): Rect[] {
    const { count, less, left: margin, higher } = this.own.CELLS, wide = tdiv(right - left, count) - less;
    return Array.from({ length: count }, (_, i) => {
      const x = left + margin + i * wide + (i ? 2 : 0), up = i >= 2 ? higher : 0;
      return [x, top + 10 - up, x + wide, bottom - 10 - up];
    });
  }
  override click(run: ToyRun, t: ToySprite): void {
    const free = getGrabbing(t) === null && inHand(run) === null && !clickTaken(run) && run.inArea(t) && pressFrame(run);
    if (free && (this.own.UNDER_CASE || !run.case || !cursorIn(run, run.case.s.rect))) {
      const kind = this.cells(t.rect).findIndex((cell) => cursorIn(run, cell));
      if (kind >= 0) {
        const thing = run.dllNew(t.toy, 1);
        decorationOf(thing).kind = kind;
        run.initToy(thing, true);
        this.moveAlpoInside(run, t, thing, null);
      }
      clickMeant(run);
      run.event(t, 'petEvent', Event.sight);
    }
    super.click(run, t);
  }
}

// ---------------------------------------------------------------- what is in them

class Hanging extends Toy {
  static override GRAB_CURS = 5;
  /** What its keys begin with, its pictures and its color, by its kind. */
  static KEY = '';
  static TITLE = '';
  static STRIPS: readonly string[] = [];
  static COLORS: readonly number[] = [];
  static NATURE: Nature = {};
  /** The sound of hanging it up. */
  static HUNG: number = Sound.used;
  static nameOf(): string { return this.TITLE; }
  static async preload(io: Io, _run: ToyRun, box: string): Promise<void> { for (const strip of this.STRIPS) await preloadStrip(io, box, strip); }
  protected get own(): typeof Hanging { return this.constructor as typeof Hanging; }

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.name = this.own.TITLE;
    Object.assign(stateOf(t), { holeable: true, saveable: false });
    Object.assign(decorationOf(t), { kind: 0, onTree: false });
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
  }
  private keys(t: ToySprite): { hung: string; kind: string; falls: string } {
    const of = (what: string): string => `${this.own.KEY} ${t.sid}'s ${what}`;
    return { hung: of('HungKey'), kind: of('ColorKey'), falls: of('PhysicalKey') };
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    const d = decorationOf(t), s = stateOf(t), reg = registry(run);
    if (reg) {
      const keys = this.keys(t);
      d.onTree = !!reg.get(keys.hung, d.onTree);
      d.kind = reg.get(keys.kind, d.kind);
      s.physical = !!reg.get(keys.falls, s.physical);
      // OB-175: the original forgets these, and another thing that gets the number of this one looks like it
      if (isOn(fixesOf(run as never), 'OB-175')) for (const key of Object.values(keys)) reg.delete(key);
    }
    if (d.onTree || !s.physical) {
      this.setAdj(t, Attr.airy, 100);
      s.saveable = true;
      this.hangsAgain(run, t);
      this.setAdj(t, Attr.pretty, 0);
    }
    wearStrip(run, t, this.own.STRIPS[d.kind]!);
  }
  protected hangsAgain(_run: ToyRun, _t: ToySprite): void {}
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    if (first) giveNature(run, this, t, { ...this.own.NATURE, color: this.own.COLORS[decorationOf(t).kind]! });
  }
  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), keys = this.keys(t);
    if (!(ob.shl.saves && ob.shl.fullGame) || !s.saveable) return;
    if (ob.shl.ending) {
      ob.reg.set(keys.hung, !!decorationOf(t).onTree);
      ob.reg.set(keys.kind, decorationOf(t).kind);
      ob.reg.set(keys.falls, !!s.physical);
    } else for (const key of Object.values(keys)) ob.reg.delete(key);
  }
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void { this.destroy(ob, run, t); }

  override remInHostExtra(run: ToyRun, t: ToySprite, _grabbed: string | null, _resting: string | null): void {
    const { onTree } = decorationOf(t);
    super.remInHostExtra(run, t, onTree ? 'HangingA' : 'GrabbedA', onTree ? 'HangingA' : 'RestingA');
  }
  /** It is in the way of what is let go of over it, of anything but a tree. */
  private getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    return codeOf(thing) !== TREE && (contains(t.rect, middle(thing.rect)) || cursorIn(run, t.rect)) && run.inArea(t) ? 1 : 0;
  }

  /** Let go of over a tree, and not over another of these. */
  protected hangOnTree(run: ToyRun, t: ToySprite): boolean {
    let hangs = false, inTheWay = false;
    for (const tree of withCodes(run, [TREE])) {
      tree.dropTest!(run, t);                              // (the tree takes it, or throws it off)
      if (this.getPhysical(run, t) || !overlap(tree.rect, t.rect)) continue;
      inTheWay ||= withCodes(run, DECORATIONS).some((other) => other !== t && overlap(t.rect, other.rect));
      if (inTheWay) continue;
      hangs = decorationOf(t).onTree = true;
      this.lightUp(t);
      this.foley(run, t, this.own.HUNG, -1);
      toyRunClicksDropped(run, this, t, 'HungA', 'HangingA');
    }
    return hangs;
  }
  protected lightUp(_t: ToySprite): void {}
}

class Light extends Hanging {
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(decorationOf(t), { blink: 0, pace: diceOf(run, t, 'nature').range(1, 5) });
  }
  protected override hangsAgain(run: ToyRun, t: ToySprite): void { decorationOf(t).blink = diceOf(run, t, 'nature').percent(50) ? 0 : -1; }
  protected override lightUp(t: ToySprite): void { decorationOf(t).blink = 0; }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if ((decorationOf(t).onTree || !this.getPhysical(run, t)) && t.player!.empty()) this.twinkle(run, t);
    run.updateFilmstripAndRect(t);
  }
  private twinkle(run: ToyRun, t: ToySprite): void {
    const d = decorationOf(t), most = 14 * d.pace, fixed = isOn(fixesOf(run as never), 'OB-174');
    // OB-174: the original compares the wrong way round, and has the name of the pictures of going out wrong: all
    // lights go on over and over, at one pace, and none ever goes out
    const enough = (count: number): boolean => (fixed ? count > most : count < most);
    if (d.blink >= 0) {
      if (d.blink === 0) t.player!.pushGroup('BlinkOnA');
      d.blink += d.blink === 0 ? 1 : 2;
      if (enough(d.blink)) d.blink = -1;
    } else {
      if (d.blink === -1) t.player!.pushGroup(fixed ? 'BlinkOffA' : 'BlickOffA');
      d.blink -= d.blink === -1 ? 1 : 2;
      if (enough(-d.blink)) d.blink = 0;
    }
  }

  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.used) {
      const dice = diceOf(run, t, 'sounds'), side = dice.int(2) ? 90 : -90;
      playSoundIndex(run, t, dice.percent(50) ? 0 : 1, false, 100, side, 0);
    }
    playFoleySound(run, t, kind, stuff);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (this.hangOnTree(run, t)) return;
    const [left, top, right, bottom] = t.rect, onWall = wallMountTest(run, t, [left, top, right, bottom + 7], false);
    Object.assign(stateOf(t), { physical: !onWall, saveable: onWall });
    Object.assign(decorationOf(t), { onTree: false, blink: 0 });
    t.z = onWall ? ON_THE_WALL : 0;
    if (onWall) { t.flag = true; this.foley(run, t, Sound.used, -1); }
    toyRunClicksDropped(run, this, t, onWall ? 'HungA' : dropped, onWall ? 'HangingA' : resting);
  }
}

class Ornament extends Hanging {
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.putDown || kind === Sound.used) playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2));
    else playFoleySound(run, t, kind, stuff);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (this.hangOnTree(run, t)) return;
    decorationOf(t).onTree = false;
    toyRunClicksDropped(run, this, t, dropped, resting);
  }
}

const BOX = { stuff: Stuff.wood, weight: [65, 75], roughness: [28, 32], treat: 0, food: 0, chewy: [15, 25], bouncy: [5, 15] } as const;
export const XMAS_BOXES: Record<string, ToyModule> = {
  'Xmas Light Box': {
    T: classOf(XmasBox, { fields: { ITEM_CODE: LIGHT, CELLS: { count: 4, less: 4, left: 3, higher: 3 } }, nature: { kind: 50, color: Color.green, size: [65, 75], ...BOX } }),
    CLASSES: { 1: classOf(Light, { nature: {}, fields: { KEY: 'Light', TITLE: 'Xmas Light', STRIPS: ['XMAS_L1', 'XMAS_L2', 'XMAS_L3', 'XMAS_L4'], COLORS: [Color.red, Color.blue, Color.yellow, Color.green],
      NATURE: { kind: LIGHT, stuff: Stuff.plastic, size: 15, weight: [10, 20], food: 0, roughness: [30, 34], pretty: [80, 90], soft: [10, 20], bouncy: [10, 20] } } }) },
  },
  'Xmas Ornament Box': {
    T: classOf(XmasBox, { fields: { ITEM_CODE: ORNAMENT, CELLS: { count: 3, less: 5, left: 7, higher: 0 }, UNDER_CASE: false }, nature: { kind: 49, color: Color.blue, size: [80, 90], ...BOX } }),
    CLASSES: { 1: classOf(Ornament, { nature: {}, fields: { KEY: 'Ornament', TITLE: 'Xmas Ornament', STRIPS: ['XMAS_B1', 'XMAS_B2', 'XMAS_B3'], COLORS: [Color.red, Color.gray, Color.green], HUNG: Sound.putDown,
      NATURE: { kind: ORNAMENT, stuff: Stuff.plastic, size: 15, weight: [15, 25], roughness: [25, 29], pretty: [80, 90], food: 0, soft: [10, 20], bouncy: [25, 35] } } }) },
  },
};
