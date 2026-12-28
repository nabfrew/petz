// Ballz pixel renderer: JS XBallz::DisplayBallzFrame 0x0042E810 (from the per-ball screen data on), ZOrder 0x0042D9C0,
//   SetBallTextureInfo 0x0042DDF0, XDrawPort::XFillCircleEx 0x0043C8A0 + fill routines, circle and
//   fuzz tables (_initStaticCircleLookup 0x0043A390), DoDrawLine 0x0042FCA0 / XDrawLine(LRB)
//   0x0043D800, DrawAllWhiskers 0x0042E5D0 / XDrawWhiskerLine 0x0043D170, DrawPaintBallz 0x0042E240,
//   DrawEyeball 0x0042F2D0, palette / ITable / translate table (CreateITable 0x0043A720), textures.
// Output is the 8-bit port, byte for byte.

import { tdiv as cdiv, xround as roundHalfAway, normAngle as normalizeAngle, cosT, sinT } from './petmath.js';

// ============================================================ helpers
// LNZ parser fix-up ([Ballz Info] 0x0044C0D5, [Linez] 0x0044D898, [Paint Ballz] 0x0044EDB0)
export const lnzColorFixup = (c) => (c === 0 ? 0xf4 : c === 0xff ? 0xf5 : c === 8 ? 0xf8 : c === 9 ? 7 : c);
// Fill routines / XDrawLine(LRB) / XRemapColor (e.g. 0x0043B249): NB opposite pairing.
export const drawColorFixup = (c) => (c === 0xff ? 0xf4 : c === 0 ? 0xf5 : c === 8 ? 7 : c === 9 ? 0xf8 : c);

// Z shade inside a 10-entry ramp (0x0042ECCB, DoDrawLine, DrawPaintBallz); clamp 0x00430E10.
export function shadeColor(c, shade) {
  if (c >= 10 && c < 150) {
    const g = Math.trunc((c - 10) / 10), lo = g * 10 + 10, hi = g * 10 + 19, v = c + shade;
    return v < lo ? lo : v > hi ? hi : v;
  }
  return c;
}

// 1-px line walk of 0x0043CF90 / CalcOffsetTable 0x0043D510.
export function bresenham(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const adx2 = 2 * Math.abs(dx), ady2 = 2 * Math.abs(dy);
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  let x = x0, y = y0;
  const out = [[x, y]];
  if (adx2 > ady2) {
    let d = ady2 - (adx2 >> 1);
    while (x !== x1) {
      if (d >= 0) { y += sy; d -= adx2; }
      x += sx; d += ady2;
      out.push([x, y]);
    }
  } else {
    let d = adx2 - (ady2 >> 1);
    while (y !== y1) {
      if (d >= 0) { x += sx; d -= ady2; }
      y += sy; d += adx2;
      out.push([x, y]);
    }
  }
  return out;
}

// ============================================================ palette
// Windows 8-bit static colours (CreatePetzPalette 0x00425A20 entries 8, 9, 246, 247 and 243/231).
// PORT: machine dependent.
const WIN_STATIC = { 8: [192, 220, 192], 9: [166, 202, 240], 246: [255, 251, 240], 247: [160, 160, 164] };
const WIN_SYSCOLOR = { 243: [0, 0, 128], 231: [192, 192, 192] };

// Runtime palette 0x0063ABB8 from the PALETTE.bmp colour table (data/palette.json).
export function loadGamePalette(bmpPal) {
  const pal = bmpPal.map((c) => [c[0], c[1], c[2]]);
  for (const [i, c] of Object.entries(WIN_STATIC)) pal[+i] = [...c];
  pal[0] = [0, 0, 0];
  pal[255] = [255, 255, 255];
  for (const [i, c] of Object.entries(WIN_SYSCOLOR)) pal[+i] = [...c];
  return pal;
}

export const itableIndex = (r, g, b) => ((b & 0xf0) << 4) | (g & 0xf0) | (r >> 4);

// sITable 0x0063D534: nearest of entries 1..254 (first wins), then system entries stamped.
export function buildITable(pal) {
  const it = new Uint8Array(4096);
  for (let i = 0; i < 4096; i++) {
    const r = (i & 15) * 17, g = ((i >> 4) & 15) * 17, b = ((i >> 8) & 15) * 17;
    let best = 0x7fffffff, bj = 1;
    for (let j = 1; j < 255; j++) {
      const p = pal[j];
      const d = (r - p[0]) * (r - p[0]) + (g - p[1]) * (g - p[1]) + (b - p[2]) * (b - p[2]);
      if (d < best) { best = d; bj = j; }
    }
    it[i] = bj;
  }
  for (let j = 0; j < 10; j++) it[itableIndex(...pal[j])] = j;
  for (let j = 0xee; j < 0xf8; j++) it[itableIndex(...pal[j])] = j;
  return it;
}

// XDrawPort::sColorIndexTranslateTable 0x0063B2B0
export function buildTranslateTable(pal, itable) {
  const t = new Array(256);
  for (let c = 0; c < 256; c++) t[c] = itable[itableIndex(...pal[c])];
  for (let c = 10; c < 150; c++) t[c] = c;
  return t;
}

// ============================================================ circle tables
export const NROWS = 8385;
export const MAXD = 129;
export const tbase = (d) => ((d - 1) * d) / 2;
const arcIntegral = (x, r) => Math.sqrt(r * r - x * x) * (x * 0.5) + Math.asin(x / r) * r * r * 0.5;  // 0x0043A6E0

// XDrawPort::_initStaticCircleLookup 0x0043A390: 58695 rand() calls (order d, row, k).
export class CircleTables {
  constructor(rng) {
    const ind0 = new Int32Array(NROWS);
    let w = 1;
    for (let d = 2; d <= MAXD; d++) {
      const r = d * 0.5, half = (d + 1) >> 1, start = w;
      for (let i = 1; i <= half; i++) {
        const dy = r - i;
        const nw = -Math.sqrt(r * r - dy * dy);
        let x = Math.floor(nw + r);
        if (!(dy < 0.0)) {
          let cov = (arcIntegral((x + 1) - r, r) - arcIntegral(nw, r)) - dy;
          while (cov < 0.5) { x++; cov = (arcIntegral((x + 1) - r, r) - arcIntegral(x - r, r)) - dy; }
        }
        ind0[w++] = x;
      }
      let src = start + d - half - 1;          // mirror 0x0043A5B1
      for (let k = 0; k < d - half; k++) ind0[w++] = ind0[src--];
    }
    if (w !== NROWS) throw new Error('circle table size');
    this.ind = Array.from({ length: 8 }, () => new Int16Array(NROWS));
    this.width = new Int16Array(NROWS);
    let g = 0;
    for (let d = 1; d <= MAXD; d++) {
      const lim = ((d + 1) >> 1) - 1;
      for (let row = 0; row < d; row++) {
        const b = ind0[g];
        this.ind[0][g] = b;
        this.width[g] = (d - 2 * b) & 0xff;
        for (let k = 1; k < 8; k++) {
          const m = lim < k ? lim : k;
          const v = (b + (rng.rand() >> 2) % (m + 1) - (m >> 1)) & 0xff;
          this.ind[k][g] = v >= 128 ? v - 256 : v;
        }
        g++;
      }
    }
  }
}

// ============================================================ port
// What the circle code sees of an XTexture: flat bottom-up memory.
export class Texture {
  constructor(mem, w, h, rb, tileW, tileH) { Object.assign(this, { mem, w, h, rb, tileW, tileH }); }
}

// XDrawPort: bottom-up 8-bit DIB.  Pixel (x, y) at (H-1-(y+oy))*rb + x+ox.  Writes outside are dropped.
export class Port {
  constructor(w, h, fill = 0, origin = [0, 0]) {
    this.W = w; this.H = h;
    this.rb = (w + 3) & ~3;
    [this.ox, this.oy] = origin;
    this.mem = new Uint8Array(this.rb * h).fill(fill);
    this.translate = Array.from({ length: 256 }, (_, i) => i);
    this.off = null;
    this.tables = null;
  }

  // _initCircleLookup 0x0043A2C0
  initCircleLookup(tables) {
    this.tables = tables;
    this.off = [];
    const first = new Uint8Array(NROWS);
    for (let d = 1; d <= MAXD; d++) first[tbase(d)] = 1;
    for (let k = 0; k < 8; k++) {
      const ind = tables.ind[k];
      const o = new Int32Array(NROWS + 1);
      for (let j = 0; j < NROWS; j++) {
        if (first[j] || j === 0) o[j] = ind[j];
        else o[j] = (((ind[j] + this.rb - ind[j - 1]) + 0x8000) & 0xffff) - 0x8000;
      }
      this.off.push(o);
    }
  }

  // the shown part (all; StagePort: the window) from / to a top-down image of it, wW x wH
  get wW() { return this.W; }
  get wH() { return this.H; }
  get margin() { return 0; }
  load(img) {
    const { wW, wH, margin: m, rb } = this;
    for (let y = 0; y < wH; y++) this.mem.set(img.subarray(y * wW, (y + 1) * wW), (this.H - 1 - m - y) * rb + m);
  }
  store(img) {
    const { wW, wH, margin: m, rb } = this;
    for (let y = 0; y < wH; y++) { const o = (this.H - 1 - m - y) * rb + m; img.set(this.mem.subarray(o, o + wW), y * wW); }
  }

  // top-down pixel write used by the line/whisker code
  setTD(x, y, c) { this.mem[(this.H - 1 - y) * this.rb + x] = c; }

  // top-down (H x W) copy of the image
  image() {
    const out = new Uint8Array(this.W * this.H);
    for (let y = 0; y < this.H; y++) out.set(this.mem.subarray((this.H - 1 - y) * this.rb, (this.H - 1 - y) * this.rb + this.W), y * this.W);
    return out;
  }

  fill(addr, n, c) {
    if (n <= 0) return;
    const a = Math.max(addr, 0), b = Math.min(addr + n, this.mem.length);
    if (a < b) this.mem.fill(c, a, b);
  }

  put(addr, c) { if (addr >= 0 && addr < this.mem.length) this.mem[addr] = c; }

  // Texel copy of every fill routine: flag: add to texels < 10 only; else add if add != 0.
  texCopy(dst, tex, src, n, add, flag) {
    for (let i = 0; i < n; i++) {
      const s = src + i;
      let v = s >= 0 && s < tex.mem.length ? tex.mem[s] : 0;   // TBD: out-of-texture reads
      if (flag) { if (v < 10) v = (v + add) & 0xff; } else if (add) v = (v + add) & 0xff;
      this.put(dst + i, v);
    }
  }

  color(c) { return this.translate[drawColorFixup(c) & 0xff]; }

  // _calcInitOffset 0x0043B1F0: address of the circle's BOTTOM row at x = L.
  calcInitOffset(crb, d) { return (this.H - crb.rect[1] - this.oy - d) * this.rb + crb.rect[0] + this.ox; }
}

export const STAGE_MARGIN = 128;                 // _c_XStage_MaxBallSize 0x00640E20

// The stage's draw port (XStage +0xC) for a w x h window: XStage::InitStage 0x004691F0 makes it 128 pixels
// larger on every side (0x004692E9), DrawSprites sets its origin to (128, 128) (0x0046983E) and XCopyBits
// takes only rects of the window from it.  A pet draws unclipped, its lines are clamped into the port
// (drawLineLrb) and a jittered circle runs on into the next memory row: at the edges of this port, out
// of sight.  The margin is never read, so it needs no contents.
export class StagePort extends Port {
  // desktop: its size, which the stage has (scene.js DESKTOP; default: the window's)
  constructor(w, h, [dw, dh] = [w, h]) {
    super(dw + 2 * STAGE_MARGIN, dh + 2 * STAGE_MARGIN, 0, [STAGE_MARGIN, STAGE_MARGIN]);
    this.win = [w, h];
  }
  get wW() { return this.win[0]; }
  get wH() { return this.win[1]; }
  get margin() { return STAGE_MARGIN; }
}

// ============================================================ circles
// CircleRenderBlock (0x40 bytes).  RenderBlock ctor 0x0042EF00 + DisplayBallzFrame clears.
export function newCrb(kw = {}) {
  return Object.assign({ mode: 0, color: 0xf4, outline: 0xf4, fuzz: 0, tex: null, add: 0, flag: false, type: -1,
    rect: [0, 0, 0, 0], texoff: null, angle: 0, cut: 0, clip: null }, kw);
}

// _initTextureDrawing 0x00439F10 -> [source address in tex.mem, delta = texRb - portRb]
function initTextureDrawing(port, crb, d) {
  const tex = crb.tex;
  const delta = tex.rb - port.rb;
  const dd = crb.fuzz + d;
  let x = cdiv(tex.w - dd, 2), y = cdiv(tex.h - dd, 2);
  const p = crb.texoff;
  if (p && (p[0] !== 0 || p[1] !== 0)) {
    const x0 = x, y0 = y;
    const sx = cdiv(p[0] * dd, 128), sy = cdiv(p[1] * dd, 128);
    x += sx; y += sy;
    if (x < 0) { do { x += tex.tileW; } while (x < 0); }
    while (x + dd > tex.w) x -= tex.tileW;
    if (y < 0) { do { y += tex.tileH; } while (y < 0); }
    while (dd + y > tex.h) y -= tex.tileH;
    if (x !== x0 + sx || y !== y0 + sy) {
      p[0] = cdiv((x - x0) << 7, dd);
      p[1] = cdiv((y - y0) << 7, dd);
    }
  }
  return [tex.rb * y + x, delta];
}

// XFillNormalCircle 0x0043B230 (type -1)
function fillNormal(port, crb) {
  const [L, , R] = crb.rect;
  const d = R - L - 1;
  const c = port.color(crb.color);
  const W = port.tables.width, offs = port.off[crb.fuzz], g = tbase(d);
  let dst = port.calcInitOffset(crb, d);
  const tex = crb.tex;
  if (tex) {
    let [src, delta] = initTextureDrawing(port, crb, d);
    dst += offs[g]; src += offs[g];
    for (let j = 0; j < d; j++) {
      port.texCopy(dst, tex, src, W[g + j], crb.add, crb.flag);
      const o = offs[g + j + 1];
      dst += o; src += o + delta;
    }
  } else {
    for (let j = 0; j < d; j++) { dst += offs[g + j]; port.fill(dst, W[g + j], c); }
  }
}

// XFillEmbossCircle 0x0043B440: type 0 = 1-px outline at each row's left end, -2 = right end.
function fillEmboss(port, crb) {
  const [L, , R] = crb.rect;
  const d = R - L - 1;
  const cf = port.color(crb.color), co = port.color(crb.outline);
  const left = crb.type === 0;
  const W = port.tables.width, offs = port.off[crb.fuzz], g = tbase(d);
  let p = port.calcInitOffset(crb, d);
  const tex = crb.tex;
  if (tex) {
    let [src, delta] = initTextureDrawing(port, crb, d);
    p += offs[g]; src += offs[g];
    for (let j = 0; j < d; j++) {
      const w = W[g + j];
      let o;
      if (left) {
        port.put(p, co);
        p += 1;
        if (w - 1 > 0) port.texCopy(p, tex, src, w - 1, crb.add, crb.flag);
        o = offs[g + j + 1];
        p += o - 1;
      } else {
        const n = w - 1;
        if (n > 0) port.texCopy(p, tex, src, n, crb.add, crb.flag);
        port.put(p + Math.max(n, 0), co);
        o = offs[g + j + 1];
        p += o;
      }
      src += o + delta;
    }
  } else {
    for (let j = 0; j < d; j++) {
      p += offs[g + j];
      const w = W[g + j];
      if (left) { port.put(p, co); port.fill(p + 1, w - 1, cf); } else { port.fill(p, w - 1, cf); port.put(p + w - 1, co); }
    }
  }
}

// XFillOutlineCircle 0x0043B7C0: outline thickness t = type-1.
function fillOutline(port, crb) {
  const [L, , R] = crb.rect;
  const d = R - L - 1;
  const cf = port.color(crb.color), co = port.color(crb.outline);
  const tb = port.tables;
  const W = tb.width, offs = port.off[crb.fuzz], g = tbase(d), ind = tb.ind[crb.fuzz];
  let p = port.calcInitOffset(crb, d);
  const t = crb.type - 1;
  const tex = crb.tex;
  if (d <= 2 * t) {
    for (let j = 0; j < d; j++) { p += offs[g + j]; port.fill(p, W[g + j], co); }
    return;
  }
  let src = 0, delta = 0;
  if (tex) {
    [src, delta] = initTextureDrawing(port, crb, d);
    p += offs[g]; src += offs[g];
  }
  const gi = tbase(d - 2 * t);
  let ii = 0;
  for (let j = 0; j < d; j++) {
    if (!tex) p += offs[g + j];
    const w = W[g + j];
    if (t <= 0) {
      if (tex) {
        port.put(p, co);
        let q = p + 1;
        const n = w - 2;
        if (n > 0) { port.texCopy(q, tex, src + 1, n, crb.add, crb.flag); q += n; }
        port.put(q, co);
      } else {
        port.put(p, co);
        port.fill(p + 1, Math.max(w - 2, 0), cf);
        port.put(p + w - 1, co);
      }
    } else {
      const counter = d - j;
      if (t < counter && counter <= d - t) {
        const wi = tb.width[gi + ii];
        const diff = w - wi;
        const lw0 = ind[gi + ii] - ind[g + j] + t;
        const lw = lw0 < 1 ? 1 : lw0 > diff ? diff : lw0;
        const rw = diff - lw;
        port.fill(p, lw, co);
        if (tex) port.texCopy(p + lw, tex, src + lw, wi, crb.add, crb.flag);
        else port.fill(p + lw, wi, cf);
        port.fill(p + w - rw, rw, co);
        ii++;
      } else port.fill(p, w, co);
    }
    if (tex) { const o = offs[g + j + 1]; p += o; src += o + delta; }
  }
}

const roundCut = (B) => roundHalfAway(B);

// XFillRotatedCircle 0x0043AD50 (type -4, eyelids); angle already NormalizeAngle(0x80 - angle).
function fillRotated(port, crb) {
  const [L, , R] = crb.rect;
  const d = R - L - 1;
  const c = port.color(crb.color);
  const W = port.tables.width, offs = port.off[crb.fuzz], g = tbase(d);
  let ebp = port.calcInitOffset(crb, d);
  let rowStart = ebp;
  const hcut = crb.cut - 1;
  if (hcut < 1) return false;
  const a = crb.angle;
  if (Math.abs(a) < 3 || hcut >= d) {
    for (let j = 0; j < hcut; j++) { ebp += offs[g + j]; port.fill(ebp, W[g + j], c); }
    return true;
  }
  if (Math.abs(a) > 0x7d) {
    const s = d - hcut;
    for (let j = 0; j < s; j++) ebp += offs[g + j];
    for (let j = s; j < d; j++) { ebp += offs[g + j]; port.fill(ebp, W[g + j], c); }
    return true;
  }
  const x = normalizeAngle(a + 0x40) * (2 * Math.PI) * (1.0 / 256);
  const slope = -Math.tan(x);
  const r = d * 0.5;
  const m = -(hcut - r);
  let Bv = (((m * Math.sin(x) - r) * slope) + -(m * Math.cos(x))) + r;
  const path1 = crb.angle > 0 && crb.angle <= 0x80;
  for (let j = 0; j < d; j++) {
    ebp += offs[g + j];
    const w = W[g + j];
    const cc = roundCut(Bv);
    if (path1) {
      if (cc > d) { /* nothing */ } else if (cc < 0) port.fill(ebp, w, c);
      else {
        const q = cc + rowStart;
        if (q > ebp) port.fill(q, w - q + ebp, c); else port.fill(ebp, w, c);
      }
    } else if (cc < 0) { /* nothing */ } else if (cc > d) port.fill(ebp, w, c);
    else {
      const n = cc - ebp + rowStart;
      if (n > 0) port.fill(ebp, w < n ? w : n, c);
    }
    rowStart += port.rb;
    Bv += slope;
  }
  return true;
}

// MSVC signed division by a constant (imul magic; sar; add sign bit).
function mulhiDiv(x, magic, shift) {
  const m = BigInt(magic >= 0x80000000 ? magic - 0x100000000 : magic);
  let q = Number((BigInt(x) * m) >> 32n) >> shift;
  return q + (q < 0 ? 1 : 0);
}
const SPECULAR_COLOURS = [0x1b, 0x14, 0x13, 0x11, 0x0e, 0x0c, 0x0a];

// XDrawHackSpecular 0x0043C700 (type -3)
function drawHackSpecular(port, crb) {
  const loc = newCrb({ rect: [...crb.rect] });
  fillCircleEx(port, loc);
  let [L, T, R, B] = loc.rect;
  let q = mulhiDiv(R - L, 0x99999999, 2);
  R += q; L += q; T += q; B += q;
  q = mulhiDiv(R - L, 0x99999999, 1);
  L -= q; T -= q; R += q; B += q;
  for (const col of SPECULAR_COLOURS) {
    q = mulhiDiv(R - L, 0xd5555555, 1);
    R += q; L += q; T += q; B += q;
    q = mulhiDiv(R - L, 0xd5555555, 0);
    B += q; L -= q; T -= q; R += q;
    loc.rect = [L, T, R, B];
    loc.color = loc.outline = col;
    if (B - T > 1) { fillCircleEx(port, loc); [L, T, R, B] = loc.rect; }
  }
}

// XDrawClipCircle 0x0043BEF0: draw crb only inside crb.clip (shrunk by its outline).
function drawClipCircle(port, crb) {
  const tb = port.tables;
  const A = crb, Bc = crb.clip;
  const [L, T, R, Bt] = A.rect;
  const d = R - L - 1;
  const cf = port.color(A.color);
  const co = A.outline < 0 ? cf : port.color(A.outline);
  const W = tb.width, gA = tbase(d), offsA = port.off[A.fuzz];
  let rowA = port.calcInitOffset(A, d);
  const t = A.type - 1;
  const dB = Bc.rect[2] - Bc.rect[0] - 1;
  const gB = tbase(dB), offsB = port.off[Bc.fuzz];
  let rowB = port.calcInitOffset(Bc, dB);
  let rowsEnd = d, topSkip = 0;
  const tB = Math.max(Bc.type - 1, 0);
  const bl = Bc.rect[0] + tB, bt = Bc.rect[1] + tB, br = Bc.rect[2] - tB, bb = Bc.rect[3] - tB;
  if (bt - T > 0) topSkip = bt - T;
  if (Bt - bb > 0) rowsEnd = d - (Bt - bb);
  if (rowsEnd <= topSkip || L >= br || T >= bb || R <= bl || Bt <= bt) return false;
  let iB = gB, oB = gB;
  const n0 = Bc.rect[3] - Bt - rowsEnd + d;
  if (n0 > 0) {
    for (let i = 0; i < n0; i++) rowB += offsB[gB + i];
    iB += n0; oB += n0;
  }
  const span = (ra, rbb, wa, wb) => {
    const rel = tB - ra + rbb;
    if (rel > 0) return [Math.min(wa - rel, wb - 2 * tB), rel];
    return [Math.min(wa, wb - 2 * tB + rel), 0];
  };
  const tex = A.tex;
  if (tex) {
    let [src, delta] = initTextureDrawing(port, A, d);
    rowA += offsA[gA]; src += offsA[gA];
    let oA = gA + 1, counter = d, iA = gA;
    while (counter > topSkip) {
      if (counter <= rowsEnd) {
        rowB += offsB[oB];
        const [n, st] = span(rowA, rowB, W[iA], W[iB]);
        if (n > 0) port.texCopy(rowA + st, tex, src + st, n, A.add, A.flag);
        iB++; oB++;
      }
      const o = offsA[oA++];
      rowA += o; src += o + delta;
      iA++; counter--;
    }
    return true;
  }
  if (d <= 2 * t || A.type === -1) {
    const col = A.type === -1 ? cf : co;
    let counter = d, iA = gA, oA = gA;
    while (counter > topSkip) {
      rowA += offsA[oA++];
      if (counter <= rowsEnd) {
        rowB += offsB[oB];
        const [n, st] = span(rowA, rowB, W[iA], W[iB]);
        if (n > 0) port.fill(rowA + st, n, col);
        iB++; oB++;
      }
      iA++; counter--;
    }
    return true;
  }
  const ind = tb.ind[A.fuzz];
  const gi = tbase(d - 2 * t);
  let wIi = gi, indIi = gi, indOi = gA;
  let counter = d, iA = gA, oA = gA;
  while (counter > topSkip) {
    rowA += offsA[oA++];
    const inner = t < counter && counter <= d - t;
    if (counter <= rowsEnd) {
      rowB += offsB[oB];
      const wa = W[iA];
      let [rem, skip] = span(rowA, rowB, wa, W[iB]);
      if (rem > 0) {
        if (inner) {
          const wi = W[wIi];
          const diff = wa - wi;
          const lw0 = ind[indIi] - ind[indOi] + t;
          const lw = lw0 < 1 ? 1 : lw0 > diff ? diff : lw0;
          const rw = diff - lw;
          let p = rowA + skip;
          const k = lw - skip;
          let sk;
          if (k > 0) {
            const n1 = Math.min(rem, k);
            port.fill(p, n1, co);
            rem -= n1; p += n1; sk = 0;
          } else sk = skip - lw;
          if (rem > 0) {
            const k2 = wa - rw - lw - sk;
            if (k2 > 0) {
              const n2 = Math.min(rem, k2);
              port.fill(p, n2, cf);
              p += n2; rem -= n2;
            }
            if (rem > 0) port.fill(p, Math.min(rem, rw), co);
          }
        } else port.fill(rowA + skip, rem, co);
      }
      iB++; oB++;
    }
    if (inner) { wIi++; indIi++; }
    iA++; indOi++; counter--;
  }
  return true;
}

// XDrawPort::XFillCircleEx 0x0043C8A0.  Mutates crb like the original.  Returns its bool.
export function fillCircleEx(port, crb) {
  let [L, T, R, B] = crb.rect;
  if (R - L <= 1) return false;
  const f = Math.min(Math.max(crb.fuzz, 0), 7);
  crb.fuzz = f;
  if ((R - L) + f - 1 > 0x7f) {
    const s = 0x80 - f, h = cdiv(s, 2);
    const dx = cdiv(R + L, 2) - h, dy = cdiv(T + B, 2) - h;
    crb.rect = [dx, dy, s + dx, s + dy];
    [L, T, R, B] = crb.rect;
  }
  if (!crb.clip) {
    if (L < -port.ox || R > port.W - port.ox || T < -port.oy || B > port.H - port.oy) return false;
  }
  const mode = crb.mode;
  if (mode === 1 || mode === 2) throw new Error('GDI XFillSystemCircle 0x00414670 (Circle Render Mode 1/2)');
  if (mode !== 0) return false;
  if (crb.clip) return drawClipCircle(port, crb);
  const ty = crb.type;
  if (ty === -4) { crb.angle = normalizeAngle(0x80 - crb.angle); return fillRotated(port, crb); }
  if (ty === -3) drawHackSpecular(port, crb);
  else if (ty === -2 || ty === 0) fillEmboss(port, crb);
  else if (ty === -1) fillNormal(port, crb);
  else fillOutline(port, crb);
  return true;
}

// ============================================================ textures
// Filmstrip 8-bit DIB loader 0x00442640 -> {img: top-down Uint8Array, w, h}.
export function loadTextureBmp(buf, pal, itable) {
  const v = new DataView(buf), d = new Uint8Array(buf);
  const off = v.getUint32(10, true), hs = v.getUint32(14, true);
  const w = v.getInt32(18, true), h = v.getInt32(22, true), bpp = v.getUint16(28, true);
  if (bpp !== 8 || v.getUint32(30, true) !== 0) throw new Error('texture BMP is not 8-bit BI_RGB');
  const lut = new Uint8Array(256);
  for (let p = 0; p < 256; p++) {
    const q = 14 + hs + 4 * p;
    const c = [d[q + 2], d[q + 1], d[q]];
    const same = c[0] === pal[p][0] && c[1] === pal[p][1] && c[2] === pal[p][2];
    lut[p] = (p !== 0 && p !== 255 && same) ? p : itable[itableIndex(...c)];
  }
  const stride = (w + 3) & ~3, ah = Math.abs(h);
  const img = new Uint8Array(w * ah);
  for (let y = 0; y < ah; y++) {
    const sy = h > 0 ? ah - 1 - y : y;     // bottom-up file rows -> top-down
    for (let x = 0; x < w; x++) img[y * w + x] = lut[d[off + sy * stride + x]];
  }
  return { img, w, h: ah };
}

// XTexture + shared XTexture::XTiled.  [Texture List] `file t [w [,] h]` (ParseTexture 0x00448B30).
// remap tables REMAP_A 0x006218E0 / REMAP_B 0x00621944 come from data/exe_tables.json.
export class GameTexture {
  constructor(bmp, t, w = 256, h = 256, remap) {
    this.REMAP = remap;                     // [A 10x10, B 10x10]
    this.t = t; this.w = w; this.h = h;
    this.remap = t > 0;
    this.ramp = t > 1 ? (t >= 10 && t < 150 ? Math.trunc((t - 10) / 10) : 0) : -1;
    const { img, w: iw, h: ih } = bmp;
    this.rb = (w + 3) & ~3;
    const buf = new Uint8Array(h * this.rb);           // InitAndTile 0x0046D180: tiles from (0,0)
    for (let y = 0; y < h; y += ih) {
      for (let x = 0; x < w; x += iw) {
        const hh = Math.min(ih, h - y), ww = Math.min(iw, w - x);
        for (let yy = 0; yy < hh; yy++) for (let xx = 0; xx < ww; xx++) buf[(y + yy) * this.rb + x + xx] = img[yy * iw + xx];
      }
    }
    this.tiled = buf;
    let n = Math.trunc(w / iw);
    this.tileW = (n >= 2 && n * iw === w) ? iw * (n >> 1) : w >> 1;   // XTiled+0x17C
    n = Math.trunc(h / ih);
    this.tileH = (n >= 2 && n * ih === h) ? ih * (n >> 1) : h >> 1;   // XTiled+0x180
    this.shade = this.cramp = -1;                     // +0x13C / +0x140
    this.cache = new Map();
    this.circleCache = new Map();
  }

  // XTexture::SetRemap 0x0046DB50
  setRemap(c) {
    if (c >= 10 && c < 150) {
      this.shade = (c - 10) % 10;
      this.cramp = this.remap ? Math.trunc((c - 10) / 10) : 0;
    } else this.shade = this.cramp = -1;
  }

  // XTexture::GetTextureOffset 0x0042E200
  offset() { const v = (this.cramp + 1) * 10; return this.ramp < 0 ? v - 10 : v; }

  // GetBits 0x0046DC00 / CreateRemap 0x0046DE00 -> top-down (h x rb), cached by shade.
  bits() {
    if (this.shade < 0 || this.cramp < 0) return this.tiled;
    if (!this.cache.has(this.shade)) {
      const [A, B] = this.REMAP;
      const lut = new Uint8Array(256);
      for (let v = 0; v < 256; v++) lut[v] = v;
      for (let v = 10; v < 150; v++) {
        const s = (v - 10) % 10, r = Math.trunc((v - 10) / 10);
        if (this.remap && this.ramp < 0) lut[v] = (A[this.shade][s] + 10) & 0xff;
        else { const o = B[this.shade][s]; lut[v] = (r === this.ramp ? o : o + 10 * r + 10) & 0xff; }
      }
      const out = new Uint8Array(this.tiled.length);
      for (let i = 0; i < out.length; i++) out[i] = lut[this.tiled[i]];
      this.cache.set(this.shade, out);
    }
    return this.cache.get(this.shade);
  }

  // Flat bottom-up memory for the circle code: XTexture memory is a bottom-up DIB like the port
  // (DrawFilmstripImage 0x004405A2..: dst row = bits + rb*(H - oy - bottom)), tiled top-down from (0,0).
  asCircleTexture() {
    const key = this.shade < 0 || this.cramp < 0 ? -1 : this.shade;
    if (!this.circleCache.has(key)) {
      const td = this.bits(), mem = new Uint8Array(td.length);
      for (let y = 0; y < this.h; y++) mem.set(td.subarray(y * this.rb, (y + 1) * this.rb), (this.h - 1 - y) * this.rb);
      this.circleCache.set(key, new Texture(mem, this.w, this.h, this.rb, this.tileW, this.tileH));
    }
    return this.circleCache.get(key);
  }
}

// ============================================================ lines, whiskers
// Vertex4List::s_vinfo 0x0063B3B0 (size) and s_fuzzTables 0x0063B3C8: process lifetime.
export class LineStatics {
  constructor() { this.vinfoSize = 0; this.fuzz = Array.from({ length: 8 }, () => []); }
}

// The one LineStatics of a process: class statics set up by the static ctors 0x0043D330 / 0x0043D3B0,
// grown only by CalcOffsetTable 0x0043D510, never reset, so every XBallz of a run shares them.
// statics: a session's process statics (oberon.js ob.statics, a SceneRun's .statics).
//.
export function lineStatics(statics) {
  if (!statics.Vertex4List) statics.Vertex4List = new LineStatics();
  return statics.Vertex4List;
}

// XDrawLine(p, p, int) 0x0043CF90: dropped if an end is off-port; colour stored raw.
export function drawLine1px(port, p1, p2, colour) {
  const H = port.H, W = port.W, ox = port.ox || 0, oy = port.oy || 0;
  for (const [x, y] of [p1, p2]) if (x < -ox || x >= W - ox || y < -oy || y >= H - oy) return;
  for (const [x, y] of bresenham(p1[0] + ox, p1[1] + oy, p2[0] + ox, p2[1] + oy)) port.setTD(x, y, colour & 0xff);
}

// XDrawWhiskerLine 0x0043D170
export function drawWhisker(port, wrb, rng) {
  let { x1, y1, x2, y2 } = wrb;
  if (x1 === x2 && y1 === y2) return;
  if (wrb.tick - cdiv(wrb.tick, 6) * 6 === 0) {
    const k = ((rng.rand() >> 2) % 6) - 3;
    const dx = x1 - x2, dy = y2 - y1;
    const twoLen = 2.0 * Math.sqrt(dx * dx + dy * dy);
    const a = roundHalfAway((dx * k) / twoLen), b = roundHalfAway((dy * k) / twoLen);
    x2 += b; y2 += a;
  }
  drawLine1px(port, [x1, y1], [x2, y2], wrb.colour);
}

// XDrawPort::XDrawLine(LineRenderBlock*) 0x0043D800 (software mode 0).  Pixels go to the port's flat
// bottom-up memory (a span that runs past a row end continues in the neighbouring memory row).  The corners are clamped into
// the port, not clipped [ORIG-BUG OB-311].
export function drawLineLrb(port, lrb, tables, statics, rng) {
  const H = port.H, W = port.W, ox = port.ox || 0, oy = port.oy || 0;
  const fuzz = Math.min(Math.max(lrb.fuzz, 0), 7);
  lrb.fuzz = fuzz;
  const { x1, y1, x2, y2 } = lrb;
  if (x1 === x2 && y1 === y2) return;
  const dx = x1 - x2, dy = y2 - y1;
  const twoLen = 2.0 * Math.sqrt(dx * dx + dy * dy);
  const w1 = lrb.w1, w2 = lrb.w2;
  const rx1 = roundHalfAway(((w1 - 1) * dx) / twoLen), ry1 = roundHalfAway(((w1 - 1) * dy) / twoLen);
  const rx2 = roundHalfAway(((w2 - 1) * dx) / twoLen), ry2 = roundHalfAway(((w2 - 1) * dy) / twoLen);
  const v = [[x1 - ry1, y1 - rx1], [x1 + ry1, y1 + rx1], [x2 + ry2, y2 + rx2], [x2 - ry2, y2 - rx2]];
  const half = fuzz >> 1;
  const minX = half - ox, maxX = (half - fuzz) + (W - ox) - 1, minY = -oy, maxY = H - oy - 1;
  for (const p of v) {                                   // vertex clamp, not clipping
    p[0] = p[0] < minX ? minX : p[0] > maxX ? maxX : p[0];
    p[1] = p[1] < minY ? minY : p[1] > maxY ? maxY : p[1];
  }
  const xs = v.map((p) => p[0]), ys = v.map((p) => p[1]);   // Vertex4List::CalcBounds 0x0043D440
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const width = bx1 - bx0 + fuzz + 1, height = by1 - by0 + 1;
  const top = by0, left = bx0 - half;
  if (bx1 - bx0 <= 0 && by1 - by0 <= 0) return;
  if ((lrb.mode || 0) !== 0) return;                     // GDI Polygon (XFill4SystemPoly 0x00414400)
  const loc = v.map((p) => [p[0] - left, p[1] - top]);
  const tex = lrb.texture;
  if (tex && (width > tex.w || height > tex.h)) return;  // "Polygon too big for given texture"
  if (statics.vinfoSize < height) statics.vinfoSize = Math.max(height, 2 * statics.vinfoSize);   // CalcOffsetTable 0x0043D510
  const xl = new Array(height).fill(0x7fff), xr = new Array(height).fill(-0x8000);
  for (const i of [3, 2, 1, 0]) {
    const j = i > 0 ? i - 1 : 3;
    for (const [px, py] of bresenham(loc[i][0], loc[i][1], loc[j][0], loc[j][1])) {
      if (px < xl[py]) xl[py] = px;
      if (px > xr[py]) xr[py] = px;
    }
  }
  if (fuzz > 0) {
    const T = statics.fuzz[fuzz];
    if (T.length < height) while (T.length < statics.vinfoSize) T.push(((rng.rand() >> 2) % (fuzz + 1)) - half);
    for (let r = 0; r < height; r++) { xl[r] += T[r]; xr[r] += T[r]; }
  }
  const base = tables[drawColorFixup(lrb.colour) & 0xff];
  const lc = lrb.left >= 0 ? tables[drawColorFixup(lrb.left) & 0xff] : base;
  const rc = lrb.right >= 0 ? tables[drawColorFixup(lrb.right) & 0xff] : base;
  const oc = lrb.outline;
  const texel = (r, xloc) => {
    const th = tex.h, tw = tex.w;
    const k = ((th - height) >> 1) + (height - 1 - r);      // bottom-up texture memory row
    const t = tex.pixels[(th - 1 - k) * tex.rb + ((tw - width) >> 1) + xloc];
    const b = lrb.tex_base || 0;
    if (lrb.tex_low) return t < 10 ? (b + t) & 0xff : t;
    return b !== 0 ? (b + t) & 0xff : t;
  };
  for (let r = height - 1; r >= 0; r--) {          // bottom row first (memory order): spans that spill past a row end overlap the next row
    const y = top + r + oy;
    const a = xl[r], b = xr[r];
    const n = b - a + 1;
    const X = left + ox;
    if (oc === -1 || oc === 1) {
      for (let xx = a; xx <= b; xx++) port.setTD(X + xx, y, tex ? texel(r, xx) : base);
    } else if (oc === 0) {
      if (n > 2) {
        port.setTD(X + a, y, lc);
        for (let xx = a + 1; xx < b; xx++) port.setTD(X + xx, y, tex ? texel(r, xx) : base);
        port.setTD(X + b, y, rc);
      } else {
        for (let xx = a; xx < a + Math.max(n, 0); xx++) port.setTD(X + xx, y, lc);
      }
    }
  }
  if (oc === 1) {
    for (const [px, py] of bresenham(v[0][0] + ox, v[0][1] + oy, v[3][0] + ox, v[3][1] + oy)) port.setTD(px, py, lc);
    for (const [px, py] of bresenham(v[1][0] + ox, v[1][1] + oy, v[2][0] + ox, v[2][1] + oy)) port.setTD(px, py, rc);
  }
}

// XBallz::DoDrawLine 0x0042FCA0: LinezInfo -> LineRenderBlock (null = not drawn).
function makeLrb(line, s, e, mode = 0, noTextures = false) {
  for (const b of [s, e]) if (!(b.active ?? true) || b.omit || b.r <= 0) return null;
  const x1 = s.x - 1, y1 = s.y - 1, x2 = e.x - 1, y2 = e.y - 1;   // NB -1 (whiskers have none)
  if (x1 === x2 && y1 === y2) return null;
  let w1 = cdiv(line.thick1 * Math.min(2 * s.r - 1, 127), 100);
  let w2 = cdiv(line.thick2 * Math.min(2 * e.r - 1, 127), 100);
  if (w1 < 1 && w2 < 1) return null;
  w1 = Math.max(w1, 1); w2 = Math.max(w2, 1);
  const lrb = { mode, colour: 0xf4, left: line.left, fuzz: line.fuzz, texture: null, tex_base: 0, tex_low: false,
    x1, y1, x2, y2, w1, w2, right: line.right, outline: line.outline };
  const shade = cdiv(s.shade + e.shade, 2);
  const c = line.color;
  if (c >= 0 && !s.recoloured && !e.recoloured) lrb.colour = shadeColor(c, shade);
  else {
    const ball = c === -1 ? s : e;
    const cc = shadeColor(ball.color, shade);
    lrb.colour = cc;
    const t = ball.tex;
    if (t && cc >= 10 && cc < 150) {
      t.setRemap(cc);
      lrb.texture = { pixels: t.bits(), w: t.w, h: t.h, rb: t.rb };
      lrb.tex_base = t.offset();
      lrb.tex_low = t.ramp >= 0;
    }
  }
  if (noTextures) lrb.texture = null;
  return lrb;
}

// ============================================================ rotation
const sRotatePoint = (v, a, b, c, d) => {   // XBallz::sRotatePoint 0x0042B7B0
  let [x, y, z] = v;
  if (a) { const C = cosT(a), S = sinT(a); [x, z] = [(z * S + x * C) >> 8, (z * C - x * S) >> 8]; }
  if (b) { const C = cosT(b), S = sinT(b); [x, y] = [(y * S + x * C) >> 8, (y * C - x * S) >> 8]; }
  if (c) { const C = cosT(c), S = sinT(c); [y, z] = [(y * C + z * S) >> 8, (z * C - y * S) >> 8]; }
  if (d) { const C = cosT(d), S = sinT(d); [y, z] = [(y * C + z * S) >> 8, (z * C - y * S) >> 8]; }
  v[0] = x; v[1] = y; v[2] = z;
  return v;
};

// XBallz::DoHeadRotation 0x0042B8B0 with center NULL.
function doHeadRotation(v, hp) {
  let [x, y, z] = v;
  if (hp[2]) { const c = cosT(hp[2]), s = sinT(hp[2]); [x, y] = [(y * s + x * c) >> 8, (y * c - x * s) >> 8]; }
  if (hp[1]) { const c = cosT(hp[1]), s = sinT(hp[1]); [y, z] = [(y * c + z * s) >> 8, (z * c - y * s) >> 8]; }
  if (hp[0]) { const c = cosT(hp[0]), s = sinT(hp[0]); [x, z] = [(z * s + x * c) >> 8, (z * c - x * s) >> 8]; }
  v[0] = x; v[1] = y; v[2] = z;
  return v;
}

// XBallz::RotateBallPoint 0x0042BB60
export function rotateBallPoint(v, ball, state) {
  const [r6, r7, r8] = ball.rot || [0, 0, 0];
  sRotatePoint(v, r7, r8, r6, 0);
  if (ball.head) doHeadRotation(v, state.head || [0, 0, 0]);
  const r = state.rot || [0, 0, 0, 0];
  sRotatePoint(v, r[0], r[2], r[1], r[3]);
  return v;
}

// ============================================================ driver
// Per-XBallz state kept between frames (XBallz ctor 0x00428F30).
export class BallzDrawState {
  constructor(n = 512) {
    this.order = Array.from({ length: n }, (_, i) => i);   // +0x9A20
    this.zshade = new Array(n).fill(0);                    // +0xA220
    this.zlast = new Array(n).fill(9999);                  // +0xAA20
    this.forceSort = true;                                 // +0x78E8
    this.texrot = new Map();                               // +0x10E8 + 52*ball
    this.lines = new LineStatics();
  }
}

// XBallz::ZOrder 0x0042D9C0 (used when the scene has no precomputed order)
export function zorder(st, z, n, active, key, eyes, zrange, slope, chainOn) {
  const tol = st.forceSort ? 0 : 4;
  st.forceSort = false;
  const order = st.order;
  const a = key[1], b = key[8];
  const haveRef = a >= 0 && b >= 0 && zrange !== 0;
  const refz = haveRef ? cdiv(z[b] + z[a], 2) : 0;
  let swapped = n > 1;
  while (swapped) {
    swapped = false;
    for (let i = 0; i < n - 1; i++) {
      const p = order[i], q = order[i + 1];
      if (z[q] - z[p] > tol) { order[i] = q; order[i + 1] = p; swapped = true; }
    }
  }
  if (haveRef) {
    const D = slope * 0.02 + 2.2;
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue;
      const zr = z[i] - refz;
      if (Math.abs(zr - st.zlast[i]) > 10) {
        const s = roundHalfAway((zr * 6) * D / zrange);
        st.zshade[i] = Math.max(-6, Math.min(6, s));
        st.zlast[i] = zr;
      }
    }
  }
  const k874 = key[0], k880 = key[3];
  const [e0, e1] = eyes;
  if (k874 < 0 || e0 < 0 || e1 < 0 || k880 < 0) return;
  const pos = new Array(order.length).fill(0);
  for (let i = 0; i < n; i++) pos[order[i]] = i;
  const swap = (p, q) => { order[pos[p]] = q; order[pos[q]] = p; const t = pos[p]; pos[p] = pos[q]; pos[q] = t; };
  for (const e of [e1, e0]) if (z[e] < z[k874] && pos[e] < pos[k874]) swap(e, k874);
  if (chainOn) {
    const arr = [key[3], key[6], key[4], key[5]];
    for (let k = 0; k < 4; k++) for (let j = 0; j < k; j++) { const p = arr[j], q = arr[j + 1]; if (pos[p] > pos[q]) swap(p, q); }
  }
}

// XBallz::SetBallTextureInfo 0x0042DDF0 (+ Very Fast Render kill at 0x0042ED6F)
function setBallTextureInfo(crb, st, bi, ball, state, veryFast) {
  const tex = ball.tex, c = crb.color;
  if (!tex || !(c >= 10 && c < 150)) { crb.tex = null; crb.add = 0; crb.flag = false; return; }
  tex.setRemap(c);
  crb.tex = tex.asCircleTexture();
  crb.add = tex.offset();
  crb.flag = tex.ramp >= 0;
  if (!(ball.tex_rotate ?? 1)) crb.texoff = null;
  else {
    // the identity at first: the ctor's loop over the 512 records (0x00429056..0x00429105)
    if (!st.texrot.has(bi)) st.texrot.set(bi, { dx: 0, dy: 0, acc: [0, 0], R: [[256, 0, 0], [0, 256, 0], [0, 0, 256]] });
    const s = st.texrot.get(bi);
    const R = [[256, 0, 0], [0, 256, 0], [0, 0, 256]].map((u) => rotateBallPoint([...u], ball, state));
    const old = s.R;
    const out = [0, 1, 2].map((i) => [0, 1, 2].map((j) => cdiv(old[0][i] * R[0][j] + old[1][i] * R[1][j] + old[2][i] * R[2][j], 256)));
    const [o6, o7, o8] = out[2];
    s.dx = (o6 === 0 && o8 === 0) ? 0 : roundHalfAway(Math.atan2(o6, o8) * 256.0 / (2 * Math.PI));
    s.dy = (o7 === 0 && o8 === 0) ? 0 : roundHalfAway(Math.atan2(o7, o8) * 256.0 / (2 * Math.PI));
    s.acc[0] += s.dx;
    s.acc[1] += s.dy;
    s.R = R;
    crb.texoff = s.acc;
  }
  if (veryFast) crb.tex = null;
}

// PaintBallInfo +0x1C..+0x33 and +0x6C..+0x7B before the first Update
export const newPaintMem = () => ({ cached: -1, r: 0, size: -1, off: [0, 0, 0], rect: [0, 0, 0, 0] });

// PaintBallInfo (0x90 bytes; Parse 0x0044EDB0, Update 0x0044F1C0, CalcBounds 0x0044F450)
export class PaintBall {
  constructor(p, fix) {
    if (p.dir) this.dir = p.dir.map(Number);           // already normalised by the LNZ parser
    else {
      const dx = +(p.dx ?? 0), dy = +(p.dy ?? 0), dz = +(p.dz ?? -1);
      const k = 1.0 / Math.sqrt((dx * dx + dy * dy) + dz * dz);
      this.dir = [k * dx, k * dy, k * dz];
    }
    this.pct = p.pct ?? 30;
    // what Update and CalcBounds leave in the record (+0x1C diameter, +0x20 r, +0x24 size, +0x28 offset,
    // +0x6C its circle's rect): the Linez's own object, as `scroll`
    this.mem = p.mem ?? newPaintMem();
    this.texture = p.texture ?? -1;
    this.color = fix(p.color);
    this.scroll = p.scroll ?? [0, 0];         // +0x3C / +0x40: the Linez's own array (pet.js)
    this.front = !!(p.front ?? 1);
    this.group = p.group ?? -1;
    const ctype = p.type ?? -1;
    let outline = fix(p.outline ?? 0);
    if (ctype === -1 || ctype === -4 || ctype === -3) outline = -1;
    this.crb = newCrb({ mode: 0, color: this.color, outline, fuzz: p.fuzz ?? 0, type: ctype,
      rect: [...this.mem.rect] });
    this.baseFuzz = this.crb.fuzz;
  }

  update(diam) {
    const m = this.mem;
    if (diam !== m.cached) {
      m.size = cdiv(this.pct * diam, 100);
      this.setRect([0, 0, m.size + 1, m.size + 1]);
      m.cached = diam;
      m.r = cdiv(diam, 2);
      const [d0, d1, d2] = this.dir;
      const k = m.r / Math.sqrt(d2 * d2 + d1 * d1 + d0 * d0);
      m.off = [roundHalfAway(k * d0), roundHalfAway(k * d1), roundHalfAway(k * d2)];
    }
    this.crb.texoff = this.scroll;
    this.crb.tex = null;
    this.crb.color = this.color;
    return [this.crb, [...m.off]];
  }

  setRect(rect) { this.crb.rect = this.mem.rect = rect; }

  // Without `front` the rect is centred again from where the last frame left it (update sets it to 0 only
  // for a new diameter), and its centre (L + R) / 2 truncates toward 0: the pixel depends on that
  // [ORIG-BUG OB-530]
  calcBounds(v, prect) {
    const crb = this.crb, { r, size } = this.mem;
    if (this.front) {
      if (v[2] >= 0) return false;
      const m = r < -v[2] ? r : -v[2];
      const s = cdiv(size * m, r);
      if (s <= 1) return false;
      this.setRect([0, 0, s + 1, s + 1]);
    }
    let [L, T, R, B] = crb.rect;
    const ox = cdiv(prect[0] + prect[2], 2) - cdiv(L + R, 2);
    const oy = cdiv(prect[1] + prect[3], 2) - cdiv(T + B, 2);
    L += ox; T += oy; R += ox; B += oy;
    this.setRect([L, T, R, B]);                        // in place, before the test for 0, 0 (0x0044F51A)
    if (v[2] > 0) {
      const x = v[0], y = v[1];
      if (x === 0 && y === 0) return false;
      const d = Math.sqrt(x * x + y * y);
      const R2 = r + v[2];
      const nx = roundHalfAway((x * R2) / d), ny = roundHalfAway((y * R2) / d);
      this.setRect([L + nx, T + ny, R + nx, B + ny]);
    } else this.setRect([L + v[0], T + v[1], R + v[0], B + v[1]]);
    return true;
  }
}

// XBallz::DrawPaintBallz 0x0042E240 (last [Paint Ballz] entry first; parent's Z shade)
// groups: XBallz +0x7AEC, the colour-group overrides a paint sets (paint.js; 0x0042E352)
function drawPaintBallz(port, bi, ball, parent, st, state, textures, veryFast, groups = null) {
  const diam = parent.rect[2] - parent.rect[0] - 1;
  const paints = ball.paints || [];
  if (diam < 4 || !paints.length) return;
  for (let pi = paints.length - 1; pi >= 0; pi--) {
    const pb = paints[pi];
    const [crb, v] = pb.update(diam);
    rotateBallPoint(v, ball, state);
    crb.fuzz = pb.baseFuzz;
    if (groups && pb.group >= 0 && pb.group < groups.length && groups[pb.group] >= 0) crb.color = groups[pb.group];
    crb.color = shadeColor(crb.color, st.zshade[bi]);
    if (pb.texture >= 0) {
      const tex = pb.texture < textures.length ? textures[pb.texture] : null;
      const c = crb.color;
      if (!tex || !(c >= 10 && c < 150)) { crb.tex = null; crb.add = 0; crb.flag = false; } else {
        tex.setRemap(c);
        crb.tex = veryFast ? null : tex.asCircleTexture();
        crb.add = tex.offset(); crb.flag = tex.ramp >= 0;
        const s = st.texrot.get(bi);
        if (parent.texoff && crb.texoff && s) { crb.texoff[0] += s.dx; crb.texoff[1] += s.dy; }
      }
    }
    if (pb.calcBounds(v, parent.rect)) {                  // PaintBallInfo::DrawIt 0x0044F6B0
      crb.clip = parent;
      fillCircleEx(port, crb);
      pb.setRect(crb.rect);                              // (a circle over 127 is made smaller, for good)
      crb.clip = null;
    }
  }
}

// XBallz::DrawEyeball 0x0042F2D0: iris (clipped to the eye) + eyelid (rotated circle).
function drawEyeball(port, bi, scene, parent, size, center, state, renderMode) {
  const balls = scene.balls;
  const [, e1] = scene.eyes;
  const [i0, i1] = scene.irises;
  const iris = bi === e1 ? i1 : i0;
  let lid = bi === e1 ? (state.lid1 || 0) : (state.lid0 || 0);
  lid = Math.max(0, Math.min(100, lid));
  const ri = balls[iris], re = balls[bi];
  let dx = ri.x - re.x, dy = ri.y - re.y;
  const mode = state.look_mode || 0;
  if (mode === 2) dx = dy = 0;
  else {
    if (mode === 1) { dx += state.look[0]; dy += state.look[1]; }
    if (dx !== 0 || dy !== 0) {
      const d = Math.sqrt(dy * dy + dx * dx);
      if (d > size) { const k = size / d; dx = Math.trunc(dx * k); dy = Math.trunc(dy * k); }   // _ftol truncation
    }
  }
  const isz = ri.r;
  const cx = center[0] + dx, cy = center[1] + dy;
  const crb = newCrb({ mode: renderMode, type: ri.type, color: ri.color, outline: ri.outline, fuzz: ri.fuzz,
    rect: [cx - isz, cy - isz, cx + isz, cy + isz], clip: parent });
  if (lid === 0) { fillCircleEx(port, crb); return; }
  const rot = (v, e) => rotateBallPoint(v, balls[e], state);
  const avg = (a, b) => [0, 1, 2].map((i) => cdiv(a[i] + b[i], 2));
  const ang = (y, x) => (y === 0 && x === 0 ? 0 : roundHalfAway(Math.atan2(y, x) * 256.0 / (2 * Math.PI)));
  const [e0] = scene.eyes;
  const up = avg(rot([0, 256, 0], e1), rot([0, 256, 0], e0));
  const rt = avg(rot([256, 0, 0], e1), rot([256, 0, 0], e0));
  const tilt4 = ang(up[2], roundHalfAway(Math.sqrt(up[0] * up[0] + up[1] * up[1]))) * 4;
  const w = Math.abs(tilt4);
  let angle;
  if (w <= 64) angle = -ang(up[0], up[1]);
  else if (w >= 192) angle = ang(rt[1], rt[0]);
  else angle = cdiv(ang(rt[1], rt[0]) * w - (256 - w) * ang(up[0], up[1]), 256);
  let lo = bi === e1 ? (state.lidoff1 || 0) : -(state.lidoff0 || 0);
  lo = cdiv(lo * (100 - lid), 100);
  if (Math.abs(lo) > 9) angle += lo;
  else {
    const t = ang(rt[2], roundHalfAway(Math.sqrt(rt[1] * rt[1] + rt[0] * rt[0])));
    const adj = cdiv(((lo > 0 ? t : -t) + 27) * lo, 27) - cdiv(t, 3);
    angle += adj;
    if (adj > 0) {
      const x = Math.abs(3 * adj) * (100 - lid) * (100 - lid);
      lid = roundHalfAway((x * 1.5624999605279300e-06 + 1.0) * lid);   // float32 0x00598320
    }
  }
  let lid2 = lid + cdiv((100 - lid) * tilt4, 256);
  lid2 = lid2 < 1 ? 1 : lid2 > 100 ? 100 : lid2;
  angle = normalizeAngle(angle);
  const h = cdiv((parent.rect[3] - parent.rect[1]) * lid2, 100);
  const th = angle * (2 * Math.PI * 0.00390625);
  const sn = Math.sin(th), mcs = -Math.cos(th);
  const D = -(((h - size) + dy * mcs) + dx * sn);
  if (D < 0.0) {
    const ox = roundHalfAway(D * sn), oy = roundHalfAway(D * mcs);
    const [L, T, R, B] = crb.rect;
    crb.rect = [L + ox, T + oy, R + ox, B + oy];
  }
  fillCircleEx(port, { ...crb });
  const lidc = { ...crb, rect: [...parent.rect], color: scene.eyelid_color ?? 244, fuzz: 0, clip: null, cut: h,
    outline: 0xf4, type: -4, angle };
  fillCircleEx(port, lidc);
}

// ============================================================ scene
// Normalise a scene (defaults, LNZ colour fix-up, per-ball lists).  textures: GameTexture[] for
// scene.textures (loaded by the caller: file access is async in the browser).
export function loadScene(scene, textures) {
  const fix = scene.colors_fixed ? (c) => c : lnzColorFixup;
  const opt = Object.assign({ z_shade_slope: 0, circle_render_mode: 0, line_render_mode: 0, draw_linez_before_ballz: 1,
    default_linez_thickness: 100, very_fast_render: false, chain_on: false }, scene.options || {});
  scene.options = opt;
  scene.key_balls = [...(scene.key_balls || []), ...new Array(10).fill(-1)].slice(0, 10);
  scene.eyes = scene.eyes || [-1, -1];
  scene.irises = scene.irises || [-1, -1];
  scene.state = scene.state || {};
  scene._textures = textures;
  for (const b of scene.balls) {
    b.color = fix(b.color);
    b.outline = fix(b.outline ?? 0);
    b.fuzz = b.fuzz ?? 1;
    b.type = b.type ?? 2;
    b.extra_fuzz = b.extra_fuzz ?? 0;
    b.area = b.area ?? 1;
    b.texture = b.texture ?? -1;
    b.tex = b.texture >= 0 && b.texture < textures.length ? textures[b.texture] : null;
    b.line_list = []; b.whisker_list = []; b.paints = [];
    b.after_lines = false;
  }
  const lines = [];
  for (const ln of scene.lines || []) {
    const L = { start: ln.start, end: ln.end, fuzz: ln.fuzz ?? 0,
      thick1: ln.thick1 ?? opt.default_linez_thickness, thick2: ln.thick2 ?? opt.default_linez_thickness };
    const raw = [ln.color ?? -1, ln.left ?? 0xf4, ln.right ?? 0xf4];
    const o = ln.outline;
    L.outline = (o === null || o === undefined) ? (raw[1] === -1 && raw[2] === -1 ? -1 : 0) : o;
    const a = ln.after;
    L.after = (a === null || a === undefined || a === -1) ? opt.draw_linez_before_ballz === 0 : !!a;
    [L.color, L.left, L.right] = raw.map((c) => (c < 0 ? c : fix(c)));
    const balls = scene.balls;
    if (balls[L.start].omit || balls[L.end].omit) continue;   // "drawing line to omited ball"
    lines.push(L);
    for (const bb of [L.start, L.end]) {                        // Linez::AddLineSpec 0x0044D930 (u8)
      balls[bb].line_list.push((lines.length - 1) & 0xff);
      if (L.after) balls[bb].after_lines = true;
    }
  }
  scene._lines = lines;
  for (const w of scene.whiskers || []) {
    const col = w.color !== undefined ? w.color : scene.balls[w.end].color;   // whisker +8 (parse time)
    scene.balls[w.start].whisker_list.push({ start: w.start, end: w.end, colour: col });
  }
  for (const p of scene.paint || []) scene.balls[p.ball].paints.push(new PaintBall(p, fix));
  return scene;
}

// XSpeciesInfo::IsAHeadBall's table 0x005998A0 (pose.js HEAD_AREAS)
const HEAD_AREAS_R = new Set([8, 11, 12, 14, 15, 16, 17, 18, 20]);

// XBallz::DisplayBallzFrame 0x0042E810 from the per-ball screen data on.  scene.stacked (hold.js
// stackedHook; null: nothing stacked): per ball in Z order, before the skip tests, a head-area ball
// counts: the first draws the mode-1 sprite with DrawStacked(port, 1) (0x0042EA8A), the one that makes
// the count the head-ball total with (port, 2) (0x0042EAB5); an omitted ball draws its mode-0 entry
// instead of itself (0x0042EB48); a drawn ball draws it after its fill, before its after-lines
// (0x0042EE3B). .
// XBallz::Clip 0x0042E710's four XCopyBits rects, the draw rect r outside the clip rect c, each cut to
// the draw rect (the save port is its size); an inverted band copies nothing
export function clipBands(rect, inner) {
  const [L, T, R, B] = rect, [cl, ct, cr, cb] = inner;
  const out = [];
  for (let [l, t, r, b] of [[L, T, R, ct], [L, cb, R, B], [L, ct, cl, cb], [cr, ct, R, cb]]) {
    l = Math.max(l, L); t = Math.max(t, T); r = Math.min(r, R); b = Math.min(b, B);
    if (l < r && t < b) out.push([l, t, r, b]);
  }
  return out;
}

// scene.clip (BallState +0xE8 set; null: off) = {threshold: +0x100 + +0xEC, fn: the Clip}: the first
// drawn ball (after the r <= 0 / area 14 skips) with frame z below the threshold calls it before it
// is drawn (0x0042EB73); none -> after the loop (0x0042EE9D)
export function render(scene, port, rng, st) {
  const balls = scene.balls, opt = scene.options, state = scene.state;
  let n = balls.length;
  const z = balls.map((b) => b.z);
  const active = balls.map((b) => b.active ?? true);
  const zs = balls.filter((b) => b.active ?? true).map((b) => b.z);
  const zrange = scene.z_range ?? (zs.length ? Math.max(...zs) - Math.min(...zs) : 0);   // BallFrameEx+0x12C
  if (scene.order) {                                 // ZOrder already run by the owner (pose.js XBallz)
    st.order = [...scene.order];
    st.zshade = [...scene.zshade];
    n = st.order.length;
  } else zorder(st, z, n, active, scene.key_balls, scene.eyes, zrange, opt.z_shade_slope, opt.chain_on);
  balls.forEach((b, i) => { b.shade = st.zshade[i]; });
  const lines = scene._lines;
  const lineDone = new Set(), drawn = new Array(balls.length).fill(false);
  const statics = st.lines;
  const [e0, e1] = scene.eyes;
  const [i0, i1] = scene.irises;

  const drawAllLines = (bi) => {                      // XBallz::DrawAllLines 0x0042E500
    const ll = balls[bi].line_list;
    for (let q = ll.length - 1; q >= 0; q--) {
      const li = ll[q];
      if (lineDone.has(li) || li >= lines.length) continue;
      const ln = lines[li];
      if (ln.after && !(drawn[ln.start] && drawn[ln.end])) continue;
      const lrb = makeLrb(ln, balls[ln.start], balls[ln.end], opt.line_render_mode, opt.very_fast_render);
      if (lrb) drawLineLrb(port, lrb, port.translate, statics, rng);
      lineDone.add(li);
    }
  };

  const stk = scene.stacked ?? null;
  let heads = 0, firstHead = false;
  const stacked0 = (bi) => {                          // mode-0 entry bi
    const arr = stk.arr;
    if (bi < arr.length && arr[bi] !== null && arr[bi] !== undefined) stk.draw(port, arr[bi], 0);
  };

  const crb = newCrb({ mode: opt.circle_render_mode });
  const clip = scene.clip ?? null;
  let clipped = false;
  for (let k = 0; k < n; k++) {
    const bi = st.order[k];
    const b = balls[bi];
    if (stk !== null && HEAD_AREAS_R.has(b.area ?? 1)) {
      heads++;
      if (!firstHead) {
        firstHead = true;
        if (stk.one !== null) stk.draw(port, stk.one, 1);
      }
      if (heads === stk.headTotal && stk.one !== null) stk.draw(port, stk.one, 2);
    }
    if (!active[bi]) continue;
    const isEye = (bi === e0 || bi === e1) && bi >= 0;
    if (bi === i0 || bi === i1) continue;
    if (b.omit) {
      if (stk !== null) stacked0(bi);
      continue;
    }
    const r = b.r;
    if (r <= 0 || b.area === 14) continue;
    if (clip !== null && !clipped && b.z < clip.threshold) { clipped = true; clip.fn(); }
    const cx = b.x, cy = b.y;
    crb.rect = [cx - r, cy - r, cx + r, cy + r];
    if (b.line_list.length) drawAllLines(bi);
    const g = state.eye_grow || 0;
    if (isEye && g) { const [L, T, R, B] = crb.rect; crb.rect = [L - g, T - g, R + g, B + g]; }
    crb.type = b.type;
    crb.color = isEye ? b.color : shadeColor(b.color, st.zshade[bi]);
    crb.outline = b.outline;
    crb.fuzz = b.fuzz + b.extra_fuzz;
    setBallTextureInfo(crb, st, bi, b, state, opt.very_fast_render);
    if (fillCircleEx(port, crb)) {
      drawPaintBallz(port, bi, b, crb, st, state, scene._textures, opt.very_fast_render, scene.group_color ?? null);
      if (isEye) drawEyeball(port, bi, scene, crb, r, [cx, cy], state, opt.circle_render_mode);
      for (let q = b.whisker_list.length - 1; q >= 0; q--) {   // XBallz::DrawAllWhiskers 0x0042E5D0
        const w = b.whisker_list[q];
        const e = balls[w.end];
        drawWhisker(port, { tick: scene.tick || 0, x1: cx, y1: cy, x2: e.x, y2: e.y, colour: w.colour }, rng);
      }
    }
    drawn[bi] = true;
    if (stk !== null) stacked0(bi);
    if (b.after_lines && b.line_list.length) drawAllLines(bi);
  }
  if (clip !== null && !clipped) clip.fn();
}
