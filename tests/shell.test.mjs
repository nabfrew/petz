// The shell's globals (faithful/shell.js) against tools/shell.py: DownloadInfo::LoadAll's lists in their
// qsort orders and CShlGlobals::LoadGlobals over a few registries. Fixture: python tools/shell.py
// --fixture (gitignored); skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { Downloads, ShlGlobals, Registry, getNewSessionID, CTOR_368 } from '../faithful/shell.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/shell/downloads.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/shell.py --fixture)';
const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const io = { fetchBuf, fetchJson: async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8')) };
const fix = have ? JSON.parse(await readFile(FIX, 'utf8')) : null;

for (const product of [0, 1, 2]) {
  test(`DownloadInfo::LoadAll, product ${product}, matches tools/shell.py`, { skip }, async () => {
    const d = await Downloads.load(io, product);
    const want = fix.downloads[String(product)];
    for (const k of ['areas', 'petz', 'toyz']) {
      assert.deepEqual(d[k].map((e) => [e.id, e.name, e.display, e.flags, e.module]), want[k], k);
    }
  });
}

test('CShlGlobals::LoadGlobals matches tools/shell.py', { skip }, () => {
  for (const g of fix.globals) {
    const shl = new ShlGlobals().loadGlobals(new Registry(structuredClone(g.values), null), g.product);
    for (const [k, v] of Object.entries(g.shl)) assert.deepEqual(shl[k], v, `${JSON.stringify(g.values)} ${g.product}: ${k}`);
  }
});

test('GetNewSessionID and the ctor +0x368', () => {
  assert.equal(CTOR_368, 210);
  assert.equal(getNewSessionID(1000), 1000);
  assert.equal(getNewSessionID(3000, [3000, 3002], [3001]), 3003);
  assert.equal(getNewSessionID(3000, [3001], [3000]), 3002);
});
