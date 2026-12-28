// What a body's scripts can reach outside of the body: other sprites, the screen, the player.
import { draws, type Draws, type HasSession } from '../context';
import type { Rect } from './frames';
import type { ScriptPlayer } from './script-player';

export const CURSOR = 'cursor';

/** A sprite as the scripts see it: the player's hand, one of the scene, or a body itself, which has its sprite in `s`. */
export type Target = typeof CURSOR | { rect: Rect; pet?: { vm?: ScriptPlayer } } | { s: { rect: Rect }; rect?: undefined; pet?: undefined };

/** Nobody in particular, where a sprite is looked at: the upper left corner. */
export const NO_SPRITE: Target = Object.freeze({ rect: [0, 0, 0, 0] as Rect });

/** The random numbers the faithful version's modules hand on. */
export type PortRng = HasSession & { rand(): number };

/** Scripts name a sprite by a number: the hand, the other pet, or one of the session's by its own number (100 or more). */
const HAND = 1, OTHER_PET = 3, FIRST_OF_SESSION = 100;
/** Numbers for those that have none. */
const MADE_UP = 0x7000;

export class Env {
  readonly draws: Draws;
  /** The rectangle pets can be in. */
  screen: () => readonly number[] = () => [0, 0, 640, 480];
  /** Does the pet sound like a grown one (a young one sometimes does)? And the pet it would do something with. The brain sets these. */
  adultFn: (() => boolean) | null = null;
  otherFn: (() => Target | null) | null = null;
  /** 0 in a screen saver. */
  shl30 = 1;
  /** The body only tries something out (align.ts, goalexec.js): nobody must hear or see it. */
  envSaved: 0 | 1 = 0;
  private readonly byNumber = new Map<number, Target>();
  private readonly numberOf = new Map<Target, number>();
  private nextMadeUp = MADE_UP;

  /** All bodies draw from one stream for now; a pet gets its own when the pet's sprite is ours. */
  constructor(readonly rng: PortRng) { this.draws = draws(rng, 'body/scripts'); }

  /** The number for a sprite that a script is told about; `own`: its own in the session, if it has one. */
  sessionId(sprite: Target, own: number | null = null): number {
    let n = this.numberOf.get(sprite);
    if (n === undefined) {
      n = own ?? 0;
      if (n < FIRST_OF_SESSION || this.byNumber.has(n)) {
        while (this.byNumber.has(this.nextMadeUp)) this.nextMadeUp++;
        n = this.nextMadeUp++;
      }
      this.byNumber.set(n, sprite);
      this.numberOf.set(sprite, n);
    }
    return n;
  }

  sprite(n: number): Target | null {
    if (n >= FIRST_OF_SESSION) return this.byNumber.get(n) ?? null;
    return n === HAND ? CURSOR : n === OTHER_PET ? this.otherFn?.() ?? null : null;
  }

  /** The scripts of the pet this one would do something with. */
  partner(): ScriptPlayer | null {
    const p = this.otherFn?.() ?? null;
    return p !== null && p !== CURSOR ? p.pet?.vm ?? null : null;
  }
}
