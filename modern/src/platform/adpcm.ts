// Most of the game's sounds are packed in two ways that browsers do not know (Microsoft's and IMA's ADPCM): four bits
// for each sample, which say how it differs from what the ones before it let expect.

export interface WavHeader {
  /** How it is packed: 1 not at all. */
  readonly tag: number;
  readonly channels: number;
  readonly rate: number;
  /** Bytes, and samples, of a block. */
  readonly align: number;
  readonly perBlock: number;
  /** Microsoft's: how much the last sample and the one before it count. */
  readonly coefs: readonly (readonly [number, number])[];
  readonly data: readonly [start: number, length: number];
}
const MICROSOFT = 2, IMA = 0x11;

export function wavInfo(file: ArrayBuffer): WavHeader | null {
  const v = new DataView(file);
  let head: Omit<WavHeader, 'data'> | null = null;
  for (let at = 12; at + 8 <= v.byteLength;) {
    const name = String.fromCharCode(...new Uint8Array(file, at, 4)), length = v.getUint32(at + 4, true), short = (i: number): number => v.getUint16(at + 8 + i, true);
    if (name === 'fmt ' && !head) {
      const tag = short(0), coefs = Array.from({ length: tag === MICROSOFT ? short(20) : 0 }, (_, i): [number, number] => [v.getInt16(at + 30 + 4 * i, true), v.getInt16(at + 32 + 4 * i, true)]);
      head = { tag, channels: short(2), rate: v.getUint32(at + 12, true), align: short(12), perBlock: length >= 20 ? short(18) : 0, coefs };
    } else if (name === 'data' && head) return { ...head, data: [at + 8, Math.min(length, v.byteLength - at - 8)] };
    at += 8 + length + (length & 1);
  }
  return null;
}

const within16Bits = (n: number): number => Math.max(-32768, Math.min(32767, n));
const IMA_STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371,
  408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
  10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const IMA_CHANGE = [-1, -1, -1, -1, 2, 4, 6, 8];
const MICROSOFT_CHANGE = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230];
const MICROSOFT_HEAD = 7, SMALLEST_STEP = 16;

function imaBlock(b: DataView, at: number, end: number, put: (sample: number) => void): void {
  let sample = b.getInt16(at, true), step = b.getUint8(at + 2);
  put(sample);
  for (let i = at + 4; i < end; i++) for (const bits of [b.getUint8(i) & 15, b.getUint8(i) >> 4]) {
    const size = IMA_STEPS[step]!, change = (size >> 3) + (bits & 4 ? size : 0) + (bits & 2 ? size >> 1 : 0) + (bits & 1 ? size >> 2 : 0);
    sample = within16Bits(bits & 8 ? sample - change : sample + change);
    step = Math.max(0, Math.min(IMA_STEPS.length - 1, step + IMA_CHANGE[bits & 7]!));
    put(sample);
  }
}
function microsoftBlock(b: DataView, at: number, end: number, coefs: WavHeader['coefs'], put: (sample: number) => void): void {
  const [ofLast, ofBefore] = coefs[b.getUint8(at)]!;
  let step = b.getInt16(at + 1, true), last = b.getInt16(at + 3, true), before = b.getInt16(at + 5, true);
  put(before);
  put(last);
  for (let i = at + MICROSOFT_HEAD; i < end; i++) for (const bits of [b.getUint8(i) >> 4, b.getUint8(i) & 15]) {
    const sample = within16Bits(((last * ofLast + before * ofBefore) >> 8) + (bits & 8 ? bits - 16 : bits) * step);
    before = last;
    last = sample;
    step = Math.max(SMALLEST_STEP, (MICROSOFT_CHANGE[bits]! * step) >> 8);
    put(sample);
  }
}

/** Its samples; null: it is not packed so. (All that are have one channel.) */
export function decodeAdpcm(file: ArrayBuffer, info = wavInfo(file)): Int16Array | null {
  if (!info || (info.tag !== MICROSOFT && info.tag !== IMA) || info.channels !== 1) return null;
  const { align, perBlock, tag, coefs } = info, b = new DataView(file, ...info.data), samples = new Int16Array(Math.ceil(b.byteLength / align) * perBlock);
  // (of a last block that is cut short Windows plays what there is in Microsoft's, and nothing in IMA's)
  const least = tag === MICROSOFT ? MICROSOFT_HEAD : align;
  for (let at = 0, block = 0; at + least <= b.byteLength; at += align, block += perBlock) {
    const end = Math.min(at + align, b.byteLength);
    let next = block;
    const put = (sample: number): void => { samples[next++] = sample; };
    if (tag === IMA) imaBlock(b, at, end, put); else microsoftBlock(b, at, end, coefs, put);
  }
  return samples;
}
