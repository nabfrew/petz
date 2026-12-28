// Toy physics (faithful/toyphys.js) against the Python reference (tools/toyphys.py), which matches
// the original AlpoSprite::DoDefaultPhysics 0x00523C50 under Unicorn (tools/emu_tests.py toyphys).
// Fixtures: python tools/gen_toyphys_fixtures.py (gitignored); skipped when missing.
// Everything is compared exactly, doubles included: the trig is tools/x87.py =
// faithful/x87.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { runSequence, runCase, run2DCase } from '../tools/toyphys_case.mjs';
import { doDefaultPhysics, Services, ftol, wrap } from '../faithful/toyphys.js';

const FIX = new URL('../fixtures/toyphys/cases.json', import.meta.url);
const have = await access(FIX).then(() => true, () => false);
const skip = !have && 'fixtures not built (python tools/gen_toyphys_fixtures.py)';
const cases = have ? JSON.parse(await readFile(FIX, 'utf8')) : [];

const DOUBLES = new Set(['s3BD8', 's3BE0', 's3BE8', 's3BF0', 's3BF8', 's3C00']);

function compare(want, got, where) {
  for (const k of Object.keys(want)) {
    if (DOUBLES.has(k)) {
      const a = want[k], b = got[k];
      assert.ok(a === b || (a !== a && b !== b), `${where} ${k}: ${a} vs ${b}`);
    } else {
      assert.deepEqual(got[k], want[k], `${where} ${k}`);
    }
  }
}

const random = cases.filter((c) => c.name.startsWith('random'));
const scenes = cases.filter((c) => !c.name.startsWith('random'));

test(`toyphys ${random.length} random single calls match tools/toyphys.py`, { skip }, () => {
  for (const c of random) compare(c.results[0], runCase(c), c.name);
});

test(`toyphys ${random.length} random Do2DPhysics calls match tools/toyphys.py`, { skip }, () => {
  for (const c of random) compare(c.results2d, run2DCase(c), c.name + ' 2D');
});

for (const c of scenes.length ? scenes : [{ name: 'toyphys scenarios' }]) {
  test(`toyphys ${c.name} matches tools/toyphys.py`, { skip }, () => {
    const got = runSequence(c);
    assert.equal(got.length, c.results.length);
    c.results.forEach((w, t) => compare(w, got[t], `${c.name} tick ${t}`));
  });
}

test('placed toy (zero rect, ctor fields) does not move on its first tick', () => {
  const p = { rect: [500, 600, 500, 600], vars: {} };
  const svc = new Services(null);
  svc.horizon = () => 300;
  doDefaultPhysics(p, svc, false);
  assert.deepEqual(p.rect, [500, 600, 500, 600]);
  assert.equal(p.vars.s3C18, 1);
  assert.deepEqual(p.vars.s3C08, [500, 600, 500, 600]);
  assert.deepEqual(svc.log, []);
});

test('ftol / wrap helpers', () => {
  assert.equal(ftol(-2.7), -2);
  assert.equal(ftol(2.7), 2);
  assert.equal(ftol(NaN), 0);
  assert.equal(ftol(4294967298.5), 2);
  assert.equal(wrap(4.0), 4.0 - 2 * Math.PI);
  assert.equal(wrap(-4.0), -4.0 + 2 * Math.PI);
});
