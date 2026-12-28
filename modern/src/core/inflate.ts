// Unpacks what was packed as "deflate" (RFC 1951), for browsers without DecompressionStream: Safari and Firefox had none before 2023.

const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const LONGEST = 15, END = 256;

/** How many codes there are of each length, and what they stand for, in their order. */
interface Codes { counts: Uint16Array; symbols: Uint16Array }
function codes(lengths: ArrayLike<number>): Codes {
  const counts = new Uint16Array(LONGEST + 1), starts = new Uint16Array(LONGEST + 2), symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  for (let n = 1; n <= LONGEST; n++) starts[n + 1] = starts[n]! + counts[n]!;
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[starts[lengths[i]!]!++] = i;
  return { counts, symbols };
}
const USUAL = codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), USUAL_DISTANCES = codes(new Array<number>(30).fill(5));

/** `size`: how much it is unpacked. Throws when that is not what comes of it. */
export function inflate(packed: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size), wrong = (): never => { throw new Error('packed data that is damaged'); };
  let at = 0, held = 0, n = 0, to = 0;
  const bits = (count: number): number => {
    while (n < count) { if (at >= packed.length) wrong(); held |= packed[at++]! << n; n += 8; }
    const v = held & (1 << count) - 1;
    held >>>= count;
    n -= count;
    return v;
  };
  const next = ({ counts, symbols }: Codes): number => {
    let code = 0, first = 0, index = 0;
    for (let length = 1; length <= LONGEST; length++) {
      code |= bits(1);
      const count = counts[length]!;
      if (code - count < first) return symbols[index + code - first]!;
      index += count;
      first = first + count << 1;
      code <<= 1;
    }
    return wrong();
  };
  const block = (all: Codes, distances: Codes): void => {
    for (;;) {
      const s = next(all);
      if (s === END) return;
      if (s < END) { if (to >= size) wrong(); out[to++] = s; continue; }
      const k = s - END - 1;
      if (k >= LENGTHS.length) wrong();
      const length = LENGTHS[k]! + bits(LENGTH_BITS[k]!), d = next(distances);
      if (d >= DISTANCES.length) wrong();
      const back = DISTANCES[d]! + bits(DISTANCE_BITS[d]!);
      if (back > to || to + length > size) wrong();
      for (let i = 0; i < length; i++, to++) out[to] = out[to - back]!;
    }
  };
  const ownCodes = (): [Codes, Codes] => {
    const many = bits(5) + 257, distances = bits(5) + 1, few = bits(4) + 4, short = new Uint8Array(19), lengths = new Uint8Array(many + distances);
    for (let i = 0; i < few; i++) short[ORDER[i]!] = bits(3);
    const how = codes(short);
    for (let i = 0; i < lengths.length;) {
      const s = next(how);
      if (s < 16) { lengths[i++] = s; continue; }
      if (s === 16 && !i) wrong();
      const value = s === 16 ? lengths[i - 1]! : 0, times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
      if (i + times > lengths.length) wrong();
      lengths.fill(value, i, i += times);
    }
    return [codes(lengths.subarray(0, many)), codes(lengths.subarray(many))];
  };
  for (let isLast = 0; !isLast;) {
    isLast = bits(1);
    const kind = bits(2);
    if (kind === 1) block(USUAL, USUAL_DISTANCES);
    else if (kind === 2) block(...ownCodes());
    else if (kind === 0) {
      held = n = 0;                                         // (the rest of the byte is nothing)
      const length = packed[at]! | packed[at + 1]! << 8;
      if (at + 4 > packed.length || (packed[at + 2]! | packed[at + 3]! << 8) !== (~length & 0xffff) || at + 4 + length > packed.length || to + length > size) wrong();
      out.set(packed.subarray(at + 4, at += 4 + length), to);
      to += length;
    } else wrong();
  }
  return to === size ? out : wrong();
}
