// What balls of every size look like in whole pixels: where each row starts and how long it is, smooth and
// with a ragged edge. Worked out once, at the start; the same size is therefore always equally ragged.
import { roughness, type PortRng } from './rough';

/** A ball is at most this many pixels wide. */
export const WIDEST = 127;
const SIZES = 129;
/** The strongest raggedness. */
export const ROUGHEST = 7;

/** The place of a ball's lowest row among the rows of all sizes. */
export const firstRow = (size: number): number => ((size - 1) * size) / 2;
const ROWS = firstRow(SIZES + 1);

/** The area under a circle of that radius from its middle to x. */
const under = (x: number, radius: number): number => Math.sqrt(radius * radius - x * x) * (x * 0.5) + Math.asin(x / radius) * radius * radius * 0.5;

/** Row for row from the bottom, how far a smooth ball's edge is from the side: up to the first pixel that is at least half inside. */
function smoothRows(): Int16Array {
  const rows = new Int16Array(ROWS);
  for (let size = 2; size <= SIZES; size++) {
    const at = firstRow(size), radius = size * 0.5, half = (size + 1) >> 1;
    for (let row = 0; row < half; row++) {
      const above = radius - (row + 1), start = -Math.sqrt(radius * radius - above * above);
      let x = Math.floor(start + radius);
      if (above >= 0) {
        let inside = under(x + 1 - radius, radius) - under(start, radius) - above;
        while (inside < 0.5) { x++; inside = under(x + 1 - radius, radius) - under(x - radius, radius) - above; }
      }
      rows[at + row] = rows[at + size - 1 - row] = x;
    }
  }
  return rows;
}

export class Outlines {
  /** How long each row is. A ragged edge moves a row as a whole: it sticks out on one side by what it lacks on the other. */
  readonly length = new Int16Array(ROWS);
  /** For each raggedness (0: smooth), where each row starts. */
  readonly start: readonly Int16Array[];

  constructor(rng: PortRng) {
    const smooth = smoothRows(), start = this.start = [smooth, ...Array.from({ length: ROUGHEST }, () => new Int16Array(ROWS))];
    const random = roughness(rng, 'edges');
    for (let size = 1, i = 0; size <= SIZES; size++) {
      const most = ((size + 1) >> 1) - 1;
      for (let row = 0; row < size; row++, i++) {
        this.length[i] = size - 2 * smooth[i]!;
        for (let k = 1; k <= ROUGHEST; k++) {
          const by = Math.min(most, k);
          start[k]![i] = smooth[i]! + random.int(by + 1) - (by >> 1);
        }
      }
    }
  }
}
