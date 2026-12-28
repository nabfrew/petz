// The pirates' flag: it hangs there, and the wind makes it flap, more or less.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { Color } from './nature';
import { Sound, diceOf, playFoleySound, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { preloadStrip, stripOf } from './strips';
import { Toy } from './toy';
import type { FilmPlayer, Io, ToyRun, ToySprite } from './types';

/** How strong the wind is. */
const Wind = { none: 0, breeze: 1, light: 2, fresh: 3, strong: 4 } as const;
type Wind = (typeof Wind)[keyof typeof Wind];
const PICTURES = ['RestingA', 'FlappingSmaller', 'FlappingSmall', 'FlappingMedium', 'FlappingLarge'];
/** How it changes: tried one after the other, each with so many percent; the last is what else happens. */
const CHANGES: readonly (readonly (readonly [percent: number, to: Wind])[])[] = [
  [[20, Wind.breeze], [10, Wind.light], [100, Wind.none]],
  [[50, Wind.none], [20, Wind.light], [5, Wind.fresh], [100, Wind.breeze]],
  [[40, Wind.none], [20, Wind.breeze], [10, Wind.fresh], [2, Wind.strong], [100, Wind.light]],
  [[40, Wind.none], [20, Wind.breeze], [10, Wind.fresh], [15, Wind.strong], [100, Wind.light]],
  [[40, Wind.fresh], [20, Wind.light], [5, Wind.strong], [100, Wind.breeze]],
];
/** The pictures of the strongest wind are bigger, and have a strip of their own. */
const LARGE = 'FLAG_P1_FLAPLARGE';
/** Its sounds, two soft and two loud ones, and how many frames it is quiet after each. */
const QUIET = [5, 5, 15, 15];

class Flag extends Toy {
  static preload(io: Io, _run: ToyRun, name: string): Promise<void> { return preloadStrip(io, name, LARGE); }
  private wind: Wind = Wind.none;
  private quiet = 0;
  private small: FilmPlayer | null = null;
  private large: FilmPlayer | null = null;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).landsOnLedges = false;
  }
  override initResources(_run: ToyRun, t: ToySprite): void {
    this.small = t.player!;
    this.small.cur = 0;
    this.large = new (this.small.constructor as new (strip: unknown) => FilmPlayer)(stripOf(t.toy, LARGE));
    this.large.cur = 0;
    this.film(t).reset(false);
  }

  /** The strip for this wind. */
  private film(t: ToySprite): FilmPlayer {
    const film = this.wind === Wind.strong ? this.large! : this.small!;
    t.player = film;
    t.strip = film.strip;
    t.frame = film.cur;
    return film;
  }
  private change(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'wind'), before = this.wind, fixed = isOn(fixesOf(run as never), 'OB-52');
    let film = this.film(t);
    film.reset(false);
    const [, to] = CHANGES[before]!.find(([percent], i, all) => i === all.length - 1 || dice.percent(percent))!;
    this.wind = to;
    // OB-52: in the original the next pictures go to the strip of the last ones, and two of them have a wrong name,
    // so that it goes on showing the last one for a moment, and hardly ever flaps with all its might
    if (fixed) { film = this.film(t); film.reset(false); }
    film.pushGroup(!fixed && to === Wind.none && before >= Wind.light ? 'Resting' : PICTURES[to]!);
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (stateOf(t).holder === null && t.player!.empty()) this.change(run, t);
    this.quiet--;
    const dice = diceOf(run, t, 'sounds');
    if (this.quiet <= 0) {
      const loud = this.wind >= Wind.fresh && dice.percent(1);
      if (loud || (this.wind >= Wind.breeze && dice.percent(1))) {
        const sound = dice.int(loud ? 4 : 2);
        playSoundIndex(run, t, sound);
        this.quiet = QUIET[sound]!;
      }
    }
    run.updateFilmstripAndRect(t);
  }

  /** (No thud, and no pet looks.) */
  override runClicksDropped(_run: ToyRun, t: ToySprite): void {
    t.player!.pushGroup('DroppedA');
    this.wind = Wind.none;
  }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.pickedUp || kind === Sound.putDown) playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2));
    else playFoleySound(run, t, kind, stuff);
  }
}

const FLAG = 72;
export const FLAGS: Record<string, ToyModule> = {
  'Pirate Flag': toy(Flag, { nature: { kind: FLAG, color: Color.black, stuff: Stuff.wood, size: 100, weight: [35, 45], roughness: [30, 34] } }),
};
