// Pets of the original and of the games before it become the player's (src/sim/session/bring-pets.ts).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import '@port/petbrain.js';                            // (first: the faithful version's modules are in circles)
import * as OldPets from '@port/oldpets.js';
import * as PortFile from '@port/petfile.js';
import type { OriginalPaint } from '@/sim/files/original-file';
import { nearestColour, readFirstGame } from '@/sim/files/first-games';
import { readSecondGame, secondGameBreed } from '@/sim/files/second-game';
import { getIsRunaway } from '@/sim/files/household-files';
import { isOurs } from '@/sim/files/pet-file';
import { Need } from '@/sim/mind/words';
import { APP_FIXES } from '@/core/fixes';
import { Rng } from '@/core/random';
import { asPort, inOurNames } from '@play/port-names';
import { FileMap } from '@/platform/storage';
import { haveData } from '../helpers/port';
import { PortHousehold } from '../helpers/port-household';
import { catzIni, changed, colours, dogzIni, secondGame } from '../helpers/old-pets';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const DOGZ = 20036, CATZ = 20037, SECOND = 20038, THIRD = 20039;
type Files = Record<string, Uint8Array>;
/** What was asked and told on the way. */
interface Said { kind: string; id?: number; text?: string }

/** Chooses these files in the menu, and answers what is asked until all is done. `answers`: by the number of the dialog. */
async function bring({ ob, s }: TestSession, command: number, files: Files | null, answers: Record<number, unknown> = {}): Promise<Said[]> {
  const said: Said[] = [], usual: Record<number, unknown> = { 192: true, 171: 1207, 189: 'Player', ...answers };
  expect(s.command(command)).toBe(true);
  for (let i = 0; ob.ui; i++) {
    if (i > 200) throw new Error('it never ends');
    const { ui } = ob;
    said.push({ kind: ui.kind, ...(ui.id ? { id: ui.id } : {}), ...(ui.text ? { text: ui.text } : {}) });
    if (ui.kind === 'files') s.answer(files && Object.entries(files).map(([name, bytes]) => ({ name, bytes })));
    else if (ui.kind === 'wait') s.answer(await ui.until);
    else if (ui.kind === 'message') s.answer(true);
    else { const answer = usual[ui.id]; s.answer(Array.isArray(answer) ? answer.shift() : answer); }
  }
  return said;
}
const messages = (said: Said[]): string[] => said.filter((q) => q.kind === 'message').map((q) => q.text!);
const newFiles = () => ({ pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap() });
const petNamed = ({ ob }: TestSession, name: string): any => ob.adopted.find((e: any) => e.name === name);
const cstr = (b: Uint8Array): string => Buffer.from(b).toString('latin1').replace(/\0.*$/s, '');

/** It comes out, and lives for so many frames. */
function play(t: TestSession, name: string, frames = 200): any {
  const e = petNamed(t, name);
  t.ob.goToAreaByName('Family Room');                       // (without pets the game begins in the Adoption Center)
  t.until(() => t.s.area === 'Family Room');
  t.ob.case.pick = 0;
  t.ob.command(e.id);
  t.until(() => !!e.brain);
  t.frames(frames);
  return e.brain;
}

describe('the files of the first two games', () => {
  test('say what the faithful version reads in them, but for its bugs', () => {
    const file = secondGame('Bouledogue', true, { fields: { time_30: 11, time_saved: 900, runaway_limit: 77, flag_2c: 5, f4c: 4321 }, tricks: { 0x14: [103, 531], 0x10: [101, -1, -1, 0, 9] }, needs: [120, -4, 40, 1, 2, 3, 10, 3, 95] });
    const ours = readSecondGame(file);
    expect(ours).toMatchObject({ breed: 'Bouledogue', isDog: true, coat: 4321, needs: [100, 0, 40, 1, 2, 3, 10, 3, 100] });
    expect(secondGameBreed(ours.breed, true)).toBe('Dogz/Bulldog');
    const breeds = ['Bulldog', 'Great Dane', 'Scottie'].map((breed) => ({ breed, module: `Dogz/${breed}`, dog: 1, flags: 1, name: breed })), port: any = { qpc: () => 1, adopted: [], rng: { rand: () => 1 }, shl: asPort('shell', { playerName: 'P' }), downloads: { petz: breeds } };
    const [what, , { pod }] = OldPets.loadV2(port, 'Old', file) as any;
    expect(what).toBe('ok');
    const { f20: _, f4c, magic: _m, colors: _c, u9bc: _u, block_50, biorhythms, ...numbers } = pod;
    expect(f4c).toBe(ours.coat);
    expect(ours.numbers).toEqual(numbers);
    expect(ours.needs).toEqual(biorhythms);
    expect(ours.tricks).toEqual(block_50);
    // OB-450: the faithful version finds no Scottish Terrier
    const scottie = secondGame('Scottish Terrier', true);
    expect(OldPets.checkForValidV2Pet(port, scottie)).toBe(5);
    expect(secondGameBreed(readSecondGame(scottie).breed, true)).toBe('Dogz/Scottie');
    for (const name of ['K\xf6ter', 'terrier scozzese', 'DANOIS']) expect(secondGameBreed(name, true), name).not.toBeNull();
    expect(secondGameBreed('Siamois', false)).toBe('Catz/Siamese');
    expect(secondGameBreed('Siamois', true)).toBeNull();
    // one byte of it is wrong
    for (const at of [3, 0x400, 0x5000]) { const bad = file.slice(); bad[at]! ^= 1; expect(() => readSecondGame(bad), String(at)).toThrow(); }
    expect(() => readSecondGame(file.subarray(0, 5000))).toThrow();
  });

  test('of the first game have a pet, and its colours', () => {
    const own = Array.from({ length: 0x43 }, (_, i) => 16 + i), breeds = own.map((c, i) => (i < 5 ? c : c + 1));
    const files = new Map([['saved.lnz', colours(40, own)], ['terrier.lnz', colours(41, breeds)]]);
    const pet = readFirstGame(dogzIni('Rex'), files), port = new Map([['c:\\saved.lnz', files.get('saved.lnz')!], ['c:\\data\\terrier.lnz', files.get('terrier.lnz')!]]);
    expect(pet).toMatchObject({ name: 'Rex', years: 4, module: 'Dogz/Mutt', isDog: true });
    const theirs = inOurNames('paint', OldPets.getDogColor(port, 'c:\\', 'Terrier.lnz')!) as unknown as OriginalPaint;
    expect([...pet.paint!.painted]).toEqual([...theirs.painted]);
    expect(pet.paint!.painted.slice(0, 15)).toEqual(Uint8Array.from([0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0]));
    expect(pet.paint!.furs).toEqual(theirs.furs);
    // OB-457: the faithful version says that they are never to be seen
    expect([theirs.isThere, theirs.unseen, pet.paint!.isThere, pet.paint!.unseen]).toEqual([1, 1, 1, 0]);
    // OB-456: with the lids of its breed the faithful version compares a quarter of the balls only
    files.set('terrier.lnz', colours(40, breeds.map((c, i) => (i < 20 ? own[i]! : c))));
    port.set('c:\\data\\terrier.lnz', files.get('terrier.lnz')!);
    expect(OldPets.getDogColor(port, 'c:\\', 'Terrier.lnz')).toBeNull();
    expect(readFirstGame(dogzIni('Rex'), files).paint!.painted[30]).toBe(1);
    files.set('terrier.lnz', files.get('saved.lnz')!);
    expect(readFirstGame(dogzIni('Rex'), files).paint).toBeNull();
    // OB-455: a line without a number
    const broken = Buffer.from(colours(40, own)).toString('latin1').replace(/18\t; ball/, 'red\t; ball');
    expect(readFirstGame(dogzIni('Rex'), new Map([['saved.lnz', Uint8Array.from(Buffer.from(broken, 'latin1'))]])).paint!.painted.slice(0, 5)).toEqual(Uint8Array.from([1, 1, 0, 0, 0]));
    // a cat has all in one file
    const more = `saved Cat 256 color=${own.join(' ')}\r\nsaved Cat 256 eyelid color=30\r\n`, cat = readFirstGame(catzIni('Tom', 'Asiamese.lnz', more), new Map());
    expect(cat).toMatchObject({ name: 'Tom', years: 2, module: 'Catz/Siamese', isDog: false });
    const theirCat = OldPets.getCatColor(new Map([['c:\\tom.cat', catzIni('Tom', 'Asiamese.lnz', more)]]), 'C:\\tom.cat', 'Asiamese.lnz')!;
    expect({ ...cat.paint, unseen: 1 }).toEqual(inOurNames('paint', theirCat));
    expect(() => readFirstGame(dogzIni('Rex', 'Wolf.lnz'), new Map())).toThrow();
    expect(() => readFirstGame(dogzIni(''), new Map())).toThrow();
  });

  test('have the colours of those games as ours: cats as the faithful version, dogs without OB-454', () => {
    const all = Array.from({ length: 256 }, (_, c) => c);
    expect(all.map((c) => nearestColour(c, false))).toEqual(all.map((c) => OldPets.nearestRampColor(c, false)));
    const differ = all.filter((c) => nearestColour(c, true) !== OldPets.nearestRampColor(c, true));
    expect([differ.length > 0, Math.min(...differ), Math.max(...differ)]).toEqual([true, 22, 135]);
  });
});

describe.skipIf(!haveData)('a pet is brought', () => {
  const old: Files = {};
  beforeAll(async () => {
    const h = await PortHousehold.start(), [mimi, tom] = await h.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    await h.dress(tom, ['Bowler_Hat']);
    h.paint(mimi, 0, 5);
    old['Tom.pet'] = h.file(tom);
    await h.conceive(mimi, tom);
    old['Expecting.pet'] = h.file(mimi);
    h.deliver(mimi, 'Kit');
    old['Mimi.pet'] = h.file(mimi);
  }, 180_000);

  test('from the original: dressed, painted, with what it knows; the same one again is another', async () => {
    const t = await startSession(), items = t.s.menuBar().flatMap(({ index }) => t.s.menu(index)).filter((i) => i.text.startsWith('Import'));
    expect(items.map((i) => [i.id, !!i.disabled])).toEqual([[DOGZ, false], [CATZ, false], [SECOND, false], [THIRD, false]]);
    const said = await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! });
    expect(messages(said)).toEqual([]);
    expect(said.map((q) => q.id ?? q.kind)).toEqual([189, 'files', 192, 'wait', 'wait']);
    const tom = petNamed(t, 'Tom'), { loadinfo, petzinfo } = PortFile.readPet(old['Tom.pet']!);
    expect([tom.id, tom.loadinfo.guid, tom.module]).toEqual([loadinfo.session_id, loadinfo.guid, 'Catz/Alley_Cat']);
    expect(tom.petzinfo.genome).toEqual(petzinfo.genome);
    expect(tom.petzinfo.associations).toEqual(petzinfo.associations);
    expect(tom.petzinfo.pod.block_50).toEqual(petzinfo.pod.block_50);
    expect(tom.petzinfo.clothes).toHaveLength(1);
    expect(isOurs(t.files.pets.get('Tom.pet')!)).toBe(true);
    expect(t.ob.allPets()).toHaveLength(0);

    await bring(t, SECOND, { 'tom.PET': old['Tom.pet']!, 'Mimi.pet': old['Mimi.pet']! });
    expect(t.s.petNames).toEqual(['Tom', 'tom1', 'Mimi', 'Kit']);
    expect(new Set(t.ob.adopted.map((e: any) => e.id)).size).toBe(4);
    expect(new Set(t.ob.adopted.map((e: any) => String(e.loadinfo.guid))).size).toBe(4);
    const [mimi, kit] = ['Mimi', 'Kit'].map((name) => petNamed(t, name));
    expect(kit.petzinfo).toMatchObject({ dependent: 1 });
    expect(kit.petzinfo.ancestry.parent0.guid).toEqual(mimi.loadinfo.guid);
    expect([mimi, kit].every((e) => e.thumb)).toBe(true);
    play(t, 'Tom');
    play(t, 'Mimi');
    expect(kit.brain).not.toBeNull();
    t.s.checkpoint();
    expect((await startSession({ files: t.files })).s.petNames.sort()).toEqual(['Kit', 'Mimi', 'Tom', 'tom1']);
    expect(t.files.unreadable.size).toBe(0);
  });

  test('from Petz II: it has its variant, its needs and its tricks', async () => {
    const t = await startSession(), file = secondGame('Scottish Terrier', true, { fields: { f4c: 777, runaway_limit: 95 }, tricks: { 0x14: [103, 533, -1, -1, 60] } });
    const said = await bring(t, SECOND, { 'Mac.pet': file }, { 171: 1206 });
    expect(messages(said)).toEqual([]);
    const { petzinfo: p, module, thumb, id } = petNamed(t, 'Mac');
    expect([module, id >= 3000, !!thumb, p.female]).toEqual(['Dogz/Scottie', true, true, 0]);
    expect(p.pod).toMatchObject({ f4c: 777, runaway_limit: 95, biorhythms: [90, 50, 40, 0, 0, 0, 10, 3, 17] });
    expect([...new Int32Array(p.pod.block_50.slice(0, 20).buffer)]).toEqual([103, 533, -1, -1, 60]);
    expect([cstr(p.ancestry.name), cstr(p.ancestry.adopter)]).toEqual(['Mac', 'Player']);
    // OB-459: a pet with a number below 100 keeps all this; OB-452: its variant is seen when it was brought in the Adoption Center, too
    const b = play(t, 'Mac');
    expect(b.petzinfo.coat).toBe(777);
    // OB-453: however long the file is
    expect(messages(await bring(await startSession(), SECOND, { 'Big.pet': secondGame('Mutt', true, { behind: new Uint8Array(70_000) }) }))).toEqual([]);
  });

  test.each([['normal', 95, true], ['off', 0, false]] as const)('with the neglect it has suffered, unless that is turned off (%s)', async (neglect, expected, leaves) => {
    const t = await startSession({ files: newFiles(), neglect }), needs = Array<number>(9).fill(50);
    needs[Need.neglect] = 95;
    await bring(t, SECOND, { 'Old.pet': secondGame('Bouledogue', true, { fields: { neglect_limit: 40, runaway_limit: 90 }, needs }) });
    const e = petNamed(t, 'Old');
    expect(e.petzinfo.pod.biorhythms[Need.neglect]).toBe(expected);
    expect(getIsRunaway(e)).toBe(leaves);
  });

  test('from Dogz 1.0 and Catz 1.0, in its colours', async () => {
    const t = await startSession(), own = Array.from({ length: 0x43 }, () => 60);
    const said = await bring(t, DOGZ, { 'dogz.ini': dogzIni('Re:x'), 'SAVED.LNZ': colours(40, own) }, { 171: [0, 1207], 170: 'Rexy' });
    expect(said.filter((q) => q.id === 171)).toHaveLength(2);
    expect(messages(said)).toHaveLength(3);                     // (choose, a name with ':', and it is there)
    const rex = petNamed(t, 'Rex');
    expect(rex).toMatchObject({ module: 'Dogz/Mutt' });
    expect(rex.petzinfo.female).toBe(1);
    expect(rex.petzinfo.pod.f4c).toBe(0x3cc);                   // OB-458
    expect(rex.petzinfo.pod.biorhythms[8]).toBe(16);
    const { colors } = rex.petzinfo.pod;
    expect([colors.isThere, colors.unseen, colors.painted[0], colors.balls[0]]).toEqual([1, 0, 1, nearestColour(60, true)]);
    await bring(t, CATZ, { 'Rex.cat': catzIni('Rex', 'Apersian.lnz') }, { 170: ['', 'REX', 'Rexy'] });
    expect(t.s.petNames).toEqual(['Rex', 'Rexy']);
    const b = play(t, 'Rex');
    expect(b.pet.drawer.L.color[0]).toBe(nearestColour(60, true));
  });

  test('only when it is wanted, and when no pet is out', async () => {
    const t = await startSession();
    expect(await bring(t, THIRD, null)).toHaveLength(2);
    await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! }, { 192: null });
    await bring(t, SECOND, { 'Mac.pet': secondGame('Mutt', true) }, { 171: null });
    expect(t.s.petNames).toEqual([]);
    await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! });
    play(t, 'Tom', 10);
    expect(await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! })).toMatchObject([{ kind: 'message', text: expect.stringContaining('put away') }]);
    expect(t.s.petNames).toEqual(['Tom']);
  });

  test.each([[false], [true]])('CH-06 (%s): while only pets of the Adoption Center are about, or not', async (changed) => {
    const t = await startSession({ fixes: { ...APP_FIXES, 'CH-06': changed } }), { ob } = t;
    t.until(() => t.s.area === 'Adoption Center' && !!ob.run.adpt);
    const offered = ob.run.adpt.loadPetz(3000, true), { adpt } = ob.run, slots = () => adpt.slots.filter(Boolean);
    if (!slots().length) adpt.slots[0] = offered;
    t.until(() => !offered.behindDoor);
    const said = await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! });
    if (!changed) {
      expect(messages(said)).toEqual([expect.stringContaining('put away')]);
      expect(t.s.petNames).toEqual([]);
      return;
    }
    expect(messages(said)).toEqual([]);
    expect(t.s.petNames).toEqual(['Tom']);
    // the one on offer goes on, and can still be adopted
    expect(slots()).toContain(offered);
    t.frames(200);
    expect([offered.freed, offered.deleted]).toEqual([false, false]);
    ob.pushRequest(4);
    t.frames(1);
    t.s.answer(['Mimi', 'Player']); t.s.answer(true);
    t.until(() => t.s.area !== 'Adoption Center');
    expect(t.s.petNames).toEqual(['Tom', 'Mimi']);
    // with the player's own out it is as ever
    t.until(() => !t.s.travelling && !t.s.modal);
    expect(messages(await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! }))).toEqual([expect.stringContaining('put away')]);
  });

  test('not when it is none, or damaged, or of a breed that is not there: the player hears of each, and the others come', async () => {
    const t = await startSession(), tom = old['Tom.pet']!, broken = tom.slice();
    broken[5000]! ^= 1;
    const said = await bring(t, THIRD, { 'empty.pet': new Uint8Array(0), 'letter.pet': new TextEncoder().encode('Dear Tom'), 'half.pet': tom.subarray(0, tom.length >> 1), 'broken.pet': broken,
      'Wolf.pet': changed(tom, ({ loadinfo: li }) => { li.breed.set([87, 111, 108, 102, 0]); li.path.fill(0); }), 'Tom.pet': tom });
    expect(messages(said)).toHaveLength(5);
    for (const [i, name] of ['empty', 'letter', 'half', 'broken', 'Wolf'].entries()) expect(messages(said)[i]).toContain(`${name}.pet`);
    expect(t.s.petNames).toEqual(['Tom']);
    expect([...t.files.pets.keys()]).toEqual(['Tom.pet']);
  });

  test('with all it likes, and no file is judged by the one before it', async () => {
    // OB-12: in a set, too, the second number is kept; the faithful version loses it
    const file = changed(old['Tom.pet']!, ({ petzinfo: p }) => { p.sprite_attitudes[0].spread = 7; }), { petzinfo } = PortFile.readPet(file), t = await startSession();
    expect(petzinfo.sprite_attitudes[0].bool).toBe(1);
    expect(PortFile.asLoaded(petzinfo).sprite_attitudes[0].spread).toBe(0);
    await bring(t, THIRD, { 'Tom.pet': file });
    expect(petNamed(t, 'Tom').petzinfo.sprite_attitudes[0].spread).toBe(7);
    expect(play(t, 'Tom', 10).personality.spriteDesc[0].spread).toBe(7);
    // OB-590: with Dogz alone a cat's file is passed over, but a damaged one after it is not
    const [{ loadPetFile }, port] = await Promise.all([import('@/sim/files/household-files'), import('@port/petmodule.js')]);
    const store = new Map([['A.pet', file], ['B.pet', file.subarray(0, 100)]]), ob: any = { store, shl: asPort('shell', { product: 1 }), liType: new Uint8Array(4).fill(0xff), downloads: t.ob.downloads };
    expect(['A.pet', 'B.pet'].map((f) => (port.loadPetFile(ob, f) as unknown[])[1])).toEqual(['other', 'other']);
    expect(['A.pet', 'B.pet'].map((f) => loadPetFile(ob, f)[1])).toEqual(['other', 'bad']);
  });

  test('put right when it was changed by hand', async () => {
    const t = await startSession(), tom = old['Tom.pet']!;
    await bring(t, THIRD, { 'Tom.pet': tom });
    const file = changed(tom, ({ loadinfo: li, petzinfo: p }) => {
      li.session_id = 12;
      p.pod.biorhythms = [900, -3, 50, 0, 0, 0, 0, 0, 70];
      p.pod.time_saved = 0x7fffffff;
      p.pod.f0c = -5;
      p.associations.sprite_keys.push({ indices: [0, 99999, -4], guid: new Uint8Array(16), class: 1 });
      p.associations.values.push(5000);
      p.dependent = 1;
      p.pod.block_50.fill(0x7f, 0, 100);
      p.pod.colors.bytes_008.fill(1);
      p.pod.colors.words_244.fill(70_000);
      p.pod.colors.b0 = 1;
    });
    expect(messages(await bring(t, THIRD, { 'We<i>rd\u4e2d.pet': file }))).toEqual([]);
    // (a file's name as some computers write it, the mark behind its letter)
    await bring(t, THIRD, { 'S\u030ckoda\u200b.pet': tom });
    expect(t.s.petNames).toContain('\u0160koda');
    const e = petNamed(t, 'Weird\u4e2d');
    expect(e.id).toBeGreaterThanOrEqual(3000);
    expect(e.id).not.toBe(petNamed(t, 'Tom').id);
    expect(e.petzinfo).toMatchObject({ dependent: 0 });
    expect(e.petzinfo.pod.biorhythms).toEqual([100, 0, 50, 0, 0, 0, 0, 0, 70]);
    expect(play(t, 'Weird\u4e2d', 600)).toBeTruthy();
  });

  test('or refused, whatever was changed in it, and those that are there never notice', async () => {
    // (some 700 such files were tried when this was written: none stopped the game)
    const t = await startSession(), chance = new Rng(5), odd = [0, -1, 255, 65_536, 0x7fffffff, -0x80000000];
    await bring(t, THIRD, { 'Tom.pet': old['Tom.pet']! });
    const before = t.files.pets.get('Tom.pet')!, one = <T>(of: readonly T[]): T => of[chance.int(of.length)]!;
    const numbers = (o: any): [any, string][] => (o && typeof o === 'object' && !(o instanceof Uint8Array) ? Object.entries(o).flatMap(([k, v]): [any, string][] => (typeof v === 'number' ? [[o, k]] : numbers(v))) : []);
    let came = 0;
    for (let n = 0; n < 24; n++) {
      const file = n % 4 === 3 ? secondGame('Mutt', true, { fields: { f4c: one(odd), time_saved: one(odd), runaway_limit: one(odd) }, needs: Array.from({ length: 9 }, () => one(odd)), tricks: { 0x14: [one(odd), one(odd), one(odd)] } })
        : changed(one([old['Mimi.pet']!, old['Expecting.pet']!]), ({ petzinfo: p }) => {
          for (let i = 0; i < 5; i++) { const [o, k] = one(numbers(p)); o[k] = one(odd); }
          const lnz = Buffer.from(p.lnz.linez_1e274).toString('latin1').split('\n');
          if (n % 4 === 1) for (let i = 0; i < 3; i++) lnz[chance.int(lnz.length)] = one(['9999 9999 9999', '-1', 'x', '[Ballz Info]', '0 0 0 0 0 0 0 0 0']);
          p.lnz.linez_1e274 = Uint8Array.from(Buffer.from(lnz.join('\n'), 'latin1'));
        });
      await bring(t, THIRD, { 'New.pet': file });
      const e = petNamed(t, 'New');
      expect(t.files.pets.get('Tom.pet')).toBe(before);
      expect(t.ob.allPets(), String(n)).toHaveLength(0);
      if (!e) continue;
      came++;
      const { biorhythms, runaway_limit: leaves } = e.petzinfo.pod;
      expect(leaves).toBeGreaterThan(0);
      if (biorhythms[7] < leaves) play(t, 'New', 60);         // (else it has had enough, and leaves)
      for (const b of t.ob.allPets()) b.setShouldIBeDeleted();
      t.until(() => t.ob.allPets().length === 0);
      t.ob.adopted.length = 1;
      for (const name of t.files.pets.keys()) if (name !== 'Tom.pet') t.files.pets.delete(name);
      t.files.pets.set('Tom.pet', before);
    }
    expect(came).toBeGreaterThan(10);
  }, 200_000);
});
