// The lines the player drew in a scene of his own (files/scene-file.ts), and what they enclose.
import type { Point, Rect } from '../mind/sprites';
import { tdiv } from '../math/petmath';
import { nearest } from '../toys/geometry';

/** So far a line can be from what is drawn of it. */
const AROUND = 9, LESS = 8;

/** All of it, with some room around. (A point at 0, 0 counts as none.) */
export function boundsOf(points: readonly Point[]): Rect {
  const all = points.filter(([x, y]) => x || y);
  if (!all.length) all.push([0, 0]);
  let [left, top] = all[0]!, right = left, bottom = top;
  for (const [x, y] of all) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  return [left - AROUND, top - AROUND, right + AROUND, bottom + AROUND];
}

/** Of a ledge or a mouse hole: at least one pixel. */
export function innerRect(points: readonly Point[]): Rect {
  const [l, t, r, b] = boundsOf(points), left = l + LESS, top = t + LESS;
  return [left, top, Math.max(r - LESS, left + 1), Math.max(b - LESS, top + 1)];
}

/** Is that place within the line? `closed`: also where the last point is not the first one again (OB-292). */
export function isInside(points: readonly Point[], x: number, y: number, closed: boolean): boolean {
  let right = 0, left = 0;
  const n = points.length;
  for (let i = closed && n > 2 ? 0 : 1; i < n; i++) {
    const [x1, y1] = points[(i + n - 1) % n]!, [x2, y2] = points[i]!;
    if (y1 > y === y2 > y) continue;
    const cross = tdiv((x2 - x1) * (y - y1), y2 - y1) + x1;
    if ((x1 > x && x2 > x) || ((x1 > x || x2 > x) && cross > x)) right++;
    if ((x1 < x && x2 < x) || ((x1 < x || x2 < x) && cross < x)) left++;
  }
  return right % 2 === 1 || left % 2 === 1;
}

/** Where the Editor has a new horizon. */
const USUAL = 256;

/**
 * How far down the floor reaches, for every eighth column of a screen `wide` pixels. `everywhere`: what is beside the line is as
 * high as its end, and a line drawn from the right to the left counts too (OB-293); else there is nothing but a 0.
 */
export function horizonOf(points: readonly Point[], wide: number, everywhere: boolean): number[] {
  const heights = new Array<number | undefined>(wide);
  for (let i = 1; i < points.length; i++) {
    let [x1, y1] = points[i - 1]!, [x2, y2] = points[i]!;
    if (everywhere && x2 < x1) [x1, y1, x2, y2] = [x2, y2, x1, y1];
    for (let x = Math.max(0, x1); x < x2 && x < wide; x++) heights[x] = tdiv((y2 - y1) * (x - x1), x2 - x1) + y1;
  }
  if (everywhere) {
    let last = heights.find((h) => h !== undefined) ?? points[0]?.[1] ?? USUAL;
    for (let x = 0; x < wide; x++) last = heights[x] ??= last;
  }
  return Array.from({ length: wide >> 3 }, (_, i) => heights[8 * i] ?? 0);
}

export const lengthOf = ([x1, y1]: Point, [x2, y2]: Point): number => nearest(Math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2));
