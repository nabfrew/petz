// What a body looks like, read from its description, against the faithful version's reading of every file of the game.
import { beforeAll, describe, expect, test } from 'vitest';
import { FileIndex, fileText, readDescription, type Description } from '@/sim/looks/description';
import { LineReader, wholeNumber } from '@/sim/looks/line-reader';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { dataFile, dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

const describeText = (text: string, number = 0, files: Record<string, string> = {}): Description => {
  const at = Object.fromEntries(Object.entries({ 'X.lnz': text, ...files }).map(([f, t]) => [`Pets/LNZ/${f}`, t]));
  return readDescription('Pets/LNZ/X.lnz', new Variants(number), new FileIndex({ 'Pets/LNZ': ['X.lnz', ...Object.keys(files)] }), (p) => at[p]!);
};

describe('a line is read', () => {
  test('number by number, with or without commas; what is missing keeps its value', () => {
    const r = new LineReader('  12, -3 +4,');
    expect([r.next(0), r.next(0), r.next(0), r.next(7), r.failed()]).toEqual([12, -3, 4, 7, true]);
  });
  test('text in the place of a number counts as 0, and then nothing more is read', () => {
    const r = new LineReader('5 five 6');
    expect([r.next(1), r.next(1), r.next(1)]).toEqual([5, 0, 1]);
  });
  test('fractions, words, and whether there is more', () => {
    const r = new LineReader('-.5 1.25e-005 tail  ');
    expect([r.readDouble(1), r.readDouble(1), r.readWord(''), r.eof(), r.more(), r.failed()]).toEqual([-0.5, 1.25e-5, 'tail', false, false, false]);
    expect([wholeNumber(' -7 x'), wholeNumber('x')]).toEqual([-7, 0]);
  });
});

describe('a description', () => {
  test('has sections that end at an empty line, without comments', () => {
    const d = describeText('[Move]\n1 2 3 4 // up\n; no\n5 6 7 8\n\nstray\n[Eyes]\n9');
    expect([d.lines('[Move]'), d.lines('[Eyes]'), d.has('[Linez]')]).toEqual([['1 2 3 4', '5 6 7 8'], ['9'], false]);
  });
  test('goes on in another file with what it leaves out', () => {
    const d = describeText('[Default Linez File]\n\\some\\Y.lnz\n\n[Eyes]\n1\n', 0, { 'Y.lnz': '[Eyes]\n2\n\n[Move]\n3\n' });
    expect([d.lines('[Eyes]'), d.lines('[Move]'), d.chain]).toEqual([['1'], ['3'], ['Pets/LNZ/X.lnz', 'Pets/LNZ/Y.lnz']]);
  });
  test('shows one of its variants, the same for blocks with the same letter', () => {
    const block = (mark: string): string => `#3${mark}\nc\n#2\nb\n#1\na\n##\n`, seen = new Set<string>();
    for (let n = 0; n < 40; n++) {
      const [one, two, alone, last] = describeText(`[Move]\n${block('.A')}${block('.A')}${block('')}end`, n).lines('[Move]');
      expect([one, last]).toEqual([two, 'end']);
      seen.add(one! + alone!);
    }
    expect(seen.size).toBe(9);
  });
});

describe('growing', () => {
  const bare = (text: string): Looks => new Looks(describeText(text), 10).load();
  const grown = (adult: Looks, child: Looks, youth: number, fixed: boolean): Looks => {
    const l = new Looks(adult.c, 10);
    l.growBy(fixed ? { 'OB-182': true, 'OB-183': true } : {});
    return l.average(adult, child, youth);
  };
  const adult = bare('[Move]\n1 10 0 0\n2 0 20 0\n\n[Project Ball]\n1 2 200\n3 4 50'), child = bare('[Move]\n1 20 0 0\n5 0 0 40\n\n[Project Ball]\n3 4 150');

  test('sizes are between the two', () => {
    const [a, c] = [bare('[Default Scales]\n100\n130'), bare('[Default Scales]\n50\n60')];
    expect([0, 25, 100].map((y) => grown(a, c, y, false).defaultScales)).toEqual([[100, 130], [88, 113], [50, 60]]);
  });
  test('a ball that only one of them has out of place is so at every age', () => {
    expect(grown(adult, child, 25, false).moves).toEqual([
      { ball: 1, x: 12, y: 0, z: 0, key2: 1 }, { ball: 2, x: 0, y: 20, z: 0, key2: 2 }, { ball: 5, x: 0, y: 0, z: 40, key2: 5 }]);
  });
  test('OB-182: it goes there by and by', () => {
    expect(grown(adult, child, 25, true).moves.map((m) => [m.ball, m.x, m.y, m.z])).toEqual([[1, 12, 0, 0], [2, 0, 15, 0], [5, 0, 0, 10]]);
    expect(grown(adult, child, 0, true).moves.at(-1)).toEqual({ ball: 5, x: 0, y: 0, z: 0, key2: 5 });
  });
  test('balls pulled together are matched by their place in the files, or, OB-183, by the balls', () => {
    const amounts = (youth: number, fixed: boolean): number[][] => grown(adult, child, youth, fixed).projectBalls.map((p) => [p.stationary, p.projected, p.amount]);
    expect(amounts(100, false)).toEqual([[1, 2, 100], [3, 4, 100]]);
    expect(amounts(100, true)).toEqual([[1, 2, 100], [3, 4, 150]]);
    expect(amounts(50, true)).toEqual([[1, 2, 150], [3, 4, 100]]);
  });
});

const NUMBERS = [0, 1, 2, 3, 5, 7, 100, 1234, 32767, 987654321];

describe.skipIf(!FOR_RELEASE || !haveData)('every file of the game is read as the faithful version reads it', () => {
  let port: any, manifest: Record<string, string[]>, files: FileIndex, portFiles: any;
  const texts = new Map<string, string>();
  const textOf = (p: string): string => { let t = texts.get(p); if (t === undefined) texts.set(p, t = fileText(dataFile(p))); return t; };
  /** What differs, of all it says; -0 is 0. */
  const differences = (ours: any, its: any): unknown[] => [...new Set([...Object.keys(ours), ...Object.keys(its)])]
    .filter((k) => !['c', 'warn', 'defaultLinezThickness'].includes(k) && JSON.stringify(ours[k]) !== JSON.stringify(its[k])).map((k) => [k, ours[k], its[k]]);

  beforeAll(async () => {
    port = await import('@port/lnz.js');
    manifest = JSON.parse(new TextDecoder().decode(dataFile('manifest.json')));
    files = new FileIndex(manifest);
    portFiles = new port.Resolver(manifest);
  });

  test('bodies, whatever number their variants come from', () => {
    const lnz = dataFiles(/\.lnz$/i);
    expect(lnz.length).toBe(78);
    for (const f of lnz) for (const n of NUMBERS) {
      const a = readDescription(f, new Variants(n), files, textOf), b = port.loadCacheSync(f, n, null, portFiles, textOf);
      expect(a.chain, f).toEqual(b.chain);
      const [ours, its] = [new Looks(a, 67).load(), new port.Linez(b, 67).load()];
      expect(differences(ours, its), `${f} ${n}`).toEqual([]);
    }
  }, 60_000);

  test('garments', () => {
    const clz = dataFiles(/\/CLZ\/.*\.bin$/i);
    expect(clz.length).toBe(168);
    for (const f of clz) for (const n of NUMBERS) {
      const a = readDescription(f, new Variants(n), files, textOf), b = new port.LinezCache(n);
      b.parseFile(textOf(f), f);
      for (const heading of ['[Flat Clothing]', '[Add Clothing]']) expect([a.has(heading), a.lines(heading)], `${f} ${n}`).toEqual([b.has(heading), b.lines(heading)]);
    }
  });

  test('and the breeds\' young grow up as the faithful version\'s do', () => {
    for (const f of dataFiles(/^(Catz|Dogz)\/.*\.lnz$/i)) {
      const both = [3, 77].map((n) => ({ ours: new Looks(readDescription(f, new Variants(n), files, textOf), 67).load(), its: new port.Linez(port.loadCacheSync(f, n, null, portFiles, textOf), 67).load(), n }));
      for (const { ours, its, n } of both) {
        if (!ours.littleOne) continue;
        const kid = files.find(ours.littleOne, f)[0]!;
        expect(kid).toBe(portFiles.find(ours.littleOne, f)[0]);
        const a = new Looks(readDescription(kid, new Variants(n), files, textOf), 67).load(), b = new port.Linez(port.loadCacheSync(kid, n, null, portFiles, textOf), 67).load();
        for (const youth of [0, 1, 37, 80, 100]) {
          expect(differences(new Looks(ours.c, 67).average(ours, a, youth), new port.Linez(its.c, 67).average(its, b, youth)), `${f} ${youth}`).toEqual([]);
        }
      }
    }
  }, 60_000);
});
