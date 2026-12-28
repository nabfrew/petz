// faithful/wav.js against Windows' ACM (tools/gen_wav_fixtures.py), every ADPCM file of the game
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { decodeAdpcm } from '../faithful/wav.js';
const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/wav/acm.json', ROOT);
const skip = !existsSync(FIX) && 'fixture not built (python tools/gen_wav_fixtures.py, on Windows)';
test('ADPCM files decode as by the ACM', { skip }, async () => {
  const ref = JSON.parse(await readFile(FIX));
  const bad = [];
  for (const [p, [n, sha]] of Object.entries(ref)) {
    const f = await readFile(new URL(p.split('/').map(encodeURIComponent).join('/'), ROOT));
    const o = decodeAdpcm(f.buffer.slice(f.byteOffset, f.byteOffset + f.length));
    if (o?.length !== n || createHash('sha1').update(new Uint8Array(o.buffer)).digest('hex') !== sha) bad.push([p, n, o?.length]);
  }
  assert.ok(Object.keys(ref).length > 3000);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} differ`);
});
