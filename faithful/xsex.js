// XSex: the looks mix of a newborn's Linez, and Linez::StreamOut: field for field and draw for draw.  The Linez is modelled by
// offset (class Lz); fromLnz turns lnz.js's parsed Linez into one (Linez::SetValid 0x004493F0's
// part of the load); XSex.mixTraits is XSex::MixTraits 0x00464AB0 with its helpers; streamOut is
// Linez::StreamOut 0x0044A100.  The mother's XBallzQuick (ball sizes, stand frame) comes from the
// GeneticsLib (genetics.js: lb.mother(species), the Mother class below).

import { GenomeRand } from './personality.js';
import { getInfo, getIntVal } from './genetics.js';   // (a cycle: used at call time only)

export const NB = 512;
const AREA_IS_HEAD = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1];
const AREA_NAMES = [null, '[Body Balls]', '[Right Leg Balls]', '[Left Leg Balls]', '[Right Hand Balls]',
  '[Left Hand Balls]', '[Right Foot Balls]', '[Left Foot Balls]', '[Head Balls]',
  '[Right Arm Balls]', '[Left Arm Balls]', '[Right Ear Balls]', '[Left Ear Balls]',
  '[Tail Balls]', '[Whisker Balls]', '[Jowlz Balls]', null, '[Right Brow Balls]',
  '[Left Brow Balls]', '[Extra Balls]', '[Extra Head Balls]'];
export const CLOTH_TYPES = [null, 'Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR',
  'Tail', 'Hat', 'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR', 'EarringL2', 'EarringR2'];
const FUR_SELF = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11];
const FUR_INV = new Array(14).fill(0);
FUR_SELF.forEach((v, i) => { FUR_INV[v] = i; });
const N_TRAITS = 25;
const TONGUE_SIZES = [20, 23, 13, 16, 20, 23, 20, 23];     // 0x00599780
const HEAD_SPECIAL = [-1, -4, -3];

function rng_(a, b) { const o = []; for (let i = a; i < b; i++) o.push(i); return o; }
const fill = (n, v) => new Array(n).fill(v);
export const cDiv = (a, b) => Math.trunc(a / b);
const cMod = (a, b) => a - cDiv(a, b) * b;
const inRamp = (c) => c > 9 && c < 0x96;
const rampIndex = (c) => (c >= 10 && c < 150 ? Math.trunc((c - 10) / 10) : 0);
const rampBase = (c) => (inRamp(c) ? (rampIndex(c) * 5 + 5) * 2 : c);
const rampOff = (c) => (inRamp(c) ? cMod(c - 10, 10) : 0);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const s16 = (v) => { v &= 0xFFFF; return v & 0x8000 ? v - 0x10000 : v; };

// -- the model ------------------------------------------------------------------------------

export class Tex {
  constructor(name, p1, p2, solid, level) { Object.assign(this, { name, p1, p2, solid, level }); }
  same(o) {
    return this === o || (o !== null && this.name.toLowerCase() === o.name.toLowerCase() && this.p1 === o.p1 &&
      this.p2 === o.p2 && this.solid === o.solid && this.level === o.level);
  }
  flag() { return !this.solid ? 0 : this.level < 0 ? 1 : (this.level * 5 + 5) * 2; }
}

function pbCopy(p) { return { ...p, dir: [...p.dir], raw: { ...p.raw } }; }

function mgCopy(m) {
  return { type: m.type, color: m.color, balls: [...m.balls], fixed: [...m.fixed],
    paints: m.paints.map((x) => [...x]), fixpaints: m.fixpaints.map((x) => [...x]) };
}

export class Fur {
  constructor() {
    this.traits = Array.from({ length: 5 }, () => [-1, -1]);
    this.cat = fill(15, -1);
    this.bfi = [];
    this.pat = [];
    this.marks = [];
    this.mf = this.sf = 100;
    this.ballTrait = [];
    this.ballGroup = [];
    this.inited = false;
  }
  copy() {
    const f = new Fur();
    f.traits = this.traits.map((t) => [...t]);
    f.cat = [...this.cat];
    f.bfi = this.bfi.map((b) => [...b]);
    f.pat = [...this.pat];
    f.marks = this.marks.map(mgCopy);
    f.mf = this.mf; f.sf = this.sf;
    f.ballTrait = [...this.ballTrait];
    f.ballGroup = [...this.ballGroup];
    f.inited = this.inited;
    return f;
  }
  isPattern(ball, nb) { const i = ball - nb; return ball >= nb && i < this.pat.length && !!this.pat[i]; }
}

const LIST2 = new Set(['specs', 'adds', 'moves', 'projects', 'whiskers', 'ballLines', 'ballWhiskers', 'ballLineFlag']);

export class Lz {
  constructor() {
    this.valid = false; this.nb = -1; this.na = 0; this.na2 = 0; this.ver = 1; this.species = 0;
    this.areaCount = fill(21, 0); this.headTotal = 0; this.bodyArea = fill(NB, 0);
    this.keyBalls = fill(10, -1); this.kbFlags = [false, false, false]; this.eyes = fill(4, -1);
    this.textures = []; this.ntex = 0; this.tex = fill(NB, -1); this.rot = fill(NB, true);
    this.paint = Array.from({ length: NB }, () => []);
    this.bs = fill(0x4D, 0); this.bs[0x28] = -2;
    this.adj = null; this.fur = null; this.clothing = null;
    this.ints = [1, 0, 0, -1, 0, 0, 0, 1];
    this.sounds = ''; this.breedName = ''; this.littleOne = ''; this.additionalFrames = '';
    this.headRot = [-80, 80]; this.headTilt = [-75, 75]; this.eyelid = [244, 244, -1];
    this.omit = fill(NB, false); this.nlines = 0; this.nlines2 = 0; this.specs = [];
    this.ballLines = Array.from({ length: NB }, () => []);
    this.ballLineFlag = Array.from({ length: NB }, () => [0, 0]);
    this.color = fill(NB, 248); this.baseColor = fill(NB, 248); this.outlineColor = fill(NB, 244);
    this.outlineType = fill(NB, 2); this.group = fill(NB, -1); this.unused = rng_(0, 15);
    this.whiskers = Array.from({ length: 16 }, () => [0, 0, 0]);
    this.ballWhiskers = Array.from({ length: NB }, () => []);
    this.ext = [0, 0, 100]; this.leg = [0, 0]; this.head = [100, 0]; this.feet = [100, 0]; this.scales = [100, 130];
    this.thin = fill(NB, 0); this.fat = fill(NB, 0); this.moves = [];
    this.sizeBaseUsed = false; this.numAddGroups = 0; this.adds = [];
    this.projUsesAdd = false; this.projects = [];
    this.fuzz = fill(NB, 1); this.sizeDiff = fill(NB, 0);
    this.portPath = ''; this.portSeed = 0;
  }

  // Linez::Copy 0x0044DC80
  copyFrom(o) {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'paint') this.paint = v.map((pl) => pl.map(pbCopy));
      else if (k === 'fur') this.fur = v ? v.copy() : null;
      else if (k === 'adj') this.adj = v ? v.map((e) => [...e]) : null;
      else if (LIST2.has(k)) this[k] = v.map((x) => [...x]);
      else if (Array.isArray(v)) this[k] = [...v];
      else this[k] = v;
    }
    return this;
  }

  // Linez::IsBallPartOf 0x00448970 over XSpeciesInfo::IsBallPartOf 0x00466750
  isPart(ball, trait) {
    const a = ball >= 0 && ball < NB ? this.bodyArea[ball] : 0;
    let r = false;
    if (trait === 3) r = a === 11 || a === 12;
    else if (trait === 4) r = a < 21 ? !!AREA_IS_HEAD[a] && a !== 11 && a !== 12 && a !== 14 : false;
    else if (trait === 5) r = a === 14;
    else if (trait === 6) r = a >= 4 && a <= 7;
    else if (trait === 7) r = a === 2 || a === 3 || a === 9 || a === 10;
    else if (trait === 8) r = a === 13;
    else if (trait === 9) r = a === 1;
    const f = this.fur;
    if (trait === 10) return !!(f !== null && ball >= this.nb && f.isPattern(ball, this.nb));
    if (r && f !== null && ball >= this.nb && f.isPattern(ball, this.nb)) r = false;
    return r;
  }

  traitOf(ball) { for (let t = 3; t < 11; t++) if (this.isPart(ball, t)) return t; return 0x19; }

  ballMove(ball, key2 = -1) {
    if (key2 < 0) key2 = ball;
    return this.moves.find((m) => m[0] === ball && m[4] === key2) ?? null;
  }

  addLineSpec(i) {
    const sp = this.specs[i];
    for (const b of [sp[0], sp[1]]) this.ballLines[b].push(i & 0xFF);
    if (sp[9]) { this.ballLineFlag[sp[0]][0] = 1; this.ballLineFlag[sp[1]][0] = 1; }
    this.ballLineFlag[sp[0]][1] = 0;
    this.ballLineFlag[sp[1]][1] = 0;
  }

  // Linez::InitAddedBallz(0, na) 0x0044D400 (+ CleanupTextureInfo 0x00449160)
  initAddedBallz() {
    const nb = this.nb;
    if (this.na > 0) {
      for (let k = 0; k < this.na; k++) {
        const r = this.adds[k], b = nb + k;
        this.color[b] = this.baseColor[b] = r[4];
        this.outlineColor[b] = r[5];
        this.fuzz[b] = r[6];
        this.group[b] = r[7];
        this.outlineType[b] = r[8];
        this.tex[b] = r[12];
        this.bodyArea[b] = r[10];
      }
      this.cleanupTextureInfo();
    }
    this.numAddGroups = 0;
    for (let k = 0; k < this.na; k++) if (this.numAddGroups < this.adds[k][11] + 1) this.numAddGroups = this.adds[k][11] + 1;
  }

  cleanupTextureInfo() {
    const n = this.nb + this.na;
    for (let i = 0; i < Math.max(n, 0); i++) {
      const t = this.tex[i];
      if (t >= 0 && (t >= this.textures.length || this.textures[t] === null)) this.tex[i] = -1;
    }
    for (let i = Math.max(n, 0); i < NB; i++) { this.tex[i] = -1; this.rot[i] = true; this.paint[i] = []; }
  }

  // Linez::CalcUnusedColorAreas 0x0044D4F0
  calcUnused() {
    if (this.nb <= 0) { this.unused = rng_(0, 15); return; }
    const used = fill(15, 0);
    for (let i = 0; i < this.nb + this.na2; i++) {
      const g = this.group[i];
      if (g >= 0 && g < 15) used[g]++;
      for (const p of this.paint[i]) if (p.group >= 0 && p.group < 15) used[p.group]++;
    }
    this.unused = rng_(0, 15).filter((g) => used[g] === 0);
  }

  // Linez::FixupBodyAreas 0x004493A0 + XSpeciesInfo::FixupBodyAreas 0x00466540
  fixupBodyAreas() {
    for (const w of this.whiskers) {
      if (w[0] === w[1]) break;
      this.bodyArea[w[1]] = 14;
      if (w[1] >= this.nb) this.adds[w[1] - this.nb][10] = 14;
    }
    this.countAreas();
  }

  countAreas() {
    const c = fill(21, 0);
    for (let i = 0; i < this.nb + this.na; i++) c[this.bodyArea[i]]++;
    this.areaCount = c;
    this.headTotal = [8, 11, 12, 14, 15, 16, 17, 18, 20].reduce((s, a) => s + c[a], 0);
  }

  // Linez::SetValid 0x004493F0
  setValid() {
    this.initAddedBallz();
    this.calcUnused();
    this.baseColor = [...this.color];
    this.valid = true;
    if (this.fur !== null) furInit(this.fur, this);
  }
}

// -- XFurInfo -------------------------------------------------------------------------------

export function furInit(f, L) {
  const n = L.nb + L.na;
  f.ballTrait = fill(n, 0);
  for (let i = 0; i < n; i++) {
    const g = L.group[i];
    let t = -1;
    const b = f.bfi.find((x) => x[1] === i);
    if (b) t = b[0];
    if (g >= 0) {
      if (f.cat[g] >= 0) t = f.cat[g];
      else if (t < 0) t = 0;
    }
    f.ballTrait[i] = t + 0xE;
  }
  f.ballGroup = fill(n, -1);
  f.marks.forEach((m, gi) => { for (const b of m.balls) f.ballGroup[b] = gi; });
  f.inited = true;
  for (const m of f.marks) { fixupBalls(f, L, m); fixupPaintBalls(f, L, m); }
}

// baseColor[b] for a fur trait's base ball b: -1 reads the dword before baseColor[0], color[511]
// [ORIG-BUG OB-90]
const baseColorAt = (L, b) => (b >= 0 ? L.baseColor[b] : L.color[NB - 1]);

function traitBaseColor(f, L, ball) {
  const t = f.ballTrait[ball] - 0xE;
  if (t < 0) throw new Error(`XFurInfo: ball ${ball} has no fur trait (the original reads before the object)`);
  return baseColorAt(L, f.traits[t][0]);
}

function fixupBalls(f, L, m) {
  m.color = -1;
  m.fixed = [];
  for (const b of m.balls) {
    let c = traitBaseColor(f, L, b);
    if (inRamp(c)) c = (rampIndex(c) + 1) * 10;
    const c2 = L.baseColor[b];
    if (c === c2 || (inRamp(c) && inRamp(c2) && Math.trunc((c - 10) / 10) === rampIndex(c2))) f.ballGroup[b] = -1;
    else { m.color = rampBase(L.baseColor[b]); m.fixed.push(b); }
  }
}

function fixupPaintBalls(f, L, m) {
  m.fixpaints = [];
  for (const [b, i, flag0] of m.paints) {
    let flag = flag0;
    if (i < L.paint[b].length) {
      const p = L.paint[b][i];
      const c = rampBase(p.color);
      let c2 = -1;
      if (p.group >= 0) c2 = rampBase(traitBaseColor(f, L, b));
      if (m.color < 0 && c !== c2) m.color = c;
      if (c !== m.color) flag = (flag & ~0xFF) | 1;
      m.fixpaints.push([b, i, flag]);
    }
  }
  if (m.type === 1 && m.fixed.length < 1) m.fixpaints = [];
}

function isMarkingPaint(f, ball, idx) {
  return f.marks.some((m) => m.paints.some((p) => p[0] === ball && p[1] === idx));
}

function markingArea(f, L, m) {
  if (m.type === 1 && m.fixpaints.length + m.fixed.length > 0) return L.bodyArea[m.fixed[0]];
  return 0;
}

// -- from lnz.js ------------------------------------------------------------------------

const KEY_BALLS = ['head', 'chest', 'neck', 'jaw', 'tongue1', 'tongue2', 'chin', 'nose', 'butt', 'belly'];

export function fromLnz(P) {
  const L = new Lz();
  L.nb = P.numBallz;
  L.na = L.na2 = P.numAddBallz;
  L.ver = P.lnzVersion; L.species = P.species;
  L.bodyArea = [...P.bodyArea];
  L.keyBalls = KEY_BALLS.map((k) => P.keyBalls[k]);
  L.kbFlags = [!!P.hasTongue, !!P.hasChin, !!P.hasJaw];
  L.eyes = ['rightEye', 'leftEye', 'rightIris', 'leftIris'].map((k) => P.eyes[k]);
  L.textures = P.textureList.map((t) => new Tex(t.file, t.p1, t.p2, !!t.solid, t.level));
  L.ntex = L.textures.length;
  L.tex = [...P.ballTexture];
  L.rot = [...P.textureRotate];
  L.paint = P.paintBallz.map((pl) => pl.map((p) => ({ dir: [...p.dir], diameter: p.diameter, texture: p.texture,
    color: p.color, flag: p.flag44 ? 1 : 0, group: p.group, baseColor: p.baseColor, outlineColor: p.outlineColor,
    fuzz: p.fuzz, outline: p.outline, raw: {} })));
  const hs = P.headShot;
  if (hs !== null && hs !== undefined) {
    const bs = L.bs;
    bs[5] = hs.scale;
    bs[0] = hs.frame; bs[16] = hs.rotation; bs[18] = hs.roll; bs[17] = hs.tilt;
    [[21, 'headRotation'], [22, 'headTilt'], [23, 'headCock']].forEach(([i, k]) => { if (hs[k] !== null && hs[k] !== undefined) bs[i] = hs[k]; });
    const [r, l] = hs.eyelidHeight;
    if (r !== null) bs[28] = r;
    if (l !== null) bs[29] = l;
    const [a, b] = hs.eyelidTilt;
    if (a !== null) bs[25] = a;
    if (b !== null) bs[24] = b;
    if (hs.eyeTarget !== null && hs.eyeTarget !== undefined) { bs[32] = hs.eyeTarget[0]; bs[33] = hs.eyeTarget[1]; bs[34] = 1; }
  }
  const ca = Object.values(P.clothingAdjust ?? {});
  if (ca.length) {
    const adj = Array.from({ length: 17 }, () => [0, 0, 0, 0, 1.0]);
    for (const e of ca) if (e.slot < 17) adj[e.slot] = [1, e.offset[0], e.offset[1], e.offset[2], e.scale];
    L.adj = adj;
  }
  if (P.flatClothing.length || P.addClothing.length) L.clothing = { flat: P.flatClothing, add: P.addClothing };
  L.ints = [P.drawLinezBeforeBallz, P.circleRenderMode, P.lineRenderMode, P.defaultGlueBall,
    P.zShadeSlope, P.forceToFemale, P.forceToMale, P.drawSmallBalls];
  L.sounds = P.sounds; L.breedName = P.breedName; L.littleOne = P.littleOne; L.additionalFrames = P.additionalFrames;
  L.headRot = [...P.headRotationLimits]; L.headTilt = [...P.headTiltLimits];
  L.eyelid = [...P.eyelidColor];
  L.omit = [...P.omit];
  L.specs = P.lineSpecs.map((s) => [s.start, s.end, s.fuzz, s.startThick, s.endThick, s.color,
    s.leftColor, s.rightColor, s.field20, s.field24 ? 1 : 0]);
  L.nlines = L.nlines2 = L.specs.length;
  L.ballLines = P.ballLines.map((x) => [...x]);
  for (const sp of L.specs) if (sp[9]) { L.ballLineFlag[sp[0]][0] = 1; L.ballLineFlag[sp[1]][0] = 1; }
  L.color = [...P.color]; L.baseColor = [...P.baseColor];
  L.outlineColor = [...P.outlineColor]; L.outlineType = [...P.outlineType]; L.group = [...P.group];
  L.whiskers = P.whiskers.map((w) => [...w]);
  for (let i = 0; i < L.whiskers.length; i++) {
    const w = L.whiskers[i];
    if (w[0] === w[1]) break;
    L.ballWhiskers[w[0]].push(i);
  }
  L.ext = [P.bodyExtension, P.faceExtension, P.earExtension];
  L.leg = [...P.legExtension]; L.head = [...P.headEnlargement]; L.feet = [...P.feetEnlargement];
  L.scales = [...P.defaultScales];
  L.thin = [...P.thin]; L.fat = [...P.fat];
  L.moves = P.moves.map((m) => [m.ball, m.x, m.y, m.z, m.key2]);
  L.sizeBaseUsed = !!P.addBallSizeBaseUsed;
  L.adds = P.addBalls.map((a) => [a.base, a.x, a.y, a.z, a.color, a.outlineColor, a.fuzz, a.group,
    a.outline, a.ballSize, a.bodyArea, a.addGroup, a.texture, a.sizeBaseBall]);
  L.projUsesAdd = !!P.projectUsesAddBalls;
  L.projects = P.projectBalls.map((p) => [p.stationary, p.projected, p.amount]);
  L.fuzz = [...P.fuzz]; L.sizeDiff = [...P.sizeDiff];
  if (P.fur !== null && P.fur !== undefined) L.fur = furFrom(P.fur);
  L.portPath = P.portPath ?? ''; L.portSeed = P.portSeed ?? 0;
  L.cleanupTextureInfo();
  L.countAreas();
  L.setValid();
  return L;
}

function furFrom(d) {
  const f = new Fur();
  for (let k = 0; k < 5; k++) {
    const t = d.traits[k];
    f.traits[k] = [t.baseBall ?? -1, t.rampBase ?? -1];
  }
  f.cat = [...d.colorAreaTrait];
  f.bfi = d.excluded.map((x) => [...x]);
  for (const i of d.patternAddBalls) { while (f.pat.length <= i) f.pat.push(0); f.pat[i] = 1; }
  for (const g of d.markings) {
    f.marks.push({ type: g.groupType, balls: [...g.balls], paints: g.paintBalls.map(([b, p]) => [b, p, 0]),
      fixed: [], fixpaints: [], color: -1 });
  }
  f.mf = d.markingFactor === null ? 100 : clamp(d.markingFactor, 0, 100);
  f.sf = d.spotFactor === null ? 100 : clamp(d.spotFactor, 0, 100);
  return f;
}

// -- Linez::StreamOut -------------------------------------------------------------------------

// ostream::operator<<(double): sprintf "%.6g" (MSVCRT: a three-digit exponent).  PORT: NaN /
// infinity as "-1.#IND" / "1.#INF" (not observed)
export function fmtDouble(v) {
  if (Number.isNaN(v)) return '-1.#IND';
  if (!Number.isFinite(v)) return v > 0 ? '1.#INF' : '-1.#INF';
  if (v === 0) return Object.is(v, -0) ? '-0' : '0';
  const ex = v.toExponential(5);
  const k = ex.indexOf('e');
  const x = parseInt(ex.slice(k + 1), 10);
  const strip = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  if (x < -4 || x >= 6) {
    const xs = String(Math.abs(x)).padStart(3, '0');
    return `${strip(ex.slice(0, k))}e${x < 0 ? '-' : '+'}${xs}`;
  }
  return strip(v.toFixed(5 - x));
}

export function streamOut(L) {
  const o = [];
  const w = (s) => o.push(s);
  if (L.ntex > 0) {
    w('[Texture List]');
    for (let i = 0; i < L.ntex; i++) {
      const t = L.textures[i];
      if (t !== null) w(`${t.name} ${t.flag()} ${t.p1} ${t.p2}`);
    }
  }
  const ints = [['[Num Ballz]', L.nb], ['[Lnz Version]', 2], ['[Species]', L.species],
    ['[Draw Linez Before Ballz]', L.ints[0]], ['[Circle Render Mode]', L.ints[1]],
    ['[Line Render Mode]', L.ints[2]], ['[Default Glue Ball]', L.ints[3]],
    ['[Z Shade Slope]', L.ints[4]], ['[Force To Female]', L.ints[5]],
    ['[Force To Male]', L.ints[6]], ['[Draw Small Balls]', L.ints[7]],
    ['[Body Extension]', L.ext[0]], ['[Face Extension]', L.ext[1]], ['[Ear Extension]', L.ext[2]]];
  for (const [n, v] of ints) { w(n); w(String(v)); }
  for (const [n, v] of [['[Sounds]', L.sounds], ['[Breed Name]', L.breedName], ['[Little one]', L.littleOne],
    ['[Additional Frames]', L.additionalFrames]]) if (v) { w(n); w(v); }
  for (const [n, v] of [['[Leg Extension]', L.leg], ['[Head Enlargement]', L.head], ['[Feet Enlargement]', L.feet],
    ['[Default Scales]', L.scales]]) { w(n); w(String(v[0])); w(String(v[1])); }
  for (const [n, v] of [['[Head Rotation Limits]', L.headRot], ['[Head Tilt Limits]', L.headTilt]]) { w(n); w(`${v[0]} ${v[1]}`); }
  if (!L.rot.every((x) => x)) {
    w('[No Texture Rotate]');
    if (L.rot.some((x) => x)) { for (let i = 0; i < L.na + L.nb; i++) if (!L.rot[i]) w(String(i)); } else w('-1');
  }
  const bs = L.bs;
  if (bs[5] > 0) {
    w('[Head Shot]');
    for (const i of [0, 16, 18, 17, 21, 22, 23]) w(String(bs[i]));
    w(`${bs[28]} ${bs[29]}`);
    w(`${bs[25]} ${bs[24]}`);
    w(`${bs[32]} ${bs[33]}`);
  }
  w('[256 Eyelid Color]');
  w(`${L.eyelid[0]} ${L.eyelid[2]}`);
  if (L.na > 0) {
    w('[Add Ball]');
    for (let k = 0; k < L.na; k++) {
      const r = L.adds[k];
      w([...r.slice(0, 6), 0, ...r.slice(6, 14)].join(' '));
    }
  }
  let top = 0;
  for (let i = NB; i > 0; i--) if (L.thin[i - 1] || L.fat[i - 1]) { top = i; break; }
  if (top > 0) {
    w('[Thin/Fat]');
    for (let i = 0; i < top; i++) if (L.thin[i] || L.fat[i]) w(`${i} ${L.thin[i]} ${L.fat[i]}`);
  }
  if (L.moves.length) { w('[Move]'); for (const m of L.moves) w(m.join(' ')); }
  if (L.projects.length) { w('[Project Ball]'); for (const p of L.projects) w(p.join(' ')); }
  if (L.species === 0) {
    for (let a = 1; a < 21; a++) {
      if (AREA_NAMES[a] && L.areaCount[a] > 0) {
        w(AREA_NAMES[a]);
        for (let i = 0; i < L.nb; i++) if (L.bodyArea[i] === a) w(String(i));
      }
    }
  }
  w('[Eyes]');
  w(`${L.eyes[0]} ${L.eyes[1]}`);
  w(`${L.eyes[2]} ${L.eyes[3]}`);
  let nk = 0;
  for (let i = 10; i > 0; i--) if (L.keyBalls[i - 1] !== -1) { nk = i; break; }
  if (nk > 0) { w('[Key Balls]'); for (let i = 0; i < nk; i++) w(String(L.keyBalls[i])); }
  w('[Omissions]');
  for (let i = 0; i < L.na + L.nb; i++) if (L.omit[i]) w(String(i));
  if (L.nlines > 0) {
    w('[Linez]');
    for (let i = 0; i < L.nlines; i++) {
      const s = L.specs[i];
      w([s[0], s[1], s[2], s[5], s[6], s[7], s[3], s[4], s[8], s[9] & 0xFF].join(' '));
    }
  }
  w('[Ballz Info]');
  for (let i = 0; i < L.nb; i++) {
    w(`${L.baseColor[i]} ${L.outlineColor[i]} 0 ${L.fuzz[i]} ${L.outlineType[i]} ${L.sizeDiff[i]} ${L.group[i]} ${L.tex[i]}`);
  }
  if (L.whiskers[0][0] !== L.whiskers[0][1]) {
    w('[Whiskers]');
    for (const wh of L.whiskers) { if (wh[0] === wh[1]) break; w(`${wh[0]} ${wh[1]} `); }
  }
  const n = L.na + L.nb;
  let first = 0;
  while (first < n && !(L.paint[first].length > 0)) first++;
  if (first < n) {
    w('[Paint Ballz]');
    for (let i = first; i < n; i++) {
      for (const p of L.paint[i]) {
        w(`${i} ${p.diameter} ${fmtDouble(p.dir[0])} ${fmtDouble(p.dir[1])} ${fmtDouble(p.dir[2])} ${p.color} ` +
          `${p.outlineColor} ${p.fuzz} ${p.outline} ${p.group} ${p.texture} ${p.flag & 0xFF}`);
      }
    }
  }
  if (L.adj !== null) {
    w('[Adjust Clothing]');
    for (let k = 0; k < 17; k++) {
      const e = L.adj[k];
      if (e[0]) w(`${CLOTH_TYPES[k]} ${e[1]} ${e[2]} ${e[3]} ${fmtDouble(e[4])}`);
    }
  }
  const f = L.fur;
  if (f !== null) {
    w('[Fur Color Areas]');
    for (let p = 0; p < 5; p++) {
      if (f.traits[p][0] < 0) continue;
      let s = `${p + 1} ${f.traits[p][0]}`;
      if (f.traits[p][1] >= 0) s += ` rampbase: ${f.traits[p][1] + 1}`;
      for (let a = 0; a < 15; a++) if (f.cat[a] === p) s += ` ${a}`;
      for (const b of f.bfi) if (b[0] === p) s += ` -${b[1]}`;
      w(s);
    }
    if (f.pat.length > 0) {
      let s = 'addballs:';
      f.pat.forEach((v, i) => { if (v) s += ` ${i + L.nb}`; });
      w('[Fur Pattern Balls]');
      w(s);
    }
  }
  return o.join('\n') + '\n';
}

// -- XSex -----------------------------------------------------------------------------------

// XBallzQuick of the mother's XBallz (DoLnzMate's 4th argument: PetSprite +0x3080): the BHD ball
// sizes (s16 at BHD +0x26) and the stand frame (GetRawStandFrame 0x00428F10: frame firstFrame +
// BHD +0x10; standFrame(frame) reads it from the BDT: [x, y, z, a, b] per ball)
export class Mother {
  constructor(bhd, standFrame) {
    const v = new DataView(bhd);
    const n = v.getInt16(6, true);
    this.sizes = fill(NB, 0);
    for (let i = 0; i < n; i++) this.sizes[i] = v.getInt16(0x26 + 2 * i, true);
    this.firstFrame = v.getUint32(8, true);
    this.unk10 = v.getInt32(16, true);
    this.standFrame = standFrame;
    this._stand = null;
  }
  stand() {
    if (this._stand === null) {
      if (this.unk10 < 0) throw new Error('GetRawStandFrame: no stand frame (NULL)');
      this._stand = this.standFrame(this.firstFrame + this.unk10);
    }
    return this._stand;
  }
}

export function calcOutlineColor(oc, c, mode, flag) {
  if (oc >= 0) {
    if (inRamp(oc) && inRamp(c) && Math.trunc((oc - 10) / 10) === Math.trunc((c - 10) / 10)) {
      if (flag || HEAD_SPECIAL.includes(mode)) return -1;
    }
    if (!HEAD_SPECIAL.includes(mode)) return 244;
  }
  return -1;
}

function roundHalfAway(d) {
  if (d > 0) { const n = Math.trunc(d); return d - n >= 0.5 ? n + 1 : n; }
  if (d < 0) { const n = Math.trunc(d); return n - d >= 0.5 ? n - 1 : n; }
  return 0;
}

function matchClothing(k, trait) {
  if (k === 1 || k === 2) return trait === 9;
  if (k >= 3 && k <= 6) return trait === 6;
  if (k === 7) return trait === 8;
  if (k >= 8 && k <= 12) return trait === 4;
  if (k >= 13 && k <= 16) return trait === 3;
  return false;
}

export class XSex {
  // m: the mother's XBallzQuick {sizes[512], stand(): the BHD stand frame's [x, y, z, ..] per ball}
  constructor(t, anc, seed, m) {
    this.t = [...t]; this.anc = anc; this.seed = seed; this.m = m;
    this.L = new Lz(); this.srcs = []; this.lsrcs = []; this.log = [];
  }

  intVal(t) { return getIntVal(t, this.t[t]); }

  myBall(b, A) {
    if (b < A.nb) return b;
    const idx = b - A.nb;
    for (let k = 10; k < this.L.na; k++) {
      const s = this.srcs[k];
      if (s[0] === A && s[1] === idx) return this.L.nb + k;
    }
    return -1;
  }

  furArea(A, b) {
    if (A.fur === null) return A.group[b] >= 0 ? 0 : -1;
    return A.fur.ballTrait[b] - 0xE;
  }

  tongueSize(b) {
    const sp = this.L.species;
    const i = sp * 2 - ((sp !== 1 ? 8 : 0) + 0x37) + b;
    if (!(i >= 0 && i < TONGUE_SIZES.length)) throw new Error(`GetEffectiveBaseTongueSize: table index ${i}`);
    return TONGUE_SIZES[i];
  }

  sizeDiff(b, sd, A) {
    const a = A.bodyArea[b];
    let f = 100;
    if (AREA_IS_HEAD[a]) f = A.head[1] + A.head[0];
    else if (a >= 4 && a <= 7) f = A.feet[1] + A.feet[0];
    let s = this.m.sizes[b];
    let r = cDiv(s * f, 100);
    if (s < 1) {
      if (a === 16) r = s = this.tongueSize(b);
      else r = s = 0;
    }
    return cDiv((sd + r) * A.scales[1], A.scales[0]) - s;
  }

  addTexture(t) {
    const L = this.L;
    L.textures.push(new Tex(t.name, t.p1, t.p2, t.solid, t.level));
    L.ntex++;
    return L.textures.length - 1;
  }

  texByIndex(ti, A) {
    if (ti < 0) return -1;
    const p = ti < A.textures.length ? A.textures[ti] : null;
    if (p === null) throw new Error('GetMyTextureIndexByTextureIndex: NULL texture (Petz exception 4)');
    for (let i = this.L.textures.length - 1; i >= 0; i--) {
      const q = this.L.textures[i];
      if (q !== null && q.same(p)) return i;
    }
    return this.addTexture(p);
  }

  myTexture(b, A) {
    if (b >= 0) return this.texByIndex(A.tex[b], A);
    if (this.L.ntex === 0) {
      const p = A.textures.length ? A.textures[0] : null;
      if (p === null) throw new Error('GetMyTextureIndex: no base texture (Petz exception 4)');
      this.addTexture(p);
    }
    return 0;
  }

  // PORT: b = -1 reads the rotate byte before ball 0's (the texture vector's pointer) -> true
  // [ORIG-BUG OB-92]
  textureInfo(b, A) { return [this.myTexture(b, A), b >= 0 ? A.rot[b] : true]; }

  reset() {
    const L = this.L;
    L.adj = null;
    L.fur = new Fur();
    L.clothing = null;
    L.littleOne = '';
    L.textures = []; L.ntex = 0;
    L.tex = fill(NB, -1); L.rot = fill(NB, true); L.paint = Array.from({ length: NB }, () => []);
    for (let i = 0; i < Math.max(L.nb, 0); i++) if (L.bodyArea[i] > 0) L.omit[i] = false;
    L.ver = 2;
    L.nlines = L.nlines2 = 0; L.specs = [];
    L.ballLines = Array.from({ length: NB }, () => []);
    L.ballLineFlag = Array.from({ length: NB }, () => [0, 0]);
    L.whiskers = Array.from({ length: 16 }, () => [0, 0, 0]);
    L.ballWhiskers = Array.from({ length: NB }, () => []);
    L.ext = [0, 0, 100]; L.leg = [0, 0]; L.head = [100, 0]; L.feet = [100, 0]; L.scales = [100, 130];
    L.thin = fill(NB, 0); L.fat = fill(NB, 0); L.moves = [];
    L.sizeBaseUsed = false;
    L.na = L.na2 = 10;
    L.numAddGroups = 0;
    this.srcs = Array.from({ length: 10 }, () => [null, 0, 0]);
    L.adds = L.adds.slice(0, 10).map((r) => [...r]);
    while (L.adds.length < 10) L.adds.push(fill(14, 0));
    L.projUsesAdd = false; L.projects = [];
    L.fuzz = fill(NB, 0); L.sizeDiff = fill(NB, 0);
    L.color = fill(NB, 248); L.outlineColor = fill(NB, 244); L.outlineType = fill(NB, 2);
    L.baseColor = [...L.color]; L.group = fill(NB, -1);
    L.calcUnused();
  }

  initFromBase(A) {
    for (let k = 0; k < 10; k++) {
      const r = k < A.adds.length ? [...A.adds[k]] : fill(14, 0);
      r[7] = -1; r[12] = -1;
      this.L.adds[k] = r;
    }
  }

  copyBallInfo(b, A, trait) {
    const L = this.L;
    const ta = this.furArea(A, b);
    const eye = [A.eyes[2], A.eyes[3], A.eyes[0], A.eyes[1]].includes(b);
    if (b < A.nb) {
      L.omit[b] = A.omit[b];
      L.sizeDiff[b] = this.sizeDiff(b, A.sizeDiff[b], A);
      L.outlineType[b] = A.outlineType[b];
      L.outlineColor[b] = eye ? A.outlineColor[b] : calcOutlineColor(A.outlineColor[b], A.baseColor[b], A.outlineType[b], 0);
      L.fuzz[b] = A.fuzz[b];
      L.group[b] = ta;
      L.color[b] = A.baseColor[b];
    } else {
      L.omit[L.nb + L.na] = A.omit[b];
      const src = A.adds[b - A.nb];
      this.srcs.push([A, b - A.nb, b]);
      const r = [-1, 0, 0, 0, 248, -1, 0, -1, -1, 0, 0, 0, -1, -1];
      for (let j = 0; j < 4; j++) r[j] = src[j];
      r[9] = cDiv(A.scales[1] * src[9], A.scales[0]);
      r[10] = src[10]; r[11] = src[11]; r[13] = src[13];
      r[7] = ta;
      r[8] = src[8];
      r[5] = eye ? src[5] : calcOutlineColor(src[5], src[4], src[8], 0);
      r[6] = src[6];
      r[4] = src[4];
      if (ta < 0 || trait === 10) r[12] = this.textureInfo(b, A)[0];
      if (r[13] >= 0) L.sizeBaseUsed = true;
      if (L.na < L.adds.length) L.adds[L.na] = r; else L.adds.push(r);
      L.na++;
      L.na2 = L.na;
    }
    const i = this.myBall(b, A);
    L.thin[i] = A.thin[b];
    L.fat[i] = A.fat[b];
    if (trait === 10) {
      const f = L.fur, k = i - L.nb;
      while (f.pat.length <= k) f.pat.push(0);
      f.pat[k] = 1;
    }
  }

  copyLinezInfo(A, trait) {
    const L = this.L;
    for (let li = 0; li < A.nlines; li++) {
      const sp = A.specs[li];
      const a = A.isPart(sp[0], trait), b = A.isPart(sp[1], trait);
      if (!(a || b)) continue;
      const nw = [...sp];
      if ((!a && A.nb <= sp[0]) || (!b && A.nb <= sp[1])) { this.log.push("#### ERROR: can't handle this case"); continue; }
      nw[0] = this.myBall(sp[0], A);
      nw[1] = this.myBall(sp[1], A);
      if (!(a && b)) {
        // (the other end is a base ball here: the same index in the XSex)
        const o = a ? sp[1] : sp[0];
        if (L.ballLines[o].length > 0 && A.traitOf(o) < trait) continue;
      }
      L.specs.push(nw);
      L.addLineSpec(L.nlines2);
      L.nlines2++;
      L.nlines = L.nlines2;
      this.lsrcs.push([A, li]);
    }
  }

  mixClothingAdjustment(A, trait) {
    for (let k = 1; k < 17; k++) {
      if (A.adj[k][0] && matchClothing(k, trait)) {
        if (this.L.adj === null) this.L.adj = Array.from({ length: 17 }, () => [0, 0, 0, 0, 1.0]);
        this.L.adj[k] = [...A.adj[k]];
      }
    }
  }

  mixGeometry(A, trait) {
    const L = this.L;
    for (let b = 0; b < A.nb + A.na; b++) if (A.isPart(b, trait)) this.copyBallInfo(b, A, trait);
    for (const m of A.moves) if (A.isPart(m[0], trait)) L.moves.push([...m]);
    for (const p of A.projects) {
      if (A.isPart(p[1], trait)) {
        const q = [this.myBall(p[0], A), this.myBall(p[1], A), p[2]];
        if (q[0] >= L.nb || q[1] >= L.nb) L.projUsesAdd = true;
        L.projects.push(q);
      }
    }
    this.copyLinezInfo(A, trait);
    if (A.adj !== null) this.mixClothingAdjustment(A, trait);
  }

  mixWhiskers(A) {
    const L = this.L;
    if (A.areaCount[14] > 0) {
      this.mixGeometry(A, 5);
      for (let i = 0; i < 16; i++) {
        const w = A.whiskers[i];
        if (w[0] === w[1]) break;
        const s = this.myBall(w[0], A), e = this.myBall(w[1], A);
        L.whiskers[i] = [s, e, w[2]];
        L.ballWhiskers[s].push(i & 0xFF);
      }
    }
  }

  fixupEyeSizes() {
    const L = this.L;
    const sc = L.scales[0];
    for (let i = 0; i < L.nb; i++) {
      const iris = i === L.eyes[2] || i === L.eyes[3];
      if (!(iris || i === L.eyes[0] || i === L.eyes[1])) continue;
      const lo = iris ? 0x834 : 0xA8C, hi = iris ? 4000 : 7000;
      const v = (this.m.sizes[i] + L.sizeDiff[i]) * sc;
      if (v < lo) { this.log.push(`# WARNING: ${iris ? 'iris' : ''} ball ${i} pegged to ${lo} (was ${v})`); L.sizeDiff[i] += cDiv(sc - v + lo - 1, sc); }
      if (v > hi) { this.log.push(`# WARNING: ${iris ? 'iris' : ''} ball ${i} pegged to ${hi} (was ${v})`); L.sizeDiff[i] -= cDiv(sc - hi + v - 1, sc); }
    }
  }

  cleanAfterGeometry() {
    this.fixupEyeSizes();
    this.L.initAddedBallz();
    this.L.calcUnused();
    this.L.fixupBodyAreas();
  }

  setBallTextureAndColor(b, A) {
    const L = this.L;
    const add = b >= L.nb;
    let src = b;
    if (add) src = L.adds[b - L.nb][0];
    let bb = src;
    if (add) { const s = this.srcs[b - L.nb]; if (A === s[0]) src = A.nb + s[1]; }
    let ta = this.furArea(A, src);
    if (add && L.group[b] < 0) return;
    if (A.fur !== null) {
      const g = L.group[b];
      if (g >= 0) {
        if (ta < 0) ta = 0;
        if (g + 0xE < 0x12 && ta + 0xE < 0x12) L.group[b] = ta;
        else if (A.fur.traits[g][0] < 0) L.group[b] = ta + 0xE < 0x12 ? ta : 0;
      }
      if (L.group[b] >= 0) bb = A.fur.traits[L.group[b]][0];
    } else if (L.group[b] >= 0) L.group[b] = 0;
    if (!L.fur.isPattern(b, L.nb)) {
      [L.tex[b], L.rot[b]] = this.textureInfo(src, A);
      L.color[b] = baseColorAt(A, bb);         // [ORIG-BUG OB-90]
      if (add) { const r = L.adds[b - L.nb]; r[7] = L.group[b]; r[12] = L.tex[b]; r[4] = L.color[b]; }
    }
    const g = L.group[b];
    if (g >= 0 && L.fur.traits[g][0] < 0) {
      L.fur.traits[g][0] = bb;
      L.fur.cat[g] = g;
      if (A.fur !== null && A.fur.traits[g][1] >= 0) L.fur.traits[g][1] = A.fur.traits[g][1];
    }
  }

  mixFurColors(A) {
    const L = this.L;
    for (let i = 0; i < L.nb + L.na; i++) {
      const g = L.group[i];
      if (g < 0 || L.fur.isPattern(i, L.nb)) continue;
      let c = L.color[i];
      const v = this.intVal(g + 0xE);
      if (!inRamp(c)) {
        if (c !== 244 || A.fur === null) continue;
        const r = A.fur.traits[g][1];
        if (r < 0 || (v === 2 && this.intVal(r + 0xE) === 2)) continue;
        c = v * 10 + 0x13;
      } else c = cMod(c - 10, 10) + (v * 5 + 5) * 2;
      L.color[i] = c;
      if (i >= L.nb) L.adds[i - L.nb][4] = c;
    }
  }

  addPaintBall(i, p, t, A, flag, ramp0) {
    const L = this.L;
    let ramp = ramp0;
    const q = pbCopy(p);
    L.paint[i].push(q);
    q.texture = this.texByIndex(q.texture, A);
    if (flag) {
      const tr = L.fur.ballTrait[i] - 0xE;
      if (tr >= 0) ramp = rampIndex(rampBase(baseColorAt(L, L.fur.traits[tr][0])));
    } else q.group = t;
    if (ramp >= 0) q.color = q.baseColor = rampOff(q.color) + (ramp * 5 + 5) * 2;
  }

  mixPaintGroup(g, A) {
    const L = this.L;
    for (const [b, k] of A.fur.marks[g].fixpaints) {
      const i = this.myBall(b, A);
      if (i < 0) continue;
      const p = A.paint[b][k];
      if (p.group < 0) this.addPaintBall(i, p, -1, A, 0, -1);
      else {
        let t = A.fur.cat[p.group];
        if (t < 0) t = L.group[i];
        const c = rampBase(baseColorAt(L, L.fur.traits[t][0]));
        this.addPaintBall(i, p, t, A, 0, inRamp(c) ? rampIndex(c) : 0);
      }
    }
  }

  mixMarkingPaint(A, kind) {
    if (A.fur === null) return;
    A.fur.marks.forEach((m, g) => { if (m.fixpaints.length + m.fixed.length > 0 && m.type === kind) this.mixPaintGroup(g, A); });
  }

  mixFur(A) {
    const L = this.L;
    for (let i = 0; i < L.nb; i++) { this.setBallTextureAndColor(i, A); L.fuzz[i] = A.fuzz[i]; }
    const nb = L.nb;
    for (let i = nb + 10; i < L.na2 + nb; i++) {
      const r = L.adds[i - nb];
      this.setBallTextureAndColor(i, A);
      if (A !== this.srcs[i - nb][0] && r[10] !== 11 && r[10] !== 12) L.fuzz[i] = r[6] = L.fuzz[r[0]];
    }
    for (let li = 0; li < L.nlines; li++) {
      const sp = L.specs[li];
      const [SL, sidx] = this.lsrcs[li];
      const s = sp[0], e = sp[1];
      const as = L.bodyArea[s], ae = L.bodyArea[e];
      if (as !== 11 && as !== 12 && ae !== 11 && ae !== 12 && as !== 16 && ae !== 16) sp[2] = cDiv(L.fuzz[s] + L.fuzz[e], 2);
      let c = sp[5];
      if (c < 0) c = SL.baseColor[SL.specs[sidx][0]];
      sp[6] = calcOutlineColor(sp[6], c, 1, 1);
      sp[7] = calcOutlineColor(sp[7], c, 1, 1);
    }
    this.mixFurColors(A);
    L.setValid();
    this.mixMarkingPaint(A, 2);
    this.mixMarkingPaint(this.anc[this.t[6]], 3);
  }

  mixTongueColor(A) {
    const L = this.L;
    let c = -1, first = -1;
    for (let i = 0; i < A.nb + A.na; i++) {
      if (A.bodyArea[i] === 16) { c = A.baseColor[i]; if (first < 0) first = i; }
    }
    if (c < 0) c = 1;
    for (let i = 0; i < L.na + L.nb; i++) {
      if (L.bodyArea[i] === 16) {
        [L.tex[i], L.rot[i]] = this.textureInfo(first, A);
        L.group[i] = -1;
        L.color[i] = c;
        if (i >= L.nb) { const r = L.adds[i - L.nb]; r[7] = -1; r[4] = c; r[12] = L.tex[i]; }
      }
    }
    // (to the ancestor's line count over the XSex's specs; past its own never streamed) [ORIG-BUG OB-92]
    for (let li = 0; li < Math.min(A.nlines, L.nlines); li++) {
      const sp = L.specs[li];
      if (L.bodyArea[sp[0]] === 16 && L.bodyArea[sp[1]] === 16) {
        sp[5] = -1;
        if (sp[8] === -1) sp[6] = sp[7] = -1;
        else { if (sp[6] !== 244) sp[6] = c; if (sp[7] !== 244) sp[7] = c; }
      }
    }
  }

  changeBallColor(i, c) { this.L.color[i] = c; if (i >= this.L.nb) this.L.adds[i - this.L.nb][4] = c; }

  // XFurInfo::ChangeFurColorArea appends the ball's present trait, not a [ORIG-BUG OB-93]
  changeColorArea(i, a) {
    const L = this.L, f = L.fur;
    const tr = f.ballTrait[i] - 0xE;
    if (tr >= 0 && !f.bfi.some((x) => x[1] === i)) f.bfi.push([tr, i]);
    if (L.group[i] !== a) { L.group[i] = a; if (i >= L.nb) L.adds[i - L.nb][7] = a; }
  }

  mixSpot(t, reseed) {
    const A = this.anc[this.t[t]];
    if (A.fur === null) return;
    let k = 21;
    while (k < t && this.anc[this.t[k]] !== A) k++;
    if (k === t) this.doMixSpot(A, reseed);
  }

  doMixSpot(A, reseed) {
    const L = this.L, f = A.fur;
    const rng = new GenomeRand(this.seed);
    const mf = this.intVal(0x13), sf = this.intVal(0x14);
    const balls = [], groups = [], paints = [];
    for (let i = 0; i < A.nb + A.na; i++) {
      if (A.omit[i]) continue;
      const tr = f.ballTrait[i] - 0xE;
      if (tr >= 0) {
        const c = rampBase(baseColorAt(A, f.traits[tr][0]));
        const bc = A.baseColor[i];
        if (c !== bc && !(inRamp(c) && inRamp(bc) && rampIndex(c) === rampIndex(bc))) {
          if (f.ballGroup[i] < 0 && !f.isPattern(i, A.nb)) {
            if (this.myBall(i, A) >= 0) balls.push(i);
            else this.log.push(`**** WARNING: spot on addball ${i} (from ${A.portPath}) not in geometry`);
          }
        }
      }
      for (let k = 0; k < A.paint[i].length; k++) if (!isMarkingPaint(f, i, k)) paints.push([i, k]);
    }
    f.marks.forEach((m, g) => { if (m.fixpaints.length + m.fixed.length > 0 && m.type !== 2 && m.type !== 3) groups.push(g); });
    const shuffle = (v) => {
      const n = v.length;
      for (let k = 0; k < n; k++) {
        const r = (rng.rand() >> 2) % n;
        if (k !== r) [v[k], v[r]] = [v[r], v[k]];
      }
    };
    if (balls.length) {
      shuffle(balls);
      for (let idx = cDiv(balls.length * sf, 100) - 1; idx >= 0; idx--) {
        const b = balls[idx], j = this.myBall(b, A), c = A.baseColor[b], sc = L.color[j];
        const off = inRamp(sc) ? rampOff(sc) : 2;
        this.changeBallColor(j, inRamp(c) ? (rampIndex(c) + 1) * 10 + off : c);
        this.changeColorArea(j, FUR_INV[inRamp(c) ? rampIndex(c) : 2] + 5);
      }
    }
    if (groups.length) {
      shuffle(groups);
      for (let idx = cDiv(groups.length * mf, 100) - 1; idx >= 0; idx--) {
        const m = f.marks[groups[idx]];
        const area = markingArea(f, A, m), mc = m.color;
        const a = FUR_INV[inRamp(mc) ? Math.trunc((mc - 10) / 10) : 2] + 5;
        const recolor = (i) => {
          const sc = L.color[i];
          const off = inRamp(sc) ? cMod(sc - 10, 10) : 2;
          this.changeBallColor(i, inRamp(mc) ? rampBase(mc) + off : mc);
          this.changeColorArea(i, a);
        };
        if (area > 0) for (let i = L.na + L.nb - 1; i >= 0; i--) if (L.bodyArea[i] === area) recolor(i);
        for (const fb of m.fixed) { const j = this.myBall(fb, A); if (j >= 0 && L.bodyArea[j] !== area) recolor(j); }
        for (const [b, k, flag] of m.fixpaints) {
          const j = this.myBall(b, A);
          if (j >= 0) this.addPaintBall(j, A.paint[b][k], a, A, flag & 0xFF, -1);
        }
      }
    }
    if (paints.length) {
      shuffle(paints);
      for (let idx = cDiv(paints.length * sf, 100) - 1; idx >= 0; idx--) {
        const [b, k] = paints[idx];
        const p = A.paint[b][k], c = p.color;
        const a = FUR_INV[inRamp(c) ? Math.trunc((c - 10) / 10) : 2] + 5;
        const j = this.myBall(b, A);
        if (j >= 0) this.addPaintBall(j, p, a, A, 0, -1);
        else this.log.push(`#### WARNING: single spot on addball ${b}`);
      }
    }
    if (reseed) reseed();
  }

  moveAdd(i, key, d, sign) {
    const L = this.L;
    let m = L.moves.find((x) => x[0] === i && x[4] === key);
    if (!m) { m = [i, 0, 0, 0, key]; L.moves.push(m); }
    m[1] += sign * d[0]; m[2] += sign * d[1]; m[3] += sign * d[2];
  }

  checkExtraOffset(A, trait) {
    const L = this.L;
    let base = -1, v0 = [0, 0, 0];
    for (let k = 0; k < A.na; k++) {
      const r = A.adds[k];
      if (A.isPart(A.nb + k, trait) && A.traitOf(r[0]) !== trait) {
        const mv = A.ballMove(r[0]);
        if (mv !== null) { v0 = mv.slice(1, 4); base = r[0]; }
      }
    }
    if (base < 0) return false;
    let v1 = [0, 0, 0], v2 = [0, 0, 0], b12 = -1, b11 = -1;
    if (trait === 3) {
      for (let k = 0; k < A.na; k++) {
        const r = A.adds[k];
        if (A.isPart(A.nb + k, 3) && A.traitOf(r[0]) === 3) { if (r[10] === 11) b11 = r[0]; else b12 = r[0]; }
      }
    }
    const mv = L.ballMove(base);
    if (mv !== null) v0 = [v0[0] - mv[1], v0[1] - mv[2], v0[2] - mv[3]];
    if (trait === 3 && L.head[0] - L.head[1] !== A.head[0] - A.head[1] && b11 >= 0 && b12 >= 0 && A.traitOf(base) === 4) {
      const k = (A.head[1] - A.head[0]) - L.head[1] + L.head[0];
      const fr = this.m.stand();
      const d = (o) => [0, 1, 2].map((j) => s16(fr[o][j] - fr[base][j]));
      v1 = d(b12).map((x) => cDiv(x * k, 100));
      v2 = d(b11).map((x) => cDiv(x * k, 100));
    }
    if ([...v0, ...v1, ...v2].every((x) => x === 0)) return false;
    for (let b = 0; b < A.nb + A.na; b++) {
      if (!A.isPart(b, trait)) continue;
      const i = this.myBall(b, A);
      if (i < L.nb) this.moveAdd(i, base, v0, -1);
      else {
        const r = L.adds[i - L.nb];
        if (A.traitOf(r[0]) !== trait) {
          if (r[10] === 12) { r[1] += v1[0]; r[2] += v1[1]; r[3] += v1[2]; }
          if (r[10] === 11) { r[1] += v2[0]; r[2] += v2[1]; r[3] += v2[2]; }
        }
      }
    }
    return true;
  }

  checkBaseOffset(A, trait) {
    const L = this.L;
    const H = this.anc[this.t[4]];
    const hb = L.keyBalls[0];
    const m1 = A.ballMove(hb), m2 = H.ballMove(hb);
    const a = m1 !== null ? m1.slice(1, 4) : [0, 0, 0];
    const b = m2 !== null ? m2.slice(1, 4) : [0, 0, 0];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    if (d.every((x) => x === 0)) return false;
    for (let i = 0; i < A.nb; i++) if (A.isPart(i, trait)) this.moveAdd(this.myBall(i, A), hb, d, 1);
    return true;
  }

  mixTraits(reseed = null) {
    const t = this.t, anc = this.anc, L = this.L;
    L.copyFrom(anc[t[1]]);
    this.reset();
    this.myTexture(-1, anc[t[10]]);
    for (let k = 1; k < N_TRAITS; k++) {
      const ev = getInfo(k, anc.length)[0];
      if (ev === 0) {
        const v = this.intVal(k);
        if (k === 2) L.scales = [v, v];
        else if (k === 12) { L.outlineColor[L.eyes[2]] = v; L.outlineColor[L.eyes[3]] = v; }
        else if (k === 13) L.eyelid = [v, v, -1];
        continue;
      }
      const A = anc[t[k]];
      if (k === 1) this.initFromBase(A);
      else if (k === 3) { L.ext[2] = A.ext[2]; this.mixGeometry(A, 3); }
      else if (k === 4) {
        L.bs = [...A.bs];
        const e = cDiv(A.head[0] - A.head[1] + 100, 2);
        L.head = [e, 100 - e];
        L.ext[1] = A.ext[1];
        L.headRot = [...A.headRot]; L.headTilt = [...A.headTilt];
        this.mixGeometry(A, 4);
      } else if (k === 5) this.mixWhiskers(A);
      else if (k === 6) { const e = cDiv(A.feet[0] - A.feet[1] + 100, 2); L.feet = [e, 100 - e]; this.mixGeometry(A, 6); }
      else if (k === 7) {
        const [, lo, hi] = getInfo(0x17, anc.length);
        const x0 = 1.0 - A.leg[0] / (A.leg[0] > 0 ? hi : lo);
        const x1 = 1.0 - A.leg[1] / (A.leg[1] > 0 ? hi : lo);
        const n = roundHalfAway(this.intVal(0x17) * (x0 > x1 ? x0 : x1) * 0.4);
        L.leg = [clamp(A.leg[0] + n, lo, hi), clamp(A.leg[1] + n, lo, hi)];
        this.mixGeometry(A, 7);
      } else if (k === 8) this.mixGeometry(A, 8);
      else if (k === 9) {
        const [, lo, hi] = getInfo(0x18, anc.length);
        const x = 1.0 - A.ext[0] / (A.ext[0] > 0 ? hi : lo);
        const n = roundHalfAway(this.intVal(0x18) * x * 0.4);
        L.ext[0] = clamp(A.ext[0] + n, lo, hi);
        this.mixGeometry(A, 9);
      } else if (k === 10) { this.mixGeometry(A, 10); this.cleanAfterGeometry(); this.mixFur(A); }
      else if (k === 11) this.mixTongueColor(A);
      else if (k === 21 || k === 22) this.mixSpot(k, reseed);
    }
    const A3 = anc[t[3]];
    if (!this.checkExtraOffset(A3, 3)) this.checkBaseOffset(A3, 3);
    L.setValid();
    return L;
  }
}

// XSex::MixTraits on a genetics.js Phenotype (its ancestors lnz.js Linez; fromLnz each,
// cached on the Linez) -> [the mixed Lz, its LNZ text]; mother: lb.mother(species)
export function mix(ph, reseed, lb) {
  const anc = [];
  for (const a of ph.anc) {
    const A = (a._xsex ??= fromLnz(a));       // one Linez per ancestor: twins (OB-412) are told apart by pointer
    anc.push(anc.includes(A) ? Object.assign(Object.create(Object.getPrototypeOf(A)), A) : A);
  }
  // the XBallzQuick of the mother's XBallz (+0x3080): its ctor 0x00428BD0 takes the path and the prefix, CAT / DOG for every breed;
  // a Bunny's BN.bhd is a second library (+0x178), which the copy has not
  const dog = ph.anc[ph.t[1]].portPath.startsWith('Dogz');
  const x = new XSex(ph.t, anc, ph.seed, lb.mother(dog ? 2 : 1));
  const L = x.mixTraits(reseed);
  return [L, streamOut(L)];
}
