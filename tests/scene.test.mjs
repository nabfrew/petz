// Scene composition (faithful/scene.js + faithful/filmstrip.js) against the Python reference (tools/scene.py).
// Fixtures: python tools/gen_scene_fixtures.py (gitignored, derived from game data); skipped when
// data/ or the fixtures are missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { composeScene, fixZOrder } from '../faithful/scene.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { parseFlh } from '../faithful/filmstrip.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/scene/cases.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_scene_fixtures.py)';

const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const io = { fetchBuf, fetchJson: async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8')) };

let pal = null, itable = null;
const cases = have ? JSON.parse(await readFile(FIX, 'utf8')) : [];

for (const c of cases.length ? cases : [{ name: 'scene fixtures' }]) {
  test(`scene ${c.name} matches tools/scene.py`, { skip }, async () => {
    if (!pal) { pal = loadGamePalette(await io.fetchJson('palette.json')); itable = buildITable(pal); }
    const { port, order } = await composeScene(io, c.scene, structuredClone(c.state), pal, itable);
    assert.deepEqual(order.map((s) => s.id), c.order);
    assert.equal(createHash('md5').update(port.img).digest('hex'), c.md5);
  });
}

test('FixZOrder: overlapping unflagged sprites keep their order, flagged ones sort by bottom + z', () => {
  const a = { id: 'a', rect: [0, 0, 10, 50], z: 0, flag: false };
  const b = { id: 'b', rect: [5, 5, 15, 20], z: 0, flag: false };
  assert.deepEqual(fixZOrder([a, b]).map((s) => s.id), ['a', 'b']);
  assert.deepEqual(fixZOrder([{ ...a, flag: true }, b]).map((s) => s.id), ['b', 'a']);
  const c = { id: 'c', rect: [100, 0, 110, 10], z: 0, flag: false };    // separate: always compared
  assert.deepEqual(fixZOrder([a, c]).map((s) => s.id), ['c', 'a']);
  assert.deepEqual(fixZOrder([{ ...c, z: -50000 }, a]).map((s) => s.id), ['c', 'a']);
});

test('parseFlh reads the 40-byte frame records', () => {
  const buf = new ArrayBuffer(0x0c + 0x28);
  const v = new DataView(buf);
  v.setUint32(0, 0x65, true); v.setInt16(4, 1, true); v.setInt16(6, 30, true); v.setInt16(8, 20, true);
  [1, 2, 31, 22, 0, 0, 1024, 768].forEach((x, k) => v.setInt16(0x0c + 2 * k, x, true));
  'FireA'.split('').forEach((ch, k) => v.setUint8(0x0c + 0x10 + k, ch.charCodeAt(0)));
  v.setUint32(0x0c + 0x20, 6, true); v.setUint32(0x0c + 0x24, 64, true);
  const h = parseFlh(buf);
  assert.equal(h.numFrames, 1);
  assert.deepEqual(h.frames[0].bounds, [1, 2, 31, 22]);
  assert.equal(h.frames[0].comment, 'FireA');
  assert.equal(h.frames[0].flags, 6);
  assert.equal(h.frames[0].offset, 64);
});
