// Directions: 0 is to the right, a quarter turn (PI / 2) down, from -PI to PI.
import * as sines from '../math/x87';
import type { Point } from '@/sim/mind/sprites';

export const QUARTER = Math.PI / 2;

export function wrapped(heading: number): number {
  while (heading > Math.PI) heading -= 2 * Math.PI;
  while (heading < -Math.PI) heading += 2 * Math.PI;
  return heading;
}

export const across = (heading: number, distance: number): number => sines.cosMul(heading, distance);
export const down = (heading: number, distance: number): number => sines.sinMul(heading, distance);
export const headingOf = (dx: number, dy: number): number => sines.atan2(dy, dx);
export const lengthOf = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);
export const isDown = (heading: number): boolean => heading >= 0 && heading <= Math.PI;
export const isUp = (heading: number): boolean => heading >= -Math.PI && heading <= 0;

/** The way from here to there: its heading, that as a step of one, and how far a stretched circle reaches that way. */
export function wayTo(dx: number, dy: number): { heading: number; step: Point; stretched(wide: number, high: number): Point } {
  // (the faithful version rounds the angle for the one and not for the other)
  const exact = dx === 0 && dy === 0 ? 0 : sines.fpatan(dy, dx), heading: number = sines.toDouble(exact), x = sines.fcos(exact), y = sines.fsin(heading);
  return { heading, step: [sines.toDouble(x), sines.toDouble(y)], stretched: (wide, high) => [sines.mul(x, wide), sines.mul(y, high)] };
}
