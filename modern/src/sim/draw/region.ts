// A part of the picture as a list of rectangles, kept short: what has to be drawn again, and the parts of an
// area that mean something to its pets (its walls, its water).
export type Rect = [left: number, top: number, right: number, bottom: number];
type AnyRect = readonly number[];

/** When it has this many rectangles, a new one is always joined with another. */
const FULL = 50;
/** So many pixels may be covered needlessly by joining two rectangles. */
const WASTE = 2000;
/** Joining two that would waste more than a whole window is out of the question. */
const WINDOW = 1024 * 768;

const areaOf = ([l, t, r, b]: AnyRect): number => (r! - l!) * (b! - t!);
const isNothing = (r: AnyRect): boolean => !r[0] && !r[1] && !r[2] && !r[3];
const contains = (a: AnyRect, b: AnyRect): boolean => a[0]! <= b[0]! && a[1]! <= b[1]! && b[2]! <= a[2]! && b[3]! <= a[3]!;
const both = (a: AnyRect, b: AnyRect): Rect => [Math.min(a[0]!, b[0]!), Math.min(a[1]!, b[1]!), Math.max(a[2]!, b[2]!), Math.max(a[3]!, b[3]!)];
const overlap = (a: AnyRect, b: AnyRect): number =>
  Math.max(0, Math.min(a[2]!, b[2]!) - Math.max(a[0]!, b[0]!)) * Math.max(0, Math.min(a[3]!, b[3]!) - Math.max(a[1]!, b[1]!));

/** The method names are those the faithful version's stage, hands and toys call. */
export class Region {
  private rects: Rect[] = [];
  /** Around everything that was added. */
  bound: Rect = [0, 0, 0, 0];

  constructor(private readonly waste = WASTE) {}

  get count(): number { return this.rects.length; }
  rectList(): Rect[] { return this.rects.map((r) => [...r]); }

  clear(): void { this.rects = []; this.bound = [0, 0, 0, 0]; }
  copyFrom(other: Region): void { this.rects = other.rectList(); this.bound = [...other.bound]; }

  /** Adds a rectangle: not if it is covered already, without those it covers, and joined with another if little is wasted. */
  realAppend([x1, y1, x2, y2]: AnyRect): void {
    const rect: Rect = [Math.min(x1!, x2!), Math.min(y1!, y2!), Math.max(x1!, x2!), Math.max(y1!, y2!)];
    if (rect[0] === rect[2] || rect[1] === rect[3]) return;
    // which one to join it with: that with the least waste, and the same among those it overlaps
    let best = -1, least = WINDOW, bestOverlapping = -1, leastOverlapping = WINDOW;
    for (let i = 0; i < this.rects.length; i++) {
      const old = this.rects[i]!;
      if (contains(old, rect)) return;
      if (contains(rect, old)) { this.rects.splice(i--, 1); continue; }
      const shared = overlap(old, rect), waste = shared + areaOf(both(old, rect)) - areaOf(old) - areaOf(rect);
      if (waste < least) { least = waste; best = i; }
      if (shared && waste < leastOverlapping) { leastOverlapping = waste; bestOverlapping = i; }
    }
    if (best !== -1 && (least < this.waste || bestOverlapping !== -1 || this.rects.length >= FULL)) {
      this.realAppend(both(rect, this.rects[best]!));
      return;
    }
    this.rects.push(rect);
    this.bound = isNothing(this.bound) ? [...rect] : both(rect, this.bound);
  }
}

/** The parts of an area with a meaning, as its scene file lists them: rectangles, each for the part of a number. */
export interface HasParts { adjRegion?: readonly { list: number; rect: AnyRect }[] }

/** One part. Nothing is wasted here: the rectangles are joined only where they overlap. */
export function partOf(scene: HasParts, n: number): Region {
  const part = new Region(0);
  for (const p of scene.adjRegion ?? []) if (p.list === n) part.realAppend(p.rect);
  return part;
}

/** All of them, number -> rectangles. */
export const partsOf = (scene: HasParts): Record<number, Rect[]> =>
  Object.fromEntries([...new Set((scene.adjRegion ?? []).map((p) => p.list))].sort((a, b) => a - b)
    .map((n) => [n, partOf(scene, n)] as const).filter(([, p]) => p.count).map(([n, p]) => [n, p.rectList()]));
