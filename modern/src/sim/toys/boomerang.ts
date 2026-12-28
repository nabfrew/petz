// The boomerang: thrown hard it flies in circles, and lands where it was thrown from.
import { CURSOR } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Event, Kind, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { Flier } from './flying-disk';
import { middle, overlap } from './geometry';
import { toyRunClicksGrabbed } from './hand';
import { wrapped } from './heading';
import { glide, moveTo } from './moving';
import { Color } from './nature';
import { Sound, diceOf } from './sounds';
import { stateOf } from './state';
import { THROWN } from './toy';
import type { ToyRun, ToySprite } from './types';

/** It may fly so far out of the scene; then it comes in again from the other side. */
const FAR_OUT = 100;
const SLOWEST = 20, MOST_ROUNDS = 4;

class Boomerang extends Flier {
  /** Rounds it is still to fly, the way it was thrown, and how much it turns in a frame. */
  private rounds = 0;
  private thrown = 0;
  private turn = 0;
  private landing = false;

  protected fly(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), film = t.player!;
    s.heading = wrapped(this.turn + s.heading);
    glide(t, s.speed, s.heading);
    const now = s.heading, next = this.turn + s.heading;
    if ((now <= this.thrown && next > this.thrown) || (now >= this.thrown && next < this.thrown)) {
      this.rounds = Math.max(this.rounds - 1, 0);
      this.landing = this.rounds === 0;
      if (!this.landing) this.foley(run, t, Sound.used, -1);
      run.event(t, 'petEventFrom', Event.thrown, CURSOR);
    }
    if (film.empty()) {
      if (this.landing) this.land(run, t);
      else { film.pushGroup('UsedB'); this.foley(run, t, Sound.calls, -1); }
    }
    if (!this.landing && !overlap(t.rect, run.playpen)) this.comeIn(run, t);
  }
  private comeIn(run: ToyRun, t: ToySprite): void {
    const [left, top, right, bottom] = run.playpen, r = t.rect, wide = tdiv(r[2] - r[0], 2), high = tdiv(r[3] - r[1], 2);
    let [x, y] = middle(r);
    if (r[0] > right + FAR_OUT) x = left - wide;
    if (r[2] < left - FAR_OUT) x = wide + right;
    if (r[1] > bottom + FAR_OUT) y = top - high;
    if (r[3] < top - FAR_OUT) y = high + bottom;
    moveTo(t, [x, y]);
  }
  private land(run: ToyRun, t: ToySprite): void {
    t.player!.pushGroup('DroppedA');
    t.player!.pushGroup('RestingA');
    this.setFlying(t, false);
    stateOf(t).speed = THROWN;                               // (it slides on)
    this.foley(run, t, Sound.putDown, -1);
  }

  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    toyRunClicksGrabbed(run, this, t, group);
    this.setFlying(t, false);
  }
  protected launch(run: ToyRun, t: ToySprite, force: number): void {
    const s = stateOf(t);
    this.thrown = s.heading;
    this.rounds = Math.min(force, MOST_ROUNDS);
    this.landing = false;
    // (the harder, the wider its circles)
    this.turn = (12 - force) * (diceOf(run, t, 'flight').int(2) ? 1 : -1) * 0.01;
    s.speed = force + SLOWEST;
    t.player!.reset(false);
    t.player!.pushGroup('UsedB');
    this.foley(run, t, Sound.flies, -1);
  }

  /** A pet that catches it brings it down. */
  override setUsed(run: ToyRun, t: ToySprite): void {
    const film = t.player!;
    if (!this.getPhysical(run, t)) { film.reset(false); this.land(run, t); return; }
    if (film.empty()) { film.pushGroup('DroppedA'); film.pushGroup('RestingA'); }
    this.foley(run, t, Sound.putDown, -1);
  }
}

export const BOOMERANGS: Record<string, ToyModule> = {
  'Red Boomerang': toy(Boomerang, { nature: { kind: Kind.frisbee, color: Color.red, stuff: Stuff.wood, size: [40, 50], weight: [75, 85], roughness: [18, 22], chewy: [55, 65], throwable: [20, 30], bouncy: [35, 45], flies: [90, 100] },
    sounds: { pickedUp: { own: [0, 1] }, putDown: { own: [2, 5], onGround: true, onlyHard: true }, used: { own: [12, 13] }, flies: { own: [6, 7] }, calls: { own: [8, 9] } } }),
};
