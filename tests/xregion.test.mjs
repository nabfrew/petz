// faithful/xregion.js (XRegion::RealAppend 0x00455C00, the areas' EAreaAdj regions) against tools/xregion.py.
// Fixture: python tools/xregion.py --json fixtures/xregion/cases.json (gitignored);
// the scenes are read from data/scenes/ (extract/extract.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { XRegion, areaAdjRegions } from '../faithful/xregion.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/xregion/cases.json', ROOT);
const have = await access(FIX).then(() => true, () => false);
const skip = !have && 'fixture not built (python tools/xregion.py --json fixtures/xregion/cases.json)';
const fx = have ? JSON.parse(await readFile(FIX, 'utf8')) : { scenes: {}, random: [] };

test('XRegion::RealAppend random sequences match tools/xregion.py', { skip }, () => {
  for (const c of fx.random) {
    const reg = new XRegion();
    for (const r of c.appends) reg.realAppend(r);
    assert.deepEqual(reg.rectList(), c.rects);
  }
});

for (const name of Object.keys(fx.scenes).length ? Object.keys(fx.scenes) : ['scenes']) {
  test(`area adj regions of ${name} match tools/xregion.py`, { skip }, async () => {
    const sc = JSON.parse(await readFile(new URL(`scenes/${name}.json`, ROOT), 'utf8'));
    assert.deepEqual(areaAdjRegions(sc), fx.scenes[name]);
  });
}
