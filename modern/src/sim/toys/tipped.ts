// What the player holds over something and tips to get a little out of it: the medicine bottle here, the fish food (fish.ts).
import { CURSOR, isToy } from '@/sim/mind/sprites';
import { Attr, Kind, Stuff } from '@/sim/mind/words';
import { Bowl } from './bowl';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { everything } from './hand';
import { heldAt } from './handled';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** It is held above something as long as the hand is at most this far below that one's upper edge. */
const BELOW = 10;

export abstract class Tipped extends Toy {
  static override GRAB_CURS = 5;
  /** The pictures of it being tipped over and turned back. */
  static OVER = '';
  static BACK = '';
  private get kind(): typeof Tipped { return this.constructor as unknown as typeof Tipped; }

  protected isTipped = false;
  /** What it is held over. */
  protected over: ToySprite | null = null;
  protected abstract isWanted(toy: ToySprite): boolean;
  /** It is tipped, and has shown its last pictures. */
  protected abstract pour(run: ToyRun, t: ToySprite, into: ToySprite): void;
  protected stop(_run: ToyRun): void {}

  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    const film = t.player!;
    if (film.empty()) {
      if (stateOf(t).holder !== CURSOR) this.isTipped = false;
      else if ((this.over = this.below(run, t)) !== null) {
        if (this.isTipped) this.pour(run, t, this.over);
        else { film.pushGroup(this.kind.OVER); this.isTipped = true; }
      } else if (this.isTipped) {
        film.pushGroup(this.kind.BACK);
        film.pushGroup('GrabbedA');
        this.isTipped = false;
        this.stop(run);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  private below(run: ToyRun, t: ToySprite): ToySprite | null {
    const all = everything(run).filter((thing) => thing !== t && isToy(thing)) as ToySprite[];
    return all.filter((thing) => this.isWanted(thing) && overlap(thing.rect, t.rect) && heldAt(run, t)[1] < thing.rect[1] + BELOW).at(-1) ?? null;
  }

  /** (No sound, and no pet hears of it.) */
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    const film = t.player!;
    if (this.isTipped) {
      film.pushGroup(this.kind.BACK);
      this.isTipped = false;
      this.stop(run);
      this.over = null;
    }
    film.pushGroup('DroppedA');
    film.pushGroup('RestingA');
  }
}

/** Once for each time it is tipped, into a bowl of food or drink. */
class MedicineBottle extends Tipped {
  static override OVER = 'TurnOverA';
  static override BACK = 'TurnBackA';
  private squirted = false;

  protected override isWanted({ vars: { adj } }: ToySprite): boolean { return adj[Attr.kind] === Kind.bowl && (adj[Attr.stuff]! < Stuff.plastic || adj[Attr.stuff] === Stuff.water); }
  protected override pour(run: ToyRun, t: ToySprite, into: ToySprite): void {
    if (this.squirted) { t.player!.pushGroup('OverA'); return; }
    this.squirted = true;
    t.player!.pushGroup('SquirtA');
    const bowl = run.beh[into.id];
    if (bowl instanceof Bowl) { bowl.setMedicated(run, into, true); bowl.setUsed(run, into); }
    playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2));
  }
  protected override stop(): void { this.squirted = false; }
}

const MEDICINE = 70, REMEDY = 25;
export const MEDICINES: Record<string, ToyModule> = {
  'Medicine Bottle': toy(MedicineBottle, { nature: { kind: MEDICINE, color: REMEDY, size: [30, 40], weight: [55, 65], roughness: [28, 32], chewy: [15, 25], bouncy: [5, 15] } }),   // (its colour: as the original has it)
};
