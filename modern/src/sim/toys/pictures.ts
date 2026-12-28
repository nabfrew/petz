// Pictures of the player's own, in the frames and on the wanted poster of the Wild West: plain files of 256 colours.
// Until he chooses one there is one of the game's. Also kept here: whether what can hang on a wall hangs.
import type { Canvas8, Filmstrip } from '../body/filmstrip';
import { gamePalette, nearestColours, type Rgb } from '../draw/colours';
import { readTexture, type TextureFile } from '../draw/textures';
import type { Rect, Sprite } from '../mind/sprites';
import { setDirty } from '../stage/dirty';
import { half, shifted } from './geometry';
import type { Io, Oberon, Registry, ToySprite } from './types';

export type Picture = TextureFile;
type Hanging = Sprite & { toy?: string };
interface PictureVars { name?: string; physical?: boolean; saveable?: boolean; onlyVisiting?: unknown; /** The player's picture; null: the game's. */ pict?: Picture | null; /** Its file. */ pictName?: string }
const varsOf = (t: Sprite): PictureVars => t.vars as unknown as PictureVars;

const BEHIND_IT = 0x28, EDGE = 0x60, MARGIN = 6, EDGE_WIDTH = 3;
/** On a shelf. */
const TINY = [33, 25] as const;

let colours: { palette: readonly Rgb[]; nearest: Uint8Array } | null = null;
let ours: Picture | null = null;
export async function loadOurPicture(io: Io): Promise<void> {
  if (ours) return;
  const palette = gamePalette(await (io as Io & { fetchJson(path: string): Promise<number[][]> }).fetchJson('palette.json'));
  colours = { palette, nearest: nearestColours(palette) };
  ours = readTexture(await io.fetchBuf('Petz_4_Rez/BMP/PICTURE.bmp'), palette, colours.nearest);
}

/** What pictures are turned into the game's colours with. */
export const gameColours = (): { readonly palette: readonly Rgb[]; readonly nearest: Uint8Array } => colours!;

// ---------------------------------------------------------------- the player's file

/** What is wrong with it: the numbers of the game's messages. */
const Wrong = { colours: 0x3f, packed: 0x40, file: 0x41 } as const;
const FILE_HEADER = 14, HEADER = 40, COLOURS = 1024;

export function readPicture(file: Uint8Array | null | undefined): Picture | number {
  if (!file || file.length < FILE_HEADER + HEADER || file[0] !== 0x42 || file[1] !== 0x4d) return Wrong.file;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(30, true) !== 0) return Wrong.packed;
  if (view.getUint16(26, true) !== 1 || view.getUint16(28, true) !== 8) return Wrong.colours;
  const pixels = view.getUint32(10, true) + ((view.getInt32(18, true) + 3) & ~3) * Math.abs(view.getInt32(22, true));
  const whole = new Uint8Array(Math.max(FILE_HEADER + HEADER + COLOURS, pixels, file.length));        // (what a file that is cut short lacks is black)
  whole.set(file);
  new DataView(whole.buffer).setUint32(FILE_HEADER, HEADER, true);                                     // (its colours are looked for there whatever it says)
  return readTexture(whole.buffer, colours!.palette, colours!.nearest);
}

/** The pictures the player has given to the game, by their names. */
interface Keeper { readonly pictures: ReadonlyMap<string, Uint8Array>; readonly reg: Registry }
/** Puts it into the frame. What it answers is wrong with it; then nothing has changed. */
export function putPicture(from: Pick<Keeper, 'pictures'> | null, t: Sprite, name: string): number {
  const v = varsOf(t);
  v.pict ??= null;
  v.pictName ??= '';
  if (!name) return 0;
  const picture = readPicture(from?.pictures.get(name));
  if (typeof picture === 'number') return picture;
  v.pict = picture;
  v.pictName = name;
  setDirty(t as never);
  return 0;
}

// ---------------------------------------------------------------- what is kept

const keyOf = (t: Hanging, what: string): string => `${varsOf(t).name ?? t.toy} ${t.sid ?? -1}'s ${what}`;
const HANGS = 'Physical', FILE = 'PictFile';

export function recallHanging(ob: object | null, t: Hanging): void {
  if (ob) varsOf(t).physical = !!(ob as Keeper).reg.get(keyOf(t, HANGS), varsOf(t).physical ? 1 : 0);
}
export function recallPicture(ob: object | null, t: Hanging): void { putPicture(ob as Keeper | null, t, ob ? (ob as Keeper).reg.get(keyOf(t, FILE), '') : ''); }
/** That there is none is kept as well (OB-212 stays). */
export function keepPicture(ob: { readonly reg: Registry }, t: Hanging): void { ob.reg.set(keyOf(t, FILE), varsOf(t).pictName); }

/** The game ends, and it is there again the next time; or it is gone for good. */
export function keepHanging(ob: Oberon, t: ToySprite, hasPicture: boolean): void {
  const v = varsOf(t), { shl, reg } = ob;
  if (!(shl.saves && shl.fullGame) || !(v.saveable ?? true) || v.onlyVisiting) return;
  if (shl.ending) {
    reg.set(keyOf(t, HANGS), v.physical ? 1 : 0);
    if (hasPicture) keepPicture(ob, t);
  } else for (const what of hasPicture ? [HANGS, FILE] : [HANGS]) reg.delete(keyOf(t, what));
}

// ---------------------------------------------------------------- drawn

/** The largest rectangle of its shape inside of that one. */
function fitted([left, top, right, bottom]: Rect, { w, h }: Picture): Rect {
  const wide = right - left, high = bottom - top;
  if (high * w > wide * h) { const newHigh = Math.trunc(wide * h / w), y = half(bottom, top) - Math.trunc(newHigh / 2); return [left, y, right, y + newHigh]; }
  const newWide = Math.trunc(high * w / h), x = half(right, left) - Math.trunc(newWide / 2);
  return [x, top, x + newWide, bottom];
}
/** Counts from the bottom, as the game does. */
export function drawScaled(to: Uint8Array, width: number, picture: Picture, place: Rect): void {
  const [left, top, right, bottom] = fitted(place, picture), wide = right - left, high = bottom - top;
  for (let y = 0; y < high; y++) {
    const from = (picture.h - 1 - Math.floor(y * picture.h / high)) * picture.w, row = (bottom - 1 - y) * width + left;
    for (let x = 0; x < wide; x++) to[row + x] = picture.img[from + Math.floor(x * picture.w / wide)]!;
  }
}

/** A picture that is drawn like a filmstrip of one frame. */
export class Framed {
  constructor(readonly w: number, readonly h: number, readonly img: Uint8Array) {}
  draw(to: Canvas8, _frame: number, left: number, top: number): void {
    const from = Math.max(0, -left), end = Math.min(this.w, to.W - left);
    if (from >= end) return;
    for (let y = Math.max(0, -top); y < this.h && top + y < to.H; y++) to.img.set(this.img.subarray(y * this.w + from, y * this.w + end), (top + y) * to.W + left + from);
  }
}

/** In a frame of that size, as large as it is or, where it does not fit, smaller, with an edge around it. */
function frame(picture: Picture, w: number, h: number): Framed {
  const img = new Uint8Array(w * h).fill(BEHIND_IT), x = (w >> 1) - (picture.w >> 1), y = (h >> 1) - (picture.h >> 1);
  const fits = x >= 0 && y >= 0 && x + picture.w <= w && y + picture.h <= h, inside: Rect = [MARGIN, MARGIN, w - MARGIN, h - MARGIN];
  const [left, top, right, bottom] = fits ? [x, y, x + picture.w, y + picture.h] : fitted(inside, picture);
  const from = Math.max(left! - EDGE_WIDTH, 0), end = Math.min(right! + EDGE_WIDTH, w);
  if (from < end) for (let row = Math.max(top! - EDGE_WIDTH, 0); row < Math.min(bottom! + EDGE_WIDTH, h); row++) img.fill(EDGE, row * w + from, row * w + end);
  if (!fits) drawScaled(img, w, picture, inside);
  else for (let row = 0; row < picture.h; row++) img.set(picture.img.subarray(row * picture.w, (row + 1) * picture.w), (y + row) * w + x);
  return new Framed(w, h, img);
}

/** What was framed is kept, by its size. */
const framed = new WeakMap<Picture, Map<string, Framed>>(), tiny = new WeakMap<Picture, Framed>();
export function inFrame(own: Picture | null | undefined, w: number, h: number): Framed {
  const picture = own ?? ours!, size = `${w}x${h}`;
  let known = framed.get(picture);
  if (!known) framed.set(picture, known = new Map());
  let made = known.get(size);
  if (!made) known.set(size, made = frame(picture, w, h));
  return made;
}

/** Where the opening of a frame is: another picture of its strip shows that. */
export function openingOf(strip: Pick<Filmstrip, 'bounds'>, now: number, rect: Rect, opening: number): Rect {
  const frameNow = strip.bounds(now);
  return shifted(strip.bounds(opening), rect[0] - frameNow[0], rect[1] - frameNow[1]);
}

type Placed = [strip: Framed, frame: number, left: number, top: number];
const inTheMiddle = (picture: Framed, [left, top, right, bottom]: Rect): Placed => [picture, 0, half(left, right) - (picture.w >> 1), half(top, bottom) - (picture.h >> 1)];
/** A sprite's picture in its opening. */
export const pictureIn = (t: { readonly vars?: object }, opening: Rect): Placed =>
  inTheMiddle(inFrame((t.vars as PictureVars | undefined)?.pict, opening[2] - opening[0], opening[3] - opening[1]), opening);

/** Very small, on a shelf. */
export function tinyPicture(t: Sprite, rect: Rect): Placed {
  const picture = varsOf(t).pict ?? ours!, [w, h] = TINY;
  let made = tiny.get(picture);
  if (!made) {
    tiny.set(picture, made = new Framed(w, h, new Uint8Array(w * h).fill(BEHIND_IT)));
    drawScaled(made.img, w, picture, [0, 0, w, h]);
  }
  return inTheMiddle(made, rect);
}
