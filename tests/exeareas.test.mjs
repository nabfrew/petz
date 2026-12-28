// faithful/exeareas.js: Petz 4.scr's own side (start, Slide Show, options) against tools/exeareas.py
// (fixtures/exeareas.json, tools/gen_exeareas_fixtures.py).  The areas themselves: the "session:"
// cases of tools/fixtures_playpen.py in tests/sceneanim_cases.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import '../faithful/oberon.js';                           // (first: the modules import each other)
import { activateSsv, doSsvOptions } from '../faithful/exeareas.js';
import { Registry, ShlGlobals, SSvGlobals } from '../faithful/shell.js';

const FIX = new URL('../fixtures/exeareas.json', import.meta.url);
const skip = !existsSync(FIX) && 'fixtures not built (python tools/gen_exeareas_fixtures.py)';
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));

function session(c) {
  const bmp = (size) => {
    if (!size) return new TextEncoder().encode('BM');
    const b = new Uint8Array(34), dv = new DataView(b.buffer);
    dv.setInt32(18, size[0], true); dv.setInt32(22, size[1], true);
    return b;
  };
  const ob = { reg: new Registry(c.reg), slideshow: null, gone: [], storePix: new Map(c.pix.map((n, i) => [n, bmp(c.sizes[i])])),
    verifyPassword: c.password ? () => true : null, shl: new ShlGlobals(), ssv: new SSvGlobals(),
    timeNow: () => c.now, goToAreaByName(n) { this.gone.push(n); } };
  ob.shl.f2C = 1;
  ob.ssv.loadGlobals(ob.reg);
  return ob;
}

test('the screen saver program: how it starts, the slide show, the options', { skip }, () => {
  for (const [i, c] of JSON.parse(readFileSync(FIX)).entries()) {
    const ob = session(c);
    activateSsv(ob);
    const s = ob.slideshow;
    assert.deepEqual({ gone: ob.gone, show: s !== null, nag: !!s?.nag, fA: ob.ssv.fA }, c.start, `case ${i}`);
    if (s) s.at = [300, 200];                        // where the pointer is at the start
    c.ops.forEach(([kind, ...a], k) => {
      const got = kind === 'draw' ? [s.draw(a[0], ...c.win), s.nag ? s.nagPlace(a[0], ...c.win, 299, 200) : null] : s.message(kind, ...a);
      assert.deepEqual(plain(got), c.out[k], `case ${i} op ${k} ${kind}`);
    });
    if (s) assert.equal(s.rng.rand(), c.rand, `case ${i} draws`);
    const g = doSsvOptions(ob);
    assert.deepEqual(plain(g.next().value), c.ask, `case ${i} dialog`);
    g.next(c.answer);
    for (const [k, v] of Object.entries(c.saved)) assert.equal(ob.reg.get(k, null), v, `case ${i} ${k}`);
    assert.deepEqual([ob.ssv.f0, ob.ssv.f4, ob.ssv.f8, ob.ssv.f9], c.live, `case ${i}`);
  }
});
