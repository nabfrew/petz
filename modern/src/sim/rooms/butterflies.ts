// Butterflies fly in from outside.
import { AdjMatch, M_ALL, T_EQ } from '@/sim/mind/sprites';
import { Attr } from '@/sim/mind/words';
import type { Draws } from '@/sim/context';
import type { RoomRun } from './room';

const BUTTERFLY = 3;
/** They are part of this toy, the flowers. */
export const FLOWERS = 'Flowers';
export const butterflyCount = (run: RoomRun): number => new AdjMatch(M_ALL, [[Attr.kind, T_EQ, BUTTERFLY]]).countMatch(run.area);

export function letButterflyIn(run: RoomRun, dice: Draws): void {
  const butterfly = run.dllNew(FLOWERS, 1), [, , right, bottom] = run.playpen;
  let x: number, y: number;
  if (dice.int(2)) { x = dice.int(2) ? right + 10 : -10; y = dice.int(bottom); } else { x = dice.int(right); y = dice.int(2) ? bottom + 10 : -10; }
  run.initToy(butterfly, true);
  run.placeToy(butterfly, x, y);
}
