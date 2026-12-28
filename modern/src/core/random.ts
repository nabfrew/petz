// The game's random numbers: xoshiro128** streams, seeded through splitmix32.
//
// Unlike the original (one global MSVCRT rand() stream that everything draws from), each
// subsystem draws from its own named stream: `root.fork('brain/pet-3')`. A fork depends only on
// its parent's seed and its label, never on how many numbers anyone has drawn, so adding or
// removing a draw in one place cannot shift the numbers anywhere else. Tests pin behaviour, not
// draw order.
//
// The original's generator survives only at build time, to bake the data that the original
// derived from fixed seeds (src/bake/msvc-rand.ts). Nothing the game runs may import it.

/** A stream's whole state, for save games. */
export type RngState = readonly [number, number, number, number];

const splitmix32 = (x: number): number => {
  x = (x + 0x9e3779b9) | 0;
  let z = x;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
};

/** FNV-1a over the label's UTF-16 code units. */
const hashLabel = (label: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));

export class Rng {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;

  /** A stream from a 32-bit seed. The same seed always gives the same stream. */
  constructor(readonly seed: number) {
    let x = seed >>> 0;
    this.a = x = splitmix32(x);
    this.b = x = splitmix32(x);
    this.c = x = splitmix32(x);
    this.d = splitmix32(x);
    if ((this.a | this.b | this.c | this.d) === 0) this.d = 1; // xoshiro's one forbidden state
  }

  /** A seed for a new session (the only place real entropy enters). */
  static freshSeed(): number {
    const u = new Uint32Array(1);
    globalThis.crypto.getRandomValues(u);
    return u[0]!;
  }

  /** The child stream `label` of this stream (independent of what this stream has drawn). */
  fork(label: string): Rng {
    return new Rng(splitmix32(this.seed ^ hashLabel(label)));
  }

  /** The next uniform 32-bit unsigned integer. */
  next(): number {
    const r = Math.imul(rotl(Math.imul(this.b, 5), 7), 9) >>> 0;
    const t = this.b << 9;
    this.c ^= this.a;
    this.d ^= this.b;
    this.b ^= this.c;
    this.a ^= this.d;
    this.c ^= t;
    this.d = rotl(this.d, 11);
    return r;
  }

  /** Uniform in [0, 1). */
  float(): number {
    return this.next() / 0x1_0000_0000;
  }

  /** Uniform integer in [0, n), without modulo bias. n in 1 .. 2^32. */
  int(n: number): number {
    if (!(n >= 1 && n <= 0x1_0000_0000) || !Number.isInteger(n)) throw new RangeError(`int(${n})`);
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
    for (;;) {
      const v = this.next();
      if (v < limit) return v % n;
    }
  }

  /** Uniform integer in [lo, hi], both included. */
  range(lo: number, hi: number): number {
    return lo + this.int(hi - lo + 1);
  }

  /** True with probability p (the original's percentChance(k) is chance(k / 100)). */
  chance(p: number): boolean {
    return this.float() < p;
  }

  /** One element of a non-empty list. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick from an empty list');
    return items[this.int(items.length)]!;
  }

  state(): RngState {
    return [this.a, this.b, this.c, this.d];
  }

  /** Continue a saved stream exactly where it stopped. */
  static restore(seed: number, s: RngState): Rng {
    const r = new Rng(seed);
    [r.a, r.b, r.c, r.d] = s;
    return r;
  }
}
