// Rectangles and points in whole pixels, as the toys use them.
import { tdiv } from '@/sim/math/petmath';
import type { Point, Rect } from '@/sim/mind/sprites';

/** The whole pixel in the middle of two. */
export const half = (a: number, b: number): number => tdiv(a + b, 2);
export const middle = (r: Rect): Point => [half(r[0], r[2]), half(r[1], r[3])];
export const shifted = (r: Rect, dx: number, dy: number): Rect => [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
export const isEmpty = (r: Rect): boolean => r[0] === 0 && r[1] === 0 && r[2] === 0 && r[3] === 0;
export const same = (a: Rect, b: Rect): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
export const overlap = (a: Rect, b: Rect): boolean => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];
/** The smallest rectangle around both; an empty one does not count. */
export const around = (a: Rect, b: Rect): Rect =>
  (isEmpty(a) ? [...b] : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
/** The right and the bottom edge are no longer inside. */
export const contains = (r: Rect, [x, y]: Point): boolean => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
export const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), hi);
/** The nearest whole number; from the middle of two away from 0. */
export const nearest = (n: number): number => Math.sign(n) * Math.round(Math.abs(n)) + 0;
/** To a whole number, towards 0. */
export const whole = (n: number): number => Math.trunc(n) | 0;
