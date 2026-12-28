// A sprite's filmstrip as it plays: groups of frames wait in a row and are shown one at a time.
import type { Filmstrip } from '../body/filmstrip';
import type { Rect } from '../mind/sprites';
import { middle, shifted } from '../toys/geometry';
import type { FilmPlayer } from '../toys/types';

export class Film implements FilmPlayer {
  shown = false;
  cur = -1;
  /** The name of the group whose first frame was shown last. */
  comment = '';
  private readonly waiting: number[] = [];

  constructor(readonly strip: Filmstrip) {}

  empty(): boolean { return this.waiting.length === 0; }

  pushGroup(name: string): void {
    const first = this.strip.commentIndex(name);
    if (first >= 0) this.pushGroupIndex(first);
  }
  pushGroupIndex(first: number): void {
    const end = first + this.strip.commentCount(first);
    for (let frame = first; frame < end; frame++) this.waiting.push(frame);
    if (this.cur === -1) this.cur = first;
  }
  pushFrame(frame: number): void { this.waiting.push(frame); }

  reset(shown: boolean): void {
    this.waiting.length = 0;
    this.shown = !!shown;
  }
  jumpCut(frame: number): void {
    this.waiting.length = 0;
    this.cur = frame;
  }

  /** The next frame, if one waits: `rect`, where the last one was, becomes where this one is. */
  update(rect: Rect): boolean {
    const was = this.shown, next = this.waiting.shift();
    this.shown = true;
    if (next === undefined) return false;
    const now = this.strip.bounds(next);
    if (was) {
      const before = this.strip.bounds(this.cur), left = rect[0] + now[0] - before[0], top = rect[1] + now[1] - before[1];
      rect.splice(0, 4, left, top, left + now[2] - now[0], top + now[3] - now[1]);
    } else {
      const [x, y] = middle(rect), [cx, cy] = middle(now);
      rect.splice(0, 4, ...shifted(now, x - cx, y - cy));
    }
    this.cur = next;
    this.comment = this.strip.comment(next) || this.comment;
    return true;
  }
}
