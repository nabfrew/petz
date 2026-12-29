// Births against the faithful version's: from the same parents and the same random numbers, the same child to the last letter.
import { beforeAll, describe, expect, test } from 'vitest';
import '@port/petbrain.js';
import * as Port from '@port/genetics.js';
import * as PortMix from '@port/xsex.js';
import * as PortBreeding from '@port/breeding.js';
import { Downloads } from '@port/shell.js';
import { makePersonality as portPersonality } from '@port/personality.js';
import { inOurNames } from '@play/port-names';
import { PORT_RULES, type Fixes } from '@/core/fixes';
import type { Draws } from '@/sim/context';
import { BreedLibrary } from '@/sim/family/breed-library';
import { childOf, looksOf, mixNumbers } from '@/sim/family/heredity';
import { coloursOf } from '@/sim/family/coat';
import { EYE_COLOURS, Look, setLooksGenes } from '@/sim/family/looks-genes';
import { bodyOf, byChance, chooseMarks, descriptionsOf, markableOf, recipesOf } from '@/sim/family/pet-looks';
import { BREEDS, looksFile } from '@/sim/looks/breeds';
import { FileIndex, readDescription } from '@/sim/looks/description';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { sixDigits, writeLooks } from '@/sim/looks/write-looks';
import { newGenome } from '@/sim/mind/breeds';
import { Genome, type Allele } from '@/sim/mind/genes';
import { TRICK_TABLES } from '@/sim/pet/breedinit';
import { PetzInfo } from '@/sim/pet/pet-record';
import { initNewPetSprite } from '@/sim/pet/petinit';
import { dataFile } from '../helpers/files';
import { Dice, oneStream } from '../helpers/mind';
import { FOR_RELEASE, haveData } from '../helpers/port';

type Entry = { id: number; module: string; breed: string; dog: number };
let entries: Entry[], ours: BreedLibrary, theirs: any;

const chanceOf = (dice: Dice): Draws => oneStream(dice).named();
const io = { fetchBuf: async (p: string) => dataFile(p), fetchJson: async (p: string) => JSON.parse(new TextDecoder().decode(dataFile(p))) };
const genes = (g: { a: Allele[][]; b: Allele[][] }): unknown => [g.a, g.b].map((set) => set.map((part) => part.map(({ value, spread, weight, b10, b11, kind }) => [value, spread, weight, b10, b11, kind])));

describe.skipIf(!haveData)('like the faithful version', () => {
  beforeAll(async () => {
    entries = (await Downloads.load(io, 2)).petz;
    [ours, theirs] = await Promise.all([BreedLibrary.load(io), Port.GeneticsLib.create(io)]);
  }, 60_000);

  /** A purebred pet's genes, by ours and by the faithful version's modules. */
  const purebred = (entry: Entry, seed: number): [Genome, any] => {
    const isDog = !!entry.dog, number = 1 + (seed * 7919) % 32767, mine = new Dice(seed), its = new Dice(seed), file = Port.breedLooksLnz(entry.module);
    const a = newGenome(entry.module, isDog, chanceOf(mine), (genome) =>
      setLooksGenes(genome, entry.id, number, ours.looks(ours.forGenes(looksFile(entry.module)!), number), ours.palette, chanceOf(mine)));
    const b = portPersonality(entry.module, isDog, null, null, its, null, { classid: entry.id, seed: number, L: theirs.load(file, number), pal: theirs.pal }).genome;
    return [a, b];
  };

  /** A child by both. */
  const child = (mother: [Genome, any], father: [Genome, any], seed: number): { genes: [Genome, any]; texts: [string[], string[]]; breeds: [number[], number[]] } => {
    const mine = new Dice(seed), its = new Dice(seed);
    const a = childOf(mother[0], father[0], chanceOf(mine), new Genome()), b = PortBreeding.makeZygote(its, father[1], mother[1]);
    expect(genes(a)).toEqual(genes(b));
    const number = mine.int(0x2000) + 1, u = (its.rand() >> 2) + 1;
    // (numbers that the faithful version draws for nothing: port/breeding.ts)
    const ids = [b.a, b.b].flatMap((set: Allele[][]) => [...Port.ANC_TRAITS].filter((t) => t > 1).map((t) => set[2]![t as number]!.center()));
    for (let i = ids.filter((id, k) => k === 0 || id !== ids[0]).length; i > 0; i--) mine.int(1);
    const mixed = looksOf(a, number, entries, ours, chanceOf(mine), PORT_RULES)!;
    const made = Port.lnzMate(its, b.a[2], b.b[2], u, entries, theirs);
    for (let i = 0; i < mixed.breeds.length; i++) mine.int(1);
    expect(mine.drawn).toBe(its.drawn);
    expect(genes(a)).toEqual(genes(b));                         // (mutations are put back into the genes)
    const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
    return { genes: [a, b], texts: [descriptionsOf({ number, made: mixed.made }, ours)!, [text(made.linez_1e274), text(made.linez_3c4e8)]],
      breeds: [mixed.breeds.map((e) => e.id), made.clothing_list.map(([id]: [number]) => id)] };
  };
  const sameChild = (c: ReturnType<typeof child>, what: string): void => {
    expect(c.breeds[0], what).toEqual(c.breeds[1]);
    for (const i of [0, 1]) expect(c.texts[0][i], what).toBe(c.texts[1][i]);
  };
  const breedable = (): Entry[] => entries.filter((e) => !BREEDS[e.module]!.odd);

  test.skipIf(!FOR_RELEASE)('the breeds\' looks are written down the same', () => {
    for (const { module } of entries) {
      const file = ours.forGenes(looksFile(module)!);
      expect(file, module).toBe(Port.breedLooksLnz(module));
      for (const number of [1, 77, 12345]) {
        const grown = ours.ancestor(file, number), its = theirs.load(file, number);
        expect(writeLooks(grown.looks), module).toBe(PortMix.streamOut(PortMix.fromLnz(its)));
        const young = ours.young(grown);
        expect(young.file, module).toBe(theirs.kittenOf(file, its));
        expect(writeLooks(young.looks), module).toBe(PortMix.streamOut(PortMix.fromLnz(theirs.load(young.file, number))));
      }
    }
  });

  test.skipIf(!FOR_RELEASE)('new pets of every breed have the same genes for their looks', () => {               // (but the Bunny and the Pig, which get none)
    for (const entry of breedable()) for (let seed = 0; seed < 20; seed++) { const [a, b] = purebred(entry, seed); expect(genes(a), entry.module).toEqual(genes(b)); }
  });

  test.skipIf(!FOR_RELEASE)('a child of every pair of breeds', () => {
    let seed = 1;
    for (const a of breedable()) for (const b of breedable()) {
      if (a.dog !== b.dog) continue;
      seed++;
      sameChild(child(purebred(a, seed), purebred(b, seed + 5000), seed), `${a.breed} and ${b.breed}`);
    }
    expect(seed).toBe(201);
  }, 300_000);

  test.skipIf(!FOR_RELEASE)('the children of mixed pets, down to the eighth generation', () => {
    for (const dog of [0, 1]) {
      const kind = breedable().filter((e) => !!e.dog === !!dog);
      for (let family = 0; family < 3; family++) {
        let line = Array.from({ length: 4 }, (_, i) => purebred(kind[(family * 3 + i * 2) % kind.length]!, 900 + family * 10 + i));
        for (let generation = 1; generation <= 8; generation++) {
          line = line.map((_, i) => {
            const c = child(line[i]!, line[(i + generation) % line.length]!, 70_000 + family * 1000 + generation * 10 + i);
            sameChild(c, `family ${family}, generation ${generation}`);
            return c.genes;
          });
        }
      }
    }
  }, 300_000);

  const litter = (a: string, b: string, seed: number, fixes: Fixes, library = ours) => {
    const of = (breed: string): Entry => entries.find((e) => e.module.endsWith(`/${breed}`))!, chance = chanceOf(new Dice(seed));
    const { made } = looksOf(childOf(purebred(of(a), seed)[0], purebred(of(b), seed + 5000)[0], chance, new Genome()), seed, entries, library, chance, fixes)!, [grown, young] = recipesOf(made, ours);
    return { made, grown, young };
  };

  test('OB-412: an Alley Cat or Poodle counts as one ancestor, and the child has its markings on ears and cheeks too', () => {
    for (const [breed, other, isMarked] of [['Alley_Cat', 'Calico', true], ['Poodle', 'Labrador', false]] as const) {
      const [before, after] = ([PORT_RULES, { 'OB-412': true }] as Fixes[]).map((fixes) => {
        let ancestors = 0, markedAdded = 0;
        for (let seed = 1; seed <= 20; seed++) {
          const { grown } = litter(breed, other, seed, fixes);
          ancestors = Math.max(ancestors, grown.ancestors.length);
          markedAdded += bodyOf(grown, ours).addBalls.filter((ball) => ball.group >= 5).length;
        }
        return { ancestors, markedAdded };
      });
      expect(before!.ancestors).toBeGreaterThan(5);
      expect(after!.ancestors).toBe(2);
      if (isMarked) { expect(before!.markedAdded).toBe(0); expect(after!.markedAdded).toBeGreaterThan(6); }
    }
  }, 120_000);

  test('OB-412: other litters are as before', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const [before, after] = ([PORT_RULES, { 'OB-412': true }] as Fixes[]).map((fixes) => writeLooks(bodyOf(litter('Dalmatian', 'Mutt', seed, fixes).grown, ours)));
      expect(after).toBe(before);
    }
  }, 60_000);

  describe('CH-02: a young one has the spots that it will have', () => {
    /** The breeds, but the young of each lack the first spot that their elders have. (Among the game's own no breed is like that.) */
    const spotless = (): BreedLibrary => Object.create(ours, { young: { value(a: Parameters<BreedLibrary['young']>[0]) {
      const young = ours.young(a), spots = young.looks.paintBallz as unknown[][], ball = spots.findIndex((of) => of.length > 0);
      if (ball >= 0) spots[ball] = spots[ball]!.slice(1);
      return young;
    } } });
    const marksOf = (seed: number, fixes: Fixes, library = ours): [grown: string[], young: string[]] => {
      const { marks, youngMarks } = litter('Dalmatian', 'Mutt', seed, fixes, library).made;
      return [marks.map((m) => JSON.stringify(m)), (youngMarks ?? marks).map((m) => JSON.stringify(m))];
    };
    const seeds = Array.from({ length: 40 }, (_, i) => i + 1);

    test('in the faithful version it chooses again, and loses some when it grows', () => {
      const lost = seeds.map((seed) => { const [grown, young] = marksOf(seed, PORT_RULES, spotless()); return young.filter((m) => !grown.includes(m)).length; });
      expect(lost.filter((n) => n > 0).length).toBeGreaterThan(5);
      for (const seed of seeds) { const [grown, young] = marksOf(seed, PORT_RULES); expect(young).toEqual(grown); }          // (with the game's breeds nobody sees it)
    }, 120_000);
    test('here it keeps them', () => { for (const seed of seeds) { const [grown, young] = marksOf(seed, { 'CH-02': true }, spotless()); expect(young).toEqual(grown); } }, 120_000);
    test('and litters have as many as before, in as many ways', () => {
      const [before, after] = ([PORT_RULES, { 'CH-02': true }] as Fixes[]).map((fixes) => seeds.map((seed) => marksOf(seed, fixes)[0]));
      expect(after!.map((m) => m.length)).toEqual(before!.map((m) => m.length));
      expect(new Set(after!.map(String)).size).toBeGreaterThanOrEqual(new Set(before!.map(String)).size - 1);
      // each of the Dalmatian's marks has the same chance, whatever its place in the list
      const { made, grown } = litter('Dalmatian', 'Dalmatian', 1, PORT_RULES), lists = markableOf(grown, ours), genes = [...made.genes], n = 4000;
      genes[Look.spots] = 25;
      const chance = chanceOf(new Dice(8)), spots = lists.find((m) => m.spots.length > 20)!, often = new Map<string, number>();
      for (let i = 0; i < n; i++) for (const m of chooseMarks([spots], genes, byChance(chance))) if (m.kind === 'spot') often.set(String(m.which), (often.get(String(m.which)) ?? 0) + 1);
      expect(often.size).toBe(spots.spots.length);
      const share = Math.trunc(spots.spots.length / 4) / spots.spots.length;
      for (const times of often.values()) expect(Math.abs(times / n - share)).toBeLessThan(5 * Math.sqrt(share * (1 - share) / n));
    }, 120_000);
  });

  // The faithful version's list of bugs has it that a marked ball should be noted down with its new colour area (OB-93). It is no bug.
  test('OB-93: a marked ball keeps in mind which of the coat\'s colours it is a mark upon', () => {
    let marked = 0, forgotten = 0;
    const read = (text: string): Looks => new Looks(readDescription('X.lnz', new Variants(1), new FileIndex({}), () => text)).load();
    for (let seed = 1; seed <= 40; seed++) {
      const looks = bodyOf(litter('Calico', 'Alley_Cat', seed, { 'OB-412': true }).grown, ours), back = read(writeLooks(looks));
      for (const [colour, ball] of looks.fur!.excluded as [number, number][]) {
        marked++;
        expect(looks.group[ball]).toBeGreaterThanOrEqual(5);          // its own colour area is right,
        expect(coloursOf(back, back.fur!)[ball]).toBe(colour);         // and so is the colour it stands on, when it is read again
      }
      // as the list suggests: such a note cannot be written, and the ball counts for the coat's first colour
      const other = new Looks(looks.c).copy(looks);
      other.fur!.excluded = other.fur!.excluded.map(([, ball]) => [other.group[ball!]!, ball!]);
      const lost = read(writeLooks(other));
      expect([lost.color, lost.group, lost.paintBallz]).toEqual([back.color, back.group, back.paintBallz]);          // nothing looks different
      forgotten += looks.fur!.excluded.filter(([colour, ball]) => coloursOf(lost, lost.fur!)[ball!] !== colour).length;
    }
    expect(marked).toBeGreaterThan(200);
    expect(forgotten).toBeGreaterThan(0);
  }, 120_000);
});

describe('what a child inherits', () => {
  const chance = chanceOf(new Dice(5));
  const parent = (from: number): Genome => {
    const g = new Genome();
    [g.a, g.b].forEach((set, k) => set.forEach((part) => part.forEach((gene) => { gene.value = from + k; })));
    return g;
  };
  test('is one set from each parent, a part of each being the beginning of one of that parent\'s sets and the rest of the other', () => {
    let crossed = 0;
    for (let i = 0; i < 200; i++) {
      const child = childOf(parent(10), parent(20), chance, new Genome());
      for (const [set, from] of [[child.a, 10], [child.b, 20]] as const) {
        for (const part of set) {
          const values = part.map((gene) => gene.value), changes = values.filter((v, k) => k > 0 && v !== values[k - 1]).length;
          expect(values.every((v) => v === from || v === from + 1)).toBe(true);
          expect(changes).toBeLessThanOrEqual(1);
          crossed += changes;
        }
      }
    }
    expect(crossed).toBeGreaterThan(900);
  });
  test('its size is between the parents\', an unusual colour of the eyes prevails, other things are like one of them', () => {
    const usual = 3, unusual = EYE_COLOURS.length - 20, coats = new Set<number>();
    let prevails = 0;
    for (let i = 0; i < 500; i++) {
      const size = mixNumbers(Look.size, 130, 90, chance);
      expect(size).toBeGreaterThanOrEqual(90);
      expect(size).toBeLessThanOrEqual(130);
      expect(Math.abs(mixNumbers(Look.eyes, usual, unusual, chance) - unusual)).toBeLessThanOrEqual(5);
      if (mixNumbers(Look.eyes, usual, unusual, chance) === unusual) prevails++;
      coats.add(mixNumbers(Look.coat, 2, 7, chance));
    }
    expect(prevails / 500).toBeGreaterThan(0.76);                       // (one in five shifts a little, one in eleven of those by nothing)
    expect([...coats].sort()).toEqual([2, 7]);
  });
});

describe('a new pet', () => {
  test('has the same lot as the faithful version\'s, whatever its breed', async () => {
    const port = await import('@port/petinit.js');
    for (const module of Object.keys(BREEDS)) for (let seed = 0; seed < 40; seed++) {
      const mine = new Dice(seed), its = new Dice(seed), a = new PetzInfo(), b = new port.PetzInfo(), isDog = module.startsWith('Dogz/'), force = [seed % 5 === 0, seed % 7 === 0];
      initNewPetSprite(Object.assign(mine, { session: { streams: oneStream(mine), rng: mine } }) as never, a, module, isDog, 50, force);
      port.initNewPetSprite(its, b, module, isDog, 50, force);
      // (Bunny and Pig also set a mark that is lost right after: OB-10)
      expect({ ...a }, module).toEqual(inOurNames('petInfo', b));
      expect(mine.drawn).toBe(its.drawn);
    }
  });
  const tricks = (module: string, fixes: Fixes): number[][] => {
    const pi = new PetzInfo();
    initNewPetSprite(Object.assign(new Dice(3), { session: { streams: oneStream(new Dice(3)), fixes, rng: new Dice(3) } }) as never, pi, module, false, 50, [0, 0]);
    return pi.tricks;
  };
  const known = (kind: 'dog' | 'cat', trick: number[]): boolean => TRICK_TABLES.some((t) => t[kind].some((row) => row.slice(0, 4).join() === trick.slice(0, 4).join()));
  // (born.js says of every newborn that it is no dog)
  test('OB-411: a puppy that is born has a dog\'s tricks up its sleeve, a kitten a cat\'s', () => {
    expect(tricks('Dogz/Poodle', PORT_RULES).every((t) => known('cat', t))).toBe(true);
    expect(tricks('Dogz/Poodle', { 'OB-411': true }).every((t) => known('dog', t))).toBe(true);
    expect(tricks('Dogz/Poodle', { 'OB-411': true }).some((t) => !known('cat', t))).toBe(true);
    expect(tricks('Catz/Tabby', { 'OB-411': true })).toEqual(tricks('Catz/Tabby', PORT_RULES));
  });
});

test('numbers are written with six digits', () => {
  expect([0, -0, 1, -0.5, 0.123456789, 123456.7, 1234567, 0.0001, 0.00001234, -0.99999999].map(sixDigits))
    .toEqual(['0', '-0', '1', '-0.5', '0.123457', '123457', '1.23457e+006', '0.0001', '1.234e-005', '-1']);
});
