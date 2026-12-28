// What joins balls: limbs, necks and tails (bands from one ball to another), and whiskers.
import { isOn, type Fixes } from '@/core/fixes';
import { tdiv, xround } from '../math/petmath';
import { hasShades, shaded } from './colours';
import { ROUGHEST, WIDEST } from './outlines';
import type { Picture } from './picture';
import type { BodyBall, Limb } from './scene';
import type { Texture } from './textures';

/** A limb on the screen: between two points, each with the width there. */
export interface Band {
  x1: number; y1: number; w1: number;
  x2: number; y2: number; w2: number;
  colour: number;
  texture: Texture | null;
}

/** null: it is not drawn. `scale`: units to a game pixel, in which the balls' places and the band's are. */
export function bandOf(limb: Limb, start: BodyBall, end: BodyBall, scale: number): Band | null {
  for (const b of [start, end]) if (!b.active || b.omit || b.r <= 0) return null;
  if (start.x === end.x && start.y === end.y) return null;
  const width = (thick: number, r: number): number => tdiv(thick * Math.min(2 * r - scale, WIDEST * scale), 100);
  const w1 = width(limb.thick1, start.r), w2 = width(limb.thick2, end.r);
  if (w1 < scale && w2 < scale) return null;

  let colour = limb.color, texture: Texture | null = null;
  const by = tdiv(start.shade + end.shade, 2);
  if (colour >= 0 && !start.recoloured && !end.recoloured) colour = shaded(colour, by);
  else {
    // that of a ball: -1 the first one's
    const ball = colour === -1 ? start : end;
    colour = shaded(ball.color, by);
    if (hasShades(colour)) texture = ball.tex;
  }
  // (a ball's middle is the pixel before its place)
  return { x1: start.x - scale, y1: start.y - scale, w1: Math.max(w1, scale), x2: end.x - scale, y2: end.y - scale, w2: Math.max(w2, scale), colour, texture };
}

/**
 * The ragged edges of limbs, by row from the top, for each raggedness. The session has one set, which
 * grows with the tallest limb so far.
 */
export class LimbEdges {
  private tallest = 0;
  private readonly rows: number[][] = Array.from({ length: ROUGHEST + 1 }, () => []);

  /** The edge is moved by these, to the left (up to half of `rough`) or right. */
  of(rough: number, height: number, random: { int(n: number): number }): readonly number[] {
    if (this.tallest < height) this.tallest = Math.max(height, 2 * this.tallest);
    const rows = this.rows[rough]!;
    if (rough > 0 && rows.length < height) while (rows.length < this.tallest) rows.push(random.int(rough + 1) - (rough >> 1));
    return rows;
  }
}

/** Every pixel of the thinnest line, both ends included. */
function walk(x: number, y: number, toX: number, toY: number, visit: (x: number, y: number) => void): void {
  const dx = toX - x, dy = toY - y, wide = 2 * Math.abs(dx), high = 2 * Math.abs(dy), sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  visit(x, y);
  if (wide > high) {
    for (let d = high - (wide >> 1); x !== toX;) {
      if (d >= 0) { y += sy; d -= wide; }
      x += sx; d += high;
      visit(x, y);
    }
  } else {
    for (let d = wide - (high >> 1); y !== toY;) {
      if (d >= 0) { x += sx; d -= high; }
      y += sy; d += wide;
      visit(x, y);
    }
  }
}

/** Outlines of a limb. (Anything else: it is not drawn.) */
export const SideLines = { None: -1, InEachRow: 0, Lines: 1 } as const;

/** Draws a limb in the game's own size. */
export function drawBand(picture: Picture, band: Band, limb: Limb, edges: LimbEdges, random: { int(n: number): number }, fixes: Fixes): void {
  const { x1, y1, x2, y2, texture } = band, rough = Math.min(Math.max(limb.fuzz, 0), ROUGHEST), half = rough >> 1;
  const across = (w: number, along: number): number => xround(((w - 1) * along) / (2 * Math.sqrt((x1 - x2) ** 2 + (y2 - y1) ** 2)));
  const ax = across(band.w1, y2 - y1), ay = across(band.w1, x1 - x2), bx = across(band.w2, y2 - y1), by = across(band.w2, x1 - x2);
  const corners: [number, number][] = [[x1 - ax, y1 - ay], [x1 + ax, y1 + ay], [x2 + bx, y2 + by], [x2 - bx, y2 - by]];
  // The original moves corners that are too far off back into its picture, which bends the limb (OB-311)
  if (!isOn(fixes, 'OB-311')) {
    const { ox, oy, W, H } = picture;
    for (const c of corners) {
      c[0] = Math.min(Math.max(c[0], half - ox), half - rough + W - ox - 1);
      c[1] = Math.min(Math.max(c[1], -oy), H - oy - 1);
    }
  }
  const [a, b, c, d] = corners as [[number, number], [number, number], [number, number], [number, number]];
  const left = Math.min(a[0], b[0], c[0], d[0]), right = Math.max(a[0], b[0], c[0], d[0]);
  const top = Math.min(a[1], b[1], c[1], d[1]), height = Math.max(a[1], b[1], c[1], d[1]) - top + 1, width = right - left + rough + 1;
  if (left >= right && height <= 1) return;
  if (texture && (width > texture.w || height > texture.h)) return;          // (the original has no answer to this either)

  const from = new Int32Array(height).fill(0x7fff), to = new Int32Array(height).fill(-0x8000);
  const widen = (x: number, y: number): void => { const row = y - top; if (x < from[row]!) from[row] = x; if (x > to[row]!) to[row] = x; };
  for (const [p, q] of [[d, c], [c, b], [b, a], [a, d]] as const) walk(p[0], p[1], q[0], q[1], widen);
  const ragged = edges.of(rough, height, random);

  const { left: leftColour, right: rightColour, outline } = limb;
  const ink = picture.ink(band.colour), leftInk = leftColour >= 0 ? picture.ink(leftColour) : ink, rightInk = rightColour >= 0 ? picture.ink(rightColour) : ink;
  const inks = texture && texture.on(band.colour);
  // the texture's middle on the limb's
  const under = texture ? ((texture.h - height) >> 1) * texture.rowLength + ((texture.w - width) >> 1) - (left - half) : 0;
  const fill = (y: number, x: number, end: number): void => {
    if (texture) picture.textured(y, x, end, texture.pixels, under + (top + height - 1 - y) * texture.rowLength, inks!);
    else picture.row(y, x, end, ink);
  };
  if (outline !== SideLines.None && outline !== SideLines.InEachRow && outline !== SideLines.Lines) return;
  for (let row = 0; row < height; row++) {
    const y = top + row, moved = rough ? ragged[row]! : 0, x = from[row]! + moved, end = to[row]! + moved + 1;
    if (outline !== SideLines.InEachRow) fill(y, x, end);
    else if (end - x <= 2) picture.row(y, x, end, leftInk);
    else {
      picture.row(y, x, x + 1, leftInk);
      fill(y, x + 1, end - 1);
      picture.row(y, end - 1, end, rightInk);
    }
  }
  if (outline === SideLines.Lines) {
    walk(a[0], a[1], d[0], d[1], (x, y) => picture.dot(x, y, leftInk));
    walk(b[0], b[1], c[0], c[1], (x, y) => picture.dot(x, y, rightInk));
  }
}

/** In every sixth frame a whisker's tip is moved to the side a little. */
const TWITCH = 6;
export const twitches = (tick: number): boolean => tick % TWITCH === 0;

/** Where the tip goes then; `by`: 0 to 5. */
export function twitched(x1: number, y1: number, x2: number, y2: number, by: number): [x: number, y: number] {
  const dx = x1 - x2, dy = y2 - y1, twice = 2 * Math.sqrt(dx * dx + dy * dy);
  return [x2 + xround((dy * (by - 3)) / twice), y2 + xround((dx * (by - 3)) / twice)];
}

/** Draws a whisker in the game's own size, unless one of its ends is too far off. */
export function drawWhisker(picture: Picture, x1: number, y1: number, x2: number, y2: number, colour: number): void {
  if (picture.has(x1, y1) && picture.has(x2, y2)) walk(x1, y1, x2, y2, (x, y) => picture.dot(x, y, colour & 0xff));
}
