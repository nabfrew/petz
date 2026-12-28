// The Family Tree window and the pet menus' owner drawing (faithful/petdialogs.js) against tools/petdialogs.py.
// Fixtures: python tools/gen_shellbits_fixtures.py (gitignored); skipped when missing. The dialogs
// themselves are session cases (tools/fixtures_petdialogs.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import '../faithful/oberon.js';                             // first: the modules import each other
import { TreeView, treeOps, menuItemSize, menuItemOps } from '../faithful/petdialogs.js';

const FIX = new URL('../fixtures/shellbits/petdialogs.json', import.meta.url);
const skip = !(await access(FIX).then(() => true, () => false)) && 'no fixtures (tools/gen_shellbits_fixtures.py)';
const cases = skip ? null : JSON.parse(await readFile(FIX, 'utf8'));

test('Family Tree: the size, the scrolling and the drawing', { skip }, () => {
  for (const c of cases.trees) {
    const v = new TreeView(c.gens);
    assert.deepEqual(v.total, c.total);
    c.steps.forEach(([name, ...args], i) => {
      v[name](...args);
      const t = c.states[i], where = `${c.gens} generations, step ${i}`;
      assert.deepEqual([v.cur, v.max, [v.bar(0), v.bar(1)]], [t.cur, t.max, t.bars], where);
      assert.deepEqual(treeOps(v, c.root), t.ops, where);
    });
  }
});

test('the pet menus: item sizes and drawing', { skip }, () => {
  for (const c of cases.menus) {
    const [w, h] = menuItemSize(97, c.sel, c.pic);
    assert.deepEqual([w, h], c.size);
    assert.deepEqual(menuItemOps([0, 38, 150, 38 + h], c.data, c.sel, c.gray, c.pic), c.ops);
  }
});
