import { describe, expect, test } from 'vitest';
import { throwVelocity } from '@/sim/body/align';
import { Transitions, breedScpPath, mergeScp, parseScp, type ScriptAction, type ScriptFile } from '@/sim/body/script-file';
import { Stack } from '@/sim/body/script-stack';
import { WORD, Word, argumentsOf } from '@/sim/body/script-words';
import { dataFile, dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

/** Random numbers that are always the largest. */
const largest = { int: (n: number) => n - 1, range: (_: number, hi: number) => hi, percent: () => false };
const stackOf = (...words: number[]): Stack => { const s = new Stack(); for (const w of words) s.append(w); return s; };
const action = (id: number, fromPose: number, toPose: number, more: Partial<ScriptAction> = {}): ScriptAction =>
  ({ id, fromPose, toPose, glue: -1, isTransition: true, dialog: 3, downloaded: false, scripts: [[id]], ...more });

describe('a stack', () => {
  test('is read from the front, a random argument is drawn', () => {
    const s = stackOf(Word.SoundVolume, Word.Random, 3, 9, 77);
    expect([s.read(largest), s.read(largest), s.read(largest), s.empty()]).toEqual([Word.SoundVolume, 9, 77, true]);
    expect(stackOf(Word.Random, 9, 3).read(largest)).toBe(7);
  });

  test('looks ahead over arguments without reading', () => {
    const s = stackOf(Word.SetFudgerTarget, 3, Word.Random, 1, 2, 500, 501, Word.Cue, 7, 502, Word.ActionDone, 503);
    expect([s.framesUntil(Word.ActionDone), s.nextFrame(), s.cursor]).toEqual([[500, 501, 502], 500, 0]);
  });

  test('skips a block with those inside of it', () => {
    const s = stackOf(1, Word.BlockLoop, 2, 5, Word.EndBlock, 2, Word.EndBlock, 3);
    s.skipBlock();
    expect(s.read(largest)).toBe(3);
  });

  test('forgets what was read, and copies apart', () => {
    const s = stackOf(1, 2, 3);
    s.read(largest);
    const c = s.copy();
    s.compress();
    expect([s.cursor, s.count, c.cursor, c.count]).toEqual([0, 2, 1, 3]);
    s.clear();
    expect(c.read(largest)).toBe(2);
  });
});

describe('script files', () => {
  test('a breed replaces actions of its species and adds some', () => {
    const file = (name: string, pose: number, ...actions: ScriptAction[]): ScriptFile => ({ name, header: [9, pose, 0, 0], actions });
    const own = action(1, 4, 5), added = action(900, 5, 6);
    const both = mergeScp(file('CAT', 1, action(0, 1, 2), action(1, 2, 3)), file('CA', 2, own, added));
    expect([both.actions[1], both.actions[2], both.actions.length, both.header[1]]).toEqual([own, added, 3, 2]);
  });

  test('the ways between poses are the shortest, and there may be none', () => {
    const t = new Transitions([action(1, 1, 2), action(2, 2, 3), action(3, 3, 4), action(4, 4, 5), action(5, 5, 6), action(6, 6, 7), action(7, 1, 3)].entries());
    expect([t.way(1, 2), t.way(1, 4), t.way(1, 7), t.way(1, 1), t.way(4, 1)]).toEqual([[0], [6, 2], [6, 2, 3, 4, 5], null, null]);
  });

  test('a breed\'s script file is the one named as its looks, or the only one', () => {
    expect(breedScpPath('Catz/Bunny/LNZ/BN.lnz', { 'Catz/Bunny/SCP': ['AA.scp', 'bn.scp'] })).toBe('Catz/Bunny/SCP/bn.scp');
    expect(breedScpPath('Catz/Bunny/LNZ/BNkit.lnz', { 'Catz/Bunny/SCP': ['BN.scp'] })).toBe('Catz/Bunny/SCP/BN.scp');
    expect(breedScpPath('Catz/Bunny/LNZ/BNkit.lnz', {})).toBeNull();
  });
});

test('a throw takes the hand\'s last two movements', () => {
  expect(throwVelocity([[100, 50], [50, 60], [40, 60]])).toEqual([21, -4]);
  expect(throwVelocity([[1000, 0], [0, 900], [0, 0]])).toEqual([125, -125]);
});

describe.skipIf(!haveData)('all the game\'s scripts', () => {
  const files = dataFiles(/\.scp$/i);

  test('use only words we know, and random numbers only as arguments', () => {
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) for (const a of parseScp(dataFile(f), f).actions) for (const words of a.scripts) {
      for (let i = 0; i < words.length;) {
        const w = words[i++]!;
        if (w >= WORD) for (let n = argumentsOf(w); n > 0; n--) i += words[i] === Word.Random ? 3 : 1;
        if (i > words.length) throw new Error(`${f}, action ${a.id}: ends in the middle of a word`);
      }
    }
  });

  test.skipIf(!FOR_RELEASE)('are read as the faithful version reads them, with the same ways between poses', async () => {
    const port = await import('@port/scriptvm.js');
    let ways = 0;
    const same = (is: ScriptFile, was: any): void => {
      expect([is.header, is.actions.length]).toEqual([was.header, was.actions.length]);
      is.actions.forEach((a, i) => {
        const b = was.actions[i], scripts: number[][] = [];
        for (let k = 0, p = b.poolOff; k < b.nScripts; p += was.pool[p], k++) scripts.push(was.pool.slice(p + 1, was.pool.indexOf(port.END, p + 1)));
        if (JSON.stringify([a.id, a.fromPose, a.toPose, a.glue, a.isTransition, a.dialog, a.scripts])
          !== JSON.stringify([b.id, b.fromPose, b.toPose, b.glue, b.isTransition !== 0, b.dialog, scripts])) throw new Error(`${is.name}: action ${i}`);
      });
    };
    const read = (f: string): [ScriptFile, any] => [parseScp(dataFile(f), f), port.parseScp(dataFile(f), f)];
    for (const f of files) same(...read(f));
    const species = { Catz: read(files.find((f) => /CAT\.scp$/i.test(f))!), Dogz: read(files.find((f) => /DOG\.scp$/i.test(f))!) };
    for (const [kind, own] of [['Catz', 'Calico'], ['Dogz', 'Bulldog'], ['Dogz', 'Poodle'], ['Catz', 'Siamese']] as const) {
      const breed = read(files.find((f) => f.includes(`${kind}/${own}/SCP/`))!);
      const is = mergeScp(species[kind][0], breed[0]), was = port.mergeScp(species[kind][1], breed[1]);
      same(is, was);
      const vm = new port.ScriptSprite({}, { rng: { rand: () => 0 } });
      vm.loadScripts(was);
      vm.ev = () => {};
      const t = new Transitions(is.actions.entries()), poses = [...new Set(is.actions.flatMap((a) => [a.fromPose, a.toPose]))].filter((p) => p >= 0);
      for (const a of poses) for (const b of poses) {
        if (a === b || (a * 7 + b * 13) % 11) continue;
        const x = t.way(a, b), y = vm.buildTransition(a, b);
        if (x) ways++;
        if (JSON.stringify(x) !== JSON.stringify(y)) throw new Error(`${own}: ${a} to ${b}: ${x}, the faithful version's ${y}`);
      }
    }
    expect(ways).toBeGreaterThan(500);
  }, 60000);
});
