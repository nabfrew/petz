// "Copy Petz": a pet of ours as a file of the original's (src/sim/files/to-original.ts), read by the faithful version's reader and by ours.
// `PETZ_COPIES=<folder>` writes the files there, for ../tools/original_loads.py, which gives them to the original's own code.
import { writeFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import * as PortFile from '@port/petfile.js';
import { paintFur } from '@/sim/draw/paint';
import { pixelsOf } from '@/sim/draw/portrait';
import { BreedLibrary } from '@/sim/family/breed-library';
import { ANCESTOR_GENES, Look } from '@/sim/family/looks-genes';
import { bodyOf, breedsOf, descriptionsOf, recipesOf, type PetLooks } from '@/sim/family/pet-looks';
import { text } from '@/sim/files/bytes';
import { converted, readOriginal } from '@/sim/files/from-original';
import { labelOf, moduleOfBreed, moduleOfLabel, readPetFile, type PetFile, type PetRecord } from '@/sim/files/pet-file';
import { copyForOriginal } from '@/sim/files/to-original';
import { BREEDS } from '@/sim/looks/breeds';
import { FileIndex, readDescription } from '@/sim/looks/description';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { asWritten, writeLooks } from '@/sim/looks/write-looks';
import { Part } from '@/sim/mind/genes';
import { Need } from '@/sim/mind/words';
import { adoptTwo } from '../helpers/adopting';
import { dressForTest } from '../helpers/clothes';
import { dataFile } from '../helpers/files';
import { haveData } from '../helpers/port';
import { PortHousehold } from '../helpers/port-household';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const COPY = 25000, IMPORT = 20039, PETZ_MENU = 2, OUT = process.env.PETZ_COPIES;
const io = { fetchBuf: async (p: string) => dataFile(p), fetchJson: async (p: string) => JSON.parse(new TextDecoder().decode(dataFile(p))) };
const keepCopy = (kind: string, bytes: Uint8Array): void => { if (OUT) writeFileSync(`${OUT}/${kind.replace(/\W+/g, '_')}.pet`, bytes); };

/** All that is known of a pet, its looks as the two descriptions that it is drawn from. */
function known({ loadinfo, petzinfo, thumbs }: PetFile, library: BreedLibrary): unknown {
  const looks = (its: PetLooks, module: string | null): unknown => ({ number: its.number, texts: descriptionsOf(its, library) ?? library.own({ module: module!, number: its.number })!.map(writeLooks), breeds: breedsOf(its) });
  const record = ({ looks: its, pod: { colors, ...pod }, thumb_ptr: _, pregnancy: litter, dependent_pet: baby, ...p }: PetRecord, module: string | null): unknown => ({
    ...p, pod, looks: looks(its, module), paint: [...colors.painted].flatMap((is, ball) => (is ? [[ball, colors.balls[ball]]] : [])),
    litter: litter && { ...litter, looks: looks(litter.looks, moduleOfBreed(text(litter.ancestry.breed))) }, baby: baby && record(baby, moduleOfBreed(text(baby.ancestry.breed))) });
  const { loadinfo_checksum: _a, petzinfo_checksum: _b, ...who } = loadinfo;
  return { who, pet: record(petzinfo, moduleOfLabel(loadinfo)), portraits: thumbs.map(pixelsOf) };
}

describe.skipIf(!haveData)('a copy for the original', () => {
  let library: BreedLibrary, pal: any, old: Record<string, Uint8Array>;
  beforeAll(async () => {
    library = await BreedLibrary.load(io);
    const h = await PortHousehold.start();
    pal = h.pal;
    old = await h.everyKind();
  }, 180_000);
  const ours = (kind: string): PetFile => readPetFile(converted(old[kind]!, library, pal), library, pal);

  test('of a pet that came from an original file and has not been played with is that file, byte for byte, but for two things', () => {
    /** 1: behind a name in the head there can be the end of a longer one. 2: what colour each ball had that is not painted. Neither is ever looked at. */
    const without = (pet: any): any => {
      const { loadinfo: li } = pet, head = (b: Uint8Array): Uint8Array => { const end = b.indexOf(0); return b.map((v, i) => (i < end ? v : 0)); };
      for (const field of ['name', 'breed', 'path']) li[field] = head(li[field]);
      for (let p = pet.petzinfo; p; p = p.dependent_pet) {
        const { colors } = p.pod, isPainted = colors.bytes_008.some(Boolean);
        colors.words_244 = colors.words_244.map((c: number, ball: number) => (colors.bytes_008[ball] ? c : 0));
        if (!isPainted) Object.assign(colors, { b0: 0, u4: 0, words_208: new Array(15).fill(0) });
      }
      return pet;
    };
    expect(Object.keys(old)).toHaveLength(9);
    for (const [kind, was] of Object.entries(old)) {
      const pet = PortFile.readPet(was), name = text(pet.loadinfo.name), { file, bytes } = copyForOriginal(ours(kind), name, library, pal);
      expect(file, kind).toBe(`${name}.pet`);
      expect(bytes.length, kind).toBe(was.length);
      expect(Buffer.compare(bytes, PortFile.writePet(PortFile.seal(without(pet)))), kind).toBe(0);
      keepCopy(`port ${kind}`, bytes);
    }
  });

  test('comes back as the same pet', () => {
    for (const kind of Object.keys(old)) {
      const pet = ours(kind), { bytes } = copyForOriginal(pet, text(pet.loadinfo.name), library, pal);
      expect(known(readOriginal(bytes, library), library), kind).toEqual(known(pet, library));
    }
  });

  test('of a purebred of any breed has its looks, and is known again as one', () => {
    for (const module of Object.keys(BREEDS)) for (const number of [5, 4711]) {
      const pet = ours('purebred'), { loadinfo, petzinfo: p } = pet, { breed, path, load_type } = labelOf(module);
      Object.assign(loadinfo, { breed, path, load_type });
      Object.assign(p, { looks: { number } });
      p.pod.f4c = number;
      for (const set of [p.genome.a, p.genome.b]) for (const gene of [Look.whole, ...ANCESTOR_GENES]) Object.assign(set[Part.looks]![gene]!, { value: BREEDS[module]!.id, spread: number });
      const { bytes } = copyForOriginal(pet, 'Mimi', library, pal), { lnz } = PortFile.readPet(bytes).petzinfo;
      expect([lnz.linez_1e274, lnz.linez_3c4e8].map((t: Uint8Array) => t.length > 1000), module).toEqual([true, true]);
      expect(readOriginal(bytes, library).petzinfo.looks, `${module} ${number}`).toEqual({ number });
    }
  });

  test.each([
    ['Mimi', 'Mimi', 'Mimi'], ['Zo\xe9', 'Zo\xe9', 'Zo\xe9'], ['Zoe\u0301', 'Zo\xe9', 'Zo\xe9'], ['\u0160koda', '\u0160koda', '\x8akoda'], ['\u0141\xf3d\u017a', 'L\xf3dz', 'L\xf3dz'], ['A\u011fr\u0131', 'Agri', 'Agri'],
    ['Tom \u{1f431}', 'Tom', 'Tom'], ['\u30df\u30b1', 'Calico', 'Calico'], ['a/b: "c"?', 'ab c', 'ab c'], ['x'.repeat(300), 'x'.repeat(100), 'x'.repeat(100)],
  ])('has a name that the original can have: %s', (name, shown, written) => {
    const { file, bytes } = copyForOriginal(ours('purebred'), name, library, pal), pet = PortFile.readPet(bytes);
    expect(file).toBe(`${shown}.pet`);
    expect([pet.loadinfo.name, pet.petzinfo.ancestry.name].map(text)).toEqual([written, written]);
    expect(PortFile.checkChecksums(pet)).toEqual([true, true]);
  });

  test('has what the original wants to see before it takes a file: portraits, and nothing that it would forget while it reads', () => {
    const pet = ours('mother');
    pet.thumbs = [];
    // OB-12: of a set the second number
    Object.assign(pet.petzinfo.sprite_attitudes[0]!, { bool: 1, spread: 7 });
    Object.assign(pet.petzinfo.dependent_pet!.goal_attitudes[0]!, { bool: 1, spread: 7 });
    pet.petzinfo.ancestry.flags |= 0x80;
    const { bytes } = copyForOriginal(pet, 'Mimi', library, pal), { petzinfo, thumbs, trailing, loadinfo } = PortFile.readPet(bytes);
    expect(thumbs.map((t: Uint8Array) => { const { w, h } = pixelsOf(t); return [w, h]; })).toEqual([[108, 80], [108, 80]]);
    expect(trailing).toHaveLength(0);
    expect(PortFile.petzinfoChecksum(PortFile.asLoaded(petzinfo))).toBe(loadinfo.petzinfo_checksum);
  });
});

/** Chooses it in the menu -> the file, and what the game says. */
async function copy({ s, ob }: TestSession, name: string): Promise<{ file: string | null; bytes: Uint8Array; said: any }> {
  expect(s.command(COPY + s.petNames.indexOf(name))).toBe(true);
  let ui: any = await s.ui;
  const its = ui.kind === 'save' ? { file: ui.name, bytes: ui.bytes } : { file: null, bytes: new Uint8Array() };
  if (its.file) { s.answer(true); ui = await s.ui; }
  s.answer(true);
  expect([s.ui, ob.shl.dialogsOpen]).toEqual([null, 0]);
  return { ...its, said: ui };
}
async function bring({ s, ob }: TestSession, files: Record<string, Uint8Array>): Promise<string[]> {
  const told: string[] = [];
  expect(s.command(IMPORT)).toBe(true);
  while (ob.ui) {
    const { ui } = ob;
    if (ui.kind === 'message') told.push(ui.text);
    s.answer(ui.kind === 'files' ? Object.entries(files).map(([name, bytes]) => ({ name, bytes })) : ui.kind === 'wait' ? await ui.until : ui.id === 189 ? 'Player' : true);
  }
  return told;
}

describe.skipIf(!haveData)('Copy Petz', () => {
  test('gives the player a file of any pet that is at home, which another household can take in; the pet stays', async () => {
    const t = await startSession(), { s, ob } = t, [mimi, tom] = await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    const [{ mate }, { deliver }, { loadGarment }] = await Promise.all([import('@/sim/pet/breeding'), import('@/sim/family/birth'), import('@/sim/clothes/wardrobe')]);
    const settle = async (): Promise<void> => { for (let i = 0; i < 100; i++) await new Promise((r) => setTimeout(r, 5)); };
    t.until(() => !s.modal && !s.travelling);
    const items = (): any[] => s.menu(PETZ_MENU).find((i) => i.text.startsWith('Copy Petz'))!.sub!;
    expect(items().map((i) => [i.id, i.text, !!i.disabled])).toEqual([[COPY, 'Mimi the Calico', true], [COPY + 1, 'Tom the Siamese', true]]);

    // what they are like by then: they have been about for a while, one is dressed and painted, and she expects a litter
    t.frames(600);
    for (const [i, b] of [mimi, tom].entries()) { b.petzinfo.female = i === 0 ? 1 : 0; b.bio[Need.age].setVal(100); }
    for (const name of ['Bowler_Hat', 'Argyle_Sweater']) await loadGarment(ob.io, name);
    dressForTest(tom.pet, ['Bowler_Hat', 'Argyle_Sweater']);
    paintFur(tom.pet.drawer, 0, 5);
    const copies: Record<string, [Uint8Array, Uint8Array]> = {}, take = async (kind: string, name: string): Promise<void> => {
      s.checkpoint();
      const kept = t.files.pets.get(`${name}.pet`)!, { file, bytes, said } = await copy(t, name);
      expect(file).toBe(`${name}.pet`);
      expect(said).toMatchObject({ kind: 'message', title: 'Copy Adopted Petz', text: expect.stringMatching(/successfully copied your Petz.*Catz 4/s) });
      expect(t.files.pets.get(`${name}.pet`)).toBe(kept);
      copies[kind] = [kept, bytes];
      keepCopy(`ours ${kind}`, bytes);
    };
    await take('dressed and painted', 'Tom');
    expect(mate(mimi, tom)).toBe(true);
    await settle();
    await take('expecting', 'Mimi');
    deliver(ob as never, mimi as never);
    s.frame();
    s.answer(['Kit', 'Player']);
    await take('with her baby', 'Mimi');
    // the baby is in its mother's file; grown up it has its own
    expect(items().map((i) => i.text)).toHaveLength(3);
    const kit = ob.adopted.find((e: any) => e.name === 'Kit').brain;
    Object.assign(kit.petzinfo, { dependent: 0 });
    kit.bio[Need.age].setVal(100);
    kit.motherId = mimi.babyId = -1;
    mimi.petzinfo.baby = null;
    await take('mixed', 'Kit');

    const library: BreedLibrary = ob.geneticsLib;
    for (const [kind, [kept, bytes]] of Object.entries(copies)) {
      const before = readPetFile(kept, library, ob.pal), after = readOriginal(bytes, library);
      expect(PortFile.checkChecksums(PortFile.readPet(bytes)), kind).toEqual([true, true]);
      expect(known(after, library), kind).toEqual(known(before, library));
    }
    // (nothing of how a mixed one was put together, but all that came of it)
    const mixed = readPetFile(copies.mixed![0], library, ob.pal).petzinfo.looks, there = readOriginal(copies.mixed![1], library).petzinfo.looks;
    expect(mixed.made!.marks.length).toBeGreaterThan(0);
    expect(there.described).toMatchObject({ grown: descriptionsOf(mixed, library)![0], young: descriptionsOf(mixed, library)![1] });
    // ball by ball, as the pet is drawn (not its looks: what its breed wears, what its children can get from its coat, and the list of free colours, which is made when a description is read)
    const { linez_1e274, linez_3c4e8 } = PortFile.readPet(copies.mixed![1]).petzinfo.lnz;
    const shown = ({ c: _c, addClothing: _a, flatClothing: _f, unusedColorAreas: _u, fur, ...looks }: Looks): unknown => ({ ...looks, fur: fur && { ...fur, markings: null } });
    for (const [i, recipe] of recipesOf(mixed.made!, library).entries()) {
      const description = text([linez_1e274, linez_3c4e8][i]!), is = new Looks(readDescription('X.lnz', new Variants(1), new FileIndex({}), () => description)).load();
      expect(is.color.length).toBeGreaterThan(60);
      expect(shown(is)).toEqual(shown(asWritten(bodyOf(recipe, library))));
    }

    const other = await startSession();
    expect(await bring(other, { 'Tom.pet': copies['dressed and painted']![1], 'Mimi.pet': copies['with her baby']![1] })).toEqual([]);
    expect(other.s.petNames).toEqual(['Tom', 'Mimi', 'Kit']);
    // a copy of the copy, not played with, is the copy, but for when it was last at home: that is when it was taken in
    const timeless = (bytes: Uint8Array): Uint8Array => { const pet = PortFile.readPet(bytes); Object.assign(pet.petzinfo.pod, { time_30: 0, time_3c: 0, time_44: 0, time_saved: 0 }); return PortFile.writePet(PortFile.seal(pet)); };
    expect(Buffer.compare(timeless((await copy(other, 'Tom')).bytes), timeless(copies['dressed and painted']![1]))).toBe(0);
  }, 240_000);

  test('says so when there is no file, or none that can be used', async () => {
    const t = await startSession();
    await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    t.until(() => !t.s.modal && !t.s.travelling);
    t.s.checkpoint();
    t.files.pets.set('Tom.pet', t.files.pets.get('Tom.pet')!.slice(0, 900));
    t.files.pets.delete('Mimi.pet');
    for (const name of ['Mimi', 'Tom']) {
      const { file, said } = await copy(t, name);
      expect(file).toBeNull();
      expect(said).toMatchObject({ title: 'Error Copying Petz', text: expect.stringContaining(`The Petz named ${name} was not copied`) });
    }
  }, 120_000);
});
