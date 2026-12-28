// A whole saved game as one file ("Save Game to a File"): a head that never changes its form, and after it, packed where the
// browser can, a list of what there is and the contents one after the other.
//
//    0  'PETZGAME'
//    8  the version of this form (VERSION)          12  the FORMAT of what is in it (platform/storage.ts)
//   16  when it was saved (milliseconds, a double)
//   24  0: as it is, 1: gzip                        28  the length of what follows the head
//   32  its CRC-32                                  36  its length unpacked
//   40  the CRC-32 of the head up to here
//   44  the length of the list, the list (JSON), the contents
//
// Later versions have to read every earlier one. Nothing in the file but the head knows the time, so two of one state differ only there.
import { crc32 } from './crc32';
import { inflate } from './inflate';
import { packed, unpackedBy } from './packed';

export const VERSION = 1, ENDING = '.petzgame';
const MARK = 'PETZGAME', HEAD = 44, PLAIN = 0, GZIP = 1;

export interface SavedGame {
  format: number;
  /** When: in milliseconds. */
  saved: number;
  /** The small values, by their names. */
  values: ReadonlyMap<string, string>;
  /** The files, by folder and name. */
  folders: ReadonlyMap<string, ReadonlyMap<string, Uint8Array>>;
}
interface List { values: [string, string][]; files: [folder: string, [name: string, length: number][]][] }

/** foreign: it is no saved game. damaged: it was one. newer: this version of the game does not know it. */
export type SaveFileTrouble = 'foreign' | 'damaged' | 'newer';
export class SaveFileError extends Error { constructor(readonly why: SaveFileTrouble) { super(`a saved game that is ${why}`); } }

const inOrder = <T>(m: ReadonlyMap<string, T>): [string, T][] => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
type Part = Uint8Array<ArrayBuffer>;

export async function writeSaveFile({ format, saved, values, folders }: SavedGame): Promise<Blob> {
  const files = inOrder(folders).map(([folder, inIt]) => [folder, inOrder(inIt)] as const);
  const list: List = { values: inOrder(values), files: files.map(([folder, inIt]) => [folder, inIt.map(([name, bytes]) => [name, bytes.length])]) };
  const text = new TextEncoder().encode(JSON.stringify(list)), before = new Uint8Array(4);
  new DataView(before.buffer).setUint32(0, text.length, true);
  const plain: Part[] = [before, text, ...files.flatMap(([, inIt]) => inIt.map(([, bytes]) => bytes as Part))], small = await packed(plain, 'gzip'), body = small ?? plain;
  const length = (all: readonly Part[]): number => all.reduce((n, p) => n + p.length, 0);
  const head = new Uint8Array(HEAD), v = new DataView(head.buffer);
  head.set(new TextEncoder().encode(MARK));
  v.setUint32(8, VERSION, true); v.setUint32(12, format, true); v.setFloat64(16, saved, true);
  for (const [i, n] of [small ? GZIP : PLAIN, length(body), body.reduce((c, p) => crc32(p, c), 0), length(plain)].entries()) {
    if (n > 0xffffffff) throw new RangeError('a game that is too large for a file');
    v.setUint32(24 + 4 * i, n, true);
  }
  v.setUint32(40, crc32(head.subarray(0, 40)), true);
  return new Blob([head, ...body], { type: 'application/octet-stream' });
}

/** gzip as CompressionStream makes it: ten bytes, the packed data, eight bytes. */
const GZIP_HEAD = 10, GZIP_END = 8;
async function unpacked(bytes: Part, size: number): Promise<Part> {
  if (!globalThis.DecompressionStream) {
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[3] !== 0) throw new SaveFileError('damaged');
    return inflate(bytes.subarray(GZIP_HEAD, bytes.length - GZIP_END), size);
  }
  return unpackedBy(bytes, 'gzip');
}

/** All of it is looked at before anything is given back. Throws SaveFileError. `format`: the newest that is known here. */
export async function readSaveFile(file: Part, format: number): Promise<SavedGame> {
  const mark = new TextEncoder().encode(MARK);
  if (!file.length || !mark.subarray(0, file.length).every((b, i) => b === file[i])) throw new SaveFileError('foreign');
  if (file.length < HEAD) throw new SaveFileError('damaged');
  const v = new DataView(file.buffer, file.byteOffset), [version, itsFormat, kind, length, sum, size, headSum] = [8, 12, 24, 28, 32, 36, 40].map((at) => v.getUint32(at, true)) as [number, number, number, number, number, number, number];
  if (crc32(file.subarray(0, 40)) !== headSum) throw new SaveFileError('damaged');
  if (version > VERSION || itsFormat > format) throw new SaveFileError('newer');
  const body = file.subarray(HEAD);
  if (body.length !== length || crc32(body) !== sum) throw new SaveFileError('damaged');
  try {
    const all = kind === GZIP ? await unpacked(body, size) : body;
    if (all.length !== size) throw new SaveFileError('damaged');
    const textEnd = 4 + new DataView(all.buffer, all.byteOffset).getUint32(0, true);
    const { values, files } = JSON.parse(new TextDecoder().decode(all.subarray(4, textEnd))) as List;
    let at = textEnd;
    const folders = new Map(files.map(([folder, inIt]) => [folder, new Map(inIt.map(([name, n]) => {
      if (!Number.isInteger(n) || n < 0 || at + n > size) throw new SaveFileError('damaged');
      return [name, all.subarray(at, at += n)] as const;
    }))] as const));
    if (at !== size || values.some((pair) => pair.length !== 2 || pair.some((s) => typeof s !== 'string'))) throw new SaveFileError('damaged');
    return { format: itsFormat, saved: v.getFloat64(16, true), values: new Map(values), folders };
  } catch (e) {
    // (too large for the memory there is: that is not the file's fault)
    if (e instanceof RangeError && /alloc|memory|length/i.test(e.message)) throw e;
    throw new SaveFileError('damaged');
  }
}

const two = (n: number): string => String(n).padStart(2, '0');
/** 'Petz 4 2026-12-28 1530.petzgame', by the player's clock. */
export const saveFileName = (saved: number): string => {
  const d = new Date(saved);
  return `Petz 4 ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}${ENDING}`;
};
