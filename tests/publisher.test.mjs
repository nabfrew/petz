// The Petz Publisher (faithful/publisher.js) against tools/publisher.py: random runs of the wizard over the templates.
// Fixtures: python tools/gen_shellbits_fixtures.py publisher (gitignored); templates: extract/extract.py
// --publisher; skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import '../faithful/oberon.js';                             // first: the modules import each other
import * as P from '../faithful/publisher.js';

const A = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/shellbits/publisher.json', A);
const have = (u) => access(u).then(() => true, () => false);
const skip = !(await have(FIX) && await have(new URL('Templates/', A))) && 'no fixtures or templates';
const manifest = skip ? null : JSON.parse(await readFile(new URL('manifest.json', A), 'utf8'));
const names = new Map((manifest?.Templates ?? []).map((n) => [`templates\\${n.replaceAll('/', '\\')}`.toLowerCase(), n]));
const md5 = (b) => createHash('md5').update(b).digest('hex');
const plain = (p) => (p.startsWith(`${P.APP}\\`) ? p.slice(P.APP.length + 1) : p).toLowerCase();

class Host {
  constructor(pets, extra) { this._pets = pets; this.extra = new Set(extra); }
  exists(p) {
    return this.extra.has(p) || names.has(plain(p))
      || (p.startsWith(`${P.APP}\\Adopted Petz\\`) && this._pets.includes(P.getFilename(p).slice(0, -4)));
  }
  pets() { return this._pets; }
  text(p) { return new Uint8Array(readFileSync(new URL(`Templates/${names.get(plain(p))}`, A))); }
  files(p) {
    const top = `${plain(p)}\\`;
    return [...names].filter(([k]) => k.startsWith(top)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, n]) => n.split('/').slice(1).join('\\'));
  }
}

function setControl(c, text, address, pet, picture, index, on) {
  if (!c.made || !c.enabled) return;
  if (c.kind === 'text') c.edit = text;
  else if (c.kind === 'link') { c.text = text; c.address = address; } else if (c.kind === 'picker') c.select(pet);
  else if (c.kind === 'image') c.shown = picture;
  else if (c.kind === 'choice') c.index = index;
  else if (c.kind === 'group') c.setEnabled(on);
}

function runCase(c, host) {
  const path = `${P.APP}\\Publisher Sessions\\${P.defaultSessionName(c.template)}`;
  let w = new P.Wizard(host, path, c.template);
  const files = (m) => [...m].map(([n, [k, v]]) => [n, k, k === 'text' ? md5(v) : v]);
  const steps = c.ops.map(([op, ...a]) => {
    let r = null;
    if (op === 'next') r = w.next();
    else if (op === 'back') w.back();
    else if ((op === 'set' || op === 'fill') && w.index < w.pages.length) {
      const page = w.pages[w.index];
      if (op === 'set') setControl(page[a[0] % page.length], ...a.slice(1));
      else for (const x of page) setControl(x, `Text of ${x.name}`, 'www.petz.com', c.pets.at(-1) ?? '', c.pics[0], 1, true);
    } else if (op === 'preview') r = w.previewRequirement() ?? files(w.preview());
    else if (op === 'session') r = md5(w.session());
    else if (op === 'reload') w = new P.Wizard(host, path, null, w.session());
    else if (op === 'output') { w.outputPath = a[0]; r = w.checkOutput(); } else if (op === 'finish') r = files(w.finish());
    return [r, w.index];
  });
  return { steps, messages: w.messages };
}

test('the wizard as tools/publisher.py', { skip }, () => {
  const cases = JSON.parse(readFileSync(FIX, 'utf8'));
  for (const [k, { case: c, want }] of cases.entries()) assert.deepEqual(runCase(c, new Host(c.pets, c.pics)), want, `case ${k}: ${c.template}`);
});

test('the shipped .ply files are read and written back', { skip }, () => {
  const plys = manifest.Templates.filter((n) => n.endsWith('.ply'));
  assert.equal(plys.length, 13);
  for (const n of plys) {
    const d = new Uint8Array(readFileSync(new URL(`Templates/${n}`, A))), files = P.readPly(d);
    assert.match(files[0][0], /\.pet$/);
    assert.equal(files.at(-1)[0], 'wallpaper');
    assert.deepEqual(P.plyBytes(files), d, n);
  }
  for (const bad of [[], [0, 1], new Array(40).fill(0)]) assert.throws(() => P.readPly(Uint8Array.from(bad)));
});
