// Each ballz toy has its own texture list: a garment's textures are appended to it (faithful/clothes.js attach) and read from
// its own first one on.  With one list for all CLOTHES items every hat wore the first one's texture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { MsvcRand } from '../faithful/petmath.js';
import { loadToyBallzKits, ToyBallz } from '../faithful/toyballz.js';
import { loadClothesKit, clothingOf, addTo, initFromFile } from '../faithful/clothes.js';

const ROOT = new URL('../data/', import.meta.url);
const have = await access(new URL('manifest.json', ROOT)).then(() => true, () => false);
const skip = !have && 'data not built (extract/extract.py)';
const io = {
  fetchBuf: async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  fetchJson: async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8')),
};

test('two hats of one session: each its own texture', { skip }, async () => {
  const toyBallz = await loadToyBallzKits(io, ['CLOTHES']);
  const run = { rng: new MsvcRand(1), statics: {}, toyBallz };
  const n = toyBallz.CLOTHES.textures.length;
  for (const name of ['Party Hat', 'Sorcerer Hat', 'Party Hat']) {
    const kit = await loadClothesKit(io, name);
    const body = new ToyBallz(run, {}, 'CLOTHES');
    body.build(1);
    const pd = body.drawer, info = addTo(clothingOf(pd.L), initFromFile(kit, 0, 2)[0], pd);
    assert.equal(pd.textures.length, pd.L.textureList.length, name);
    assert.ok(info.textures[0], name);
    assert.equal(pd.textures[info.cc], info.textures[0].gtex, name);
  }
  assert.equal(toyBallz.CLOTHES.textures.length, n);
});
