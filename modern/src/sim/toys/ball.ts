// Balls: they roll, and look like it.
import { fixesOf } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { Attr } from '@/sim/mind/words';
import { toyRunClicksDropped } from './hand';
import { QUARTER } from './heading';
import { Sound } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** The pictures of a ball rolling: the first group slowly, the second fast. */
type Rolling = readonly [slow: string, fast: string];
/** Which corner of the screen something moves towards. Straight down counts as right, straight up as left. */
type Corner = 'upLeft' | 'upRight' | 'downRight' | 'downLeft';
const cornerOf = (heading: number): Corner =>
  (heading > QUARTER ? 'downLeft' : heading > 0 ? 'downRight' : heading > -QUARTER ? 'upRight' : 'upLeft');

const ROLLING: Record<Corner, Rolling> = { downLeft: ['UsedA', 'UsedB'], downRight: ['UsedC', 'UsedD'], upRight: ['UsedE', 'UsedF'], upLeft: ['UsedG', 'UsedH'] };
/** From this speed on a bounce starts the rolling anew. */
const BOUNCES_FROM = 3;
const FAST = 5;

export class Ball extends Toy {
  static override GRAB_CURS = 5;
  /** Its first pictures are shown to their end, even if it does not move. */
  private fresh = true;

  override update(run: ToyRun, t: ToySprite): void { this.ballRunUpdate(run, t); }

  ballRunUpdate(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (stateOf(t).holder === null) this.roll(run, t);
    run.updateFilmstripAndRect(t);
  }

  private roll(run: ToyRun, t: ToySprite): void {
    const { speed, heading, bounced } = stateOf(t), film = t.player!;
    if (speed > BOUNCES_FROM && bounced) film.reset(false);
    if (!film.empty()) {
      if (speed === 0 && !this.fresh) film.reset(false);
      else this.fresh = false;
    } else if (speed > 0 && run.inArea(t)) {
      film.pushGroup(ROLLING[cornerOf(heading)][speed > FAST ? 1 : 0]);
      this.foley(run, t, Sound.used, -1);
    }
  }
}

/** Rolls some way before it seems to go another way, and gets faster and slower step by step. */
const PICTURES: Record<Corner, Rolling> = { upLeft: ['UsedA', 'UsedB'], upRight: ['UsedE', 'UsedF'], downLeft: ['UsedC', 'UsedD'], downRight: ['UsedG', 'UsedH'] };
/** The air slows it down more when it is fast. */
const DRAG = { slow: 10, fast: 20, from: 20 };
/** How fast it is seen to roll: 0 not at all, 1 slowly, 2 fast. */
const paceOf = (speed: number): number => (speed <= 1 ? 0 : speed <= 10 ? 1 : 2);

/** The big light one. Its pictures are arranged in another way than those of the other balls. */
export class BeachBall extends Toy {
  static override GRAB_CURS = 5;
  private fresh = true;
  private pace = 0;
  private corner: Corner | 'left' | null = null;

  /** OB-51: the original has it roll down and to the right whatever way it goes, and not at all when that is exactly to the left. */
  private seenCorner(run: ToyRun, t: ToySprite): Corner | 'left' {
    const { heading } = stateOf(t);
    if (isOn(fixesOf(run), 'OB-51')) return cornerOf(heading);
    return heading < Math.PI ? 'downRight' : 'left';
  }
  private feelAir(t: ToySprite): void { this.setAdj(t, Attr.roughness, stateOf(t).speed < DRAG.from ? DRAG.slow : DRAG.fast); }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (stateOf(t).holder === null) { this.feelAir(t); this.roll(run, t); }
    run.updateFilmstripAndRect(t);
  }

  private roll(run: ToyRun, t: ToySprite): void {
    const { speed } = stateOf(t), film = t.player!;
    if (!film.empty()) {
      if (speed === 0 && !this.fresh) film.reset(false);
      else this.fresh = false;
      return;
    }
    if (!(speed > 0) || !run.inArea(t)) return;
    const corner = this.seenCorner(run, t);
    if (corner === this.corner) this.pace += Math.sign(paceOf(speed) - this.pace);
    else if (--this.pace <= 0) { this.pace = 0; this.corner = corner; }        // slower first, then the other way
    if (this.pace === 0) for (let i = 0; i < 5; i++) film.pushGroup('RestingA');
    else if (this.corner !== 'left') film.pushGroup(PICTURES[this.corner!][this.pace - 1]!);
  }

  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    this.feelAir(t);
    this.pace = paceOf(stateOf(t).speed);
    this.corner = this.seenCorner(run, t);
    toyRunClicksDropped(run, this, t, dropped, resting);
  }
}
