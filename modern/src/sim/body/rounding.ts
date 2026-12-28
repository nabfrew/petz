// The game has places in whole pixels, angles in whole 256ths of a turn, sizes in whole percents. Every
// place where the animation code turns a finer number into one of those comes through here, so that a
// drawing sharper than the game's can find them all and ask for the
// number before. The simulation goes on with the whole one.
import { tdiv, xround } from '../math/petmath';

/** What a fudger moved: an angle, a size, or how far a thrown body flies in a step. */
export const wholeStep = (x: number): number => xround(x);

/** Of a distance covered evenly over some steps, what is reached by now; the last step ends short of it if it does not come out even. */
export const wholeSoFar = (x: number): number => Math.trunc(x);

/** Part of a whole: how far a blend is, the middle of a rectangle, an angle as a share of a distance. */
export const wholeShare = (a: number, b: number): number => tdiv(a, b);

/** A place that was scaled or turned, both of which are reckoned in 256ths. Always down, not to the nearest. */
export const whole256ths = (x: number): number => x >> 8;

/**
 * A ball's radius: its size is how wide it is, at a scale in 256ths. Down as well; but `visible`, which breeds can turn
 * off, sees to it that a ball that has a size at all can be seen.
 */
export function wholeRadius(scale: number, size: number, visible: boolean): number {
  const r = (scale * size) >> 9;
  return visible && r <= 0 && size > 0 ? 1 : r;
}
/** The number before that: at least the radius above, and less than 1 more. */
export function fineRadius(scale: number, size: number, visible: boolean): number {
  const r = (scale * size) / 512;
  return visible && size > 0 ? Math.max(r, 1) : Math.max(r, 0);
}

/** A ball's place, turned by an angle whose sine and cosine come times 256. */
export const wholeTurned = (x: number): number => ((x >> 8) + 0x8000 & 0xffff) - 0x8000;
