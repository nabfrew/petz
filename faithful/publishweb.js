// A finished Publisher page as files: the plan of publisher.js (Wizard.preview / finish) carried out, in the
// original's format or, the port's own, for today's browsers: there the plug-in's <EMBED> becomes
// a canvas with the port's engine in "petzplayer.js" and the .ply in "<name>.ply.js" beside it.

import { decodeSpecs } from './clothes.js';
import { readPet } from './petfile.js';
import { toBytes, toText } from './diary.js';
import { plyFiles, plyBytes, getFilename } from './publisher.js';
import { createPlayer, loadSounds, plyPet } from './plyplayer.js';
import { deflateRaw } from './zip.js';

export const PLAYER = 'petzplayer.js';
const TOY_MODULES = ['toybeh/Milk_Bottle.js', 'toybeh/Rubber_Star_Ball.js', 'toybeh/Yarn_Ball.js'];
const FIRST = ['oberon.js', 'plyplayer.js', ...TOY_MODULES];

// PlayerFileGenerator::ReadResources 0x0041D0B0: a worn garment that is not in STRING 55
// (`shipped`) -> "<STRING 1002>.clz", its CLZ, and every BMP resource
export async function garments(io, shipped, bytes) {
  const out = [];
  for (const s of decodeSpecs(readPet(bytes).petzinfo.lnz.clothing_specs)) {
    const name = getFilename(s?.dll ?? '');
    if (!name || shipped.includes(name)) continue;
    const dir = `Clothes/${name.replace(/\.[^.]*$/, '').replaceAll(' ', '_')}`;
    const [clz] = io.manifest[`${dir}/CLZ`] ?? [];
    if (!clz) throw new Error(`no ${name}`);             // STRING 56
    const strings = new TextDecoder().decode(await io.fetchBuf(`${dir}/STRING/63.txt`));
    out.push([`${/^1002\t(.*)$/m.exec(strings)[1].trim()}.clz`, new Uint8Array(await io.fetchBuf(`${dir}/CLZ/${clz}`))]);
    for (const f of io.manifest[`${dir}/BMP`] ?? []) {
      out.push([`${f.replace(/\.[^.]*$/, '')}.BMP`, new Uint8Array(await io.fetchBuf(`${dir}/BMP/${encodeURIComponent(f)}`))]);
    }
  }
  return out;
}

// plan -> Map path (with "/") -> bytes.  load(path) -> bytes; toJpeg(bytes) -> bytes
export async function realise(plan, { io, shipped, load, toJpeg }) {
  const out = new Map();
  for (const [name, [kind, what]] of plan) {
    out.set(name.replaceAll('\\', '/'), kind === 'text' ? what : kind === 'copy' ? await load(what)
      : kind === 'jpeg' ? await toJpeg(await load(what)) : plyBytes(await plyFiles(what, load, (b) => garments(io, shipped, b))));
  }
  return out;
}

// ---- for today's browsers
const EMBED = /<EMBED\s+src="([^"]*\.ply)"[^>]*?width=(\d+)\s+height=(\d+)[^>]*>/gi;
const PLUGIN = /To make (?:(?!To make )[^])*? come to life, get the <a href="http:\/\/www\.petz\.com\/petzshop\/demos\.asp">[^<]*<\/a>\.?/gi;
const escaped = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

// the page's text -> {html, players: [[ply, width, height]]}; names: the files beside it (PORT: a picture named in
// another case than its file is found by Windows only)
export function modernPage(html, names) {
  const real = new Map([...names].map((n) => [n.toLowerCase(), n])), players = [];
  html = html.replace(/\b(src|background)="([^"]*)"/gi, (all, attr, v) => (real.has(v.toLowerCase()) ? `${attr}="${real.get(v.toLowerCase())}"` : all));
  html = html.replace(EMBED, (_, ply, w, h) => {
    players.push([ply, +w, +h]);
    return `<canvas data-ply="${escaped(ply)}" width="${w}" height="${h}"></canvas>`
      + `<script src="${encodeURIComponent(`${ply}.js`)}"></script><script src="${PLAYER}"></script>`;
  });
  return { html: players.length ? html.replace(PLUGIN, '') : html, players };
}

export function base64(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x6000) s += btoa(String.fromCharCode(...b.subarray(i, i + 0x6000)));   // (whole triples)
  return s;
}
const ascii = (s) => JSON.stringify(s).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const plyScript = (name, bytes) => new TextEncoder().encode(`(window.PetzPly ??= {})[${ascii(name)}] = "${base64(bytes)}";\n`);

// the port's modules the player needs, their imports by the names "petz/<file>": Map file -> text.  source(file) -> text
export async function playerModules(source, first = FIRST) {
  const out = new Map(), todo = [...first];
  while (todo.length) {
    const name = todo.shift();
    if (out.has(name)) continue;
    const text = await source(name).catch((e) => { if (TOY_MODULES.includes(name)) return null; throw e; });
    if (text === null) continue;                         // (a toy without code of its own)
    out.set(name, text.replace(/\b(from|import)(\s*\(?\s*)'(\.\.?\/[^']+\.js)'/g, (_, word, gap, to) => {
      const file = new URL(to, `http://x/${name}`).pathname.slice(1);
      todo.push(file);
      return `${word}${gap}'petz/${file}'`;
    }));
  }
  return out;
}

// the many small files that every pet of the species needs, asked for side by side (one after the other takes most of
// a minute from a web server); io.fetchBuf keeps them
async function ahead(io, ply) {
  const host = readPet(plyPet(ply).bytes).loadinfo.load_type === 1 ? 'Dogz_4' : 'Catz_4';
  const todo = [`${host}_Rez/BDT`, `${host}_Snd/WAV`, 'Petz_4_Snd/WAV'].flatMap((d) => (io.manifest[d] ?? []).map((f) => `${d}/${f}`));
  await Promise.all(Array.from({ length: 16 }, async () => { while (todo.length) await io.fetchBuf(todo.pop()).catch(() => null); }));
}

// petzplayer.js for this pet: what the player asks for when it plays it is what goes in.  Only the first call after
// the modules were loaded is complete: they keep files (plyworker.js)
export async function playerScript(io, ply, size, source) {
  const files = new Map(), keep = (path, b) => { files.set(path, new Uint8Array(b)); return b; };
  const text = (v) => new TextEncoder().encode(JSON.stringify(v));
  const seen = { ...io, fetchBuf: async (path) => keep(path, await io.fetchBuf(path)) };
  seen.fetchJson = async (path) => JSON.parse(new TextDecoder().decode(await seen.fetchBuf(path)));
  await ahead(io, ply);
  await loadSounds(await createPlayer(seen, ply, size, { uptime: 17 }));
  await seen.fetchBuf('cursors.json').catch(() => files.set('cursors.json', text({})));
  files.set('manifest.json', text(Object.fromEntries(Object.entries(io.manifest).filter(([k]) => !['Templates', 'Web Fun Pack'].includes(k)))));
  files.set('palette.json', text(io.palette));
  files.set('exe_tables.json', text(io.exeTables));
  const index = { modules: {}, files: {} }, parts = [];
  let at = 0;
  const add = (to, name, b) => { to[name] = [at, b.length]; parts.push(b); at += b.length; };
  for (const [name, t] of await playerModules(source)) add(index.modules, name, new TextEncoder().encode(t));
  for (const [name, b] of files) add(index.files, name, b);
  const head = text(index), all = new Uint8Array(4 + head.length + at);
  new DataView(all.buffer).setInt32(0, head.length, true);
  all.set(head, 4);
  let o = 4 + head.length;
  for (const b of parts) { all.set(b, o); o += b.length; }
  const loader = await source('plyloader.js');
  return new TextEncoder().encode(loader.replace('@DATA@', base64(await deflateRaw(all))));
}

// the files of a page -> with the page made for today's browsers and the player beside it (the .ply stays too).
// player(ply, [w, h]) -> petzplayer.js's bytes
export async function modernise(files, page, player) {
  const out = new Map(files), { html, players } = modernPage(toText(files.get(page)), files.keys());
  out.set(page, toBytes(html));
  const [first] = players;
  if (!first) return out;
  for (const [ply] of players) if (files.has(ply)) out.set(`${ply}.js`, plyScript(ply, files.get(ply)));
  if (files.has(first[0])) out.set(PLAYER, await player(files.get(first[0]), first.slice(1)));
  return out;
}
