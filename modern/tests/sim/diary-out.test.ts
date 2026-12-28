// The Travel Diary in the original's format: read back by our own importer and by the faithful version's reader.
// With PETZ_DIARY=<a folder> it leaves a diary there for ../tools/original_reads_diary.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LONGEST_COMMENT, type DiaryPage } from '@/core/diary';
import { readDiaryFile } from '@/core/diary-file';
import { zip } from '@/core/zip';
import { diaryOut, isOriginalPicture, pictureName, writeDiaryFile } from '@/sim/files/diary-out';
import { pictureFile } from '@/sim/rooms/own-pictures';
import { unzip } from '../helpers/unzip';

const page = (comment: string, picture: string | null = null, from = ''): DiaryPage => ({ comment, picture, from });
const bitmap = (w: number, h: number, red = 9): Uint8Array => pictureFile({ w, h, rgba: Array.from({ length: 4 * w * h }, (_, i) => (i % 4 === 0 ? red : 200)) });
const NOW = new Date(2026, 11, 28);
const again = (pages: { path: string; comment: string }[]) => readDiaryFile(writeDiaryFile(pages).bytes)!;

describe('Travel Diary.dat, written', () => {
  it('is read back the same', () => {
    const pages = [{ path: 'C:\\Petz 4\\PetzPix\\petz3.bmp', comment: 'Mimi\nund Müsli €5 – “ça va” \x81\t!' }, { path: '', comment: '' }, { path: 'Diary Pictures\\a.bmp', comment: '\n\n' }, { path: '', comment: 'The end' }];
    expect(again(pages)).toEqual({ pages, isWhole: true });
    expect(writeDiaryFile(pages)).toMatchObject({ otherLetters: [], cutShort: [] });
  });
  it('has pairs of pages: the last is filled up, and there is always one', () => {
    expect(again([1, 2, 3].map((n) => ({ path: '', comment: `${n}` }))).pages.map((p) => p.comment)).toEqual(['1', '2', '3', '']);
    expect(again([]).pages).toHaveLength(2);
  });
  it('has the nearest letter for one that the original does not have, else "?", and says on which pages', () => {
    const written = writeDiaryFile(['Łuna, Đuro, ő', 'e\u0301 = é', '猫 🐈!', 'a\0b', '❤️'].map((comment) => ({ path: '', comment })));
    expect(readDiaryFile(written.bytes)!.pages.map((p) => p.comment)).toEqual(['Luna, Duro, o', 'é = é', '? ?!', 'ab', '?', '']);
    expect(written.otherLetters).toEqual([1, 3, 5]);
  });
  it('has as much of a comment as the original reads, and no half end of a line', () => {
    const written = writeDiaryFile([{ path: '', comment: 'x'.repeat(LONGEST_COMMENT) }, { path: '', comment: `${'y'.repeat(LONGEST_COMMENT - 1)}\nz` }, { path: `C:\\${'p'.repeat(400)}`, comment: '\n'.repeat(20000) }]), [a, b, c] = readDiaryFile(written.bytes)!.pages;
    expect([a!.comment.length, b!.comment, c!.comment.length, c!.path.length]).toEqual([LONGEST_COMMENT, 'y'.repeat(LONGEST_COMMENT - 1), LONGEST_COMMENT / 2, 259]);
    expect(written.cutShort).toEqual([2, 3]);
  });
});

describe('a picture for the original', () => {
  it('goes as it is when the original can show it', () => {
    const good = bitmap(5, 3), but = (at: number, ...b: number[]): Uint8Array => { const f = good.slice(); f.set(b, at); return f; };
    expect(isOriginalPicture(good)).toBe(true);
    // cut off, no .bmp, another head, 32 and 16 bits, packed, upside down, no width, fewer or more pixels than there are, colours in one that has none
    for (const bad of [good.subarray(0, good.length - 1), new Uint8Array(3), but(0, 1), but(14, 124), but(28, 32), but(28, 16), but(30, 1), but(22, 0xfd, 0xff, 0xff, 0xff), but(18, 0, 0, 0, 0), but(34, 1, 0), but(34, 0, 1), but(46, 1)]) expect(isOriginalPicture(bad)).toBe(false);
  });
  it('has a name that every computer can have, and each its own', () => {
    const taken = new Set<string>();
    expect(['PetzPix\\petz3.bmp', 'D:\\x\\PETZ3.BMP', 'Été à la mer.jpeg', 'Łuna.png', '猫.png', 'nul.png', 'a/b.c.gif', '', `${'x'.repeat(300)}.png`].map((from) => pictureName(from, taken))).toEqual(
      ['petz3.bmp', 'PETZ3 (2).bmp', 'Ete a la mer.bmp', 'Luna.bmp', 'picture.bmp', 'picture (2).bmp', 'b_c.bmp', 'picture (3).bmp', `${'x'.repeat(60)}.bmp`]);
  });
});

describe('the whole diary', async () => {
  const pictures = new Map([['p1', bitmap(260, 200)], ['p2', bitmap(8, 8, 90)]]);
  const PAGES = [page('Mimi\nTom', 'p1', 'PetzPix\\petz1.bmp'), page('', 'p2', 'Garten.jpg'), page('again', 'p1', 'PetzPix\\petz1.bmp'), page('gone', null, 'C:\\Petz\\old.bmp'), page('lost', 'p9', 'PetzPix\\petz9.bmp')];
  const out = diaryOut(PAGES, pictures, NOW), files = new Map(unzip(await zip(out.files)).map((f) => [f.name, f.bytes])), dat = files.get('Travel Diary.dat')!;

  it('names each picture where it lies in the ZIP, once, and keeps the path of one that is missing', () => {
    expect([...files.keys()]).toEqual(['Travel Diary.dat', 'Travel Diary - read me.txt', 'Diary Pictures/petz1.bmp', 'Diary Pictures/Garten.bmp']);
    expect(readDiaryFile(dat)!.pages).toEqual([
      { path: 'Diary Pictures\\petz1.bmp', comment: 'Mimi\nTom' }, { path: 'Diary Pictures\\Garten.bmp', comment: '' }, { path: 'Diary Pictures\\petz1.bmp', comment: 'again' },
      { path: 'C:\\Petz\\old.bmp', comment: 'gone' }, { path: 'PetzPix\\petz9.bmp', comment: 'lost' }, { path: '', comment: '' }]);
    expect(files.get('Diary Pictures/petz1.bmp')).toEqual(pictures.get('p1'));
    expect(out).toMatchObject({ pictures: 2, missing: [4, 5], otherLetters: [], cutShort: [] });
    expect([...files.get('Travel Diary - read me.txt')!].every((b) => b < 0x80)).toBe(true);
  });

  it('is the same to the faithful version\'s reader, which writes the same file again and can read the pictures', async () => {
    await import('@port/oberon.js' as string);          // (first: the faithful version's modules need each other in this order)
    const port = await import('@port/diary.js' as string), read = port.parseDiary(dat), ours = readDiaryFile(dat)!;
    expect(read.pages.map((p: any) => ({ path: p.picture, comment: p.comment.replace(/\r\n/g, '\n') }))).toEqual(ours.pages);
    expect(port.diaryBytes(read)).toEqual(dat);
    const own = new Map([...files].map(([name, bytes]) => [name.split('/').at(-1), bytes]));
    const shown = port.readDib(port.pictureFile({ storePix: new Map(), pictures: own }, read.pages[1].picture));
    expect([shown.w, shown.h, shown.px[0]]).toEqual([8, 8, 200 << 16 | 200 << 8 | 90]);
  });

  it.skipIf(!process.env.PETZ_DIARY)('is left for the original\'s own code', () => {
    const odd = diaryOut([...PAGES, page(`Łuna 猫 ${'long '.repeat(9000)}`), page('Straße')], pictures, NOW);
    for (const { name, bytes } of odd.files) { const to = join(process.env.PETZ_DIARY!, name); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes); }
  });
});
