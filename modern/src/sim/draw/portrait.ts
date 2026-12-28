// A pet's portrait, for its file and the dialogs: its body in the pose its breed has for that, and with a mother that
// carries a baby the baby in front of her. It is kept as the original did, as a Windows bitmap in memory.
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '../context';
import { tdiv } from '../math/petmath';
import { freshBodyState, type BodyState } from '../body/body-state';
import type { Looks } from '../looks/looks';
import type { Rgb } from './colours';
import type { BodyDrawer } from './drawer';
import { Picture } from './picture';
import type { Eyes } from './scene';

type Size = readonly [width: number, height: number];
const WHOLE: Size = [108, 80], BABY: Size = [72, 53];
/** The colour that stands for nothing, and the one shown there. */
const BACK = 0xfd, SHOWN_BACK = 0xf3;
/** Balls that are not wholly in the picture are left out; it has this much more room to the right and below. */
const ROOM = 32;

const HEADER = 40, PIXELS = HEADER + 4 * 256, EXTRA = 4000;

/** Colour numbers, first row first. */
export interface Painting { w: number; h: number; pixels: Uint8Array }

export function portraitPose({ headShot, defaultScales: [pet_scale, ball_scale] }: Looks): [BodyState, Partial<Eyes>] {
  const p = headShot, both = (v?: (number | null)[]): number[] => [v?.[0] ?? 0, v?.[1] ?? 0], lids = both(p?.eyelidHeight), slant = both(p?.eyelidTilt);
  return [
    { ...freshBodyState(), frame: p?.frame ?? 0, pet_scale, ball_scale, rot: p?.rotation ?? 0, tilt: p?.tilt ?? 0, roll: p?.roll ?? 0,
      head: [p?.headRotation ?? 0, p?.headTilt ?? 0, p?.headCock ?? 0], lids },
    { lid0: lids[0], lid1: lids[1], lidoff0: slant[0], lidoff1: slant[1], look: p?.eyeTarget ?? [0, 0], look_mode: p?.eyeTarget ? 1 : 0 },
  ];
}

/** The body as large as fits. */
function painted(drawer: BodyDrawer, [width, height]: Size): Painting {
  const { L, xb } = drawer, [s, eyes] = portraitPose(L), bounds = (): number[] => { xb.getCartesian(s); return s.bounds!; };
  let [l, t, r, b] = bounds() as [number, number, number, number];
  const by = Math.fround(Math.min(width / (r - l), height / (b - t)));
  s.pet_scale = Math.trunc(s.pet_scale * by);
  s.ball_scale = Math.trunc(s.ball_scale * by);
  [l, t, r, b] = bounds() as [number, number, number, number];
  const left = tdiv(l + r, 2) - tdiv(width, 2), top = tdiv(t + b, 2) - tdiv(height, 2), w = (width + 3) & ~3;
  const picture = new Picture(w + ROOM, height + ROOM, BACK, [-left, -top]);
  xb.rezorder = true;
  drawer.drawInto(picture, s, [l, t], eyes);
  const image = picture.image(), pixels = new Uint8Array(w * height);
  for (let y = 0; y < height; y++) pixels.set(image.subarray(y * picture.W, y * picture.W + w), y * w);
  return { w, h: height, pixels };
}

/**
 * Makes room on the right by moving the mother to the left, and puts the baby there. OB-210: the original moves her one
 * column too far, which her leftmost one does not survive. OB-211: where she was, it leaves her old right edge.
 */
export function addBaby({ w, h, pixels }: Painting, baby: Painting, { wholeMother, blankBehind }: { wholeMother: boolean; blankBehind: boolean }): void {
  const isBlank = (x: number): boolean => { for (let y = 0; y < h; y++) if (pixels[y * w + x] !== BACK) return false; return true; };
  let first = 0;
  while (first < w && isBlank(first)) first++;
  // (her first column comes to be the second of the picture)
  const from = first > 0 ? Math.min(wholeMother ? first : first + 1, w) : 0;
  if (from > 1) for (let row = 0; row < w * h; row += w) {
    pixels.copyWithin(row + 1, row + from, row + w);
    const behind = w - from + 1;
    if (blankBehind) pixels.fill(BACK, row + behind, row + w); else if (behind + 1 < w) pixels[row + behind + 1] = BACK;
  }
  for (let y = 0; y < baby.h; y++) for (let x = 0; x < baby.w; x++) {
    const c = baby.pixels[y * baby.w + x]!;
    if (c !== BACK) pixels[(h - 1 - baby.h + y) * w + w - baby.w + x] = c;
  }
}

/** As the game keeps it; the original has room behind the picture. */
export function asBitmap({ w, h, pixels }: Painting, palette: readonly Rgb[]): Uint8Array {
  const file = new Uint8Array(PIXELS + w * h + EXTRA), v = new DataView(file.buffer);
  v.setUint32(0, HEADER, true); v.setInt32(4, w, true); v.setInt32(8, h, true); v.setUint16(12, 1, true); v.setUint16(14, 8, true); v.setUint32(20, w * h, true);
  palette.slice(0, 256).forEach(([r, g, b], c) => file.set([b, g, r], HEADER + 4 * c));
  for (let y = 0; y < h; y++) file.set(pixels.subarray(y * w, (y + 1) * w), PIXELS + (h - 1 - y) * w);
  return file;
}

/** Of a pet that nobody has made one of yet. */
export const emptyPortrait = (palette: readonly Rgb[]): Uint8Array => asBitmap({ w: WHOLE[0], h: WHOLE[1], pixels: new Uint8Array(WHOLE[0] * WHOLE[1]).fill(BACK) }, palette);

/** `run`: whose session's rules count. */
export function portraitFile(drawer: BodyDrawer, baby: BodyDrawer | null = null, run: HasSession = {}): Uint8Array {
  const picture = painted(drawer, WHOLE), fixes = fixesOf(run);
  if (baby) addBaby(picture, painted(baby, BABY), { wholeMother: isOn(fixes, 'OB-210'), blankBehind: isOn(fixes, 'OB-211') });
  return asBitmap(picture, drawer.pal);
}

interface Sitter {
  readonly drawer?: BodyDrawer | null;
  readonly run?: HasSession | null;
  headShot?: Uint8Array | null;
  /** `babyId`: the baby she carries; `entry`: its place in the list of adopted pets. */
  readonly brain?: { readonly babyId?: number; findPetById(id: number): { readonly pet: Sitter } | null; readonly entry?: { thumb?: Uint8Array | null } | null } | null;
}

export function takePortrait(pet: Sitter | null | undefined): void {
  if (!pet?.drawer) return;
  const { brain } = pet, id = brain?.babyId ?? -1, baby = id === -1 ? null : brain!.findPetById(id)?.pet.drawer ?? null;
  pet.headShot = portraitFile(pet.drawer, baby, pet.run ?? {});
  if (brain?.entry) brain.entry.thumb = pet.headShot;
}

/** A portrait in what the game asks of the player. It is only to look at: when a request is written down, it is left out. */
export class Portrait {
  constructor(readonly dib: Uint8Array | null) {}
  toJSON(): undefined { return undefined; }
}
type Entry = { readonly thumb?: Uint8Array | null } | null | undefined;
export const portraitOf = (entry: Entry): Portrait => new Portrait(entry?.thumb ?? null);
export const portraitsOf = (entries: readonly Entry[]): Portrait[] => Object.assign(entries.map(portraitOf), { toJSON: () => undefined });

/** What was put into a bitmap; null: it is some other kind of picture. */
export function paintingIn(file: Uint8Array): (Painting & { colourAt(c: number): Rgb }) | null {
  if (file.length < PIXELS) return null;
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), w = v.getInt32(4, true), h = v.getInt32(8, true);
  if (v.getUint32(0, true) !== HEADER || v.getUint16(14, true) !== 8 || w <= 0 || h <= 0 || w % 4 || file.length < PIXELS + w * h) return null;
  const pixels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) pixels.set(file.subarray(PIXELS + (h - 1 - y) * w, PIXELS + (h - y) * w), y * w);
  return { w, h, pixels, colourAt: (c) => { const at = HEADER + 4 * c; return [file[at + 2]!, file[at + 1]!, file[at]!]; } };
}
/** The picture in a portrait, first row first, as it is shown. */
export function pixelsOf(file: Uint8Array): { w: number; h: number; px: Uint8Array } {
  const { w, h, pixels } = paintingIn(file)!;
  return { w, h, px: pixels.map((c) => (c === BACK ? SHOWN_BACK : c)) };
}
