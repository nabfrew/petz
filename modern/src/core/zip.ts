// Writes a ZIP: several files, in folders, as one to download. A file is made
// smaller where the browser can and it helps, in the one way that every program can unpack. (Not for more than 65,535 files or 4 gigabytes: that would take another form.)
import { crc32 } from './crc32';
import { inOne, packed } from './packed';

export interface ZipFile {
  /** With its folders, parted by "/": "PetzPix/petz1.bmp". Any letters. */
  readonly name: string;
  readonly bytes: Uint8Array;
  /** When it was changed last, as the clock of this place has it. Not said: 1980, the earliest there is. */
  readonly date?: Date;
}

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, VERSION = 20, NAMES_IN_UTF8 = 0x800, AS_IT_IS = 0, DEFLATED = 8;
const LOCAL_SIZE = 30, CENTRAL_SIZE = 46, END_SIZE = 22, MOST_FILES = 0xffff, LARGEST = 0xffffffff;

/** The time and the day, as DOS had them: in steps of two seconds, from 1980 to 2107. */
function dosTime(date: Date | undefined): readonly [time: number, day: number] {
  const year = date ? date.getFullYear() : NaN, FIRST = 1980, LAST = 2107;
  if (!date || !(year >= FIRST && year <= LAST)) return [0, 1 << 5 | 1];
  return [date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1, year - FIRST << 9 | date.getMonth() + 1 << 5 | date.getDate()];
}

/** A name that would lead out of the folder it is unpacked into, or that some systems cannot have. */
const isBad = (name: string): boolean => /[\\:\0]/.test(name) || name.split('/').some((part) => !part || part === '.' || part === '..');

/** Throws a RangeError when a name cannot be, is there twice (capitals make no difference), or when it is too much for a ZIP. */
export async function zip(files: readonly ZipFile[]): Promise<Uint8Array<ArrayBuffer>> {
  const seen = new Set<string>(), checked = files.map(({ name, bytes, date }) => {
    const same = name.normalize('NFC').toLowerCase();
    if (isBad(name) || seen.has(same)) throw new RangeError(`not a name for a file in a ZIP, or there twice: ${name}`);
    seen.add(same);
    return { name: new TextEncoder().encode(name), bytes, time: dosTime(date), sum: crc32(bytes) };
  });
  if (checked.length > MOST_FILES) throw new RangeError('too much for a ZIP');
  const all: ((typeof checked)[number] & { way: number; inside: Uint8Array })[] = [];
  for (const file of checked) {
    const small = file.bytes.length ? await packed([file.bytes as Uint8Array<ArrayBuffer>], 'deflate-raw') : null, isSmaller = small !== null && small.reduce((n, p) => n + p.length, 0) < file.bytes.length;
    all.push({ ...file, way: isSmaller ? DEFLATED : AS_IT_IS, inside: isSmaller ? inOne(small) : file.bytes });
  }
  const list = all.reduce((n, f) => n + CENTRAL_SIZE + f.name.length, 0), start = all.reduce((n, f) => n + LOCAL_SIZE + f.name.length + f.inside.length, 0);
  if (start + list > LARGEST || all.some((f) => f.bytes.length > LARGEST) || all.some((f) => f.name.length > 0xffff)) throw new RangeError('too much for a ZIP');

  const out = new Uint8Array(start + list + END_SIZE), view = new DataView(out.buffer);
  let at = 0;
  const short = (...numbers: number[]): void => { for (const n of numbers) { view.setUint16(at, n, true); at += 2; } };
  const long = (...numbers: number[]): void => { for (const n of numbers) { view.setUint32(at, n, true); at += 4; } };
  const put = (bytes: Uint8Array): void => { out.set(bytes, at); at += bytes.length; };
  /** What is said of a file before it and again in the list: how it is packed, when, its sum and sizes. */
  const about = ({ name, bytes, time, sum, way, inside }: (typeof all)[number]): void => { short(VERSION, NAMES_IN_UTF8, way, ...time); long(sum, inside.length, bytes.length); short(name.length, 0); };

  const places = all.map((file) => { const place = at; long(LOCAL); about(file); put(file.name); put(file.inside); return place; });
  all.forEach((file, i) => { long(CENTRAL); short(VERSION); about(file); short(0, 0, 0); long(0, places[i]!); put(file.name); });
  long(END); short(0, 0, all.length, all.length); long(list, start); short(0);
  return out;
}
