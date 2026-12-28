// Soft things: pillows, feathers, dolls to chew, scratching posts.
import { tdiv } from '@/sim/math/petmath';
import { CURSOR, type Rect } from '@/sim/mind/sprites';
import { Kind, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { Color, type Amount } from './nature';
import { Sound, diceOf, type OwnSounds } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { FilmPlayer, ToyRun, ToySprite } from './types';

/** Taken out of the case or a closet by somebody it unfolds first. */
export function unfold(t: ToySprite): void {
  const { rem_host: from } = t.vars, film = t.player;
  if (stateOf(t).holder === null || (from !== 'case' && from !== 'closet') || !film) return;
  film.reset(false);
  film.pushGroup('TakeOutA');
  film.pushGroup('GrabbedA');
  stateOf(t).animated = false;                             // (till the end of the frame: nothing else is to be shown)
}
class Unfolding extends Toy {
  static UNFOLDS = true;
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    if ((this.constructor as typeof Unfolding).UNFOLDS) unfold(t);
    super.remInHostExtra(run, t, grabbed, resting);
  }
}

/** A rectangle without the upper half, quarter... of it. */
const without = (part: number, [left, top, right, bottom]: Rect): Rect => [left, top + tdiv(bottom - top, part), right, bottom];

/** Gives way when something is let go of over it. */
class Pillow extends Unfolding {
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
  }
  getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!overlap(without(4, t.rect), without(2, thing.rect)) || !run.inArea(t)) return 0;
    this.setUsed(run, t);
    return 1;
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { holder, carrier } = stateOf(t);
    if (t.player!.empty() && (holder === CURSOR || (holder !== null && carrier !== null))) t.player!.pushGroup('GrabbedA');
    run.updateFilmstripAndRect(t);
  }
}

/** The round one and the one with tassels do not unfold. */
const pillow = (color: number, { unfolds = true } = {}): ToyModule => toy(Pillow, { nature: { kind: Kind.pillow, color, stuff: Stuff.cloth, size: 100, weight: [35, 45],
  roughness: [30, 34], chewy: [75, 85], soft: [90, 100], cuddly: [15, 25], bouncy: [15, 25] }, fields: { UNFOLDS: unfolds } });

/** Now and then it is blown about, and cannot be taken then. */
class Feather extends Toy {
  private blow(film: FilmPlayer): void { film.pushGroup('Blown'); film.pushGroup('RestingA'); }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const film = t.player as (FilmPlayer & { comment: string }) | null, shown = film?.comment ?? '';
    stateOf(t).grabbable = shown !== 'Blown';
    if (shown === 'RestingA' && diceOf(run, t, 'blown').int(1000) < 2) this.blow(film!);
    run.updateFilmstripAndRect(t);
  }
  override setUsed(run: ToyRun, t: ToySprite): void { if (diceOf(run, t, 'blown').percent(20) && t.player) this.blow(t.player); }
}
const FEATHER = 75;
export const feather = (color: number): ToyModule =>
  toy(Feather, { nature: { kind: FEATHER, color, stuff: Stuff.cloth, size: [10, 20], weight: [30, 40], roughness: [90, 94] } });

/** It squeaks. */
class ChewDoll extends Toy {
  static override GRAB_CURS = 5;
  override setUsed(run: ToyRun, t: ToySprite): void {
    if (!t.player?.empty()) return;
    t.player.pushGroup('UsedA');
    this.foley(run, t, Sound.used, -1);
  }
}
interface Doll {
  readonly color: number;
  readonly stuff: number;
  readonly roughness: Amount;
  readonly soft: Amount;
  readonly bouncy: Amount;
  readonly sounds: OwnSounds;
}
export const chewDoll = ({ color, stuff, roughness, soft, bouncy, sounds }: Doll): ToyModule => toy(ChewDoll, { nature: { kind: Kind.nap, color, stuff, size: [35, 45], weight: [35, 45],
  roughness, treat: [65, 75], chewy: [90, 100], soft, cuddly: [35, 45], bouncy }, sounds });

class ScratchingPost extends Unfolding { static override GRAB_CURS = 5; }
export const scratchingPost = (color: number, stuff: number): ToyModule => toy(ScratchingPost, { nature: { kind: Kind.post, color, stuff, size: 100, weight: [90, 100],
  roughness: [28, 32], chewy: [35, 45], soft: [15, 25], cuddly: [55, 65], bouncy: [10, 20] }, sounds: { scratched: { own: [0, 7] } } });

export const PILLOWS: Record<string, ToyModule> = {
  'White Pillow': pillow(Color.white), 'Blue Pillow': pillow(Color.blue), 'Red Pillow': pillow(Color.red), 'Satin Pillow': pillow(Color.blue),
  'Blue Tasselled Pillow': pillow(Color.red, { unfolds: false }), 'Red Round Pillow': pillow(Color.red, { unfolds: false }),
};
