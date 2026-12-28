// Whole-number arithmetic the pets' bodies are computed with. Angles are 256 to a full turn.
import type { SessionContext } from '../context';

/**
 * The one stream of random numbers that the faithful version draws everything from. This game has it for the few places that still ask a scene or a pet for its `rng` (whatever is new asks
 * `draws`, src/sim/context.ts).
 */
export class PortNumbers {
  /** Where it stands: one made with this goes on in the same way. */
  s: number;
  constructor(seed = 1) { this.s = seed >>> 0; }
  srand(seed: number): void { this.s = seed >>> 0; }
  /** 0 .. 0x7fff */
  rand(): number {
    this.s = (Math.imul(this.s, 214013) + 2531011) >>> 0;
    return (this.s >>> 16) & 0x7fff;
  }
}
/** Milliseconds, as the game's clock has them: the session's start plus its frames. */
export const timeGetTime = (run: { readonly tick: number; readonly session?: (Partial<SessionContext> & { readonly uptime?: number }) | null }): number =>
  (run.session?.uptime ?? 0) + run.tick * (run.session?.frameMs ?? 30);

export const s16 = (v: number): number => ((v + 0x8000) & 0xffff) - 0x8000;
export const s8 = (v: number): number => ((v + 0x80) & 0xff) - 0x80;
export const s32 = (v: number): number => v | 0;

/** Division of whole numbers, rounded toward zero. Never -0: a texture's angle is taken from the sign. */
export const tdiv = (a: number, b: number): number => Math.trunc(a / b) + 0;

/** To the nearest whole number, halves away from zero. */
export const xround = (x: number): number => (x < 0 ? -Math.floor(0.5 - x) : Math.floor(x + 0.5)) + 0;

/** Into -128..128. */
export function normAngle(a: number): number {
  if (a < -128) return a + (((127 - a) >>> 8) << 8);
  if (a > 128) return a - (((a + 127) >>> 8) << 8);
  return a;
}

export const TWO_PI = 2 * Math.PI;

/** Cosine and sine times 256, for the angles -128..128 (at index 0..256). */
export const COS = Int32Array.from({ length: 257 }, (_, i) => xround(Math.cos((i - 128) * Math.PI / 128) * 256));
export const SIN = Int32Array.from({ length: 257 }, (_, i) => xround(Math.sin((i - 128) * Math.PI / 128) * 256));
export const cosT = (a: number): number => COS[a + 128]!;
export const sinT = (a: number): number => SIN[a + 128]!;

/** The angle of a direction; 0 for none. */
export const atanAngle = (y: number, x: number): number => xround(Math.atan2(y, x) * 256 / TWO_PI);
