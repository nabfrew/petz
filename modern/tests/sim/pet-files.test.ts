// Our own pet files, and those of the faithful version that become ours.
import { beforeAll, describe, expect, test } from 'vitest';
import * as PortFile from '@port/petfile.js';
import { convertOlderPets } from '@/engine/older-pets';
import { FileMap } from '@/platform/storage';
import { BreedLibrary } from '@/sim/family/breed-library';
import { descriptionsOf, isMixed, type PetLooks } from '@/sim/family/pet-looks';
import { base64, packBits, unbase64, unpackBits } from '@/sim/files/bytes';
import { clothesIn } from '@/sim/files/household-files';
import { converted, readOriginal } from '@/sim/files/from-original';
import * as Original from '@/sim/files/original-file';
import { isOurs, readPetFile, writePetFile, type PetFile } from '@/sim/files/pet-file';
import { FileIndex, readDescription } from '@/sim/looks/description';
import { BREEDS } from '@/sim/looks/breeds';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { asWritten, writeLooks } from '@/sim/looks/write-looks';
import { pixelsOf } from '@/sim/draw/portrait';
import { PetzInfo, personalityFromSaved, petzinfoFromSaved, toPetzinfo } from '@/sim/pet/pet-record';
import { dataFile } from '../helpers/files';
import { recordInOurNames } from '../helpers/port-records';
import { haveData } from '../helpers/port';
import { PortHousehold } from '../helpers/port-household';

const io = { fetchBuf: async (p: string) => dataFile(p), fetchJson: async (p: string) => JSON.parse(new TextDecoder().decode(dataFile(p))) };
const text = (b: Uint8Array | Uint16Array): string => Buffer.from(b).toString('latin1').replace(/\0.*$/s, '');
const says = (file: Uint8Array): any => JSON.parse(new TextDecoder().decode(file));
const file = (j: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(j));

test('runs of pixels come out as they went in', () => {
  for (const n of [0, 1, 2, 127, 128, 129, 130, 131, 1000]) for (const kind of [() => 7, (i: number) => i & 0xff, (i: number) => (i % 140 < 131 ? 3 : i & 0xff), (i: number) => i >> 1 & 0xff]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => kind(i));
    expect(unpackBits(unbase64(base64(packBits(bytes))))).toEqual(bytes);
  }
});

describe.skipIf(!haveData)('a pet saved by the faithful version', () => {
  /** A new library each time: it knows only what the files tell it. */
  const library = (): Promise<BreedLibrary> => BreedLibrary.load(io);
  const old: Record<string, Uint8Array> = {};
  let pal: any, known: BreedLibrary;

  beforeAll(async () => {
    const h = await PortHousehold.start();
    pal = h.pal;
    known = await library();
    Object.assign(old, await h.everyKind());
  }, 180_000);

  const each = (): [string, Uint8Array][] => Object.entries(old);
  const [grownFile, youngFile] = [0, 1];
  /** Ball by ball what the text of a description says. */
  const body = (description: string): Looks => new Looks(readDescription('X.lnz', new Variants(1), new FileIndex({}), () => description)).load();
  const parts = (l: Looks): unknown => ({ color: l.color, group: l.group, base: l.baseColor, texture: l.ballTexture, omit: l.omit, spots: l.paintBallz, added: l.addBalls, scales: l.defaultScales, sizes: (l as any).sizeOverride, lines: (l as any).lines });
  const textsOf = (looks: PetLooks, module: string, lib: BreedLibrary): string[] => descriptionsOf(looks, lib) ?? lib.own({ module, number: looks.number })!.map(writeLooks);
  const moduleOf = (breed: Uint8Array): string => Object.keys(BREEDS).find((m) => m.split('/')[1]!.replaceAll('_', ' ') === text(breed))!;

  test('is one of each kind', () => {
    expect(each()).toHaveLength(9);
    for (const [name, bytes] of each()) {
      expect(isOurs(bytes), name).toBe(false);
      const pet = PortFile.readPet(bytes), ours = readOriginal(bytes, known);
      expect(isMixed(ours.petzinfo.looks), name).toBe(/mixed|second/.test(name));
      expect(!!pet.petzinfo.pregnancy, name).toBe(/expecting/.test(name));
      expect(!!pet.petzinfo.dependent_pet, name).toBe(/mother/.test(name));
      expect(ours.petzinfo.clothes.length, name).toBe(name === 'dressed' ? 2 : /second/.test(name) ? 1 : 0);
      expect(ours.petzinfo.pod.colors.painted.some(Boolean), name).toBe(/paint|expecting|mother/.test(name) && !/^mixed/.test(name));
    }
  });

  test('is read as the faithful version reads it', () => {
    for (const [name, bytes] of each()) {
      const { petzinfo, loadinfo, thumbs } = PortFile.readPet(bytes), ours = Original.readPet(bytes);
      expect(ours, name).toEqual({ loadinfo, petzinfo: recordInOurNames(petzinfo), thumbs });
      expect([Original.loadinfoChecksum(ours.loadinfo), Original.petzinfoChecksum(ours.petzinfo!)], name).toEqual([PortFile.loadinfoChecksum(loadinfo), PortFile.petzinfoChecksum(petzinfo)]);
    }
  });

  test('looks the same afterwards, ball by ball, and so do its unborn and its baby', async () => {
    let compared = 0;
    for (const [name, bytes] of each()) {
      const lib = await library(), before = PortFile.readPet(bytes), after = readPetFile(converted(bytes, known, pal), lib, pal);
      const same = (was: any, looks: PetLooks, breed: Uint8Array): void => {
        const now = textsOf(looks, moduleOf(breed), lib);
        for (const [i, description] of [was.linez_1e274, was.linez_3c4e8].map(text).entries()) {
          compared++;
          expect(parts(body(now[i]!)), `${name}, ${i === grownFile ? 'grown' : i === youngFile ? 'young' : ''}`).toEqual(parts(body(description)));
        }
      };
      const { petzinfo: was } = before, { petzinfo: is } = after;
      same(was.lnz, is.looks, was.ancestry.breed);
      if (was.pregnancy) same(was.pregnancy.lnz, is.pregnancy!.looks, was.pregnancy.ancestry.breed);
      if (was.dependent_pet) same(was.dependent_pet.lnz, is.dependent_pet!.looks, was.dependent_pet.ancestry.breed);
    }
    expect(compared).toBe(26);
  });

  test('of each breed looks when it comes back as the text in the faithful version\'s file says, dots at the whiskers and all', async () => {
    // (what its breed wears is not what it wears, and `markings` is for its children: that is asked of the breed)
    const lib = await library(), shown = ({ c: _c, addClothing: _a, flatClothing: _f, fur, ...looks }: Looks): unknown => ({ ...looks, fur: fur && { ...fur, markings: null } });
    for (const module of Object.keys(BREEDS)) for (const number of [5, 77]) for (const own of lib.own({ module, number })!) {
      const text = writeLooks(own);
      expect(shown(asWritten(own)), `${module} ${number}`).toEqual(shown(body(text)));
    }
  });

  test('has everything else afterwards that it had', () => {
    for (const [name, bytes] of each()) {
      const before = readOriginal(bytes, known), after = readPetFile(converted(bytes, known, pal), known, pal);
      // (left out on purpose: where the portrait was in the original's memory, the sums, and colours of what is not painted)
      const rest = ({ loadinfo, petzinfo }: PetFile): unknown => {
        const plain = ({ pod: { colors, ...pod }, thumb_ptr, dependent_pet, ...p }: any): unknown => ({ ...p, pod, paint: Array.from(colors.painted as Uint8Array).flatMap((is, i) => (is ? [[i, colors.balls[i]]] : [])), baby: dependent_pet && plain(dependent_pet) });
        // (behind a name there can be the end of a longer one)
        return { loadinfo: { ...loadinfo, name: text(loadinfo.name), breed: text(loadinfo.breed), path: text(loadinfo.path), version: 0, loadinfo_checksum: 0, petzinfo_checksum: 0 }, petzinfo: plain(petzinfo) };
      };
      const [a, b] = [rest(before), rest(after)] as any[];
      expect(Buffer.from(b.loadinfo.pad306)).toEqual(Buffer.from(a.loadinfo.pad306));
      expect(b, name).toEqual(a);
      expect(after.thumbs.map(pixelsOf), name).toEqual(before.thumbs.map(pixelsOf));
    }
  });

  test('comes out of our form as it went in', async () => {
    for (const [name, bytes] of each()) {
      const ours = converted(bytes, known, pal), again = writePetFile(readPetFile(ours, await library(), pal), await library(), pal);
      expect(new TextDecoder().decode(again), name).toBe(new TextDecoder().decode(ours));
      expect(clothesIn(ours), name).toEqual(clothesIn(bytes));
    }
  });

  // The names in a file are for good: a pet saved by any version of the game has to load in any other. So they are spelt out here.
  test('has each number in the file under the name it had in the first version, whatever the game calls it', () => {
    const j = says(converted(old.purebred!, known, pal)), pet: any = j.pet ?? j;
    const named = { slights: 1001, sulksAt: 1002, leavesAt: 1003, lastOut: 1004, savedAt: 1005 };
    const numbered = { flag_04: 2001, f0c: 2002, f10: 2003, f14: 2004, f18: 2005, f24: 2006, flag_2c: 2007, time_30: 2008, time_34: 2009, time_38: 2010, time_3c: 2011, time_40: 2012,
      number: 2013, registered: 2014, matchNumber: 2015, stamp: 2016, time_5bbc0: 2017, time_5bbc4: 2018, b5bbc8: 2019 };
    expect(Object.keys(pet)).toEqual(expect.arrayContaining(Object.keys(named).filter((name) => name !== 'savedAt')));
    Object.assign(pet, named, { female: true });
    Object.assign(pet.original, numbered);
    const read = readPetFile(file(j), known, pal), playing = new PetzInfo(), saved: any = read.petzinfo;
    petzinfoFromSaved(playing, saved);
    expect(playing).toMatchObject({ slights: 1001, sulksAt: 1002, leavesAt: 1003, aloneSince: 1004, savedAt: 1005, newDay: 2001, unplayedStep: 2002, unfedStep: 2003, scoldedStep: 2004, playedStep: 2005, unfedBelow: 2006,
      f2C: 2007, lastPlayed: 2008, unplayedAt: 2009, lastFed: 2010, unfedAt: 2011, lastStrike: 2012, coat: 2013, registration: 2014, matchmakerNumber: 2015, stamp: 2016, loveGrewAt: 2017, loveShrankAt: 2018, f5BBC8: 2019, female: 1 });
    const again = toPetzinfo({ petzinfo: playing, personality: personalityFromSaved(saved), bio: saved.pod.biorhythms.map((val: number) => ({ val })) });
    const written = says(writePetFile({ ...read, petzinfo: again }, known, pal)), its = written.pet ?? written;
    expect(its).toMatchObject({ ...named, female: true });
    expect(its.original).toMatchObject(numbered);
  });

  test('takes little room', () => {
    const sizes = Object.fromEntries(each().map(([name, bytes]) => { const ours = converted(bytes, known, pal); return [name, [bytes.length, ours.length] as const]; }));
    for (const [name, [was, is]] of Object.entries(sizes)) expect(is, name).toBeLessThan(was! * (/^(purebred|painted|dressed)$/.test(name) ? 0.3 : 0.7));
  });

  describe('when a session starts', () => {
    const folders = (files: Record<string, Uint8Array>) => { const pets = new FileMap(Object.entries(files)), older = new FileMap(); pets.takeChanges(); return { pets, older }; };
    test('is converted, once, and its old file kept', () => {
      const { pets, older } = folders({ 'Mimi.pet': old.purebred! });
      expect([...convertOlderPets({ pets, older }, known, pal)]).toEqual([]);
      expect(isOurs(pets.get('Mimi.pet')!)).toBe(true);
      expect([...older]).toEqual([['Mimi.pet', old.purebred]]);
      expect([pets.dirty, older.dirty]).toEqual([true, true]);
      pets.takeChanges(); older.takeChanges();
      convertOlderPets({ pets, older }, known, pal);
      expect([pets.dirty, older.dirty]).toEqual([false, false]);
    });
    test('and damaged, stays what it is and is named', () => {
      const broken = old.mixed!.slice(), short = old.purebred!.slice(0, 5000);
      broken[9000]! ^= 1;
      const { pets, older } = folders({ 'A.pet': broken, 'B.pet': short, 'C.pet': new Uint8Array(3), 'D.pet': old.dressed! });
      expect([...convertOlderPets({ pets, older }, known, pal)]).toEqual(['A.pet', 'B.pet', 'C.pet']);
      expect([pets.get('A.pet'), pets.get('B.pet')]).toEqual([broken, short]);
      expect([...older.keys()]).toEqual(['D.pet']);
    });
  });

  test('of ours that is damaged or newer is refused', () => {
    const good = says(converted(old['mixed mother']!, known, pal));
    const read = (j: unknown) => (): unknown => readPetFile(file(j), known, pal);
    expect(read(good)).not.toThrow();
    expect(read({ ...good, 'petz-modern': 2 })).toThrow('newer');
    expect(read({ ...good, ancestors: [] })).toThrow();
    expect(read({ ...good, needs: {} })).toThrow();
    expect(() => readPetFile(file(good).slice(0, 4000), known, pal)).toThrow();
  });
});
