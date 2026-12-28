// Being somewhere at a certain time. A pet that is to take a toy, or jump through a door, asks for one of
// its balls to be at a point on the screen by the end of what it plays. Where that ball would come out by itself
// is found by playing the frames ahead and putting everything back; the difference is then spread over them.
// And the opposite, when the player lets go of a body: it flies on the way the hand moved.
import { fixesOf } from '../context';
import { isOn } from '@/core/fixes';
import { CURSOR } from './env';
import type { Point, Rect } from './frames';
import { Channel } from './fudgers';
import { wholeShare, wholeSoFar } from './rounding';
import type { ScriptPlayer } from './script-player';
import { Word } from './script-words';

/** A ball of the body is to be at a point (MIDDLE: the middle of the body); or only some fudgers are to get somewhere. */
export type AlignGoal = { ball: number; at: Point } | 'fudgers';
const MIDDLE = -11;

/** The way that is spread over the frames: how much each step adds, how much that is so far, the steps left. */
export interface AlignMove { step: Point; moved: Point; left: number }

/** The original kept these as 32 bit numbers. That can make the last step a pixel short. */
const f32 = Math.fround;

export function startAlign(body: ScriptPlayer, goal: AlignGoal): void {
  const frames = body.cur.framesUntil(Word.AlignStop, Word.ActionDone, Word.ActionStart).length;
  if (frames === 0) return;
  for (const f of body.fudge.fudgers) f.alignOverStepsGo(frames);
  // (inside a trial there is no need: whatever moves now is put back)
  if (goal === 'fudgers' || body.env.envSaved) return;

  const putBack = body.remember(isOn(fixesOf(body.rng), 'OB-06')), events = body.events.length;
  body.env.envSaved = 1;
  for (let i = 0; i < frames; i++) body.popScript();
  const there = pointOf(body, goal.ball);
  putBack();
  body.env.envSaved = 0;
  body.events.length = events;
  const [dx, dy] = [goal.at[0] - there[0], goal.at[1] - there[1]];
  body.alignMove = { step: [f32(dx / frames), f32(dy / frames)], moved: [0, 0], left: frames };
}

function pointOf(body: ScriptPlayer, ball: number): Point {
  const rect = body.sprite?.getDrawRect() ?? [0, 0, 0, 0];
  if (ball >= 0) return body.fd.ballPoint(body.nbs, rect, ball);
  return ball === MIDDLE ? middle(rect) : [0, 0];
}

export const middle = ([left, top, right, bottom]: Rect): Point => [wholeShare(left + right, 2), wholeShare(top + bottom, 2)];

/** A step of the way: moves `rect`. */
export function processAlign(body: ScriptPlayer, rect: Rect | null): void {
  const { alignMove: move } = body;
  if (!move) return;
  const [dx, dy] = ([0, 1] as const).map((i) => {
    const before = wholeSoFar(move.moved[i]), now = move.moved[i] + move.step[i];
    move.moved[i] = f32(now);
    return wholeSoFar(now - before);
  }) as Point;
  if (rect) moveRect(rect, dx, dy);
  if (--move.left <= 0) body.alignMove = null;
}

export function moveRect(rect: Rect, dx: number, dy: number): void {
  rect[0] += dx; rect[1] += dy; rect[2] += dx; rect[3] += dy;
}

/** How much of the hand's last movement, and of the one before that, goes into a throw. */
const LAST = 0.4, BEFORE = 0.1, FASTEST = 125;
/** How much further down a thrown body goes each step. */
const FALL = 20;

/** The speed of a throw. `hand`: where the hand was, the last place first. */
export function throwVelocity(hand: readonly (readonly number[])[]): Point {
  const speed = (i: number): number => {
    const [a, b, c] = hand.map((p) => p[i]!) as [number, number, number];
    const v = wholeSoFar((a - b) * LAST) + wholeSoFar((b - c) * BEFORE);
    return Math.min(Math.max(v, -FASTEST), FASTEST) + 0;
  };
  return [speed(0), speed(1)];
}

/** The hand lets go. The body gets upright and is off, for as long as the action lasts. */
export function startThrow(body: ScriptPlayer): void {
  body.swing = null;
  const { fudge } = body, frames = body.cur.framesUntil(Word.ActionDone).length - 1;
  const { fudgers } = fudge, upright = [fudgers[Channel.Tilt]!, fudgers[Channel.Roll]!];
  if (frames < 1) {
    for (const f of upright) f.reset();
    return;
  }
  for (const f of upright) {
    f.setupAlign(0);
    f.alignOverStepsGo(frames);
  }
  const hand = fudge.pet.run?.mouseHist, here = fudge.pointOf(CURSOR), [vx, vy] = throwVelocity(hand?.length ? hand : [here, here, here]);
  const [x, y] = [fudgers[Channel.MoveX]!, fudgers[Channel.MoveY]!];
  x.setDriftTarget(0);
  y.setDriftTarget(FALL);
  x.decayToTarget(vx, body.heft);
  y.decayToTarget(vy, body.heft);
}

