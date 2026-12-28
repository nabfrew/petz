// faithful/petfile.js against tools/petfile.py (byte for byte), and faithful/petinit.js's live pet <-> PetzInfo
// mapping against tools/petinit.py.  Fixture: python tools/petfile.py --fixtures
// (fixtures/petfile/cases.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPet, writePet, checkChecksums, asLoaded, seal, toJson, fromJson } from '../faithful/petfile.js';
import { PetzInfo, petzinfoFromSaved, personalityFromSaved, toPetzinfo, initNewPetSprite, N_TRICKS } from '../faithful/petinit.js';
import { BREED_INIT, TRICK_TABLES } from '../faithful/breedinit.js';

const FIX = fileURLToPath(new URL('../fixtures/petfile/cases.json', import.meta.url));
const have = existsSync(FIX);
const skip = !have && 'fixture not built (python tools/petfile.py --fixtures)';
const cases = have ? JSON.parse(readFileSync(FIX, 'utf8')) : [];
const unhex = (s) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
// tools/petfile.py's JSON form: tuples are lists, bytes {__b}
const norm = (x) => JSON.parse(JSON.stringify(toJson(x)));

for (const c of cases) {
  test(`petfile ${c.name}: read / write / checksums as tools/petfile.py`, { skip }, () => {
    const data = unhex(c.hex);
    const pet = readPet(data);
    assert.deepEqual(norm(pet), c.pet);
    assert.deepEqual(Buffer.from(writePet(pet)), Buffer.from(data));
    assert.deepEqual(checkChecksums(pet), c.checksums);
    if (pet.petzinfo !== null) {
      assert.deepEqual(norm(asLoaded(pet.petzinfo)), c.as_loaded);
      const again = seal(readPet(data));                       // a sealed pet stays sealed
      assert.deepEqual(Buffer.from(writePet(again)), Buffer.from(data));
    }
    const fromFix = fromJson(c.pet);                           // the fixture's dict writes the same bytes
    assert.deepEqual(Buffer.from(writePet(fromFix)), Buffer.from(data));
  });
  if (c.mapping) {
    test(`petinit ${c.name}: saved -> live pet -> PetzInfo == as loaded, same bytes`, { skip }, () => {
      const data = unhex(c.hex);
      const pet = readPet(data);
      const pi = new PetzInfo();
      petzinfoFromSaved(pi, pet.petzinfo);
      const b = { petzinfo: pi, bio: pet.petzinfo.pod.biorhythms.map((v) => ({ val: v })),
        personality: personalityFromSaved(pet.petzinfo) };
      const again = toPetzinfo(b);
      assert.deepEqual(norm(asLoaded(again)), c.as_loaded);
      assert.deepEqual(Buffer.from(writePet({ ...pet, petzinfo: again })), Buffer.from(data));
    });
  }
}

// The emulated InitNewPetSprite (tools/petinit.py emu_reference): srand(72621), the LoadScripts draw
class Rng {
  constructor(s) { this.s = s >>> 0; }
  rand() { this.s = (Math.imul(this.s, 214013) + 2531011) >>> 0; return (this.s >>> 16) & 0x7fff; }
}
for (const [breed, fem, dog, want] of [['Catz/Calico', 75, false, [3, 40, 83, 1, 101208]],
  ['Dogz/Mutt', 100, true, [3, 40, 83, 1, 103456]]]) {
  test(`petinit ${breed}: InitNewPetSprite as the Unicorn run of the original`, () => {
    const rng = new Rng(72621);
    rng.rand();
    const pi = new PetzInfo();
    initNewPetSprite(rng, pi, breed, dog, fem, [0, 0]);
    assert.deepEqual([pi.f8, pi.f1C, pi.f28, pi.f5BBA0, pi.f5BBBC], want);
    assert.equal(pi.tricks.length, N_TRICKS);
  });
}

test('breedinit: 22 breeds, female % 50 but Calico 75, ten hosts with InitBreedSprite', () => {
  const keys = Object.keys(BREED_INIT);
  assert.equal(keys.length, 22);
  for (const k of keys) assert.equal(BREED_INIT[k].initPet.female, k === 'Catz/Calico' ? 75 : 50);
  assert.equal(keys.filter((k) => BREED_INIT[k].initBreedSprite !== null).length, 10);
  assert.equal(TRICK_TABLES.length, 5);
});
