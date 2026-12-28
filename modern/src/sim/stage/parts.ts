// What a sprite's picture is made of, and how each part is drawn. Toys and the carrying case say it in lists of the
// port's kind; pets, mice and toys with bodies draw themselves.
import type { Canvas8, Filmstrip } from '../body/filmstrip';
import type { Rect } from '../mind/sprites';
import { fillRect, writeText, type TextCall } from '../draw/text';
import { overlap } from '../toys/geometry';
import { openingOf, pictureIn } from '../toys/pictures';
import { frameOf, holds, shelfPictures, type Piece, type SceneState, type Shelf } from './scene-file';
import { drawCurve, drawThread, type Thread } from './strings';

/** A filmstrip, or a picture of the player's own that is drawn like one. */
export type Strip = Pick<Filmstrip, 'draw'> & Partial<Pick<Filmstrip, 'pixels' | 'bounds'>> & { /** The colour that means nothing in a picture of the player's own. */ key?(frame: number): number };

/** In a list of a toy's parts: a filmstrip's frame at a place; `own`: cut off nowhere but at its own edge. */
export type ToyPart = [strip: Strip, frame: number, left: number, top: number, own?: boolean]
  | ['pet', Drawable, ...unknown[]] | ['curve', Rect | number[], number[], number, ...unknown[]] | ['thread', Thread, ...unknown[]] | ['text', TextCall, ...unknown[]];

export type CasePart = ['frame', Strip, number, readonly number[]] | ['clipframe', Strip, number, Rect, Rect] | ['pet', Drawable] | ['text', TextCall] | ['fill', Rect, number];

export interface Drawable {
  readonly id: string;
  rect: Rect;
  strip: Strip & Filmstrip | null;
  frame: number;
  stacked?: boolean;
  draw?: Piece[] | null;
  shelf?: Shelf | null;
  petDraw?(to: Canvas8): void;
  toyDraw?(): ToyPart[];
  caseDraw?(): CasePart[];
  /** Of what has a `caseDraw`: only its first picture is drawn anew where the scene was; the others are dirty by themselves. */
  ownDirty?(): string;
  readonly vars?: { face?: Rect; pict?: unknown; hosted?: (Drawable & { pet?: unknown } | null)[] };
}

/** One step of drawing a sprite: a body that draws itself, or anything else. */
export type Part = { body: Drawable } | { draw(to: Canvas8): void; /** It is nowhere else. */ area?: Rect };

/** Frame `i` with its upper left at (left, top), and of that only what is in `clip`. */
export function cut(strip: Strip, i: number, left: number, top: number, clip: readonly number[]): Part {
  const { area = clip } = whole(strip, i, left, top) as { area?: readonly number[] };
  return { area: [Math.max(clip[0]!, area[0]!), Math.max(clip[1]!, area[1]!), Math.min(clip[2]!, area[2]!), Math.min(clip[3]!, area[3]!)], draw: (to) => {
    if (!strip.pixels) {
      // (it can only draw all of itself)
      const whole = { ...to, img: to.img.slice() };
      strip.draw(whole, i, left, top);
      copyRect(whole.img, to.img, clip, to.W, to.H);
      return;
    }
    const { w, h, px } = strip.pixels(i), none = strip.key?.(i) ?? NOTHING;
    const from = Math.max(clip[0]!, 0, left), end = Math.min(clip[2]!, to.W, left + w), bottom = Math.min(clip[3]!, to.H, top + h);
    for (let y = Math.max(clip[1]!, 0, top); y < bottom; y++) for (let x = from, p = (y - top) * w + from - left; x < end; x++, p++) if (px[p] !== none) to.img[y * to.W + x] = px[p]!;
  } };
}
const NOTHING = 0xfd;
const whole = (strip: Strip, i: number, left: number, top: number): Part => {
  const draw = (to: Canvas8): void => strip.draw(to, i, left, top);
  if (!strip.pixels) return { draw };
  const [l, t, r, b] = strip.bounds!(i);
  return { area: [left, top, left + r - l, top + b - t], draw };
};

export function copyRect(from: Uint8Array, to: Uint8Array, [l, t, r, b]: readonly number[], w: number, h: number): void {
  const left = Math.max(l!, 0), right = Math.min(r!, w), bottom = Math.min(b!, h);
  if (left < right) for (let y = Math.max(t!, 0); y < bottom; y++) to.set(from.subarray(y * w + left, y * w + right), y * w + left);
}

/** The pictures that a sprite made of filmstrips draws, from the lowest to the topmost. */
export function picturesOf(s: Drawable, state: SceneState): ToyPart[] {
  const { strip, frame, rect } = s;
  if (!strip || frame < 0 || rect[2] <= rect[0] || rect[3] <= rect[1]) return [];
  if (s.toyDraw) return s.toyDraw().map((p) => [p[0], p[1], p[2], p[3], p[4] ?? false] as ToyPart);
  const main = strip.bounds(frame);
  return (s.draw ?? [{ main: true }]).filter((d) => holds(d.when, state)).map((d): ToyPart => {
    if ('main' in d && d.main) return [strip, frame, rect[0], rect[1], false];
    if ('picture' in d) {
      return [...pictureIn(s, s.vars?.face || openingOf(strip as Filmstrip, frame, rect, frame + 1)), false];
    }
    if (!('frame' in d) || d.at !== 'bounds') throw new Error(`${s.id}: cannot draw ${JSON.stringify(d)}`);
    const i = frameOf(strip, d.frame, state), own = strip.bounds(i);
    return [strip, i, own[0] + rect[0] - main[0], own[1] + rect[1] - main[1], true];
  });
}

/**
 * `clip`: what has to be drawn again; null: all. Only pictures that are not drawn with a clip of their own keep to it. Bodies,
 * texts and strings never do. `threadsAlways`: see OB-310.
 */
export function partsOf(s: Drawable, state: SceneState, clip: Rect | null, threadsAlways: boolean): Part[] {
  if (s.shelf) clip = null;                                 // (what stands on a shelf may be higher than its compartment)
  const clipped = (strip: Strip, i: number, x: number, y: number): Part => (clip ? cut(strip, i, x, y, clip) : whole(strip, i, x, y));
  const inside = (q: Drawable): Part[] => partsOf(q, state, null, threadsAlways);
  if (s.petDraw) return s.rect[2] > s.rect[0] && s.rect[3] > s.rect[1] ? [{ body: s }] : [];
  if (s.caseDraw) return s.caseDraw().flatMap((p, n): Part[] => {
    if (p[0] === 'frame') return [n && s.ownDirty ? whole(p[1], p[2], p[3][0]!, p[3][1]!) : clipped(p[1], p[2], p[3][0]!, p[3][1]!)];
    if (p[0] === 'clipframe') return !clip || overlap(p[3], clip) ? [cut(p[1], p[2], p[3][0], p[3][1], p[4])] : [];
    if (p[0] === 'pet') return inside(p[1]);
    if (p[0] === 'text') return [{ draw: (to) => writeText(to, p[1]) }];
    return [{ draw: (to) => fillRect(to, p[1], p[2]) }];
  });
  if (s.shelf && s.draw?.some((d) => 'hostedToys' in d)) return shelfPictures(s as { shelf: Shelf; rect: Rect }, state).map((p) => whole(...p));
  return picturesOf(s, state).flatMap((p): Part[] => {
    if (p[0] === 'pet') return inside(p[1]);
    if (p[0] === 'curve') return [{ draw: (to) => drawCurve(to, p[1], p[2], p[3]) }];
    if (p[0] === 'thread') return [{ draw: (to) => drawThread(to, p[1], clip ?? p[1].clip, threadsAlways) }];
    if (p[0] === 'text') return [{ draw: (to) => writeText(to, p[1]) }];
    return [p[4] ? whole(p[0], p[1], p[2], p[3]) : clipped(p[0], p[1], p[2], p[3])];
  });
}

export function drawPart(part: Part, to: Canvas8): void {
  if ('body' in part) part.body.petDraw!(to); else part.draw(to);
}

/** A whole scene, for a picture of it and for the faithful version's stage without memory. */
export function drawAll(to: Canvas8, order: readonly Drawable[], state: SceneState): void {
  for (const below of [true, false]) for (const s of order) if (!!s.stacked === below) for (const part of partsOf(s, state, null, false)) drawPart(part, to);
}
