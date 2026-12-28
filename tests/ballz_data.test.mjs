// BHD/BDT parser against the original data (skipped when data/ is not built).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { BallzLibrary } from '../faithful/ballz_data.js';

const ROOT = new URL('../data/', import.meta.url);
const have = await access(new URL('Catz_4_Rez/BHD/CAT.bhd', ROOT)).then(() => true, () => false);
const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test('CAT library header (values from tools/ballz.py)', { skip: !have && 'data not built' }, async () => {
  const lib = await new BallzLibrary('Catz_4_Rez', 'CAT', fetchBuf).load();
  assert.equal(lib.header.numBallz, 67);
  assert.equal(lib.header.numFrames, 16040);
  assert.equal(lib.header.numGroups, 493);
  assert.equal(lib.header.groupEnd[0], 21);
  assert.equal(lib.header.groupEnd[492], 16040);
  assert.deepEqual(lib.header.ballSize.slice(0, 4), [31, 31, 91, 102]);
  const f0 = await lib.frame(0);
  assert.deepEqual(f0.header, [-74, -267, -328, 72, 1, 147, 5]);
  assert.deepEqual(f0.balls[0], { x: 46, y: -57, z: 74, a: 0, b: 0 });
});

test('MOUSE frame 0 ball records', { skip: !have && 'data not built' }, async () => {
  const lib = await new BallzLibrary('Petz_4_Rez', 'MOUSE', fetchBuf).load();
  assert.equal(lib.header.numBallz, 16);
  const f0 = await lib.frame(0);
  assert.deepEqual(f0.balls[2], { x: 13, y: -4, z: 12, a: 2609, b: 253 });
  const last = await lib.frame(278);
  assert.equal(last.balls.length, 16);
});
