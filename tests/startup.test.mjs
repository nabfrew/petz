// PetzApp::Init's boxes (the ViaVoice warning, the intro pages): WinMain sets the frame timer after Init
// (0x00471B45), so no frame runs and none is counted behind them. CheckForPetToComeOut asks for a pet left
// in the playpen at the frames 1 and 0x38 only: a frame 1 behind a box would lose the first of two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { Oberon } from '../faithful/oberon.js';
import { Registry } from '../faithful/shell.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { PetSprite } from '../faithful/petsprite.js';

const ROOT = new URL('../data/', import.meta.url);
const have = await access(new URL('manifest.json', ROOT)).then(() => true, () => false);

test('start-up: no frame behind the boxes', { skip: !have && 'data not built (extract/extract.py)' }, async () => {
  const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const fetchJson = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
  const palette = await fetchJson('palette.json'), pal = loadGamePalette(palette);
  const io = { fetchBuf, fetchJson, manifest: await fetchJson('manifest.json'), palette, exeTables: await fetchJson('exe_tables.json') };
  const ob = await Oberon.create(io, { seed: 1, registry: new Registry(null, null), adopted: [], now: 946684800, reseed: 39,
    stage: 'dirty', pal, itable: buildITable(pal), kitFor: () => null, PetSprite, makePet: null, intro: true });
  assert.ok(ob.tasks.length, 'a box is up');
  for (let i = 0; i < 3; i++) assert.equal(ob.timerFrame(), null);
  assert.equal(ob.tick, 0);
  for (let i = 0; i < 9 && ob.tasks.length; i++) ob.answer(null);
  assert.equal(ob.tasks.length, 0);
  for (let i = 0; i < 3 && !ob.tick; i++) assert.notEqual(ob.timerFrame(), null, 'no timer message is skipped');   // the first may switch areas
  assert.deepEqual([ob.tick, ob.shl.f360, ob.shl.f4D8, ob.dlg.f34], [1, 1, 0, 0]);
});
