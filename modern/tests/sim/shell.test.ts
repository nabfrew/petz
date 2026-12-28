// What surrounds the game: its options, its menus, what is installed, and a pet's profile.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import '@engine/petbrain.js';                    // (first: see helpers/port.ts)
import '@port/petbrain.js';
import * as PortMenus from '@port/shellmenu.js';
import * as PortGoTo from '@port/gotomenu.js';
import { DlgGlobals, Downloads as PortDownloads, ShlGlobals } from '@port/shell.js';
import { parseDialog as portDialog } from '@port/dialogs.js';
import { splashLine } from '@port/splash.js';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { parseDialog } from '@/engine/template';
import { nextTip } from '@/engine/tips';
import { portName } from '@play/port-names';
import { Registry } from '@/sim/keeping/registry';
import { familyTree } from '@/sim/session/family-tree';
import { commandOf, goToItems } from '@/sim/session/go-to-menu';
import { startScreens } from '@/sim/session/about';
import { Downloads } from '@/sim/session/installed';
import { readMenus } from '@/sim/session/menu-bar';
import { DialogOptions, Options } from '@/sim/session/options';
import { matchStatus } from '@/sim/session/profile';
import { haveData } from '../helpers/port';

const file = (path: string): ArrayBuffer => { const b = readFileSync(`public/data/${path}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const io = { fetchJson: async (path: string) => JSON.parse(readFileSync(`public/data/${path}`, 'utf8')), fetchBuf: async (path: string) => file(path) };

describe('what is remembered', () => {
  const browser = (): Storage => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } as Storage; };

  test('stays between two games under the names it always had', () => {
    const storage = browser(), reg = new Registry(null, storage);
    reg.set('Playpen Wallpaper', 'Tiki.bmp');
    expect(storage.getItem('petz4:Playpen Wallpaper')).toBe('"Tiki.bmp"');
    expect(new Registry(null, storage).get('Playpen Wallpaper', 'Logo')).toBe('Tiki.bmp');
    reg.delete('Playpen Wallpaper');
    expect(reg.get('Playpen Wallpaper', 'Logo')).toBe('Logo');
  });

  test('the options have the faithful version\'s names and values', () => {
    const values = { 'Play Area Sounds': 0, 'Want Door Locked': 1, 'Pets in Playpen': [3, 4], 'First Time Run': 0, 'Number Conceptions': 7, 'Warn Used Nametag': 0, 'Family Tree Position': [1, 2, 3, 4] };
    const [ours, theirs] = [new Registry(values), new Registry(values)], a = new Options().load(ours, 2, 99), b = new ShlGlobals().loadGlobals(theirs, 2, 99);
    for (const field of ['firstRun', 'conceptions', 'installedAt', 'playerName', 'product', 'petsOut', 'timesRun', 'nextPetIn', 'autoSavesPhotos', 'photoBackground', 'movieMode', 'mostMovies', 'playsSounds', 'playsRoomSounds',
      'onlyInFront', 'coversHoles', 'noHosts', 'wantsTips', 'doorLocked', 'fullscreen', 'wallpaper', 'screenSaver', 'noPetsInSaver'] as const) expect(a[field], field).toEqual(b[portName('shell', field)]);
    const c = new DialogOptions().load(ours), d = new DlgGlobals().loadGlobals(theirs);
    c.saveGlobals(ours); d.saveGlobals(theirs);
    expect([...ours.values].sort()).toEqual([...theirs.values].sort());
  });

  test('every option is written down under the name it had in the first version', () => {
    const kept = { 'Want Door Locked': 1, 'Cover Mouse Hole': 1, 'No Hosts in Scene': 1, 'Want Banner Help': 0, 'Play Sound Effects': 0, 'Play Area Sounds': 0, 'Only Sound in Front': 1, 'Auto Save Photos': 1,
      'Photo Has Background': 1, 'Start in Fullscreen': 1, 'Playpen Wallpaper': 'Tiki', 'Camera Movie Mode': 2, 'Max Number Movies': 3, 'Last User Name Entered': 'Me', 'Number Conceptions': 4, 'Number Times Run': 5,
      'Time First Launched': 6, 'Last Run Mode': 1 };
    const dialogs = { 'Max Auto Save Photos': 7, 'Photo Dialog Position': 8, 'Make Starter Position': 9, 'Family Tree Position': [1, 2, 3, 4], 'Confirm Web Launch': 0, 'Warn Used Nametag': 0, 'Warn About Monitor': 0,
      'Warn About Sound Init': 0, 'Warn About No ACM': 0, 'Warn About Bad ACM': 0, 'Warn About 8Bit Sound': 0, 'Warn About Making Pet': 0, 'Warn About Performance': 0, 'Warn About Workspace': 0, 'Warn About No Breed': 0,
      'Warn About Damaged Pet': 2, 'Warn About No Voice Rec': 0, 'Warn About No Family Model': 0 };
    const reg = new Registry(), old = new Registry({ ...kept, ...dialogs }), options = new Options().load(old, 1, 99);
    options.saveChoices(reg);
    options.saveCounts(reg);
    new DialogOptions(true).load(old).saveGlobals(reg);
    expect(Object.fromEntries(reg.values)).toEqual({ ...kept, ...dialogs });
  });

  test.each([[false, 0], [true, 1]] as const)('CH-05 (%s): photos have the scene in them, or not, until the player says otherwise', (changed, first) => {
    const start = (reg: Registry): Options => new Options(changed).load(reg, 2, 99);
    expect(start(new Registry()).photoBackground).toBe(first);
    // (a game that was begun before has written down the old "off")
    const reg = new Registry({ 'Photo Has Background': 0 }), options = start(reg);
    expect(options.photoBackground).toBe(first);
    options.setBackground(reg, !first);
    expect(start(reg).photoBackground).toBe(1 - first);
    options.photoBackground = first;
    options.saveChoices(reg);
    expect(start(reg).photoBackground).toBe(first);
  });

  // warnsNoBreed: of a missing breed; warnsDamaged: of a damaged file
  test.each([[false, [0, 0]], [true, [1, 0]]] as const)('OB-08 (%s): two warnings, turned off one by one', (fixed, after) => {
    const reg = new Registry(), first = new DialogOptions(fixed).load(reg), warnings = (): number[] => { const d = new DialogOptions(fixed).load(reg); return [d.warnsNoBreed, d.warnsDamaged]; };
    first.warnsDamaged = 0;
    first.saveGlobals(reg);
    expect(warnings()).toEqual(after);
    const second = new DialogOptions(fixed).load(new Registry({ 'Warn About No Breed': 0 }));
    // (what an older version kept counts for both)
    expect([second.warnsNoBreed, second.warnsDamaged]).toEqual([0, 0]);
  });
});

describe('the family tree', () => {
  const bytes = (text: string): Uint8Array => Uint8Array.from(`${text}\0`, (c) => c.charCodeAt(0));
  const ancestor = (name: string, breed: string, flags: number, parents: unknown[] = []): any =>
    ({ guid: bytes(name), name: bytes(name), breed: bytes(breed), adopter: bytes('Ann'), born: 86400, adopted: 0, generations: parents.length ? 2 : 1, flags, parent0: parents[0] ?? null, parent1: parents[1] ?? null });
  const game = (fixes: object): any => ({ fixes, adopted: [], dlg: { familyTreeRect: [0, 0, 1, 1] }, downloads: { petz: [{ breed: 'Alley', display: 'Alley Cat' }] },
    localtime: (t: number) => new Date(t * 1000), petzString: (id: number) => (id === 7139 ? 'unknown/mixed' : `<${id}>`) });
  const entry = { brain: null, petzinfo: { ancestry: ancestor('Kit', 'Alley', 1, [ancestor('Mia', 'Alley', 2), ancestor('Tom', 'Alley', 1)]) } };

  test.each([[PORT_RULES, 'Alley Cat'], [{ 'OB-242': true }, 'unknown/mixed']])('OB-242: a mixed ancestor (%o)', (fixes, breed) => {
    const { root } = familyTree(game(fixes), entry, 22001);
    expect(root.parents!.map((p) => p!.text.split('\n'))).toEqual([['Mia', breed, 'January 2, 1970', 'Ann'], ['Tom', 'Alley Cat', 'January 2, 1970', 'Ann']]);
    expect(root.parents!.map((p) => p!.female)).toEqual([true, false]);
  });
});

describe('the pages at the start', () => {
  const pages = (fixes: Fixes, product: number, answers: number[]): number[] => {
    const game: any = { fixes, shl: { product, dialogsOpen: 0 }, pageTexts: new Map([[1012, '2004 2005 2000'], [1011, '2001 2003 2000'], [1013, '2006 2007 2000']]) }, seen: number[] = [], task = startScreens(game) as Generator<any, unknown, unknown>;
    for (let q = task.next(); !q.done; q = task.next(answers.shift())) seen.push(q.value.id);
    return seen;
  };
  test('are three in the faithful version, and only the one about the game here (CH-03)', () => {
    expect(pages(PORT_RULES, 2, [10001, 10001, 10002])).toEqual([2006, 2007, 2000]);
    expect([0, 1, 2].map((product) => pages(APP_FIXES, product, [10002]))).toEqual([[2004], [2001], [2006]]);
  });
});

describe.skipIf(!haveData)('as in the faithful version', () => {
  test('all that is installed, in the same order', async () => {
    for (const product of [0, 2]) {
      const a = await Downloads.load(io, product), b = await PortDownloads.load(io, product);
      expect([a.petz, a.toyz, a.areas]).toEqual([b.petz, b.toyz, b.areas]);
    }
  });

  test('the dialogs of its programs', () => {
    for (const program of ['Petz_4', 'Intro_Retail']) for (const f of readdirSync(`public/data/${program}/DIALOG`)) {
      const { title, cx, cy, items } = portDialog(file(`${program}/DIALOG/${f}`));
      expect(parseDialog(file(`${program}/DIALOG/${f}`)), f).toEqual({ title, cx, cy, items });
    }
  });

  test('its menus; and Go To, less what is not here', async () => {
    const plain = (items: any[]): any[] => items.map((i) => (i.sep ? '-' : [i.text, !i.sub && i.id, !!i.disabled, i.sub ? plain(i.sub) : null]));
    const menus = file('Petz_4/MENU/120.bin'), words = (bar: any): any => JSON.parse(JSON.stringify(plain(bar)).replace(/\\t[^"]*/g, ''));
    expect(words(readMenus(menus))).toEqual(words(PortMenus.uiItems(PortMenus.parseMenu(new Uint8Array(menus)))));
    const downloads: any = await Downloads.load(io), game: any = { downloads: Object.assign(downloads, { userAreas: [] }), areas: [], scenes: new Map(), strings: new Map(), petzString: () => '', shl: { f2A8: 738, f2A0: 0 }, current: { name: 'Beach' }, find: () => null };
    PortGoTo.buildGotoMenu(game);
    PortGoTo.setGotoMenuEnableState(game);
    const isHere = ([, id]: any): boolean => ![11003, 11008, 11019, 11020, 11022, false].includes(id), places = (items: any[]): any[] => plain(items).filter((i) => i !== '-' && isHere(i));
    expect(places(goToItems(game) as any[])).toEqual(places(game.winmenu.uiItems()));
    for (const [code, id] of PortGoTo.ACCELERATORS) if (id !== 11003) expect(commandOf(String.fromCharCode(64 + code))).toBe(id);
  });

  test('the code in a profile', () => {
    let n = 7;
    const rand = (): number => (n = (n * 1103515245 + 12345) & 0x7fffffff) >> 8;
    for (let i = 0; i < 300; i++) {
      const id = [0, 5, 1_110_000_000, 1_234_567_890, 100_000_000 + i * 977][i % 5]!, before = n, theirs = PortMenus.matchStatus({ rand }, id);
      n = before;
      expect(matchStatus({ int: (below) => (rand() >> 2) % below }, id)).toBe(theirs);
    }
  });

  test('the tips at the start', () => {
    const [a, b] = [new Registry(), new Registry()], tips = new TextDecoder('latin1').decode(file('shell/petzsplash.txt'));
    for (let i = 0; i < 150; i++) expect(nextTip(a, tips, i * 7, PORT_RULES)).toBe(splashLine(b, tips, i * 7));
  });

  test('CH-03: the tips at the start say nothing about what is not here, and each comes once before any comes again', () => {
    const reg = new Registry(), file66 = new TextDecoder('latin1').decode(file('shell/petzsplash.txt')), lines = file66.split(/\r?\n/).slice(1, 67);
    const shown = Array.from({ length: 60 }, (_, i) => nextTip(reg, file66, i, { 'CH-03': true })), left = lines.filter((l) => !shown.includes(l));
    expect(new Set(shown).size).toBe(60);
    expect(left).toHaveLength(6);
    for (const word of ['Talk', 'listen', 'trick words', 'email', 'on the Web']) expect(left.join('\n')).toContain(word);
    // those about talking to the pets come where somebody can listen
    const more = Array.from({ length: 80 }, (_, i) => nextTip(new Registry({ 'Splash Screen Text Count': i }), file66, i, { 'CH-03': true }, true)), new_ = [...new Set(more)].filter((l) => !shown.includes(l));
    expect(new_).toHaveLength(4);
    for (const word of ['Talk', 'listen', 'trick words']) expect(new_.join('\n')).toContain(word);
    for (const kept of ['Use your screen saver to show off your Petz.', 'Take pictures of Petz by hitting the Space Bar.', 'Now you can include Playscene backgrounds in photos.', 'Create new Playscenes with the Playscene Editor.', 'Send your friends your created Playscenes.', 'Check out the Travel Diary in your Petz Menu.', 'Tell stories about your Petz in the Travel Diary.', 'Check out www.Petz.com!', 'Visit www.petz.com']) expect(shown.map((tip) => tip.trim())).toContain(kept);
  });
});
