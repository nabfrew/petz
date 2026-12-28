// Mugs: something hot that a pet can drink up, once. In the case or the closet they are filled again.
import type { Openness, Point } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { clamp } from './geometry';
import { toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { Sound } from './sounds';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

const FULL = { grabbed: 'GrabbedA', dropped: 'DroppedA', resting: 'RestingA', moves: 'AnimateA' };
const EMPTY = { grabbed: 'GrabbedE', dropped: 'DroppedE', resting: 'RestingE', moves: 'AnimateE' };

/** Where a pet's mouth goes, seen from the middle of what it eats or drinks. `angle`: how it stands, 256 to a full turn. */
export const mouthPlace = (angle: number, most: number): Point => [0 - tdiv(clamp(angle, -most, most), 4), -5];

export class Mug extends Toy {
  static override GRAB_CURS = 5;
  /** For the pets' goals: something to drink. */
  static DRINKABLE = true;
  private full = true;
  private get looks() { return this.full ? FULL : EMPTY; }

  isMoreToDrink(): boolean { return this.full; }
  doDrink(_run: ToyRun, t: ToySprite): void {
    if (!this.full) return;
    t.player!.pushGroup('DrinkA');
    this.full = false;
  }
  getEatOffset(angle: number): Point { return mouthPlace(angle, 20); }

  override setUsed(run: ToyRun, t: ToySprite): void {
    if (t.player!.empty()) { t.player!.pushGroup(this.looks.moves); t.player!.pushGroup(this.looks.resting); }
    this.foley(run, t, Sound.putDown, -1);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, this.looks.grabbed); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void { toyRunClicksDropped(run, this, t, this.looks.dropped, this.looks.resting); }
  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    if (isPutAway(t)) this.full = true;
    super.addInHostExtra(run, t, openness);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite): void { super.remInHostExtra(run, t, this.looks.grabbed, this.looks.resting); }
}

/** It is being put into the case or a closet. */
export const isPutAway = (t: ToySprite): boolean => t.vars.add_host === 'case' || t.vars.add_host === 'closet';
/** It is being taken out of one. */
export const isTakenOut = (t: ToySprite): boolean => t.vars.rem_host === 'case' || t.vars.rem_host === 'closet';
