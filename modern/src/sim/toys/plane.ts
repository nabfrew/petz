// The propeller plane. Thrown hard it flies by itself, with loops and rolls, out of the picture and in again, slower
// each time, until it lands. It has a strip for either side of it.
import { CURSOR } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Event, Kind, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { Flier } from './flying-disk';
import { clamp, middle, overlap } from './geometry';
import { QUARTER, wrapped } from './heading';
import { glide, moveTo } from './moving';
import { Color } from './nature';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { filmOf, preloadStrip, showFilm } from './strips';
import { THROWN } from './toy';
import type { FilmPlayer, Io, ToyRun, ToySprite } from './types';

/** A frame of a manoeuvre: how much it turns, and how fast it is then, 1 as at the start (0: as it is). */
type Step = readonly [turn: number, speed: number];
const straight = (...speeds: number[]): Step[] => speeds.map((speed) => [0, speed]);
/** The hundredth part of a half turn. */
const BIT = 0.031415926535;
/** It turns in the second to the fourth of 24 frames, and back in the last ones but one. */
const bank = (there: number, back: number): Step[] => Array.from({ length: 24 }, (_, i) => [i >= 1 && i <= 3 ? there * BIT : i >= 20 && i <= 22 ? back * BIT : 0, 0]);
const LOOP: readonly Step[] = ([[-4, 1.1], [-4, 1.2], [-4, 1.3], [-4, 1.4], [-2, 1.5], [2, 1.4], [4, 1.3], [12, 1.2], [7, 1.2], [7, 1.1], [7, 1.05], [7, 1], [8, 0.9], [7, 0.8], [7, 0.7],
  [7, 0.6], [7, 0.5], [7, 0.45], [7, 0.4], [8, 0.035], [7, 0.3], [7, 0.25], [8, 0.2], [9, 0.25], [8, 0.35], [9, 0.45], [8, 0.55], [8, 0.65], [5, 0.75], [6, 0.8], [5, 0.85], [6, 0.9], [5, 0.95],
  [6, 1], [5, 1.05], [6, 1.1], [6, 1.15], [3, 1.08], [3, 1], [0, 0], [-2, 1], [-2, 1], [-2, 1]] as const).map(([turn, speed]) => [turn * BIT, speed]);
const U_TURN: readonly Step[] = [...straight(1, 0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0), [Math.PI, 0.1], ...straight(0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 0, 0, 0)];

/** What it does next, one like the other; `sounds`: how many it has for that, from which on. */
interface Manoeuvre { readonly group: string; readonly path: readonly Step[]; readonly sounds?: readonly [first: number, last: number] }
const FLIES: Manoeuvre = { group: 'FlyA', path: [] };
const MANOEUVRES: readonly Manoeuvre[] = [FLIES, FLIES, FLIES,
  { group: 'BankUpA', path: bank(2, -2) }, { group: 'BankDownA', path: bank(-1, 2), sounds: [0, 4] }, { group: 'LoopA', path: LOOP, sounds: [3, 4] },
  { group: 'BarrelRollA', path: [], sounds: [3, 4] }, { group: 'UTurnA', path: U_TURN, sounds: [0, 1] }];

const FROM_THE_RIGHT = 'PLAN_B1B';
/** Below this speed it lands; and what it loses each time. */
const SLOWEST = 20, LOSS = 4;

class Plane extends Flier {
  static preload(io: Io, _run: ToyRun, name: string): Promise<void> { return preloadStrip(io, name, FROM_THE_RIGHT); }

  private films: { left: FilmPlayer; right: FilmPlayer } | null = null;
  /** Frames until it comes in again; -1: it is there. */
  private away = -1;
  /** The manoeuvre: whether it began to the left, how fast, its steps, and how many of them are done. */
  private toTheLeft = true;
  private speed = 0;
  private path: readonly Step[] = [];
  private done = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).heading = Math.PI;
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    this.films = { left: t.player!, right: filmOf(run, t, FROM_THE_RIGHT) };
    this.turnToView(t);
  }

  private fliesLeft(t: ToySprite): boolean {
    const s = stateOf(t);
    s.heading = wrapped(s.heading);
    return s.heading > QUARTER || s.heading < -QUARTER || s.speed === 0;
  }
  private turnToView(t: ToySprite): void {
    this.toTheLeft = this.fliesLeft(t);
    this.speed = stateOf(t).speed;
    showFilm(t, this.films![this.toTheLeft ? 'left' : 'right']);
    t.player!.reset(false);
  }
  private begin(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'flight'), { group, path, sounds } = MANOEUVRES[dice.int(MANOEUVRES.length)]!;
    this.done = 0;
    this.path = path;
    if (sounds) playSoundIndex(run, t, dice.range(...sounds));
    this.turnToView(t);
    t.player!.pushGroup(group);
  }

  protected fly(run: ToyRun, t: ToySprite): void {
    if (this.away > 0) { this.away--; return; }
    const s = stateOf(t), returns = this.away === 0;
    this.away = -1;
    if (returns) {
      playSoundIndex(run, t, diceOf(run, t, 'flight').int(5));
      run.event(t, 'petEventFrom', Event.thrown, CURSOR);
    }
    glide(t, s.speed, s.heading);
    if (t.player!.empty()) this.goOn(run, t, returns);
    else if (this.done < this.path.length) {
      const [turn, speed] = this.path[this.done++]!;
      s.heading += this.toTheLeft ? turn : -turn;
      if (speed !== 0) s.speed = this.speed * speed;
    }
  }
  private goOn(run: ToyRun, t: ToySprite, returns: boolean): void {
    const s = stateOf(t);
    if (!returns) {
      if (!overlap(t.rect, run.playpen)) { this.leave(run, t); return; }
      s.speed -= LOSS;
    }
    if (s.speed < SLOWEST) this.land(run, t); else this.begin(run, t);
  }
  /** It comes in again from the side where it has gone, at about the same height. */
  private leave(run: ToyRun, t: ToySprite): void {
    const [left, top, right, bottom] = run.playpen, dice = diceOf(run, t, 'flight'), s = stateOf(t), part = tdiv(bottom - top, 4), half = tdiv(t.rect[2] - t.rect[0], 2);
    const y = clamp(dice.int(2 * part) - part + middle(t.rect)[1], part, 3 * part), toTheLeft = this.fliesLeft(t);
    s.heading = toTheLeft ? 0 : Math.PI;
    this.away = dice.int(12);
    moveTo(t, [toTheLeft ? left - half - 2 : half + right + 2, y]);
  }
  private land(run: ToyRun, t: ToySprite): void {
    this.turnToView(t);
    t.player!.pushGroup('LandA');
    t.player!.pushGroup('RestingA');
    this.setFlying(t, false);
    playSoundIndex(run, t, diceOf(run, t, 'flight').int(2) + 5);
  }

  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (stateOf(t).speed < THROWN) this.turnToView(t);
    super.runClicksDropped(run, t, dropped, resting);
  }
  protected launch(run: ToyRun, t: ToySprite, force: number): void {
    const s = stateOf(t);
    this.away = -1;
    s.heading = this.fliesLeft(t) ? Math.PI : 0;
    s.speed = 2 * force + SLOWEST;
    t.player!.reset(false);
    this.begin(run, t);
    this.foley(run, t, Sound.flies, -1);
  }
}

export const PLANES: Record<string, ToyModule> = {
  'Propeller Plane': toy(Plane, { nature: { kind: Kind.frisbee, color: Color.blue, stuff: Stuff.plastic, size: [40, 50], weight: [75, 85], roughness: [18, 22], chewy: [30, 40], throwable: [30, 40], bouncy: [35, 45], flies: [90, 100] },
    sounds: { flies: { own: [0, 2] } } }),
};
