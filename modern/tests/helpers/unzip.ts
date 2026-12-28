// Takes our own ZIP files (src/core/zip.ts) apart, by the list at their end and not by what stands before each file.
import { inflateRawSync } from 'node:zlib';
import { crc32 } from '@/core/crc32';

export function unzip(zip: Uint8Array): { name: string; bytes: Uint8Array; date: Date }[] {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength), end = zip.length - 22;
  if (v.getUint32(end, true) !== 0x06054b50) throw new Error('no end');
  let at = v.getUint32(end + 16, true);
  const out = Array.from({ length: v.getUint16(end + 10, true) }, () => {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('not in the list');
    const [time, day] = [v.getUint16(at + 12, true), v.getUint16(at + 14, true)], [sum, size, long, place] = [16, 20, 28, 42].map((o) => (o === 28 ? v.getUint16(at + o, true) : v.getUint32(at + o, true))) as [number, number, number, number];
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + long));
    if (v.getUint32(place, true) !== 0x04034b50 || new TextDecoder().decode(zip.subarray(place + 30, place + 30 + long)) !== name || v.getUint32(place + 14, true) !== sum || v.getUint32(place + 18, true) !== size) throw new Error(`${name}: not as in the list`);
    const way = v.getUint16(at + 10, true), whole = v.getUint32(at + 24, true);
    if (v.getUint16(place + 8, true) !== way || v.getUint32(place + 22, true) !== whole) throw new Error(`${name}: not as in the list`);
    const from = place + 30 + long + v.getUint16(place + 28, true), inside = zip.slice(from, from + size), bytes = way === 8 ? new Uint8Array(inflateRawSync(inside)) : inside;
    if (bytes.length !== whole) throw new Error(`${name}: another length`);
    if (crc32(bytes) !== sum) throw new Error(`${name}: another sum`);
    at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    return { name, bytes, date: new Date(1980 + (day >> 9), (day >> 5 & 15) - 1, day & 31, time >> 11, time >> 5 & 63, 2 * (time & 31)) };
  });
  if (at !== end) throw new Error('something between the list and the end');
  return out;
}
