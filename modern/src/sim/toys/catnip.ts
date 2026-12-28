// The catnip plant: a bowl that grows full again.
import { tdiv } from '@/sim/math/petmath';
import type { Point } from '@/sim/mind/sprites';
import { Kind, Stuff } from '@/sim/mind/words';
import { Bowl, bowlOf } from './bowl';
import { toy, type ToyModule } from './describe';
import { middle } from './geometry';
import { isTakenOut } from './mug';
import { Color } from './nature';
import { playSoundIndex } from './sounds';
import { stateOf } from './state';
import type { ToyRun, ToySprite } from './types';

/** On a shelf: how it looks by how much is eaten. */
const AWAY = ['AwayA', 'AwayB', 'AwayC', 'AwayD', 'AwayE', 'AwayF'];

/** How far to the side a pet reaches into a plant, by its heading: 64 is to the right, 128 away from the player. */
export const intoPlant = (angle: number, plant: ToySprite): Point => {
  const across = Math.abs(angle) <= 64 ? angle : (angle > 64 ? 128 : -128) - angle;
  return [0 - tdiv(across, 4), plant.rect[1] - middle(plant.rect)[1] + 5];
};

class CatnipPlant extends Bowl {
  constructor(run: ToyRun, private readonly plant: ToySprite) {
    super(run, plant);
    Object.assign(bowlOf(plant), { grows: true, bite: 10 });
  }
  override getEatOffset(angle: number): Point { return intoPlant(angle, this.plant); }
  awayIndex(_run: ToyRun, t: ToySprite): number { return t.away!.commentIndex(AWAY[bowlOf(t).level]!); }
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    super.remInHostExtra(run, t, grabbed, resting);
    if (stateOf(t).holder && isTakenOut(t)) playSoundIndex(run, t, 1);
  }
}

export const CATNIP: Record<string, ToyModule> = {
  // (`clothing`: as the original has it)
  'Catnip Plant': toy(CatnipPlant, { servings: 5, nature: { kind: Kind.bowl, color: Color.green, stuff: Stuff.catnip, size: [75, 85], weight: [55, 65], roughness: [26, 30], treat: [75, 85], food: [75, 85],
    clothing: [90, 100] }, sounds: { putDown: { own: 0, onGround: true, ifHard: true }, hits: { own: 0, onGround: true, ifHard: true }, used: { own: 2 } } }),
};
