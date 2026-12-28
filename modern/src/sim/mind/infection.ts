// Fleas and illness go from one pet to another that is close to it.
import { overlap } from '../toys/geometry';
import { petDraws, type Brain } from './brain';
import { brainOf } from './events';
import { Need } from './words';

export const METHODS = {
  /** Scratches or coughs; `badly`: is as dirty as can be. */
  infectOthers(badly: number) {
    const other = this.getOtherSuitablePet(), chance = petDraws(this, 'infects');
    if (other === null || !overlap(this.getSpriteDrawRect1(this.sprite), this.getSpriteDrawRect1(other))) return;
    for (const need of [Need.sickness, Need.fleas]) if ((badly && chance.percent(20)) || chance.percent(1)) brainOf(other)?.bio[need]!.increment(badly ? 5 : 1);
  },
} satisfies Record<string, unknown> & ThisType<Brain>;
