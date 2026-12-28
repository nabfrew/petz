// Custom scenes: which files are taken (faithful/shell.js isValidUserArea) and the sounds they carry (faithful/userscene.js).
// Built here, no game data needed; whole scenes: tools/fixtures_menus.py SCENES in tests/sceneanim_cases.mjs.
import '../faithful/oberon.js';                  // (first: the modules import each other in a circle)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidUserArea, findUserAreas, EDITOR_COPYRIGHT } from '../faithful/shell.js';
import { readScene, UserScene, BadScene, SOUND_DIR } from '../faithful/userscene.js';

const i32 = (...v) => Buffer.from(new Int32Array(v).buffer);
const str = (s) => Buffer.concat([i32(s.length), Buffer.from(s, 'latin1')]);
const zero = (n) => Buffer.alloc(n);
const surface = Buffer.concat([i32(1, 1), zero(2), i32(50, 0)]);

function scene(version, sounds = [], pad = 0) {
  return new Uint8Array(Buffer.concat([i32(version), str(EDITOR_COPYRIGHT), zero(1), str('me'), str(''), zero(1), str('Lab'), str(''), i32(1),
    zero(1), str(''), str(''), surface, zero(2), i32(0), i32(2, 3, 475, 1010, 460), zero(1), i32(0, 0, 0, 0, 0, 0), i32(0, 0, 0, 0),
    i32(15, 42, 62, 85), zero(1), ...sounds.map(([n, b]) => Buffer.concat([str('more'), str(n), i32(0x15AA7, b.length), Buffer.from(b)])),
    str('done'), zero(pad)]));
}

test('custom scenes: the numbers of 4.00 and 4.2 are taken, others and other files are not', () => {
  const files = new Map([['b.env', scene(0x44000004, [], 5000)], ['A.env', scene(0x44000007)], ['C.env', scene(0x44000005)],
    ['D.env', scene(0x04000007)], ['E.env', new Uint8Array(Buffer.from('MZ' + '\0'.repeat(80)))], ['F.txt', scene(0x44000007)], ['G.env', new Uint8Array(3)]]);
  assert.deepEqual(findUserAreas(files), ['A', 'b']);
  const wrong = scene(0x44000004);
  wrong[8] ^= 1;
  assert.equal(isValidUserArea(wrong), false, 'another copyright line');
});

test('custom scenes: zeros after "done" are not read; a file cut short is refused', () => {
  const a = readScene(scene(0x44000007)), b = readScene(scene(0x44000004, [], 5000));
  assert.deepEqual([a.version, b.version], [0x44000007, 0x44000004]);
  assert.deepEqual({ ...a, version: 0 }, { ...b, version: 0 });
  assert.throws(() => readScene(scene(0x44000004).subarray(0, 200)), BadScene);
});

test('custom scenes: a sound is found under the folder the Editor writes before its name', () => {
  const u = new UserScene('Lab', scene(0x44000004, [[SOUND_DIR + 'Water2.wav', [1, 2, 3]], [SOUND_DIR + 'Water2.wav', [4]], ['bare.wav', [5]]]));
  assert.deepEqual([...u.sound('Water2.wav')], [1, 2, 3]);
  assert.equal(u.sound('water2.wav'), undefined);
  assert.equal(u.sound('bare.wav'), undefined);
});
