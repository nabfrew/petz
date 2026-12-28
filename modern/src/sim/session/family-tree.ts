// The family tree in a pet's profile.
import * as Files from '../files/household-files';
import { isOn } from '@/core/fixes';
import { portraitOf, type Portrait } from '../draw/portrait';
import { cstr } from '../family/identity';
import type { Letters } from '../family/letters';
import type { Game } from './game';
import type { Item } from './go-to-menu';
import { recordOf } from './pet-dialogs';
import type { Entry } from './pets';
import { dayAndYear, filled, textOf } from './words';

/** What a pet's file knows of an ancestor. */
export interface Ancestor {
  readonly guid: Uint8Array; readonly name: Letters; readonly breed: Uint8Array; readonly adopter: Letters;
  /** When it was born, or 0; when it was adopted. */
  readonly born: number; readonly adopted: number;
  /** Of how many generations something is known, its own included. */
  readonly generations: number;
  readonly flags: number;
  readonly parent0: Ancestor | null; readonly parent1: Ancestor | null;
}
export const Known = { pureBreed: 1, female: 2 } as const;

/** `pet`: its place among the player's pets, or -1. */
export interface TreeNode { readonly text: string; readonly pet: number; readonly female: boolean; readonly parents: (TreeNode | null)[] | null; readonly portrait?: Portrait }
export interface Tree { readonly gens: number; readonly rect: number[]; readonly root: TreeNode }

const NO_HISTORY = 7004, GENERATIONS = 7005, MIXED = 7139;
const MOST = 8, FIRST_ITEM = 22000;

export const dateOf = (game: Game, { born, adopted }: Ancestor): string => dayAndYear(game.localtime(born || adopted));

/** The menu of how many generations to show; when there is only the pet itself, that nothing is known. */
export function generations(game: Game, entry: Entry): Item[] {
  const known = Math.min((recordOf(game, entry).ancestry as Ancestor).generations, MOST);
  if (known < 2) return known ? [{ id: FIRST_ITEM, text: textOf(game, NO_HISTORY), disabled: true }] : [];
  return Array.from({ length: known - 1 }, (_, i) => ({ id: FIRST_ITEM + i + 1, text: filled(textOf(game, GENERATIONS), i + 2) }));
}

export function familyTree(game: Game, entry: Entry, item: number): Tree {
  const { ancestry } = recordOf(game, entry), gens = Math.min(ancestry.generations, item - FIRST_ITEM + 1);
  return { gens, rect: [...game.dlg.familyTreeRect], root: node(game, ancestry, gens - 1) };
}

function node(game: Game, who: Ancestor, more: number): TreeNode {
  const date = dateOf(game, who), female = !!(who.flags & Known.female), pet = game.adopted.findIndex((e) => e.loadinfo && sameId(e.loadinfo.guid, who.guid)), e: Entry = game.adopted[pet];
  const parents = who.parent0 && more > 0 ? [who.parent0, who.parent1].map((p) => p && node(game, p, more - 1)) : null, text = (...lines: string[]): string => lines.join('\n');
  if (e) return { text: text(e.name, Files.getBreedText(game, e), date, cstr(recordOf(game, e).text)), pet, female, parents, portrait: portraitOf(e) };
  return { text: text(orNull(cstr(who.name)), orNull(breedOf(game, who)), date, orNull(cstr(who.adopter))), pet, female, parents };
}
const sameId = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const orNull = (text: string): string => text || '(null)';

/** OB-242: of a mixed breed the original names only the one it looks most like, as if that were all. */
function breedOf(game: Game, who: Ancestor): string {
  if (!(who.flags & Known.pureBreed) && isOn(game.fixes, 'OB-242')) return textOf(game, MIXED);
  const breed = cstr(who.breed);
  return game.downloads.petz.find((d: { breed: string }) => d.breed === breed)?.display ?? breed;
}
