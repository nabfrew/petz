// ScriptSprite VM (faithful/scriptvm.js) against the Python reference (tools/scriptvm.py): per-tick BallState
// fields, pose/action and events must be identical.  Fixtures: python tools/gen_scp_fixtures.py
// (gitignored, derived from game data); skipped when data/ or the fixtures are missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { loadCache, Linez, Resolver, lnzText, atoi } from '../faithful/lnz.js';
import { XBallz } from '../faithful/pose.js';
import { MsvcRand } from '../faithful/petmath.js';
import { LIBRARY, loadScpFor, makeVm, run, parseScp, mergeScp, Stack, RAND } from '../faithful/scriptvm.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/scp/', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(new URL('cases.json', FIX));
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_scp_fixtures.py)';

const toAB = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const fetchBuf = async (p) => toAB(await readFile(new URL(p, ROOT)));
const json = async (u) => JSON.parse(await readFile(u, 'utf8'));

let manifest = null;
const pets = new Map();
async function pet(lnzPath) {
  if (!manifest) manifest = await json(new URL('manifest.json', ROOT));
  if (!pets.has(lnzPath)) {
    const io = { fetchBuf, manifest };
    const cache = await loadCache(lnzPath, 1, null, new Resolver(manifest), async (p) => lnzText(await fetchBuf(p)));
    const species = atoi(cache.firstLine('[Species]') ?? '0');
    const [mod, prefix] = LIBRARY[species];
    const bhd = await fetchBuf(`${mod}/BHD/${prefix}.bhd`);
    const L = new Linez(cache, new DataView(bhd).getInt16(6, true)).load();
    const xb = new XBallz(bhd, null, L);
    const getBdt = (g) => toAB(readFileSync(new URL(`${mod}/BDT/${prefix}${g}.bdt`, ROOT)));
    pets.set(lnzPath, { xb, getBdt, scp: await loadScpFor(io, lnzPath, species) });
  }
  return pets.get(lnzPath);
}

const cases = have ? await json(new URL('cases.json', FIX)) : [];

for (const c of cases.length ? cases : [{ name: 'scp fixtures' }]) {
  test(`scriptvm ${c.name} matches tools/scriptvm.py tick for tick`, { skip }, async () => {
    const p = await pet(c.lnz);
    const vm = makeVm(p.xb, p.getBdt, p.scp, new MsvcRand(c.seed));
    const got = run(vm, c.actions, c.ticks, { loop: c.loop, sched: c.sched });
    const norm = (x) => JSON.parse(JSON.stringify(x));
    assert.equal(got.length, c.trace.length);
    for (let i = 0; i < got.length; i++) assert.deepEqual(norm(got[i]), c.trace[i], `${c.name} tick ${i}`);
  });
}

// Data-independent checks of the stack primitives (C '%' in ResolveRand, Skip over rand2 tokens).
test('Stack ResolveRand / Skip / InsertElement', () => {
  const st = new Stack(16);
  for (const v of [RAND, 5, 2, 7, RAND, 1, 3, 9]) st.append(v);
  const rng = new MsvcRand(1);           // first rand() = 41 -> >>2 = 10
  assert.equal(st.read(rng), 2 + (10 % -2));   // r = 2-5+1 = -2 -> hi + C remainder
  assert.equal(st.read(rng), 7);
  st.skip(1);                            // the second rand2 counts as one argument, no rand()
  assert.equal(st.cursor, 7);
  assert.equal(st.read(rng), 9);
  st.insertElement(42, 1);
  assert.deepEqual([...st.data.subarray(0, st.count)], [RAND, 42, 5, 2, 7, RAND, 1, 3, 9]);
});

test('mergeScp does not modify the child file', { skip: !have && skip }, async () => {
  const parent = parseScp(await fetchBuf('Catz_4_Rez/SCP/CAT.scp'), 'CAT.scp');
  const child = parseScp(await fetchBuf('Catz/Calico/SCP/CA.scp'), 'CA.scp');
  const before = child.actions.map((a) => a.poolOff);
  const m1 = mergeScp(parent, child), m2 = mergeScp(parent, child);
  assert.deepEqual(child.actions.map((a) => a.poolOff), before);
  assert.deepEqual(m1.actions.map((a) => a.poolOff), m2.actions.map((a) => a.poolOff));
});
