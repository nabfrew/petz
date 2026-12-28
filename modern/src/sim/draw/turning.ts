// Turning points in whole numbers: angles are 256 to a full turn, sines are times 256.
import { cosT, sinT } from '../math/petmath';

export type Vector = [x: number, y: number, z: number];

/** How something on a ball is turned with it. */
export interface TurnedBall { rot: readonly number[]; /** It turns with the head. */ head: boolean }
/** The body's turn (rotation, tilt, roll, tilt after that) and the head's (rotation, tilt, cock). */
export interface BodyTurn { rot: readonly number[]; head: readonly number[] }

/** One axis at a time, in this order. Each time the fraction is lost, and `lost` more. */
function turn(v: Vector, rotation: number, roll: number, tilt: number, tiltAfter: number, lost: number): void {
  let [x, y, z] = v;
  const whole = (product: number): number => (product >> 8) - lost;
  if (rotation) { const c = cosT(rotation), s = sinT(rotation); [x, z] = [whole(z * s + x * c), whole(z * c - x * s)]; }
  if (roll) { const c = cosT(roll), s = sinT(roll); [x, y] = [whole(y * s + x * c), whole(y * c - x * s)]; }
  for (const a of [tilt, tiltAfter]) if (a) { const c = cosT(a), s = sinT(a); [y, z] = [whole(y * c + z * s), whole(z * c - y * s)]; }
  v[0] = x; v[1] = y; v[2] = z;
}

/** The head goes the other way round: cock, tilt, rotation. */
function turnHead(v: Vector, [rotation, tilt, cock]: readonly number[], lost: number): void {
  turn(v, 0, cock!, tilt!, 0, lost);
  turn(v, rotation!, 0, 0, 0, lost);
}

/**
 * Turns a point that is fixed to a ball the way the ball shows on the screen. In whole pixels every turn
 * rounds down, which puts spots a little up, to the left and nearer. `scale`, units to a pixel: finer
 * units lose hardly anything, but the spots are to be where they are in the game; so they lose what a turn
 * costs there on average (measured: with 3/8 of a pixel nothing is left of the difference).
 */
export function turnWithBall<V extends Vector>(v: V, ball: TurnedBall, body: BodyTurn, scale = 1): V {
  const lost = (3 * scale) >> 3;
  turn(v, ball.rot[1]!, ball.rot[2]!, ball.rot[0]!, 0, lost);
  if (ball.head) turnHead(v, body.head, lost);
  turn(v, body.rot[0]!, body.rot[2]!, body.rot[1]!, body.rot[3]!, lost);
  return v;
}
