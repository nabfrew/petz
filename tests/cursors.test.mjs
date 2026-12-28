// The game's mouse pointers: XCursor::ChangeCursorImage 0x00434D10 and faithful/cursorimage.js (docs/reverse-engineering/notes/cursors.md).
// The random comparison with the original's own code: tools/emu_tests.py xcursor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import '../faithful/sceneanim.js';                              // (first: the modules import each other)
import { XCursor, SEQS, IMAGES, SYSTEM, ARROW, WAIT } from '../faithful/cursorsprite.js';
import { CursorImages, decodeCursor } from '../faithful/cursorimage.js';

const FILE = new URL('../data/cursors.json', import.meta.url);
const skip = !existsSync(FILE) && 'data not built (extract/extract.py)';
const data = skip ? {} : JSON.parse(readFileSync(FILE));
const shl = (o) => ({ f28: 1, f29: 0, f2B: 0, f274: 2, r2AC: [0, 0, 1024, 768], f2F8: 5, f2FC: 5, ...o });

test('every image a sequence asks for is one of the exe\'s 98 cursors', { skip }, () => {
  assert.deepEqual(new Set(Object.keys(data).map(Number)), IMAGES);
  assert.equal(IMAGES.size, 98);
  for (const s of SEQS) for (const t of s) assert.ok(IMAGES.has(t), `type ${t}`);
});

test('the pictures: black outline, white hand, no inverted pixel, the hot spot inside', { skip }, () => {
  for (const [t, c] of Object.entries(data)) {
    const px = decodeCursor(c), n = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) n[px[i + 3] === 0 ? 0 : px[i] ? 2 : 1]++;
    assert.ok(n.every((k) => k > 50), `type ${t}: ${n}`);
    assert.ok(c[0] < 32 && c[1] < 32);
  }
  assert.throws(() => decodeCursor([0, 0, 'f'.repeat(256), 'f'.repeat(256)]), /inverted/);
});

test('CSS: the hot spot, Windows\' own cursors, each picture made once', { skip }, () => {
  let made = 0;
  const im = new CursorImages(data, () => `u${++made}`);
  assert.equal(im.css(0), 'url("u1") 4 3, default');
  assert.equal(im.css(0), 'url("u1") 4 3, default');
  assert.equal(im.css(WAIT), 'wait');
  assert.ok(Object.keys(SYSTEM).every((t) => !im.css(t).startsWith('url')));
  assert.equal(new CursorImages({}).css(5), 'default');          // no cursors.json
});

test('ChangeCursorImage: another program in front, minimized, the screen saver, the mouse outside, no such cursor', () => {
  const s = shl(), x = new XCursor(s);
  assert.equal(x.classCursor, ARROW);
  x.jumpCutToCursor(5);
  assert.deepEqual([x.classCursor, x.f120], [5, 5]);
  for (const o of [{ f28: 0 }, { f29: 1 }, { f2B: 1 }]) {
    Object.assign(s, shl(o));
    x.jumpCutToCursor(4);
    assert.deepEqual([x.classCursor, x.f120, x.f11C], [5, 5, 4]);
  }
  Object.assign(s, shl({ f28: 0, f274: 5 }));                    // Desktop
  x.jumpCutToCursor(4);
  assert.equal(x.classCursor, 4);
  Object.assign(s, shl({ f2F8: 1024 }));
  x.jumpCutToCursor(1);
  assert.deepEqual([x.classCursor, x.f120], [1, 4]);             // the window class's only
  x.jumpCutToCursor(9);
  assert.equal(x.classCursor, 1);
});
