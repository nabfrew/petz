// What a pet inherits. A pet has two sets of genes, one from each parent; what it is like (character.ts)
// and what it looks like are made of the two.
import type { Draws } from '@/sim/context';
import { Attr, Trait } from './words';

const half = (n: number): number => Math.trunc(n / 2);

/** One gene: a number, or a set of things. */
export class Allele {
  /**
   * value: 0..100, -1 for "does not matter"; for a set (`kind`) every bit stands for one thing.
   * spread: how far another may be off and still be about right. weight: how much it counts.
   * b10, b11: only passed on. (2 was to turn a gene round, 1 in b11 to blot it out; none has them.)
   */
  constructor(public value = -1, public spread = 0, public weight = 100, public b10 = 1, public b11 = 0, public kind = false) {}
  static numeric(value: number, spread: number, weight: number, b10: number, b11 = 0): Allele { return new Allele(value, spread, weight, b10, b11); }
  /** A set of these. */
  static set(...things: number[]): Allele { return new Allele(things.reduce((bits, n) => bits | (1 << n), 0), 0, 100, 1, 0, true); }

  /** A gene like this one, to pass on. */
  copy(): Allele { return new Allele(this.value, this.kind ? 0 : this.spread, this.weight, this.b10, this.b11, this.kind); }
  assign(from: Allele): void {
    const { value, spread, weight, b10, b11, kind } = from;
    Object.assign(this, kind ? { value, weight, b10, b11, kind } : { value, spread, weight, b10, b11, kind });
  }
  center(): number { return this.value; }
  /** For a set: whether a thing is in it; the first one that is. */
  hasState(n: number): boolean { return this.value === -1 || (this.value & (1 << n)) !== 0; }
  pickState(): number { return this.value === -1 ? -1 : 31 - Math.clz32(this.value & -this.value); }
}

/** What has become of two genes: a side of the pet itself. */
export class DataValue extends Allele {
  /** How far it has drifted from what the pet was born with, and how fast it was to drift back. Nothing drifts. */
  offset = 0;
  rate = 60;
  constructor(value = -1, spread = 0, kind = false, weight = 100, b10 = 1, b11 = 0) { super(value, spread, weight, b10, b11, kind); }
  override center(): number { return this.offset + this.value; }
  /** How well two go together, 0..100; 50 when it does not matter. */
  overlap(other: DataValue): number {
    if (this.value === -1 || other.value === -1) return 50;
    if (this.kind) return other.value & this.value ? 100 : 0;
    const apart = Math.abs(this.center() - other.center());
    return Math.max(0, 100 - Math.trunc((apart * 100) / (other.spread + this.spread + 1)));
  }
}

/** What two genes make: one of them, the middle, or something in between; for sets, both together. */
function combine(chance: Draws, a: Allele, b: Allele): DataValue {
  const made = new DataValue(-1, 0, a.kind);
  if (a.value === -1 || b.value === -1) {
    const only = a.value === -1 ? b : a;
    made.value = only.value;
    if (!a.kind) made.spread = only.spread;
  } else if (a.kind) made.value = a.value | b.value;
  else {
    const [low, high] = a.value < b.value ? [a.value, b.value] : [b.value, a.value];
    if (chance.percent(50)) made.value = chance.percent(50) ? a.value : b.value;
    else made.value = chance.percent(25) ? chance.range(low, high) : half(low + high);
    made.spread = half(a.spread + b.spread);
  }
  made.weight = half(a.weight + b.weight);
  made.b10 = chance.percent(50) ? a.b10 : b.b10;
  return made;
}

/** The three parts of a set of genes: what it likes in things (by Attr and Taste), its traits (by Trait), its looks. */
export const Part = { likes: 0, traits: 1, looks: 2 } as const;
type Genes = [likes: Allele[], traits: Allele[], looks: Allele[]];

/** Peculiarities, kept behind the attributes of things that a pet can like. All are sets of one. */
export const Taste = {
  /** What makes it purr: see `Pleasure`; from 8 to 24 it is a walk of its own. */
  pleasure: 37,
  /** What catnip does to it. */
  catnip: 38,
  /** When it eats what it does not like all the same: 1 never, 2 when it is wet, 3 near something soft to lie on, 4 on catnip. */
  coaxing: 39,
  /** How hungry it has to be to eat anything: a number, like the attributes. */
  notPicky: 40,
} as const;
const N_LIKES = 41, N_LOOKS = 25, N_TRAITS = Object.keys(Trait).length;
/** These, and the peculiarities, are sets. */
export const SETS: readonly number[] = [0, 1, Attr.kind, 3, 4, Attr.body, Attr.color, Attr.stuff, Taste.pleasure, Taste.catnip, Taste.coaxing];

const many = (n: number, gene = (_i: number): Allele => new Allele()): Allele[] => Array.from({ length: n }, (_, i) => gene(i));
const blank = (): Genes => [many(N_LIKES, (i) => (SETS.includes(i) ? new Allele(-1, 0, 100, 1, 0, true) : new Allele())), many(N_TRAITS), many(N_LOOKS)];

export class Genome {
  a: Genes = blank();
  b: Genes = blank();
  setBoth(part: number, i: number, gene: Allele): void { this.a[part]![i]!.assign(gene); this.b[part]![i]!.assign(gene); }
  /** What a pet with these genes is like. */
  express(chance: Draws, part: typeof Part.likes | typeof Part.traits): DataValue[] { return this.a[part].map((gene, i) => combine(chance, gene, this.b[part][i]!)); }
}
