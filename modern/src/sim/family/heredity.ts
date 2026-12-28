// What a child gets from its parents: its genes, and of those for its looks what it looks like.
import type { Fixes } from '@/core/fixes';
import { isOn } from '@/core/fixes';
import type { Draws } from '@/sim/context';
import { Allele, Genome, Part } from '@/sim/mind/genes';
import { looksFile } from '../looks/breeds';
import type { BreedLibrary } from './breed-library';
import { ANCESTOR_GENES, Look, N_LOOKS, isFromAncestor, isUnusualEye, rangeOf } from './looks-genes';
import type { Ancestor } from './mix-looks';
import { byChance, byNumber, chooseMarks, markableOf, recipesOf, type MadeLooks } from './pet-looks';

type Genes = Genome['a'];

const same = (genes: readonly Allele[]): Allele[] => genes.map((from) => { const gene = new Allele(); gene.assign(from); return gene; });

/** What a parent passes on: of each part of its two sets of genes the beginning of one and the rest of the other. */
export function gamete({ a, b }: Genome, chance: Draws): Genes {
  return a.map((_, part) => {
    const [first, rest] = chance.percent(50) ? [a[part]!, b[part]!] : [b[part]!, a[part]!], change = chance.range(0, first.length);
    return same([...first.slice(0, change), ...rest.slice(change)]);
  }) as Genes;
}

/** Puts the child's genes into `child`. */
export function childOf<G extends Genome>(mother: Genome, father: Genome, chance: Draws, child: G): G {
  // (the father first: the order in which the original draws)
  child.b = gamete(father, chance);
  child.a = gamete(mother, chance);
  return child;
}

/** Genes that can change by themselves when two are mixed. */
const MUTABLE: readonly number[] = [Look.eyes, Look.eyelids, ...[0, 1, 2, 3].map((i) => Look.coat + i), Look.markings, Look.spots];
/** Those of which the child has something in between. */
const BLENDED: readonly number[] = [Look.size, Look.markings, Look.spots, Look.legLength, Look.bodyLength];

export function mixNumbers(gene: number, a: number, b: number, chance: Draws): number {
  const one = chance.percent(50) ? a : b;
  if (BLENDED.includes(gene)) return chance.range(Math.min(a, b), Math.max(a, b));
  if (gene !== Look.eyes) return one;
  // an unusual colour prevails; and now and then it is a neighbouring one
  const eyes = isUnusualEye(a) === isUnusualEye(b) ? one : isUnusualEye(a) ? a : b;
  if (!chance.percent(20)) return eyes;
  const shift = chance.range(0, 10) - 5, [low, high] = rangeOf(gene);
  return shift === 0 || eyes + shift === 0 ? eyes : Math.max(low, Math.min(high, eyes + shift));
}

export interface BreedEntry { readonly id: number; readonly module: string }

/** How a pet is put together, and the breeds in it, the one it counts as first. */
export interface MixedLooks<B extends BreedEntry> { readonly breeds: B[]; readonly made: MadeLooks }

/**
 * The looks of a pet with these genes. Mutations change the genes themselves, those from the mother. Null when a breed
 * they name is not in the game.
 */
export function looksOf<B extends BreedEntry>({ a: mother, b: father }: Genome, number: number, breeds: readonly B[], library: BreedLibrary, chance: Draws, fixes: Fixes): MixedLooks<B> | null {
  const fromMother = mother[Part.looks], fromFather = father[Part.looks], breed = (id: number): B | undefined => breeds.find((b) => b.id === id);
  if ([fromMother, fromFather].some((set) => ANCESTOR_GENES.some((gene) => !breed(set[gene]!.center())))) return null;

  const like = new Map(ANCESTOR_GENES.map((gene) => [gene, (chance.percent(50) ? fromMother : fromFather)[gene]!]));
  const genes: number[] = new Array(N_LOOKS).fill(0);
  for (let gene: number = Look.size; gene < N_LOOKS; gene++) {
    if (isFromAncestor(gene)) continue;
    const [low, high] = rangeOf(gene);
    if (MUTABLE.includes(gene) && chance.percent(10)) fromMother[gene]!.assign(Allele.numeric(chance.range(low, high), 0, 100, 1));
    genes[gene] = Math.max(low, Math.min(high, mixNumbers(gene, fromMother[gene]!.center(), fromFather[gene]!.center(), chance)));
  }

  const ancestors: Ancestor[] = [], theirBreeds: B[] = [];
  for (const [gene, { value, spread }] of like) {
    const its = breed(value)!, plain = looksFile(its.module);
    if (plain === null) return null;
    const file = library.forGenes(plain);
    // The original compares the name without RAW_ with the one it has loaded, and so never finds those with such a file.
    // They then count once for every gene, and their markings and spots come twice.
    const known = file !== plain && !isOn(fixes, 'OB-412') ? -1 : ancestors.findIndex((a) => a.file === file && a.number === spread);
    if (known < 0) { ancestors.push(library.ancestor(file, spread)); theirBreeds.push(its); }
    genes[gene] = known < 0 ? ancestors.length - 1 : known;
  }
  genes[Look.whole] = genes[closestInSize(genes, ancestors)]!;

  const names = ancestors.map((a, i) => ({ module: theirBreeds[i]!.module, number: a.number })), unmarked: MadeLooks = { ancestors: names, genes, marks: [] };
  const [grown, young] = recipesOf(unmarked, library), all = markableOf(grown, library);
  // CH-02: chosen for the grown pet, and what the young one has of them it has too. In the faithful version each has its own.
  // (With the breeds of the game that comes to the same: grown and young, each has equally many of everything.)
  const marks = chooseMarks(all, genes, isOn(fixes, 'CH-02') ? byChance(chance) : byNumber(number));
  const youngMarks = isOn(fixes, 'CH-02') ? marks : chooseMarks(markableOf(young, library), genes, byNumber(number));
  const isOther = JSON.stringify(youngMarks) !== JSON.stringify(marks);
  return { breeds: [...new Set([theirBreeds[genes[Look.whole]!]!, ...theirBreeds])], made: { ...unmarked, marks, ...(isOther ? { youngMarks } : {}) } };
}

/** The gene for the part of the body whose ancestor is nearest to the pet's own size; the head's among equals. */
function closestInSize(genes: readonly number[], ancestors: readonly Ancestor[]): number {
  const apart = (gene: number): number => Math.abs(ancestors[genes[gene]!]!.looks.defaultScales[0] - genes[Look.size]!);
  let best: number = Look.head;
  for (let gene: number = Look.ears; gene <= Look.pattern; gene++) if (apart(gene) < apart(best)) best = gene;
  return best;
}
