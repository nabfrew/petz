// The game's 256 colours. A picture holds colour numbers. 10 to 149 are 14 families of ten shades, light to
// dark, which bodies are painted with; what falls outside belongs to Windows or to the scenery.

export type Rgb = [red: number, green: number, blue: number];

/** Windows keeps some places of a palette for itself. These are its colours there as they were in the nineties. */
const WINDOWS: Record<number, Rgb> = {
  0: [0, 0, 0], 8: [192, 220, 192], 9: [166, 202, 240], 231: [192, 192, 192], 243: [0, 0, 128], 246: [255, 251, 240], 247: [160, 160, 164], 255: [255, 255, 255],
};

/** The palette as the game shows it, from the one in its data. */
export const gamePalette = (data: readonly (readonly number[])[]): Rgb[] => data.map((c, i) => [...(WINDOWS[i] ?? c)] as Rgb);

/** A colour's place in the table of the nearest colours: 16 steps of red, green and blue. */
export const coarsePlace = (r: number, g: number, b: number): number => ((b & 0xf0) << 4) | (g & 0xf0) | (r >> 4);

/** For each of 4096 coarse colours the number of the nearest one in the palette. */
export function nearestColours(palette: readonly Rgb[]): Uint8Array {
  const table = new Uint8Array(4096);
  for (let i = 0; i < 4096; i++) {
    const r = (i & 15) * 17, g = ((i >> 4) & 15) * 17, b = ((i >> 8) & 15) * 17;
    let least = Infinity;
    for (let n = 1; n < 255; n++) {
      const [pr, pg, pb] = palette[n]!, far = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (far < least) { least = far; table[i] = n; }
    }
  }
  // Windows' own colours are found by themselves
  for (const [from, to] of [[0, 10], [238, 248]] as const) for (let n = from; n < to; n++) table[coarsePlace(...palette[n]!)] = n;
  return table;
}

const FAMILY = 10, FIRST = 10, END = 150;
/** Has the colour lighter and darker sisters? */
export const hasShades = (c: number): boolean => c >= FIRST && c < END;
export const familyOf = (c: number): number => Math.trunc((c - FIRST) / FAMILY);
export const shadeOf = (c: number): number => (c - FIRST) % FAMILY;

/** `by` shades darker (or lighter), within the family. */
export function shaded(c: number, by: number): number {
  if (!hasShades(c)) return c;
  const lightest = familyOf(c) * FAMILY + FIRST;
  return Math.max(lightest, Math.min(lightest + FAMILY - 1, c + by));
}

/** Which number to put into the picture for each colour a breed file names: those with shades as they are, the others by the nearest colour. */
export const pictureColours = (palette: readonly Rgb[], nearest: Uint8Array): number[] =>
  palette.map((c, n) => (hasShades(n) ? n : nearest[coarsePlace(...c)]!));

/** Black, white and two of Windows' colours are asked for under other numbers. */
const OTHER_NUMBER: Record<number, number> = { 0: 0xf5, 0xff: 0xf4, 8: 7, 9: 0xf8 };

/** `pictureColours` for a colour as a body has it. Below 0 is no colour; where one is needed all the same, it is counted from the end. */
export const inkOf = (colours: readonly number[], c: number): number => colours[(OTHER_NUMBER[c] ?? c) & 0xff]!;
