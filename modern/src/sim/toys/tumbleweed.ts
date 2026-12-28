// The tumbleweed: now and then the wind takes it and rolls it through the scene, and out of it.
import { Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { ON_THE_WALL } from './hand';
import { glide } from './moving';
import { Color } from './nature';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

class Tumbleweed extends Toy {
  private rolling = 'RollingRight';

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).landsOnLedges = false;
  }
  /** (Behind everything.) */
  override initResources(_run: ToyRun, t: ToySprite): void { t.z = ON_THE_WALL; }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    this.turn(t, diceOf(run, t, 'wind').int(2) === 1, false);
  }
  private turn(t: ToySprite, toTheLeft: boolean, goes = true): void {
    this.rolling = toTheLeft ? 'RollingLeft' : 'RollingRight';
    if (goes) stateOf(t).heading = toTheLeft ? Math.PI : 0;
  }

  /** While the wind has it nothing else moves it (`physical`). */
  override update(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), film = t.player!, dice = diceOf(run, t, 'wind');
    if (s.holder !== null) s.physical = true;
    this.alpoRunUpdate(run, t);
    if (this.getPhysical(run, t)) {
      if (film.empty() && dice.percent(1) && s.speed === 0) this.blow(run, t);
    } else {
      glide(t, s.speed, s.heading);
      if (film.empty()) {
        if (!overlap(t.rect, run.playpen)) {
          s.physical = true;
          if (dice.percent(20)) this.setShouldIBeDeleted(run, t);
        } else if (dice.percent(50)) {
          playSoundIndex(run, t, dice.int(5));
          film.pushGroup(this.rolling);
        } else s.physical = true;
      }
    }
    run.updateFilmstripAndRect(t);
  }
  private blow(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), dice = diceOf(run, t, 'wind');
    s.physical = false;
    this.turn(t, dice.percent(50));
    t.player!.pushGroup(this.rolling);
    s.speed = dice.int(8) + 12;
    playSoundIndex(run, t, dice.int(5));
    if (dice.percent(20)) playSoundIndex(run, t, dice.int(2) + 5);
  }
}

const TUMBLEWEED = 73;
const RUSTLES = { own: [0, 2] } as const;
export const TUMBLEWEEDS: Record<string, ToyModule> = {
  Tumbleweedz: toy(Tumbleweed, { nature: { kind: TUMBLEWEED, color: Color.brown, stuff: Stuff.wood, size: 100, weight: [15, 25], roughness: 20, bouncy: [15, 25], rolls: [90, 100] },
    sounds: { pickedUp: RUSTLES, putDown: RUSTLES, hits: RUSTLES } }),
};
