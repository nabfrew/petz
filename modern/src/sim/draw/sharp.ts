// Draws a body again, larger and with smooth edges, in full colour on nothing: a layer for a stage that
// is shown at more than the game's size.
//
// It is only a look at the same scene after the game has drawn it: nothing in the scene or in what the
// drawing remembers is changed, and no random numbers are drawn. What comes when, where spots, irises,
// lids and limbs are, is worked out by the same functions as for the game's picture (body.ts), in
// units of 64 to a game pixel. Here the shapes are filled, in a picture finer than the one wanted (four times as wide
// and twice as high), still with the game's colour numbers; every 8 of its pixels then make one, whose colour is theirs
// on average and which is as opaque as there are pixels in it that belong to the body.
//
// What is random in the game is fixed to the body here. A ragged edge is moved to the side from row to row by
// numbers that belong to the ball and to the row, counted from the ball's middle, and it goes smoothly from one to
// the next: it moves with the ball and does not flicker.
import { aroundOpening, drawParts, type Artist } from './body';
import { inkOf, type Rgb } from './colours';
import { Edge, limitSize, ringOf, shineOf, type Disc, type Scroll } from './discs';
import type { Lid } from './eyes';
import { SideLines, twitches, type Band } from './limbs';
import { ROUGHEST } from './outlines';
import type { Patch } from './picture';
import type { BodyBall, BodyScene, DrawingMemory, Limb } from './scene';
import type { Texture } from './textures';

/** Units to a game pixel. */
const UNITS = 64;
/** The picture is drawn so many times as fine as wanted: from left to right, and in rows, which are what costs time. */
const FINER = 4, ROWS = 2;
/** The colour number for nothing. The colours of bodies never come out as this one. */
const EMPTY = 255;

type Place = Pick<BodyBall, 'x' | 'y' | 'r'>;
type Box = [left: number, top: number, right: number, bottom: number];

/** A body as the game has just drawn it. */
export interface SharpBody {
  scene: BodyScene;
  memory: DrawingMemory;
  /** What its drawer hands to the picture as `translate`. */
  colours: readonly number[];
  /** Other places for the balls than the scene's, also between pixels: for more frames than the game has. */
  places?: readonly Place[];
  /** What lies on it, in the order the game drew it (DrawingMemory.record): as the game drew it, or another body. */
  lying?: readonly (Patch | SharpBody | null)[];
  /** For a body that is held in front of something (scene.clip): its rectangle, and the opening it looks out of. */
  held?: { rect: readonly number[]; opening: readonly number[] };
}

/** Red, green, blue and opacity, a byte each (as ImageData has it), for the part of the stage from x, y on, which are game pixels. */
export interface SharpLayer { x: number; y: number; width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> }

/** `scale`: pixels to a game pixel, a whole number. `within`: only this part of the stage is wanted. null: there is nothing to see of it. */
export function drawSharp(body: SharpBody, scale: number, palette: readonly Rgb[], within?: readonly number[]): SharpLayer | null {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  addTo(box, body);
  if (within) for (const i of [0, 1, 2, 3] as const) box[i] = i < 2 ? Math.max(box[i], within[i]!) : Math.min(box[i], within[i]!);
  if (box[0] >= box[2] || box[1] >= box[3]) return null;
  const sheet = new Sheet(box, scale * FINER, scale * ROWS);
  drawOn(sheet, body);
  return { x: box[0], y: box[1], ...inFullColour(sheet, palette) };
}

const isBody = (thing: Patch | SharpBody): thing is SharpBody => 'scene' in thing;

/** Makes the box so large that the body is in it, in whole game pixels. */
function addTo(box: Box, { scene, places = scene.balls, lying }: SharpBody): void {
  const add = (l: number, t: number, r: number, b: number): void => {
    box[0] = Math.min(box[0], Math.floor(l)); box[1] = Math.min(box[1], Math.floor(t)); box[2] = Math.max(box[2], Math.ceil(r)); box[3] = Math.max(box[3], Math.ceil(b));
  };
  const reach = ROUGHEST + 2 + scene.state.eye_grow;
  scene.balls.forEach((b, i) => { if (b.active && !b.omit && b.r > 0) { const { x, y, r } = places[i]!; add(x - r - reach, y - r - reach, x + r + reach, y + r + reach); } });
  for (const p of lying ?? []) if (p) { if (isBody(p)) addTo(box, p); else add(p.x, p.y, p.x + p.w, p.y + p.h); }
}

function drawOn(sheet: Sheet, body: SharpBody): void {
  const { scene, places = scene.balls } = body, units = (v: number): number => Math.round(v * UNITS);
  const balls = scene.balls.map((b, i): BodyBall => ({ ...b, x: units(places[i]!.x), y: units(places[i]!.y), r: b.r > 0 ? units(places[i]!.r) : 0 }));
  drawParts({ ...scene, balls, state: { ...scene.state, look: scene.state.look.map(units), eye_grow: units(scene.state.eye_grow) } }, new SharpArtist(sheet, body));
}

/** Up to so many pixels a loop is faster than `fill`. */
const SHORT = 40;

/** The fine picture: colour numbers, first row first. */
class Sheet {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  /** The part of each row that something was drawn on. */
  readonly from: Int32Array;
  readonly to: Int32Array;
  /** `fine`, `rows`: its pixels to a game pixel, in width and in height. */
  constructor([left, top, right, bottom]: Box, readonly fine: number, readonly rows: number) {
    this.left = left * fine; this.top = top * rows; this.width = (right - left) * fine; this.height = (bottom - top) * rows;
    this.pixels = new Uint8Array(this.width * this.height).fill(EMPTY);
    this.from = new Int32Array(this.height).fill(this.width);
    this.to = new Int32Array(this.height);
  }

  /** The pixels whose middles are between two places of a row. */
  row(y: number, from: number, to: number, colour: number): void {
    const a = Math.max(Math.ceil(from - 0.5) - this.left, 0), b = Math.min(Math.ceil(to - 0.5) - this.left, this.width), at = (y - this.top) * this.width;
    if (a >= b) return;
    this.reach(y - this.top, a, b);
    if (b - a > SHORT) this.pixels.fill(colour, at + a, at + b); else for (let i = at + a, end = at + b; i < end; i++) this.pixels[i] = colour;
  }

  /** Notes how far a row is drawn on. */
  private reach(row: number, a: number, b: number): void {
    if (a < this.from[row]!) this.from[row] = a;
    if (b > this.to[row]!) this.to[row] = b;
  }

  /** The same with a texture. */
  textured(y: number, from: number, to: number, { tile, u, v }: Pattern): void {
    const { pixels, width } = this, a = Math.max(Math.ceil(from - 0.5) - this.left, 0), b = Math.min(Math.ceil(to - 0.5) - this.left, width), at = (y - this.top) * width;
    if (a >= b) return;
    this.reach(y - this.top, a, b);
    const row = tile.row(wrapped(v + y, tile.high)), { wide } = tile;
    for (let i = at + a, end = at + b, from = wrapped(u + this.left + a, wide); i < end; from = 0) {
      const n = Math.min(wide - from, end - i);
      if (n > SHORT) pixels.set(row.subarray(from, from + n), i); else for (let k = 0; k < n; k++) pixels[i + k] = row[from + k]!;
      i += n;
    }
  }
}

function inFullColour(sheet: Sheet, palette: readonly Rgb[]): Pick<SharpLayer, 'width' | 'height' | 'rgba'> {
  const width = sheet.width / FINER, height = sheet.height / ROWS, rgba = new Uint8ClampedArray(4 * width * height), out = new Uint32Array(rgba.buffer);
  // four pixels of a row at a time (FINER)
  const fours = new Uint32Array(sheet.pixels.buffer), { pixels } = sheet;
  const [red, green, blue] = [0, 1, 2].map((k) => Uint8Array.from(palette, (c) => c[k as 0]!)) as [Uint8Array, Uint8Array, Uint8Array];
  const whole = Uint32Array.from(palette, ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0);
  for (let y = 0; y < height; y++) {
    let first = sheet.width, end = 0;
    for (let row = y * ROWS; row < (y + 1) * ROWS; row++) { first = Math.min(first, sheet.from[row]!); end = Math.max(end, sheet.to[row]!); }
    for (let x = Math.floor(first / FINER), i = y * width + x; x * FINER < end; x++, i++) {
      const at = y * ROWS * width + x, four = fours[at]!;
      if (four === fours[at + width] && (four & 0xffff) === four >>> 16 && (four & 0xff) === four >>> 24) {
        if (four !== 0xffffffff) out[i] = whole[four & 0xff]!;
        continue;
      }
      let r = 0, g = 0, b = 0, n = 0;
      for (let row = 0; row < ROWS; row++) for (let k = 4 * (at + row * width), last = k + FINER; k < last; k++) {
        const c = pixels[k]!;
        if (c !== EMPTY) { r += red[c]!; g += green[c]!; b += blue[c]!; n++; }
      }
      if (n) { rgba[4 * i] = r / n; rgba[4 * i + 1] = g / n; rgba[4 * i + 2] = b / n; rgba[4 * i + 3] = (n * 255) / (FINER * ROWS); }
    }
  }
  return { width, height, rgba };
}

// ------------------------------------------------------------------ textures and raggedness

/** A texture under a shape, and where the stage's upper left is on it, in pixels of the sheet. */
interface Pattern { tile: Tile; u: number; v: number }

/** A texture in the size of the sheet, in the colours it has on something. Its rows are made when they are first needed. */
class Tile {
  readonly wide: number;
  readonly high: number;
  private readonly rows: Uint8Array[] = [];
  constructor(private readonly texture: Texture, private readonly inks: Uint8Array, private readonly fine: number, private readonly down: number) { this.wide = texture.file.w * fine; this.high = texture.file.h * down; }

  row(y: number): Uint8Array {
    const n = Math.floor((y * LARGER) / this.down);
    return this.rows[n] ??= this.made(n * this.texture.file.w * LARGER, this.fine / LARGER);
  }

  private made(start: number, each: number): Uint8Array {
    const texels = enlarge(this.texture), row = new Uint8Array(this.wide);
    for (let x = 0; x < row.length; x += each) row.fill(this.inks[texels[start + x / each]!]!, x, x + each);
    return row;
  }
}

/** The tiles made so far, by the size, the colour they are on and the one that stands for EMPTY. */
const tiles = new WeakMap<Texture, Map<string, Tile>>();
function tileOf(texture: Texture, colour: number, fine: number, down: number, white: number): Tile {
  let known = tiles.get(texture);
  if (!known) tiles.set(texture, known = new Map());
  const key = `${fine} ${down} ${colour} ${white}`;
  let tile = known.get(key);
  if (!tile) known.set(key, tile = new Tile(texture, texture.on(colour).map((c) => (c === EMPTY ? white : c)), fine, down));
  return tile;
}

const LARGER = 4;

/** Scale2x, twice: a texture four times as large whose edges are not steps. Of the file itself, as it goes on around its sides. */
const enlarged = new WeakMap<Texture, Uint8Array>();
function enlarge(texture: Texture): Uint8Array {
  let texels = enlarged.get(texture);
  if (texels) return texels;
  texels = texture.file.img;
  for (let { w, h } = texture.file; w < texture.file.w * LARGER; w *= 2, h *= 2) {
    const from = texels, to = new Uint8Array(4 * w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = (dx: number, dy: number): number => from[((y + dy + h) % h) * w + (x + dx + w) % w]!;
      const own = at(0, 0), up = at(0, -1), down = at(0, 1), left = at(-1, 0), right = at(1, 0), o = 2 * (2 * y * w + x);
      to[o] = left === up && left !== down && up !== right ? up : own;
      to[o + 1] = up === right && up !== left && right !== down ? right : own;
      to[o + 2 * w] = down === left && down !== right && left !== up ? left : own;
      to[o + 2 * w + 1] = right === down && right !== up && down !== left ? down : own;
    }
    texels = to;
  }
  enlarged.set(texture, texels);
  return texels;
}

/** A number from 0 to `most` that always belongs to the same two. */
function fixedNumber(seed: number, i: number, most: number): number {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(i, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) % (most + 1);
}

/** How far a ragged edge is moved to the side `y` game pixels under the shape's middle; as far as the game's. */
function ragged(seed: number, rough: number, y: number): number {
  if (rough <= 0) return 0;
  const i = Math.floor(y - 0.5), part = y - 0.5 - i, a = fixedNumber(seed, i, rough), b = fixedNumber(seed, i + 1, rough);
  return a + (b - a) * part - (rough >> 1);
}

const wrapped = (v: number, size: number): number => v - Math.floor(v / size) * size;

/** Where a shape is in a row, in pixels of the sheet, and its middle between the outlines. */
interface Span { from: number; to: number; innerFrom: number; innerTo: number }

type Corner = readonly [x: number, y: number];

class SharpArtist implements Artist {
  readonly scale = UNITS;
  /** Pixels of the sheet to a game pixel, in width and in height. */
  private readonly fine: number;
  private readonly rows: number;
  /** What the ball that was drawn last leaves for the things that lie on it, for each row from `roomTop` on. */
  private roomTop = 0;
  private room: Pick<Span, 'from' | 'to'>[] = [];
  private nextLying = 0;

  constructor(private readonly sheet: Sheet, private readonly body: SharpBody) { this.fine = sheet.fine; this.rows = sheet.rows; }

  private ink(c: number): number { return inkOf(this.body.colours, c); }

  /** `u`, `up`: the texture's place that is at `x`, `bottom` on the stage, counted from the texture's lower left. All in game pixels. */
  private pattern(colour: number, texture: Texture, x: number, bottom: number, u: number, up: number): Pattern {
    const { fine, rows } = this;
    return { tile: tileOf(texture, colour, fine, rows, this.body.colours[EMPTY]!), u: Math.round((u - x) * fine), v: Math.round((texture.h - up - bottom) * rows) };
  }

  /** Fills a shape between two heights, in game pixels: `at` says where it is in a row, whose middle has the height `y`. */
  private fill(top: number, bottom: number, at: (y: number, row: number) => Span | null, fill: number | Pattern, leftEdge: number, rightEdge = leftEdge): void {
    const { sheet, rows } = this, last = Math.min(Math.ceil(bottom * rows - 0.5), sheet.top + sheet.height);
    for (let row = Math.max(Math.ceil(top * rows - 0.5), sheet.top); row < last; row++) {
      const span = at((row + 0.5) / rows, row);
      if (!span || span.from >= span.to) continue;
      const { from, to } = span, a = Math.min(Math.max(span.innerFrom, from), to), b = Math.max(Math.min(span.innerTo, to), a);
      if (from < a) sheet.row(row, from, a, leftEdge);
      if (b < to) sheet.row(row, b, to, rightEdge);
      if (typeof fill === 'number') sheet.row(row, a, b, fill); else sheet.textured(row, a, b, fill);
    }
  }

  disc(disc: Disc, within: Disc | null, seed: number): boolean {
    if (disc.size <= 0) return false;
    limitSize(disc, UNITS);
    if (!within) { this.room = []; this.roomTop = Math.floor((disc.y / UNITS) * this.rows); }
    if (disc.edge === Edge.Shine && !within) shineOf(disc, UNITS).forEach((d, i) => this.round(d, i > 0, seed)); else this.round(disc, within !== null, seed);
    return true;
  }

  private round(disc: Disc, onBall: boolean, seed: number): void {
    const { fine } = this, size = disc.size / UNITS, radius = size / 2, x = disc.x / UNITS + radius, y = disc.y / UNITS + radius, { edge, texture } = disc;
    // (small ones are less ragged, and a texture covers the ring of what lies on something else, as in the game)
    const rough = Math.min(disc.rough, Math.max(0, ((Math.floor(size) + 1) >> 1) - 1)), covered = onBall && texture !== null;
    const ring = ringOf(disc), middle = radius - ring;
    const span: Span = { from: 0, to: 0, innerFrom: 0, innerTo: 0 };                          // (one for all rows)
    const at = (height: number, row: number): Span | null => {
      const down = height - y, square = radius * radius - down * down;
      if (square <= 0) return null;
      const half = Math.sqrt(square), moved = x + ragged(seed, rough, down), from = (moved - half) * fine, to = (moved + half) * fine;
      span.from = span.innerFrom = from; span.to = span.innerTo = to;
      if (covered) { /* no outline */ } else if (ring > 0) {
        const inner = middle > 0 ? middle * middle - down * down : 0;
        if (inner <= 0) span.innerFrom = to;
        else { const w = Math.sqrt(inner), m = x + ragged(~seed, rough, down); span.innerFrom = Math.max((m - w) * fine, from); span.innerTo = Math.min((m + w) * fine, to); }
      } else {
        if (edge === Edge.Left || edge === Edge.BothSides) span.innerFrom += fine;
        if (edge === Edge.Right || edge === Edge.BothSides) span.innerTo -= fine;
      }
      if (onBall) return this.insideBall(span, row);
      if (Math.abs(down) < middle) this.room[row - this.roomTop] = { from: from + ring * fine, to: to - ring * fine };
      return span;
    };
    const own = this.ink(disc.colour);
    let fill: number | Pattern = own;
    if (texture) {
      const wide = size + disc.rough, place = (all: number, k: 0 | 1): number => (all - wide) / 2 + ((disc.scroll?.[k] ?? 0) * wide) / 128;
      fill = this.pattern(disc.colour, texture, disc.x / UNITS, disc.y / UNITS + size, place(texture.w, 0), place(texture.h, 1));
    }
    this.fill(y - radius, y + radius, at, fill, disc.outline < 0 && onBall ? own : this.ink(disc.outline));
  }

  private insideBall(span: Span, row: number): Span | null {
    const room = this.room[row - this.roomTop];
    if (!room) return null;
    span.from = Math.max(span.from, room.from); span.to = Math.min(span.to, room.to);
    return span;
  }

  lid(eye: Disc, { closed, angle, colour }: Lid): void {
    if (closed <= 0) return;
    const { fine } = this, radius = eye.size / UNITS / 2, x = eye.x / UNITS + radius, y = eye.y / UNITS + radius, ink = this.ink(colour);
    // the part of the eye where  across * cos + up * sin < -away
    const a = (angle + 64) * ((2 * Math.PI) / 256), sin = Math.sin(a), cos = Math.cos(a), away = radius - closed / UNITS;
    this.fill(y - radius, y + radius, (height, row) => {
      const rest = -away - (y - height) * sin, span: Span = { from: -Infinity, to: Infinity, innerFrom: -Infinity, innerTo: Infinity };
      if (Math.abs(cos) < 1e-6) { if (rest <= 0) return null; } else if (cos > 0) span.to = (x + rest / cos) * fine; else span.from = (x + rest / cos) * fine;
      return this.insideBall(span, row);
    }, ink, ink);
  }

  /** Fills a shape with four corners. `side`: how wide its outline is at both ends of a row. */
  private quad(corners: readonly Corner[], fill: number | Pattern, moved: (y: number) => number, side: number, left: number, right: number): void {
    const { fine } = this, ys = corners.map((c) => c[1]);
    this.fill(Math.min(...ys), Math.max(...ys), (y) => {
      let from = Infinity, to = -Infinity;
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = corners[i]!, [bx, by] = corners[(i + 1) % 4]!;
        if ((ay <= y) === (by <= y)) continue;
        const x = ax + ((y - ay) * (bx - ax)) / (by - ay);
        from = Math.min(from, x); to = Math.max(to, x);
      }
      from = (from + moved(y)) * fine; to = (to + moved(y)) * fine;
      // (what is thin is all outline, the left one)
      const thin = side > 0 && to - from <= 2 * side * fine;
      return { from, to, innerFrom: thin ? to : from + side * fine, innerTo: to - side * fine };
    }, fill, left, right);
  }

  limb(band: Band, { fuzz, left, right, outline }: Limb, n: number): void {
    const [x1, y1, w1, x2, y2, w2] = [middleOf(band.x1), middleOf(band.y1), band.w1 / UNITS, middleOf(band.x2), middleOf(band.y2), band.w2 / UNITS];
    const [a, b, c, d] = bandCorners(x1, y1, w1, x2, y2, w2), corners = [a, b, c, d], rough = Math.min(Math.max(fuzz, 0), ROUGHEST), own = this.ink(band.colour);
    let fill: number | Pattern = own;
    if (band.texture) {
      const { w, h } = band.texture, xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]), x = Math.min(...xs), bottom = Math.max(...ys);
      fill = this.pattern(band.colour, band.texture, x, bottom, (w - (Math.max(...xs) - x)) / 2, (h - (bottom - Math.min(...ys))) / 2);
    }
    const leftInk = left >= 0 ? this.ink(left) : own, rightInk = right >= 0 ? this.ink(right) : own;
    this.quad(corners, fill, (y) => ragged(-1 - n, rough, y - y1), outline === SideLines.InEachRow ? 1 : 0, leftInk, rightInk);
    if (outline === SideLines.Lines) { this.line(a, d, leftInk); this.line(b, c, rightInk); }
  }

  /** One game pixel thick. */
  private line([x1, y1]: Corner, [x2, y2]: Corner, ink: number): void {
    if (x1 !== x2 || y1 !== y2) this.quad(bandCorners(x1, y1, 1, x2, y2, 1), ink, () => 0, 0, ink, ink);
  }

  whisker(from: BodyBall, to: BodyBall, colour: number, n: number): void {
    const x1 = middleOf(from.x), y1 = middleOf(from.y), { tick } = this.body.scene;
    let x2 = middleOf(to.x), y2 = middleOf(to.y);
    if (twitches(tick) && (x1 !== x2 || y1 !== y2)) {
      const by = (fixedNumber(tick, n, 5) - 3) / (2 * Math.hypot(x2 - x1, y2 - y1)), dx = x1 - x2, dy = y2 - y1;
      x2 += dy * by; y2 += dx * by;
    }
    const c = colour & 0xff;
    this.line([x1, y1], [x2, y2], c === EMPTY ? this.body.colours[c]! : c);
  }

  stacked(): void {
    const thing = this.body.lying?.[this.nextLying++], { sheet, fine, rows } = this;
    if (!thing) return;
    if (isBody(thing)) { drawOn(sheet, thing); return; }
    thing.pixels.forEach((c, i) => {
      if (c < 0) return;
      const x = (thing.x + i % thing.w) * fine, y = (thing.y + Math.floor(i / thing.w)) * rows;
      for (let row = Math.max(y, sheet.top); row < Math.min(y + rows, sheet.top + sheet.height); row++) sheet.row(row, x, x + fine, c === EMPTY ? this.body.colours[c]! : c);
    });
  }

  /** What is drawn so far is behind the edge of the opening: only that inside of it stays. */
  clip(): void {
    const { body: { held }, sheet, fine, rows } = this;
    if (held) for (const [l, t, r, b] of aroundOpening(held.rect, held.opening)) {
      for (let y = Math.max(t! * rows, sheet.top); y < Math.min(b! * rows, sheet.top + sheet.height); y++) sheet.row(y, l! * fine, r! * fine, EMPTY);
    }
  }

  /** The game has moved the textures already. */
  scrollOf(n: number, ball: BodyBall): Scroll | null { return ball.tex_rotate ? this.body.memory.texrot.get(n)?.acc ?? null : null; }
  moveSpot(): void { /* (this too) */ }
  lastOf(): null { return null; }
}

/** The middle of a game pixel: what goes from pixel to pixel in the game goes from middle to middle. */
const middleOf = (units: number): number => units / UNITS + 0.5;

/** The corners of a band that is `w1` wide at one end and `w2` at the other. */
function bandCorners(x1: number, y1: number, w1: number, x2: number, y2: number, w2: number): [Corner, Corner, Corner, Corner] {
  const far = 2 * Math.hypot(x2 - x1, y2 - y1), x = (y2 - y1) / far, y = (x1 - x2) / far;
  return [[x1 - w1 * x, y1 - w1 * y], [x1 + w1 * x, y1 + w1 * y], [x2 + w2 * x, y2 + w2 * y], [x2 - w2 * x, y2 - w2 * y]];
}
