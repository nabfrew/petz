// The picture of the game. Only what has changed is drawn again: each frame the sprites say what that is (dirty.ts), the
// scene behind it is put back, and all that reaches into it is drawn anew, from the farthest to the nearest.
//
// Three pictures: `save` is the scene with what never lies in front of a pet (footprints, holes, shadows: `stacked`),
// `port` that with everything else, and `screen` what the player sees: of `port` only what was drawn anew.
//
// The names of the fields and methods are the faithful version's: its scenes, menus and photos use them.
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '../context';
import type { Rgb } from '../draw/colours';
import { listeningToBodies, type BodyDrawer } from '../draw/drawer';
import { fillRect } from '../draw/text';
import { Region } from '../draw/region';
import type { Rect } from '../mind/sprites';
import { around, isEmpty, overlap, same } from '../toys/geometry';
import { drawn, notice, tracksOf, type OnStage } from './dirty';
import { copyRect, drawPart, partsOf } from './parts';
import type { SceneState } from './scene-file';
import { SharpView, drawerOf, type DrawnBody } from './sharp-view';
import { H, W } from './size';

/** What is shown where there is no scene. */
export const NO_SCENE = 0xf4;
/** The mode in which pets are on the desktop: what lies behind them is the screen as it was. */
export const ON_DESKTOP = 3;
/** The mode of the screen saver. */
export const SAVER = 4;

const joined = (a: Rect, b: Rect): Rect => (isEmpty(b) ? [...a] : around(a, b));
const shared = (a: Rect, b: Rect): Rect | null => (overlap(a, b) ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : null);
const blank = (): Uint8Array => new Uint8Array(W * H);

export class Stage {
  /** The scene's background; null: it has none. */
  tile: Uint8Array | null;
  save = blank();
  port = blank();
  screen = blank();
  /** All is to be drawn anew, from the background on; or from `save`. */
  redoAll = true;
  redoFromSave = true;
  /** The background is left out. */
  noBackground = false;
  /** How the game is shown: 1 full screen, 2 in a window, 3 on the desktop, 4 as the screen saver. */
  mode = 2;
  playpen: Rect;
  /** Who was drawn the last time, and whose place was cleared since. */
  last: OnStage[] = [];
  fixed: OnStage[] = [];
  /** What looked different without having said so: [frame, name]. */
  readonly undirtied: [tick: number, id: string][] = [];
  /** What was taken away since the last time, from `save` and from the rest. */
  private readonly goneBelow = new Region();
  private readonly goneAbove = new Region();
  private readonly threadsAlways: boolean;
  /** The desktop, with nobody on it: only what is stacked has to be taken off it (OB-460). */
  private desktop: Uint8Array | null = null;
  private readonly cleansDesktop: boolean;
  /** The screen saver without wallpaper has a scene too, an empty one: what is stacked is seen on it (OB-461). */
  private readonly showsStacked: boolean;
  /** The same picture, larger and with sharp pets, if somebody wants to see it; `trouble`: why it is gone. */
  sharp: SharpView | null = null;
  /** What is behind the game is seen where it has nothing. */
  isOpen = false;
  /** What the sharp picture has cost so far, by the clock of whoever wants to know. */
  sharpTime = 0;
  sharpClock: () => number = () => 0;
  trouble: unknown = null;

  /** `session`: whose rules count. */
  constructor(tile: Uint8Array | null, playpen: Rect, session?: HasSession['session']) {
    this.tile = tile;
    this.playpen = [...playpen];
    const fixes = fixesOf({ session: session ?? null });
    this.threadsAlways = isOn(fixes, 'OB-310');
    this.cleansDesktop = isOn(fixes, 'OB-460');
    this.showsStacked = isOn(fixes, 'OB-461');
  }

  /** The window has another size (size.ts). */
  resize(playpen: Rect): void {
    this.playpen = [...playpen];
    this.save = blank(); this.port = blank(); this.screen = blank();
    if (this.sharp) this.showSharp(this.sharp.scale, this.sharp.palette);
    this.redoAll = this.redoFromSave = true;
  }

  fillStage(mode: number, desktop: Uint8Array | null = null): void {
    this.redoFromSave = true;
    if (mode === ON_DESKTOP) { this.save.set(desktop!); this.desktop = this.cleansDesktop ? desktop : null; }
    if (mode === SAVER && this.showsStacked) this.save.fill(NO_SCENE);
  }

  killTilePort(): void {
    this.tile = null;
    this.last = [];
    this.fixed = [];
  }

  /** Puts the scene back into `save`, and `save` into `port`. */
  fillSavePort(r: Rect): void {
    if (this.tile && !this.noBackground) copyRect(this.tile, this.save, r, W, H);
    else if (this.mode !== ON_DESKTOP) fillRect({ W, H, img: this.save }, r, NO_SCENE);
    else if (this.desktop) copyRect(this.desktop, this.save, r, W, H);
  }
  copySavePort(r: Rect): void {
    if (this.noBackground && !this.showsStacked) fillRect({ W, H, img: this.port }, r, NO_SCENE); else copyRect(this.save, this.port, r, W, H);
  }

  /** It is gone: where it was is drawn anew. */
  fixStage(s: OnStage): void {
    const t = tracksOf(s), gone = s.stacked ? this.goneBelow : this.goneAbove;
    for (const r of [t.old, ...t.oldreg.rectList()]) gone.realAppend(r);
    t.old = [0, 0, 0, 0];
    t.oldreg.clear();
    t.newreg.clear();
    this.fixed.push(s);
  }

  /** Draws a sprite, as far as it keeps to a clip only in there. */
  drawClipped(picture: Uint8Array, s: OnStage, clip: Rect, state: SceneState, whole = true): void {
    const to = { W, H, img: picture };
    for (const part of partsOf(s, state, clip, this.threadsAlways)) {
      if (!this.sharp || picture !== this.port) { drawPart(part, to); continue; }
      const bodies = new Map<BodyDrawer, DrawnBody>();
      listeningToBodies((drawer, lying) => bodies.set(drawer, { scene: drawer.scene, lying }), () => drawPart(part, to));
      this.sharply((view) => { if ('body' in part) view.body(drawerOf(part.body as OnStage), bodies, whole ? undefined : clip); else view.thing((on) => part.draw(on), part.area); });
    }
  }

  /** Switches the sharp picture on, so many pixels to one of the game's, or off (0). What is on the screen becomes sharp as it is drawn again. */
  showSharp(scale: number, palette: readonly Rgb[]): void {
    this.sharp = null;
    this.trouble = null;
    if (scale) try { this.sharp = new SharpView(scale, palette, W, H, this.screen, this.isOpen); } catch (e) { this.trouble = e; }
  }
  /** The game never depends on it: when something goes wrong with it, it is gone. */
  private sharply(step: (view: SharpView) => void): void {
    if (!this.sharp) return;
    const start = this.sharpClock();
    try { step(this.sharp); } catch (e) { this.sharp = null; this.trouble = e; }
    this.sharpTime += this.sharpClock() - start;
  }

  private drawIn(region: Region, picture: Uint8Array, s: OnStage, state: SceneState): void {
    const all = joined(s.rect, tracksOf(s).newreg.bound);
    this.sharp?.nextSprite();
    if (s.xsWhole) this.drawClipped(picture, s, all, state);
    else for (const r of region.rectList()) {
      const part = shared(all, r);
      if (!part) continue;
      const whole = !!s.xsAlways || same(part, all);
      this.drawClipped(picture, s, whole ? all : part, state, whole);
      if (whole) break;
    }
    drawn(s);
  }

  /** `order`: from the farthest to the nearest (depth.ts). True: all was drawn anew. */
  drawSprites(order: OnStage[], state: SceneState, tick = 0): boolean {
    for (const s of this.last) if (!order.includes(s) && !this.fixed.includes(s)) this.fixStage(s);
    this.fixed = [];
    this.last = [...order];
    for (const s of order) {
      const t = tracksOf(s), { moved, sig } = notice(s);
      if (!s.xsDirty && sig !== null && t.sig !== null && sig !== t.sig) this.undirtied.push([tick, s.id]);
      if (moved) t.oldreg.realAppend(t.old);
      if (s.xsAlways || s.xsWhole) t.newreg.realAppend(s.rect);
    }
    const everything = this.redoAll, below = this.goneBelow, above = this.goneAbove, back = new Region();
    /** What the dirty ones among them say, into `region` and into what is put back. */
    const ask = (region: Region, stacked: boolean): void => {
      for (const s of order) {
        if (!s.xsDirty || stacked && !s.stacked) continue;
        const { oldreg, newreg } = tracksOf(s), all = [...oldreg.rectList(), ...newreg.rectList()];
        for (const r of all) region.realAppend(r);
        if (s.xsErase !== false) for (const r of all) back.realAppend(r);
      }
    };
    const only = (region: Region, r: Rect): void => { region.clear(); region.realAppend(r); };

    if (everything) {
      this.redoAll = false;
      this.redoFromSave = true;
      for (const region of [below, back]) only(region, [0, 0, W, H]);
    } else ask(below, true);
    if (below.count) {
      for (const r of back.rectList()) this.fillSavePort(r);
      for (const s of order) if (s.stacked) this.drawIn(below, this.save, s, state);
    }

    if (this.redoFromSave) {
      this.redoFromSave = false;
      for (const region of [above, back]) only(region, this.playpen);
    } else {
      for (const r of below.rectList()) above.realAppend(r);
      back.clear();
      for (const r of above.rectList()) back.realAppend(r);
      ask(above, false);
    }
    if (above.count) {
      const anew = above.rectList();
      this.sharply((view) => view.start(anew));
      for (const r of back.rectList()) {
        this.copySavePort(r);
        this.sharply((view) => view.behind(this.port, r));
      }
      for (const s of order) if (!s.stacked) this.drawIn(above, this.port, s, state);
      for (const r of anew) copyRect(this.port, this.screen, r, W, H);
    }
    below.clear();
    above.clear();
    return everything;
  }
}
