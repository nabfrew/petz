// The Travel Diary (faithful/diary.js) against tools/diary.py: whole runs of its dialog with the file they leave, and the
// pixels of its pictures.  Fixtures: python tools/gen_shellbits_fixtures.py diary (gitignored); skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readFile, readdir } from 'node:fs/promises';
import '../faithful/oberon.js';                             // first: the modules import each other
import * as D from '../faithful/diary.js';
import { runDiary } from '../tools/emu_diary.mjs';

const FIX = new URL('../fixtures/shellbits/diary.json', import.meta.url);
const skip = !(await access(FIX).then(() => true, () => false)) && 'no fixtures (tools/gen_shellbits_fixtures.py diary)';
const [fix] = skip ? [null] : JSON.parse(await readFile(FIX, 'utf8'));

test('the dialog and the file as tools/diary.py', { skip }, () => {
  for (const [k, { case: c, want }] of fix.runs.entries()) assert.deepEqual(runDiary(c), want, `run ${k}`);
});

test('the pictures as tools/diary.py', { skip }, () => {
  for (const [k, c] of fix.pictures.entries()) {
    const img = D.drawPicture(D.readDib(new Uint8Array(Buffer.from(c.bmp, 'base64'))));
    assert.equal(createHash('md5').update(new Uint8Array(img.buffer)).digest('hex'), c.md5, `picture ${k}`);
  }
});

test('Travel Diary.dat: the layout, no file, a file without pages', () => {
  const file = Buffer.from('01000000' + '05000000' + '612e626d70' + '02000000' + '6869' + '00000000' + '01000000' + '80', 'hex');
  const d = D.parseDiary(new Uint8Array(file));
  assert.deepEqual(d.pages.map((p) => [p.picture, p.comment]), [['a.bmp', 'hi'], ['', '€']]);
  assert.deepEqual(Buffer.from(D.diaryBytes(d)), file);
  for (const none of [null, new Uint8Array(0), new Uint8Array(4)]) assert.deepEqual(D.parseDiary(none), D.emptyDiary());   // [ORIG-BUG OB-620]
  assert.equal(D.readDib(null), 'none');
});

// extract/extract.py
const PACK = new URL('../data/Web%20Fun%20Pack/', import.meta.url);
const noPack = !(await access(PACK).then(() => true, () => false)) && 'no pages (extract/extract.py)';
test('the Web Fun Pack: every link of its pages leads to a file of that very name', { skip: noPack }, async () => {
  const files = new Set((await readdir(PACK, { recursive: true })).map((f) => f.replaceAll('\\', '/')));
  const missing = [];
  for (const f of files) {
    if (!/\.htm$/i.test(f)) continue;
    const text = (await readFile(new URL(encodeURI(f), PACK), 'latin1')).replace(/<!--[^]*?-->/g, '');
    for (const [, v] of text.matchAll(/(?<![\w-])(?:href|src|background)\s*=\s*"?([^"\s>]+)/gi)) {
      if (/^https:\/\/web\.archive\.org\/web\/\d+\/http:/.test(v)) continue;     // the companies' sites (extract/extract.py, SITES)
      assert.doesNotMatch(v, /^\w+:/, `${f}: an address`);
      const to = decodeURIComponent(new URL(v, new URL(encodeURI(f), 'http://x/')).pathname.slice(1));
      if (!v.startsWith('#') && !files.has(to)) missing.push(`${f}: ${v}`);
    }
  }
  assert.deepEqual([...new Set(missing)], ['html/help.htm: sound.htm']);      // (not on the discs either)
  assert.ok(files.has('intro.htm'));
});
