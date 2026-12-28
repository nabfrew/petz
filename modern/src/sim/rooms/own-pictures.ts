// The pictures in a scene that a player made (files/scene-file.ts): its background, and the small ones that come and go.
import type { Canvas8 } from '../body/filmstrip';
import { coarsePlace, inkOf, pictureColours } from '../draw/colours';
import type { Point, Rect } from '../mind/sprites';
import { drawScaled, gameColours, readPicture, type Picture } from '../toys/pictures';
import type { ScenePlan } from '../files/scene-file';

/** A picture in true colours, as a browser gives it. */
export interface TrueColours { readonly w: number; readonly h: number; /** Red, green, blue and how solid, for each pixel. */ readonly rgba: ArrayLike<number> }
/** Reads files of other kinds (JPEG); null: it cannot. */
export type DecodePicture = (file: Uint8Array) => Promise<TrueColours | null>;

const HEADERS = 54, USUAL_HEADER = 40, PALETTE = 1024, LARGEST = 8192;
/** So much may be missing at the end of a picture; the rest of it is black. */
const CUT_OFF = 1024;

/** A picture file of up to 256 or of all colours, in the game's; null: it is none, or one of another kind. */
export function readOwnPicture(file: Uint8Array): Picture | null {
  if (file.length < HEADERS || file[0] !== 0x42 || file[1] !== 0x4d) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const from = view.getUint32(10, true), w = view.getInt32(18, true), h = Math.abs(view.getInt32(22, true)), bits = view.getUint16(28, true);
  if (w < 1 || h < 1 || w > LARGEST || h > LARGEST || view.getUint32(30, true) !== 0) return null;
  const rowLength = (w * bits + 31 >> 5) * 4;
  if (from + rowLength * h > file.length + CUT_OFF) return null;
  if (bits === 1 || bits === 4 || bits === 8) {
    const picture = readPicture(bits === 8 && view.getUint32(14, true) === USUAL_HEADER ? file : withAByteEach(file, view, from, w, h, bits, rowLength));
    return typeof picture === 'number' ? null : picture;
  }
  if (bits !== 24 && bits !== 32) return null;
  const upsideDown = view.getInt32(22, true) > 0, bytes = bits / 8;
  return inGameColours(w, h, (x, y) => { const at = from + (upsideDown ? h - 1 - y : y) * rowLength + x * bytes; return [file[at + 2] ?? 0, file[at + 1] ?? 0, file[at] ?? 0]; });
}

/** The same picture in the form that the game knows: 256 colours, a byte for each pixel. */
function withAByteEach(file: Uint8Array, view: DataView, from: number, w: number, h: number, bits: number, rowLength: number): Uint8Array {
  const start = HEADERS + PALETTE, row = w + 3 & ~3, to = new Uint8Array(start + row * h), out = new DataView(to.buffer), colours = 14 + view.getUint32(14, true);
  to.set(file.subarray(0, HEADERS));
  out.setUint32(10, start, true);
  out.setUint32(14, USUAL_HEADER, true);
  out.setUint16(28, 8, true);
  to.set(file.subarray(colours, Math.min(colours + 4 * 2 ** bits, from)), HEADERS);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const bit = x * bits, byte = file[from + y * rowLength + (bit >> 3)] ?? 0;
    to[start + y * row + x] = byte >> 8 - bits - (bit & 7) & 2 ** bits - 1;
  }
  return to;
}

/** As a file with 24 bits for each pixel, which the original reads too. */
export function pictureFile({ w, h, rgba }: TrueColours): Uint8Array {
  const row = 3 * w + 3 & ~3, file = new Uint8Array(HEADERS + row * h), head = new DataView(file.buffer);
  file.set([0x42, 0x4d]);
  for (const [at, n] of [[2, file.length], [10, HEADERS], [14, USUAL_HEADER], [18, w], [22, h], [34, row * h]] as const) head.setUint32(at, n, true);
  head.setUint16(26, 1, true);
  head.setUint16(28, 24, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const from = 4 * (y * w + x), to = HEADERS + (h - 1 - y) * row + 3 * x;
    file[to] = rgba[from + 2]!; file[to + 1] = rgba[from + 1]!; file[to + 2] = rgba[from]!;
  }
  return file;
}

const SOLID = 128;
export const hasClear = ({ rgba }: TrueColours): boolean => { for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! < SOLID) return true; return false; };
/**
 * What is clear gets a colour of its own, also in the game's colours, and so does the upper left corner: by that the game
 * knows it. (When something is in the corner, the picture grows by a line on each side.)
 */
export function withClearCorner({ w, h, rgba }: TrueColours): TrueColours {
  const { palette, nearest } = gameColours(), numberOf = (r: number, g: number, b: number): number => nearest[coarsePlace(r, g, b)]!, isSolid = (i: number): boolean => rgba[4 * i + 3]! >= SOLID, used = new Set<number>();
  for (let i = 0; i < w * h; i++) if (isSolid(i)) used.add(numberOf(rgba[4 * i]!, rgba[4 * i + 1]!, rgba[4 * i + 2]!));
  const free = ([[255, 0, 255], [0, 255, 0], [0, 255, 255], ...palette] as [number, number, number][]).find((c) => !used.has(numberOf(...c))) ?? [255, 0, 255];
  const more = isSolid(0) ? 1 : 0, wide = w + 2 * more, high = h + 2 * more, to = new Uint8ClampedArray(4 * wide * high);
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const [px, py] = [x - more, y - more], from = py * w + px, at = 4 * (y * wide + x), solid = px >= 0 && py >= 0 && px < w && py < h && isSolid(from);
    for (let k = 0; k < 3; k++) to[at + k] = solid ? rgba[4 * from + k]! : free[k]!;
    to[at + 3] = 255;
  }
  return { w: wide, h: high, rgba: to };
}

function inGameColours(w: number, h: number, colourAt: (x: number, y: number) => readonly [number, number, number]): Picture {
  const { nearest } = gameColours(), img = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img[y * w + x] = nearest[coarsePlace(...colourAt(x, y))]!;
  return { w, h, img };
}
export const fromTrueColours = ({ w, h, rgba }: TrueColours): Picture =>
  inGameColours(w, h, (x, y) => { const at = 4 * (y * w + x); return [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!]; });

// ---------------------------------------------------------------- small ones

const FIRST_PIXEL = -2, NONE = -1;
/** Which colour number is not drawn. The scene says a colour, one of the game's numbers, or one of these two. */
function clearIn({ img }: Picture, clear: number): number {
  if (clear === FIRST_PIXEL) return img[0]!;
  if (clear === NONE) return NONE;
  const { palette, nearest } = gameColours();
  return clear < 0 ? nearest[coarsePlace(clear & 0xff, clear >> 8 & 0xff, clear >> 16 & 0xff)]! : inkOf(pictureColours(palette, nearest), clear);
}

/** Pictures that follow each other, drawn like a filmstrip. Those that cannot be read are left out. */
export class PictureStrip {
  readonly length: number;
  /** It is cut to this size; null: whole. */
  cutTo: Point | null = null;
  private readonly pictures: readonly Picture[];
  private readonly clear: readonly number[];

  constructor(files: readonly Uint8Array[], clear: number) {
    this.pictures = files.flatMap((file) => readOwnPicture(file) ?? []);
    this.length = this.pictures.length;
    this.clear = this.pictures.map((picture) => clearIn(picture, clear));
  }

  key(i: number): number { return this.clear[i]!; }
  bounds(i: number): Rect { const { w, h } = this.pictures[Math.max(i, 0)]!; return [0, 0, w, h]; }
  pixels(i: number): { w: number; h: number; px: Uint8Array } {
    const { w, h, img } = this.pictures[i]!;
    if (!this.cutTo) return { w, h, px: img };
    const wide = Math.max(0, Math.min(w, this.cutTo[0])), high = Math.max(0, Math.min(h, this.cutTo[1])), px = new Uint8Array(wide * high);
    for (let y = 0; y < high; y++) px.set(img.subarray(y * w, y * w + wide), y * wide);
    return { w: wide, h: high, px };
  }
  draw(to: Canvas8, i: number, left: number, top: number): void {
    const { w, h, px } = this.pixels(i), clear = this.clear[i];
    for (let y = Math.max(0, -top); y < h && top + y < to.H; y++) {
      const row = (top + y) * to.W + left;
      for (let x = Math.max(0, -left); x < w && left + x < to.W; x++) if (px[y * w + x] !== clear) to.img[row + x] = px[y * w + x]!;
    }
  }

  // (its film never plays: it has no marks)
  commentIndex(): number { return -1; }
  comment(): string { return ''; }
  commentCount(): number { return 1; }
}

// ---------------------------------------------------------------- the background

/** Around the picture, and in the place of one that is not there. */
const PLAIN = 0xf8;
const Layout = { scaled: 0, tiled: 1, middle: 2, bottom: 3, top: 4, topLeft: 5, topRight: 6, bottomLeft: 7, bottomRight: 8 } as const;

/** `picture`: of the scene's own when it could not be read here (JPEG). */
export function backgroundOf({ background, layout, picture: file }: Pick<ScenePlan, 'background' | 'layout' | 'picture'>, [, , wide, high]: Rect, decoded: Picture | null = null): Uint8Array {
  const img = new Uint8Array(wide * high).fill(PLAIN), picture = background && file ? readOwnPicture(file) ?? decoded : null;
  if (!picture) return img;
  const { w, h } = picture, middle: Point = [wide / 2 - (w >> 1), high / 2 - (h >> 1)], right = wide - w, bottom = high - h;
  if (layout === Layout.scaled) { drawScaled(img, wide, picture, [0, 0, wide, high]); return img; }
  const at: Point[] = [];
  switch (layout) {
    case Layout.tiled: for (let y = 0; y < high; y += h) for (let x = 0; x < wide; x += w) at.push([x, y]); break;
    case Layout.middle: at.push(middle); break;
    case Layout.bottom: at.push([middle[0], bottom]); break;
    case Layout.top: at.push([middle[0], 0]); break;
    case Layout.topLeft: at.push([0, 0]); break;
    case Layout.topRight: at.push([right, 0]); break;
    case Layout.bottomLeft: at.push([0, bottom]); break;
    case Layout.bottomRight: at.push([right, bottom]); break;
  }
  for (const [left, top] of at) {
    const from = Math.max(left, 0), end = Math.min(left + w, wide);
    for (let y = Math.max(top, 0); from < end && y < Math.min(top + h, high); y++) img.set(picture.img.subarray((y - top) * w + from - left, (y - top) * w + end - left), y * wide + from);
  }
  return img;
}

// ---------------------------------------------------------------- the small picture

/** The scene's icon is at most 32 pixels wide and high, in 256 colours, and has no file's head (0x1000D6A0). A larger one is made smaller. */
export const ICON = 32;
const FILE_HEAD = 14, INFO = 40;
export function iconOf({ w, h, img }: Picture): Uint8Array {
  const icon = new Uint8Array(INFO + PALETTE + ICON * ICON), head = new DataView(icon.buffer);
  for (const [at, n] of [[0, INFO], [4, ICON], [8, ICON], [20, ICON * ICON], [32, 256]] as const) head.setUint32(at, n, true);
  head.setUint16(12, 1, true);
  head.setUint16(14, 8, true);
  gameColours().palette.forEach(([r, g, b], i) => icon.set([b!, g!, r!], INFO + 4 * i));
  for (let y = 0; y < ICON; y++) for (let x = 0; x < ICON; x++) icon[INFO + PALETTE + (ICON - 1 - y) * ICON + x] = img[Math.trunc(y * h / ICON) * w + Math.trunc(x * w / ICON)]!;
  return icon;
}
export function readIcon(icon: Uint8Array): Picture | null {
  if (icon.length < INFO) return null;
  if (isFile(icon)) return readOwnPicture(icon);
  const view = new DataView(icon.buffer, icon.byteOffset, icon.byteLength), bits = view.getUint16(14, true), file = new Uint8Array(FILE_HEAD + icon.length);
  file.set([0x42, 0x4d]);
  new DataView(file.buffer).setUint32(10, FILE_HEAD + view.getUint32(0, true) + (bits > 8 ? 0 : 4 * (view.getUint32(32, true) || 2 ** bits)), true);
  file.set(icon, FILE_HEAD);
  return readOwnPicture(file);
}
const isFile = (icon: Uint8Array): boolean => icon[0] === 0x42 && icon[1] === 0x4d;
/** (Those that were made here before 2026-12-28 are whole files.) */
export function asIcon(icon: Uint8Array | null): Uint8Array | null {
  const picture = icon && isFile(icon) && readOwnPicture(icon);
  if (!picture) return icon;
  // a small one stays as it is, as in the original, where nothing lies between its colours and its points
  const view = new DataView(icon.buffer, icon.byteOffset, icon.byteLength), plain = view.getUint16(28, true) === 8 && view.getUint32(10, true) === FILE_HEAD + INFO + 4 * (view.getUint32(46, true) || 256);
  return plain && picture.w <= ICON && picture.h <= ICON ? icon.slice(FILE_HEAD) : iconOf(picture);
}
