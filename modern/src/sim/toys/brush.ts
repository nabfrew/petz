// Brushes: held over a pet, by the player or by another pet, they brush it.
import { CURSOR, PetzMatch, type Thing } from '@/sim/mind/sprites';
import { Kind, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { everything, setGrabbing } from './hand';
import { Color, type Amount } from './nature';
import { Sound } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

class Brush extends Toy {
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { holder, carrier } = stateOf(t), film = t.player!;
    if (film.empty() && holder !== null && (holder === CURSOR || carrier !== null)) {
      for (const pet of everything(run, 0, new PetzMatch())) {
        if (pet === holder || !overlap(t.rect, pet.rect)) continue;
        film.pushGroup('UsedA');
        this.foley(run, t, Sound.used, -1);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  /** Whoever played with it lets go of it. */
  override setUsed(run: ToyRun, t: ToySprite, who: Thing = null): void { setGrabbing(run, t, null, who); }
}

const brush = (roughness: Amount): ToyModule => toy(Brush, { nature: { kind: Kind.brush, color: Color.blue, stuff: Stuff.wood, size: [40, 50], weight: [55, 65], roughness,
  chewy: [15, 25], soft: [15, 25], cuddly: [15, 25], bouncy: [15, 25], scented: [90, 100], grooming: [90, 100] }, sounds: { used: { own: [0, 3] } } });

export const BRUSHES: Record<string, ToyModule> = { 'Blue Dog Brush': brush([29, 33]), 'Wood Cat Brush': brush([28, 32]) };
