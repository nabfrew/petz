// "Restore Original Colors" in the Petz menu: takes the paint off a pet that is out, or off the mice.
import { getBreedText } from '../files/household-files';
import { isOn } from '@/core/fixes';
import { takeOffPaint } from '../draw/paint';
import { takePortrait } from '../draw/portrait';
import { F_ALL, MiceMatch, PetzMatch, areaHost, getHostList, spriteId, type Match, type Sprite } from '../mind/sprites';
import type { Game } from './game';
import type { Item } from './go-to-menu';
import { nameAndBreed } from './words';

/** The menu's numbers for its items, from the first on. */
export const FIRST_ITEM = 26500, AFTER_LAST_ITEM = 27500;

function here(game: Game, which: Match, flags: number): Sprite[] {
  const run = game.run.forMinds, found: Sprite[] = [];
  getHostList(areaHost(run), found, which, flags, run);
  return found;
}
const isRoach = (s: Sprite): boolean => !!(s as { roach?: unknown }).roach;

/** The items for who is here now: each pet but a visitor, and the mice together. */
export function restoreMenu(game: Game): Item[] {
  const pets = here(game, new PetzMatch(), F_ALL), mice = here(game, new MiceMatch(), 0).filter((s) => !isRoach(s));
  const before = game.restorable, items: Item[] = [], ids: number[] = [], isFixed = isOn(game.fixes, 'OB-60');
  const add = (text: string): void => { items.push({ id: FIRST_ITEM + items.length, text }); };
  pets.forEach((s, i) => {
    const isVisitor = s.pet!.brain?.amIHostChar(), entry = game.adopted.find((e) => e.id === spriteId(s));
    if (!isVisitor) {
      add(entry ? nameAndBreed(game, entry.name, getBreedText(game, entry)) : nameAndBreed(game, '', ''));
    }
    // OB-60: a pet goes with the item it has, whoever else is about
    if (isFixed) { if (!isVisitor) ids.push(spriteId(s)!); }
    else ids.push(entry && !isVisitor ? entry.id : before[i] ?? 0);
  });
  if (mice.length) add(mice.length === 1 ? 'Mouse' : 'Both Mice');
  game.restorable = [...ids, ...mice.map((s) => spriteId(s)!)];
  return items;
}

/** An item was picked. */
export function restoreColours(game: Game, item: number): void {
  const id = game.restorable[item];
  if (id === undefined) return;
  const pet = here(game, new PetzMatch(), 0).find((s) => spriteId(s) === id);
  if (pet) {
    takeOffPaint(pet.pet!.drawer as never);
    takePortrait(pet.pet as never);
    return;
  }
  const mice = here(game, new MiceMatch(), 0);
  if (mice.some((s) => spriteId(s) === id)) for (const s of mice) takeOffPaint((s as unknown as { mouseObj: { drawer: never } }).mouseObj.drawer);
}
