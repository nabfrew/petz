// Bottles with a message: each has one of those in its file, and shows it when it is picked up.
import { tellOfToy, tipsOfToy } from '@/sim/session/tips';
import { toy, type ToyModule } from './describe';
import { toyRunClicksGrabbed } from './hand';
import { Color } from './nature';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** Its own sounds, by their numbers: the bottle, and what is in it. */
const GLASS = [0, 1] as const, PAPER = [2, 4] as const;

class MessageBottle extends Toy {
  static override GRAB_CURS = 5;
  private message = -1;

  override initResources(run: ToyRun, t: ToySprite): void {
    const { length } = tipsOfToy(run, t) as unknown[];
    if (length > 0) this.message = diceOf(run, t, 'message').int(length);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    toyRunClicksGrabbed(run, this, t, group);
    if (this.message >= 0) tellOfToy(run, t, this.message);
  }
  private sound(run: ToyRun, t: ToySprite, own: readonly [number, number]): void { playSoundIndex(run, t, diceOf(run, t, 'sounds').range(...own)); }
  override setUsed(run: ToyRun, t: ToySprite): void { this.sound(run, t, PAPER); }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind !== Sound.pickedUp && kind !== Sound.putDown) { super.foley(run, t, kind, stuff); return; }
    this.sound(run, t, GLASS);
    this.sound(run, t, PAPER);
  }
}

const MESSAGE_BOTTLE = 66, GLASSY = 24, CLEAR = 11;
const bottle = (color: number): ToyModule =>
  toy(MessageBottle, { nature: { kind: MESSAGE_BOTTLE, color, size: [30, 40], weight: [30, 40], roughness: [70, 74], stuff: GLASSY } });

export const MESSAGE_BOTTLES: Record<string, ToyModule> = {
  'Brown Message Bottle': bottle(Color.brown), 'Green Message Bottle': bottle(Color.green), 'Clear Message Bottle': bottle(CLEAR),
};
