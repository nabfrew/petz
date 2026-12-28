// Clocks: they hang on walls and show the time of the player's computer. One has a cuckoo and a pendulum, the
// others strike when a minute begins.
import type { Canvas8, Filmstrip } from '@/sim/body/filmstrip';
import { tdiv } from '@/sim/math/petmath';
import type { Point, Rect } from '@/sim/mind/sprites';
import { Stuff } from '@/sim/mind/words';
import { setDirtyRect } from '../stage/dirty';
import { H, W } from '../stage/size';
import { toy, type ToyModule } from './describe';
import { middle, nearest, shifted } from './geometry';
import { QUARTER, across, down } from './heading';

import { Color, type Nature } from './nature';
import { Sound, playSoundIndex, type OwnSounds } from './sounds';
import { stateOf } from './state';
import type { ToyRun, ToySprite } from './types';
import { WallToy } from './wall-toy';

/** So many frames later in its strip is the face of each picture of the clock. */
const FACE = 14;
/** The colour of the hands, in the game's palette. */
const HAND = 0xf4;

/** The points of a straight line, one after the other. */
function lineFrom([x, y]: Point, [toX, toY]: Point): Point[] {
  const wide = Math.abs(toX - x) * 2, high = Math.abs(toY - y) * 2, stepX = toX >= x ? 1 : -1, stepY = toY >= y ? 1 : -1, points: Point[] = [[x, y]];
  const flat = wide > high;
  let rest = flat ? high - (wide >> 1) : wide - (high >> 1);
  while (flat ? x !== toX : y !== toY) {
    const aside = rest >= 0;
    if (flat || aside) x += stepX;
    if (!flat || aside) y += stepY;
    rest += (flat ? high : wide) - (aside ? (flat ? wide : high) : 0);
    points.push([x, y]);
  }
  return points;
}

/** A line that is drawn like a frame of a filmstrip. */
class Line {
  readonly left: number;
  readonly top: number;
  constructor(private readonly points: Point[]) {
    this.left = Math.min(...points.map(([x]) => x));
    this.top = Math.min(...points.map(([, y]) => y));
  }
  draw(to: Canvas8, _frame: number, left: number, top: number): void {
    for (const [x, y] of this.points) {
      const px = x - this.left + left, py = y - this.top + top;
      if (px >= 0 && px < to.W && py >= 0 && py < to.H) to.img[py * to.W + px] = HAND;
    }
  }
}

type Picture = [strip: Filmstrip | Line, frame: number, left: number, top: number, own?: boolean];
/** A hand that would reach out of the window is not drawn at all. */
function handTo(from: Point, to: Point): Picture[] {
  if ([from, to].some(([x, y]) => !(x >= 0 && x < W && y >= 0 && y < H))) return [];
  const line = new Line(lineFrom(from, to));
  return [[line, 0, line.left, line.top, true]];
}

interface Time { hour: number; minute: number; second: number }
/** Noon in a session that does not know the time. */
function timeOf(run: ToyRun): Time { const [hour = 12, minute = 0, second = 0] = run.clock?.() ?? []; return { hour, minute, second }; }

class Clock extends WallToy {
  private face: Rect = [0, 0, 0, 0];
  private struck = -1;

  override fixRects(_run: ToyRun, t: ToySprite, all: boolean): void {
    if (!t.vars.moved && !all) return;
    t.vars.moved = false;
    const strip = t.strip!, frame = Math.min(t.player!.cur, strip.commentIndex('HangingA')), whole = strip.bounds(frame);
    this.face = shifted(strip.bounds(frame + FACE), t.rect[0] - whole[0], t.rect[1] - whole[1]);
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    setDirtyRect(t, this.face);
    run.updateFilmstripAndRect(t);
    if (stateOf(t).holder === null) this.tick(run, t);
  }
  /** A frame in which nobody holds it. */
  protected tick(run: ToyRun, t: ToySprite): void {
    const { minute, second } = timeOf(run);
    if (second !== 0 || minute === this.struck) return;
    this.struck = minute;
    playSoundIndex(run, t, 3);
  }

  private hands(run: ToyRun): Picture[] {
    const { hour, minute } = timeOf(run), length = tdiv(this.face[2] - this.face[0], 8) + 1, centre = middle(this.face);
    /** turn: 1 for once around, from 12 on; long: how many times `length`. */
    const hand = (turn: number, long: number): Picture[] => {
      const angle = QUARTER - turn;
      return handTo(centre, [centre[0] + nearest(across(angle, length) * long), centre[1] - nearest(down(angle, length) * long)]);
    };
    const hours = (minute * (1 / 60) + hour) * Math.PI;
    return [...hand((minute * Math.PI + minute * Math.PI) * (1 / 60), 3), ...hand((hours + hours) * (1 / 12), 2)];
  }
  drawItems(run: ToyRun, t: ToySprite): Picture[] { return [[t.strip!, t.frame, t.rect[0], t.rect[1]], ...this.hands(run)]; }
}

/** Frames that the cuckoo is out for one call. */
const CALL = 13;

/** Calls once at every quarter, and at the full hour as often as it has struck. */
class CuckooClock extends Clock {
  /** Its pictures from this one on hang, and have a pendulum; the pendulum's own are `swings` ones from `swing` on. */
  private hangs = 0;
  private swing = 0;
  private swings = 0;
  private phase = 0;
  private pendulum: Rect = [0, 0, 0, 0];
  /** It has not called yet in this quarter. */
  private due = true;
  /** Frames that it goes on calling. */
  private calling = 0;

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    this.hangs = t.strip!.commentIndex('HangingA');
    this.swing = t.strip!.commentIndex('TimeA');
    this.swings = t.strip!.commentCount(this.swing);
    super.initExtra(run, t, first);
  }
  protected override tick(run: ToyRun, t: ToySprite): void {
    const film = t.player!, strip = t.strip!;
    if (this.calling > 0) {
      if (this.calling % CALL === 0) this.foley(run, t, Sound.calls, -1);
      this.calling--;
    }
    if (film.cur < this.hangs) return;
    this.phase = (this.phase + 1) % this.swings;
    if (this.phase === 0) playSoundIndex(run, t, 4);
    const whole = strip.bounds(film.cur);
    this.pendulum = shifted(strip.bounds(this.swing + this.phase), t.rect[0] - whole[0], t.rect[1] - whole[1]);
    setDirtyRect(t, this.pendulum);
    const { hour, minute } = timeOf(run), quarter = minute % 15 === 0;
    if (quarter && this.due) {
      const times = minute % 60 === 0 ? hour % 12 || 12 : 1;
      this.calling = times * CALL;
      for (let i = 0; i < times; i++) film.pushGroup('BirdA');
      film.pushGroup('HangingA');
    }
    this.due = !quarter;
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    super.runClicksDropped(run, t, dropped, resting);
    this.phase = 0;
  }
  override drawItems(run: ToyRun, t: ToySprite): Picture[] {
    const pictures = super.drawItems(run, t);
    if (t.player!.cur >= this.hangs) pictures.push([t.strip!, this.swing + this.phase, this.pendulum[0], this.pendulum[1], true]);
    return pictures;
  }
}

const CLOCK = 8;
const nature = (color: number): Nature => ({ kind: CLOCK, color, stuff: Stuff.wood, size: 100, weight: [90, 100], roughness: [28, 32], bouncy: [15, 25] });
const hungUp = (first: number): OwnSounds => ({ used: { own: [first, first + 2] } });

export const CLOCKS: Record<string, ToyModule> = {
  'Art Deco Clock': toy(Clock, { nature: nature(Color.brown), sounds: hungUp(0) }),
  'School Clock': toy(Clock, { nature: nature(Color.orange), sounds: hungUp(0) }),
  'Cuckoo Clock': toy(CuckooClock, { nature: nature(Color.brown), sounds: { ...hungUp(1), calls: { own: 0 } } }),
};
