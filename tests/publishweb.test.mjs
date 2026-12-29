// The Publisher's page as files: faithful/zip.js, faithful/publishweb.js (page, garments, archive), faithful/plyplayer.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import '../faithful/oberon.js';                             // first: the modules import each other
import { makeZip, crc32 } from '../faithful/zip.js';
import { modernPage, modernise, garments, playerModules, playerScript } from '../faithful/publishweb.js';
import { createPlayer, stepPlayer, plyPet, placeToys } from '../faithful/plyplayer.js';
import { readPly, plyBytes } from '../faithful/publisher.js';
import { toText } from '../faithful/diary.js';
import { MsvcRand } from '../faithful/petmath.js';

const ASSETS = new URL('../data/', import.meta.url);
const have = await access(new URL('Templates', ASSETS)).then(() => true, () => false), skip = have ? false : 'no data';
const fetchBuf = async (p) => { const b = await readFile(new URL(p, ASSETS)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const fetchJson = async (p) => JSON.parse(await readFile(new URL(p, ASSETS), 'utf8'));
const io = have ? { fetchBuf, fetchJson, manifest: await fetchJson('manifest.json'), palette: await fetchJson('palette.json'), exeTables: await fetchJson('exe_tables.json') } : null;
const read = async (p) => new Uint8Array(await readFile(new URL(p, ASSETS)));
const source = (f) => readFile(new URL(`../faithful/${f}`, import.meta.url), 'utf8');
const templates = io?.manifest.Templates ?? [];
const plys = templates.filter((f) => f.endsWith('.ply'));

test('zip: every entry reads back', async () => {
  const entries = [['a/é.txt', new TextEncoder().encode('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')], ['a/none', new Uint8Array(0)], ['b.bin', Uint8Array.from({ length: 70000 }, (_, i) => (i * i) >> 3)]];
  const z = Buffer.from(await (await makeZip(entries)).arrayBuffer());
  let at = z.readUInt32LE(z.length - 22 + 16);
  assert.equal(z.readUInt16LE(z.length - 22 + 10), entries.length);
  for (const [name, b] of entries) {
    assert.equal(z.readUInt32LE(at), 0x02014B50);
    const [method, crc, size, raw, n] = [z.readUInt16LE(at + 10), z.readUInt32LE(at + 16), z.readUInt32LE(at + 20), z.readUInt32LE(at + 24), z.readUInt16LE(at + 28)];
    assert.equal(z.toString('utf8', at + 46, at + 46 + n), name);
    const local = z.readUInt32LE(at + 42), from = local + 30 + z.readUInt16LE(local + 26) + z.readUInt16LE(local + 28), part = z.subarray(from, from + size);
    assert.deepEqual(new Uint8Array(method === 8 ? inflateRawSync(part) : part), b);
    assert.equal(raw, b.length);
    assert.equal(crc, crc32(b) >>> 0);
    at += 46 + n + z.readUInt16LE(at + 30) + z.readUInt16LE(at + 32);
  }
});

test('the page for today\'s browsers: all live templates', { skip }, async () => {
  assert.equal(plys.length, 13);
  for (const f of plys) {
    const dir = f.slice(0, f.lastIndexOf('/') + 1), names = templates.filter((n) => n.startsWith(dir)).map((n) => n.slice(dir.length));
    const { html, players } = modernPage(toText(await read(`Templates/${dir}preview.html`)), names);
    assert.equal(players.length, 1, f);
    assert.equal(players[0][0].toLowerCase(), f.slice(dir.length).toLowerCase());
    assert.ok(!/<embed src|get the <a href="http:\/\/www\.petz\.com\/petzshop\/demos/i.test(html), f);
    assert.equal(html.match(/<canvas data-ply=/g).length, 1);
  }
});

// (the shipped files were made with an earlier list: they hold clothes of this Publisher's STRING 55)
test('the clothes a .ply carries: byte for byte those of the shipped files', { skip }, async () => {
  let n = 0;
  for (const f of plys) {
    const files = readPly(await read(`Templates/${f}`)), want = files.slice(1).filter(([name]) => name !== 'wallpaper');
    const got = await garments(io, [], files[0][1]);
    assert.deepEqual(got.map(([name]) => name), want.map(([name]) => name), f);
    got.forEach(([name, b], k) => assert.deepEqual(b, new Uint8Array(want[k][1]), `${f}: ${name}`));
    n += got.length;
  }
  assert.equal(n, 18);
});

test('a .ply with the pets of earlier previews (OB-626): the player takes the last, with its own wallpaper', { skip }, async () => {
  const [a, b] = await Promise.all(['Scrappy.ply', 'Pouncer.ply'].map(async (n) => readPly(await read(`Templates/${plys.find((f) => f.endsWith(n))}`))));
  assert.equal(plyPet(plyBytes([...a, ...b])).name, 'Pouncer.pet');
  assert.deepEqual(plyPet(plyBytes([...a, ...b])).wall, b.at(-1)[1]);
  assert.equal(plyPet(plyBytes([...a, b[0]])).wall, null);
});

const TOYS = new URL('../fixtures/shellbits/plytoys.json', ASSETS), noToys = await access(TOYS).then(() => false, () => 'no fixtures');
test('the toys\' places as tools/publisher.py, which tools/emu_plyplayer.py compares with the plug-in\'s own code', { skip: noToys }, async () => {
  for (const c of JSON.parse(await readFile(TOYS, 'utf8'))) {
    const rng = new MsvcRand(c.seed);
    let n = 0;
    assert.deepEqual(placeToys(c.area, c.toys, () => { n++; return rng.rand(); }), c.want);
    assert.equal(n, c.draws);
  }
});

test('the archive holds all that the player asks for, and the player runs from it alone', { skip }, async () => {
  const name = plys.find((f) => f.endsWith('Scrappy.ply')), ply = await read(`Templates/${name}`);
  const page = new TextEncoder().encode('<EMBED src="Scrappy.ply" TYPE="application/x-PFM Plugin" width=300 height=200 units=pixels>');
  const out = await modernise(new Map([['p.html', page], ['Scrappy.ply', ply]]), 'p.html', (b, size) => playerScript(io, b, size, source));
  assert.deepEqual([...out.keys()], ['p.html', 'Scrappy.ply', 'Scrappy.ply.js', 'petzplayer.js']);
  const js = new TextDecoder().decode(out.get('petzplayer.js'));
  assert.ok(/^[\x00-\x7F]*$/.test(js), 'plain ASCII: the page names no character set');
  const all = inflateRawSync(Buffer.from(/const DATA = '([^']*)'/.exec(js)[1], 'base64')), n = all.readInt32LE(0);
  const index = JSON.parse(all.toString('utf8', 4, 4 + n)), part = ([at, len]) => all.subarray(4 + n + at, 4 + n + at + len);
  for (const [f, text] of await playerModules(source)) assert.equal(part(index.modules[f]).toString('utf8'), text);
  for (const f of Object.keys(index.modules)) {
    for (const [, to] of part(index.modules[f]).toString('utf8').matchAll(/\bfrom\s*'petz\/([^']+)'/g)) assert.ok(to in index.modules, `${f}: ${to}`);
  }
  const only = { fetchBuf: async (p) => { assert.ok(Object.hasOwn(index.files, p), p); return Uint8Array.from(part(index.files[p])).buffer; } };
  only.fetchJson = async (p) => JSON.parse(new TextDecoder().decode(await only.fetchBuf(p)));
  Object.assign(only, { manifest: await only.fetchJson('manifest.json'), palette: await only.fetchJson('palette.json'), exeTables: await only.fetchJson('exe_tables.json') });
  const p = await createPlayer(only, plyBytes(readPly(ply)), [300, 200], { uptime: 17 }), seen = new Set();
  for (let k = 0; k < 600; k++) { stepPlayer(p); seen.add(JSON.stringify(p.pet.pos ?? p.pet.rect ?? k)); }
  assert.equal(p.ob.allPets().length, 1);
  assert.ok(seen.size > 1, 'the pet moves');
});

test('the toys are new ones with their adjectives, and a ball let go of by a moving hand slides', { skip }, async () => {
  const ply = await read(`Templates/${plys.find((f) => f.endsWith('Scrappy.ply'))}`), p = await createPlayer(io, ply, [500, 500], { uptime: 17 });
  const { run } = p.ob, toys = Object.values(run.props).filter((t) => t.toy), ball = toys.find((t) => t.toy === 'Rubber Star Ball');
  for (const t of toys) for (const k of [7, 9, 10]) assert.ok(t.vars.adj[k] > 0, `${t.toy}: adj[${k}] ${t.vars.adj[k]}`);
  const middle = () => [(ball.rect[0] + ball.rect[2]) / 2, (ball.rect[1] + ball.rect[3]) / 2];
  stepPlayer(p);
  let [x, y] = middle();
  const way = x > 250 ? -1 : 1;
  run.move(x, y); stepPlayer(p); run.press(x, y, 'left'); stepPlayer(p); stepPlayer(p);
  for (let k = 0; k < 6; k++) { run.move(x += way * 12, y); stepPlayer(p); }
  run.release(x += way * 12, y, 'left'); run.move(x, y); stepPlayer(p);
  const [from] = middle();
  for (let k = 0; k < 8; k++) stepPlayer(p);
  assert.ok((middle()[0] - from) * way > 40, `${from} -> ${middle()[0]}`);
});

// (last: the modules keep the files once loaded, and the archive is what a player asks for)
test('the toys lie anywhere in the page\'s window, whole; the pet\'s own ball only', { skip }, async () => {
  for (const [name, ball] of [['Scrappy.ply', 'Rubber Star Ball'], ['Pouncer.ply', 'Yarn Ball']]) {
    const ply = await read(`Templates/${plys.find((f) => f.endsWith(name))}`), places = new Set();
    for (const uptime of [17, 1700, 170000]) {
      const p = await createPlayer(io, ply, [400, 300], { uptime });
      const toys = Object.values(p.ob.run.props).filter((t) => t.toy);
      assert.deepEqual(toys.map((t) => t.toy), ['Milk Bottle', ball]);
      for (const { rect: [l, t, r, b] } of toys) {
        assert.ok(l >= 0 && t >= 0 && r <= 400 && b <= 300, `${l} ${t} ${r} ${b}`);
        places.add(`${l},${t}`);
      }
    }
    assert.equal(places.size, 6);
  }
});
