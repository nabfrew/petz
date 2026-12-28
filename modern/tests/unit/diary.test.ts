// The Travel Diary: what its commands do to the pages, and the original's file.
import { describe, expect, it } from 'vitest';
import { Diary, emptyPage, readPages, writePages, type DiaryPage } from '@/core/diary';
import { pathsIn, readDiaryFile, sameName, sharedNames, type OldPage } from '@/core/diary-file';

const page = (comment: string): DiaryPage => ({ comment, picture: null, from: '' });
/** Pages by their comments, '.' an empty one; the pair shown is given first. */
const diaryOf = (pages: string, pair = 0): Diary => { const d = new Diary([...pages].map((c) => page(c === '.' ? '' : c))); d.turn(pair); return d; };
const shown = (d: Diary): string => `${d.pair}/${d.pairs} ${d.pages.map((p) => p.comment || '.').join('')}`;
const after = (d: Diary, act: (d: Diary) => void): string => { act(d); return shown(d); };

describe('the diary', () => {
  it('has two empty pages when it is new', () => { expect(shown(new Diary())).toBe('0/1 ..'); });
  it('is turned from its first pair to its last', () => {
    const d = diaryOf('abcde');
    expect([after(d, (x) => x.turn(-1)), after(d, (x) => x.turn(1)), after(d, (x) => x.turn(1)), after(d, (x) => x.turn(1))]).toEqual(['0/3 abcde', '1/3 abcde', '2/3 abcde', '2/3 abcde']);
    d.change(5, { comment: 'f' });                                             // (the page beside the last)
    expect(shown(d)).toBe('2/3 abcdef');
  });
  it('gets a page before another, and all later ones move on', () => {
    expect(after(diaryOf('abcd'), (d) => d.insertPage(0))).toBe('0/3 .abcd');
    expect(after(diaryOf('abcd', 1), (d) => d.insertPage(3))).toBe('1/3 abc.d');
    expect(after(diaryOf('abc', 1), (d) => d.insertPage(2))).toBe('1/2 ab.c');  // (which fills the empty place: no pair more)
  });
  it('loses a page, and all later ones move back; the very last is only emptied', () => {
    expect(after(diaryOf('abcd'), (d) => d.deletePage(0))).toBe('0/2 bcd');
    expect(after(diaryOf('abcd', 1), (d) => d.deletePage(3))).toBe('1/2 abc.');
    expect(after(diaryOf('abc', 1), (d) => d.deletePage(2))).toBe('1/2 ab.');
    expect(after(diaryOf('abc', 1), (d) => d.deletePage(3))).toBe('1/2 abc');
    expect(after(diaryOf('ab'), (d) => { d.deletePage(1); d.deletePage(0); d.deletePage(0); })).toBe('0/1 .');
  });
  it('gets a pair before the one shown', () => { expect(after(diaryOf('abcd', 1), (d) => d.insertPair())).toBe('1/3 ab..cd'); });
  it('loses the pair shown: the next is shown, or at the end the one before; the only one is emptied', () => {
    expect(after(diaryOf('abcdef', 1), (d) => d.deletePair())).toBe('1/2 abef');
    expect(after(diaryOf('abcd', 1), (d) => d.deletePair())).toBe('0/1 ab');
    expect(after(diaryOf('ab'), (d) => d.deletePair())).toBe('0/1 ..');
  });
  it('OB-621: the first of two pairs goes also when there are three pages, and the one left has an empty one beside it', () => {
    const d = diaryOf('abc');
    expect(after(d, (x) => x.deletePair())).toBe('0/1 c');
    expect(d.page(1)).toEqual(emptyPage());
  });
  it('OB-622: a pair at the end is two pages, and one more only when the last pair is half', () => {
    expect(after(diaryOf('ab'), (d) => d.addPair())).toBe('0/2 ab..');
    expect(after(diaryOf('abc'), (d) => d.addPair())).toBe('0/3 abc...');
    expect(after(diaryOf('ab'), (d) => { d.addPair(); d.insertPage(0); })).toBe('0/3 .ab..');
  });
  it('gets the pages of another one behind its own, or in place of nothing', () => {
    expect(after(diaryOf('abc'), (d) => d.append([page('x'), page('y')]))).toBe('2/3 abc.xy');
    expect(after(diaryOf('....'), (d) => d.append([page('x'), page('y')]))).toBe('0/1 xy');
  });
  it('is written down and read again; what is none is not taken for one', () => {
    const pages: DiaryPage[] = [{ comment: 'Mimi & "Tom" \u{1f408}\n', picture: 'picture 1', from: 'PetzPix\\petz1.bmp' }, emptyPage()];
    expect(readPages(writePages(pages))).toEqual(pages);
    for (const bad of ['', '{', 'null', '[]', '{"version":2,"pages":[]}', '{"version":1,"pages":{}}', '{"version":1,"pages":[null]}', '{"version":1,"pages":[{"comment":1,"picture":null,"from":""}]}']) expect(readPages(new TextEncoder().encode(bad)), bad).toBeNull();
  });
});

const latin1 = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const number = (n: number): number[] => [n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255];
const text = (s: string): number[] => [...number(s.length), ...latin1(s)];
/** The original's file: the letters are those of its code page, one byte each. */
const fileOf = (pairs: number, ...texts: string[]): Uint8Array => Uint8Array.from([...number(pairs), ...texts.flatMap(text)]);

describe('Travel Diary.dat', () => {
  const PATH = 'C:\\Petz 4\\PetzPix\\petz3.bmp', whole = fileOf(2, PATH, 'Mimi\r\nand Tom \x80', '', '', 'D:\\Me\\Garden.BMP', '', '', 'The end');
  const pages: OldPage[] = [{ path: PATH, comment: 'Mimi\nand Tom €' }, { path: '', comment: '' }, { path: 'D:\\Me\\Garden.BMP', comment: '' }, { path: '', comment: 'The end' }];

  it('has the path of a picture before the comment', () => { expect(readDiaryFile(whole)).toEqual({ pages, isWhole: true }); });
  it('could be written again as it was from what this game keeps of it', () => {
    const kept = readPages(writePages(readDiaryFile(whole)!.pages.map(({ path, comment }) => ({ comment, from: path, picture: null }))))!;
    expect(fileOf(kept.length / 2, ...kept.flatMap((p) => [p.from, p.comment.replace(/\n/g, '\r\n').replace('€', '\x80')]))).toEqual(whole);
  });
  it('OB-620: without pages, or no diary at all, is refused', () => {
    for (const none of [Uint8Array.of(), Uint8Array.of(1, 0), fileOf(0), fileOf(-1), fileOf(1), fileOf(0x7fffffff, 'a', 'b'), Uint8Array.from(latin1('Dear diary, today we went to the beach.')), Uint8Array.from(latin1('BM\x36\x04\0\0\0\0'))]) expect(readDiaryFile(none)).toBeNull();
  });
  it('that says more than there is, is read as far as it goes', () => {
    expect(readDiaryFile(fileOf(100_000, 'a.bmp', 'A', '', 'B'))).toEqual({ pages: [{ path: 'a.bmp', comment: 'A' }, { path: '', comment: 'B' }], isWhole: false });
    const cut = readDiaryFile(whole.subarray(0, 4 + 4 + PATH.length + 4 + 6));
    expect(cut).toEqual({ pages: [{ path: PATH, comment: 'Mimi\n' }], isWhole: false });
    const wrong = Uint8Array.from([...fileOf(2, 'a.bmp', 'A'), ...number(-5), 1, 2, 3]);
    expect(readDiaryFile(wrong)).toEqual({ pages: [{ path: 'a.bmp', comment: 'A' }], isWhole: false });
  });
  it('stops nothing, wherever it is cut off or changed', () => {
    for (let i = 0; i < whole.length; i++) {
      const cut = readDiaryFile(whole.subarray(0, i));
      if (cut) expect(cut.isWhole).toBe(false);
      for (const b of [0, 0x7f, 0xff]) { const changed = whole.slice(); changed[i] = b; expect(readDiaryFile(changed)?.pages.length ?? 0).toBeLessThanOrEqual(whole.length); }
    }
  });
  it('and its pictures belong together by their names, whatever the folder and the capitals', () => {
    const diary = { pages: [...pages, { path: 'c:\\petz 4\\petzpix\\PETZ3.BMP', comment: '' }], isWhole: true };
    expect([sameName(PATH), sameName('Petz3.BMP'), sameName('a/b/petz3.bmp')]).toEqual(['petz3.bmp', 'petz3.bmp', 'petz3.bmp']);
    expect(pathsIn(diary)).toHaveLength(3);
    expect(sharedNames(diary)).toEqual([]);
    expect(sharedNames({ ...diary, pages: [...diary.pages, { path: 'E:\\petz3.bmp', comment: '' }] })).toEqual(['petz3.bmp']);
  });
});
