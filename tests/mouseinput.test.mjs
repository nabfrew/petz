// faithful/mouseinput.js: a page's pointer events as the messages of PetzApp::DoWndProc 0x00472D90, down to the
// buttons PrepareDrawFrame 0x00472BC0 samples (docs/reverse-engineering/notes/input.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MouseInput } from '../faithful/mouseinput.js';
import { SceneRun } from '../faithful/sceneanim.js';
import { ShlGlobals } from '../faithful/shell.js';

// a run that only samples: SceneRun's own input methods over a few fields
function setup(busy = () => false) {
  const run = Object.create(SceneRun.prototype);
  const log = [];
  Object.assign(run, { session: null, case: {}, beh: {}, shl: new ShlGlobals(), pending: null, down: false, rdown: false, ldbl: false,
    rdbl: false, at: null, button: false, button_prev: false, buttonPrev: false, lhist: Array(10).fill(0), rhist: Array(10).fill(0),
    chist: Array.from({ length: 10 }, () => [0, 0]), keysDown: new Set([0x26]), setCursorDrawPoint() {} });
  run.step = () => { run.prepareDrawFrame(); log.push([run.lhist[0], run.rhist[0], run.shl.b2EE]); };
  const on = run.activate;
  run.activate = (v) => { if (!v) on.call(run, v); else run.shl.f28 = 1; };        // (no cursor sprite here)
  const m = new MouseInput({ run: () => run, port: (e) => [e.clientX, e.clientY], busy, inside: (e) => !e.outside });
  let t = 0;
  const ev = (type, button, buttons, x = 100, y = 100, o = {}) => m.event({ type, button, buttons, clientX: x, clientY: y, timeStamp: t += 10, ...o });
  return { run, log, m, ev, wait: (ms) => { t += ms; } };
}
const down = (s, x, y) => s.ev('pointerdown', 0, 1, x, y);
const up = (s, x, y) => s.ev('pointerup', 0, 0, x, y);

test('a click pressed and released between two frames is lost (OB-260), one held over a frame is not', () => {
  const s = setup();
  down(s); up(s); s.run.step();
  assert.deepEqual(s.log, [[0, 0, 0]]);
  s.wait(1000);
  down(s); s.run.step(); up(s); s.run.step();
  assert.deepEqual(s.log.slice(1), [[1, 0, 0], [0, 0, 0]]);
});

test('the second press of a double click is no press (OB-262), the third is one again', () => {
  const s = setup();
  down(s); s.run.step(); up(s); s.run.step();
  down(s); s.run.step(); up(s); s.run.step();
  down(s); s.run.step();
  assert.deepEqual(s.log, [[1, 0, 0], [0, 0, 0], [0, 0, 1], [0, 0, 0], [1, 0, 0]]);
});

test('no double click: too late, too far, the other button', () => {
  for (const f of [(s) => { s.wait(500); down(s); }, (s) => down(s, 102, 100)]) {
    const s = setup();
    down(s); up(s); f(s); s.run.step();
    assert.deepEqual(s.log, [[1, 0, 0]]);
  }
  const s = setup();
  down(s); up(s); s.ev('pointerdown', 2, 2); s.ev('pointerup', 2, 0); down(s); s.run.step();
  assert.deepEqual(s.log, [[1, 0, 0]]);
});

test('both buttons held: the second one comes as a pointermove', () => {
  const s = setup();
  down(s); s.run.step();
  s.ev('pointermove', 2, 3); s.run.step();
  s.ev('pointermove', 0, 2); s.run.step();
  s.ev('pointerup', 2, 0); s.run.step();
  assert.deepEqual(s.log, [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]]);
});

test('a button pressed elsewhere in the page is not the game\'s, even dragged over it', () => {
  const s = setup();
  s.ev('pointerdown', 0, 1, 5, 5, { outside: true });
  s.ev('pointermove', -1, 1, 100, 100); s.run.step();
  s.ev('pointerup', 0, 0); s.run.step();
  assert.deepEqual(s.log, [[0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(s.run.at, [100, 100]);                 // the cursor is followed all the same
});

test('a button let go while a dialog is up stays down (OB-261); the next press runs a frame first', () => {
  let ui = false;
  const s = setup(() => ui);
  down(s); s.run.step();
  ui = true; up(s); down(s); up(s); ui = false;
  s.run.step();
  assert.deepEqual(s.log, [[1, 0, 0], [1, 0, 0]]);
  s.wait(1000);
  down(s); s.run.step();
  assert.deepEqual(s.log.slice(2), [[0, 0, 0], [1, 0, 0]]);
});

test('an inactive window samples no button; a click activates it first', () => {
  const s = setup();
  down(s); s.run.step();
  s.m.activate(false);
  assert.equal(s.run.keysDown.size, 0);
  s.run.step();
  s.m.activate(true); s.run.step();
  assert.deepEqual(s.log, [[1, 0, 0], [0, 0, 0], [1, 0, 0]]);
  up(s); s.m.activate(false); s.wait(1000);
  down(s); s.run.step();
  assert.deepEqual(s.log.slice(3), [[1, 0, 0]]);
});
