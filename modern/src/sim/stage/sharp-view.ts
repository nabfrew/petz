// The same picture as the stage's, larger and in full colour: what is made of balls is drawn sharp (src/sim/draw/sharp.ts),
// everything else is enlarged pixel by pixel. It is only for looking at. The game's own picture and all that the game
// does are the same with and without it.
//
// The stage (stage.ts) draws a part of its picture anew from the farthest to the nearest: this does the same in the same
// part, step by step, so that whatever lies in front of a pet does so here too. A sharp body reaches a little beyond the
// game's pixels and shows what is behind it at its edges; so each thing is put on by itself, never the finished picture.
import type { Rgb } from '../draw/colours';
import type { BodyDrawer } from '../draw/drawer';
import { twitches } from '../draw/limbs';
import type { BodyScene, Recorded } from '../draw/scene';
import { Region } from '../draw/region';
import { drawSharp, type SharpBody, type SharpLayer } from '../draw/sharp';
import type { Rect } from '../mind/sprites';
import { overlap } from '../toys/geometry';
import type { Canvas8 } from '../body/filmstrip';

/** No picture of the game's has this colour in it: where it is still there after a thing was drawn, the thing is not. */
const UNTOUCHED = 0xfd;
/** The same in a picture as a whole: there is nothing of the game (Game.desktopFill). */
export const OPEN = UNTOUCHED;

/** Bodies that were drawn just now, one maybe in the middle of another, and what lay on each. */
export interface DrawnBody { scene: BodyScene; lying: readonly Recorded[] }
type Bodies = ReadonlyMap<BodyDrawer, DrawnBody>;

type HasBody = { readonly drawer: BodyDrawer } | null | undefined;
/** Of a pet, a toy with a body or a mouse. */
export const drawerOf = (sprite: { pet?: unknown; ballz?: unknown; mouseObj?: unknown }): BodyDrawer | null => ((sprite.pet ?? sprite.ballz ?? sprite.mouseObj) as HasBody)?.drawer ?? null;

function asSharp(drawer: BodyDrawer, bodies: Bodies): SharpBody | null {
  const drawn = bodies.get(drawer);
  if (!drawn) return null;
  const lying = drawn.lying.map(({ sprite, patch }) => { const other = drawerOf(sprite as object); return other ? asSharp(other, bodies) : patch; }), held = drawn.scene.clip?.held;
  return { scene: drawn.scene, memory: drawer.dstate, colours: drawer.translate, ...(lying.length && { lying }), ...(held && { held }) };
}

/** What was drawn sharp last for a body: as long as it looks the same it is taken again, also at another place. */
interface Kept { sprite: number; looks: readonly unknown[] | null; x: number; y: number; layer: SharpLayer | null }

export class SharpView {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and opacity, first row first. */
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  /** What is different since somebody last asked, in the game's pixels. */
  readonly changed = new Region();
  /** How many bodies were drawn, and how many were as before. */
  readonly count = { drawn: 0, kept: 0 };
  private readonly words: Uint32Array;
  private readonly colours: Uint32Array;
  private readonly scratch: Canvas8;
  private readonly kept = new WeakMap<BodyDrawer, Kept>();
  /** Counts the sprites. */
  private sprite = 0;
  /** What is drawn anew. */
  private rects: Rect[] = [];

  /** `picture`: what the stage shows now. `isOpen`: where it has the colour of nothing (OPEN), what is behind the game is seen. */
  constructor(readonly scale: number, readonly palette: readonly Rgb[], private readonly w: number, private readonly h: number, picture: Uint8Array, private readonly isOpen = false) {
    this.width = w * scale;
    this.height = h * scale;
    this.rgba = new Uint8ClampedArray(4 * this.width * this.height);
    this.words = new Uint32Array(this.rgba.buffer);
    this.scratch = { W: w, H: h, img: new Uint8Array(w * h) };
    this.colours = new Uint32Array(Uint8ClampedArray.from(palette.flatMap(([r, g, b]) => [r, g, b, 255])).buffer);
    if (isOpen) this.colours[OPEN] = 0;
    this.start([[0, 0, w, h]]);
    this.behind(picture, [0, 0, w, h]);
  }

  /** From here on only what is in `rects` is drawn. They do not overlap (region.ts). */
  start(rects: readonly Rect[]): void {
    this.rects = rects.map(([l, t, r, b]): Rect => [Math.max(l, 0), Math.max(t, 0), Math.min(r, this.w), Math.min(b, this.h)]).filter(([l, t, r, b]) => l < r && t < b);
    for (const r of this.rects) this.changed.realAppend(r);
  }

  /** The scene behind everything. */
  behind(picture: Uint8Array, rect: Rect): void { this.enlarge(picture, this.within(rect), false); }

  /** A thing made of pixels: `area` is where it can be at most. */
  thing(draw: (to: Canvas8) => void, area?: Rect): void {
    const { scratch: { img }, w } = this, rects = this.within(area);
    if (!rects.length) return;
    for (const [l, t, r, b] of rects) for (let y = t; y < b; y++) img.fill(UNTOUCHED, y * w + l, y * w + r);
    draw(this.scratch);
    this.enlarge(img, rects, true);
  }

  /** A sprite may be drawn in several parts: what comes until the next call is the same one, looking the same. */
  nextSprite(): void { this.sprite++; }

  /** `at`: only in the part of the picture that has this in it. Everywhere else it has been, or will be, drawn by itself. */
  body(drawer: BodyDrawer | null, bodies: Bodies, at?: Rect): void {
    const body = drawer && asSharp(drawer, bodies);
    if (!body) return;                                      // (it is in the door, and not to be seen)
    const { x, y } = body.scene.balls[0]!, last = this.kept.get(drawer), again = last?.sprite === this.sprite;
    const looks = again || body.lying || body.held ? null : looksOf(body);
    let layer: SharpLayer | null;
    if (again) layer = last.layer;
    else if (looks && last?.looks && last.layer && looks.length === last.looks.length && looks.every((v, i) => v === last.looks![i])) {
      layer = { ...last.layer, x: last.layer.x + x - last.x, y: last.layer.y + y - last.y };
      this.count.kept++;
      last.sprite = this.sprite;
      Object.assign(last, { x, y, layer });
    } else {
      layer = drawSharp(body, this.scale, this.palette, [0, 0, this.w, this.h]);
      this.count.drawn++;
      // (what reaches out of the picture is not drawn there, and may come in when it moves)
      const whole = layer && layer.x > 0 && layer.y > 0 && layer.x + layer.width / this.scale < this.w && layer.y + layer.height / this.scale < this.h;
      this.kept.set(drawer, { sprite: this.sprite, looks: whole ? looks : null, x, y, layer });
    }
    if (layer) this.lay(layer, at ? this.rects.filter((r) => overlap(r, at)) : this.rects);
  }

  private within(area?: Rect): Rect[] { return area ? within(this.rects, area) : this.rects; }

  private enlarge(picture: Uint8Array, rects: readonly Rect[], onlyTouched: boolean): void {
    const { words, colours, w, scale, width } = this;
    for (const [l, t, r, b] of rects) for (let y = t; y < b; y++) {
      const first = y * scale * width;
      let at = first + l * scale;
      for (let i = y * w + l, end = y * w + r; i < end; i++, at += scale) {
        const c = picture[i]!;
        if (onlyTouched && c === UNTOUCHED) continue;
        const word = colours[c]!;
        for (let k = 0; k < scale; k++) words[at + k] = word;
        if (onlyTouched) for (let row = 1; row < scale; row++) for (let k = 0; k < scale; k++) words[at + row * width + k] = word;
      }
      if (!onlyTouched) for (let row = 1; row < scale; row++) words.copyWithin(first + row * width + l * scale, first + l * scale, first + r * scale);
    }
  }

  private lay(layer: SharpLayer, rects: readonly Rect[]): void {
    const { words, rgba, scale, width } = this, from = new Uint32Array(layer.rgba.buffer), part = layer.rgba;
    const area: Rect = [layer.x, layer.y, layer.x + layer.width / scale, layer.y + layer.height / scale];
    for (const rect of within(rects, area)) {
      const [l, t, r, b] = rect.map((v) => v * scale) as Rect;
      for (let y = t; y < b; y++) for (let i = (y - layer.y * scale) * layer.width + l - layer.x * scale, at = y * width + l, end = y * width + r; at < end; i++, at++) {
        const word = from[i]!;
        if (word === 0) continue;
        const a = part[4 * i + 3]!;
        if (a === 255) { words[at] = word; continue; }
        if (this.isOpen && rgba[4 * at + 3] !== 255) { over(rgba, 4 * at, part, 4 * i, a); continue; }
        for (let k = 0; k < 3; k++) rgba[4 * at + k] = (part[4 * i + k]! * a + rgba[4 * at + k]! * (255 - a)) / 255;
      }
    }
  }
}

/** An edge that is half seen through, over what is seen through itself. */
function over(to: Uint8ClampedArray, at: number, from: Uint8ClampedArray, i: number, a: number): void {
  const below = to[at + 3]! * (255 - a) / 255, all = a + below;
  for (let k = 0; k < 3; k++) to[at + k] = (from[i + k]! * a + to[at + k]! * below) / all;
  to[at + 3] = all;
}

const within = (rects: readonly Rect[], area: Rect): Rect[] =>
  rects.filter((r) => overlap(r, area)).map(([l, t, r, b]) => [Math.max(l, area[0]), Math.max(t, area[1]), Math.min(r, area[2]), Math.min(b, area[3])]);

/** Everything that decides how a body is drawn sharp, but for its place. */
function looksOf({ scene, memory, colours }: SharpBody): unknown[] {
  const { balls, state, tick } = scene, { x, y } = balls[0]!;
  const all: unknown[] = [scene, colours, scene.eyelid_color, ...scene.group_color, ...scene.order, ...scene.zshade, scene.whiskers.length && twitches(tick) ? tick : -1,
    ...state.rot, ...state.head, state.lid0, state.lid1, state.lidoff0, state.lidoff1, ...state.look, state.look_mode, state.eye_grow];
  for (const b of balls) {
    if (!b.active) { all.push(false); continue; }
    all.push(b.x - x, b.y - y, b.r, b.rot[0], b.rot[1], b.rot[2], b.omit, b.extra_fuzz, b.color, b.tex, b.recoloured);
    for (const { looks: { scroll } } of b.paints) if (scroll) all.push(scroll[0], scroll[1]);
  }
  for (const { acc } of memory.texrot.values()) all.push(acc[0], acc[1]);
  return all;
}
