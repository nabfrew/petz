// The genes for a pet's looks. Most say which ancestor a part of the body is like: a purebred pet of some breed, by
// the breed's number and the pet's own (which decides among the breed's variants). The others are numbers: how big it
// is, its colours, how much of its markings shows.
import type { Draws } from '@/sim/context';
import { Allele, Part, type Genome } from '@/sim/mind/genes';
import type { Looks } from '../looks/looks';
import { BLACK, isShade, rampOf } from '../looks/ramps';

/** By their place among the genes. */
export const Look = {
  /** The breed it counts as. No gene decides that: it follows from the others. */
  whole: 1,
  size: 2,
  // like which ancestor
  ears: 3, head: 4, whiskers: 5, feet: 6, legs: 7, tail: 8, body: 9, pattern: 10, tongue: 11,
  // the colours
  eyes: 12, eyelids: 13,
  /** The first of the coat's five. */
  coat: 14,
  /** How many of its ancestors' markings and spots it has, in percent; and whose. */
  markings: 19, spots: 20, markedLike: 21, alsoMarkedLike: 22,
  legLength: 23, bodyLength: 24,
} as const;
export const N_LOOKS = 25;
export const COAT_COLOURS = 5;
/** The last of the coat's colours is a matter of its own: balls with it keep it, and no others get it. */
export const ODD_COLOUR = COAT_COLOURS - 1;

const upTo = (from: number, end: number): number[] => Array.from({ length: end - from }, (_, i) => from + i);
export const ANCESTOR_GENES: readonly number[] = [...upTo(Look.ears, Look.tongue + 1), Look.markedLike, Look.alsoMarkedLike];
export const isFromAncestor = (gene: number): boolean => ANCESTOR_GENES.includes(gene);
const NUMBER_GENES = [...upTo(Look.eyes, Look.spots + 1), Look.legLength, Look.bodyLength];

/** The colours the eyes and the lids can have, in an order in which neighbours are alike; from the 120 on, the unusual ones. */
export const EYE_COLOURS = [75, ...upTo(20, 30), 244, ...upTo(171, 179), 6, ...upTo(110, 120), ...upTo(130, 136), 2, ...upTo(136, 140), 203,
  ...upTo(120, 130), ...upTo(100, 110), ...upTo(60, 70), ...upTo(50, 60), ...upTo(90, 100)];
const FIRST_UNUSUAL = EYE_COLOURS.indexOf(120);
export const isUnusualEye = (gene: number): boolean => gene >= FIRST_UNUSUAL;
export const LID_COLOURS = [18, 19, 25, 28, 29, 30, 35, 36, 39, 59, 65, 91, 95, 99, 105, 109, 125, 244];
/** The ramps of the palette a coat can have. */
export const COAT_RAMPS = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11];
export const BLACK_RAMP = 2;
/** The gene for a ramp; the first for those no coat has. */
export const coatGene = (ramp: number): number => Math.max(COAT_RAMPS.indexOf(ramp), 0);

const isCoat = (gene: number): boolean => gene >= Look.coat && gene < Look.coat + COAT_COLOURS;
/** The lowest and highest that a gene which is a number can be. */
export function rangeOf(gene: number): readonly [low: number, high: number] {
  if (isCoat(gene)) return [0, COAT_RAMPS.length - 1];
  return RANGES[gene]!;
}
const RANGES: Readonly<Record<number, readonly [number, number]>> = {
  [Look.size]: [75, 160], [Look.eyes]: [0, EYE_COLOURS.length - 1], [Look.eyelids]: [0, LID_COLOURS.length - 1],
  [Look.markings]: [0, 100], [Look.spots]: [0, 100], [Look.legLength]: [-20, 20], [Look.bodyLength]: [-50, 30],
};

export type Palette = readonly (readonly number[])[];

/** The place in `colours` of the one that looks most like it. */
function nearest(colour: number, colours: readonly number[], palette: Palette): number {
  const apart = (c: number): number => palette[colour & 0xff]!.reduce((sum, v, i) => sum + (v - palette[c]![i]!) ** 2, 0);
  const all = colours.map(apart);
  return all.indexOf(Math.min(...all));
}

function coatOf(looks: Looks, which: number, chance: Draws): number {
  const shown = (looks.fur?.traits ?? []).flatMap(({ baseBall }) => (baseBall !== null && baseBall >= 0 ? [baseBall] : []));
  let ball = looks.fur?.traits[which]?.baseBall ?? -1;
  // a colour the breed does not have is one of those that it has
  if (ball < 0 && shown.length) ball = shown[which < ODD_COLOUR ? chance.int(shown.length) : 0]!;
  if (ball < 0) return 0;
  const colour = looks.baseColor[ball]!;
  return coatGene(colour === BLACK ? BLACK_RAMP : isShade(colour) ? rampOf(colour) : 0);
}

function valueOf(gene: number, looks: Looks, palette: Palette, chance: Draws): number {
  if (isCoat(gene)) return coatOf(looks, gene - Look.coat, chance);
  switch (gene) {
    case Look.eyes: return nearest(looks.outlineColor.at(looks.eyes.rightIris)!, EYE_COLOURS, palette);
    case Look.eyelids: return nearest(looks.eyelidColor[1]!, LID_COLOURS, palette);
    case Look.markings: return looks.fur?.markingFactor ?? 100;
    case Look.spots: return looks.fur?.spotFactor ?? 100;
    case Look.legLength: return Math.trunc((looks.legExtension[0] + looks.legExtension[1]) / 2);
    default: return looks.bodyExtension;
  }
}

const gene = (value: number, number = 0): Allele => Allele.numeric(value, number, 100, 1);

/** Gives a new pet the genes for how it looks: those of its breed (by its number), and of its own number. */
export function setLooksGenes(genome: Genome, breed: number, number: number, looks: Looks, palette: Palette, chance: Draws): void {
  for (const g of [Look.whole, ...ANCESTOR_GENES]) genome.setBoth(Part.looks, g, gene(breed, number));
  genome.setBoth(Part.looks, Look.size, gene(looks.defaultScales[0]));
  for (const g of NUMBER_GENES) genome.setBoth(Part.looks, g, gene(valueOf(g, looks, palette, chance)));
}
