// The Travel Diary: a scrapbook of the player's, two pages at a time, each with a picture and a comment.
// Here is what its commands do to the pages, and how they are written down. The pictures are kept beside it, by a
// name of their own (DiaryFolder in src/platform/storage.ts).

export interface DiaryPage {
  readonly comment: string;
  /** What its picture is kept under; null: it has none, or only `from` is known of it. */
  readonly picture: string | null;
  /**
   * The picture's file: its name, "PetzPix\petz3.bmp" for one of the game's photos, or for a page of an original diary
   * the whole path that was in there. The original's file holds nothing else of a picture, so this is kept for writing one.
   */
  readonly from: string;
}

/** The original reads no more of a comment. */
export const LONGEST_COMMENT = 32766;
const VERSION = 1;

export const emptyPage = (): DiaryPage => ({ comment: '', picture: null, from: '' });
const isEmpty = (page: DiaryPage): boolean => !page.comment && !page.picture && !page.from;

/** The diary while it is open. The last page may have none beside it: that one is shown empty, and there once something is on it. */
export class Diary {
  private list: DiaryPage[];
  /** The two pages that are shown, counted from 0. */
  private at = 0;
  constructor(pages: readonly DiaryPage[] = []) { this.list = pages.length ? [...pages] : [emptyPage(), emptyPage()]; }

  get pages(): readonly DiaryPage[] { return this.list; }
  get pair(): number { return this.at; }
  get pairs(): number { return Math.ceil(this.list.length / 2); }
  get isEmpty(): boolean { return this.list.every(isEmpty); }
  page(i: number): DiaryPage { return this.list[i] ?? emptyPage(); }

  /** Another comment, or another picture. */
  change(i: number, what: Partial<DiaryPage>): void {
    while (this.list.length <= i) this.list.push(emptyPage());
    this.list[i] = { ...this.list[i]!, ...what };
  }

  turn(step: number): void { this.at = Math.max(0, Math.min(this.pairs - 1, this.at + step)); }

  /** An empty page before this one: all from there on move one side on. */
  insertPage(i: number): void { this.list.splice(i, 0, emptyPage()); }
  /** All after it move one side back. The very last page is only emptied. */
  deletePage(i: number): void {
    if (i < this.list.length - 1) this.list.splice(i, 1); else if (i < this.list.length) this.list[i] = emptyPage();
    this.turn(0);
  }
  /** Before the two that are shown; the new ones are shown then. */
  insertPair(): void { this.list.splice(2 * this.at, 0, emptyPage(), emptyPage()); }
  /** The next two are shown then, at the end those before. The only two are just emptied. */
  deletePair(): void {
    this.list.splice(2 * this.at, 2);
    if (!this.list.length) this.list.push(emptyPage(), emptyPage());
    this.turn(0);
  }
  /** At the end. The pages shown stay. (OB-622: the original adds one too many.) */
  addPair(): void { this.fillPair(); this.list.push(emptyPage(), emptyPage()); }

  /** The pages of another diary after those that are here, or in place of nothing; the first of them are shown then. */
  append(pages: readonly DiaryPage[]): void {
    if (this.isEmpty) this.list = []; else this.fillPair();
    this.at = this.list.length / 2;
    this.list.push(...pages);
  }

  private fillPair(): void { if (this.list.length % 2) this.list.push(emptyPage()); }
}

export const writePages = (pages: readonly DiaryPage[]): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(JSON.stringify({ version: VERSION, pages: pages.map(({ comment, picture, from }) => ({ comment, picture, from })) }));

/** null: these are none. */
export function readPages(bytes: Uint8Array): DiaryPage[] | null {
  const isPage = (p: Partial<DiaryPage> | null): p is DiaryPage => typeof p?.comment === 'string' && typeof p.from === 'string' && (p.picture === null || typeof p.picture === 'string');
  try {
    const { version, pages } = JSON.parse(new TextDecoder().decode(bytes)) as { version: unknown; pages: unknown };
    return version === VERSION && Array.isArray(pages) && pages.every(isPage) ? pages.map(({ comment, picture, from }) => ({ comment, picture, from })) : null;
  } catch { return null; }
}
