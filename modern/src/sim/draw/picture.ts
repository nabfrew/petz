// What bodies are drawn into: rows of colour numbers.
import { inkOf } from './colours';
import type { Outlines } from './outlines';
import type { Canvas8 } from '../body/filmstrip';

/** What something has changed in a picture: colour numbers, first row first; -1: nothing. */
export interface Patch { x: number; y: number; w: number; h: number; pixels: Int16Array }

/** Shorter rows are filled faster by hand. */
const SHORT = 16;

/**
 * A picture of its own. Its memory is the one the faithful version's modules know, last row first; `origin` is where
 * the place 0, 0 is in it. What is drawn beside it is cut off.
 */
export class Picture {
  readonly W: number;
  readonly H: number;
  /** From one row to the next in `mem`. */
  readonly rb: number;
  readonly ox: number;
  readonly oy: number;
  outlines: Outlines | null = null;

  /** Where the drawing goes: the place 0, 0 is at `zero`, the row below it `down` further on; from `left`, `top` to before `right`, `bottom` there is room. */
  protected target: Uint8Array;
  protected zero = 0;
  protected down = 0;
  protected left = 0;
  protected top = 0;
  protected right = 0;
  protected bottom = 0;

  private colours: readonly number[] = [];
  private readonly inks = new Uint8Array(256);

  constructor(w: number, h: number, fill = 0, origin: readonly number[] = [0, 0], own = true) {
    this.W = w; this.H = h;
    this.rb = (w + 3) & ~3;
    this.ox = origin[0]!; this.oy = origin[1]!;
    this.target = new Uint8Array(own ? this.rb * h : 0).fill(fill);
    if (own) this.drawInOwnMemory();
  }

  protected drawInOwnMemory(): void {
    this.zero = (this.H - 1 - this.oy) * this.rb + this.ox; this.down = -this.rb;
    this.left = -this.ox; this.top = -this.oy; this.right = this.W - this.ox; this.bottom = this.H - this.oy;
  }

  get mem(): Uint8Array { return this.target; }

  /** The picture, first row first. */
  image(): Uint8Array {
    const out = new Uint8Array(this.W * this.H);
    for (let y = 0; y < this.H; y++) { const at = (this.H - 1 - y) * this.rb; out.set(this.mem.subarray(at, at + this.W), y * this.W); }
    return out;
  }

  /** What lies on a body, and the clip, are only drawn on the stage. */
  canvas(): Canvas8 { return { W: 0, H: 0, img: new Uint8Array(0) }; }
  changesOf(draw: () => void): Patch | null { draw(); return null; }

  // ------------------------------------------------------------------ what pet.js sets before it draws

  get off(): unknown { return this.outlines; }
  initCircleLookup(outlines: Outlines): void { this.outlines = outlines; }

  set translate(colours: readonly number[]) {
    if (colours === this.colours) return;
    this.colours = colours;
    for (let c = 0; c < 256; c++) this.inks[c] = inkOf(colours, c);
  }

  // ------------------------------------------------------------------ drawing

  ink(colour: number): number { return colour >= 0 ? this.inks[colour & 0xff]! : inkOf(this.colours, colour); }

  /** Is a place, a rectangle within the picture's own size? (The stage's is larger than what is shown.) */
  has(x: number, y: number): boolean { return x >= -this.ox && x < this.W - this.ox && y >= -this.oy && y < this.H - this.oy; }
  holds(left: number, top: number, right: number, bottom: number): boolean {
    return left >= -this.ox && top >= -this.oy && right <= this.W - this.ox && bottom <= this.H - this.oy;
  }

  dot(x: number, y: number, ink: number): void {
    if (x >= this.left && x < this.right && y >= this.top && y < this.bottom) this.target[this.zero + y * this.down + x] = ink;
  }

  /** The pixels from `from` to before `to` of a row. */
  row(y: number, from: number, to: number, ink: number): void {
    if (y < this.top || y >= this.bottom) return;
    if (from < this.left) from = this.left;
    if (to > this.right) to = this.right;
    const { target } = this, at = this.zero + y * this.down;
    if (to - from > SHORT) target.fill(ink, at + from, at + to);
    else for (let i = at + from, end = at + to; i < end; i++) target[i] = ink;
  }

  /** The same, from a texture: `source` is where the texture has the pixel for x = 0, `inks` what becomes of its colours. */
  textured(y: number, from: number, to: number, texture: Uint8Array, source: number, inks: Uint8Array): void {
    if (y < this.top || y >= this.bottom) return;
    if (from < this.left) from = this.left;
    if (to > this.right) to = this.right;
    const { target } = this, at = this.zero + y * this.down;
    if (source + from >= 0 && source + to <= texture.length) for (let x = from; x < to; x++) target[at + x] = inks[texture[source + x]!]!;
    else for (let x = from; x < to; x++) target[at + x] = inks[texture[source + x] ?? 0]!;
  }
}

/** As far beyond the window a body is still drawn; what is further off is left out, ball by ball. */
const MARGIN = 128;

/**
 * The stage, as bodies are drawn into it: `load` says which picture (first row first, as large as the window), and
 * the drawing goes straight into it. (`mem` is that picture too, not the faithful version's kind of memory.)
 */
export class StagePicture extends Picture {
  constructor(private readonly wide: number, private readonly high: number, [deskW, deskH]: readonly number[] = [wide, high]) {
    super(deskW! + 2 * MARGIN, deskH! + 2 * MARGIN, 0, [MARGIN, MARGIN], false);
    this.right = wide; this.bottom = high; this.down = wide;
  }

  load(picture: Uint8Array): void { this.target = picture; }
  store(picture: Uint8Array): void { if (picture !== this.target) picture.set(this.target); }

  /** The same picture for what is not made of balls. */
  override canvas(): Canvas8 { return { W: this.wide, H: this.high, img: this.target }; }

  /** Remembers a part of the picture as it is now: what it gives back puts that there again. */
  keep([l, t, r, b]: readonly number[]): () => void {
    const { target, wide } = this, left = Math.max(l!, 0), right = Math.min(r!, wide), top = Math.max(t!, 0), rows: Uint8Array[] = [];
    if (left < right) for (let y = top; y < Math.min(b!, this.high); y++) rows.push(target.slice(y * wide + left, y * wide + right));
    return () => { for (const [i, row] of rows.entries()) this.target.set(row, (top + i) * wide + left); };
  }

  /** Has something drawn, and says what that changed. */
  override changesOf(draw: () => void): Patch | null {
    const { wide, high, target } = this, before = target.slice();
    draw();
    let left = wide, right = 0, top = high, bottom = 0;
    for (let y = 0, i = 0; y < high; y++) for (let x = 0; x < wide; x++, i++) if (before[i] !== target[i]) {
      if (x < left) left = x;
      if (x >= right) right = x + 1;
      if (y < top) top = y;
      bottom = y + 1;
    }
    if (left >= right) return null;
    const w = right - left, h = bottom - top, at = (i: number): number => (top + Math.floor(i / w)) * wide + left + i % w;
    return { x: left, y: top, w, h, pixels: Int16Array.from({ length: w * h }, (_, i) => (before[at(i)] === target[at(i)] ? -1 : target[at(i)]!)) };
  }
}
