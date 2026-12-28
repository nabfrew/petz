// How the game's picture sits in the space there is: 1024 x 768, but in the screen saver and on the Desktop as wide as that is.

export const GAME_W = 1024, GAME_H = 768;
export type Size = readonly [w: number, h: number];
const GAME: Size = [GAME_W, GAME_H];

/** The game's pixels along the shorter side of a whole screen, there and on a small one, where Petz would be too little; and the most along the longer. */
const SHORT = 768, SHORT_ON_SMALL = 600, SMALL = 600, LONGEST = 2048;
/** How large the game is when it has this whole screen (CSS pixels). */
export function wholeSize(w: number, h: number): Size {
  const small = Math.max(1, Math.min(w, h)), side = small < SMALL ? SHORT_ON_SMALL : SHORT, other = Math.round(Math.min(LONGEST, side * Math.max(w, h) / small));
  return w >= h ? [other, side] : [side, other];
}

export interface View {
  /** The canvas's size on the page, CSS pixels. */
  cssW: number; cssH: number;
  /** ... and in the screen's own pixels. */
  w: number; h: number;
}

/**
 * A picture that is `width` pixels wide is first enlarged this many whole times with hard edges, then brought to its size
 * smoothly: every pixel comes out the same size and sharp at any scale.
 */
export const enlargement = (v: View, width: number): number => Math.max(1, Math.ceil(v.w / width - 1e-6));

/**
 * How smoothly it is brought to its size. Down to two fifths it looks the same with the plain kind, which takes in (nearly) every
 * pixel; the good one costs several times as much where the processor does it, more than the game itself.
 */
export const smoothing = (v: View, width: number): ImageSmoothingQuality => (width <= 2.5 * v.w ? 'low' : 'high');

/** The largest picture of that size's shape in `boxW` x `boxH` CSS pixels, on a screen with `dpr` pixels to each. `fills`: the shape is the box's, but for a rounding. */
export function fitView(boxW: number, boxH: number, dpr: number, [gameW, gameH]: Size = GAME, fills = false): View {
  const scale = Math.max(1 / gameW, Math.min(boxW * dpr / gameW, boxH * dpr / gameH));
  let w = Math.max(1, Math.floor(gameW * scale + 1e-6)), h = Math.max(1, Math.floor(gameH * scale + 1e-6));
  if (fills && Math.abs(boxW / boxH / (gameW / gameH) - 1) < 0.01) { w = Math.max(1, Math.round(boxW * dpr)); h = Math.max(1, Math.round(boxH * dpr)); }
  return { cssW: w / dpr, cssH: h / dpr, w, h };
}

/** How much the picture may be magnified by hand. */
export const MAX_ZOOM = 3;
/** What is looked at: the magnification (1: the whole picture), and the picture's point in the middle, 0..1. */
export interface Look { zoom: number; x: number; y: number }

/** Where the magnified picture is in its box, CSS pixels; the look is corrected so that no more of the box is empty than need be. */
export function placePicture(v: View, boxW: number, boxH: number, look: Look): Box & { look: Look } {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, look.zoom)), width = v.cssW * zoom, height = v.cssH * zoom;
  const side = (size: number, box: number, at: number): number => (size <= box ? (box - size) / 2 : Math.min(0, Math.max(box - size, box / 2 - at * size)));
  const left = side(width, boxW, look.x), top = side(height, boxH, look.y);
  return { left, top, width, height, look: { zoom, x: (boxW / 2 - left) / width, y: (boxH / 2 - top) / height } };
}

/** The look after two fingers went from `a`, `b` to `c`, `d` (in the box): what was under them still is. */
export function pinch(box: Box & { look: Look }, boxW: number, boxH: number, [a, b, c, d]: readonly (readonly [number, number])[]): Look {
  const far = (p: readonly number[], q: readonly number[]): number => Math.max(1, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!));
  const zoom = Math.max(1, Math.min(MAX_ZOOM, box.look.zoom * far(c!, d!) / far(a!, b!))), grown = zoom / box.look.zoom;
  const middle = (p: readonly number[], q: readonly number[], i: number): number => (p[i]! + q[i]!) / 2;
  const at = (i: number, from: number, size: number, full: number): number => (full / 2 - middle(c!, d!, i) + (middle(a!, b!, i) - from) * grown) / (size * grown);
  return { zoom, x: at(0, box.left, box.width, boxW), y: at(1, box.top, box.height, boxH) };
}

/** The magnification of the button: as high as the box when that is worth it, else twice. */
export function buttonZoom(v: View, boxH: number): number {
  const fill = Math.min(MAX_ZOOM, boxH / v.cssH);
  return fill >= 1.4 ? fill : 2;
}

/** With less height than this a dialog scrolls as a whole, its title and buttons too. */
const LOW = 260;
/** How much of a page of that height the keyboard on the screen (or the browser's bars) covers above and below what is `seen`; nothing when the player magnifies the page. */
export function covered(pageH: number, seen: { offsetTop: number; height: number; scale: number }): { top: number; bottom: number; low: boolean } {
  if (seen.scale > 1.01) return { top: 0, bottom: 0, low: false };
  const top = Math.max(0, Math.round(seen.offsetTop)), bottom = Math.max(0, Math.round(pageH - seen.offsetTop - seen.height));
  return { top, bottom, low: pageH - top - bottom < LOW };
}

export interface Box { left: number; top: number; width: number; height: number }

/** A point of the page in the game's pixels; outside the picture it goes on beyond its edges. */
export function toGame(x: number, y: number, box: Box, [w, h]: Size = GAME): [number, number] {
  return [Math.floor((x - box.left) * w / box.width), Math.floor((y - box.top) * h / box.height)];
}

/** ... and back. */
export function toPage(x: number, y: number, box: Box, [w, h]: Size = GAME): [number, number] {
  return [box.left + x * box.width / w, box.top + y * box.height / h];
}
