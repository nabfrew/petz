// CH-38: pets that ran away or were given back are kept, and the player can bring them back (src/sim/session/bring-back.ts,
// src/shell/left-view.ts), in the game's own Session with a store that is opened anew.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_FIXES } from '@/core/fixes';
import type { Neglect } from '@/core/neglect';
import { readSaveFile, writeSaveFile } from '@/core/save-file';
import type { MenuItem } from '@/engine/menus';
import { FORMAT, SaveStore } from '@/platform/storage';
import { BRING_BACK_COMMAND, showLeft, withBringBack } from '@/shell/left-view';
import { whatIsIn } from '@/shell/save-view';
import { readLeft, writeLeft } from '@/sim/files/left-pets';
import { readPetFile } from '@/sim/files/pet-file';
import { Need } from '@/sim/mind/words';
import { madeUpPage, type PageElement } from '../helpers/page';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';
import { Files, Values, allFolders } from '../helpers/storage';

const DAY = 86_400, START = Date.UTC(2026, 4, 10, 12) / 1000, GIVE_BACK = 23500, RAN_AWAY = 180;
const FIRST = 3000, LAST = 3999;

describe('the file of a pet that left', () => {
  it('says how and when, and has the pet as it was', () => {
    const pet = new Uint8Array([1, 2, 3]);
    for (const how of ['ranAway', 'givenBack'] as const) expect(readLeft(writeLeft({ how, when: START, pet }))).toEqual({ how, when: START, pet });
    const file = writeLeft({ how: 'ranAway', when: START, pet });
    for (const at of [0, 8, 12]) { const bad = file.slice(); bad[at] = 77; expect(() => readLeft(bad), String(at)).toThrow(); }
    expect(() => readLeft(file.subarray(0, 10))).toThrow();
  });
});

describe.skipIf(!haveData)('pets that left', () => {
  let pets: Record<string, Uint8Array> = {}, family: Uint8Array;
  beforeAll(async () => {
    const { PortHousehold } = await import('../helpers/port-household'), home = await PortHousehold.start(), two = await home.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    pets = { Mimi: home.file(two[0]), Tom: home.file(two[1]) };
    family = (await (await PortHousehold.start()).everyKind()).mother!;
  }, 180_000);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  interface Home { values: Values; files: Files }
  type Played = TestSession & { store: SaveStore };
  const newHome = (): Home => ({ values: new Values(), files: new Files() });
  /** The game on that day, after a reload. */
  const play = async ({ values, files }: Home, day = 0, neglect: Neglect = 'normal', first: Record<string, Uint8Array> = {}): Promise<Played> => {
    vi.unstubAllGlobals();
    vi.setSystemTime((START + day * DAY) * 1000);
    const store = await SaveStore.open(values, files), folder = (n: Parameters<SaveStore['folder']>[0]) => store.folder(n);
    for (const [name, bytes] of Object.entries(first)) store.folder('pets').set(`${name}.pet`, bytes.slice());
    const t = await startSession({ registry: store.engine, fixes: APP_FIXES, neglect, files: { pets: folder('pets'), photos: folder('photos'), pictures: folder('pictures'), unreadable: folder('unreadable'), older: folder('older'), scenes: folder('scenes'), left: folder('left') } });
    return Object.assign(t, { store });
  };
  const entry = ({ ob }: TestSession, name: string): any => ob.adopted.find((e: any) => e.name === name);
  const answerAll = async ({ s, ob }: TestSession): Promise<string[]> => {
    const said: string[] = [];
    for (let i = 0; ob.ui; i++) {
      if (i > 50) throw new Error('it never ends');
      const { ui } = ob;
      if (ui.kind === 'message') said.push(ui.text);
      if (ui.kind === 'dialog') said.push(String(ui.id));
      s.answer(ui.kind === 'wait' ? await ui.until : true);
    }
    return said;
  };
  const giveBack = async (t: TestSession, name: string): Promise<void> => { t.s.command(GIVE_BACK + t.ob.adopted.indexOf(entry(t, name))); await answerAll(t); };
  const call = async (t: TestSession, name: string): Promise<string[]> => { t.s.command(entry(t, name).id); const said = await answerAll(t); t.frames(5); return said; };
  const neglected = async (t: TestSession, name: string, limit = 90): Promise<void> => {
    const e = entry(t, name);
    Object.assign(e.petzinfo.pod, { neglect_limit: 40, runaway_limit: limit });
    e.petzinfo.pod.biorhythms[Need.neglect] = 95;
    (await import('@/sim/files/household-files')).saveAnAdoptedPet(t.ob, e, false);
  };
  const bringBack = async (t: TestSession, key: string): Promise<string[]> => { expect(t.s.bringBack(key)).toBe(true); return answerAll(t); };
  /** All that is in a file. */
  const known = (t: TestSession, file: Uint8Array): unknown => { const { loadinfo_checksum: _a, petzinfo_checksum: _b, ...pet } = readPetFile(file, t.ob.geneticsLib, t.ob.pal) as any; return pet; };

  it('are written in one go with those that stay, survive a reload, and come back as they were', async () => {
    const home = newHome(), t = await play(home, 0, 'normal', pets);
    t.s.checkpoint();
    await t.store.flush();
    const was = home.files.disk.get('pets/Mimi.pet')!.slice(), tom = home.files.disk.get('pets/Tom.pet')!.slice(), { id } = entry(t, 'Mimi'), { writes } = home.files;
    await giveBack(t, 'Mimi');
    await t.store.flush();
    expect(home.files.writes).toBe(writes + 1);
    expect([...home.files.disk.keys()].filter((k) => /^(pets|left).*Mimi/.test(k))).toEqual(['left/Mimi.pet']);
    expect(readLeft(home.files.disk.get('left/Mimi.pet')!)).toEqual({ how: 'givenBack', when: expect.closeTo(START, -1), pet: was });

    const again = await play(home);
    expect(again.s.petNames).toEqual(['Tom']);
    expect(again.s.petsThatLeft()).toMatchObject([{ key: 'Mimi.pet', name: 'Mimi', pet: { how: 'givenBack', isAngry: false, withYoung: false, portrait: { w: expect.any(Number) } } }]);
    expect(await bringBack(again, 'Mimi.pet')).toEqual([expect.stringContaining('Mimi is back.')]);
    await again.store.flush();
    expect([again.s.petsThatLeft(), again.s.petNames, entry(again, 'Mimi').id]).toEqual([[], ['Tom', 'Mimi'], id]);
    expect([...home.files.disk.keys()].filter((k) => /^(pets|left)/.test(k)).sort()).toEqual(['pets/Mimi.pet', 'pets/Tom.pet']);
    expect(known(again, home.files.disk.get('pets/Mimi.pet')!)).toEqual(known(again, was));
    expect(home.files.disk.get('pets/Tom.pet')).toEqual(tom);
    expect(await call(again, 'Mimi')).toEqual([]);
    again.until(() => !!entry(again, 'Mimi').brain);
    again.frames(100);
    // and it is still there after another reload
    again.s.checkpoint();
    await again.store.flush();
    expect((await play(home, 1)).s.petNames.sort()).toEqual(['Mimi', 'Tom']);
  }, 180_000);

  it('that ran away come back at ten below their own limit, and run away again when nobody cares', async () => {
    const home = newHome(), t = await play(home, 0, 'normal', pets), neglect = (of: Played): number => entry(of, 'Mimi').petzinfo.pod.biorhythms[Need.neglect];
    await neglected(t, 'Mimi');
    expect(await call(t, 'Mimi')).toEqual([String(RAN_AWAY)]);
    await t.store.flush();
    const again = await play(home, 30);
    expect(again.s.petsThatLeft()).toMatchObject([{ name: 'Mimi', pet: { how: 'ranAway', isAngry: true } }]);
    expect((await bringBack(again, 'Mimi.pet'))[0]).toContain('still feels neglected');
    expect(neglect(again)).toBe(80);
    // the days that it was gone are not held against the player
    again.s.checkpoint();
    await again.store.flush();
    const later = await play(home, 30);
    expect(neglect(later)).toBe(80);
    expect(await call(later, 'Mimi')).toEqual([]);
    later.until(() => !!entry(later, 'Mimi').brain);
    expect(later.s.petsThatLeft()).toEqual([]);

    // one that has enough sooner
    const other = newHome(), one = await play(other, 0, 'normal', pets);
    await neglected(one, 'Mimi', 80);
    await call(one, 'Mimi');
    await bringBack(one, 'Mimi.pet');
    expect(neglect(one)).toBe(70);
    // and nothing is forgiven for good
    await neglected(one, 'Mimi');
    expect(await call(one, 'Mimi')).toEqual([String(RAN_AWAY)]);
    // also when it was last saved before it had enough
    await bringBack(one, 'Mimi.pet');
    entry(one, 'Mimi').petzinfo.pod.biorhythms[Need.neglect] = 20;
    (await import('@/sim/files/household-files')).saveAnAdoptedPet(one.ob, entry(one, 'Mimi'), false);
    entry(one, 'Mimi').petzinfo.pod.biorhythms[Need.neglect] = 100;
    expect(await call(one, 'Mimi')).toEqual([String(RAN_AWAY)]);
    expect(one.s.petsThatLeft()).toMatchObject([{ name: 'Mimi', pet: { how: 'ranAway', isAngry: true } }]);
    expect((await bringBack(one, 'Mimi.pet'))[0]).toContain('still feels neglected');
    expect(neglect(one)).toBe(80);
    await neglected(one, 'Mimi');
    expect(await call(one, 'Mimi')).toEqual([String(RAN_AWAY)]);
    // with neglect off there is none
    one.s.setNeglect('off');
    expect((await bringBack(one, 'Mimi.pet'))[0]).not.toContain('neglected');
    expect(neglect(one)).toBe(0);
  }, 180_000);

  it('get a number when another has their name by now; two of one name are both kept', async () => {
    const home = newHome(), t = await play(home, 0, 'normal', pets), again = async (): Promise<Played> => { t.s.checkpoint(); await t.store.flush(); return t; };
    await giveBack(t, 'Mimi');
    t.ob.store.set('MIMI.pet', readLeft(t.store.folder('left').get('Mimi.pet')!).pet.slice());
    await again();
    const u = await play(home);
    expect(u.s.petNames.sort()).toEqual(['MIMI', 'Tom']);
    expect((await bringBack(u, 'Mimi.pet'))[0]).toContain('this one is called Mimi2');
    expect(u.s.petNames.sort()).toEqual(['MIMI', 'Mimi2', 'Tom']);
    const [a, b] = ['MIMI', 'Mimi2'].map((name) => entry(u, name));
    expect(a.id).not.toBe(b.id);
    expect(a.loadinfo.guid).not.toEqual(b.loadinfo.guid);
    await bringBackTwice(u);
  }, 180_000);
  async function bringBackTwice(u: TestSession): Promise<void> {
    await giveBack(u, 'Mimi2');
    const left = u.ob.left as Map<string, Uint8Array>;
    left.set('mimi.pet', left.get('Mimi2.pet')!);
    u.ob.adopted.find((e: any) => e.name === 'MIMI').name = 'Mimi';
    (u.ob.store as Map<string, Uint8Array>).set('Mimi.pet', (u.ob.store as Map<string, Uint8Array>).get('MIMI.pet')!);
    await giveBack(u, 'Mimi');
    expect([...left.keys()].sort()).toEqual(['Mimi2.pet', 'Mimi3.pet', 'mimi.pet']);
  }

  it('a mother goes and comes back with her child', async () => {
    const home = newHome(), t = await play(home, 0, 'normal', { Mother: family, Tom: pets.Tom! }), count = t.ob.adopted.length;
    expect(count).toBe(3);
    await giveBack(t, 'Mother');
    expect([t.s.petNames, t.s.petsThatLeft()[0]!.pet!.withYoung]).toEqual([['Tom'], true]);
    await bringBack(t, 'Mother.pet');
    expect([t.ob.adopted.length, t.s.petsThatLeft()]).toEqual([3, []]);
    expect(t.ob.adopted[2].petzinfo.dependent).toBeTruthy();
  }, 180_000);

  it('stay in the list when there is no number left for them, or when their file is damaged', async () => {
    const home = newHome(), t = await play(home, 0, 'normal', pets);
    await giveBack(t, 'Mimi');
    for (let id = FIRST; id <= LAST; id++) t.ob.moreSids.add(id);
    const before = [...t.ob.store.keys()];
    expect((await bringBack(t, 'Mimi.pet'))[0]).toContain('no room for Mimi');
    expect([t.s.petNames, [...t.ob.store.keys()], t.s.petsThatLeft().length]).toEqual([['Tom'], before, 1]);
    for (let id = FIRST; id <= LAST; id++) t.ob.moreSids.delete(id);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    t.ob.left.set('Bad.pet', new Uint8Array([1, 2, 3]));
    expect(t.s.petsThatLeft().at(-1)).toEqual({ key: 'Bad.pet', name: 'Bad', pet: null });
    expect((await bringBack(t, 'Bad.pet'))[0]).toContain('could not be brought back');
    expect(t.ob.left.has('Bad.pet')).toBe(true);
    error.mockRestore();
    // (nothing is in the way of the next)
    await bringBack(t, 'Mimi.pet');
    expect(t.s.petNames.sort()).toEqual(['Mimi', 'Tom']);
  }, 180_000);

  it('stay in the list, and can be read there, while the game they are of is not installed', async () => {
    const t = await play(newHome(), 0, 'normal', pets), { ob } = t, both = ob.shl.product;
    await giveBack(t, 'Mimi');
    const [before] = t.s.petsThatLeft(), breeds = [...ob.downloads.petz];
    ob.shl.product = 1;
    ob.downloads.petz.splice(0, breeds.length, ...breeds.filter(({ dog }: { dog: number }) => dog));
    expect(t.s.petsThatLeft()).toMatchObject([{ key: 'Mimi.pet', name: 'Mimi', pet: { how: 'givenBack' } }]);
    expect(await bringBack(t, 'Mimi.pet')).toEqual([expect.stringContaining('Mimi is one of the Catz, and that game is not installed')]);
    expect([t.s.petNames, t.s.petsThatLeft().length, ob.shl.dialogsOpen]).toEqual([['Tom'], 1, 0]);
    ob.shl.product = both;
    ob.downloads.petz.splice(0, ob.downloads.petz.length, ...breeds);
    expect(t.s.petsThatLeft()).toEqual([before]);
    expect(await bringBack(t, 'Mimi.pet')).toEqual([expect.stringContaining('Mimi is back.')]);
  }, 180_000);

  it('are in the file of a saved game, and come out of it; and a game of before has none', async () => {
    const t = await play(newHome(), 0, 'normal', pets), file = async (store: SaveStore): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await writeSaveFile(await store.everything())).arrayBuffer());
    await giveBack(t, 'Mimi');
    expect(whatIsIn(await t.store.everything())).toContain('1 pet that ran away or was given back');
    const saved = await readSaveFile(await file(t.store), FORMAT), home = newHome();
    await (await SaveStore.open(home.values, home.files)).replace(saved);
    const again = await play(home);
    expect(again.s.petsThatLeft().map(({ name }) => name)).toEqual(['Mimi']);
    await bringBack(again, 'Mimi.pet');
    expect(again.s.petNames.sort()).toEqual(['Mimi', 'Tom']);
    for (const format of [5, 6]) {
      const old = newHome(), folders = new Map([...saved.folders].filter(([name]) => name !== 'left' && (format > 5 || name !== 'publisher')));
      expect(folders.size).toBe(allFolders().length - (format > 5 ? 1 : 2));
      await (await SaveStore.open(old.values, old.files)).replace(await readSaveFile(new Uint8Array(await (await writeSaveFile({ ...saved, format, folders })).arrayBuffer()), FORMAT));
      const opened = await play(old);
      expect([opened.s.petNames, opened.s.petsThatLeft()], String(format)).toEqual([['Tom'], []]);
    }
  }, 180_000);
});

describe('the dialog', () => {
  let root: PageElement;
  beforeEach(() => { const page = madeUpPage(); root = page.root; for (const [k, v] of Object.entries(page.globals)) vi.stubGlobal(k, v); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const top = (): PageElement => root.querySelectorAll('dialog').at(-1)!;
  const press = async (words: string): Promise<void> => { const b = top().querySelectorAll('button').find((q) => (q.getAttribute('aria-label') ?? q.textContent) === words); if (!b) throw new Error(`no button "${words}"`); await b.fire('click'); await new Promise((r) => setTimeout(r)); };
  const session = () => {
    let all = [
      { key: 'Rex.pet', name: 'Rex', pet: { text: 'Rex the Mutt', how: 'ranAway' as const, when: START, isAngry: true, withYoung: false, portrait: null } },
      { key: 'Ann.pet', name: 'Ann', pet: { text: 'Ann the Calico', how: 'givenBack' as const, when: START - DAY, isAngry: false, withYoung: true, portrait: null } },
      { key: 'Bad.pet', name: 'Bad', pet: null },
    ];
    return { petsThatLeft: () => all, forgetLeft: (key: string) => { all = all.filter((p) => p.key !== key); } };
  };

  it('is below the imports in the Petz menu', () => {
    const items: MenuItem[] = [{ id: 20034, text: 'Travel Diary' }, { id: 20039, text: 'Import' }, { id: 5, text: 'x' }];
    expect(withBringBack(items).map((i) => i.id)).toEqual([20034, 20039, BRING_BACK_COMMAND, 5]);
    expect(withBringBack([]).map((i) => i.id)).toEqual([BRING_BACK_COMMAND]);
  });
  it('says who left, how and when, and gives the one that is chosen', async () => {
    const done = showLeft(root as never, session()), rows = top().querySelectorAll('li').map((li) => li.textContent);
    expect(rows[0]).toContain('Rex the MuttRan away on May 10, 2026Still feels neglected');
    expect(rows[1]).toContain('Ann the Calico and childGiven back on May 9, 2026');
    expect(rows[2]).toContain('damaged');
    expect(top().querySelectorAll('button').map((b) => b.getAttribute('aria-label'))).not.toContain('Bring back Bad');
    await press('Bring back Ann');
    expect(await done).toBe('Ann.pet');
  });
  it('deletes only after a question', async () => {
    const s = session(), done = showLeft(root as never, s);
    await press('Delete... Rex');
    expect(top().textContent).toContain('Delete Rex for good?');
    await press('Cancel');
    expect(s.petsThatLeft()).toHaveLength(3);
    for (const name of ['Rex', 'Ann', 'Bad']) { await press(`Delete... ${name}`); await press('Delete'); }
    expect(s.petsThatLeft()).toHaveLength(0);
    expect(top().textContent).toContain('There are none.');
    await press('Close');
    expect(await done).toBeNull();
  });
});
