// The ground of a scene: a grid that says what each spot is made of, and for every column how far down
// the floor reaches for what lies there (the "horizon": the bottom edge of a toy at rest).
import { tdiv } from '@/sim/math/petmath';
import type { Rect } from '@/sim/mind/sprites';
import { clamp } from './geometry';

/** The scene's file (Area/<name>/SRF). */
export interface GroundFile { readonly cellSize: number; readonly cols: number; readonly map: ArrayLike<number>; readonly horizon: number[] }

/** What spots are made of. The game numbers them only; the words go by where they are. */
export const Spot = { dirt: 1, grass: 2, floor: 3, carpet: 5, cloth: 6, stone: 8, sand: 11, water: 12, wall: 13, sky: 14 } as const;
/** How much of their speed things keep when they hit it, over 100. */
const BOUNCE: Partial<Record<number, number>> = { [Spot.dirt]: 0.005, [Spot.grass]: 0.005, [Spot.carpet]: 0.005, [Spot.floor]: 0.01, [Spot.stone]: 0.01 };

export class SurfaceMap {
  constructor(readonly srf: GroundFile, readonly pp: Rect) {}

  /** The column of a place, the nearest one for a place outside. */
  private column(x: number): number {
    const [left, , right] = this.pp;
    return tdiv(Math.min(clamp(x, left, right), right - 1), this.srf.cellSize);
  }

  /** The kind of ground at a place, the nearest one for a place outside. */
  kindAt(x: number, y: number): number {
    const [, top, , bottom] = this.pp;
    const row = tdiv(Math.min(clamp(y, top, bottom), bottom - 1), this.srf.cellSize);
    return this.srf.map[row * this.srf.cols + this.column(x)]!;
  }

  horizonAt(x: number): number { return this.srf.horizon[this.column(x)]!; }

  /** The lowest the floor reaches between two places. */
  lowestHorizon(left: number, right: number): number {
    let lowest = -1;
    for (let c = this.column(left); c <= this.column(right); c++) lowest = Math.max(lowest, this.srf.horizon[c]!);
    return lowest;
  }

  /** The middle of all columns. */
  meanHorizon(): number {
    const { horizon, cols } = this.srf;
    let sum = 0;
    for (let c = 0; c < cols; c++) sum += horizon[c]!;
    return cols ? Math.trunc(sum / cols) : 0;
  }

  /** What is left of `amount` after a bounce here; 0 where the ground has nothing to say about it. */
  bouncey(x: number, y: number, amount: number): number { return amount * (BOUNCE[this.kindAt(x, y)] ?? 0); }
}
