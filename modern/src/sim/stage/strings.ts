// Two things that are drawn dot by dot: the string of the Yellow Cat Dancer, and the Yarn Ball's thread.
import type { Canvas8 } from '../body/filmstrip';
import { tdiv } from '../math/petmath';
import type { Point, Rect } from '../mind/sprites';
import { DESKTOP, MARGIN } from './size';

const int = Math.imul;

/** A quarter of an ellipse from `low` up to the height of `high`: the places of its dots, every fourth step one. */
export function curveDots(high: readonly number[], low: readonly number[]): Point[] {
  const [hx, hy] = high as [number, number], [lx, ly] = low as [number, number];
  const side = hx < lx ? -1 : 1, wide = Math.abs(hx - lx), tall = hy - ly, a = int(wide, wide), b = int(tall, tall), dots: Point[] = [];
  let x = 0, y = tall, steps = 0;
  const step = (): void => { if (++steps % 4 === 0) dots.push([lx + side * x, hy - 1 - y]); };
  // the flat part goes on in x, the steep one in y: `off` says when to take a step in the other direction as well
  let off = (tdiv(a, 4) - int(a, tall) + b) | 0;
  if ((tall - 0.5) * a > b) {
    let right = int(3, b), down = int(2 - 2 * tall, a), reached = b;
    do {
      if (off < 0) off += right;
      else { y--; off += (down + right) | 0; down = (down + 2 * a) | 0; }
      x++;
      reached = (reached + b) | 0;
      right = (right + 2 * b) | 0;
      step();
    } while (reached < (y - 0.5) * a);
  }
  off = (x + 0.5) * b * (x + 0.5) + int(int(y - 1, y - 1), a) - int(b, a);
  let right = int(2, int(x + 1, b)), down = int(3 - 2 * y, a);
  while (y > 0) {
    if (off < 0) { off += (down + right) | 0; right = (right + 2 * b) | 0; x++; } else off += down;
    y--;
    down = (down + 2 * a) | 0;
    step();
  }
  return dots;
}

function dot(to: Canvas8, x: number, y: number, colour: number): void {
  if (x >= 0 && x < to.W && y >= 0 && y < to.H) to.img[y * to.W + x] = colour;
}

export function drawCurve(to: Canvas8, high: readonly number[], low: readonly number[], colour: number): void {
  for (const [x, y] of curveDots(high, low)) for (const [dx, dy] of [[0, 0], [1, 0], [0, -1], [1, -1]] as const) dot(to, x + dx, y + dy, colour);
}

export interface Thread {
  /** The ball's place, and the way it has come since: how far it went each frame, the last one first. */
  readonly rect: Rect;
  readonly pts: readonly (readonly [number, number])[];
  /** To which side the first bend goes. */
  readonly phase: number;
  /** How long the thread is. */
  readonly cap: number;
  readonly colours: ArrayLike<number>;
  readonly clip: readonly number[];
}

/** OB-310: the original draws no thread as soon as what has to be drawn again reaches over the left or upper edge of the window. */
const isInWindow = (clip: readonly number[]): boolean => clip.every((n, i) => n >= 0 && n <= DESKTOP[i & 1]! + 2 * MARGIN);

export function drawThread(to: Canvas8, thread: Thread, clip: readonly number[], always: boolean): void {
  if (!always && !isInWindow(clip)) return;
  const [left, top, right, bottom] = thread.rect;
  let x = tdiv(right - left, 2), y = tdiv(bottom - top, 2), length = 0, n = 0;
  const next = (): number => n = (n * 32154 + 1) % 12345;              // (the same twists every time)
  for (const [i, [dx, dy]] of thread.pts.entries()) {
    length += Math.abs(dx) + Math.abs(dy);
    if (length >= thread.cap) break;
    const side = (thread.phase + i) & 1 ? 1 : -1, end = [x + dx, y + dy] as const;
    const bend = [tdiv(dx, 2) + x + side * tdiv(dy, 4), tdiv(dy, 2) + y - side * tdiv(dx, 4)] as const;
    for (const [tx, ty] of [bend, end]) {
      const sx = x >= tx ? -1 : 1, sy = y >= ty ? -1 : 1;
      while (x !== tx || y !== ty) {
        const inX = (tx - x) * sx;
        if (next() % ((ty - y) * sy + inX) < inX) x += sx; else y += sy;
        for (let k = 0; k < 4; k++) dot(to, left + x + k, top + y - 1, thread.colours[next() & 1]!);
      }
    }
  }
}
