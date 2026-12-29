// The game's small pictures (breeds, pets) as pixels a page can show, their backdrop see-through.
import type { Picture } from './menus';

/** The colour number the game's pictures have where nothing is painted. */
const BACKDROP = 0xFD;

function picture(w: number, h: number, colour: (x: number, y: number) => number, palette: Uint8Array, clear: number): Picture {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, at = 0; y < h; y++) {
    for (let x = 0; x < w; x++, at += 4) {
      const c = colour(x, y);
      if (c === clear) continue;
      rgba[at] = palette[4 * c + 2]!; rgba[at + 1] = palette[4 * c + 1]!; rgba[at + 2] = palette[4 * c]!; rgba[at + 3] = 255;
    }
  }
  return { w, h, rgba };
}

/** A .bmp file of 256 colours, or of all; null for any other kind. */
export function bmpPicture(file: ArrayBuffer): Picture | null {
  const d = new DataView(file), bytes = new Uint8Array(file);
  if (file.byteLength < 54 || d.getUint16(0, true) !== 0x4D42 || d.getUint32(30, true) !== 0) return null;
  const bits = d.getUint16(28, true);
  if (bits !== 8 && bits !== 24) return null;
  const w = d.getInt32(18, true), high = d.getInt32(22, true), h = Math.abs(high);
  const start = d.getUint32(10, true), stride = (w * bits / 8 + 3) & ~3;
  const palette = new Uint8Array(1024);
  palette.set(bytes.subarray(14 + d.getUint32(14, true), start).subarray(0, 1024));
  // (the rows go from the bottom up, unless the height is negative)
  const row = (y: number): number => start + (high > 0 ? h - 1 - y : y) * stride;
  if (bits === 8) return picture(w, h, (x, y) => bytes[row(y) + x]!, palette, BACKDROP);
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, at = 0; y < h; y++) for (let x = 0, from = row(y); x < w; x++, at += 4, from += 3) rgba.set([bytes[from + 2]!, bytes[from + 1]!, bytes[from]!, 255], at);
  return { w, h, rgba };
}

/** A pet's portrait as the engine keeps it: a bitmap header, 256 colours, rows from the bottom up. */
export function portraitPicture(dib: Uint8Array | null | undefined): Picture | null {
  if (!dib) return null;
  const d = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const w = d.getInt32(4, true), h = d.getInt32(8, true), start = 40 + 1024;
  return picture(w, h, (x, y) => dib[start + (h - 1 - y) * w + x]!, dib.subarray(40, start), BACKDROP);
}
