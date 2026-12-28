// Which sprite lies in front of which: the lower one stands on the ground, the nearer it is.
import type { Rect } from '../mind/sprites';
import { overlap } from '../toys/geometry';

export interface Sorted {
  readonly id: string;
  readonly rect: Rect;
  /** Counts as so much lower. */
  readonly z: number;
  /** It may also change places with what it covers. Cleared when that is done. */
  flag?: boolean;
  /** The sprite it has a fixed place beside, and which. */
  readonly zfix?: string | null;
  readonly zmode?: number | null;
}

const Beside = { Before: 0, RightBefore: 1, RightAfter: 2, After: 3 } as const;

function toItsPlace(list: Sorted[], i: number): void {
  const s = list[i]!, at = list.findIndex((o) => o.id === s.zfix);
  if (at === i || at === -1) return;
  let to = i;
  if (s.zmode === Beside.Before && i > at) to = at;
  else if (s.zmode === Beside.After && i < at) to = at;
  else if (s.zmode === Beside.RightBefore) to = i > at ? at : at - 1;
  else if (s.zmode === Beside.RightAfter) to = i < at ? at : at + 1;
  if (to === i) return;
  list.splice(i, 1);
  list.splice(to, 0, s);
}

/** From the farthest to the nearest. `height`: how high above the ground something flies. `all`: also those that cover each other change places. */
export function byDepth<S extends Sorted>(sprites: readonly S[], all = false, height: (s: S) => number = () => 0): S[] {
  const list = [...sprites], n = list.length, nearness = (s: S): number => s.rect[3] + height(s) + s.z;
  for (let pass = 0; pass < n; pass++) for (let i = 1; i < n; i++) {
    const far = list[i - 1]!, near = list[i]!;
    if ((all || far.flag || near.flag || !overlap(far.rect, near.rect)) && nearness(near) < nearness(far)) { list[i - 1] = near; list[i] = far; }
  }
  const here = new Set(list.map((s) => s.id)), fixed = new Set(list.filter((s) => s.zfix != null && here.has(s.zfix)).map((s) => s.id));
  // (after each the search starts again, at the second: the first is only looked at once)
  for (let i = 0; i < n && fixed.size; i++) if (fixed.delete(list[i]!.id)) { toItsPlace(list, i); i = 0; }
  for (const s of list) s.flag = false;
  return list;
}
