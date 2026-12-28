// How a ball is turned, when it rolls whichever way it likes: a matrix, which is turned a little further with every step.
import { xround } from '@/sim/math/petmath';

type Row = readonly [number, number, number];
export type Rotation = readonly [Row, Row, Row];
export const UPRIGHT: Rotation = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

const NEAR_ZERO = 0.0001;
const by = (make: (row: number, column: number) => number): Rotation => [0, 1, 2].map((i) => [0, 1, 2].map((j) => make(i, j))) as unknown as Rotation;
export const times = (a: Rotation, b: Rotation): Rotation => by((i, j) => a[i as 0]![0] * b[0][j as 0]! + a[i as 0]![1] * b[1][j as 0]! + a[i as 0]![2] * b[2][j as 0]!);

/** A turn by an angle about an axis (of length 1). */
export function about([x, y, z]: Row, angle: number): Rotation {
  if (Math.abs(angle) < NEAR_ZERO) return UPRIGHT;
  const s = Math.sin(angle), c = Math.cos(angle), t = 1 - c;
  return [[c + x * x * t, s * z + y * x * t, z * x * t - s * y], [y * x * t - s * z, c + y * y * t, s * x + y * z * t], [s * y + z * x * t, y * z * t - s * x, c + z * z * t]];
}

/** Takes out what many small turns have added up to: the matrix is to turn, not to stretch. */
export function straightened(m: Rotation): Rotation {
  const one = (i: number, j: number): number => (i === j ? 1 : 0), off = times(by((i, j) => m[j as 0]![i as 0]!), m);
  return times(m, by((i, j) => one(i, j) - 0.5 * (off[i as 0]![j as 0]! - one(i, j))));
}

/** As the three angles a body is turned by, 256 to a full turn. */
export function anglesOf(m: Rotation): [tilt: number, turn: number, roll: number] {
  const flat = Math.sqrt(m[0][0] * m[0][0] + m[0][2] * m[0][2]), upright = flat > NEAR_ZERO;
  const tilt = upright ? Math.atan2(m[2][1], m[1][1]) : Math.atan2(-m[1][2], m[2][2]), turn = upright ? Math.atan2(m[0][2], m[0][0]) : 0;
  const angle = (radians: number): number => { const n = xround(radians * (128 / Math.PI)); return n > 127 ? -128 : n; };
  return [angle(-tilt), angle(turn), angle(-Math.atan2(-m[0][1], flat))];
}
