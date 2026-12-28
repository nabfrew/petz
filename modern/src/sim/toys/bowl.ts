// Bowls: pets eat and drink from them. A food bowl gets emptier with every bite and is full again after it has
// been in the case or a closet; a water bowl never gets empty. Plants are bowls too: they grow again
// what is eaten from them.
import type { Openness, Point } from '@/sim/mind/sprites';
import { CURSOR } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Attr, Stuff } from '@/sim/mind/words';
import { toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { endFrame } from './host';
import { isPutAway, mouthPlace } from './mug';
import { Sound, diceOf } from './sounds';
import { recordOf, stateOf } from './state';
import { Toy } from './toy';
import type { Filmstrip } from '@/sim/body/filmstrip';
import type { ToyRun, ToySprite } from './types';

interface BowlState {
  /** How many bites' worth of pictures it has between full and empty; 0: it never gets empty. */
  capacity: number;
  /** What is left, in percent, and what a bite takes of it. */
  left: number;
  bite: number;
  /** How empty it looks: 0 full, `capacity` empty. */
  level: number;
  /** It fills itself again: a plant that grows. `timer`: the frames until it is a level fuller; `hurried`: how many levels it grows fast. */
  grows: boolean;
  timer: number;
  hurried: number;
  /** There is medicine in it. */
  medicated: boolean;
}
/** Plants keep to these too. */
export const bowlOf = recordOf<BowlState>({
  capacity: () => 0, left: () => 100, bite: () => 3, level: () => 0, grows: () => false,
  timer: () => 0, hurried: () => 0, medicated: () => false,
});

/** A group of pictures for each level. */
const levels = (what: string): string[] => ['A', 'B', 'C', 'D', 'E', 'F'].map((level) => what + level);
export const GRABBED = levels('Grabbed'), DROPPED = levels('Dropped'), RESTING = levels('Resting'), USED = levels('Used');

const slowly = (run: ToyRun, t: ToySprite): number => diceOf(run, t, 'growing').range(896, 1007);
const untilFuller = (run: ToyRun, t: ToySprite): number => (bowlOf(t).hurried ? diceOf(run, t, 'growing').range(224, 279) : slowly(run, t));

export interface Bowl {
  /** How many levels a food bowl has, for those that are data. */
  readonly servings?: number;
}
export class Bowl extends Toy {
  static override GRAB_CURS = 5;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(bowlOf(t), { capacity: 0, left: 100, bite: 3, level: 0, grows: false, hurried: 0, medicated: false });
    bowlOf(t).timer = slowly(run, t);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    if (this.servings) bowlOf(t).capacity = this.servings;
  }

  runAlways(run: ToyRun, t: ToySprite): void {
    endFrame(t);
    if (stateOf(t).holder !== null) return;
    const b = bowlOf(t);
    b.timer = Math.max(b.timer - 1, 0);
    if (!b.capacity || !b.level || !b.grows || b.timer > 0) return;
    b.level--;
    b.left = tdiv((b.capacity - b.level) * 100, b.capacity);
    b.timer = untilFuller(run, t);
    b.hurried = Math.max(b.hurried - 1, 0);
    t.player!.pushGroup(USED[b.level]!);
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { holder, carrier } = stateOf(t);
    if (t.player!.empty() && (holder === CURSOR || (holder !== null && carrier !== null))) t.player!.pushGroup(GRABBED[bowlOf(t).level]!);
    run.updateFilmstripAndRect(t);
  }

  override setUsed(run: ToyRun, t: ToySprite): void {
    const { level } = bowlOf(t);
    if (t.player!.empty()) { t.player!.pushGroup(USED[level]!); t.player!.pushGroup(RESTING[level]!); }
    this.foley(run, t, Sound.putDown, -1);
  }

  /** Something makes it grow faster: the water of a spray bottle or a can. */
  setRush(run: ToyRun, t: ToySprite, times: number): number {
    const b = bowlOf(t);
    if (!b.grows) return 0;
    if (t.player!.empty()) t.player!.pushGroup(USED[b.level]!);
    b.hurried = Math.min(b.level, times);
    b.timer = Math.min(b.timer, untilFuller(run, t));
    return b.hurried;
  }

  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    if (isPutAway(t)) {
      if (!bowlOf(t).grows) Object.assign(bowlOf(t), { left: 100, level: 0 });
      if (this.getAdj(t, Attr.stuff) === Stuff.catnip) this.setAdj(t, Attr.love, 0);
    }
    super.addInHostExtra(run, t, openness);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite, _grabbed: string | null, _resting: string | null): void {
    super.remInHostExtra(run, t, GRABBED[bowlOf(t).level]!, RESTING[bowlOf(t).level]!);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, GRABBED[bowlOf(t).level]); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void { toyRunClicksDropped(run, this, t, DROPPED[bowlOf(t).level], RESTING[bowlOf(t).level]); }

  // ---------------------------------------------------------------- a pet at it (the goal Eat)

  getEatenSize(_run: ToyRun, t: ToySprite): number { return bowlOf(t).left; }
  getFullyEatenSize(_run: ToyRun, t: ToySprite): number { return bowlOf(t).bite; }
  /** A bite. True: that was the last. */
  eat(run: ToyRun, t: ToySprite): boolean {
    const b = bowlOf(t);
    if (b.capacity) {
      b.left = Math.max(b.left - b.bite, 0);
      b.level = b.left ? b.capacity - tdiv(b.left, tdiv(100, b.capacity)) - 1 : b.capacity;
    }
    b.timer = untilFuller(run, t);
    if (t.player!.empty()) t.player!.pushGroup(USED[b.level]!);
    return b.capacity > 0 && b.left === 0;
  }
  getEatOffset(angle: number): Point { return mouthPlace(angle, 50); }
  getMedicated(_run: ToyRun, t: ToySprite): boolean { return bowlOf(t).medicated; }
  setMedicated(_run: ToyRun, t: ToySprite, on: unknown): void { bowlOf(t).medicated = !!on; }

  // ---------------------------------------------------------------- drawing

  drawItems(_run: ToyRun, t: ToySprite): Picture[] { return [[t.strip!, t.frame, t.rect[0], t.rect[1]]]; }
  /** The front rim once more, before the head of a pet that eats. */
  drawFrontItems(_run: ToyRun, t: ToySprite): Picture[] {
    const strip = t.strip!, front = strip.commentIndex('FrontA');
    if (t.frame < strip.commentIndex('RestingA') || front === -1) return [];
    const now = strip.bounds(t.frame), rim = strip.bounds(front);
    return [[strip, front, t.rect[0] + rim[0] - now[0], t.rect[1] + rim[1] - now[1]]];
  }
}
type Picture = [strip: Filmstrip, frame: number, left: number, top: number];
