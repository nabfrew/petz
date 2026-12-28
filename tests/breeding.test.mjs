// faithful/breeding.js against tools/breeding.py's unit check (fixed genomes, seeds 1..3): the JSON of
// `python tools/breeding.py --json` hashes to PY_SHA256.  The genetics themselves are checked
// against the original under Unicorn by `python tools/breeding.py --check`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unit, makeZygote, testGenome, getGamete, canMate } from '../faithful/breeding.js';
import { GenomeRand } from '../faithful/personality.js';

const PY_SHA256 = 'dd19043b16a1786686d6ecb49ff6860e676b57d5c85fbd02b5269210e6b95534';

test('zygotes = tools/breeding.py', () => {
  const s = JSON.stringify(unit(GenomeRand));
  assert.equal(createHash('sha256').update(s).digest('hex'), PY_SHA256);
});

test('a gamete is six draws, a zygote twelve', () => {
  const rng = new GenomeRand(7);
  getGamete(rng, testGenome(1));
  assert.equal(rng.draws, 6);
  makeZygote(rng, testGenome(1), testGenome(2));
  assert.equal(rng.draws, 18);
});

test('Mate needs two sexes', () => {
  const pet = (fem, cat = true) => ({ getAdjValue: () => 0, getIsCatz: () => cat, getIsDogz: () => false, getPetBiorhythm2: () => 50, f4904: -1,
    petzinfo: { f5BBA0: fem, f5BBA1: 0 } });
  assert.equal(canMate(pet(0), pet(0)), null);
  const a = pet(0), b = pet(1);
  assert.deepEqual(canMate(a, b), [b, a]);
  assert.equal(canMate(a, pet(1, false)), null);                 // (a Bunny is neither)
});
