// What flies by itself when it is thrown hard: here the flying disks, the boomerang and the plane in boomerang.ts and
// plane.ts. A disk leaves the screen, comes back from there, passes by, more often the harder it was thrown, and lands
// in the end.
import { Event, Kind, Stuff } from '@/sim/mind/words';
import { CURSOR, type Point } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { toy, type ToyModule } from './describe';
import { clamp, middle, overlap } from './geometry';
import { distance, toyRunClicksDropped } from './hand';
import { QUARTER } from './heading';
import { glide, moveTo } from './moving';
import { Color } from './nature';
import { horizonAt } from './place';
import { Sound, diceOf } from './sounds';
import { stateOf } from './state';
import { THROWN, Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** The faster the more often it is still to pass by. */
const SPEED = { atLeast: 20, perPass: 2 };
/** Frames that it stays away. */
const AWAY = 14;
/** How many pixels a frame it rises or sinks at most. */
const DRIFT = 5;

/** From 1 to 8: one more for so many pixels that the hand has moved farther. */
const FARTHER = 25, HARDEST = 8;

export abstract class Flier extends Toy {
  protected abstract fly(run: ToyRun, t: ToySprite): void;
  /** It is thrown (`force`: 1 to 8). */
  protected abstract launch(run: ToyRun, t: ToySprite, force: number): void;
  /** In flight it goes where it likes, and nothing pulls it down. */
  protected setFlying(t: ToySprite, on: boolean): void { const s = stateOf(t); s.clipable = s.physical = !on; }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (!this.getPhysical(run, t)) this.fly(run, t);
    run.updateFilmstripAndRect(t);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (!(stateOf(t).speed >= THROWN)) {
      toyRunClicksDropped(run, this, t, dropped, resting);
      this.setFlying(t, false);
      return;
    }
    this.setFlying(t, true);
    this.launch(run, t, Math.min(tdiv(Math.trunc(distance(run as never) - THROWN), FARTHER) + 1, HARDEST));
    run.event(t, 'petEventFrom', Event.thrown, stateOf(t).lastHolder);
  }
}

class FlyingDisk extends Flier {
  /** How many times it is still to cross the screen; 0: it is about to land. */
  private passes = 0;
  private landing = false;
  /** Down, in pixels per frame; it goes up and down a little. */
  private sinking = 0;
  /** Frames until it is on its way again. */
  private away = 0;
  /** Frames it has flown since it came in, and when it lands, those that are left. */
  private flown = 0;
  /** It has only just come in. */
  private fresh = true;
  /** How it spins. */
  private spin = '';

  protected fly(run: ToyRun, t: ToySprite): void {
    if (this.away > 0) { this.away--; return; }
    const dice = diceOf(run, t, 'flight'), s = stateOf(t), film = t.player!;
    this.flown = Math.max(this.flown + (this.landing ? -1 : 1), 0);
    s.speed = this.passes * SPEED.perPass + SPEED.atLeast;
    glide(t, s.speed, s.heading);
    this.sinking = clamp(dice.int(3) + this.sinking - 1, this.landing ? 0 : -DRIFT, DRIFT);
    const [x, y] = middle(t.rect), height = y + this.sinking;
    moveTo(t, [x, height]);
    if (film.empty()) {
      if (this.landing && this.flown === 0) this.land(run, t);
      else film.pushGroup(this.spin);
    }
    if (this.fresh) {
      this.fresh = false;
      this.foley(run, t, Sound.flies, -1);
      run.event(t, 'petEventFrom', Event.thrown, CURSOR);
    }
    if (!this.landing && !overlap(t.rect, run.playpen)) this.turnBack(run, t, height);
  }

  private land(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t);
    t.player!.pushGroup('DroppedA');
    t.player!.pushGroup('RestingA');
    this.setFlying(t, false);
    s.speed = THROWN;                                        // (it slides on)
    this.foley(run, t, Sound.putDown, -1);
  }

  /** It is out of sight: it will come in again from that side, at about the same height. */
  private turnBack(run: ToyRun, t: ToySprite, height: number): void {
    const dice = diceOf(run, t, 'flight'), s = stateOf(t), [left, top, right, bottom] = run.playpen;
    this.spin = dice.int(4) === 0 ? 'UsedA' : 'UsedB';
    const part = tdiv(bottom - top, 4), half = tdiv(t.rect[2] - t.rect[0], 2);
    let y = clamp(dice.int(2 * part) - part + height, part, 3 * part);
    const toTheRight = s.heading > -QUARTER && s.heading < QUARTER;
    const at: number = toTheRight ? half + right + 2 : left - half - 2;
    s.heading = toTheRight ? Math.PI : 0;
    this.sinking = -this.sinking;
    if (--this.passes !== 0) this.flown = 0;
    else {
      const long = this.flown;
      this.flown = long > 10 ? dice.int(tdiv(long, 2)) + tdiv(long, 4) : 10;
      this.landing = true;
      const horizon = horizonAt(run, at);
      if (y < horizon) y = dice.int(100) + horizon + 100;
    }
    this.away = AWAY;
    this.fresh = true;
    moveTo(t, [at, y] satisfies Point);
  }

  protected launch(_run: ToyRun, t: ToySprite, force: number): void {
    this.passes = force;
    this.sinking = this.away = this.flown = 0;
    this.fresh = true;
    this.landing = false;
    stateOf(t).speed = this.passes * SPEED.perPass + SPEED.atLeast;
    this.spin = 'UsedB';
    t.player!.reset(false);
    t.player!.pushGroup(this.spin);
  }
}

const disk = (color: number): ToyModule => toy(FlyingDisk, { nature: { kind: Kind.frisbee, color, stuff: Stuff.plastic, size: [40, 50], weight: [75, 85], roughness: [18, 22],
  chewy: [55, 65], throwable: [90, 100], bouncy: [35, 45], flies: [90, 100] },
sounds: { pickedUp: { own: 3 }, putDown: { own: [0, 2], onGround: true, onlyHard: true }, flies: { own: [4, 5] } } });

export const DISKS: Record<string, ToyModule> = { 'Green Flying Disk': disk(Color.green), 'Yellow Flying Disk': disk(Color.yellow) };
