// Directions on the ground and distances, in whole numbers. A direction is 256 to the full turn: 0 towards the
// player, 64 to the left, -64 to the right, 128 or -128 away.
import { PORT_RULES, isOn, type Fixes } from '@/core/fixes';
import { atanAngle, cosT, normAngle, sinT, tdiv, xround } from '../math/petmath';
import type { Point } from './sprites';

export const distance = ([x, y]: Point, [x2, y2]: Point): number => xround(Math.sqrt((x2 - x) ** 2 + (y2 - y) ** 2));

/** The way from one place to another; 0 when they are the same. */
export const directionTo = ([x, y]: Point, [x2, y2]: Point): number => (x === x2 && y === y2 ? 0 : normAngle(atanAngle(y - y2, x - x2) + 64));

/** How far one has to turn from the one direction to the other, either way. */
export const turnBetween = (a: number, b: number): number => Math.abs(normAngle(a - b));

/**
 * The place so far from another in a direction. Beyond a half turn a direction goes on from the other side; to the
 * right of the back (below -128) the original gets the sign wrong and ends up on the left (OB-29).
 */
export function ahead([x, y]: Point, direction: number, far: number, fixes: Fixes = PORT_RULES): Point {
  const d = direction < -128 && !isOn(fixes, 'OB-29') ? -256 - direction : normAngle(direction);
  return [x - tdiv(sinT(d) * far, 256), y + tdiv(cosT(d) * far, 256)];
}

/** Where something will be in `frames`, when it goes on as it did from `before` to `now`. */
export const goingOn = ([x, y]: Point, [bx, by]: Point, frames: number): Point => [x + frames * (x - bx), y + frames * (y - by)];
