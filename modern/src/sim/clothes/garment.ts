// What a garment is: it colours balls of the body anew (a sock), or adds balls of its own to it (a hat). A garment's
// file says so in one section, with a list for each part of it that is worn in a place of its own: a pair of socks
// has four. There are variants for cats and for dogs.
import { Area, Kind } from '../looks/body-parts';
import { Description } from '../looks/description';
import { LineReader } from '../looks/line-reader';
import type { AddedBall, LineSpec, PaintSpot, TextureUse } from '../looks/looks';
import { fixColor, lineIn, slotOf, spotIn, texturesIn } from '../looks/read-looks';
import { Variants } from '../looks/variants';
import type { Texture } from '../draw/textures';

/** A texture, and how it is put on; without `art` if there is no such file. */
export interface GarmentTexture { use: TextureUse; art: Texture | null }

interface Worn {
  /** Where it is worn (looks/body-parts.ts); a pet has one garment in each place. */
  readonly type: number;
  readonly textures: readonly GarmentTexture[];
}
/** How a ball looks in it. The names are those of the lists in Looks. */
export interface BallLook {
  color: number; baseColor: number; outlineColor: number; fuzz: number; outlineType: number; sizeDiff: number;
  /** Of the fur colours that the pet does not have. */
  group: number;
  /** Of the garment's textures. */
  ballTexture: number;
  paintBallz: PaintSpot[];
}
export interface FlatGarment extends Worn { readonly kind: 'flat'; readonly balls: readonly (readonly [ball: number, look: BallLook])[]; readonly lines: readonly LineSpec[] }

export interface AddGarment extends Worn {
  readonly kind: 'add';
  /** Of the size it was drawn for: its places, and its balls, in 256ths; and how big the ball was that it sits on. */
  readonly scale: number; readonly ballScale: number; readonly fits: number;
  /** The first goes along with a ball of the body, the others with one of the balls before them. */
  readonly balls: readonly AddedBall[];
  readonly lines: readonly LineSpec[];
  /** For each ball: the ball of the body it has its colour from, or -1. */
  readonly colourFrom: readonly number[];
  /** So many of them a pet wears; the rest is only to be seen when it lies about. */
  readonly onPet: { readonly balls: number; readonly lines: number };
}
export type Garment = FlatGarment | AddGarment;

/** Reads a section list by list; each ends with a line that says "end". */
class Lists {
  private at = 0;
  constructor(private readonly lines: readonly string[]) {}
  /** null: there is nothing more. */
  next(): string | null { return this.lines[this.at++] ?? null; }
  list(): string[] {
    const list: string[] = [];
    for (let line = this.next(); line !== null && !/^end\b/i.test(line); line = this.next()) list.push(line);
    return list;
  }
}

type ArtOf = (use: TextureUse) => Texture | null;
type Start = Pick<Worn, 'type' | 'textures'>;

function flatGarment(start: Start, lists: Lists): FlatGarment {
  const balls = lists.list().map((line): [number, BallLook] => {
    const r = new LineReader(line), ball = r.next(0), color = fixColor(r.next(0)), outlineColor = fixColor(r.next(0));
    return [ball, { color, baseColor: color, outlineColor, fuzz: r.next(0), outlineType: r.next(0), sizeDiff: r.next(0), group: r.next(0), ballTexture: r.next(0), paintBallz: [] }];
  });
  for (const line of lists.list()) {
    const spot = spotIn(line, 0);
    balls.find(([ball]) => ball === spot.ball)?.[1].paintBallz.push(spot);
  }
  return { ...start, kind: 'flat', balls, lines: linesOf(lists) };
}

function addGarment(start: Start, lists: Lists): AddGarment {
  const size = new LineReader(lists.next() ?? ''), scale = size.next(256), ballScale = size.next(256), fits = size.next(0), some = size.next(-1), someLines = size.next(-1);
  const balls = lists.list().map((line, index): AddedBall => {
    const r = new LineReader(line), base = r.next(-1), place = { x: r.next(0), y: r.next(0), z: r.next(0) };
    return { base, ...place, color: fixColor(r.next(248)), outlineColor: fixColor(r.next(-1)), fuzz: r.next(0), group: r.next(-1), outline: r.next(-1), ballSize: r.next(0),
      bodyArea: Area.Extra, addGroup: 0, texture: r.next(-1), sizeBaseBall: -1, declaredBase: base, index };
  });
  const lines = linesOf(lists), colourFrom = balls.map(() => -1);
  for (const line of lists.list()) {
    const r = new LineReader(line), ball = r.next(-1);
    if (ball in colourFrom) colourFrom[ball] = r.next(-1);
  }
  return { ...start, kind: 'add', scale, ballScale, fits, balls, lines, colourFrom, onPet: { balls: some < 0 ? balls.length : some, lines: someLines < 0 ? lines.length : someLines } };
}
const linesOf = (lists: Lists): LineSpec[] => lists.list().map((line) => lineIn(line, 100, false));

/** The numbers that the variants for each kind of body come from; for a body that is none of a pet's, as for a cat. */
const NUMBER_OF_KIND: Readonly<Record<number, number>> = { [Kind.Other]: 3, [Kind.Cat]: 2, [Kind.Dog]: 5 };

/** What is in a garment's file, for one kind of body. */
export function readGarments(text: string, path: string, kind: number, artOf: ArtOf): Garment[] {
  const description = new Description(new Variants(NUMBER_OF_KIND[kind] ?? 0));
  description.read(text, path);
  const read = (heading: string, garment: (start: Start, lists: Lists) => Garment): Garment[] => {
    const lists = new Lists(description.lines(heading)), found: Garment[] = [];
    for (let place = lists.next(); place !== null && !/^end\b/i.test(place); place = lists.next()) {
      found.push(garment({ type: slotOf(place), textures: texturesIn(lists.list()).map((use) => ({ use, art: artOf(use) })) }, lists));
    }
    return found;
  };
  return description.has('[Add Clothing]') ? read('[Add Clothing]', addGarment) : read('[Flat Clothing]', flatGarment);
}
