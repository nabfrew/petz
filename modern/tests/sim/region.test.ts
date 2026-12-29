import { describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { Region, partOf, partsOf } from '@/sim/draw/region';
import { dataFile, dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

describe('a region', () => {
  test('joins what lies close together, not what is far apart', () => {
    const r = new Region();
    r.realAppend([0, 0, 100, 100]);
    r.realAppend([10, 10, 20, 20]);
    r.realAppend([100, 0, 110, 100]);
    r.realAppend([500, 500, 510, 510]);
    r.realAppend([600, 600, 600, 700]);                 // nothing
    expect([r.rectList(), r.bound]).toEqual([[[0, 0, 110, 100], [500, 500, 510, 510]], [0, 0, 510, 510]]);
  });

  test('a copy is apart', () => {
    const a = new Region(), b = new Region();
    a.realAppend([0, 0, 10, 10]);
    b.copyFrom(a);
    a.clear();
    expect([a.count, a.bound, b.count, b.bound]).toEqual([0, [0, 0, 0, 0], 1, [0, 0, 10, 10]]);
  });

  test('the parts of an area', () => {
    const scene = { adjRegion: [{ list: 3, rect: [0, 0, 10, 10] }, { list: 3, rect: [10, 0, 20, 10] }, { list: 1, rect: [5, 5, 6, 6] }, { list: 3, rect: [5, 5, 12, 12] }] };
    expect([partOf(scene, 3).count, partOf(scene, 7).count, Object.keys(partsOf(scene)), partOf({}, 0).count]).toEqual([1, 0, ['1', '3'], 0]);
  });

  test('is the faithful version\'s, whatever is added', async () => {
    const { XRegion } = await import('@port/xregion.js') as any, r = new Rng(6);
    for (let round = 0; round < 60; round++) {
      const ours = new Region(), port = new XRegion(), wide = r.pick([20, 100, 600]);
      for (let i = 0; i < 90; i++) {
        const x = r.range(-50, 1100), y = r.range(-50, 800), rect = [x, y, x + r.range(-wide, wide), y + r.range(-wide, wide)];
        ours.realAppend(rect); port.realAppend(rect);
        expect([ours.rectList(), ours.bound, ours.count]).toEqual([port.rectList(), port.bound, port.count]);
      }
    }
  });

  test.skipIf(!FOR_RELEASE || !haveData)('every area of the game has the faithful version\'s parts', async () => {
    const port = await import('@port/xregion.js') as any;
    let parts = 0;
    for (const f of dataFiles(/^scenes\/.*\.json$/)) {
      const scene = JSON.parse(new TextDecoder().decode(dataFile(f)));
      if (!scene.adjRegion) continue;
      parts += Object.keys(partsOf(scene)).length;
      expect(partsOf(scene), f).toEqual(port.areaAdjRegions(scene));
      for (let n = 0; n < 31; n++) expect(partOf(scene, n).rectList(), f).toEqual(port.areaAdjXRegion(scene, n).rectList());
    }
    expect(parts).toBeGreaterThan(20);
  });
});
