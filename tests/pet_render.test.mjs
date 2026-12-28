// Pet drawing chain (faithful/lnz.js -> faithful/pose.js -> faithful/render.js via faithful/pet.js) against the Python
// reference (tools/draw_pet.py).  Fixtures: python tools/gen_pet_fixtures.py (gitignored, derived from
// game data); skipped when data/ or the fixtures are missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { loadCache, Linez, Resolver, lnzText } from '../faithful/lnz.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/pet/', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(new URL('exe_tables.json', ROOT)) &&
  await exists(new URL('cases.json', FIX));
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_pet_fixtures.py)';

const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = async (u) => JSON.parse(await readFile(u, 'utf8'));

let io = null, colors = null;
async function setup() {
  if (!io) {
    io = { fetchBuf, manifest: await json(new URL('manifest.json', ROOT)), palette: await json(new URL('palette.json', ROOT)),
      exeTables: await json(new URL('exe_tables.json', ROOT)) };
    colors = makeColorTables(io.palette);
  }
  return io;
}

function firstDiff(a, b, w) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return `x=${i % w} y=${Math.floor(i / w)}: js ${a[i]} py ${b[i]}`;
  return a.length === b.length ? null : `length js ${a.length} py ${b.length}`;
}

const cases = have ? await json(new URL('cases.json', FIX)) : [];

for (const c of cases.length ? cases : [{ name: 'pet fixtures' }]) {
  test(`pet render ${c.name} matches tools/draw_pet.py byte for byte`, { skip }, async () => {
    const env = await setup();
    const ref = new Uint8Array(await readFile(new URL(`${c.name}.bin`, FIX)));
    const pd = await PetDrawer.create(env, c.lnz, { seed: c.seed ?? 1, randSeed: c.rand_seed ?? 1, colors });
    const lids = c.lids ?? [0, 0], lt = c.lid_tilt ?? [0, 0];
    const rstate = { lid0: lids[0], lid1: lids[1], lidoff1: lt[0], lidoff0: lt[1] };
    if (c.look) Object.assign(rstate, { look: c.look, look_mode: 1 });
    let off = 0;
    for (const fr of c.out) {
      const st = pd.defaultState(fr.frame, { rot: c.rot ?? 0, tilt: c.tilt ?? 0, roll: c.roll ?? 0, head: [...(c.head ?? [0, 0, 0])] });
      const res = await pd.draw(st, rstate, { size: c.size ?? null, margin: c.margin ?? 8, tick: c.tick ?? 0 });
      assert.deepEqual([res.width, res.height], [fr.width, fr.height], `frame ${fr.frame} size`);
      assert.deepEqual(res.info.bbox, fr.bbox, `frame ${fr.frame} bbox`);
      const want = ref.subarray(off, off + fr.width * fr.height);
      off += fr.width * fr.height;
      const d = firstDiff(res.img, want, fr.width);
      let n = 0;
      for (let i = 0; i < want.length; i++) if (res.img[i] !== want[i]) n++;
      assert.equal(d, null, `frame ${fr.frame}: ${n} pixels differ, first at ${d}`);
    }
  });
}

// faithful/lnz.js against tools/lnz.py (Linez.to_json) for every shipped LNZ, seeds 1, 2, 12345.
const haveParity = have && await exists(new URL('lnz_parity.json', FIX));
test('lnz.js decodes every LNZ like tools/lnz.py', { skip: !haveParity && 'lnz parity fixture not built' }, async () => {
  const env = await setup();
  const ref = await json(new URL('lnz_parity.json', FIX));
  const resolver = new Resolver(env.manifest);
  const readText = async (p) => lnzText(await fetchBuf(p));
  for (const r of ref) {
    const cache = await loadCache(r.path, r.seed, null, resolver, readText);
    const L = new Linez(cache, r.numBallz).load();
    assert.deepEqual(JSON.parse(JSON.stringify(L)), r.linez, `${r.path} seed ${r.seed}`);
  }
});

// Every breed and kitten/puppy LNZ, 2 consecutive frames each, varied rotation/head/lids/seeds (md5 only).
const haveSweep = have && await exists(new URL('sweep.json', FIX));
test('pet render sweep: every breed matches tools/draw_pet.py', { skip: !haveSweep && 'sweep fixture not built' }, async () => {
  const env = await setup();
  const ref = await json(new URL('sweep.json', FIX));
  const bad = [];
  for (const c of ref) {
    const pd = await PetDrawer.create(env, c.lnz, { seed: c.seed, randSeed: c.rand_seed, colors });
    const rstate = { lid0: c.lids[0], lid1: c.lids[1], lidoff1: c.lid_tilt[0], lidoff0: c.lid_tilt[1] };
    for (const fr of c.out) {
      const st = pd.defaultState(fr.frame, { rot: c.rot, tilt: c.tilt, head: [...c.head] });
      const res = await pd.draw(st, rstate, { tick: c.tick });
      const md5 = createHash('md5').update(res.img).digest('hex');
      if (md5 !== fr.md5 || res.width !== fr.width || res.height !== fr.height) bad.push(`${c.lnz} f${fr.frame}`);
    }
  }
  assert.deepEqual(bad, [], `${bad.length} frames differ`);
});
