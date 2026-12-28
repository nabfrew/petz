// Insects: butterflies, a beetle and a mosquito that fly about the scene and leave it now and then for good. And
// two toys with small creatures in them.
import { tdiv } from '@/sim/math/petmath';
import { Stuff } from '@/sim/mind/words';
import type { Mouse } from '../mice/mouse';
import { toy, type ToyModule } from './describe';
import { half, middle, overlap, shifted } from './geometry';
import { Color } from './nature';
import { horizonAt, setDrawRect } from './place';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** What it is doing: named like the pictures of it, but for sitting, which has none. */
type Flight = 'FlyLeft' | 'FlyRight' | 'RightToFront' | 'LeftToFront' | 'FrontToRight' | 'FrontToLeft' | 'FlyFront' | 'Land' | 'Sits' | 'Takeoff';
const TO_THE_LEFT: readonly Flight[] = ['FlyLeft', 'FrontToLeft', 'LeftToFront'], TO_THE_RIGHT: readonly Flight[] = ['FlyRight', 'FrontToRight', 'RightToFront'];

/** It cannot be caught, only startled. */
class Insect extends Toy {
  /** Null: it has just come. */
  private flight: Flight | null = null;
  private startled = false;
  private inSight = false;
  /** Pixels per frame sideways and downwards; after so many frames they change. */
  private speed = 0;
  private sinking = 0;
  private steady = 0;
  private flown = 0;
  /** How many frames the pictures of what it is doing are, and how many of them it has done. */
  private frames = 0;
  private done = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).physical = stateOf(t).grabbable = false;
  }
  override setUsed(): void { this.startled = true; }
  /** It takes off, turns away or comes back. */
  protected buzz(_run: ToyRun, _t: ToySprite): void {}

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (this.flight === null) {
      const toTheRight = t.rect[2] < half(run.playpen[0], run.playpen[2]);
      this.turnTo(t, toTheRight ? 'FlyRight' : 'FlyLeft');
      this.inSight = overlap(run.playpen, t.rect);
      this.buzz(run, t);
      this.changeWay(run, t);
    } else if (t.player!.empty()) this.goOn(run, t);
    this.fly(run, t);
    run.updateFilmstripAndRect(t);
  }
  private turnTo(t: ToySprite, flight: Flight): void {
    this.flight = flight;
    t.player!.pushGroup(flight);
  }
  private begin(t: ToySprite, flight: Flight): void {
    this.frames = t.strip!.commentCount(t.strip!.commentIndex(flight));
    this.done = 0;
    this.turnTo(t, flight);
  }
  private changeWay(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'flight');
    this.steady = dice.int(30) + 5;
    this.speed = dice.int(8) + 3;
    this.flown = 0;
    this.sinking = dice.int(7) - 3;
  }

  /** Out of sight it turns round, unless it stays away. */
  private goOn(run: ToyRun, t: ToySprite): void {
    const [, top, , bottom] = run.playpen, wasInSight = this.inSight;
    this.inSight = overlap(run.playpen, t.rect);
    if (!wasInSight || this.inSight) { this.next(run, t); return; }
    if (t.rect[3] < top || t.rect[1] > bottom || diceOf(run, t, 'flight').percent(3)) { this.setShouldIBeDeleted(run, t); return; }
    if (TO_THE_LEFT.includes(this.flight!)) this.turnTo(t, 'FlyRight');
    else if (TO_THE_RIGHT.includes(this.flight!)) this.turnTo(t, 'FlyLeft');
    this.buzz(run, t);
  }

  private next(run: ToyRun, t: ToySprite): void {
    const luck = diceOf(run, t, 'flight').int(100);
    switch (this.flight) {
      case 'FlyLeft': case 'FrontToLeft': this.begin(t, luck < 70 ? 'FlyLeft' : 'LeftToFront'); break;
      case 'FlyRight': case 'FrontToRight': this.begin(t, luck < 70 ? 'FlyRight' : 'RightToFront'); break;
      case 'Land': case 'Sits':
        if (!this.startled && luck >= 3) this.flight = 'Sits';
        else { this.buzz(run, t); this.begin(t, 'Takeoff'); }
        break;
      default:
        if (luck < 10 || (luck >= 20 && luck < 35)) this.buzz(run, t);
        if (luck < 40) this.begin(t, luck < 20 ? 'FrontToRight' : 'FrontToLeft');
        else this.begin(t, luck < 70 && t.rect[1] > horizonAt(run, middle(t.rect)[0]) ? 'Land' : 'FlyFront');
    }
    this.startled = false;
  }

  private fly(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'flight');
    // it slows down before it turns to us, and gets faster again afterwards
    const slower = (): number => tdiv((this.frames - this.done) * this.speed, this.frames), faster = (): number => tdiv(this.done * this.speed, this.frames);
    const aside = (): number => dice.int(3) - 1, downwards = (): number => dice.int(5) + this.sinking - 2, hover = (): number => dice.int(5) - 2;
    let x = 0, y = 0;
    switch (this.flight) {
      case 'FlyLeft': y = downwards(); x = aside() - this.speed; break;
      case 'FlyRight': x = aside() + this.speed; y = downwards(); break;
      case 'RightToFront': x = slower() + aside(); y = downwards(); break;
      case 'LeftToFront': x = -slower() - aside(); y = downwards(); break;
      case 'FrontToRight': x = faster() + aside(); y = downwards(); break;
      case 'FrontToLeft': x = -faster() - aside(); y = downwards(); break;
      case 'FlyFront': x = hover(); y = downwards(); break;
      case 'Land': y = dice.int(3); x = hover(); break;
      case 'Takeoff': x = hover(); y = -dice.int(3); break;
      default:
    }
    this.flown++;
    this.done++;
    if (this.flown >= this.steady) this.changeWay(run, t);
    setDrawRect(run, t, shifted(t.rect, x, y));
  }
}

class Mosquito extends Insect {
  protected override buzz(run: ToyRun, t: ToySprite): void { playSoundIndex(run, t, diceOf(run, t, 'sounds').int(6)); }
}

/** Now and then the fleas show what they can do. The hand cannot take it while they do. */
class FleaCircus extends Toy {
  static override GRAB_CURS = 5;
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    const film = t.player!, dice = diceOf(run, t, 'fleas'), idle = film.comment === 'RestingA';
    stateOf(t).grabbable = idle || film.comment === 'GrabbedA';
    if (!idle || (run.shl?.frame ?? run.tick) % 14 !== 0 || !dice.percent(1)) return;
    playSoundIndex(run, t, dice.int(3));
    for (const group of ['AnimatingA', 'AnimatingA', 'RestingA']) film.pushGroup(group);
  }
}

/** While it is there no cockroach comes out of its hole, and those that are out go home. */
class BugBarn extends Toy {
  private frames = 0;
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    if (++this.frames < 15) return;
    this.frames = 0;
    for (const mouse of (run.session?.mice ?? []) as unknown as Mouse[]) if (mouse.roach) { mouse.fear = 100; mouse.outing = 0; }
  }
}

const INSECT = 64, FLEAS = 59;
const insect = (Base: typeof Insect): ToyModule => toy(Base, { nature: { kind: INSECT, color: Color.black, size: 100, flies: [90, 100] } });

export const INSECTS: Record<string, ToyModule> = {
  Beetle: insect(Insect), 'Blue Butterfly': insect(Insect), 'Red Butterfly': insect(Insect), Mosquito: insect(Mosquito),
  'Flea Circus': toy(FleaCircus, { nature: { kind: FLEAS, color: Color.yellow, stuff: Stuff.plastic, size: 100, weight: [40, 50], roughness: [28, 32] } }),
  // (for the pets a ball)
  'Bug Barn': toy(BugBarn, { nature: { kind: 1, color: Color.yellow, stuff: 23, size: [20, 30], weight: [20, 30], roughness: [35, 45], treat: [10, 20], chewy: [10, 20], soft: [10, 20],
    bouncy: [30, 40], rolls: [25, 35] } }),
};
