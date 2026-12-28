// Drawing the lines of a playscene (files/scene-file.ts): what becomes of their points when the player takes hold of them.
import type { Point, Rect } from '../mind/sprites';
import { isInside } from '../rooms/outlines';

/** The picture's size in the game. */
export const WIDE = 1024, HIGH = 768;
/**
 * line: from one side to the other, its points stay in their order (the horizon); box: stays one (ledges, mouse holes);
 * free: a closed line of any shape (areas); path: a line of any shape that something goes along, up to the picture's edges.
 */
export type Kind = 'line' | 'box' | 'free' | 'path';
export type Points = readonly Point[];

/** The last point is the first one again, as the original writes them. */
const isClosed = (points: Points): boolean => points.length > 2 && same(points[0]!, points[points.length - 1]!);
const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1];
/** Those that can be taken hold of. */
export const corners = (points: Points): Points => (isClosed(points) ? points.slice(0, -1) : points);
const closed = (points: Points, like: Points): Points => (isClosed(like) ? [...points, points[0]!] : points);

export const boxAt = ([left, top, right, bottom]: Rect): Points => [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]];
export const FIRST_HORIZON: Points = [[0, 256], [WIDE, 256]];

const between = (n: number, least: number, most: number): number => Math.max(least, Math.min(most, Math.round(n)));
/** (The game takes a point at 0, 0 for none: nothing is drawn in the uppermost line.) */
const TOP = 1;
const inPicture = ([x, y]: Point, right = WIDE - 1): Point => [between(x, 0, right), between(y, TOP, HIGH - 1)];
/** What goes along a path comes in from outside when it begins at the very edge: a point near the edge is put there. */
const NEAR_EDGE = 12;
const toEdge = (n: number, most: number): number => { const at = between(n, 0, most); return at < NEAR_EDGE ? 0 : at > most - NEAR_EDGE ? most : at; };
const placed = (at: Point, kind: Kind): Point => (kind === 'path' ? [toEdge(at[0], WIDE), toEdge(at[1], HIGH)] : inPicture(at, kind === 'line' ? WIDE : WIDE - 1));

/** Whether each side is level or upright, so that it can stay a box. */
function isBox(points: Points): boolean {
  const all = corners(points);
  return isClosed(points) && all.length === 4 && all.every(([x, y], i) => { const [x2, y2] = all[(i + 1) % 4]!; return (x === x2) !== (y === y2); });
}
/** A box is never flatter than this: its sides could not be told apart any more. */
const THINNEST = 2;

/** One corner is dragged there. */
export function moveCorner(points: Points, i: number, to: Point, kind: Kind): Points {
  const all = corners(points), from = all[i]!;
  if (kind === 'box' && isBox(points)) {
    const [ox, oy] = all[(i + 2) % 4]!, at = inPicture(to);
    const x = from[0] < ox ? Math.min(at[0], ox - THINNEST) : Math.max(at[0], ox + THINNEST), y = from[1] < oy ? Math.min(at[1], oy - THINNEST) : Math.max(at[1], oy + THINNEST);
    return closed(all.map((p): Point => [p[0] === from[0] ? x : p[0], p[1] === from[1] ? y : p[1]]), points);
  }
  let at = placed(to, kind);
  if (kind === 'line') {
    // its ends stay at the sides of the picture; one that is drawn from the right to the left is left alone
    const before = all[i - 1], after = all[i + 1];
    if (!before || !after) at = [from[0], at[1]];
    else if (before[0] < from[0] && from[0] < after[0]) at = [between(at[0], before[0] + 1, after[0] - 1), at[1]];
  }
  return closed(all.map((p, k) => (k === i ? at : p)), points);
}

/** All of it is dragged, as far as the picture goes. Of a horizon only the height changes. */
export function moveAll(points: Points, by: Point, kind: Kind): Points {
  const all = corners(points), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const within = (n: number, least: number, most: number, end: number, start: number): number => Math.round(Math.max(Math.min(n, Math.max(0, end - most)), Math.min(0, start - least)));
  const isPath = kind === 'path', dx = kind === 'line' ? 0 : within(by[0], Math.min(...xs), Math.max(...xs), isPath ? WIDE : WIDE - 1, 0), dy = within(by[1], Math.min(...ys), Math.max(...ys), isPath ? HIGH : HIGH - 1, isPath ? 0 : TOP);
  return points.map(([x, y]): Point => [x + dx, y + dy]);
}

/** A picture is dragged; its middle stays in the scene. */
export function moveBox([left, top, right, bottom]: Rect, [x, y]: Point): Rect {
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2], dx = Math.round(Math.max(-cx, Math.min(WIDE - cx, x))), dy = Math.round(Math.max(-cy, Math.min(HIGH - cy, y)));
  return [left + dx, top + dy, right + dx, bottom + dy];
}

/** Between two corners, the one of that number and the next: where a new one can be made. */
export function middles(points: Points, kind: Kind): Points {
  if (kind === 'box') return [];
  const all = corners(points), n = (kind === 'free' && all.length > 2) || isClosed(points) ? all.length : all.length - 1;
  return Array.from({ length: Math.max(0, n) }, (_, i): Point => { const a = all[i]!, b = all[(i + 1) % all.length]!; return [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)]; });
}
export function addCorner(points: Points, after: number, at: Point, kind: Kind = 'free'): Points {
  const all = corners(points);
  return closed([...all.slice(0, after + 1), placed(at, kind), ...all.slice(after + 1)], points);
}
/** A corner is dropped on the one beside it: it goes. (The ends of a line, and the last three of a shape, stay.) */
const ONTO = 14;
export function dropped(points: Points, i: number, kind: Kind): Points {
  const all = corners(points), n = all.length;
  const isOpen = kind === 'path' && !isClosed(points);
  if (kind === 'box' || (kind === 'line' ? i < 1 || i > n - 2 : n < (isOpen ? 3 : 4))) return points;
  const [x, y] = all[i]!, beside = isOpen ? [all[i - 1], all[i + 1]] : [all[(i + n - 1) % n], all[(i + 1) % n]], isOnto = beside.some((p) => p && Math.hypot(p[0] - x, p[1] - y) < ONTO);
  return isOnto ? closed(all.filter((_, k) => k !== i), points) : points;
}

/** What the player takes hold of. */
export type Hold = { readonly shape: number; readonly part: 'corner' | 'middle'; readonly at: number } | { readonly shape: number; readonly part: 'all' };
/** `reach`: so near is near enough to a corner. The chosen shape comes first, then those on top. */
export function holdAt(shapes: readonly Points[], chosen: number, at: Point, reach: number, kind: Kind): Hold | null {
  const order = [chosen, ...shapes.map((_, i) => shapes.length - 1 - i)].filter((i, k, all) => shapes[i] && all.indexOf(i) === k);
  const far = (p: Point): number => Math.hypot(p[0] - at[0], p[1] - at[1]);
  for (const shape of order) {
    const its = shapes[shape]!, isChosen = shape === chosen, near = nearestOf(corners(its), far, reach);
    if (near >= 0) return { shape, part: 'corner', at: near };
    const middle = isChosen ? nearestOf(middles(its, kind), far, reach) : -1;
    if (middle >= 0) return { shape, part: 'middle', at: middle };
    if (isChosen && isHeld(its, at, far, reach, kind)) return { shape, part: 'all' };
  }
  const shape = order.find((i) => isHeld(shapes[i]!, at, far, reach, kind));
  return shape === undefined ? null : { shape, part: 'all' };
}
function nearestOf(points: Points, far: (p: Point) => number, reach: number): number {
  let best = -1, least = reach;
  points.forEach((p, i) => { const d = far(p); if (d <= least) { least = d; best = i; } });
  return best;
}
function isHeld(points: Points, [x, y]: Point, far: (p: Point) => number, reach: number, kind: Kind): boolean {
  if (kind !== 'line' && kind !== 'path' && isInside(points, x, y, true)) return true;
  return points.some((b, i) => {
    const a = points[i - 1];
    if (!a) return points.length === 1 && far(b) <= reach;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]], length = dx * dx + dy * dy, t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
    return far([a[0] + t * dx, a[1] + t * dy]) <= reach;
  });
}

/** For a new one: that size, somewhere in the picture where none of the others begins. */
export function placeFor([w, h]: Point, top: number, others: readonly Points[]): Points {
  const STEP = 40, start = between(top, TOP, HIGH - 1 - h);
  let left = STEP * 2, y = start;
  while (others.some((q) => q[0] && Math.abs(q[0][0] - left) < STEP / 2 && Math.abs(q[0][1] - y) < STEP / 2)) {
    left += STEP;
    y = Math.min(y + STEP / 2, HIGH - 1 - h);
    if (left + w >= WIDE) { left = STEP; y = start; break; }
  }
  return boxAt([left, y, left + w, y + h]);
}

/** A path from side to side, below the others. */
export function newPath(others: readonly Points[]): Points {
  const FIRST = 75, STEP = 40;
  let y = FIRST;
  while (y + STEP < HIGH && others.some((q) => q[0]?.[1] === y && q.length === 2)) y += STEP;
  return [[0, y], [WIDE, y]];
}
