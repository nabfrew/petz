// Which variants the game's fixed looks have: the breeds as they are before a pet is made of them, and the
// garments. The original worked them out from fixed numbers each time it read a file; here that is done once, by
// scripts/bake-looks.mjs, and src/sim/looks/variants.ts looks them up. (A pet's own variants are no matter of the
// bake: they come from the number in its file.)
import { Description } from '@/sim/looks/description';
import type { BakedLooks, Chooser } from '@/sim/looks/variants';
import { MsvcRand } from './msvc-rand';

/** The breeds' number, and those the garments have for cats, for dogs and for the others. */
export const BREED_NUMBER = 0, GARMENT_NUMBERS = [2, 5, 3];

/** The choices for one file, noted down in `chosen`: blocks take the generator's numbers in turn; those with a letter have one for the letter. */
function original(number: number, chosen: number[]): Chooser {
  const letters: number[] = [], sequence: number[] = [], forLetters = new MsvcRand(number + 1), inTurn = new MsvcRand(number);
  for (let i = 25; i >= 0; i--) letters[i] = forLetters.rand() >> 2;
  const at = (i: number): number => { while (sequence.length <= i) sequence.push(inTurn.rand() >> 2); return sequence[i]!; };
  let unmarked = 0;
  return ({ count, mark }) => {
    const n = mark === '' ? at(unmarked++) : /\d/.test(mark) ? at(Number(mark)) : letters[mark.toUpperCase().charCodeAt(0) - 65]!;
    chosen.push((n % count) + 1);
    return chosen.at(-1)!;
  };
}

/** `files`: the data's paths; `textOf`: a file's text. Files without variants are left out. */
export function bakeLooks(files: string[], textOf: (path: string) => string): BakedLooks {
  const out: Record<string, Record<string, number[]>> = {};
  for (const path of files) {
    const garment = /\/CLZ\/([^/]+)\.bin$/i.exec(path), body = /\/LNZ\/([^/]+\.lnz)$/i.exec(path);
    if (!garment && !body) continue;
    const name = (garment ? `${garment[1]}.clz` : body![1]!).toUpperCase(), text = textOf(path);
    for (const number of garment ? GARMENT_NUMBERS : [BREED_NUMBER]) {
      const chosen: number[] = [];
      new Description({ forFile: () => original(number, chosen) }).read(text, path);
      if (chosen.length) (out[number] ??= {})[name] = chosen;
    }
  }
  return out;
}
