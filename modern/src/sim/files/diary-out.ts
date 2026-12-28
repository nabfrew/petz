// The Travel Diary as the original has it: "Travel Diary.dat" and the pictures it names, to be unpacked into the folder of
// Petz 4. (Reading one is in src/core/diary-file.ts, which also says what is in it.)
//
// The original opens a picture by the path in the diary as it stands. When it starts it makes its own folder the
// current one (0x00453AB2 to 0x00453B3D), so a path that begins there will do, wherever the game is installed.
import { LONGEST_COMMENT, type DiaryPage } from '@/core/diary';
import type { ZipFile } from '@/core/zip';
import { byteOf } from '../family/letters';

export const DIARY_FILE = 'Travel Diary.dat';
/** For the pictures: one of their own, for in "PetzPix" the player's photos there may have the same names. */
export const PICTURES = 'Diary Pictures';
/** Longer ones Windows of that time cannot open, and the original has no room for them. */
const LONGEST_PATH = 259, LONGEST_NAME = 60;
const BLANK = 0x20, UNKNOWN = 0x3f;

/** Its letters as bytes. `isSame`: none of them had to be another. */
function inBytes(text: string): { readonly bytes: number[]; readonly isSame: boolean } {
  const bytes: number[] = [];
  let isSame = true;
  for (const c of text.normalize('NFC')) {
    const code = c.codePointAt(0)!, isControl = code < BLANK || (code > 0x7e && code < 0xa0);
    if (!code) continue;                                    // (there it is the end of the text)
    const byte = isControl ? code : byteOf(c);
    // (a mark for the letter before, or something that only says how others are to be shown)
    if (byte === null && /[\p{M}\p{Cf}]/u.test(c)) { isSame = false; continue; }
    if (byte === null || (!isControl && NAMES.decode(Uint8Array.of(byte)) !== c)) isSame = false;
    bytes.push(byte ?? UNKNOWN);
  }
  return { bytes, isSame };
}
const NAMES = new TextDecoder('windows-1252');

/** The file; and on which pages (counted from 1) letters are others, or the end of the comment is missing. */
export interface DiaryWritten { readonly bytes: Uint8Array; readonly otherLetters: readonly number[]; readonly cutShort: readonly number[] }

/** Pages with the paths of their pictures as they are to be in it. */
export function writeDiaryFile(pages: readonly { readonly path: string; readonly comment: string }[]): DiaryWritten {
  const otherLetters: number[] = [], cutShort: number[] = [], texts: number[][] = [], CR = 13;
  pages.forEach(({ path, comment }, i) => {
    const words = inBytes(comment.replace(/\r\n?|\n/g, '\r\n')), where = inBytes(path);
    if (!words.isSame || !where.isSame) otherLetters.push(i + 1);
    let end = words.bytes.length;
    if (end > LONGEST_COMMENT) {
      cutShort.push(i + 1);
      end = LONGEST_COMMENT;
      if (words.bytes[end - 1] === CR) end--;               // (not half the end of a line)
    }
    texts.push(where.bytes.slice(0, LONGEST_PATH), words.bytes.slice(0, end));
  });
  const pairs = Math.max(1, Math.ceil(pages.length / 2));
  while (texts.length < 4 * pairs) texts.push([]);
  const bytes = new Uint8Array(texts.reduce((n, t) => n + 4 + t.length, 4)), view = new DataView(bytes.buffer);
  view.setInt32(0, pairs, true);
  let at = 4;
  for (const text of texts) { view.setInt32(at, text.length, true); bytes.set(text, at + 4); at += 4 + text.length; }
  return { bytes, otherLetters, cutShort };
}

/** A name for a picture that every Windows and every ZIP program has the same way: plain letters only. `taken` gets it. */
export function pictureName(from: string, taken: Set<string>): string {
  const file = from.slice(Math.max(from.lastIndexOf('\\'), from.lastIndexOf('/')) + 1).replace(/\.[^.]*$/, '');
  const plain = NAMES.decode(Uint8Array.from(inBytes(file).bytes)).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9 ()_-]+/g, '_').slice(0, LONGEST_NAME).trim(), RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
  const base = !/[A-Za-z0-9]/.test(plain) || RESERVED.test(plain) ? 'picture' : plain;
  let name = `${base}.bmp`;
  for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} (${k}).bmp`;
  taken.add(name.toLowerCase());
  return name;
}

/** Whether the original can show this file as it is: a .bmp of the usual kind, not packed, with nothing missing. */
export function isOriginalPicture(file: Uint8Array): boolean {
  const HEAD = 54, USUAL = 40, LARGEST = 0x7fff;
  if (file.length < HEAD || file[0] !== 0x42 || file[1] !== 0x4d) return false;
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), from = v.getUint32(10, true), w = v.getInt32(18, true), h = v.getInt32(22, true), bits = v.getUint16(28, true), size = v.getUint32(34, true), colours = v.getUint32(46, true), pixels = (w * bits + 31 >>> 5) * 4 * h;
  if (v.getUint32(14, true) !== USUAL || v.getUint16(26, true) !== 1 || v.getUint32(30, true) !== 0 || ![1, 4, 8, 24].includes(bits)) return false;
  if (w < 1 || h < 1 || w > LARGEST || h > LARGEST || colours > (bits <= 8 ? 2 ** bits : 0)) return false;
  if (size && size < pixels) return false;                  // (it reads as many as are said to be there)
  return from >= HEAD + (bits <= 8 ? 4 * (colours || 2 ** bits) : 0) && from + Math.max(size, pixels) <= file.length;
}
/** The room for a picture on a page there. A larger one is made smaller by leaving out lines, which makes it darker and its colours odd. */
export const ROOM = { w: 221, h: 191 } as const;

export interface DiaryOut extends Omit<DiaryWritten, 'bytes'> {
  /** What goes into the ZIP. */
  readonly files: readonly ZipFile[];
  readonly pictures: number;
  /** The pages whose picture is not there. Its path is. */
  readonly missing: readonly number[];
}

/** `pictures`: by what the pages know them by, each a .bmp that the original can show. */
export function diaryOut(pages: readonly DiaryPage[], pictures: ReadonlyMap<string, Uint8Array>, date: Date): DiaryOut {
  const taken = new Set<string>(), names = new Map<string, string>(), missing: number[] = [], files: ZipFile[] = [];
  const paths = pages.map(({ picture, from }, i) => {
    const bytes = picture === null ? undefined : pictures.get(picture);
    if (picture === null || !bytes) { if (picture || from) missing.push(i + 1); return from; }
    if (!names.has(picture)) {
      const name = pictureName(from, taken);
      names.set(picture, name);
      files.push({ name: `${PICTURES}/${name}`, bytes, date });
    }
    return `${PICTURES}\\${names.get(picture)}`;
  });
  const { bytes, otherLetters, cutShort } = writeDiaryFile(pages.map(({ comment }, i) => ({ comment, path: paths[i]! })));
  const readMe = new TextEncoder().encode(READ_ME.join('\r\n'));
  return { files: [{ name: DIARY_FILE, bytes, date }, { name: 'Travel Diary - read me.txt', bytes: readMe, date }, ...files], pictures: names.size, missing, otherLetters, cutShort };
}

/** (Plain letters only: it may be read on an old computer.) */
const READ_ME = [
  'A Travel Diary for Petz 4', '',
  '1. Close Petz 4.',
  '2. Is there a file "Travel Diary.dat" in the folder of the game, where "Petz 4.exe" is? Then you have a diary there already: make a copy of it first, for this one takes its place.',
  `3. Unpack everything into that folder, so that "Travel Diary.dat" and the folder "${PICTURES}" are beside "Petz 4.exe".`,
  '4. Start the game: Petz menu, Travel Diary.', '',
  'Is it still the old diary? Windows may keep a copy of its own when the game is in "Program Files". Look for "Travel Diary.dat" in',
  '   %LOCALAPPDATA%\\VirtualStore\\Program Files (x86)', 'and unpack everything there, beside it.', '',
  'Are the pictures missing? Start the game again: it finds them from its own folder, and may be looking in another one after you have chosen a file.', '',
];
