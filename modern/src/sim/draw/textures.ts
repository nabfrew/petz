// The patterns balls, spots and limbs are covered with: small pictures from the game's data, repeated
// over a square, whose colours follow those of what they are on.
import { coarsePlace, familyOf, hasShades, shadeOf, type Rgb } from './colours';

/** A texture file: colour numbers, first row first. */
export interface TextureFile { img: Uint8Array; w: number; h: number }

/** Reads a picture file with 256 colours of its own, which become the game's. */
export function readTexture(file: ArrayBuffer, palette: readonly Rgb[], nearest: Uint8Array): TextureFile {
  const view = new DataView(file), bytes = new Uint8Array(file);
  const pixels = view.getUint32(10, true), colours = 14 + view.getUint32(14, true), w = view.getInt32(18, true), height = view.getInt32(22, true);
  if (view.getUint16(28, true) !== 8 || view.getUint32(30, true) !== 0) throw new Error('a texture is not a plain picture of 256 colours');
  const known = new Uint8Array(256);
  for (let c = 0; c < 256; c++) {
    const b = bytes[colours + 4 * c]!, g = bytes[colours + 4 * c + 1]!, r = bytes[colours + 4 * c + 2]!, [pr, pg, pb] = palette[c]!;
    known[c] = c !== 0 && c !== 255 && r === pr && g === pg && b === pb ? c : nearest[coarsePlace(r, g, b)]!;
  }
  const h = Math.abs(height), rowLength = (w + 3) & ~3, img = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = pixels + (height > 0 ? h - 1 - y : y) * rowLength;       // usually the last row comes first
    for (let x = 0; x < w; x++) img[y * w + x] = known[bytes[row + x]!]!;
  }
  return { img, w, h };
}

/** From the game's program: for each of the ten shades something can have, what becomes of the ten shades of a texture. */
export type ShadeTables = [pattern: readonly (readonly number[])[], family: readonly (readonly number[])[]];

export class Texture {
  /** The whole square, last row first. */
  readonly pixels: Uint8Array;
  readonly rowLength: number;
  /** After how many pixels it surely repeats. */
  readonly tileW: number;
  readonly tileH: number;
  private readonly known = new Map<number, Uint8Array>();

  private static readonly made = new WeakMap<TextureFile, Texture[]>();
  /** The one there is already, or a new one: bodies with the same pattern share it. */
  static of(file: TextureFile, kind: number, w: number, h: number, tables: ShadeTables): Texture {
    let all = Texture.made.get(file);
    if (!all) Texture.made.set(file, all = []);
    let one = all.find((t) => t.kind === kind && t.w === w && t.h === h);
    if (one && (one.tables[0] !== tables[0] || one.tables[1] !== tables[1])) { all.length = 0; one = undefined; }      // (of another session)
    if (!one) all.push(one = new Texture(file, kind, w, h, tables));
    return one;
  }

  /**
   * `kind`: 0: it keeps its own colours and is only shaded; 1: it is a pattern of shades, in the colour of
   * what it is on; a colour number: only its colours of that family are replaced.
   */
  constructor(readonly file: TextureFile, private readonly kind: number, readonly w = 256, readonly h = 256, private readonly tables: ShadeTables) {
    const { img, w: fw, h: fh } = file;
    this.rowLength = (w + 3) & ~3;
    this.pixels = new Uint8Array(h * this.rowLength);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.pixels[(h - 1 - y) * this.rowLength + x] = img[(y % fh) * fw + x % fw]!;
    const repeat = (whole: number, one: number): number => (whole >= 2 * one && whole % one === 0 ? one * ((whole / one) >> 1) : whole >> 1);
    this.tileW = repeat(w, fw); this.tileH = repeat(h, fh);
  }

  /** What becomes of its colours on something of that colour (which has shades). */
  on(colour: number): Uint8Array {
    let inks = this.known.get(colour);
    if (!inks) this.known.set(colour, inks = Uint8Array.from({ length: 256 }, (_, c) => this.changed(c, colour)));
    return inks;
  }

  private changed(c: number, colour: number): number {
    const { kind, tables: [pattern, families] } = this, to = shadeOf(colour), lightest = (family: number): number => 10 * family + 10;
    if (kind === 1) return (hasShades(c) ? pattern[to]![shadeOf(c)]! + 10 : c) + 10 * familyOf(colour) & 0xff;
    const replaced = kind <= 1 ? -1 : hasShades(kind) ? familyOf(kind) : 0;
    if (!hasShades(c)) return replaced >= 0 && c < 10 ? c + lightest(familyOf(colour)) : c;
    return families[to]![shadeOf(c)]! + lightest(familyOf(c) === replaced ? familyOf(colour) : familyOf(c));
  }
}
