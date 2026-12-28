// What is heard in a room without anybody doing anything: birds, wind, crickets, a dog far away. Rooms look
// whether it is time for a sound every half second (`isBeat`).
import type { Draws } from '@/sim/context';
import type { RoomRun } from './room';

/** One of `count` sounds that follow each other in the room's file, from the first on; without a count that one. */
export type Sounds = readonly [first: number, count?: number];
/** From where: -100 the left, 0 the middle, 100 the right. */
export type Side = number | 'anywhere';

export const isBeat = (run: Pick<RoomRun, 'tick'>): boolean => run.tick % 14 === 0;

export function hear(run: RoomRun, dice: Draws, [first, count]: Sounds, from: Side = 0): void {
  const index = first + (count === undefined ? 0 : dice.int(count));
  run.sound(null, index, 0, 100, from === 'anywhere' ? dice.range(-100, 100) : from, 0);
}
/** Somewhere well to the left or to the right. */
export const aside = (dice: Draws): number => (dice.percent(50) ? dice.range(-90, -50) : dice.range(50, 90));

/** Voices that start up now and then and stop again, each sound from another side. All in percent for each beat. */
interface ChorusSpec {
  readonly starts: number;
  readonly goesOn: number;
  /** What is heard while it lasts: each is tried in turn until one is. */
  readonly sounds: readonly (readonly [percent: number, sounds: Sounds])[];
}
export class Chorus {
  constructor(private readonly run: RoomRun, private readonly dice: Draws, private readonly spec: ChorusSpec, private sings = false) {}
  beat(): void {
    const { spec, dice } = this;
    if (!this.sings) { this.sings = dice.percent(spec.starts); return; }
    const heard = spec.sounds.find(([percent]) => dice.percent(percent));
    if (heard) hear(this.run, dice, heard[1], 'anywhere');
    this.sings = dice.percent(spec.goesOn);
  }
}

/** One voice that always comes from the same side, and repeats itself for a while. */
interface CallerSpec {
  /** In how many percent of the sessions it is there from the start. */
  readonly atFirst: number;
  /** It starts when all of these come true at once. */
  readonly starts: readonly number[];
  /** Again after so many frames, or in so many percent of the beats. */
  readonly every?: number;
  readonly percent?: number;
  readonly goesOn: number;
  readonly sounds: Sounds;
  /** Without it, somewhere well to the side. */
  readonly from?: number;
}
export class Caller {
  private calls: boolean;
  private readonly from: number;
  private next = 0;
  constructor(private readonly run: RoomRun, private readonly dice: Draws, private readonly spec: CallerSpec) {
    this.calls = dice.percent(spec.atFirst);
    this.from = spec.from ?? aside(dice);
  }
  /** Whether it was heard. */
  beat(): boolean {
    const { spec, dice, run } = this;
    if (!this.calls) { this.calls = spec.starts.every((p) => dice.percent(p)); return false; }
    if (spec.percent !== undefined ? !dice.percent(spec.percent) : this.next >= run.tick) return false;
    this.next = run.tick + (spec.every ?? 0);
    this.calls = dice.percent(spec.goesOn);
    hear(run, dice, spec.sounds, this.from);
    return true;
  }
}

/** Something rare: it is heard when all its chances come true. */
export interface Rarity { readonly chances: readonly number[]; readonly sounds: Sounds; readonly from?: Side }
/** Tries them in turn until one is heard, and says which; -1 for none. */
export function hearOneOf(run: RoomRun, dice: Draws, rarities: readonly Rarity[]): number {
  const which = rarities.findIndex(({ chances }) => chances.every((p) => dice.percent(p)));
  if (which >= 0) hear(run, dice, rarities[which]!.sounds, rarities[which]!.from);
  return which;
}
