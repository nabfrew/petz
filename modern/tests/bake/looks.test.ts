// The baked looks are the faithful version's, for every breed and garment, and what a pet's stored number stands for is
// what the original's generator makes of it.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { BREED_NUMBER, GARMENT_NUMBERS, bakeLooks } from '@/bake/looks';
import { MsvcRand } from '@/bake/msvc-rand';
import { Description, FileIndex, fileText, readDescription } from '@/sim/looks/description';
import { Looks } from '@/sim/looks/looks';
import { KeptNumber, Variants, useBakedLooks, type BakedLooks } from '@/sim/looks/variants';
import { dataFile, dataFiles } from '../helpers/files';
import { haveData } from '../helpers/port';

test('the numbers a pet keeps give the original\'s sequences', () => {
  for (const number of [0, 1, 42, 65535, 4_000_000_000]) {
    const kept = new KeptNumber(number), a = new MsvcRand(number + 1), b = new MsvcRand(number);
    expect([...kept.letters].reverse()).toEqual(Array.from({ length: 26 }, () => a.rand() >> 2));
    const sequence = Array.from({ length: 50 }, () => b.rand() >> 2);
    expect(sequence.map((_, i) => kept.at(49 - i)).reverse()).toEqual(sequence);
  }
});

test('blocks are baked file by file; files without any are left out', () => {
  const block = (mark: string): string => `#2${mark}\nx\n#1\ny\n##\n`;
  const texts: Record<string, string> = { 'A/LNZ/One.lnz': `[Move]\n${block('.A')}${block('')}${block('.A')}`, 'A/LNZ/two.lnz': '[Move]\n1\n', 'A/CLZ/HAT.bin': `[Add Clothing]\n${block('')}` };
  const baked = bakeLooks(Object.keys(texts), (f) => texts[f]!);
  expect(Object.keys(baked).map(Number).sort()).toEqual([BREED_NUMBER, ...GARMENT_NUMBERS].sort());
  const [a, , c] = baked[BREED_NUMBER]!['ONE.LNZ']!;
  expect([baked[BREED_NUMBER]!['TWO.LNZ'], baked[2]!['HAT.CLZ']!.length, a]).toEqual([undefined, 1, c]);
});

describe.skipIf(!haveData)('the game\'s fixed looks', () => {
  const texts = new Map<string, string>();
  const textOf = (p: string): string => { let t = texts.get(p); if (t === undefined) texts.set(p, t = fileText(dataFile(p))); return t; };
  let baked: BakedLooks, port: any, manifest: Record<string, string[]>;

  beforeAll(async () => {
    port = await import('@port/lnz.js');
    manifest = JSON.parse(new TextDecoder().decode(dataFile('manifest.json')));
    baked = bakeLooks(dataFiles(/\/(LNZ|CLZ)\//), textOf);
    useBakedLooks(baked);
  });
  afterAll(() => useBakedLooks(null));

  test('are in the data as they are baked now', () => {
    if (!dataFiles(/^looks\.json$/).length) return;            // (npm run bake-looks)
    expect(JSON.parse(readFileSync('public/data/looks.json', 'utf8'))).toEqual(baked);
  });

  test('are looked up, for every file that has variants', () => {
    const generated: string[] = [];
    const spy = KeptNumber.prototype.forFile;
    KeptNumber.prototype.forFile = function (this: KeptNumber) { const choose = spy.call(this); return (b) => { generated.push('a block'); return choose(b); }; };
    try {
      for (const f of dataFiles(/\.lnz$/i)) new Description(new Variants(BREED_NUMBER)).read(textOf(f), f);
      for (const f of dataFiles(/\/CLZ\/.*\.bin$/i)) for (const n of GARMENT_NUMBERS) new Description(new Variants(n)).read(textOf(f), f.replace(/bin$/i, 'clz'));
    } finally { KeptNumber.prototype.forFile = spy; }
    expect(generated).toEqual([]);
  });

  test('of every breed, grown up and young, are what the faithful version makes of its file', () => {
    const files = new FileIndex(manifest), portFiles = new port.Resolver(manifest);
    for (const f of dataFiles(/\.lnz$/i)) {
      const { c: _c, ...ours } = new Looks(readDescription(f, new Variants(BREED_NUMBER), files, textOf), 67).load();
      const { c, warn, defaultLinezThickness, ...its } = new port.Linez(port.loadCacheSync(f, BREED_NUMBER, null, portFiles, textOf), 67).load();
      expect(JSON.stringify(Object.entries(ours).sort()), f).toBe(JSON.stringify(Object.entries(its).sort()));
    }
  });

  test('of every garment, for cats, dogs and others, are what the faithful version makes of its file', () => {
    const garments = dataFiles(/\/CLZ\/.*\.bin$/i);
    expect(garments.length).toBe(168);
    for (const f of garments) for (const n of GARMENT_NUMBERS) {
      const clz = `\\Art\\Sprites\\Toyz\\X\\${f.slice(f.lastIndexOf('/') + 1).replace(/bin$/i, 'clz')}`;
      const ours = new Description(new Variants(n)), its = new port.LinezCache(n);
      ours.read(textOf(f), clz);
      its.parseFile(textOf(f), clz);
      for (const heading of ['[Flat Clothing]', '[Add Clothing]']) expect([ours.has(heading), ours.lines(heading)], `${f} ${n}`).toEqual([its.has(heading), its.lines(heading)]);
    }
  });

  test('and the numbers are those the faithful version\'s clothes go by', () => {
    const code = readFileSync('../faithful/clothes.js', 'utf8');
    expect(JSON.parse(/SEED_BY_SPECIES = (\[[^\]]*\])/.exec(code)![1]!).sort()).toEqual([0, ...GARMENT_NUMBERS].sort());
  });
});
