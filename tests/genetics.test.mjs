// faithful/genetics.js against tools/genetics.py: the looks chromosome (ConstructGenome's looks part),
// LnzInfo::Mate's phenotype, DoLnzMate and the mixed Linez texts for breed pairs; faithful/xsex.js
// against tools/xsex.py: XSex::MixTraits + Linez::StreamOut of random phenotypes (the full texts).
// Fixtures: python tools/genetics.py --fixture (gitignored); skipped when missing.  The original's
// MixNumericAllele / GetTraitValueFromLnz are checked under Unicorn by tools/genetics.py --check,
// MixTraits / StreamOut by tools/xsex.py --check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { GeneticsLib, buildLooks, breedLooksLnz, lnzMate, EYE_TABLE, Phenotype, mixTraits } from '../faithful/genetics.js';
import { fmtDouble } from '../faithful/xsex.js';
import { Genome, GenomeRand } from '../faithful/personality.js';
import { makeZygote } from '../faithful/breeding.js';
import { Downloads } from '../faithful/shell.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/genetics/cases.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/genetics.py --fixture)';
const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const io = { fetchBuf, fetchJson: async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8')) };
const cases = have ? JSON.parse(await readFile(FIX, 'utf8')) : [];
const MIX = new URL('../fixtures/genetics/mix.json', ROOT);
const mixes = have && await exists(MIX) ? JSON.parse(await readFile(MIX, 'utf8')) : [];
const latin1 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return s; };

test('the eye table', () => {
  assert.equal(EYE_TABLE.length, 93);
  assert.equal(EYE_TABLE.indexOf(120), 43);
});

test('ostream << double (%.6g)', () => {
  const want = [[0, '0'], [1.1, '1.1'], [-0.970143, '-0.970143'], [0.0995037, '0.0995037'],
    [-0.0705346, '-0.0705346'], [123456.7, '123457'], [1234567, '1.23457e+006'], [0.00001234, '1.234e-005'],
    [0.0001, '0.0001'], [1e-5, '1e-005'], [0.9999995, '1'], [100, '100']];
  for (const [v, s] of want) assert.equal(fmtDouble(v), s, String(v));
});

let lb = null, dls = null;
const getLib = async () => {
  if (lb === null) {
    lb = await GeneticsLib.create({ ...io, manifest: await io.fetchJson('manifest.json'), palette: await io.fetchJson('palette.json') });
    dls = (await Downloads.load(io, 2)).petz;
  }
  return lb;
};
for (const c of mixes.length ? mixes : [{ name: 'mix fixtures' }]) {
  test(`XSex::MixTraits ${c.name} matches tools/xsex.py`, { skip: !mixes.length && 'no mix.json' }, async () => {
    const L = await getLib();
    const ph = new Phenotype();
    ph.t = [...c.t];
    ph.seed = c.seed;
    for (const [p, sd] of c.anc) ph.anc.push(L.load(p, sd));
    const [, text] = mixTraits(ph, null, L);
    assert.equal(text, c.text);
  });
}
for (const c of cases.length ? cases : [{ mother: 'genetics', father: 'fixtures', seed: 0 }]) {
  test(`LnzInfo::Mate ${c.mother} x ${c.father} seed ${c.seed} matches tools/genetics.py`, { skip }, async () => {
    await getLib();
    const gs = [];
    [c.mother, c.father].forEach((m, i) => {
      const d = dls.find((x) => x.module === m);
      const g = new Genome();
      const r = new GenomeRand(c.seed + i);
      buildLooks(g, d.id, c.seed + i, lb.load(breedLooksLnz(m), c.seed + i), r, lb.pal);
      gs.push(g);
      assert.deepEqual([...g.a[2].map((a) => [a.value, a.spread]), r.s], c.looks[i], `${m}: the looks chromosome`);
    });
    const rng = new GenomeRand(c.seed + 2);
    const z = makeZygote(rng, gs[1], gs[0]);
    let n = 0;
    const reseed = () => { n++; rng.s = 4242 + n; };
    const r = lnzMate(rng, z.a[2], z.b[2], 99, dls, lb, reseed);
    const ph = r.phenotype;
    assert.deepEqual(z.a[2].map((a) => [a.value, a.spread]), c.zygote_a, 'the zygote (mutated)');
    assert.deepEqual(ph.t, c.t, 'traits');
    assert.deepEqual(ph.anc.map((a) => [a.portPath, a.portSeed]), c.anc, 'ancestors');
    assert.deepEqual(ph.ancBreed, c.anc_breed, 'ancestor breeds');
    assert.deepEqual([r.breed, r.module], [c.breed, c.module], 'breed');
    assert.deepEqual(r.clothing_list.map(([k, p]) => [k, latin1(p)]), c.library, 'library list');
    assert.equal(latin1(r.linez_1e274), c.adult, 'adult Linez text');
    assert.equal(latin1(r.linez_3c4e8), c.child, 'kitten Linez text');
    assert.deepEqual([n, rng.s, rng.draws], [c.reseeds, c.rng, c.draws], 'reseeds, stream, draws');
  });
}
