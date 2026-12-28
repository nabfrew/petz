// How the rectangle a body is drawn in goes along as the body goes over from one state to the next.
import type { BallzBody } from './ballz-body';
import type { BodyState } from './body-state';
import type { Point, Rect } from './frames';

const same = (a: unknown, b: unknown): boolean => (Array.isArray(a) ? a.every((v, i) => v === (b as unknown[])[i]) : a === b);

/** The way it faces and the rectangle it fills follow from the rest. */
export function statesDiffer(a: BodyState, b: BodyState): boolean {
  for (const k in a) if (k !== 'heading' && k !== 'bounds' && !same(a[k as keyof BodyState], b[k as keyof BodyState])) return true;
  return false;
}

/** What a held body is cut off at (the brain's): it comes nearer and goes farther with the body. */
export interface Clip { clipOn?: boolean | number; clipTop: number; clipBottom: number; clipRect: readonly number[] }

/** The body's middle stays where it is, or its pivot; turning by itself moves nothing. */
export function moveFrameRect(xb: BallzBody, rect: Rect, next: BodyState, now: BodyState, clip: Clip | null = null): void {
  if (!statesDiffer(next, now)) return;
  if (next.pivot >= 0) { moveFrameRectBall(xb, rect, next, now, next.pivot, clip); return; }
  const { rot, tilt, roll, after_tilt } = now;
  xb.getCartesian(next);
  Object.assign(now, { rot: next.rot, tilt: next.tilt, roll: next.roll, after_tilt: next.after_tilt, after_tilt_fixed: true });
  xb.getCartesian(now);
  Object.assign(now, { rot, tilt, roll, after_tilt, after_tilt_fixed: false });
  const [l, t, r, b] = next.bounds as Rect, was = now.bounds!;
  rect[0] += l - was[0]!; rect[1] += t - was[1]!;
  rect[2] = rect[0] + r - l; rect[3] = rect[1] + b - t;
}

/** That ball stays where it is. */
export function moveFrameRectBall(xb: BallzBody, rect: Rect, next: BodyState, now: BodyState, ball: number, clip: Clip | null = null): void {
  if (!statesDiffer(next, now)) return;
  const place = (s: BodyState): { x: number; y: number; z: number } => {
    const { balls, bbox } = xb.getCartesian(s), [x, y, z] = balls[ball]!;
    return { x: x! - bbox[0]!, y: y! - bbox[1]!, z: z! };
  };
  const was = place(now), is = place(next), [l, t, r, b] = next.bounds as Rect;
  rect[0] += was.x - is.x; rect[1] += was.y - is.y;
  rect[2] = rect[0] + r - l; rect[3] = rect[1] + b - t;
  if (clip?.clipOn) clip.clipBottom += was.z - is.z;
}

/** Where a ball is on the screen, for a body that is drawn in `rect`. */
export function getBallPoint(xb: BallzBody, s: BodyState, rect: readonly number[], ball: number): Point {
  const { balls, bbox } = xb.getCartesian(s);
  return [balls[ball]![0]! - bbox[0]! + rect[0]!, balls[ball]![1]! - bbox[1]! + rect[1]!];
}
