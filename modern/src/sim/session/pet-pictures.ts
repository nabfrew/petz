// How a pet or a breed is shown in a menu.
import { getBreedText, getIsRunaway, live } from '../files/household-files';
import { portraitOf } from '../draw/portrait';
import type { Entry } from './pets';
import { nameAndBreed } from './words';

/** What `icon` says: it has one; it is about to run away; it is female. */
const Icon = { is: 4, runsAway: 1, female: 2 } as const;
/** In `flags` of a breed: it comes from another game, or is a mix; an ordinary one has the first bit. */
const NOT_OURS = 0x18, ORDINARY = 1;
/** The picture such a breed may have of its own; and the little dog and cat for all others. */
const ITS_OWN = '1050.bmp', DOG = 504, CAT = 505;

type Shown = { readonly module: string; readonly loadinfo?: { readonly flags: number; readonly load_type: number } | null; readonly labelFlags?: number; readonly flags?: number; readonly species?: number; readonly dog?: number };
type Game = { readonly manifest: Readonly<Record<string, readonly string[]>>; petzString(id: number): string; readonly adopted: readonly Entry[] };

/** A small picture of its kind, for a pet or a breed. */
export function getIcon({ manifest }: Pick<Game, 'manifest'>, e: Shown): string {
  const flags = e.loadinfo?.flags ?? e.labelFlags ?? e.flags ?? ORDINARY, isDog = e.loadinfo?.load_type ?? e.species ?? e.dog;
  if ((flags & NOT_OURS || !(flags & ORDINARY)) && manifest[`${e.module}/BITMAP`]?.includes(ITS_OWN)) return `${e.module}/BITMAP/${ITS_OWN}`;
  return `Petz_4/BITMAP/${isDog ? DOG : CAT}.bmp`;
}
export function itemData(e: Entry): number {
  const b = live(e), isFemale: unknown = b ? b.petzinfo.female : e.petzinfo.female;
  return Icon.is + (getIsRunaway(e) ? Icon.runsAway : 0) + (isFemale ? Icon.female : 0);
}

/** All pets of the player, by their numbers. */
export const petsToPick = (game: Game): object[] => game.adopted.map((e) =>
  ({ id: e.id, text: nameAndBreed(game, e.name, getBreedText(game as never, e)), disabled: false, icon: itemData(e), bmp: getIcon(game, e), module: e.module, portrait: portraitOf(e) }));
