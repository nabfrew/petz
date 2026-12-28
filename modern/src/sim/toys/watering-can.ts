// The watering can: it pours over everything that is under its spout.
import { brainOf } from '@/sim/mind/events';
import { CURSOR, isMouse, isPet, isToy, type Openness, type Rect, type Sprite } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Attr, Event, Kind, Stuff } from '@/sim/mind/words';
import type { Mouse } from '../mice/mouse';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { everything } from './hand';
import { Color } from './nature';
import { playSoundIndex } from './sounds';
import { dampen, growFaster, hiddenByCase, wetMouse } from './spray';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** Its sounds as it pours, which goes on until it is stopped, and of the last drops. */
const POURING = 6, LAST_DROPS = 7;

class WateringCan extends Toy {
  private pours = false;

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { holder, carrier } = stateOf(t);
    if (holder === CURSOR || (holder !== null && carrier !== null)) this.pour(run, t);
    else this.stop(run, t);
    run.updateFilmstripAndRect(t);
  }
  private stop(run: ToyRun, t: ToySprite): void {
    if (this.pours) {
      run.event(t, 'sound_stop', POURING);
      playSoundIndex(run, t, LAST_DROPS);
    }
    this.pours = false;
  }

  private pour(run: ToyRun, t: ToySprite): void {
    const [left, top, right, bottom] = t.rect, film = t.player!;
    const spout: Rect = [left, top + tdiv(bottom - top, 2), left + tdiv(right - left, this.pours ? 2 : 4), bottom];
    for (const thing of everything(run)) {
      if (thing === t || !(isPet(thing) || isMouse(thing) || isToy(thing)) || !overlap(thing.rect, spout)) continue;
      if (!this.pours) {
        this.pours = true;
        film.pushGroup('PourA');
        playSoundIndex(run, t, POURING, true);
        return;
      }
      if (film.empty()) film.pushGroup('PourB');
      this.wet(run, t, thing);
    }
    if (!film.empty() || !this.pours) return;
    film.pushGroup('PourC');
    this.stop(run, t);
  }
  private wet(run: ToyRun, t: ToySprite, thing: Sprite): void {
    if (isPet(thing)) { if (!hiddenByCase(run, thing)) brainOf(thing)?.pushEvent(Event.sprayed, t, stateOf(t).holder); }
    else if (isMouse(thing)) wetMouse((thing as { mouseObj?: Mouse }).mouseObj);
    else {
      const { adj } = (thing as ToySprite).vars, kind = adj[Attr.kind];
      dampen(thing as ToySprite);
      if (kind === Kind.seed || (kind === Kind.bowl && adj[Attr.stuff] !== Stuff.milk)) growFaster(run, thing as ToySprite);
    }
  }
  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    this.stop(run, t);
    super.addInHostExtra(run, t, openness);
  }
}

const METAL = 13;
export const WATERING_CANS: Record<string, ToyModule> = {
  'Watering Can': toy(WateringCan, { nature: { kind: Kind.wateringCan, color: Color.gray, stuff: METAL, size: 100, weight: [90, 100], roughness: [28, 32], bouncy: [15, 25] },
    sounds: { pickedUp: { own: [3, 5] }, putDown: { own: [0, 2], onGround: true }, hits: { own: [0, 2], onGround: true }, used: { own: [0, 2] }, flies: { own: LAST_DROPS }, calls: { own: POURING } } }),
};
