// Treasures: gems, doubloons, scarabs, a pirate's skull.
import { Kind } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { tellAny, toyRunClicksDropped } from './hand';
import { Color, type Nature } from './nature';
import { diceOf, type OwnSound, type OwnSounds } from './sounds';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

class Treasure extends Toy { static override GRAB_CURS = 5; }

/** Glitters now and then. */
class Gem extends Treasure {
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const dice = diceOf(run, t, 'glitter');
    if (t.player?.empty() && dice.percent(1) && dice.percent(10)) t.player.pushGroup('HiLiteA');
  }
}

/** Falls on its one side or the other, or rarely on its edge. */
class Doubloon extends Treasure {
  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    super.runClicksGrabbed(run, t, group);
    tellAny(run, t);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, _dropped: string | null, resting: string | null): void {
    const dice = diceOf(run, t, 'falls');
    toyRunClicksDropped(run, this, t, dice.percent(10) ? 'DroppedA' : dice.percent(50) ? 'DroppedB' : 'DroppedC', resting);
  }
}

/** A diamond, or a doubloon; any other gem; a scarab. */
const COIN = 26, STONE = 74, SCARAB = 76;
const HARD = 13;
const always = (own: OwnSound['own']): OwnSounds => ({ pickedUp: { own }, putDown: { own, onGround: true }, hits: { own, onGround: true } });

const LIGHT = { size: [15, 25], weight: [15, 25], roughness: [28, 32] } as const;
const SHINES = { stuff: HARD, size: [15, 25], pretty: 100, weight: [15, 25], roughness: [28, 32] } as const satisfies Nature;
const gem = (kind: number, color: number, sounds: OwnSound['own'] = [1, 3]): ToyModule => toy(Gem, { nature: { kind, color, ...SHINES, bouncy: [15, 25] }, sounds: always(sounds) });
const doubloon = (): ToyModule => toy(Doubloon, { nature: { kind: COIN, color: Color.white, ...SHINES, bouncy: [15, 25] }, sounds: always(0) });
const scarab = (): ToyModule => toy(Treasure, { nature: { kind: SCARAB, color: Color.yellow, ...SHINES }, sounds: always(0) });

const SKULL = 23;
export const TREASURES: Record<string, ToyModule> = {
  Ruby: gem(STONE, Color.red), Emerald: gem(STONE, Color.green), Sapphire: gem(STONE, Color.blue), Diamond: gem(COIN, Color.white, [0, 2]),
  DoubloonA: doubloon(), DoubloonB: doubloon(), DoubloonC: doubloon(),
  ScarabA: scarab(), ScarabB: scarab(),
  // for the pets a ball
  'Pirate Skull': toy(Treasure, { nature: { kind: Kind.ball, color: Color.white, stuff: SKULL, ...LIGHT, treat: 0, food: 0, bouncy: [15, 25] } }),
};
