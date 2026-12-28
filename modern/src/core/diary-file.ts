// The original's file "Travel Diary.dat": the number of pairs of pages, then for each page the path of its picture and
// the comment, each with its length before it. All numbers have four bytes, the lowest first. Of the pictures it holds
// nothing: they are files of their own. It comes from anywhere, so nothing in it is believed.

export interface OldPage { readonly comment: string; /** The path of its picture; '' when it has none. */ readonly path: string }
/** `isWhole`: false when the file ends too early, or goes on with something else; the pages before that are there. */
export interface OldDiary { readonly pages: readonly OldPage[]; readonly isWhole: boolean }

const MOST_PAIRS = 100_000, LONGEST_PATH = 1024;

/** null: it is no diary, or one without pages (OB-620: with that the original ends). */
export function readDiaryFile(file: Uint8Array): OldDiary | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), letters = new TextDecoder('windows-1252');
  if (file.length < 4) return null;
  const pairs = view.getInt32(0, true), pages: OldPage[] = [];
  if (pairs < 1 || pairs > MOST_PAIRS) return null;
  let at = 4, isWhole = true;
  const text = (): string => {
    const length = at + 4 <= file.length ? view.getInt32(at, true) : -1;
    if (length < 0) { isWhole = false; return ''; }
    const bytes = file.subarray(at + 4, at + 4 + length), end = bytes.indexOf(0);
    if (bytes.length < length) isWhole = false;
    at += 4 + length;
    return letters.decode(end < 0 ? bytes : bytes.subarray(0, end));
  };
  while (isWhole && pages.length < 2 * pairs) {
    const path = text();
    // (half a path, or something that cannot be one)
    if (!isWhole || path.length > LONGEST_PATH || /\p{Cc}/u.test(path)) { isWhole = false; break; }
    const comment = text().replace(/\r\n?/g, '\n');
    if (isWhole || path || comment) pages.push({ path, comment });
  }
  return pages.some((p) => p.path || p.comment) || (isWhole && pages.length) ? { pages, isWhole } : null;
}

/** By this a picture and the path in a diary belong together: folders are other ones here, and capitals make no difference. */
export const fileNameOf = (path: string): string => path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1);
export const sameName = (path: string): string => fileNameOf(path).normalize('NFC').toLowerCase();

/** The paths in it, each once. */
export const pathsIn = ({ pages }: OldDiary): string[] => [...new Set(pages.flatMap((p) => p.path || []))];
/** Names that pictures in different folders have: nobody can tell which file is whose. */
export function sharedNames(diary: OldDiary): string[] {
  const paths = [...new Map(pathsIn(diary).map((p) => [p.toLowerCase(), p])).values()], names = paths.map(sameName);
  return [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
}
