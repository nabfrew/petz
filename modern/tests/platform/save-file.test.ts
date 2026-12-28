// The whole game to a file and back.
import { readFileSync, readdirSync } from 'node:fs';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writePages } from '@/core/diary';
import { inflate } from '@/core/inflate';
import { crc32 } from '@/core/crc32';
import { SaveFileError, VERSION, readSaveFile, saveFileName, writeSaveFile, type SavedGame } from '@/core/save-file';
import { DraftEntry, FORMAT, NoRoomError, SaveStore, migrate } from '@/platform/storage';
import { Files, Values, allFolders } from '../helpers/storage';

const bytes = (...b: number[]): Uint8Array => new Uint8Array(b);
const fileOf = async (game: SavedGame): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await writeSaveFile(game)).arrayBuffer());
const NOW = Date.UTC(2026, 11, 28, 15, 30);
let values: Values, files: Files;
beforeEach(() => { values = new Values(); files = new Files(); });
afterEach(() => { vi.unstubAllGlobals(); });

/** One of everything, also of kinds that did not exist when this was written: it goes by what the storage has. */
function fill(mark = 1): void {
  for (const [i, folder] of allFolders().entries()) for (const name of ['a thing', 'Łuna \u{1f408}.pet']) files.disk.set(`${folder}/${name}`, bytes(mark, i, name.length, 0, 255));
  files.disk.set('pets/nothing in it', bytes());
  files.disk.set('diary/pages', writePages([{ comment: 'hi', picture: 'picture 1', from: '' }])).set('diary/picture 1', bytes(mark, 9));
  files.disk.set(`unreadable/${DraftEntry.NAME}`, bytes(mark, 8));
  for (const k of ['engine.petz4:Num Inits', 'engine.petz4 guard', 'settings.sound', 'settings.pace', 'something later']) values.setItem(`petz-modern.${k}`, `"${mark} ${k} ł"`);
}
const disk = (f: Files): [string, Uint8Array][] => [...f.disk].sort(([a], [b]) => (a < b ? -1 : 1));
const small = (v: Values): [string, string][] => [...v.m].sort(([a], [b]) => (a < b ? -1 : 1));
const why = async (file: Uint8Array<ArrayBuffer>, format = FORMAT): Promise<string> => readSaveFile(file, format).then(() => 'fine', (e) => (e instanceof SaveFileError ? e.why : String(e)));

describe('everything that is kept', () => {
  it('goes into the file and comes back the same in another browser', async () => {
    fill();
    values.setItem('another game', 'x');
    const file = await fileOf(await (await SaveStore.open(values, files)).everything(NOW)), others = new Values(), theirs = new Files();
    others.setItem('petz-modern.engine.petz4:Old', '1');
    others.setItem('another game', 'y');
    theirs.disk.set('pets/Old.pet', bytes(1));
    await (await SaveStore.open(others, theirs)).replace(await readSaveFile(file, FORMAT));
    const again = await SaveStore.open(others, theirs);
    expect(disk(theirs)).toEqual(disk(files));
    values.setItem('another game', 'y');
    expect(small(others)).toEqual(small(values));
    expect(await again.everything(NOW)).toEqual(await (await SaveStore.open(values, files)).everything(NOW));
    expect(again.draft.before).toEqual(bytes(1, 8));
  });
  it('is behind the one door: nothing else in the game keeps anything in the browser', () => {
    const all = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.ts') && f !== 'platform/storage.ts');
    const code = (f: string): string => readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    expect(all.filter((f) => /\b(localStorage|sessionStorage|indexedDB|showSaveFilePicker|getDirectory)\b/.test(code(f)))).toEqual([]);
    expect(all.filter((f) => /\bcaches\./.test(code(f)))).toEqual(['platform/assets.ts']);         // (copies of the game's data)
  });
  it('is in it as it is now, also what is not written or has no room', async () => {
    const s = await SaveStore.open(values, files), pet = bytes(1);
    values.setItem = () => { throw new Error('no room'); };
    files.broken = true;
    s.engine.setItem('petz4:A', '7');
    s.setSetting('sound', false);
    s.folder('pets').set('Rex.pet', pet);
    await s.draft.write(bytes(3)).catch(() => {});
    const game = await s.everything();
    pet[0] = 99;
    expect([game.values.get('engine.petz4:A'), game.values.get('settings.sound'), game.folders.get('pets')!.get('Rex.pet'), game.folders.get('unreadable')!.get(DraftEntry.NAME)]).toEqual(['7', 'false', bytes(1), bytes(3)]);
  });
  it('of this browser stays here: what it was asked, and what was too slow for it', async () => {
    fill();
    const s = await SaveStore.open(values, files);
    s.setSetting('sharp was too slow', true);
    const game = await s.everything();
    expect([...game.values.keys()].filter((k) => /asked|slow|format/.test(k))).toEqual([]);
    await s.replace({ ...game, values: new Map([...game.values, ['settings.asked to stay', 'true'], ['format', '99']]) });
    const again = await SaveStore.open(values, files);
    expect([again.setting('sharp was too slow', false), again.setting('asked to stay', false), values.getItem('petz-modern.format')]).toEqual([true, false, String(FORMAT)]);
  });
});

describe('the file', () => {
  const game = async (): Promise<SavedGame> => { fill(); return (await SaveStore.open(values, files)).everything(NOW); };
  it('is the same twice, apart from the time', async () => {
    const one = await game(), a = await fileOf(one), b = await fileOf({ ...one, saved: NOW + 60_000, values: new Map([...one.values].reverse()) });
    expect(b.length).toBe(a.length);
    expect([...a].flatMap((x, i) => (x === b[i] ? [] : [i])).every((i) => (i >= 16 && i < 24) || (i >= 40 && i < 44))).toBe(true);
  });
  it('has the game and the date in its name', () => { expect(saveFileName(new Date(2026, 0, 2, 3, 4).getTime())).toBe('Petz 4 2026-01-02 0304.petzgame'); });
  it('is written and read where the browser can neither pack nor unpack', async () => {
    const one = await game(), packed = await fileOf(one);
    vi.stubGlobal('CompressionStream', undefined);
    const plain = await fileOf(one);
    expect([packed[24], plain[24]]).toEqual([1, 0]);
    expect(await readSaveFile(plain, FORMAT)).toEqual(one);
    vi.stubGlobal('DecompressionStream', undefined);
    expect(await readSaveFile(packed, FORMAT)).toEqual(one);
  });
  it('is known when it is damaged anywhere, cut short or longer', async () => {
    const file = await fileOf(await game());
    expect(await why(file)).toBe('fine');
    for (let i = 0; i < file.length; i++) { const bad = file.slice(); bad[i]! ^= 16; expect(await why(bad), String(i)).toBe(i < 8 ? 'foreign' : 'damaged'); }
    for (const n of [1, 7, 8, 30, 43, 44, 60, file.length - 1]) expect(await why(file.slice(0, n)), String(n)).toBe('damaged');
    expect(await why(new Uint8Array([...file, 0]))).toBe('damaged');
  });
  it('of another kind is none', async () => {
    for (const other of [bytes(), bytes(1, 2, 3), new TextEncoder().encode('{"petz-modern":1}'), new Uint8Array(500)]) expect(await why(other.slice())).toBe('foreign');
  });
  it('of a newer version is refused as that', async () => {
    const one = await game(), newer = await fileOf({ ...one, format: FORMAT + 1 }), form = await fileOf(one);
    expect(await why(newer)).toBe('newer');
    const v = new DataView(form.buffer);
    v.setUint32(8, VERSION + 1, true);
    v.setUint32(40, crc32(form.subarray(0, 40)), true);
    expect(await why(form)).toBe('newer');
  });
  // Put together by hand, as core/save-file.ts says: files like it have to load for ever.
  it('of version 1 is read', async () => {
    const list = new TextEncoder().encode('{"values":[["engine.petz4:A","1"]],"files":[["pets",[["Rex.pet",3]]],["photos",[]]]}'), body = new Uint8Array(4 + list.length + 3), head = new Uint8Array(44), v = new DataView(head.buffer);
    new DataView(body.buffer).setUint32(0, list.length, true);
    body.set(list, 4);
    body.set([7, 8, 9], 4 + list.length);
    head.set(new TextEncoder().encode('PETZGAME'));
    for (const [at, n] of [[8, 1], [12, 5], [28, body.length], [32, crc32(body)], [36, body.length]] as const) v.setUint32(at, n, true);
    v.setFloat64(16, NOW, true);
    v.setUint32(40, crc32(head.subarray(0, 40)), true);
    expect(await readSaveFile(new Uint8Array([...head, ...body]), FORMAT)).toEqual({ format: 5, saved: NOW, values: new Map([['engine.petz4:A', '1']]), folders: new Map([['pets', new Map([['Rex.pet', bytes(7, 8, 9)]])], ['photos', new Map()]]) });
  });
  it('has the sum that everybody else calculates', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode('56789'), crc32(new TextEncoder().encode('1234')))).toBe(0xcbf43926);
  });
});

describe('unpacking without the browser', () => {
  it('gives back what was packed, in every way of packing', () => {
    let n = 1;
    const noise = Uint8Array.from({ length: 70_000 }, () => (n = n * 48271 % 0x7fffffff) & 255), text = new TextEncoder().encode('Petz sulk, Petz play. '.repeat(4000)), mixed = new Uint8Array([...noise.subarray(0, 900), ...text, ...noise]);
    for (const data of [bytes(), bytes(5), new Uint8Array(100_000), noise, text, mixed]) {
      for (const how of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: 4 }, { strategy: 2 }]) expect(Buffer.compare(inflate(deflateRawSync(data, how), data.length), data), JSON.stringify(how)).toBe(0);
    }
    expect(Buffer.compare(inflate(gzipSync(text).subarray(10, -8), text.length), text)).toBe(0);
  });
  it('throws at damaged data and never goes on for ever', () => {
    const packed = deflateRawSync(new TextEncoder().encode('Petz sulk, Petz play. '.repeat(50)));
    expect(() => inflate(packed.subarray(0, 10), 1100)).toThrow();
    expect(() => inflate(packed, 1099)).toThrow();
    expect(() => inflate(packed, 1101)).toThrow();
    expect(() => inflate(bytes(7), 1)).toThrow();
  });
});

describe('a game from a file', () => {
  const other = async (): Promise<SavedGame> => {
    const v = new Values(), f = new Files();
    v.setItem('petz-modern.engine.petz4:New', '"new"');
    f.disk.set('pets/New.pet', bytes(5));
    return (await SaveStore.open(v, f)).everything(NOW);
  };
  it('that has no room leaves the old one as it was', async () => {
    fill();
    const s = await SaveStore.open(values, files), before = [disk(files), small(values)], next = await other();
    files.broken = true;
    await expect(s.replace(next)).rejects.toThrow(NoRoomError);
    files.broken = false;
    const write = values.setItem.bind(values);
    values.setItem = (k, v) => { if (k.length + v.length > 1000) throw new Error('no room'); write(k, v); };
    await expect(s.replace({ ...next, values: new Map([['engine.large', 'x'.repeat(5000)]]) })).rejects.toThrow(NoRoomError);
    expect([disk(files), small(values)]).toEqual(before);
    s.folder('pets').set('Later.pet', bytes(1));                                            // (and the old one goes on)
    await s.flush();
    expect(files.disk.has('pets/Later.pet')).toBe(true);
  });
  it('is there wherever the page is closed, and nothing of the old one is written over it', async () => {
    fill();
    const s = await SaveStore.open(values, files);
    s.folder('pets').set('Old.pet', bytes(1));
    const replaced = s.replace(await other()), late = s.flush();
    await replaced; await late;
    s.engine.setItem('petz4:Late', '1');
    s.folder('pets').set('Older.pet', bytes(1));
    await s.flush(); await s.draft.write(bytes(1)); await s.tunes.add('a.wav', bytes(1), {});
    // a start that dies while the small values are put into their place
    const write = values.setItem.bind(values);
    values.setItem = () => { throw new Error('closed'); };
    await expect(SaveStore.open(values, files)).rejects.toThrow('closed');
    values.setItem = write;
    const again = await SaveStore.open(values, files), { saved: _, ...now } = await again.everything(), { saved: __, ...meant } = await other();
    expect(now).toEqual(meant);
    expect([...files.disk.keys()]).toEqual(['pets/New.pet']);
    again.engine.setItem('petz4:New', '"played"');                                           // (it is put there only once)
    expect((await SaveStore.open(values, files)).engine.getItem('petz4:New')).toBe('"played"');
  });
  it('that could not be written lets what waited meanwhile be written', async () => {
    const s = await SaveStore.open(values, files);
    files.replace = async () => { await null; throw new Error('x'); };
    s.folder('pets').set('Rex.pet', bytes(1));
    const replaced = s.replace(await other()).catch(() => 'failed'), late = s.flush();
    expect([await replaced, await late, files.disk.has('pets/Rex.pet')]).toEqual(['failed', undefined, true]);
  });
  it('brings the pages of the Petz Publisher back, with the pictures in them', async () => {
    const { publisher } = await SaveStore.open(values, files), picture = await publisher.addPicture('Me & Tom.jpg', bytes(1, 2)), page = JSON.stringify({ picture: `own:${picture}` });
    await publisher.keep('Our page', page);
    const file = await fileOf(await (await SaveStore.open(values, files)).everything()), others = new Values(), theirs = new Files();
    await (await SaveStore.open(others, theirs)).replace(await readSaveFile(file, FORMAT));
    const again = (await SaveStore.open(others, theirs)).publisher;
    expect([...await again.open()]).toEqual([['Our page', page]]);
    expect(await again.picture(picture)).toEqual(bytes(1, 2));
  });
  it('of every older format loads, the folders that it did not know being empty', async () => {
    for (let format = 1; format <= FORMAT; format++) {
      fill(2);
      // (what a database of that format had: all but what `migrate` still makes from there)
      const later: string[] = [];
      migrate({ createObjectStore: (name: string) => { later.push(name); return null as never; } }, format);
      const folders = new Map(allFolders().filter((name) => !later.includes(name)).map((name) => [name, new Map([['a', bytes(format)]])]));
      await (await SaveStore.open(values, files)).replace(await readSaveFile(await fileOf({ format, saved: NOW, values: new Map([['engine.petz4:A', '1']]), folders }), FORMAT));
      await SaveStore.open(values, files);
      expect(disk(files), String(format)).toEqual([...folders.keys()].sort().map((name) => [`${name}/a`, bytes(format)]));
      expect(small(values)).toEqual([['petz-modern.engine.petz4:A', '1'], ['petz-modern.format', String(FORMAT)]]);
    }
  });
  it('with a folder that nobody knows is refused before anything changes', async () => {
    fill();
    const s = await SaveStore.open(values, files), before = disk(files), next = await other();
    await expect(s.replace({ ...next, folders: new Map([...next.folders, ['later', new Map()]]) })).rejects.toThrow('later');
    expect(disk(files)).toEqual(before);
  });
});
