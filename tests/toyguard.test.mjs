// The page's guard against a session that dies without a quit (faithful/toyguard.js, OB-300): with it the next session has
// the toys of the last snapshot; without it the hosts are empty, as in the original.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { Oberon } from '../faithful/oberon.js';
import { Registry, REG_PREFIX } from '../faithful/shell.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { PetSprite } from '../faithful/petsprite.js';
import * as TG from '../faithful/toyguard.js';
import { keepToy, makeBeachToy } from '../faithful/scenebeh/Beach.js';

const ROOT = new URL('../data/', import.meta.url);
const have = await access(new URL('manifest.json', ROOT)).then(() => true, () => false);
const skip = !have && 'data not built (extract/extract.py)';

class FakeStorage {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.get(k) ?? null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

test('toyguard: a page that dies while loading leaves the registry as it was', () => {
  const st = new FakeStorage();
  st.setItem(REG_PREFIX + 'Play Sound Effects', '0');
  TG.guardStart(st);
  st.setItem(REG_PREFIX + "Host Kitchen's OnceOnly", '2');
  st.setItem(REG_PREFIX + 'Play Sound Effects', '1');
  st.setItem('another page', 'x');
  assert.equal(TG.recover(st), true);
  assert.deepEqual([...st.m], [[REG_PREFIX + 'Play Sound Effects', '0'], ['another page', 'x']]);
  assert.equal(TG.recover(st), false);
});

test('toyguard: the toys are back after a session that died', { skip }, async () => {
  const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const fetchJson = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
  const palette = await fetchJson('palette.json'), pal = loadGamePalette(palette);
  const io = { fetchBuf, fetchJson, manifest: await fetchJson('manifest.json'), palette, exeTables: await fetchJson('exe_tables.json') };
  const start = (st, seed) => Oberon.create(io, { seed, registry: new Registry(null, st), adopted: [], now: 946684800, reseed: 39,
    stage: 'dirty', pal, itable: buildITable(pal), kitFor: () => null, PetSprite, makePet: null });
  const toys = (ob) => Object.fromEntries([...ob.areas.filter((a) => a.run !== null && !a.trn).map((a) => [a.name, a.run.area]),
    ['the shelf', ob.case.s.vars.hosted]].map(([n, l]) => [n, l.filter((q) => q?.toy && (q.vars.saveable ?? true)).map((q) => q.toy).sort()]));
  const st = new FakeStorage(), bare = new FakeStorage();
  TG.guardStart(st);
  const ob = await start(st, 1);
  for (let i = 0; i < 5; i++) ob.timerFrame();
  const rng = ob.rng.s, regBefore = JSON.stringify([...st.m]), evs = ob.events.length;
  const a = TG.snapshot(ob);
  assert.deepEqual(TG.snapshot(ob), a, 'twice the same');
  assert.deepEqual([ob.rng.s, JSON.stringify([...st.m]), ob.events.length, ob.shl.f2D], [rng, regBefore, evs, 0], 'the session is untouched');
  TG.guard(ob, st);
  for (const [k, v] of st.m) if (k.startsWith(REG_PREFIX)) bare.setItem(k, v);      // the same death without the guard
  assert.equal(TG.recover(st), true);
  assert.equal(st.getItem(TG.GUARD_KEY), null);
  const want = toys(ob);
  assert.ok(want['Family Room'].length && want['the shelf'].length);
  assert.deepEqual(toys(await start(st, 2)), want);
  assert.ok(Object.values(toys(await start(bare, 2))).every((l) => !l.length), 'without it every host is empty (OB-300)');

  // the toy of a visit is in no snapshot, as a quit does not save it (Wild West's KillTempAlpo)
  const w = new FakeStorage(), o = await start(w, 3);
  o.goToAreaByName('Wild West');
  for (let i = 0; i < 40 && o.current.name !== 'Wild West'; i++) o.timerFrame();
  assert.equal(o.current.name, 'Wild West');
  const run = o.current.run;
  if (run.vars.h930 == null) keepToy(run, 'h930', makeBeachToy(run, 'Rattlesnake Tail'));
  const western = run.vars.h930, deleted = western.vars.delete, kept = Object.fromEntries(TG.snapshot(o));
  assert.equal(western.vars.delete, deleted);
  o.quit();
  const lists = Object.keys(kept).filter((k) => k.endsWith("'s AlpoInfo"));
  assert.ok(lists.length > 5);
  for (const k of lists) assert.deepEqual(kept[k], JSON.parse(w.getItem(REG_PREFIX + k)), k);
});
