// What is settled by chance when a pet is made, besides its genes.
import type { Draws } from '@/sim/context';
import { BREEDS } from '../looks/breeds';
import { TRICKS, type Trick } from '../mind/tricks';

export interface Lot {
  /** How much neglect it takes until it sulks, and until it runs away (over 100: it never does). */
  sulksAt: number;
  leavesAt: number;
  /** How fast it feels neglected. */
  slights: number;
  /** For each time that it is asked for something with a gesture it knows nothing for: what it does. */
  tricks: Trick[];
  female: boolean;
  /** Six digits, for the matchmaker. */
  registration: number;
}

const ROUNDS = 8, TRICKS_A_ROUND = 3;

export interface LotOptions {
  isDog: boolean;
  /** How many in a hundred are female. */
  females: number;
}

export function drawLot(module: string, { isDog, females }: LotOptions, chance: Draws): Lot {
  const slights = chance.range(1, 3);
  let sulksAt = chance.range(30, 50), leavesAt = chance.range(80, 100);
  const its = BREEDS[module]?.patience;
  if (its && (!its.mostly || chance.percent(90))) {
    sulksAt = chance.range(...its.sulksAt);
    if (its.leavesAt) leavesAt = chance.range(...its.leavesAt);
  }
  const tricks: Trick[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (const { dog, cat } of TRICKS) {
      for (let i = 0; i < TRICKS_A_ROUND; i++) {
        const choice = isDog ? dog : cat;
        tricks.push(choice[chance.range(0, choice.length - 1)]!);
      }
    }
  }
  return { slights, sulksAt, leavesAt, tricks, female: chance.percent(females), registration: chance.range(100_000, 999_999) };
}
