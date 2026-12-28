// What a pet looks like, as it is remembered: how it was put together, never the finished body. The body is made from
// this whenever the pet is loaded, so what is put right in a breed or in the mixing reaches the pets that there are.
import type { Draws } from '@/sim/context';
import { Kind } from '../looks/body-parts';
import { breedOfId, BREEDS, looksFile } from '../looks/breeds';
import type { Looks } from '../looks/looks';
import { KeptNumber } from '../looks/variants';
import { writeLooks } from '../looks/write-looks';
import type { AncestorName, BreedLibrary } from './breed-library';
import { Look, ANCESTOR_GENES } from './looks-genes';
import { markable, mixLooks, type Mark, type Markable, type Recipe } from './mix-looks';

export interface PetLooks {
  /** The number it was born with, or got when it was new. The original's files need it. */
  readonly number: number;
  /** How a pet of several ancestors was put together. */
  readonly made?: MadeLooks | null;
  /** For mixed pets from before there was `made`: nobody knows any more how they were. Neither: it looks as its breed does. */
  readonly described?: DescribedLooks | null;
}

export interface MadeLooks {
  /** (With OB-412 off, one can be there several times.) */
  readonly ancestors: readonly AncestorName[];
  /** By gene (Look): for one that names an ancestor its place in `ancestors`. */
  readonly genes: readonly number[];
  /** Its markings and spots, for life. */
  readonly marks: readonly Mark[];
  /** Others while it is young, as in the faithful version (CH-02 off). */
  readonly youngMarks?: readonly Mark[] | null;
}

/** Two whole descriptions, and the breeds in the pet: number, and name of the original's file. */
export interface DescribedLooks { readonly grown: string; readonly young: string; readonly breeds: readonly (readonly [id: number, file: string])[] }

export const ancestorOf = (id: number, number: number): AncestorName | null => { const module = breedOfId(id); return module === null ? null : { module, number }; };

// ---------------------------------------------------------------- the marks

/** Mixes them up, the way it does for one ancestor. */
type Shuffle = <T>(all: readonly T[]) => T[];

/** Every ancestor's by the child's own number, as the original does; the number is started anew for each of them. */
export const byNumber = (number: number) => (): Shuffle => {
  const order = new KeptNumber(number);
  let drawn = 0;
  return (all) => {
    const mixed = [...all];
    mixed.forEach((_, i) => { const j = order.at(drawn++) % mixed.length; [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!]; });
    return mixed;
  };
};
export const byChance = (chance: Draws) => (): Shuffle => (all) => {
  const mixed = [...all];
  for (let i = mixed.length - 1; i > 0; i--) { const j = chance.int(i + 1); [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!]; }
  return mixed;
};

/** As many of an ancestor's odd balls, markings and spots as the genes say. */
export function chooseMarks(all: readonly Markable[], genes: readonly number[], shuffling: () => Shuffle): Mark[] {
  return all.flatMap(({ from, balls, markings, spots }) => {
    const shuffle = shuffling(), some = <T>(these: readonly T[], percent: number): T[] => shuffle(these).slice(0, Math.trunc((these.length * percent) / 100)).reverse();
    return [
      ...some(balls, genes[Look.spots]!).map((which): Mark => ({ from, kind: 'ball', which })),
      ...some(markings, genes[Look.markings]!).map((which): Mark => ({ from, kind: 'marking', which })),
      ...some(spots, genes[Look.spots]!).map((which): Mark => ({ from, kind: 'spot', which })),
    ];
  });
}

// ---------------------------------------------------------------- the body

const skeletonFor = ({ ancestors, genes }: Pick<Recipe, 'ancestors' | 'genes'>, library: BreedLibrary) =>
  library.skeleton(ancestors[genes[Look.whole]!]!.file.startsWith('Dogz/') ? Kind.Dog : Kind.Cat);

/** What it is made from when it is grown up, and when it is small. */
export function recipesOf({ ancestors: names, genes, marks, youngMarks }: MadeLooks, library: BreedLibrary): [grown: Recipe, young: Recipe] {
  const ancestors = names.map(({ module, number }) => {
    const file = looksFile(module);
    if (file === null) throw new Error(`${module} is no breed`);
    return library.ancestor(library.forGenes(file), number);
  });
  const young = ancestors.map((a) => library.young(a)), body = genes[Look.body]!, sizeOf = (of: typeof ancestors): number => of[body]!.looks.defaultScales[0];
  const youngSize = Math.trunc((sizeOf(young) * genes[Look.size]! * 100) / (sizeOf(ancestors) * 100));
  return [{ ancestors, genes, marks }, { ancestors: young, genes: genes.map((value, gene) => (gene === Look.size ? youngSize : value)), marks: youngMarks ?? marks }];
}
export const bodyOf = (recipe: Recipe, library: BreedLibrary): Looks => mixLooks(recipe, skeletonFor(recipe, library));
export const markableOf = (recipe: Recipe, library: BreedLibrary): Markable[] => markable(recipe, skeletonFor(recipe, library));

/** The breeds in a mixed pet, the one it counts as first. */
export function breedsOf({ made, described }: PetLooks): number[] {
  if (made) return [...new Set([made.ancestors[made.genes[Look.whole]!]!, ...made.ancestors].map(({ module }) => BREEDS[module]!.id))];
  return (described?.breeds ?? []).map(([id]) => id);
}

export const isMixed = (looks: PetLooks | null | undefined): boolean => !!(looks?.made || looks?.described);

const written = new WeakMap<object, [grown: string, young: string]>();
/** A mixed pet's descriptions, for what makes bodies out of files; null: its breed's files are that. */
export function descriptionsOf(looks: PetLooks | null | undefined, library: BreedLibrary | null | undefined): [grown: string, young: string] | null {
  const { made, described } = looks ?? {};
  if (described) return [described.grown, described.young];
  if (!made) return null;
  let texts = written.get(made);
  if (!texts) {
    if (!library) throw new Error('a mixed pet without the breeds it is made of');
    const [grown, young] = recipesOf(made, library).map((recipe) => writeLooks(bodyOf(recipe, library))) as [string, string];
    written.set(made, texts = [grown, young]);
  }
  return texts;
}

/** The ancestors that these genes name; those of breeds that are not in the game are left out. */
export function ancestorsIn(sets: readonly (readonly { readonly value: number; readonly spread: number }[])[]): AncestorName[] {
  const found = new Map<string, AncestorName>();
  for (const genes of sets) for (const gene of [Look.whole, ...ANCESTOR_GENES]) {
    const { value, spread } = genes[gene]!, name = ancestorOf(value, spread);
    if (name) found.set(`${value} ${spread}`, name);
  }
  return [...found.values()];
}
