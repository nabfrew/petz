// What the animation scripts ask about the frames of a body's movements (movements.ts).
import { cosT, normAngle, sinT } from '../math/petmath';
import type { BallzBody } from './ballz-body';
import type { BodyState } from './body-state';
import { placeOf } from './build';
import { wholeTurned } from './rounding';

export type Rect = [left: number, top: number, right: number, bottom: number];
export type Point = [x: number, y: number];

/** The frames of toys and mice have no turn worked out: they count as turned by this, which is a multiple of 256 and 14 more. */
const NOT_WORKED_OUT = 9998;

export class Frames {
  /** `fileOf`: the file of a group of movements, which is loaded already. */
  constructor(readonly xb: BallzBody, fileOf: (group: number) => ArrayBuffer) { xb.movements.fileOf = fileOf; }

  /** What a frame says about itself: 8, 16, 32, 64 for each paw that is in the air. */
  flags(frame: number): number { return this.xb.movements.frame(frame).flags; }

  /** By how much more the body is turned in frame a than in b. */
  checkAlignment(a: number, b: number): number { return this.xb.movements.turnBetween(a, b); }

  /** How far the body is turned in the frame itself. */
  turnOf(frame: number): number {
    const { facing } = this.xb.movements.frame(frame);
    return facing === undefined ? NOT_WORKED_OUT : facing ?? 0;
  }

  /** A ball's number, or that of the ball that stays in place when `ball` is none of the body. */
  glueBall(ball: number): number {
    const { numBallz, defaultGlueBall } = this.xb.L;
    return ball >= 0 && ball < numBallz ? ball : defaultGlueBall;
  }

  /** How far a ball in frame a is from where it is in frame b, when b is turned the way a is. */
  offset(a: number, b: number, ball: number): number[] {
    const { movements } = this.xb, [ax, ay, az] = placeOf(movements.frame(a).balls, ball), [bx, by, bz] = placeOf(movements.frame(b).balls, ball);
    const turn = normAngle(this.checkAlignment(a, b));
    if (!turn) return [ax - bx, ay - by, az - bz];
    const c = cosT(turn), s = sinT(turn);
    return [ax - wholeTurned(bz * s + c * bx), ay - by, az - wholeTurned(c * bz - s * bx)];
  }

  /** Where a ball is on the screen, for a body that fills `rect`. */
  ballPoint(s: BodyState, rect: Rect, ball: number): Point {
    const { balls, bbox } = this.xb.getCartesian(s);
    return [balls[ball]![0]! - bbox[0]! + rect[0], balls[ball]![1]! - bbox[1]! + rect[1]];
  }
}
