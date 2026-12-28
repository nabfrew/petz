// BUILD TIME ONLY. The original's MSVCRT rand() (the faithful version's petmath.js MsvcRand):
// holdrand = holdrand * 214013 + 2531011; rand = (holdrand >> 16) & 0x7FFF.
//
// The original derived some data from fixed or stored seeds: a breed's LNZ variant choices
// (`srand(seed)` per file, letters from `srand(seed + 1)`), the
// clothes' per-species seeds, the toys' `srand(0)` script tables. The bake step resolves those once with this generator and writes the results into the data.
// The game reads the baked results and never runs this: nothing outside
// src/bake may import it.
export class MsvcRand {
  private s: number;
  draws = 0;

  constructor(seed = 1) {
    this.s = seed >>> 0;
  }

  srand(seed: number): void {
    this.s = seed >>> 0;
  }

  rand(): number {
    this.s = (Math.imul(this.s, 214013) + 2531011) >>> 0;
    this.draws++;
    return (this.s >>> 16) & 0x7fff;
  }

  /** The game's crand(n) idiom: (rand() >> 2) % n. */
  crand(n: number): number {
    return (this.rand() >> 2) % n;
  }
}
