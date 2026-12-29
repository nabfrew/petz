// The movements of a body (BDT files, src/sim/body/ballz-files.ts) written so that they pack to half the size: each frame as
// how it differs from the one before, and the same number of all frames side by side. The files come back byte for byte.
const START = 4 + 2 + 78, FRAME_HEADER = 14, BALL = 10, ANGLES_AT = 6, MOST_CHANGES = 1000;

/** What it takes to write a file back: the balls of its body and how many frames it has. */
export type Shape = readonly [ballz: number, frames: number];

/** Where the frames of a file begin, and its end; null: they are not frames of so many balls. */
function framesIn(bdt: Uint8Array, ballz: number): number[] | null {
  const v = new DataView(bdt.buffer, bdt.byteOffset, bdt.length), size = FRAME_HEADER + BALL * ballz, at = [START];
  while (at.at(-1)! < bdt.length) {
    const changes = at.at(-1)! + size, n = changes + 2 <= bdt.length ? v.getInt16(changes, true) : -1;
    if (n < 0 || n > MOST_CHANGES) return null;
    at.push(changes + 2 + 4 * n);
  }
  return at.length > 1 && at.at(-1) === bdt.length ? at : null;
}
/** Two bytes that are one number; the angles of a ball are single bytes. */
const isNumber = (column: number): boolean => column < FRAME_HEADER || (column - FRAME_HEADER) % BALL < ANGLES_AT;
/** Small numbers of either sign as small ones without: 0, -1, 1, -2... */
const folded = (n: number, bits: number): number => ((n << 1) ^ (n << (32 - bits) >> 31)) & ((1 << bits) - 1);
const unfolded = (n: number): number => (n >>> 1) ^ -(n & 1);

/** As long as the file was: what stands before the frames, the changed sizes of each, and then the frames themselves, column by column. */
export function foldMovements(bdt: Uint8Array, bodies: Iterable<number>): { readonly bytes: Uint8Array; readonly shape: Shape } | null {
  for (const ballz of bodies) {
    const at = framesIn(bdt, ballz);
    if (!at) continue;
    const size = FRAME_HEADER + BALL * ballz, frames = at.length - 1, out = new Uint8Array(bdt.length);
    out.set(bdt.subarray(0, START));
    let to = START;
    for (let f = 0; f < frames; f++) { const changes = bdt.subarray(at[f]! + size, at[f + 1]); out.set(changes, to); to += changes.length; }
    for (let c = 0; c < size; c++) {
      const isTwo = isNumber(c);
      for (let f = 0, before = 0; f < frames; f++) {
        const from = at[f]! + c, now = isTwo ? bdt[from]! | bdt[from + 1]! << 8 : bdt[from]!, n = folded(now - before, isTwo ? 16 : 8);
        out[to + f] = n;
        if (isTwo) out[to + frames + f] = n >> 8;
        before = now;
      }
      to += isTwo ? 2 * frames : frames;
      if (isTwo) c++;
    }
    return { bytes: out, shape: [ballz, frames] };
  }
  return null;
}

export function unfoldMovements(bytes: Uint8Array, [ballz, frames]: Shape): Uint8Array {
  const size = FRAME_HEADER + BALL * ballz, out = new Uint8Array(bytes.length), v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), at: number[] = [];
  out.set(bytes.subarray(0, START));
  let from = START, start = START;
  for (let f = 0; f < frames; f++) {
    const length = 2 + 4 * v.getInt16(from, true);
    at.push(start);
    out.set(bytes.subarray(from, from + length), start + size);
    from += length;
    start += size + length;
  }
  for (let c = 0; c < size; c++) {
    const isTwo = isNumber(c);
    for (let f = 0, now = 0; f < frames; f++) {
      now += unfolded(isTwo ? bytes[from + f]! | bytes[from + frames + f]! << 8 : bytes[from + f]!);
      out[at[f]! + c] = now;
      if (isTwo) out[at[f]! + c + 1] = now >> 8;
    }
    from += isTwo ? 2 * frames : frames;
    if (isTwo) c++;
  }
  return out;
}
