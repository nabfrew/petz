// What a toy is like when it is new: its properties, most of them a little different for every one of a kind.
import { Attr } from '@/sim/mind/words';
import { diceOf } from './sounds';
import type { ToyCode, ToyRun, ToySprite } from './types';

/** A number, or any from the first to the last. */
export type Amount = number | readonly [from: number, to: number];
/** Names of properties (Attr) -> how much. In this order they are drawn. */
export type Nature = { readonly [K in keyof typeof Attr]?: Amount };

export function giveNature(run: ToyRun, code: Pick<ToyCode, 'setAdj'>, t: ToySprite, nature: Nature): void {
  const dice = diceOf(run, t, 'nature');
  for (const [name, amount] of Object.entries(nature) as [keyof typeof Attr, Amount][]) {
    code.setAdj(t, Attr[name], typeof amount === 'number' ? amount : dice.range(...amount));
  }
}

/** The colours of toys. */
export const Color = { white: 0, black: 1, red: 2, green: 3, yellow: 4, blue: 5, purple: 6, pink: 7, orange: 8, brown: 9, gray: 10 } as const;
