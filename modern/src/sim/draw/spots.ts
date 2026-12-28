// Spots: coloured patches that lie on a ball and turn with it.
import { tdiv, xround } from '../math/petmath';
import { Edge, type Disc, type Scroll } from './discs';
import type { Vector } from './turning';

/** A spot as a body's looks (the faithful version's Linez) describe it. */
export interface SpotLooks {
  ball: number;
  /** Its size, in percent of the ball's. */
  pct: number;
  /** From the ball's middle to the spot's, of length 1. */
  dir: readonly number[];
  color: number;
  outline: number;
  fuzz: number;
  type: number;
  /** The colours a paint can changes together; -1: none. */
  group: number;
  texture: number;
  /** 1: it gets smaller toward the ball's rim and is gone behind it. 0: it keeps its size, and is pushed over the rim. */
  front: number;
  /** Both stay with the looks when the scene is made again. */
  scroll: Scroll;
  mem: SpotMemory;
}

/** Where a spot that keeps its size was drawn last, and on a ball of which size. */
export interface SpotMemory { onSize: number; x: number; y: number; size: number }
export const newSpotMemory = (): SpotMemory => ({ onSize: -1, x: 0, y: 0, size: -1 });

type Place = Pick<Disc, 'x' | 'y' | 'size'>;

export class Spot {
  readonly group: number;
  constructor(readonly looks: SpotLooks) { this.group = looks.group; }

  /** From the ball's middle to the spot's, before the ball is turned. */
  fromMiddle(ballSize: number): Vector {
    const [x, y, z] = this.looks.dir as Vector, k = tdiv(ballSize, 2) / Math.sqrt(z * z + y * y + x * x);
    return [xround(k * x), xround(k * y), xround(k * z)];
  }

  /**
   * Where it is on the ball, `v` being the turned `fromMiddle`; null: not seen.
   *
   * A spot that keeps its size is put on the ball's middle from where it was drawn `last`. That should not
   * matter, but halves are rounded toward 0, so in whole pixels it can be one off, by what was drawn before
   * (OB-530). Without `last` it always starts from the same place.
   */
  place(ball: Place, v: Vector, scale: number, last: SpotMemory | null): Place | null {
    const r = tdiv(ball.size, 2), full = tdiv(this.looks.pct * ball.size, 100), [vx, vy, vz] = v;
    const keepsSize = !this.looks.front;
    const spot: Place = { x: 0, y: 0, size: full };
    if (!keepsSize) {
      if (vz >= 0) return null;
      spot.size = tdiv(full * Math.min(r, -vz), r);
      if (spot.size <= 1) return null;
    } else if (last && last.onSize === ball.size) Object.assign(spot, { x: last.x, y: last.y, size: last.size });
    const remember = (): void => { if (keepsSize && last) Object.assign(last, spot, { onSize: ball.size }); };

    const middle = (side: number, wide: number): number => tdiv(2 * side + wide + scale, 2);
    spot.x += middle(ball.x, ball.size) - middle(spot.x, spot.size);
    spot.y += middle(ball.y, ball.size) - middle(spot.y, spot.size);
    remember();
    if (vz <= 0) { spot.x += vx; spot.y += vy; } else {
      if (!vx && !vy) return null;
      const far = Math.sqrt(vx * vx + vy * vy);                              // behind the rim: moved out over it
      spot.x += xround((vx * (r + vz)) / far); spot.y += xround((vy * (r + vz)) / far);
    }
    remember();
    return spot;
  }

  /** `colour`: its own, or the one it is painted with, shaded. */
  disc(place: Place, colour: number): Disc {
    const { type, outline, fuzz, scroll } = this.looks, plain = type === Edge.None || type === Edge.Shine;
    return { ...place, edge: type, colour, outline: plain ? -1 : outline, rough: fuzz, texture: null, scroll };
  }

  // ------------------------------------------------------------------ what paint.js asks to find the spot under the paint can

  private readonly hit = { rect: [0, 0, 0, 0] };
  update(ballSize: number): [{ rect: number[] }, Vector] { return [this.hit, this.fromMiddle(ballSize)]; }
  calcBounds(v: Vector, [left, top, right]: readonly number[]): boolean {
    const p = this.place({ x: left!, y: top!, size: right! - left! - 1 }, v, 1, this.looks.mem);
    if (p) this.hit.rect = [p.x, p.y, p.x + p.size + 1, p.y + p.size + 1];
    return p !== null;
  }
}
