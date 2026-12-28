// The original's file for a live pet (.ply), which its plug-in for the browsers of 1999 read: a list of files, and then
// these. In it are the pet's file, the files of what it wears unless every plug-in has it, and the picture behind it.

const HEAD = mark('plyHed'), BETWEEN = mark('plySep'), END = mark('plyEOF');
function mark(word: string): Uint8Array { return Uint8Array.from(`\0${word}\0`, (c) => c.charCodeAt(0)); }
/** What there is of it beside the files: once, and for every file besides its name. */
const FIXED = 0x18, EACH = 13;
export const WALLPAPER = 'wallpaper';

export type NamedFile = readonly [name: string, bytes: Uint8Array];

/** (The names in one byte a letter.) */
export function writePly(files: readonly NamedFile[]): Uint8Array {
  const total = files.reduce((n, [name, bytes]) => n + bytes.length + name.length + EACH, FIXED), out = new Uint8Array(total), view = new DataView(out.buffer);
  let at = 0;
  const put = (bytes: Uint8Array): void => { out.set(bytes, at); at += bytes.length; }, number = (n: number): void => { view.setInt32(at, n, true); at += 4; };
  put(HEAD); number(total); number(files.length);
  for (const [name, bytes] of files) { put(Uint8Array.from(`${name}\0`, (c) => c.charCodeAt(0))); number(bytes.length); }
  for (const [, bytes] of files) { put(bytes); put(BETWEEN); }
  put(END);
  return out;
}

/** null: it is none, or it is damaged. */
export function readPly(bytes: Uint8Array): NamedFile[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), isAt = (at: number, what: Uint8Array): boolean => what.every((b, i) => bytes[at + i] === b);
  if (bytes.length < 16 || !isAt(0, HEAD)) return null;
  const count = view.getInt32(12, true), list: { name: string; size: number }[] = [];
  let at = 16;
  if (count <= 0) return null;
  for (let i = 0; i < count; i++) {
    const end = bytes.indexOf(0, at);
    if (end < 0 || end + 5 > bytes.length) return null;
    const size = view.getInt32(end + 1, true);
    if (size < 0) return null;
    list.push({ name: String.fromCharCode(...bytes.subarray(at, end)), size });
    at = end + 5;
  }
  const files: NamedFile[] = [];
  for (const { name, size } of list) {
    if (!isAt(at + size, BETWEEN)) return null;
    files.push([name, bytes.slice(at, at + size)]);
    at += size + BETWEEN.length;
  }
  return isAt(at, END) ? files : null;
}
