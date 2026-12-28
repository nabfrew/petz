// "Save Game to a File" and "Load Game from a File": in the game's own Session, and their dialogs in a made-up page.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { ENDING, readSaveFile, writeSaveFile, type SavedGame } from '@/core/save-file';
import { FORMAT, SaveStore } from '@/platform/storage';
import { showLoad, showSave, whatIsIn } from '@/shell/save-view';
import { Need } from '@/sim/mind/words';
import { madeUpPage, type PageElement } from '../helpers/page';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';
import { Files, Values } from '../helpers/storage';

const DAY = 86_400, START = Date.UTC(2026, 4, 10, 12) / 1000;
const toFile = async (game: SavedGame): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await writeSaveFile(game)).arrayBuffer());

describe.skipIf(!haveData)('a game that goes on from a file', () => {
  let pets: [string, Uint8Array][] = [];
  beforeAll(async () => {
    const home = await (await import('../helpers/port-household')).PortHousehold.start(), two = await home.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    pets = two.map((b, i) => [`${['Mimi', 'Tom'][i]}.pet`, home.file(b)]);
  }, 180_000);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** The game on that day, with what the store has. */
  const play = async (store: SaveStore, day: number, fixes: Fixes = APP_FIXES): Promise<TestSession> => {
    vi.unstubAllGlobals();
    vi.setSystemTime((START + day * DAY) * 1000);
    const folder = (n: Parameters<SaveStore['folder']>[0]) => store.folder(n);
    return startSession({ registry: store.engine, fixes, files: { pets: folder('pets'), photos: folder('photos'), pictures: folder('pictures'), unreadable: folder('unreadable'), older: folder('older'), scenes: folder('scenes') } });
  };
  const newStore = (): Promise<SaveStore> => SaveStore.open(new Values(), new Files());
  const loaded = async (file: Uint8Array<ArrayBuffer>): Promise<SaveStore> => {
    const values = new Values(), files = new Files();
    await (await SaveStore.open(values, files)).replace(await readSaveFile(file, FORMAT));
    return SaveStore.open(values, files);
  };
  const entry = ({ ob }: TestSession, name = 'Mimi'): any => ob.adopted.find((e: any) => e.name === name);
  /** Mimi is out, and a toy lies about. */
  const played = async (): Promise<{ t: TestSession; store: SaveStore }> => {
    const store = await newStore();
    for (const [name, bytes] of pets) store.folder('pets').set(name, bytes.slice());
    const t = await play(store, 0);
    t.s.command(entry(t).id);
    t.until(() => !!entry(t).brain);
    t.frames(200);
    return { t, store };
  };

  it('saves the same twice while it waits, and starts with the pets, who is out, and where the player was', async () => {
    const { t, store } = await played();
    t.s.checkpoint();
    const one = await store.everything();
    t.s.checkpoint();
    const two = await store.everything();
    expect(two.values).toEqual(one.values);
    expect(two.folders).toEqual(one.folders);
    const again = await play(await loaded(await toFile(one)), 0);
    expect(again.s.petNames).toEqual(['Mimi', 'Tom']);
    expect(again.s.area).toBe(t.s.area);
    again.until(() => !!entry(again).brain);
    again.frames(100);
    expect(entry(again, 'Tom').brain).toBeNull();
  }, 180_000);

  it('months later is as after one missed day, however often the same file is loaded', async () => {
    const { t, store } = await played();
    t.s.checkpoint();
    for (const e of t.ob.adopted) { Object.assign(e.petzinfo.pod, { time_38: START - 3 * DAY, neglect_limit: 40, runaway_limit: 90 }); e.petzinfo.pod.biorhythms[Need.neglect] = 20; }
    const { saveAnAdoptedPet } = await import('@/sim/files/household-files');
    saveAnAdoptedPet(t.ob, entry(t, 'Tom'), false);
    const file = await toFile(await store.everything());
    for (let i = 0; i < 2; i++) {
      const later = await play(await loaded(file), 200), tom = entry(later, 'Tom').petzinfo.pod;
      expect([later.s.petNames, tom.biorhythms[Need.neglect]]).toEqual([['Mimi', 'Tom'], 30]);
    }
  }, 180_000);

  it('CH-34: of a clock that was ahead is as if it was saved just now', async () => {
    const { t, store } = await played();
    t.s.checkpoint();
    const tom = entry(t, 'Tom'), times = (e: any): number[] => ['time_30', 'time_38', 'time_44', 'time_saved'].map((k) => e.petzinfo.pod[k]);
    Object.assign(tom.petzinfo.pod, { time_30: START - DAY, time_38: START - 2 * DAY, time_3c: START, time_44: 0, time_saved: START });
    tom.petzinfo.vet.records.push({ tag: Uint8Array.of(1, 2, 3, 4), kept: 3, times: [START - DAY], values: [1] });
    const { saveAnAdoptedPet } = await import('@/sim/files/household-files');
    saveAnAdoptedPet(t.ob, tom, false);
    const file = await toFile(await store.everything()), now = START - 400 * DAY, by = -400 * DAY;
    const seen = async (fixes: Fixes): Promise<unknown> => { const e = entry(await play(await loaded(file), -400, fixes), 'Tom'); return [times(e), e.petzinfo.vet.records.at(-1).times]; };
    expect(await seen(PORT_RULES)).toEqual([[START - DAY, START - 2 * DAY, 0, START], [START - DAY]]);
    expect(await seen(APP_FIXES)).toEqual([[START - DAY + by, START - 2 * DAY + by, 0, now], [START - DAY + by]]);
  }, 180_000);
});

describe('the dialogs', () => {
  let root: PageElement;
  const phone = { is: false };
  beforeEach(() => {
    const page = madeUpPage();
    root = page.root;
    phone.is = false;
    for (const [k, v] of Object.entries({ ...page.globals, matchMedia: () => ({ matches: phone.is }) })) vi.stubGlobal(k, v);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const top = (): PageElement | undefined => root.querySelectorAll('dialog').at(-1);
  const waitFor = async (words: string): Promise<void> => { for (let i = 0; i < 400; i++) { if (top()?.textContent.includes(words)) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error(`"${words}" never came: ${top()?.textContent}`); };
  const press = async (words: string): Promise<void> => { const b = top()!.querySelectorAll('button').find((q) => q.textContent === words); if (!b) throw new Error(`no button "${words}"`); await b.fire('click'); };
  const choose = async (bytes: Uint8Array<ArrayBuffer>): Promise<void> => { const f = top()!.querySelector('input')!; f.files = [new File([bytes], `x${ENDING}`)]; await f.fire('change'); };
  const store = async (...names: string[]): Promise<{ s: SaveStore; files: Files }> => {
    const files = new Files();
    for (const n of names) files.disk.set(`pets/${n}.pet`, new Uint8Array([1]));
    return { s: await SaveStore.open(new Values(), files), files };
  };

  it('say what is in a file', async () => {
    const { s } = await store('Tom', 'Ann', 'Mimi');
    s.folder('photos').set('a', new Uint8Array(1));
    await s.draft.write(new Uint8Array(1));
    await s.publisher.addPicture('a.jpg', new Uint8Array(1));
    for (const name of ['One', 'Two']) await s.publisher.keep(name, '{"x":"own:a.jpg"}');
    expect(whatIsIn(await s.everything())).toBe('Petz: Ann, Mimi and Tom.\nAlso 1 photo, 2 pages of the Petz Publisher, the playscene that you are making, the toys and rooms and your options.');
    expect(whatIsIn(await (await store()).s.everything())).toBe('No Petz.\nAlso the toys and rooms and your options.');
  });

  it('save: the file is ready before the button is pressed', async () => {
    const { s } = await store('Rex'), given: [string, Blob][] = [], done = showSave(root as never, s, (name, file) => { given.push([name, file]); });
    await waitFor('Rex');
    expect(top()!.querySelectorAll('button').map((b) => b.textContent)).toEqual(['Save', 'Cancel']);
    await press('Save');
    expect(await done).toBe(true);
    expect(given[0]![0]).toMatch(/^Petz 4 \d{4}-\d\d-\d\d \d{4}\.petzgame$/);
    expect([...(await readSaveFile(new Uint8Array(await given[0]![1].arrayBuffer()), FORMAT)).folders.get('pets')!.keys()]).toEqual(['Rex.pet']);
  });

  it('share on a phone, and offer the other way where that does not work', async () => {
    phone.is = true;
    const share = vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); });
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const { s } = await store('Rex'), done = showSave(root as never, s, () => {});
    await waitFor('Rex');
    await press('Share...');
    await waitFor('cannot share');
    share.mockImplementation(async () => undefined as never);
    await press('Share...');
    expect(await done).toBe(true);
  });

  it('load: a wrong file is told, a good one is shown first, and Cancel changes nothing', async () => {
    const { s, files } = await store('Old'), good = await toFile(await (await store('New')).s.everything()), save = vi.fn(async () => {});
    const done = showLoad(root as never, s, save);
    await choose(new Uint8Array([1, 2]));
    await waitFor('not a saved game');
    await choose(good.slice(0, -1));
    await waitFor('damaged');
    await choose(good);
    await waitFor('with Old');
    expect(top()!.textContent).toContain('Petz: New.');
    await press('Save the game that is here first...');
    expect(save).toHaveBeenCalledOnce();
    await press('Cancel');
    expect([await done, [...files.disk.keys()]]).toEqual([false, ['pets/Old.pet']]);
  });

  it('load: a new player is not warned of losing anything; and no room is told', async () => {
    const { s, files } = await store(), good = await toFile(await (await store('New')).s.everything());
    let done = showLoad(root as never, s, async () => {});
    await choose(good);
    await waitFor('Petz: New.');
    expect(top()!.textContent).not.toContain('takes the place');
    files.broken = true;
    await press('Load');
    await waitFor('not enough room');
    await press('OK');
    expect([await done, files.disk.size]).toEqual([false, 0]);
    files.broken = false;
    done = showLoad(root as never, s, async () => {});
    await choose(good);
    await waitFor('Petz: New.');
    await press('Load');
    expect([await done, files.disk.has('pets/New.pet')]).toEqual([true, true]);
  });
});
