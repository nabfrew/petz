// What the game keeps in the browser: our own names, a format version, and no lost files.
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyPage, type DiaryPage } from '@/core/diary';
import { FORMAT, FileMap, NewerSaveError, NoRoomError, PrefixedStorage, SaveStore, addFile, migrate } from '@/platform/storage';
import { Files, Values } from '../helpers/storage';

const bytes = (...b: number[]): Uint8Array => new Uint8Array(b);
let values: Values, files: Files;
beforeEach(() => { values = new Values(); files = new Files(); });

describe('small values', () => {
  it('one user of the storage does not see the other\'s keys', () => {
    values.setItem('petz4:theirs', '1');
    const s = new PrefixedStorage(values, 'mine.');
    s.setItem('a', 'x'); s.setItem('b', 'y');
    expect(s.length).toBe(2);
    expect([s.key(0), s.key(1), s.key(2)]).toEqual(['a', 'b', null]);
    expect(s.getItem('petz4:theirs')).toBeNull();
    s.removeItem('a');
    expect(s.length).toBe(1);
    expect(values.getItem('petz4:theirs')).toBe('1');
  });

  it('goes on with a full storage, and writes what is missing once there is room', async () => {
    const s = await SaveStore.open(values, files);
    s.engine.setItem('petz4:A', 'old');
    const write = values.setItem.bind(values);
    values.setItem = () => { throw new Error('no room'); };
    s.engine.setItem('petz4:A', 'new');
    s.engine.setItem('petz4:B', 'b');
    s.folder('pets').set('x.pet', bytes(1));
    expect([s.engine.getItem('petz4:A'), s.engine.getItem('petz4:B')]).toEqual(['new', 'b']);
    expect(Array.from({ length: s.engine.length }, (_, i) => s.engine.key(i)).sort()).toEqual(['petz4:A', 'petz4:B']);
    await expect(s.flush()).rejects.toThrow('no room');
    expect([...files.disk.keys()]).toEqual(['pets/x.pet']);          // (the pets are kept elsewhere)
    values.setItem = write;
    await s.flush();
    expect(values.getItem('petz-modern.engine.petz4:A')).toBe('new');
    expect(values.getItem('petz-modern.engine.petz4:B')).toBe('b');
  });

  it('keeps everything under this game\'s own name, never the faithful version\'s', async () => {
    const s = await SaveStore.open(values, files);
    s.engine.setItem('petz4:Host Chance', '3');
    s.setSetting('sound', false);
    expect([...values.m.keys()].every((k) => k.startsWith('petz-modern.'))).toBe(true);
  });

  it('gives settings back, and the fallback for a missing or damaged one', async () => {
    const s = await SaveStore.open(values, files);
    s.setSetting('sound', false);
    expect((await SaveStore.open(values, files)).setting('sound', true)).toBe(false);
    expect(s.setting('other', 7)).toBe(7);
    for (const k of values.m.keys()) if (k.endsWith('sound')) values.setItem(k, '{oops');
    expect(s.setting('sound', true)).toBe(true);
  });

  it('says when a setting had no room, and keeps it for this visit', async () => {
    const s = await SaveStore.open(values, files);
    expect(s.setSetting('pace', '4.2')).toBe(true);
    values.setItem = () => { throw new Error('no room'); };
    expect(s.setSetting('pace', '4.0')).toBe(false);
    expect(s.setting('pace', '')).toBe('4.0');
  });
});

describe('the format', () => {
  it('is written down', async () => {
    await SaveStore.open(values, files);
    expect(values.getItem('petz-modern.format')).toBe(String(FORMAT));
  });
  it('of a newer version is refused, and nothing is touched', async () => {
    values.setItem('petz-modern.format', String(FORMAT + 1));
    await expect(SaveStore.open(values, files)).rejects.toThrow(NewerSaveError);
    expect(values.getItem('petz-modern.format')).toBe(String(FORMAT + 1));
    expect(files.writes).toBe(0);
  });
});

describe('a database of an older format', () => {
  it('gets what it does not have yet, and nothing is made anew', () => {
    const made = (from: number): string[] => { const out: string[] = []; migrate({ createObjectStore: (name: string) => { out.push(name); return null as never; } }, from); return out; };
    expect(made(0).sort()).toEqual(['diary', 'left', 'older', 'pets', 'photos', 'pictures', 'publisher', 'scenes', 'tunes', 'unreadable']);
    expect(made(3)).toEqual(['scenes', 'diary', 'publisher', 'left']);
    expect(made(5)).toEqual(['publisher', 'left']);
    expect(made(FORMAT)).toEqual([]);
  });
  it('of small values opens, and is of this one then', async () => {
    values.setItem('petz-modern.format', '4');
    values.setItem('petz-modern.engine.petz4:A', 'a');
    files.disk.set('pets/Rex.pet', bytes(1));
    const s = await SaveStore.open(values, files);
    expect([s.engine.getItem('petz4:A'), s.folder('pets').get('Rex.pet'), values.getItem('petz-modern.format')]).toEqual(['a', bytes(1), String(FORMAT)]);
  });
});

describe('the player\'s own tunes', () => {
  it('are read one by one, stay as they are, and can be renamed and removed', async () => {
    const { tunes } = await SaveStore.open(values, files);
    await tunes.add('b.mp3', bytes(1, 2));
    await tunes.add('A.wav', bytes(3));
    expect(tunes.names).toEqual(['A.wav', 'b.mp3']);
    await tunes.rename('b.mp3', 'Love me.mp3');
    await tunes.remove('A.wav');
    const again = (await SaveStore.open(values, files)).tunes;
    expect(again.names).toEqual(['Love me.mp3']);
    expect(await again.read('Love me.mp3')).toEqual(bytes(1, 2));
    expect(await again.read('b.mp3')).toBeUndefined();
  });
  it('that have no room leave everything else as it was', async () => {
    const s = await SaveStore.open(values, files);
    files.write = async () => { throw Object.assign(new Error('x'), { name: 'QuotaExceededError' }); };
    await expect(s.tunes.add('a.wav', bytes(1))).rejects.toThrow(NoRoomError);
    expect(s.tunes.names).toEqual([]);
    await s.flush();                                       // (nothing is left to be written)
  });
  it('leave some room for the pets', async () => {
    const { tunes } = await SaveStore.open(values, files), MB = 1024 * 1024;
    const room = (free: number): Partial<StorageManager> => ({ estimate: async () => ({ quota: 100 * MB, usage: 100 * MB - free }) });
    await expect(tunes.add('a.wav', bytes(1), room(10 * MB))).rejects.toThrow(NoRoomError);
    await tunes.add('a.wav', bytes(1), room(90 * MB));
    expect(tunes.names).toEqual(['a.wav']);
  });
});

describe('the Travel Diary', () => {
  const page = (comment: string, picture: string | null = null): DiaryPage => ({ comment, picture, from: picture ? 'a.bmp' : '' });
  it('comes back as it was kept, each time that it is kept, with its pictures (OB-623)', async () => {
    for (const comment of ['first', 'second', 'third \u{1f408}\n']) {
      const { diary } = await SaveStore.open(values, files);
      await diary.open();
      await diary.keep([page(comment), emptyPage()], new Map());
      expect(await diary.open()).toEqual([page(comment), emptyPage()]);                            // (in the same visit)
      expect(await (await SaveStore.open(values, files)).diary.open()).toEqual([page(comment), emptyPage()]);
    }
  });
  it('is empty when there is none', async () => { expect(await (await SaveStore.open(values, files)).diary.open()).toEqual([]); });
  it('keeps pictures as long as a page has them, and those of nobody never', async () => {
    const { diary } = await SaveStore.open(values, files);
    await diary.open();
    const [a, b, c] = [diary.newName(), diary.newName(), diary.newName()];
    await diary.keep([page('', a), page('', b)], new Map([[a, bytes(1)], [b, bytes(2)], [c, bytes(3)]]));
    expect([...files.disk.keys()].sort()).toEqual(['diary/pages', 'diary/picture 1', 'diary/picture 2']);
    const again = (await SaveStore.open(values, files)).diary;
    await again.open();
    const d = again.newName();
    expect([a, b]).not.toContain(d);
    await again.keep([page('', b), page('', d)], new Map([[d, bytes(4)]]));
    expect(await Promise.all([a, b, d].map((name) => again.picture(name)))).toEqual([undefined, bytes(2), bytes(4)]);
  });
  it('stays as it was when it cannot be written, or when there is no room for its pictures', async () => {
    const { diary } = await SaveStore.open(values, files), MB = 1024 * 1024;
    await diary.open();
    const a = diary.newName();
    await diary.keep([page('old', a)], new Map([[a, bytes(1)]]));
    const before = [...files.disk], b = diary.newName(), more = new Map([[b, bytes(2)]]);
    const { write } = files;
    files.write = async () => { throw Object.assign(new Error('x'), { name: 'QuotaExceededError' }); };
    await expect(diary.keep([page('new', b)], more)).rejects.toThrow(NoRoomError);
    files.write = write;
    await expect(diary.keep([page('new', b)], more, { estimate: async () => ({ quota: 100 * MB, usage: 99 * MB }) })).rejects.toThrow(NoRoomError);
    expect([...files.disk]).toEqual(before);
    await diary.keep([page('new', b)], more);                                                      // (and then it can be tried again)
    expect(await diary.open()).toEqual([page('new', b)]);
  });
  it('that cannot be read is put aside, and nothing of it is thrown away', async () => {
    files.disk.set('diary/pages', bytes(1, 2)).set('diary/picture 7', bytes(9));
    const { diary } = await SaveStore.open(values, files);
    expect(await diary.open()).toBeNull();
    expect(files.disk.get('diary/pages')).toEqual(bytes(1, 2));
    expect(diary.newName()).toBe('picture 8');
    for (let i = 0; i < 2; i++) await diary.keep([page('new')], new Map());
    expect(await diary.open()).toEqual([page('new')]);
    expect([files.disk.get('diary/pages that could not be read'), files.disk.get('diary/picture 7')]).toEqual([bytes(1, 2), bytes(9)]);
  });
});

describe('the Petz Publisher', () => {
  it('keeps pages, and pictures as long as one of them has them', async () => {
    const { publisher } = await SaveStore.open(values, files);
    expect(await publisher.open()).toEqual(new Map());
    expect(await publisher.addPicture('a "b".jpg', bytes(1))).toBe('a "b".jpg');
    expect(await publisher.addPicture('a "b".jpg', bytes(1))).toBe('a "b".jpg');
    expect(await publisher.addPicture('a "b".jpg', bytes(2))).toBe('a "b" (2).jpg');
    await publisher.keep('One', JSON.stringify({ x: 'own:a "b".jpg' }));
    const again = (await SaveStore.open(values, files)).publisher;
    expect([...await again.open()]).toEqual([['One', '{"x":"own:a \\"b\\".jpg"}']]);
    expect([again.hasPicture('a "b".jpg'), again.hasPicture('a "b" (2).jpg')]).toEqual([true, false]);
    expect(await again.picture('a "b".jpg')).toEqual(bytes(1));
    await again.rename('One', 'Two', '{}');
    expect([...await again.open()]).toEqual([['Two', '{}']]);
    await again.remove(['Two']);
    expect([...files.disk.keys()]).toEqual([]);
  });
  it('says when there is no room for a picture', async () => {
    const { publisher } = await SaveStore.open(values, files);
    await expect(publisher.addPicture('a.jpg', bytes(1), { estimate: async () => ({ quota: 1, usage: 1 }) })).rejects.toThrow(NoRoomError);
    expect(publisher.hasPicture('a.jpg')).toBe(false);
  });
});

describe('the playscene that is being made', () => {
  it('is kept by itself, and no pet, no scene and nothing unreadable is it', async () => {
    const s = await SaveStore.open(values, files);
    expect(s.draft.before).toBeNull();
    await s.draft.write(bytes(4, 5));
    const again = await SaveStore.open(values, files);
    expect([again.draft.before, again.folder('unreadable').size, again.folder('scenes').size, again.folder('unreadable').dirty]).toEqual([bytes(4, 5), 0, 0, false]);
    await again.draft.write(null);
    expect((await SaveStore.open(values, files)).draft.before).toBeNull();
  });
});

describe('files', () => {
  it('come back after a reload, each in its folder', async () => {
    const s = await SaveStore.open(values, files);
    s.folder('pets').set('Rex.pet', bytes(1, 2, 3));
    s.folder('photos').set('Rex.pet', bytes(9));
    await s.flush();
    const again = await SaveStore.open(values, files);
    expect([...again.folder('pets')]).toEqual([['Rex.pet', bytes(1, 2, 3)]]);
    expect([...again.folder('photos')]).toEqual([['Rex.pet', bytes(9)]]);
    expect(again.folder('pets').dirty).toBe(false);
  });

  it('are written only when they changed', async () => {
    const s = await SaveStore.open(values, files);
    await s.flush();
    expect(files.writes).toBe(0);
    s.folder('pets').set('a', bytes(1));
    await s.flush(); await s.flush();
    expect(files.writes).toBe(1);
  });

  it('that are deleted or renamed are gone after a reload', async () => {
    const s = await SaveStore.open(values, files);
    const pets = s.folder('pets');
    pets.set('a', bytes(1)); pets.set('b', bytes(2));
    await s.flush();
    pets.delete('a'); pets.set('c', pets.get('b')!); pets.delete('b');
    await s.flush();
    expect([...(await SaveStore.open(values, files)).folder('pets').keys()]).toEqual(['c']);
  });

  it('that could not be written are written the next time, in their latest state', async () => {
    const s = await SaveStore.open(values, files);
    s.folder('pets').set('a', bytes(1));
    files.broken = true;
    await expect(s.flush()).rejects.toThrow('full');
    s.folder('pets').set('a', bytes(2));
    files.broken = false;
    await s.flush();
    expect(files.disk.get('pets/a')).toEqual(bytes(2));
  });

  it('of pets that go from one folder to another are written at once, or not at all', async () => {
    const s = await SaveStore.open(values, files);
    s.folder('pets').set('a.pet', bytes(1));
    await s.flush();
    addFile(s.folder('older'), 'a.pet', bytes(1));
    s.folder('pets').set('a.pet', bytes(2));
    files.broken = true;
    await expect(s.flush()).rejects.toThrow('full');
    expect([...files.disk]).toEqual([['pets/a.pet', bytes(1)]]);
    files.broken = false;
    files.writes = 0;
    await s.flush();
    expect(files.writes).toBe(1);
    expect([...files.disk]).toEqual([['pets/a.pet', bytes(2)], ['older/a.pet', bytes(1)]]);
  });

  it('never take the place of others where they are only kept', () => {
    const m = new FileMap();
    for (const b of [1, 1, 2, 3, 2]) addFile(m, 'Rex.pet', bytes(b));
    expect([...m]).toEqual([['Rex.pet', bytes(1)], ['Rex (2).pet', bytes(2)], ['Rex (3).pet', bytes(3)]]);
  });

  it('are written as they were at the time, though the game goes on changing them', () => {
    const m = new FileMap();
    const b = bytes(1);
    m.set('a', b);
    const taken = m.takeChanges();
    b[0] = 5;
    expect(taken.get('a')).toEqual(bytes(1));
    m.clear();
    expect(m.takeChanges().get('a')).toBeNull();
  });
});

describe('asking the browser to keep everything', () => {
  /** `takes`: how long the answer takes. */
  async function ask(starts: number, answer: () => boolean, takes = 0): Promise<number> {
    let asked = 0, time = 0, stays = false;
    const storage = { persisted: async () => stays, persist: async () => { asked++; time += takes; return (stays = answer()); } };
    for (let i = 0; i < starts; i++) await (await SaveStore.open(values, files)).askToStay(storage, () => time);
    return asked;
  }
  it('once, when it is granted or the player said something', async () => {
    expect(await ask(3, () => true)).toBe(1);
    values = new Values();
    expect(await ask(3, () => false, 4000)).toBe(1);
  });
  it('at each start, when it says no by itself', async () => { expect(await ask(3, () => false, 5)).toBe(3); });
  it('and nothing goes wrong when it cannot be asked', async () => {
    const s = await SaveStore.open(values, files);
    await s.askToStay({});
    await s.askToStay({ persist: () => Promise.reject(new Error('no')) });
    await s.askToStay({ persisted: () => { throw new Error('no'); }, persist: async () => true });
  });
});
