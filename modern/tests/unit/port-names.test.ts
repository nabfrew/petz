// The table that says what the faithful version calls our fields (tests/play/runner/port-names.ts).
import { expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { PORT_NAMES, asPort, inOurNames, namePort, portName, type Kind } from '@play/port-names';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.(ts|js)$/.test(e.name) ? [join(dir, e.name)] : []));
const kinds = Object.entries(PORT_NAMES) as [Kind, Record<string, string | readonly string[]>][];

test('the game does not load it', () => {
  const others = files('src').filter((f) => true);
  expect(others.filter((f) => /port-names/.test(readFileSync(f, 'utf8')))).toEqual([]);
});

test.each(kinds)('of a %s no two fields are the same one of the faithful version', (_, names) => {
  const all = Object.values(names).flat();
  expect(all.filter((name, i) => all.indexOf(name) !== i)).toEqual([]);
});

test.each(kinds)('the faithful version has every field of a %s', (_, names) => {
  const text = files('../faithful').map((f) => readFileSync(f, 'utf8')).join('\n'), known = new Set(text.match(/[\w$]+/g));
  expect(Object.values(names).flat().filter((name) => !known.has(name))).toEqual([]);
});

test('an object of the faithful version answers to both names', () => {
  class Globals { f360 = 1; }
  namePort('shell', Globals.prototype);
  namePort('shell', Globals.prototype);
  const its = new Globals() as Globals & { frame: number; screenSaver: number; f2B: number };
  its.frame += 4;
  its.screenSaver = 1;
  expect([its.f360, its.f2B, Object.keys(its)]).toEqual([5, 1, ['f360', 'f2B']]);
  expect(() => namePort('shell', { frame: 0 })).toThrow('of its own');
  const made = asPort('shell', { screenSaver: 1, dialogsOpen: 2, else: 3 }) as Record<string, unknown>;
  expect({ ...made }).toEqual({ f2B: 1, f4D8: 2, else: 3 });
  expect(made.b2B).toBe(1);
  expect(inOurNames('shell', made)).toEqual({ screenSaver: 1, dialogsOpen: 2, else: 3 });
  expect([portName('shell', 'screenSaver'), portName('shell', 'else')]).toEqual(['f2B', 'else']);
});
