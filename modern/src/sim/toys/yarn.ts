// The ball of yarn: a ball that leaves its thread behind.
import type { Point, Rect } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Kind, Stuff } from '@/sim/mind/words';
import type { Filmstrip } from '@/sim/body/filmstrip';
import { setDirty, setDirtyRect } from '../stage/dirty';
import type { Thread } from '../stage/strings';
import { Ball } from './ball';
import { toy, type ToyModule } from './describe';
import { middle } from './geometry';
import { Color } from './nature';
import { stateOf } from './state';
import type { ToyRun, ToySprite } from './types';

/** How many frames' way the thread lies along, and how long it is at most. */
const STEPS = 10, LONGEST = 300;
const COLOURS = [0x50, 0x59];
/** What a bend of the thread reaches beyond its points. */
const MARGIN = 14;
const lying = (): Point[] => Array.from({ length: STEPS }, (): Point => [0, 0]);

class YarnBall extends Ball {
  /** The way it has come, frame by frame, the last one first. */
  private way = lying();
  /** The thread's bends change sides with every frame. */
  private phase = 0;
  private reach: Rect | null = null;

  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    const [x, y] = middle(t.rect), [last] = stateOf(t).trail, from = last ? middle(last) : [x, y];
    this.way = [[from[0]! - x, from[1]! - y], ...this.way.slice(0, STEPS - 1)];
    this.phase = 1 - this.phase;
    const points = this.points([x, y]), xs = points.map(([px]) => px), ys = points.map(([, py]) => py), [left, top, right, bottom] = t.rect;
    this.reach = [Math.min(left, ...xs) - MARGIN, Math.min(top, ...ys) - MARGIN, Math.max(right, ...xs) + MARGIN, Math.max(bottom, ...ys) + MARGIN];
    setDirtyRect(t, this.reach, false);
    const end = points.at(-1);
    if (end && (end[0] !== x || end[1] !== y)) setDirty(t);
  }
  /** Of the thread: for each step its bend and its end. */
  private points([x, y]: Point): Point[] {
    const points: Point[] = [];
    let long = 0;
    for (const [i, [dx, dy]] of this.way.entries()) {
      long += Math.abs(dx) + Math.abs(dy);
      if (long >= LONGEST) break;
      const side = (this.phase + i) & 1 ? 1 : -1, bend: Point = [tdiv(dx, 2) + x + side * tdiv(dy, 4), tdiv(dy, 2) + y - side * tdiv(dx, 4)];
      x += dx;
      y += dy;
      points.push(bend, [x, y]);
    }
    return points;
  }

  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    super.remInHostExtra(run, t, grabbed, resting);
    this.way = lying();
  }

  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    const ball: [Filmstrip, number, number, number] = [t.strip!, t.frame, t.rect[0], t.rect[1]];
    if (!run.inArea(t)) return [ball];
    const thread: Thread = { rect: [...t.rect], pts: this.way, phase: this.phase, cap: LONGEST, colours: COLOURS, clip: this.reach ?? t.rect };
    return [['thread', thread, 0, 0], ball];
  }
}

export const YARN: Record<string, ToyModule> = {
  'Yarn Ball': toy(YarnBall, { nature: { kind: Kind.ball, color: Color.red, stuff: Stuff.cloth, size: [35, 45], weight: [35, 45], roughness: [3, 7], treat: [45, 55], chewy: [75, 85], soft: [35, 45],
    cuddly: [90, 100], throwable: [90, 100], bouncy: [75, 85], rolls: [35, 45], rideable: [50, 60] } }),
};
