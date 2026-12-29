// The tests' own copy of the game's small files is the files, to the last byte.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataBundle, makeBundle } from '@play/data-bundle';
import { dataFiles } from '../helpers/files';
import { haveData } from '../helpers/port';

describe('the bundle of the data', () => {
  it.skipIf(!haveData)('has what the files have', () => {
    const bundle = dataBundle()!, names = dataFiles(/\.\w+$/);
    let same = 0;
    for (const name of names.filter((_, i) => i % 20 === 0)) {
      const b = bundle.read(name);
      expect(bundle.isAbsent(name), name).toBe(false);
      if (b && readFileSync(`public/data/${name}`).equals(b)) same++; else expect(b, name).toBeNull();
    }
    expect(same).toBeGreaterThan(300);
    expect([bundle.read('palette.jso'), bundle.isAbsent('palette.jso'), bundle.read('PALETTE.json'), bundle.isAbsent('PALETTE.json')]).toEqual([null, true, null, false]);
  });
  it('is made anew when a file has changed, and only then', () => {
    const dir = mkdtempSync(join(tmpdir(), 'petz-bundle-')), data = join(dir, 'data'), made = join(dir, 'made');
    const bins = (): string[] => readdirSync(made).filter((f) => f.endsWith('.bin'));
    try {
      mkdirSync(join(data, 'Catz'), { recursive: true });
      writeFileSync(join(data, 'Catz', 'a.txt'), 'one');
      makeBundle(data, made);
      const first = bins();
      makeBundle(data, made);
      expect(bins()).toEqual(first);
      writeFileSync(join(data, 'Catz', 'a.txt'), 'three');
      makeBundle(data, made);
      expect(bins()).toHaveLength(1);
      expect(bins()).not.toEqual(first);
      expect(readFileSync(join(made, bins()[0]!), 'utf8')).toBe('three');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
