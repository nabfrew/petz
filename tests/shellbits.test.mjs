// The pets' portraits (faithful/headshot.js) and the wallpapers (faithful/shellmenu.js) against tools/headshot.py
// and tools/shellmenu.py.  Fixtures: python tools/gen_shellbits_fixtures.py (gitignored, derived from game data); skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import '../faithful/oberon.js';                             // first: the modules import each other
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { FrameData } from '../faithful/scriptvm.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { wallpaperTile, tileWindow } from '../faithful/shellmenu.js';
import { headShotDib, dibPixels, BACK, SHOWN_BACK } from '../faithful/headshot.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/shellbits/portraits.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const skip = !(await exists(new URL('manifest.json', ROOT)) && await exists(FIX)) && 'no fixtures (tools/gen_shellbits_fixtures.py)';
const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const fetchJson = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));

test('portraits: the DIB and rand() as tools/headshot.py', { skip }, async () => {
  const io = { fetchBuf, fetchJson, manifest: await fetchJson('manifest.json'), palette: await fetchJson('palette.json'),
    exeTables: await fetchJson('exe_tables.json') };
  const colors = makeColorTables(io.palette);
  const kit = async (lnz) => {
    const pd = await PetDrawer.create(io, lnz, { seed: 1, randSeed: 1, colors }), groups = new Map();
    for (const [g, p] of pd.bdtPaths()) groups.set(g, await fetchBuf(p));
    new FrameData(pd.xb, (g) => groups.get(g));          // the synchronous loader
    return pd;
  };
  for (const c of await fetchJson('../fixtures/shellbits/portraits.json')) {
    const pd = await kit(c.lnz), kid = c.baby ? await kit(c.baby) : null;
    const dib = headShotDib(pd, kid), what = `${c.lnz} ${c.baby ?? ''}`;
    assert.equal(dib.length, c.bytes, what);
    assert.equal(createHash('md5').update(dib).digest('hex'), c.md5, what);
    assert.deepEqual([pd.rng.s, kid ? kid.rng.s : null], c.rng, `${what}: rand state`);
    const { w, h, px } = dibPixels(dib);
    assert.deepEqual([w, h, px.includes(BACK), px[0]], [108, 80, false, SHOWN_BACK], what);
  }
});

test('wallpapers: the tile port and the window as tools/shellmenu.py', { skip }, async () => {
  const pal = loadGamePalette(await fetchJson('palette.json')), itable = buildITable(pal);
  const info = await fetchJson('shell/wallpaper.json'), md5 = (b) => createHash('md5').update(b).digest('hex');
  for (const c of await fetchJson('../fixtures/shellbits/wallpapers.json')) {
    const t = wallpaperTile(await fetchBuf(c.name in info ? `Wallpaper/${encodeURIComponent(c.name)}` : 'Petz_4/BITMAP/508.bmp'), pal, itable);
    assert.deepEqual([t.w, t.h, md5(t.img), md5(tileWindow(t, 1024, 768))], [c.w, c.h, c.tile, c.window], c.name);
  }
});
