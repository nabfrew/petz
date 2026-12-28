// What moves in a scene that a player made: pictures that come and go when he clicks, and pictures that pass by.
import { draws } from '../context';
import type { PasserPlan, SwitchPlan } from '../files/scene-file';
import { tdiv, timeGetTime } from '../math/petmath';
import type { Point, Rect } from '../mind/sprites';
import { forget } from '../scene/deleting';
import type { Scene } from '../scene/scene';
import type { SceneSprite, SpriteCode } from '../scene/types';
import { clamp, middle, nearest, overlap, shifted } from '../toys/geometry';
import { across, down, headingOf } from '../toys/heading';
import { lengthOf } from './outlines';
import { PictureStrip } from './own-pictures';

/** How often something happens, in seconds: what the Editor's sliders stand for. */
export const RATES: readonly number[] = [1, 2, 5, 10, 20, 30, 40, 50, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 900, 1200, 1500, 1800];
/** How long a passer waits: not at all, or one of those. */
export const PAUSES: readonly number[] = [0, ...RATES];
export const percent = (n: number): number => clamp(n, 0, 100);
/** (The faithful version's draws here use all the bits of its numbers.) */
export const chance = (run: Scene, n: number): number => draws(run, 'own scene').int(n);

const BEHIND_THE_PASSERS = -90000, BEHIND_ALL_ELSE = -70000;
/** Between two pictures there are so many frames less one for every five of the speed. */
export const framesBetween = (speed: number): number => tdiv(100 - percent(speed), 5);

function place(s: SceneSprite, rect: Rect): void {
  s.rect = [...rect];
  s.xsDirty = s.xsWhole = true;
}
function moveMiddle(s: SceneSprite, [x, y]: Point): void {
  const [cx, cy] = middle(s.rect);
  place(s, shifted(s.rect, x - cx, y - cy));
}
const stripOf = (s: SceneSprite): PictureStrip => s.strip as unknown as PictureStrip;
/** The picture that is shown now, whole, with its middle there. */
function show(s: SceneSprite, [x, y]: Point): void {
  const strip = stripOf(s), bounds = strip.bounds(s.frame!), [cx, cy] = middle(bounds);
  strip.cutTo = null;
  place(s, shifted(bounds, x - cx, y - cy));
}
function takeOut(run: Scene, s: SceneSprite): void {
  run.xstage?.fixStage(s as never);
  run.areaRemove(s);
}
const newSprite = (run: Scene, id: string, strip: PictureStrip, frame: number, rect: Rect, z: number): SceneSprite =>
  run.prep({ id, strip: strip as never, frame, rect: [...rect] as Rect, z, flag: true, draw: null, zfix: null, zmode: null, stacked: false });

const PLAYS_ONCE = 2;

/** The picture of a switch. It is in the scene only while it is on. */
export class SwitchPicture implements SpriteCode {
  readonly s: SceneSprite;
  private readonly last: number;
  /** Forwards as it comes, backwards as it goes. */
  private step = 1;
  /** Frames since the picture before; below 0: it stands still. */
  private count = -1;

  constructor(run: Scene, number: number, private readonly plan: SwitchPlan, strip: PictureStrip, private readonly changed: (isOn: boolean) => void) {
    this.last = strip.length - 1;
    strip.cutTo = null;
    this.s = newSprite(run, `switch:${number}`, strip, this.last, plan.picture!.rect, BEHIND_THE_PASSERS);
    delete run.props[this.s.id];                            // (it is nowhere yet)
  }

  /** It was on when the scene was left: its last picture, but no larger than the place of its first until it is switched again. */
  restore(run: Scene): void {
    const [left, top, right, bottom] = this.plan.picture!.rect;
    this.s.frame = this.last;
    stripOf(this.s).cutTo = [right - left, bottom - top];
    this.comeIn(run);
  }
  toggle(run: Scene): void {
    if (run.inArea(this.s)) this.step = -1;
    else {
      this.step = 1;
      this.s.frame = -1;
      this.comeIn(run);
      place(this.s, this.plan.picture!.rect);
    }
    this.count = framesBetween(0) * 5;                      // (at once)
    this.animate(run);
  }
  private comeIn(run: Scene): void {
    run.beh[this.s.id] = this;
    run.props[this.s.id] = this.s;
    run.moveToArea(this.s);
    this.changed(true);
  }
  private goOut(run: Scene): void {
    if (!run.inArea(this.s)) return;
    takeOut(run, this.s);
    this.changed(false);
  }

  update(run: Scene): void { this.animate(run); }
  private animate(run: Scene): void {
    if (this.count < 0 || ++this.count < framesBetween(this.plan.picture!.speed)) return;
    const { s } = this;
    s.frame! += this.step;
    this.count = 0;
    if (s.frame! < 0) {
      this.count = -1;
      s.frame = 0;
      this.goOut(run);
    } else if (s.frame! > this.last) {
      this.count = -1;
      s.frame = this.last;
      if (this.plan.kind === PLAYS_ONCE) this.goOut(run);
    }
    show(s, middle(s.rect));
  }

  /** The scene is left. */
  end(run: Scene): void {
    if (run.inArea(this.s)) takeOut(run, this.s);
    delete run.beh[this.s.id];
    delete run.props[this.s.id];
  }
}

const Way = { there: 0, back: 1, byTurns: 2, any: 3 } as const;
/** A line whose ends are so close to each other is a round. */
const ROUND = 12;
/** So many steps outside of the picture are looked for at most: whoever drew that line drew it far away. */
const MOST_STEPS = 20_000;

/** A picture that goes along its line now and then. */
export class Passer {
  private direction: number;
  private s: SceneSprite | null = null;
  /** The piece of the line it is on, and how far. */
  private piece = 0;
  private far = 0;
  private leaves = false;
  private count = 0;
  private step = 1;
  /** When it last went, or could have. */
  private since: number;

  constructor(run: Scene, private readonly number: number, private readonly plan: PasserPlan, private readonly strip: PictureStrip | null) {
    this.direction = this.either(run);
    this.since = chance(run, 1000 * this.pause + 1) + timeGetTime(run);
  }

  private either(run: Scene): number { return chance(run, 2) ? -1 : 1; }
  /** In seconds. */
  private get pause(): number { return PAUSES[tdiv(PAUSES.length * percent(this.plan.pause), 101)]!; }
  private nextDirection(run: Scene, else_: number): number {
    switch (this.plan.way) {
      case Way.there: return 1;
      case Way.back: return -1;
      case Way.byTurns: return -this.direction;
      case Way.any: return this.either(run);
      default: return else_;
    }
  }

  private static atEdge({ playpen: [left, top, right, bottom] }: Scene, [x, y]: Point): boolean { return x === left || x === right || y === top || y === bottom; }
  /** So far along that piece of the line. */
  private spot([x, y]: Point, [x2, y2]: Point): Point {
    const heading = headingOf(x2 - x, y2 - y);
    return [Math.trunc(across(heading, this.far) + x) + 0, Math.trunc(down(heading, this.far) + y) + 0];
  }
  private pieceLength(i: number): number { const { points } = this.plan; return lengthOf(points[i]!, points[i + 1]!); }

  /** A line that begins at the edge: it comes in from outside. */
  private start(run: Scene): SceneSprite {
    const { points } = this.plan, last = points.length - 2;
    this.direction = this.nextDirection(run, this.direction);
    const s = this.s = newSprite(run, `path:${this.number}`, this.strip!, 0, this.strip!.bounds(0), BEHIND_ALL_ELSE), forwards = this.direction === 1, from = points[forwards ? 0 : last + 1]!;
    run.moveToArea(s);
    moveMiddle(s, from);
    this.piece = forwards ? 0 : last;
    this.far = forwards ? 0 : this.pieceLength(last);
    this.leaves = false;
    if (!Passer.atEdge(run, from)) return s;
    const [left, top, right, bottom] = s.rect, [l, t, r, b] = run.playpen;
    this.far -= nearest(Math.sqrt((left - right) ** 2 + (top - bottom) ** 2)) * this.direction;
    for (let i = 0; i < MOST_STEPS; i++) {
      this.far += this.direction;
      moveMiddle(s, this.spot(points[this.piece]!, points[this.piece + 1]!));
      if (overlap(s.rect, [l - 1, t - 1, r + 1, b + 1])) break;
    }
    return s;
  }

  frame(run: Scene): void {
    const { plan: { points, speed }, strip } = this, last = points.length - 2;
    if (this.s === null && (strip === null || last < 0 || this.since + 1000 * this.pause >= timeGetTime(run))) return;
    const s = this.s ?? this.start(run), a = points[this.piece]!, b = points[this.piece + 1]!, length = lengthOf(a, b), v = (percent(speed) + 1) * 0.02;
    this.far += v * v * 5 * this.direction;
    const at = this.spot(a, b);
    let done = false;
    if (this.direction > 0 && lengthOf(a, at) > length) {
      if (this.piece < last) { this.far -= length; this.piece++; }
      else if (Passer.atEdge(run, points[last + 1]!)) this.leaves = true;
      else done = true;
    }
    if (this.direction < 0 && lengthOf(points[this.piece + 1]!, at) > length) {
      if (this.piece > 0) this.far += this.pieceLength(--this.piece);
      else if (Passer.atEdge(run, points[0]!)) this.leaves = true;
      else done = true;
    }
    if (this.count++ >= framesBetween(this.plan.pace)) this.nextPicture(s, at);
    const [x, y] = middle(s.rect);
    if (x !== at[0] || y !== at[1]) moveMiddle(s, at);
    if (!done && !(this.leaves && !overlap(run.playpen, s.rect))) return;
    this.leaves = false;
    if (this.pause === 0 && lengthOf(points[0]!, points[last + 1]!) <= ROUND) this.goRound(run, last);
    else {
      this.end(run);
      this.since = timeGetTime(run);
    }
  }

  private nextPicture(s: SceneSprite, at: Point): void {
    const n = this.strip!.length;
    this.count = 0;
    let next = s.frame! + this.step;
    if (this.step > 0 && next >= n) {
      if (this.plan.backAndForth) { this.step = -1; next = n - 2; } else next = 0;
    }
    if (this.step < 0 && next < 0) { this.step = 1; next = 1; }
    s.frame = clamp(next, 0, n - 1);
    show(s, at);
  }

  private goRound(run: Scene, last: number): void {
    const direction = this.nextDirection(run, 0);
    if (direction !== this.direction) this.direction = direction;
    else if (direction === 1) { this.far -= this.pieceLength(this.piece); this.piece = 0; }
    else { this.piece = last; this.far += this.pieceLength(last); }
  }

  end(run: Scene): void {
    const { s } = this;
    this.s = null;
    if (s === null) return;
    takeOut(run, s);
    delete run.props[s.id];
    forget(run, s);
  }
}
