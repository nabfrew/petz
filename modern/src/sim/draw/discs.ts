// Balls, spots and irises on the screen: round shapes, plain or textured, with or without an outline.
//
// Lengths are in units, of which `scale` go to a game pixel. The game's own picture is drawn at scale 1,
// where everything is rounded to whole pixels as the original rounds it; the sharp picture (sharp.ts)
// works the same shapes out at a finer scale.
import { tdiv, xround } from '../math/petmath';
import { ROUGHEST, WIDEST, firstRow } from './outlines';
import type { Picture } from './picture';
import type { Texture } from './textures';

/** How far a texture is moved on something round, in 128ths of its size. */
export type Scroll = [x: number, y: number];

/** What a ball's outline looks like. From 2 on: a ring one pixel thinner than the number. */
export const Edge = { Shine: -3, Right: -2, None: -1, Left: 0, BothSides: 1 } as const;

export interface Disc {
  /** Its left and upper side, and how wide it is. */
  x: number;
  y: number;
  size: number;
  edge: number;
  colour: number;
  outline: number;
  /** How ragged it is, 0 to 7. */
  rough: number;
  texture: Texture | null;
  /** null: the texture stays in the middle. */
  scroll: Scroll | null;
}

/** The thickness of its ring. */
export const ringOf = (disc: Disc, scale = 1): number => Math.max(disc.edge - 1, 0) * scale;

/** Something round in the middle of a square of 2 r - 1 pixels, which is what a radius means here. */
export const around = (x: number, y: number, r: number, scale: number): Pick<Disc, 'x' | 'y' | 'size'> => ({ x: x - r, y: y - r, size: 2 * r - scale });

/** What is too wide is made smaller around the same middle. */
export function limitSize(disc: Disc, scale: number): void {
  disc.rough = Math.min(Math.max(disc.rough, 0), ROUGHEST);
  const most = (WIDEST - disc.rough) * scale;
  if (disc.size <= most) return;
  const middle = (from: number): number => tdiv(2 * from + disc.size + scale, 2) - tdiv(most + scale, 2);
  disc.x = middle(disc.x); disc.y = middle(disc.y);
  disc.size = most;
}

/** A shiny ball is this pile of smooth ones, each smaller and nearer to the upper left. */
export function shineOf(ball: Disc, scale: number): Disc[] {
  const smooth = (colour: number): Disc => ({ x, y, size: whole - scale, edge: Edge.None, colour, outline: -1, rough: 0, texture: null, scroll: null });
  let { x, y } = ball, whole = ball.size + scale;
  const move = (part: number): void => { const by = tdiv(whole, part); x -= by; y -= by; };
  const shrink = (part: number): void => { const by = tdiv(whole, part); x += by; y += by; whole -= 2 * by; };
  const pile = [smooth(0xf4)];
  move(10); shrink(5);
  for (const colour of [27, 20, 19, 17, 14, 12, 10]) { move(12); shrink(6); if (whole > scale) pile.push(smooth(colour)); }
  return pile;
}

/** Where a texture starts under something round. A scroll that has left the texture is brought back into it, and remembered so. */
function textureStart(texture: Texture, disc: Disc): number {
  const { w, h, tileW, tileH } = texture, size = disc.size + disc.rough, { scroll } = disc;
  let x = tdiv(w - size, 2), y = tdiv(h - size, 2);
  if (scroll && (scroll[0] || scroll[1])) {
    const x0 = x, y0 = y, movedX = x += tdiv(scroll[0] * size, 128), movedY = y += tdiv(scroll[1] * size, 128);
    while (x < 0) x += tileW;
    while (x + size > w) x -= tileW;
    while (y < 0) y += tileH;
    while (y + size > h) y -= tileH;
    if (x !== movedX || y !== movedY) { scroll[0] = tdiv((x - x0) << 7, size); scroll[1] = tdiv((y - y0) << 7, size); }
  }
  return texture.rowLength * y + x;
}

/** Draws one in the game's own size; with `within`, only what lies on that one and not on its ring. False: nothing was drawn. */
export function drawDisc(picture: Picture, disc: Disc, within: Disc | null = null): boolean {
  if (disc.size <= 0) return false;
  limitSize(disc, 1);
  const { x, y, size } = disc;
  if (!within && !picture.holds(x, y, x + size + 1, y + size + 1)) return false;
  if (disc.edge === Edge.Shine) for (const d of shineOf(disc, 1)) drawDisc(picture, d);
  else drawRows(picture, disc, within);
  return true;
}

function drawRows(picture: Picture, disc: Disc, within: Disc | null): void {
  const { x, y, size, edge, texture } = disc, { start: starts, length } = picture.outlines!, start = starts[disc.rough]!;
  const inside = within && ringOf(within);
  const first = within ? Math.max(y, within.y + inside!) : y;
  const last = within ? Math.min(y + size, within.y + within.size - inside!) - 1 : y + size - 1;
  if (first > last || (within && (x >= within.x + within.size + 1 - inside! || x + size + 1 <= within.x + inside!))) return;

  const ring = edge - 1, covered = within !== null && texture !== null;            // (a texture covers the ring of what lies on something else)
  const allRing = edge !== Edge.None && size <= 2 * ring && !covered, plain = edge === Edge.None || allRing || covered;
  const outline = edge === Edge.None || disc.outline < 0 && within ? picture.ink(disc.colour) : picture.ink(disc.outline);
  const ink = allRing ? outline : picture.ink(disc.colour);
  const pattern = allRing ? null : texture, inks = pattern ? pattern.on(disc.colour) : null, 
    // (beside an outline on the left alone the texture is a pixel off)
    under = pattern ? textureStart(pattern, disc) - (edge === Edge.Left ? 1 : 0) : 0;

  const rows = firstRow(size), withinRows = within ? firstRow(within.size) : 0, withinStart = within && starts[within.rough]!;
  const innerRows = plain || ring < 1 ? 0 : firstRow(size - 2 * ring);
  for (let py = last; py >= first; py--) {
    const fromBelow = y + size - 1 - py, row = rows + fromBelow, left = x + start[row]!, right = left + length[row]!;
    let from = left, to = right;
    if (within) {
      const other = withinRows + within.y + within.size - 1 - py, a = within.x + withinStart![other]!;
      from = Math.max(from, a + inside!); to = Math.min(to, a + length[other]! - inside!);
      if (from >= to) continue;
    }
    // what is left for the middle between the two parts of the outline
    let a = left, b = right;
    if (!plain) {
      if (ring >= 1) {
        if (fromBelow < ring || fromBelow >= size - ring) a = right;
        else {
          const inner = innerRows + fromBelow - ring, both = length[row]! - length[inner]!, wanted = start[inner]! - start[row]! + ring;
          a = left + (wanted < 1 ? 1 : Math.min(wanted, both));
          b = a + length[inner]!;
        }
      } else {
        if (edge !== Edge.Right) a = left + 1;
        if (edge !== Edge.Left) b = right - 1;
        // (a row of one pixel is all outline; the original makes it two on a textured ball)
        if (edge === Edge.BothSides && a > b) { b = a; if (texture) to = a + 1; }
      }
      if (from < a) picture.row(py, from, Math.min(a, to), outline);
      if (to > b) picture.row(py, Math.max(b, from), to, outline);
      if (from < a) from = a;
      if (to > b) to = b;
    }
    if (from >= to) continue;
    if (pattern) picture.textured(py, from, to, pattern.pixels, under + fromBelow * pattern.rowLength - x, inks!);
    else picture.row(py, from, to, ink);
  }
}

/**
 * An eyelid over a ball: its part beyond a line. `closed`: how far the line is from the ball's edge;
 * `angle`: where it comes from: 0 from below, 128 from above.
 */
export function drawLid(picture: Picture, ball: Disc, closed: number, angle: number, colour: number): void {
  const { x, y, size } = ball;
  if (closed < 1 || size < 1 || !picture.holds(x, y, x + size + 1, y + size + 1)) return;
  const { start: starts, length } = picture.outlines!, start = starts[0]!, rows = firstRow(size), ink = picture.ink(colour);
  const straight = Math.abs(angle) < 3 || closed >= size, upsideDown = Math.abs(angle) > 125;
  const radius = size * 0.5, a = (angle > 64 ? angle - 192 : angle + 64) * (2 * Math.PI) * (1 / 256), slope = -Math.tan(a), away = radius - closed;
  let edge = (away * Math.sin(a) - radius) * slope - away * Math.cos(a) + radius;
  for (let row = 0; row < size; row++, edge += slope) {
    const left = x + start[rows + row]!, right = left + length[rows + row]!, py = y + size - 1 - row;
    if (straight ? row < closed : upsideDown && row >= size - closed) picture.row(py, left, right, ink);
    if (straight || upsideDown) continue;
    const at = x + xround(edge);
    if (angle > 0) picture.row(py, Math.max(left, at), right, ink); else picture.row(py, left, Math.min(right, at), ink);
  }
}
