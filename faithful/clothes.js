// Dressing pets: the CLZ clothing descriptions, the Clothing list on a pet's Linez, putting clothes on
// and taking them off, and the two clothing toy classes.  Asynchronous part: loadClothesKit(io, name) (called by SceneRun.loadToy for a Clothes/ item and by
// whoever dresses a pet) fetches the item's CLZ text, its textures (GameTexture, null when not found)
// and the clothing DLL table (data/clothes.json); everything else
// runs synchronously from the kits, as the game does inside a frame.
import { IStream, fixColor, LinezCache, lnzText } from './lnz.js';
import { HEAD_AREAS } from './pose.js';
import { xround } from './petmath.js';
import { findTextureFile, makeColorTables } from './pet.js';
import { loadScene, loadTextureBmp, GameTexture } from './render.js';
import { toyBase, toyDir } from './scene.js';
import { getDrawPoint } from './scenebeh/_engine.js';
import { GrabToy, toyRunClicksDropped, setGrabbing } from './toybeh/_grab.js';
import { CURSOR, F_ALL, M_ALL, Match, PetzMatch, getHostList, areaHost } from './spritesearch.js';
import { ToySprite3D } from './toybeh/_toy_sprite3d.js';
import { randomize } from './toyballz.js';
import { clothesHooks } from './clotheshooks.js';
import { makeGrabbable } from './closet.js';
import { createHeadShot } from './headshot.js';

// ClothingInfo::GetType 0x00401000: exact strcmp against the table 0x00618C54; 1 + index, else 17
export const TYPES = ['Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR', 'Tail', 'Hat',
  'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR', 'EarringL2', 'EarringR2'];
export const N_SPECS = 17;
export const SEED_BY_SPECIES = [3, 2, 5, 0];            // g_ClothingSeedBySpecies 0x00597730
const CLOTHED_AREAS = [0x13, 0x14];
const HOLD_MAGIC_FLAT = [0x80, 0x70];                  // Sprite_Clot_Flat::GetHoldMagic 0x00573B30
const E_PUT_ON = 0xF, E_TAKEN_OFF = 0x10;
const HEAD_SHOT = 0xF3;
const [B_BASE, B_X, B_Y, B_Z, B_COLOR, B_OUTCOL, B_FUZZ, B_GROUP, B_OUTLINE, B_SIZE, B_AREA, B_ADDGROUP, B_TEX] =
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const ADD_KEYS = ['base', 'x', 'y', 'z', 'color', 'outlineColor', 'fuzz', 'group', 'outline', 'ballSize',
  'bodyArea', 'addGroup', 'texture', 'sizeBaseBall'];
const newBall = () => [-1, 0, 0, 0, 0xF8, -1, 0, -1, -1, 0, 0x13, 0, -1, -1];

export const getType = (line) => { const i = TYPES.indexOf(line); return i >= 0 ? i + 1 : 17; };
const isEnd = (line) => line === null || line.toLowerCase() === 'end';
const cdiv = (a, b) => Math.trunc(a / b);
const clone = (o) => structuredClone(o);

class Cursor {                                          // LinezDict::GetNextLine 0x0040ECF0
  constructor(lines) { this.lines = lines; this.pos = 0; }
  next() { return this.pos >= this.lines.length ? null : this.lines[this.pos++]; }
}

// ------------------------------------------------------------------------------- kits (async)
const kits = new Map();
let table = null, colorTables = null;

export async function loadClothesKit(io, name) {
  if (kits.has(name)) return kits.get(name);
  if (!table) table = io.clothesTable ?? await io.fetchJson('clothes.json');
  const manifest = io.manifest ?? (io._manifest ??= await io.fetchJson('manifest.json'));
  const palette = io.palette ?? (io._palette ??= await io.fetchJson('palette.json'));
  const exe = io.exeTables ?? (io._exeTables ??= await io.fetchJson('exe_tables.json'));
  if (!colorTables) colorTables = makeColorTables(palette);
  const base = await toyBase(io, name);
  const dir = toyDir(name);
  const text = lnzText(await io.fetchBuf(`${dir}/CLZ/${base.toUpperCase()}.bin`));
  const kit = { name, base, dir, text, clz: `\\Art\\Sprites\\Toyz\\${base}\\${base}.clz`, tex: new Map() };
  // every texture line of both species' parses, resolved now (the parse is synchronous)
  const remap = [exe.remapA, exe.remapB];
  for (const sp of [2, 1]) {
    const c = new LinezCache(SEED_BY_SPECIES[sp]);
    c.parseFile(text, kit.clz);
    for (const sect of ['[Add Clothing]', '[Flat Clothing]']) {
      for (const ln of c.lines(sect)) {
        const tok = new IStream(ln).readWord('');
        if (!/\.bmp$/i.test(tok) || kit.tex.has(tok)) continue;
        let file = null;
        try { file = findTextureFile(tok, manifest, [dir]); } catch { kit.tex.set(tok, null); continue; }
        kit.tex.set(tok, { file, bmp: loadTextureBmp(await io.fetchBuf(file), colorTables.pal, colorTables.itable), remap });
      }
    }
  }
  kits.set(name, kit);
  return kit;
}

export const dllInfo = (name) => table[name];
export const isClothing = (name) => kits.has(name);

// ------------------------------------------------------------------------------- the CLZ parsers
// the textures of a pet's clothes, last first (parseTexture's `live`)
const liveTextures = (cl) => [...cl.flat, ...cl.add].flatMap((i) => i.textures.filter(Boolean)).reverse();

// Linez::ParseTexture 0x00448B30: `file flag [w[,] h]` until "end"; a texture that does not load: null.
// live: XTexture::XTiled::FindTiled 0x0046D490 gives a texture alive with the same name, size, remap and ramp, whatever
// library it came from (PORT: only the same pet's clothes are asked)
function parseTexture(cur, kit, live = []) {
  const out = [];
  let flag = 0;
  for (;;) {
    const ln = cur.next();
    if (ln === null) return out;
    const st = new IStream(ln);
    const tok = st.readWord('');
    if (tok.slice(0, 3).toLowerCase() === 'end') return out;
    flag = st.readInt(flag);
    let p1 = 256, p2 = 256;
    if (!st.eof()) { p1 = st.readInt(p1); st.skipComma(); p2 = st.readInt(p2); }
    const level = flag > 1 ? (flag >= 10 && flag < 150 ? Math.floor((flag - 10) / 10) : 0) : -1;
    const same = live.find((t) => t.file.toLowerCase() === tok.toLowerCase() && t.solid === flag > 0 && t.level === level && t.p1 === p1 && t.p2 === p2);
    if (same) { out.push({ ...same }); continue; }
    const k = kit ? kit.tex.get(tok) : null;
    if (!k) { out.push(null); continue; }
    out.push({ file: tok, flag, solid: flag > 0, level, p1, p2, dirs: [kit.dir],
      gtex: new GameTexture(k.bmp, flag, p1, p2, k.remap) });
  }
}

// PaintBallInfo::Parse 0x0044EDB0 after the ball number
function parsePaint(st) {
  const pb = { diameter: 0, dir: [0, 0, 0], color: 0, outlineColor: 0, fuzz: 0, outline: 0, group: -1, texture: -1, flag44: true };
  pb.diameter = st.readInt(pb.diameter); st.skipComma();
  for (let j = 0; j < 3; j++) { pb.dir[j] = st.readDouble(pb.dir[j]); st.skipComma(); }
  for (const k of ['color', 'outlineColor', 'fuzz', 'outline', 'group', 'texture']) { pb[k] = st.readInt(pb[k]); st.skipComma(); }
  if (!st.eof()) pb.flag44 = st.readInt(1) !== 0;
  pb.color = fixColor(pb.color);
  pb.outlineColor = fixColor(pb.outlineColor);
  pb.baseColor = pb.color;
  if ([-1, -4, -3].includes(pb.outline)) pb.outlineColor = -1;
  const [dx, dy, dz] = pb.dir;
  const n = Math.sqrt((dx * dx + dy * dy) + dz * dz);
  if (n === 0) pb.dir = [NaN, NaN, NaN];
  else { const k = 1.0 / n; pb.dir = pb.dir.map((d) => k * d); }
  return pb;
}

// A zero-filled LinezInfo (ZeroLineSpecs 0x00408470: memset(p, 0, n * 0x28))
export const zeroLineSpec = () => ({ start: 0, end: 0, fuzz: 0, color: 0, leftColor: 0, rightColor: 0,
  startThick: 0, endThick: 0, field20: 0, field24: false });

// Linez::ParseALineSpec(info, stream, after, thick) 0x0044D600
export function parseLineSpec(st, after = false, thick = 100) {
  const li = { start: 0, end: 0, fuzz: 0, color: -1, leftColor: 244, rightColor: 244, startThick: thick, endThick: thick };
  li.start = st.readInt(0); st.skipComma();
  li.end = st.readInt(0); st.skipComma();
  for (const k of ['fuzz', 'color', 'leftColor', 'rightColor', 'startThick', 'endThick']) { li[k] = st.readInt(li[k]); st.skipComma(); }
  let a = st.readInt(-2); st.skipComma();
  const b = st.readInt(-1);
  if (a === -2) a = li.leftColor === -1 && li.rightColor === -1 ? -1 : 0;
  li.field20 = a;
  li.field24 = b === -1 ? after : b !== 0;
  for (const k of ['color', 'leftColor', 'rightColor']) li[k] = fixColor(li[k]);
  return li;
}

function newInfo(kind) {
  const d = { kind, type: 0, dll: '', clz: '', xb: null, cc: -1, textures: [] };
  if (kind === 'flat') Object.assign(d, { dc: -1, recs: [], saved: [], lines: [], saved_lines: [] });
  else Object.assign(d, { attach: [0, 0x100, 0x100, 0], nballs: -1, nlines: -1, copy_from: [], balls: [], lines: [],
    bstart: -1, bn: -1, lstart: -1, ln: -1 });
  return d;
}

// FlatClothingInfo::Parse 0x00402650
function parseFlat(cur, kit, warn, live) {
  let ln = cur.next();
  if (isEnd(ln)) return null;
  const info = newInfo('flat');
  info.type = getType(ln);
  info.textures = parseTexture(cur, kit, live);
  while (!isEnd(ln = cur.next())) {
    const st = new IStream(ln);
    const v = [];
    // PORT: the locals (Parse's frame, loop-carried) are uninitialised on a failed read: 0 here (no
    // record of the game's items fails one)
    for (let k = 0; k < 8; k++) { v.push(st.readInt(0)); if (k < 7) st.skipComma(); }
    if (st.failed()) warn(`ball record ${JSON.stringify(ln)}: a read failed (the original keeps stack garbage)`);
    const c = fixColor(v[1]), o = fixColor(v[2]);
    info.recs.push({ ball: v[0], color: c, color2: c, outCol: o, fuzz: v[3], outType: v[4], sizeDiff: v[5],
      pgroup: v[6], texture: v[7], paint: [] });
  }
  while (!isEnd(ln = cur.next())) {
    const st = new IStream(ln);
    const ball = st.readInt(0);
    st.skipComma();
    let idx = info.recs.findIndex((r) => r.ball === ball);
    if (idx < 0) idx = info.recs.length;
    const pb = parsePaint(st);
    if (idx < info.recs.length) info.recs[idx].paint.push(pb);
    else warn(`paint ball ${ball}: no ballinfo record`);
  }
  while (!isEnd(ln = cur.next())) {
    const li = parseLineSpec(new IStream(ln), false, 100);
    li.idx = -1;
    info.lines.push(li);
  }
  return info;
}

// AddClothingInfo::Parse 0x004035E0
function parseAdd(cur, kit, warn, live) {
  let ln = cur.next();
  if (isEnd(ln)) return null;
  const info = newInfo('add');
  info.type = getType(ln);
  info.attach[0] = info.type;
  info.textures = parseTexture(cur, kit, live);
  ln = cur.next();
  let st = new IStream(ln ?? '');
  const a = info.attach;
  a[1] = st.readInt(a[1]); st.skipComma();
  a[2] = st.readInt(a[2]); st.skipComma();
  a[3] = st.readInt(a[3]); st.skipComma();
  if (!st.eof()) { info.nballs = st.readInt(info.nballs); st.skipComma(); info.nlines = st.readInt(info.nlines); }
  while (!isEnd(ln = cur.next())) {
    st = new IStream(ln);
    const r = newBall();
    for (const k of [B_BASE, B_X, B_Y, B_Z, B_COLOR, B_OUTCOL, B_FUZZ, B_GROUP, B_OUTLINE, B_SIZE, B_TEX]) {
      r[k] = st.readInt(r[k]); st.skipComma();
    }
    r[B_COLOR] = fixColor(r[B_COLOR]);
    r[B_OUTCOL] = fixColor(r[B_OUTCOL]);
    info.copy_from.push(-1);
    info.balls.push(r);
  }
  while (!isEnd(ln = cur.next())) info.lines.push(parseLineSpec(new IStream(ln), false, 100));
  if (info.nballs < 0) info.nballs = info.balls.length;
  if (info.nlines < 0) info.nlines = info.lines.length;
  let k = info.lines.length;
  while (!isEnd(ln = cur.next())) {
    st = new IStream(ln);
    k = st.readInt(k);
    st.skipComma();
    if (k >= 0 && k < info.copy_from.length) info.copy_from[k] = st.readInt(info.copy_from[k]);
    else warn(`copy-from ball ${k} out of range`);
  }
  return info;
}

// ClothingInfo::InitFromFile(clz, dll, type, species, lib) 0x00401720 -> [info] (its SetupCache ends in
// Randomize: the caller's)
export function initFromFile(kit, typ, species, warn = () => {}, live = []) {
  const c = new LinezCache(SEED_BY_SPECIES[species]);
  c.parseFile(kit.text, kit.clz);
  let parse, sect;
  if (c.has('[Add Clothing]')) { parse = parseAdd; sect = '[Add Clothing]'; } else if (c.has('[Flat Clothing]')) { parse = parseFlat; sect = '[Flat Clothing]'; } else return [];
  const cur = new Cursor(c.lines(sect));
  const out = [];
  for (;;) {
    const info = parse(cur, kit, warn, live);
    if (!info) break;
    info.clz = kit.clz.slice(0, 127);
    info.dll = dllPath(kit.name).slice(0, 63);
    if (typ === 0 || info.type === typ) out.push(info);
  }
  return out;
}

export const dllPath = (name) => `\\Resource\\Clothes\\${name}.clo`;
export function dllName(path) {
  const b = path.replace(/\//g, '\\').split('\\').pop();
  return b.toLowerCase().endsWith('.clo') ? b.slice(0, -4) : b;
}

// ------------------------------------------------------------------------------- the Clothing list
export class Clothing {                                 // Linez+0x3218
  constructor() { this.flat = []; this.add = []; this.flags = new Array(512).fill(0); }

  // Clothing::Clothing(const &) 0x00404E30 (Linez::Copy): copies of both lists' items, none worn,
  // the flags 0 (the source is the adult Linez's, whose items are never worn)
  copy() {
    const c = new Clothing();
    c.flat = this.flat.map(copyInfo);
    c.add = this.add.map(copyInfo);
    return c;
  }
}

export function clothingOf(L) {
  if (!L.clothing) {
    L.clothing = new Clothing();
    L.nLinesOrig = L.lineSpecs.length;                  // Linez+0x37CC
    L.nAddOrig = L.numAddBallz;                         // Linez+0x10
  }
  return L.clothing;
}

function removeTextures(info) {
  const pd = info.xb, tl = pd.L.textureList, gt = pd.textures;
  const n = info.textures.length, cc = info.cc;
  if (cc + n < tl.length) { for (let k = cc; k < cc + n; k++) { tl[k] = null; gt[k] = null; } } else { tl.length = cc; gt.length = cc; }
}

function clearBeingWorn(info) {
  info.xb = null;
  info.cc = -1;
  if (info.kind === 'add') info.bstart = info.bn = info.lstart = info.ln = -1;
}

const doPutOn = (info) => (info.kind === 'flat' ? flatDoPutOn(info) : addDoPutOn(info));
const doTakeOff = (info) => (info.kind === 'flat' ? flatDoTakeOff(info) : addDoTakeOff(info));

export function getBaseBall(info) {
  if (info.kind === 'flat') return info.recs.length ? info.recs[0].ball : 0;
  return info.balls.length ? Math.abs(info.balls[0][B_BASE]) : 0;
}

function attach(info, pd) {
  const L = pd.L;
  info.cc = L.textureList.length;
  for (const t of info.textures) { L.textureList.push(t); pd.textures.push(t ? t.gtex : null); }
  info.xb = pd;
  doPutOn(info);
}

function copyInfo(info) {
  const { xb, textures, ...rest } = info;
  const c = clone(rest);
  c.textures = textures;
  c.xb = null;
  return c;
}

// Clothing::AddTo(info, xb) 0x00404AB0
export function addTo(cl, info, pd) {
  removeSlot(cl, info.type);
  info = copyInfo(info);
  (info.kind === 'flat' ? cl.flat : cl.add).push(info);
  if (pd) attach(info, pd);
  return info;
}

// Clothing::RemoveSlot(type) 0x004047E0
export function removeSlot(cl, typ) {
  for (const lst of [cl.flat, cl.add]) {
    const i = lst.findIndex((q) => q.type === typ);
    if (i < 0) continue;
    const info = lst[i];
    if (info.xb) { removeTextures(info); doTakeOff(info); clearBeingWorn(info); }
    lst.splice(i, 1);
  }
}

// Clothing::TakeOffAll 0x004045C0
export function takeOffAll(cl) {
  const pd = (cl.flat.length ? cl.flat[0].xb : null) || (cl.add.length ? cl.add[0].xb : null);
  let any = false;
  for (const info of [...cl.flat, ...cl.add]) {
    if (info.xb) { removeTextures(info); doTakeOff(info); clearBeingWorn(info); any = true; }
  }
  if (any && pd) clothesAddBallzChanged(pd);
  cl.flags.fill(0);
  return pd;
}

// Clothing::PutOnAll(xb, reload) 0x004042D0
export function putOnAll(cl, pd, reload = false) {
  let any = false;
  for (const info of [...cl.flat, ...cl.add]) if (!info.xb) { attach(info, pd); any = true; }
  if (any && !reload) clothesAddBallzChanged(pd);
}

// ------------------------------------------------------------------------------- Flat
function group(L, g) {
  if (g < 0) return -1;
  const u = L.unusedColorAreas;
  const v = g < u.length ? u[g] : -1;
  if (v < 0) return u.length < 1 ? 0 : u[g % u.length];
  return v;
}

const tex = (info, t) => (t < 0 || t >= info.textures.length || info.textures[t] === null ? -1 : info.cc + t);

// the add ball record i, also one of the pet's own that RemoveXtraBallz counted off (OB-600)
function addBallAt(L, i) { return L.addBalls[i] ?? L.ownDropped[i]; }

// FlatClothingInfo::DoPutOn 0x00402C50
function flatDoPutOn(info) {
  const pd = info.xb, L = pd.L, nb = pd.xb.nb;
  const cl = clothingOf(L);
  if (L.species === 0) return;
  const recs = info.recs;
  info.dc = recs.length;
  const where = new Map();
  recs.forEach((r, i) => where.set(r.ball, i + 1));
  for (let i = 10; i < L.nAddOrig; i++) {
    const k = (where.get(addBallAt(L, i).base) ?? 0) - 1;
    if (k > 0) { const r = clone(recs[k]); r.ball = nb + i; recs.push(r); }
  }
  info.saved = recs.map((r) => {
    const b = r.ball;
    return { ball: b, color: L.color[b], color2: L.baseColor[b], outCol: L.outlineColor[b], fuzz: L.fuzz[b],
      outType: L.outlineType[b], sizeDiff: L.sizeDiff[b], pgroup: L.group[b], texture: L.ballTexture[b],
      paint: clone(L.paintBallz[b]) };
  });
  for (const r of recs) {
    const b = r.ball;
    L.color[b] = r.color;
    L.baseColor[b] = r.color2;
    L.outlineColor[b] = r.outCol;
    L.fuzz[b] = r.fuzz;
    L.outlineType[b] = r.outType;
    L.sizeDiff[b] += r.sizeDiff;
    L.group[b] = group(L, r.pgroup);
    L.ballTexture[b] = tex(info, r.texture);
    cl.flags[b] = 1;
    L.paintBallz[b] = clone(r.paint);
    for (const pb of L.paintBallz[b]) { pb.texture = tex(info, pb.texture); pb.group = group(L, pb.group); }
  }
  info.saved_lines = new Array(info.lines.length).fill(null);
  info.lines.forEach((lp, i) => {
    lp.idx = -1;
    for (let j = 0; j < L.nLinesOrig; j++) {
      const s = L.lineSpecs[j];
      const ends = [lp.start, lp.end];
      if (ends.includes(s.start) && ends.includes(s.end)) {
        lp.idx = j;
        info.saved_lines[i] = { ...s };
        const { idx, ...spec } = lp;
        L.lineSpecs[j] = { ...spec };
        break;
      }
    }
  });
  fixupLines(L);
}

// FlatClothingInfo::DoTakeOff 0x004032F0
function flatDoTakeOff(info) {
  const L = info.xb.L;
  const cl = clothingOf(L);
  if (L.species === 0) return;
  info.recs.forEach((r, i) => {
    const sv = info.saved[i];
    if (!sv) return;
    const b = r.ball;
    L.color[b] = sv.color;
    L.baseColor[b] = sv.color2;
    L.outlineColor[b] = sv.outCol;
    L.fuzz[b] = sv.fuzz;
    L.outlineType[b] = sv.outType;
    L.sizeDiff[b] = sv.sizeDiff;
    L.group[b] = sv.pgroup;
    L.ballTexture[b] = sv.texture;
    L.paintBallz[b] = clone(sv.paint);
    cl.flags[b] = 0;
  });
  info.recs.length = Math.min(info.recs.length, Math.max(info.dc, 0));
  info.dc = -1;
  info.lines.forEach((lp, i) => {
    if (lp.idx >= 0) { L.lineSpecs[lp.idx] = { ...info.saved_lines[i] }; lp.idx = -1; }
  });
  fixupLines(L);
}

// Linez::FixupLines 0x0044D9C0
function fixupLines(L) {
  L.ballLines = Array.from({ length: 512 }, () => []);
  L.lineSpecs.forEach((s, i) => {
    if (s.start < 0) return;
    for (const b of [s.start, s.end]) if (b >= 0 && b < 512) L.ballLines[b].push(i & 0xff);
  });
}

// ------------------------------------------------------------------------------- Add
// AddClothingInfo::DoPutOn 0x00403DC0
function addDoPutOn(info) {
  const pd = info.xb, L = pd.L, nb = pd.xb.nb;
  const balls = info.balls.map((r) => [...r]);
  const lines = info.lines.map((li) => ({ ...li }));
  balls.forEach((r, k) => {
    if (k === 0) {
      r[B_BASE] = Math.abs(r[B_BASE]);
      if (L.species === 0) r[B_BASE] = r[B_X] = r[B_Y] = r[B_Z] = 0;
      if (r[B_BASE] >= nb) {
        const p = addBallAt(L, r[B_BASE] - nb);
        r[B_BASE] = p.base; r[B_X] += p.x; r[B_Y] += p.y; r[B_Z] += p.z;
      }
    } else {
      const p = balls[r[B_BASE]];
      r[B_BASE] = p[B_BASE]; r[B_X] += p[B_X]; r[B_Y] += p[B_Y]; r[B_Z] += p[B_Z];
    }
    if (HEAD_AREAS.has(L.bodyArea[r[B_BASE]])) r[B_AREA] = 0x14;
    if (L.species === 0) {
      for (const f of [B_COLOR, B_OUTCOL]) { const c = r[f]; if (c > 9 && c < 0x96) r[f] = (cdiv(c - 10, 10) * 5 + 5) * 2 + 2; }
    }
    r[B_GROUP] = group(L, r[B_GROUP]);
    r[B_TEX] = tex(info, r[B_TEX]);
    const cf = k < info.copy_from.length ? info.copy_from[k] : -1;
    if (L.species !== 0 && cf >= 0) { r[B_COLOR] = L.color[cf]; r[B_GROUP] = L.group[cf]; }
  });
  if (L.species !== 0) {
    let n = info.nballs;
    // the counts cut or padded (0x004040AC..0x00404166): new records zero-filled (0x00408510 /
    // ZeroLineSpecs 0x00408470)
    if (n < balls.length) balls.length = n; else while (balls.length < n) balls.push(new Array(14).fill(0));
    n = info.nlines;
    if (n < lines.length) lines.length = n; else while (lines.length < n) lines.push(zeroLineSpec());
  }
  info.bn = balls.length;
  info.ln = lines.length;
  const [bs, ls] = addXtraBallz(pd, info.attach, balls, lines);
  if (bs !== null) info.bstart = bs;
  if (ls !== null) info.lstart = ls;
}

// AddClothingInfo::DoTakeOff 0x00404230
function addDoTakeOff(info) { removeXtraBallz(info.xb.L, info.bstart, info.bn, info.lstart, info.ln); }

function freeRun(n, lo, hi, free) {
  let i = lo;
  while (i < hi) {
    while (!free(i)) { i++; if (i >= hi) return i; }
    let j = i;
    while (j < hi) { if (!free(j) || n <= j - i + 1) break; j++; }
    if (j >= hi || (n <= j - i + 1 && free(j))) return i;
    i = j + 1;
  }
  return i;
}

function abDict(r, index) {
  const d = {};
  ADD_KEYS.forEach((k, i) => { d[k] = r[i]; });
  d.index = index;
  d.declaredBase = r[B_BASE];
  return d;
}

// Linez::AddXtraBallz 0x0044D0A0 -> [bstart, lstart] (null: not written)
function addXtraBallz(pd, att, balls, lines) {
  const L = pd.L, nb = pd.xb.nb;
  const n = balls.length;
  if (n <= 0) return [null, null];
  const abl = L.addBalls;
  const s = freeRun(n, L.nAddOrig, abl.length, (i) => abl[i].bodyArea === 0);
  fixupAddBalls(pd, att, balls, s);
  L.numAddBallz = abl.length;
  initAddedBallzRange(L, s, n);
  fixupBodyAreas(L);
  const sp = L.lineSpecs;
  const ls = freeRun(lines.length, L.nLinesOrig, sp.length, (i) => sp[i].start < 0);
  lines.forEach((li, k) => {
    const d = { ...li };
    d.start += nb + s;
    d.end += nb + s;
    if (ls + k < sp.length) sp[ls + k] = d; else sp.push(d);
    for (const b of [d.start, d.end]) if (b >= 0 && b < 512) L.ballLines[b].push((ls + k) & 0xff);
  });
  return [s, ls];
}

// Linez::FixupAddBalls 0x0044CDB0
function fixupAddBalls(pd, att, balls, start) {
  const L = pd.L, xb = pd.xb, nb = xb.nb;
  const b0 = balls[0];
  const real = L.species === 0 ? att[3] : cdiv(xb.base[b0[B_BASE]] + L.sizeDiff[b0[B_BASE]], 2);
  const d4 = att[2] / L.defaultScales[1];
  let d3 = real / ((att[3] + b0[B_SIZE]) * d4 - b0[B_SIZE] * d4);
  const adj = Object.values(L.clothingAdjust).find((a) => a.slot === att[0]) ?? null;
  if (adj) d3 *= adj.scale;
  const d5 = d3 * (att[1] / L.defaultScales[0]);
  balls.forEach((r0, k) => {
    const i = start + k;
    L.omit[nb + i] = false;
    const r = [...r0];
    r[B_X] = xround(r[B_X] * d5);
    r[B_Y] = xround(r[B_Y] * d5);
    r[B_Z] = xround(r[B_Z] * d5);
    if (adj) { r[B_X] += adj.offset[0]; r[B_Y] += adj.offset[1]; r[B_Z] += adj.offset[2]; }
    r[B_SIZE] = xround(r[B_SIZE] * d3 * d4);
    const d = abDict(r, nb + i);
    if (i < L.addBalls.length) L.addBalls[i] = d;
    else {
      // +0xC = max(+0xC, start + n) at 0x0044D155: the pet's own records that RemoveXtraBallz counted off are in again, as they were
      while (L.addBalls.length < i) L.addBalls.push(L.ownDropped[L.addBalls.length]);
      L.addBalls.push(d);
    }
    if (nb + i < 512) L.ballLines[nb + i] = [];
  });
}

// Linez::InitAddedBallz(start, n) 0x0044D400
function initAddedBallzRange(L, start, n) {
  const nb = L.numBallz;
  for (let i = start; i < start + n; i++) {
    const ab = L.addBalls[i], b = nb + i;
    if (b < 0 || b >= 512) continue;
    L.color[b] = L.baseColor[b] = ab.color;
    L.outlineColor[b] = ab.outlineColor;
    L.fuzz[b] = ab.fuzz;
    L.group[b] = ab.group;
    L.outlineType[b] = ab.outline;
    L.ballTexture[b] = ab.texture;
    L.bodyArea[b] = ab.bodyArea;
  }
  L.numAddGroups = Math.max(0, ...L.addBalls.map((ab) => ab.addGroup + 1));
}

// Linez::FixupBodyAreas 0x004493A0
function fixupBodyAreas(L) {
  const nb = L.numBallz;
  for (const [s, e] of L.whiskers) {
    if (s === e) break;
    if (e >= 0 && e < 512) L.bodyArea[e] = 14;
    if (e >= nb && e - nb < L.addBalls.length) L.addBalls[e - nb].bodyArea = 14;
  }
}

// Linez::RemoveXtraBallz(start, n, lstart, ln) 0x0044D2D0.  Only the count +0xC goes down, the records stay in the Linez:
// the pet's own (below +0x10) are kept in L.ownDropped for fixupAddBalls.
// [ORIG-BUG OB-600] the free records at the end are dropped also below +0x10: a pet's own ball without a body area goes with its clothes
function removeXtraBallz(L, start, n, lstart, ln) {
  const nb = L.numBallz;
  if (start + n < L.addBalls.length) {
    for (let i = start; i < start + n; i++) {
      L.omit[nb + i] = true;
      L.addBalls[i].bodyArea = 0;
      L.addBalls[i].ballSize = 0;
      L.ballTexture[nb + i] = -1;
      L.textureRotate[nb + i] = true;
      L.paintBallz[nb + i] = [];
    }
  } else L.addBalls.length = Math.max(L.addBalls.length - n, 0);
  while (L.addBalls.length && L.addBalls[L.addBalls.length - 1].bodyArea === 0) {
    const ab = L.addBalls.pop(), i = L.addBalls.length;
    if (i < L.nAddOrig) L.ownDropped = { ...L.ownDropped, [i]: ab };
  }
  L.numAddBallz = L.addBalls.length;
  fixupBodyAreas(L);
  const sp = L.lineSpecs;
  if (lstart + ln < sp.length) { for (let i = lstart; i < lstart + ln; i++) sp[i] = { ...sp[i], start: -1, end: -1 }; } else sp.length = Math.max(sp.length - ln, 0);
  while (sp.length && sp[sp.length - 1].start < 0) sp.pop();
}

// ------------------------------------------------------------------------------- XBallz side
// XBallz::ClothesAddBallzChanged 0x00429CB0 (+ PORT: the drawer's scene rebuilt)
export function clothesAddBallzChanged(pd) {
  const xb = pd.xb, L = pd.L;
  L.numAddBallz = L.addBalls.length;
  xb.nadd = L.numAddBallz;
  xb._initAddedBallz();
  xb.invalidateCache();
  pd.rebuildScene();
}

function cartesianXY(xb, st, rect, ball) {
  const fx = xb.getCartesian(st);
  const rec = fx.balls[ball];
  return [fx, rec[0] - fx.bbox[0] + rect[0], rec[1] - fx.bbox[1] + rect[1], rec];
}

// XBallz::GetBallOffset 0x0042A880
export function ballOffset(xb, st, rect, ball) { const [, x, y] = cartesianXY(xb, st, rect, ball); return [x, y]; }

// XBallz::HitTestDistance 0x0042D6A0
export function hitTestDistance(xb, ball, rect, st, pt) {
  const [, x, y, rec] = cartesianXY(xb, st, rect, ball);
  const dy = y - pt[1], dx = x - pt[0];
  return xround(Math.sqrt(rec[2] * rec[2] + dy * dy + dx * dx));
}

// XBallz::HitTestForClothes 0x0042D500
export function hitTestForClothes(xb, rect, st, pt, extra) {
  const fx = xb.getCartesian(st);
  const L = xb.L, cl = L.clothing ?? null;
  const ox = rect[0] - fx.bbox[0], oy = rect[1] - fx.bbox[1];
  let first = -1;
  for (let j = L.numBallz + L.numAddBallz - 1; j >= 0; j--) {
    const i = xb.order[j];
    if (!(i < xb.nb || xb.addActive[i - xb.nb] > 0) || L.omit[i] || i >= fx.balls.length) continue;
    let r = fx.radii[i];
    const x = fx.balls[i][0] + ox, y = fx.balls[i][1] + oy;
    if (first < 0 && x - r < pt[0] && pt[0] < x + r && y - r < pt[1] && pt[1] < y + r) first = i;
    if (CLOTHED_AREAS.includes(L.bodyArea[i]) || (cl && cl.flags[i])) {
      r += extra;
      if (x - r < pt[0] && pt[0] < x + r && y - r < pt[1] && pt[1] < y + r) return i;
    }
  }
  return first;
}

const glue = (pet) => pet.vm.getGlueBall(-1);
function shift(pet, o0, o1) {
  const r = pet.s.rect, dx = o0[0] - o1[0], dy = o0[1] - o1[1];
  pet.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
}

// Clothing::PutOnNearestEmptySlot(pet, list, pt) 0x00405940
export function putOnNearestEmptySlot(pet, lst, pt) {
  const pd = pet.drawer;
  const cl = clothingOf(pd.L);
  const rect = [...pet.s.rect];
  let best = null, bd = 0x7fffffff;
  for (const info of lst) {
    if (!info) continue;
    if ([...cl.flat, ...cl.add].some((q) => q.type === info.type)) continue;
    const d = hitTestDistance(pd.xb, getBaseBall(info), rect, pet.vm.nbs, pt);
    if (best === null || d < bd) { best = info; bd = d; }
  }
  if (best === null) return false;
  const o0 = ballOffset(pd.xb, pet.vm.cbs, pet.s.rect, glue(pet));
  addTo(cl, best, pd);
  clothesAddBallzChanged(pd);
  const o1 = ballOffset(pd.xb, pet.vm.cbs, pet.s.rect, glue(pet));
  shift(pet, o0, o1);
  return true;
}

// Clothing::RemoveItemFromPet(pet, ball, &spec) 0x00405B50 -> spec or null
export function removeItemFromPet(pet, ball) {
  const pd = pet.drawer, L = pd.L, xb = pd.xb;
  const cl = clothingOf(L);
  if (![...cl.flat, ...cl.add].some((i) => i.xb)) return null;
  const off = (lst, k) => {
    const info = lst[k];
    const o0 = ballOffset(xb, pet.vm.cbs, pet.s.rect, glue(pet));
    removeTextures(info);
    doTakeOff(info);
    clearBeingWorn(info);
    const spec = specOf(info);
    lst.splice(k, 1);
    clothesAddBallzChanged(pd);
    const o1 = ballOffset(xb, pet.vm.cbs, pet.s.rect, glue(pet));
    shift(pet, o0, o1);
    return spec;
  };
  if (CLOTHED_AREAS.includes(L.bodyArea[ball])) {
    for (let k = cl.add.length - 1; k >= 0; k--) {
      const info = cl.add[k];
      if (info.xb && info.bstart <= ball - xb.nb && ball - xb.nb < info.bstart + info.bn) return off(cl.add, k);
    }
    return null;
  }
  if (!cl.flags[ball]) return null;
  for (let k = cl.flat.length - 1; k >= 0; k--) {
    const info = cl.flat[k];
    if (info.xb && info.recs.some((r) => r.ball === ball)) return off(cl.flat, k);
  }
  return null;
}

// ------------------------------------------------------------------------------- ClothingSpec
export const specOf = (info) => ({ type: info.type, dll: info.dll, clz: info.clz });

// Clothing::SaveClothingSpec 0x00405780
export function saveClothingSpec(cl) {
  const specs = Array.from({ length: N_SPECS }, () => ({ type: 0, dll: '', clz: '' }));
  for (const info of [...cl.flat, ...cl.add]) if (info.type >= 0 && info.type < N_SPECS) specs[info.type] = specOf(info);
  return specs;
}

// Clothing::LoadClothingSpec(array) 0x00405580 (the kits loaded: loadSpecKits)
export function loadClothingSpecs(cl, specs, species) {
  cl.flat = []; cl.add = [];
  let ok = true;
  for (let i = 1; i < N_SPECS; i++) {
    const s = specs[i];
    if (!s.dll || !s.clz) continue;
    const kit = kits.get(dllName(s.dll));
    if (!kit) { ok = false; continue; }
    const infos = initFromFile(kit, s.type, species, undefined, liveTextures(cl));
    if (!infos.length) { ok = false; continue; }
    infos[0].clz = s.clz.slice(0, 127);
    infos[0].dll = s.dll.slice(0, 63);
    addTo(cl, infos[0], null);
  }
  return ok;
}

export async function loadSpecKits(io, specs) {
  for (let i = 1; i < N_SPECS; i++) {
    const s = specs[i];
    if (s.dll && s.clz) await loadClothesKit(io, dllName(s.dll)).catch(() => null);
  }
}

// the .pet pfarray<ClothingSpec, 17> (17 x 0xC4: u32 type, char dll[64], char clz[128])
export function decodeSpecs(raw) {
  const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const str = (a, b) => { let s = ''; for (let i = a; i < b && u8[i]; i++) s += String.fromCharCode(u8[i]); return s; };
  const out = [];
  for (let i = 0; i < N_SPECS; i++) {
    const o = i * 0xC4;
    out.push({ type: (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0, dll: str(o + 4, o + 0x44), clz: str(o + 0x44, o + 0xC4) });
  }
  return out;
}

export function encodeSpecs(specs) {
  const out = new Uint8Array(N_SPECS * 0xC4);
  specs.slice(0, N_SPECS).forEach((s, i) => {
    const o = i * 0xC4;
    new DataView(out.buffer).setUint32(o, s.type >>> 0, true);
    for (let k = 0; k < Math.min(s.dll.length, 63); k++) out[o + 4 + k] = s.dll.charCodeAt(k) & 0xff;
    for (let k = 0; k < Math.min(s.clz.length, 127); k++) out[o + 0x44 + k] = s.clz.charCodeAt(k) & 0xff;
  });
  return out;
}

// LnzInfo::LoadClothes 0x00543C80 on the ADULT Linez's Clothing, not worn: UpdateLinezFileStuff puts a
// copy on
export function dressLoadedPet(pet, specs) {
  const A = pet.drawer.adult;
  return loadClothingSpecs(clothingOf(A), specs, A.species);
}

// dress_saved: a loaded .pet's specs (its kits loaded ahead: preloadSavedKits)
export function dressSaved(pet, raw) {
  const specs = decodeSpecs(raw);
  if (!table || !specs.slice(1).some((s) => s.dll && s.clz && table[dllName(s.dll)])) return false;
  dressLoadedPet(pet, specs);
  return true;
}

// Clothing::Clothing(LinezCache&, species) 0x00404FA0, ClothingInfo::InitFromLnz 0x004010E0
// (the kits loaded: preloadLnzKits)
export function loadClothingLnz(cl, L, warn = () => {}) {
  for (const [recs, parse, sect] of [[L.flatClothing, parseFlat, '[Flat Clothing]'], [L.addClothing, parseAdd, '[Add Clothing]']]) {
    for (const r of recs) {
      if (r.removesSlot) { removeSlot(cl, r.slot); continue; }
      const kit = kits.get(dllName(r.dll));
      if (!kit) { warn(`${sect}: no item ${r.dll}`); continue; }
      const c = new LinezCache(SEED_BY_SPECIES[L.species]);
      c.parseFile(kit.text, r.clz);
      if (!c.has(sect)) continue;
      const cur = new Cursor(c.lines(sect));
      const live = liveTextures(cl);
      let info = parse(cur, kit, warn, live);
      while (info && info.type !== r.slot) info = parse(cur, kit, warn, live);
      if (!info) continue;
      info.clz = r.clz.slice(0, 127);
      info.dll = r.dll.slice(0, 63);
      addTo(cl, info, null);
    }
  }
}

// dress_lnz: the Clothing a new pet's adult Linez was loaded with, not worn yet
// (UpdateLinezFileStuff puts a copy on).  A host's drawer is used by each visit: made anew
export function dressLnz(pet) {
  const A = pet.drawer.adult;
  if (!A.flatClothing.length && !A.addClothing.length) return false;
  A.clothing = null;
  loadClothingLnz(clothingOf(A), A);
  return true;
}

// the kits an LNZ's clothing lines name, for a pet's drawer those of every coat seed (hostchar.js
// loadHostKits, the pages' petKit)
export async function preloadLnzKits(io, L) {
  if (L.c?.clothesNamed) {
    for (const f of L.c.clothesNamed) await loadClothesKit(io, dllName(f)).catch(() => null);
    return;
  }
  for (const r of [...L.flatClothing, ...L.addClothing]) if (!r.removesSlot) await loadClothesKit(io, dllName(r.dll)).catch(() => null);
}

// the kits a session's stored .pet files name (oberon.js create: newPet is synchronous)
export async function preloadSavedKits(io, raws) {
  for (const raw of raws) {
    const specs = decodeSpecs(raw);
    if (!specs.slice(1).some((s) => s.dll && s.clz)) continue;
    if (!table) table = io.clothesTable ?? await io.fetchJson('clothes.json');
    if (specs.slice(1).some((s) => s.dll && s.clz && table[dllName(s.dll)])) await loadSpecKits(io, specs);
  }
}

// PORT (test setup): each kit's first info for the pet's species
export function dressForTest(pet, names) {
  const pd = pet.drawer;
  const cl = clothingOf(pd.L);
  for (const name of names) {
    const infos = initFromFile(kits.get(name), 0, pd.L.species);
    addTo(cl, infos[0], pd);
    clothesAddBallzChanged(pd);
  }
}

// ------------------------------------------------------------------------------- the toys
// Clot::InitClot(name, dll, lib) 0x005737B0
function initClot(run, t, name) {
  const kit = kits.get(name);
  t.vars.clot = { pet: null, dog: initFromFile(kit, 0, 2), cat: initFromFile(kit, 0, 1) };
  randomize(run);                                 // each InitFromFile's SetupCache -> Randomize 0x0046BA90
}

// Area_CollectHosts 0x0048B340(g_CurrentArea, list, PetzMatch(0), 0, 0)
function petsInArea(run) { const out = []; getHostList(areaHost(run), out, new PetzMatch(M_ALL), 0, run); return out; }

// AlpoSprite::GetIsBefore(q, true) 0x00521AD0: false when q comes after p in GetHostList(area, Match(), 2)
function getIsBefore(run, p, q) {
  const out = [];
  getHostList(areaHost(run), out, new Match(), F_ALL, run);
  const i = out.indexOf(p);
  return i < 0 || !out.slice(i + 1).includes(q);
}

// Clot::DropOnPet(pt) 0x00573840
export function dropOnPet(run, t, pt) {
  if (run.name !== 'Clothes_Closet') return false;
  const clot = t.vars.clot;
  const cs = run.case ? run.case.s : null;
  for (const s of petsInArea(run)) {
    const r = s.rect;
    if (!(r[0] <= pt[0] && pt[0] < r[2] && r[1] <= pt[1] && pt[1] < r[3])) continue;
    if (cs) {
      const c = cs.rect;
      if (c[0] <= pt[0] && pt[0] < c[2] && c[1] <= pt[1] && pt[1] < c[3] && !getIsBefore(run, s, cs)) continue;
    }
    const pet = s.pet;
    const lst = pet.species === 2 ? clot.dog : clot.cat;
    if (putOnNearestEmptySlot(pet, lst, pt)) {
      run.event(s, 'createHeadShot', HEAD_SHOT);
      createHeadShot(pet);
      clot.pet = pet;
      return true;
    }
  }
  return false;
}

function adjInit(beh, run, t, first) {              // the DLL's InitToyExtraCode 0x10001120
  if (!first) return;
  const sh = t.toy === 'Plaid Sweater' ? 0 : 2;     // its DLL alone has no `sar eax, 2` after rand() (0x10001161)
  for (const [i, base, mod] of dllInfo(t.toy).adj) beh.setAdj(t, i, mod === null ? base : ((run.rand() >> sh) % mod) + base);
}

// RunClicksDropped 0x00573D60 / 0x00574140: not on a pet -> base (ToySprite's / ToySprite3D's)
function dropped(beh, run, t, d, r, base = (q, a, b) => toyRunClicksDropped(run, beh, q, a, b)) {
  if (dropOnPet(run, t, getDrawPoint(t))) {
    const pet = t.vars.clot.pet;
    if (pet.brain) pet.brain.pushEvent(E_PUT_ON, t, CURSOR);
    beh.foley(run, t, 1, -1);
    beh.setShouldIBeDeleted(run, t);
    return;
  }
  base(t, d, r);
}

export class ClotFlat extends GrabToy {             // Sprite_Clot_Flat (vtable 0x005A5B78)
  static HOLD_MAGIC = HOLD_MAGIC_FLAT;
  initExtra(run, t, first) { adjInit(this, run, t, first); }
  initToyAfter(run, t) { this.setAdj(t, 0, 1); this.setAdj(t, 0x15, 0xF); initClot(run, t, t.toy); }
  runClicksDropped(run, t, d, r) { dropped(this, run, t, d, r); }
}

// The hats whose DLLs override GetGrabbedX / Y (vslots 0x320 / 0x324, 0x100013E0 and 0x100013F0: a constant) and
// GetRestingX / Y (0x32C / 0x330: a call of the grabbed one); the other 95 leave ToySprite3D's 0
const TILTS = { 'Black Cap': [0, 0x20], 'White Fedora': [0, 0x20], 'Blue Baseball Cap': [0, -0x20], 'Pink Bow': [0x18, 0],
  'Wedding Veil': [-0x10, -0x10] };

// Sprite_Clot_More (vtable 0x005A5EE0): the CLOTHES ballz (toyballz.js) wearing the dog version of the item
export class ClotMore extends ToySprite3D {
  static LNZ = 'CLOTHES';
  initExtra(run, t, first) { adjInit(this, run, t, first); }
  getGrabbedX(run, t) { return TILTS[t.toy]?.[0] ?? 0; }
  getGrabbedY(run, t) { return TILTS[t.toy]?.[1] ?? 0; }
  getRestingX(run, t) { return this.getGrabbedX(run, t); }
  getRestingY(run, t) { return this.getGrabbedY(run, t); }
  // Sprite_Clot_More::InitToy 0x00574040's tail: InitClot, InitToyLnzAndScp("Clothes"), the dog list's first
  // item -> Clothing::AddTo(own Linez, item, NULL) + PutOnAll(own XBallz, false)
  initToyAfter(run, t) {
    this.setAdj(t, 0, 1); this.setAdj(t, 0x15, 0xF);
    initClot(run, t, t.toy);
    this.initLnzAndScp(run, t);
    const dog = t.vars.clot.dog;
    if (dog.length) {
      const pd = t.ballz.drawer, cl = clothingOf(pd.L);
      addTo(cl, dog[0], null);
      putOnAll(cl, pd, false);
    }
  }
  // Sprite_Clot_More::GetFreeBallToAttachTo 0x005741F0: both 0
  getFreeBallToAttachTo() { return [0, 0]; }
  // Sprite_Clot_More::RunClicksDropped 0x00574140: not on a pet -> ToySprite3D::RunClicksDropped 0x00568B20
  runClicksDropped(run, t, d, r) { dropped(this, run, t, d, r, (q, a, b) => super.runClicksDropped(run, q, a, b)); }
  drawItems() { return []; }                        // ToySprite3D::Draw 0x0056A0C0: the ballz (petDraw)
}
// the GrabToy methods ToySprite3D lacks; RunClicksGrabbed
// is ToySprite3D's 0x00568A30 (vtable 0x005A5EE0 +0x19C)
for (const k of ['click', 'runUpdateGrabbed', 'runClicksClicked']) ClotMore.prototype[k] = GrabToy.prototype[k];

export const toyClass = (name) => (dllInfo(name).kind === 'More' ? ClotMore : ClotFlat);

// PetSprite::RunClicks' Clothes Closet branch after HitTestForClothes (0x0054E6F3..0x0054E7B4)
export function takeOff(run, pet, ball) {
  const spec = removeItemFromPet(pet, ball);
  if (spec === null) return null;
  run.event(pet.s, 'createHeadShot', HEAD_SHOT);
  createHeadShot(pet);
  const t = run.dllNew(dllName(spec.dll));
  if (pet.brain) pet.brain.pushEvent(E_TAKEN_OFF, t, CURSOR);
  run.initToy(t, true);
  makeGrabbable(run, t);
  const b = run.beh[t.id];
  setGrabbing(run, t, CURSOR, null);
  b.foley(run, t, 0, -1);
  run.moveToArea(t);
  return t;
}

clothesHooks.dressSaved = dressSaved;
clothesHooks.specsOf = (cl) => encodeSpecs(saveClothingSpec(cl));
clothesHooks.preloadSavedKits = preloadSavedKits;
clothesHooks.takeOffAll = takeOffAll;
clothesHooks.putOnAll = putOnAll;
clothesHooks.dressLnz = dressLnz;
clothesHooks.preloadLnzKits = preloadLnzKits;
