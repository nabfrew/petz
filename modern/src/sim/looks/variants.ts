// Many things in a description come in several variants ("#3 ... #2 ... #1 ... ##": three coats, say), and
// each pet has one of each. Which one: for the game's own fixed looks (the garments, and the breeds as they
// are before a pet is made of them) that is worked out when the game is built (src/bake/looks.ts) and just
// looked up here. For a pet it follows from the number that is kept in its file.

/** How a block of variants is headed. */
export interface Block {
  /** How many variants there are. */
  count: number;
  /**
   * Blocks with the same letter, in all the files of a pet, are chosen alike, so that things that belong together
   * come together. A digit is the block of that place in the file (from 0). None: the block has a choice of its own.
   */
  mark: string;
}

/** Chooses the variants of one file, block after block: 1 is the last in the file, `count` the first. */
export type Chooser = (block: Block) => number;

/** The chosen variants that were worked out when the game was built: by the number they came from, then by file. */
export type BakedLooks = Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;

let baked: BakedLooks = {};
/** Without them everything looks the same, but is worked out from the numbers. */
export function useBakedLooks(looks: BakedLooks | null): void { baked = looks ?? {}; }

const fileName = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1).toUpperCase();

/** Chooses for each file of a body or garment. */
export interface Choices { forFile(path: string): Chooser }

/** The variants that go with a number. */
export class Variants implements Choices {
  private kept: KeptNumber | null = null;
  constructor(private readonly number: number) {}

  forFile(path: string): Chooser {
    const chosen = baked[this.number]?.[fileName(path)];
    if (!chosen) return (this.kept ??= new KeptNumber(this.number)).forFile();
    let i = 0;
    return () => chosen[i++] ?? 1;
  }
}

/**
 * The faithful version's pet files, and the original's, keep one number for all of a pet's variants, and the original's generator
 * makes them out of it: a number for each letter, and in every file the same sequence for the blocks without one. So
 * every new pet still gets a number, and its variants from it; but its own file says which they are (ChosenVariants).
 */
export class KeptNumber {
  /** One for each letter. */
  readonly letters: readonly number[];
  private readonly sequence: number[] = [];
  private state: number;

  constructor(number: number) {
    this.state = number + 1;
    this.letters = Array.from({ length: 26 }, () => this.draw()).reverse();
    this.state = number;
  }

  private draw(): number {
    this.state = (Math.imul(this.state, 214013) + 2531011) >>> 0;
    return (this.state >>> 18) & 0x1fff;
  }

  /** The number for the block in that place of a file. */
  at(place: number): number {
    while (this.sequence.length <= place) this.sequence.push(this.draw());
    return this.sequence[place]!;
  }

  forFile(): Chooser {
    let place = 0;
    return ({ count, mark }) => {
      const number = mark === '' ? this.at(place++) : /\d/.test(mark) ? this.at(Number(mark)) : this.letters[mark.toLowerCase().charCodeAt(0) - 97] ?? 0;
      return (number % count) + 1;
    };
  }
}

/** The variants a pet has, as its file says them. */
export interface ChosenVariants {
  /** By letter, so that `choice` gives the variant for every number of variants that the breed's blocks with it have. */
  readonly letters: Readonly<Record<string, number>>;
  /** By file (name in capitals): of each block without a letter, in their order. */
  readonly places: Readonly<Record<string, readonly number[]>>;
}

const choice = (number: number, count: number): number => ((number - 1) % count) + 1;
const isLetter = (mark: string): boolean => /[a-z]/i.test(mark);

export class Chosen implements Choices {
  constructor(private readonly variants: ChosenVariants) {}
  forFile(path: string): Chooser {
    const places = this.variants.places[fileName(path)] ?? [];
    let place = 0;
    // (what a breed has got since the pet was written down: its plain variant, the last)
    return ({ count, mark }) => choice((isLetter(mark) ? this.variants.letters[mark.toUpperCase()] : places[place++]) ?? 1, count);
  }
}

const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));

/** Listens to which variants of its files a pet gets by a number, to write them down. */
export class Noted implements Choices {
  private readonly kept: KeptNumber;
  private readonly counts: Record<string, number> = {};
  private readonly places: Record<string, readonly number[]> = {};
  constructor(number: number) { this.kept = new KeptNumber(number); }

  forFile(path: string): Chooser {
    const choose = this.kept.forFile(), own: number[] = [];
    return (block) => {
      const chosen = choose(block), mark = block.mark.toUpperCase();
      if (isLetter(mark)) { const had = this.counts[mark] ?? 1; this.counts[mark] = (had * block.count) / divisor(had, block.count); }
      else { own.push(chosen); this.places[fileName(path)] = own; }
      return chosen;
    };
  }

  get variants(): ChosenVariants {
    const letters = Object.entries(this.counts).sort(([a], [b]) => (a < b ? -1 : 1)).map(([mark, count]) => [mark, (this.kept.letters[mark.charCodeAt(0) - 65]! % count) + 1]);
    return { letters: Object.fromEntries(letters) as Record<string, number>, places: this.places };
  }
}
