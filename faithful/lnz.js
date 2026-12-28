// LNZ ("Linez") parser, emulating Petz 4.exe: JS LinezCache::SetupCache 0x0040F820, LinezCache::_parseFile 0x0040F0F0,
//   Linez::ReallyLoadLinezFile 0x0044B0F0 (section by section, game order).
// Files are found through a Resolver over data/manifest.json (XMemory::XFindNamedResource
// 0x00417010 ignores the directory part of a name).

import { MsvcRand } from './petmath.js';

const INT_MIN = -0x80000000;
const INT_MAX = 0x7fffffff;

const cIsspace = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\v' || ch === '\f' || ch === '\r';
const cIsdigit = (ch) => ch >= '0' && ch <= '9';

// MSVCRT atoi: skip white space, optional sign, decimal digits, 32-bit wrap.
export function atoi(s) {
  let i = 0;
  const n = s.length;
  while (i < n && cIsspace(s[i])) i++;
  let neg = false;
  if (i < n && (s[i] === '+' || s[i] === '-')) { neg = s[i] === '-'; i++; }
  let v = 0;
  while (i < n && cIsdigit(s[i])) { v = (v * 10 + s.charCodeAt(i) - 48) >>> 0; i++; }
  return neg ? (-v) | 0 : v | 0;
}

// MSVCRT strtod(s, NULL) 0x78015DA4 on a getdouble buffer: the longest prefix
// [sign] (digits [. [digits]] | . digits) [e [sign] digits], 0 when there is none.  Rounded as _ld12tod
// 0x78001D23 does: up only if the round bit is set and _ZeroTail 0x78027F64 finds a bit below it, a test
// that starts one bit late, so a remainder of exactly 3/4 (and 1/2) is dropped; only possible with more than
// 15 digits or a positive exponent (no shipped number).  PORT: exact powers of ten, 80-bit products in the original
// (about 1 in 30000 random numbers of 18 or more digits is 1 ulp off).  Below the smallest normal double: +0.
const NUM = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?/;
const bitLen = (n) => n.toString(2).length;
function strtod(s) {
  const m = NUM.exec(s);
  if (!m) return 0;
  const ip = m[2] ?? '', fp = m[3] ?? m[4] ?? '';
  const digits = (ip + fp).replace(/^0+/, '');
  const e10 = Number(m[5] ?? 0) - fp.length;
  const neg = m[1] === '-';
  if (!digits) return neg ? -0 : 0;
  let v;
  if (digits.length + e10 > 310) v = Infinity;
  else if (digits.length + e10 < -330) return 0;
  else if (digits.length <= 15 && e10 <= 0) v = Math.abs(Number(m[0]));
  else {
    const num = BigInt(digits) * 10n ** BigInt(Math.max(e10, 0)), den = 10n ** BigInt(Math.max(-e10, 0));
    let k = bitLen(num) - bitLen(den) - 52, q, rem, d;     // num / den = (q + rem / d) * 2^k
    for (;; k--) {
      const n = k >= 0 ? num : num << BigInt(-k);
      d = k >= 0 ? den << BigInt(k) : den;
      q = n / d;
      rem = n % d;
      if (q >> 52n) break;
    }
    if (2n * rem > d && 4n * rem !== 3n * d) q++;
    if (k + bitLen(q) > 1024) v = Infinity;
    else if (k + bitLen(q) < -1021) return 0;
    else v = Number(q) * 2 ** Math.trunc(k / 2) * 2 ** (k - Math.trunc(k / 2));
  }
  if (v < 2 ** -1022) return 0;            // ERANGE: strtod returns fldz, without the sign
  return neg ? -v : v;
}

// MSVCRT strtol on a buffer produced by istream::getint (already validated).
function strtol(s, base) {
  let i = 0;
  const n = s.length;
  let neg = false;
  if (i < n && (s[i] === '+' || s[i] === '-')) { neg = s[i] === '-'; i++; }
  if (base === 0) {
    if (i < n && s[i] === '0') base = (i + 1 < n && (s[i + 1] === 'x' || s[i + 1] === 'X')) ? 16 : 8;
    else base = 10;
  }
  if (base === 16 && i + 1 < n && s[i] === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X')) i += 2;
  let v = 0;
  while (i < n) {
    const d = /[0-9a-zA-Z]/.test(s[i]) ? parseInt(s[i], 36) : 99;
    if (d >= base) break;
    v = v * base + d;
    i++;
  }
  if (neg) v = -v;
  return Math.max(INT_MIN, Math.min(INT_MAX, v)) | 0;   // | 0: "-0" is 0
}

const EOFBIT = 1, FAILBIT = 2, BADBIT = 4;

// Old MSVCIRT istrstream over one LNZ line (skipws on, basefield 0).
//  >>int (0x780A51FF): ipfx fails on non-good state or EOF after white space -> value unchanged;
//  otherwise getint; no digit accepted -> failbit, chars put back, value = strtol("") = 0.
export class IStream {
  constructor(text) { this.s = text; this.pos = 0; this.state = 0; }
  eof() { return (this.state & EOFBIT) !== 0; }
  failed() { return (this.state & (FAILBIT | BADBIT)) !== 0; }
  _peekc() { return this.pos < this.s.length ? this.s[this.pos] : null; }
  eatwhite() {
    while (this.pos < this.s.length && cIsspace(this.s[this.pos])) this.pos++;
    if (this.pos >= this.s.length) this.state |= EOFBIT;
  }
  ws() { this.eatwhite(); }
  _ipfx() {
    if (this.state) { this.state |= FAILBIT; return false; }
    this.eatwhite();
    if (this.state) { this.state |= FAILBIT; return false; }
    return true;
  }
  readInt(cur) {
    if (!this._ipfx()) return cur;
    const buf = [];
    let base = 0, digits = 0, signlen = 1;
    for (;;) {
      const c = this._peekc();
      if (c === null) { this.state |= EOFBIT; break; }
      const i = buf.length;
      let ok;
      if (i === 0 && (c === '+' || c === '-')) { signlen++; ok = true; } else {
        ok = null;
        if (i === signlen && buf[i - 1] === '0') {
          if ((c === 'x' || c === 'X') && (base === 0 || base === 16)) { base = 16; digits = 0; ok = true; } else if (base === 0) { base = 8; ok = 'digit'; }
        }
        if (ok === null) ok = base === 16 ? 'xdigit' : 'digit';
        if (ok === 'xdigit') {
          if ('0123456789abcdefABCDEF'.includes(c)) { digits++; ok = true; } else ok = false;
        } else if (ok === 'digit') {
          if (cIsdigit(c) && !(base === 8 && c > '7')) { digits++; ok = true; } else ok = false;
        }
      }
      if (!ok) break;
      buf.push(c);
      this.pos++;
      if (buf.length >= 15) break;
    }
    let txt = buf.join('');
    if (digits === 0) {
      this.state |= FAILBIT;
      if (buf.length) this.state &= ~EOFBIT;   // each sputbackc clears eofbit again (0x780A5115): "-" ends 2, not 3
      this.pos -= buf.length;
      txt = '';
    }
    return strtol(txt, base);
  }
  // istream::operator>>(double&) 0x780A44C0: ipfx(0); n = getdouble(buf, 28);
  // n > 0 -> strtod(buf), even with failbit (no mantissa digit: "-" / "." give 0); else unchanged.
  // getdouble 0x780A4D46: EOF -> eofbit; '+'/'-' first or right after the 'e'; '.' once, not after
  // the 'e'; 'e'/'E' once; digits; anything else stops.  An 'e' without exponent digits is put back:
  // sputbackc(buffer[i]) stores a stale stack byte at that stream position.  PORT: the stream keeps
  // its own char.  [ORIG-BUG OB-150]  failbit if no mantissa digit or i == 28 (then buffer[28] = 0
  // is one byte past the buffer).  [ORIG-BUG OB-151]
  readDouble(cur) {
    if (!this._ipfx()) return cur;
    const buf = [];
    let digit = 0, dec = 0, exp = 0;
    while (buf.length < 28) {
      const c = this._peekc();
      if (c === null) { this.state |= EOFBIT; break; }
      if ((c === '+' || c === '-') && (buf.length === 0 || exp === 1)) { /* sign */ } else if (c === '.' && !exp && !dec) dec = 1;
      else if ((c === 'e' || c === 'E') && !exp) { dec++; exp = 1; } else if (cIsdigit(c)) { if (exp) exp++; else digit++; } else break;
      buf.push(c);
      this.pos++;
    }
    if (exp === 1) {                      // PORT: the original stores a stale byte there [ORIG-BUG OB-150]
      buf.pop();
      this.pos--;
      this.state &= ~EOFBIT;
    }
    if (!digit || buf.length === 28) this.state |= FAILBIT;
    if (!buf.length) return cur;
    return strtod(buf.join(''));
  }
  readWord(cur) {
    if (!this._ipfx()) return cur;
    const p = this.pos;
    while (this.pos < this.s.length && !cIsspace(this.s[this.pos])) this.pos++;
    if (this.pos >= this.s.length) this.state |= EOFBIT;
    return this.s.slice(p, this.pos);
  }
  readChar() {
    if (!this._ipfx()) return null;
    return this.s[this.pos++];
  }
  get() {
    if (this.state) { this.state |= FAILBIT; return null; }
    const c = this._peekc();
    if (c === null) { this.state |= EOFBIT | FAILBIT; return null; }
    this.pos++;
    return c;
  }
  getUntil(maxlen, delim) {
    if (this.state) { this.state |= FAILBIT; return ''; }
    const p = this.pos;
    while (this.pos < this.s.length && this.pos - p < maxlen - 1 && this.s[this.pos] !== delim) this.pos++;
    if (this.pos >= this.s.length) this.state |= EOFBIT;
    if (this.pos === p) this.state |= FAILBIT;
    return this.s.slice(p, this.pos);
  }
  peek() {
    if (this.state) return null;
    const c = this._peekc();
    if (c === null) this.state |= EOFBIT;
    return c;
  }
  putback() { if (!this.state && this.pos > 0) this.pos--; }
  // SkipComma 0x004063A0: ws; if !eof { >>char c; if c != ',' putback(c) }.
  skipComma() {
    this.ws();
    if (!this.eof()) {
      const c = this.readChar();
      if (c !== null && c !== ',') this.putback(c);
    }
  }
}

// Linez::FixColor 0x0044F720 (also inlined): 0->244, 255->245, 8->248, 9->7.
export function fixColor(c) {
  return c === 0 ? 244 : c === 255 ? 245 : c === 8 ? 248 : c === 9 ? 7 : c;
}

// Maps an LNZ file name to an asset path.  Every file of the asset tree
// indexed by upper-case basename (sorted path order); candidates: same directory first, then
// *_Rez modules, then the rest.
export class Resolver {
  static cache = new WeakMap();
  constructor(manifest) {
    this.index = new Map();
    const paths = [];
    for (const dir of Object.keys(manifest)) for (const f of manifest[dir]) paths.push(`${dir}/${f}`);
    paths.sort();
    for (const p of paths) {
      const k = p.slice(p.lastIndexOf('/') + 1).toUpperCase();
      if (!this.index.has(k)) this.index.set(k, []);
      this.index.get(k).push(p);
    }
  }
  // one index per manifest object
  static of(manifest) {
    let r = Resolver.cache.get(manifest);
    if (!r) Resolver.cache.set(manifest, r = new Resolver(manifest));
    return r;
  }
  find(name, refPath) {
    const base = name.replace(/\//g, '\\').split('\\').pop().trim();
    const dot = base.lastIndexOf('.');
    let stem = dot >= 0 ? base.slice(0, dot) : '';
    let ext = dot >= 0 ? base.slice(dot + 1) : '';
    if (!stem) { stem = base; ext = 'lnz'; }
    const cands = this.index.get((stem + '.' + ext.trim()).toUpperCase()) || [];
    if (!cands.length) return [null, []];
    const dirOf = (p) => p.slice(0, p.lastIndexOf('/'));
    const refdir = dirOf(refPath);
    const same = cands.filter((c) => dirOf(c) === refdir);
    const rez = cands.filter((c) => c.includes('_Rez') && !same.includes(c));
    const rest = cands.filter((c) => !same.includes(c) && !rez.includes(c));
    const ordered = [...same, ...rez, ...rest];
    return [ordered[0], ordered];
  }
}

// in-memory Linez texts by upper-case file name (a newborn's LnzInfo text: genetics.js
// newbornLnz); the loaders serve them before the files
export const MEM_LNZ = new Map();

// XMemory::XLoadFromFile(name,"rt") 0x00416A20: text mode drops every CR byte.
export function lnzText(buf) {
  const u8 = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s.replace(/\r/g, '');
}

// LinezCache + LinezDict (section name -> list of comment-stripped lines).
export class LinezCache {
  constructor(seed, forceVariation = null, warn = null) {
    this.seed = seed >>> 0;
    this.force = forceVariation;
    this.warn = warn || (() => {});
    this.rng = new MsvcRand();
    this.sections = new Map();
    this.sectionFile = new Map();
    this.chain = [];
    // SetupCache 0x0040F820: srand(seed+1); letter[i] for i = 25 .. 0
    this.rng.srand(this.seed + 1);
    this.letter = new Array(26).fill(0);
    for (let i = 25; i >= 0; i--) this.letter[i] = this.rng.rand() >> 2;
    this.choices = [];
  }

  // LinezCache::_stripComments 0x0040F6B0
  static stripComments(line) {
    const cut = [line.indexOf('//'), line.indexOf(';')].filter((p) => p >= 0);
    if (!cut.length) return line;
    return line.slice(0, Math.min(...cut)).replace(/[ \t\n\v\f\r]+$/, '');
  }

  // LinezCache::_parseFile 0x0040F0F0.  Returns the [Default Linez File] line.
  parseFile(text, fname) {
    this.chain.push(fname);
    this.rng.srand(this.seed);
    const randlist = [];
    let counter = 0;
    const rl = (k) => { while (k >= randlist.length) randlist.push(this.rng.rand() >> 2); return randlist[k]; };
    let inSection = false, isDefault = false, skip = false;
    let cur = null, defaultName = null, varCount = 0, chosen = 0, pos = 0;
    const n = text.length;
    for (;;) {
      while (pos < n && text[pos] !== '\n' && cIsspace(text[pos])) pos++;
      if (pos >= n) break;
      const e = text.indexOf('\n', pos);
      let line;
      if (e < 0) { line = text.slice(pos); pos = n; } else { line = text.slice(pos, e); pos = e + 1; }
      if (line.startsWith(';') || line.startsWith('//')) continue;
      if (inSection && (line === '' || line.startsWith('['))) {
        if (!skip) this.sections.get(cur).push('');
        inSection = isDefault = skip = false;
      }
      if (line.startsWith('[')) {
        const rb = line.indexOf(']');
        if (rb < 0) { this.warn(`${fname}: section header without "]"`); continue; }
        const name = line.slice(0, rb + 1);
        inSection = true;
        const found = this.sections.has(name);
        skip = found;
        if (name === '[Default Linez File]') { isDefault = true; skip = true; } else if (!found) {
          this.sections.set(name, []);
          this.sectionFile.set(name, fname);
        }
        cur = name;
        continue;
      }
      if (line === '') continue;
      if (!inSection) { this.warn(`${fname}: line in lnz file not inside section: ${line}`); continue; }
      if (line.startsWith('#')) {
        let p = 1;
        while (p < line.length && cIsspace(line[p])) p++;
        if (p < line.length && line[p] === '#') { varCount = chosen = 0; continue; }
        const num = atoi(line.slice(p));
        p++;
        while (p < line.length && cIsdigit(line[p])) p++;
        if (varCount > 0) { varCount = num; continue; }
        let r;
        if (p < line.length && line[p] === '.') {
          const q = line.slice(p + 1, p + 2);
          if (q && cIsdigit(q)) r = rl(atoi(line.slice(p + 1)));
          else {
            const li = q ? q.toLowerCase().charCodeAt(0) - 97 : -97;
            if (li >= 0 && li < 26) r = this.letter[li];
            else { this.warn(`${fname}: "#n." suffix ${q} is not a letter`); r = 0; }
          }
        } else {
          r = rl(counter);
          counter++;
        }
        if (num === 0) { this.warn(`${fname}: "#0" block header`); chosen = 0; } else chosen = (r % Math.abs(num)) + 1;
        if (this.force !== null && this.force !== undefined && num > 0) chosen = Math.max(1, Math.min(num, this.force));
        this.choices.push([fname, line.trim(), num, chosen]);
        varCount = num;
        continue;
      }
      if (varCount > 0 && varCount !== chosen) continue;
      if (isDefault) { if (defaultName === null) defaultName = line; continue; }
      if (skip) continue;
      this.sections.get(cur).push(LinezCache.stripComments(line));
    }
    if (inSection && !skip) this.sections.get(cur).push('');
    return defaultName;
  }

  // Lines of a section up to the first empty one (GetNextLine 0x0040ECF0).
  lines(name) {
    const out = [];
    for (const ln of this.sections.get(name) || []) { if (ln === '') break; out.push(ln); }
    return out;
  }
  has(name) { return this.sections.has(name); }
  // LinezGetz 0x0040F9B0: first line, or null.
  firstLine(name) { const ls = this.lines(name); return ls.length ? ls[0] : null; }
}

// LinezCache::SetupCache: parse path then follow [Default Linez File].
// readText(path) -> Promise<string> (CRs dropped); path is an asset path like 'Catz/Calico/LNZ/CA.lnz'.
export async function loadCache(path, seed, forceVariation, resolver, readText, warn = null) {
  const cache = new LinezCache(seed, forceVariation, warn);
  let cur = path;
  const seen = new Set();
  while (cur) {
    const key = cur.toUpperCase();
    if (seen.has(key)) { cache.warn(`[Default Linez File] loop at ${cur}`); break; }
    seen.add(key);
    const nxt = cache.parseFile(await readText(cur), cur);
    if (nxt === null) break;
    const [found] = resolver.find(nxt, cur);
    if (!found) { cache.warn(`default linez file ${nxt} not found`); break; }
    cur = found;
  }
  return cache;
}

// loadCache with every text at hand: readText(path) -> string
export function loadCacheSync(path, seed, forceVariation, resolver, readText, warn = null) {
  const cache = new LinezCache(seed, forceVariation, warn);
  const seen = new Set();
  for (let cur = path; cur;) {
    const key = cur.toUpperCase();
    if (seen.has(key)) { cache.warn(`[Default Linez File] loop at ${cur}`); break; }
    seen.add(key);
    const nxt = cache.parseFile(readText(cur), cur);
    if (nxt === null) break;
    const [found] = resolver.find(nxt, cur);
    if (!found) { cache.warn(`default linez file ${nxt} not found`); break; }
    cur = found;
  }
  return cache;
}

const ONE_INT = [
  ['[Num Ballz]', 'numBallz'], ['[Lnz Version]', 'lnzVersion'], ['[Species]', 'species'],
  ['[Draw Linez Before Ballz]', 'drawLinezBeforeBallz'], ['[Circle Render Mode]', 'circleRenderMode'],
  ['[Line Render Mode]', 'lineRenderMode'], ['[Default Glue Ball]', 'defaultGlueBall'],
  ['[Z Shade Slope]', 'zShadeSlope'], ['[Force To Female]', 'forceToFemale'],
  ['[Force To Male]', 'forceToMale'], ['[Draw Small Balls]', 'drawSmallBalls'],
  ['[Body Extension]', 'bodyExtension'], ['[Face Extension]', 'faceExtension'],
  ['[Ear Extension]', 'earExtension'],
];
const ONE_STR = [
  ['[Sounds]', 'sounds', 0x104], ['[Breed Name]', 'breedName', 0x64],
  ['[Little one]', 'littleOne', 0x104], ['[Additional Frames]', 'additionalFrames', 0x104],
];
const TWO_INT = [
  ['[Leg Extension]', 'legExtension'], ['[Head Enlargement]', 'headEnlargement'],
  ['[Feet Enlargement]', 'feetEnlargement'], ['[Default Scales]', 'defaultScales'],
];
const TWO_INT_ONE_LINE = [['[Head Rotation Limits]', 'headRotationLimits'], ['[Head Tilt Limits]', 'headTiltLimits']];
export const KEY_BALLS = ['head', 'chest', 'neck', 'jaw', 'tongue1', 'tongue2', 'chin', 'nose', 'butt', 'belly'];

// body-area table 0x005998A0: index -> [section, isHeadArea]
export const BODY_AREAS = [
  [null, 0], ['[Body Balls]', 0], ['[Right Leg Balls]', 0], ['[Left Leg Balls]', 0],
  ['[Right Hand Balls]', 0], ['[Left Hand Balls]', 0], ['[Right Foot Balls]', 0],
  ['[Left Foot Balls]', 0], ['[Head Balls]', 1], ['[Right Arm Balls]', 0],
  ['[Left Arm Balls]', 0], ['[Right Ear Balls]', 1], ['[Left Ear Balls]', 1],
  ['[Tail Balls]', 0], ['[Whisker Balls]', 1], ['[Jowlz Balls]', 1], [null, 1],
  ['[Right Brow Balls]', 1], ['[Left Brow Balls]', 1], ['[Extra Balls]', 0],
  ['[Extra Head Balls]', 1],
];
// XSpeciesInfo::InitBodyAreaDefaults 0x00466370: tables 0x0059994C (cat), 0x00599B64 (dog)
export const DEFAULT_AREAS = {
  1: [3, 2, 1, 1, 15, 15, 1, 15, 12, 12, 11, 11, 10, 9, 8, 8, 5, 5, 5, 4, 4, 4, 5, 4, 8, 3, 2, 8, 8,
    15, 15, 15, 3, 2, 7, 6, 8, 15, 10, 9, 15, 7, 6, 13, 13, 13, 13, 13, 13, 7, 7, 7, 6, 6, 6, 16,
    16, 14, 14, 14, 14, 14, 14, 10, 9, 0, 0],
  2: [3, 18, 18, 18, 12, 12, 12, 10, 8, 5, 5, 5, 7, 5, 8, 15, 3, 15, 10, 3, 7, 7, 7, 10, 2, 17, 17,
    17, 11, 11, 11, 9, 8, 4, 4, 4, 6, 4, 8, 15, 2, 15, 9, 2, 6, 6, 6, 9, 1, 1, 1, 15, 8, 15, 8, 15,
    15, 13, 13, 13, 13, 13, 13, 16, 16, 0, 0],
};
const CLOTHING_SLOTS = ['Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR', 'Tail',
  'Hat', 'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR', 'EarringL2', 'EarringR2'];

const fill = (n, v) => new Array(n).fill(v);

// Linez::Average's int: a + (b - a) * w / 100 (32-bit arithmetic, truncated)
const mix = (a, b, w) => (a + Math.trunc(Math.imul(b - a, w) / 100)) | 0;
const copyValue = (v) => {
  if (Array.isArray(v)) return v.map(copyValue);
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copyValue(x)]));
  return v;
};

// Decoded Linez object (field comments give the Linez offset).
export class Linez {
  constructor(cache, numBallz = -1, warn = null) {
    this.c = cache;
    this.warn = warn || (() => {});
    this._setDefaults(numBallz);
  }

  // Linez::SetDefaults 0x004494B0 (+ XSpeciesInfo::SetDefaults 0x004662F0, SetBallInfoDefaults 0x00449440)
  _setDefaults(nb) {
    this.numBallz = nb;                       // +0x08
    this.numAddBallz = 0;                     // +0x0C
    this.lnzVersion = 1;                      // +0x14
    this.species = 0;                         // +0x18
    this.bodyArea = fill(512, 0);             // +0x74
    this.keyBalls = Object.fromEntries(KEY_BALLS.map((k) => [k, -1]));  // +0x874
    this.hasTongue = this.hasChin = this.hasJaw = false;                // +0x89C..E
    this.eyes = { rightEye: -1, leftEye: -1, rightIris: -1, leftIris: -1 };  // +0x8A0
    this.textureList = [];                    // +0x8CC
    this.ballTexture = fill(512, -1);         // +0x8DC + i*20
    this.textureRotate = fill(512, true);     // +0x8E0 + i*20
    this.paintBallz = Array.from({ length: 512 }, () => []);  // +0x8E4 + i*20
    this.headShot = null;                     // +0x30DC
    this.drawLinezBeforeBallz = 1;            // +0x3220
    this.circleRenderMode = 0;                // +0x3224
    this.lineRenderMode = 0;                  // +0x3228
    this.defaultGlueBall = -1;                // +0x322C
    this.zShadeSlope = 0;                     // +0x3230
    this.forceToFemale = 0;                   // +0x3234
    this.forceToMale = 0;                     // +0x3238
    this.drawSmallBalls = 1;                  // +0x323C
    this.sounds = '';                         // +0x3240
    this.breedName = '';                      // +0x3344
    this.littleOne = '';                      // +0x33A8
    this.additionalFrames = '';               // +0x34AC
    this.headRotationLimits = [-80, 80];      // +0x35B0
    this.headTiltLimits = [-75, 75];          // +0x35B8
    this.eyelidColor = [244, 244, -1];        // +0x35C0
    this.omit = fill(512, false);             // +0x35CC
    this.lineSpecs = [];                      // +0x37D4
    this.ballLines = Array.from({ length: 512 }, () => []);  // +0x87D4
    this.color = fill(512, 248);              // +0xD7D4
    this.baseColor = fill(512, 248);          // +0xDFD4
    this.outlineColor = fill(512, 244);       // +0xE7D4
    this.outlineType = fill(512, 2);          // +0xEFD4
    this.group = fill(512, -1);               // +0xF7D4
    this.whiskers = fill(16, [0, 0, 0]);      // +0x10014
    this.bodyExtension = 0;                   // +0x118D8
    this.faceExtension = 0;                   // +0x118DC
    this.earExtension = 100;                  // +0x118E0
    this.legExtension = [0, 0];               // +0x118E4
    this.headEnlargement = [100, 0];          // +0x118EC
    this.feetEnlargement = [100, 0];          // +0x118F4
    this.defaultScales = [100, 130];          // +0x118FC
    this.thin = fill(512, 0);                 // +0x11904
    this.fat = fill(512, 0);                  // +0x12104
    this.moves = [];                          // +0x12904
    this.addBalls = [];                       // +0x15110
    this.addBallSizeBaseUsed = false;         // +0x15108
    this.numAddGroups = 0;                    // +0x1510C
    this.projectBalls = [];                   // +0x1B26C
    this.projectUsesAddBalls = false;         // +0x1B268
    this.fuzz = fill(512, 1);                 // +0x1CA70
    this.sizeDiff = fill(512, 0);             // +0x1D270
    this.defaultLinezThickness = 100;
    this.unusedColorAreas = Array.from({ length: 15 }, (_, i) => i);
    this.flatClothing = [];
    this.addClothing = [];
    this.clothingAdjust = {};
    this.fur = null;
  }

  // LinezCache::GetAOneIntLine 0x0040FA20
  _intLine(lines, i, cur) { return i < lines.length ? atoi(lines[i]) : cur; }

  // LinezCache::GetATwoIntLine 0x0040FA70: >>a, SkipComma, >>b.
  _twoIntLine(line, a, b) {
    const st = new IStream(line);
    a = st.readInt(a);
    st.skipComma();
    b = st.readInt(b);
    return [a, b];
  }

  // Linez::ReallyLoadLinezFile 0x0044B0F0, section by section in game order.
  load() {
    const c = this.c;
    this._parseTextures();
    for (const [name, attr] of ONE_INT) {
      const ln = c.firstLine(name);
      if (ln !== null) this[attr] = atoi(ln);
    }
    for (const [name, attr, size] of ONE_STR) {
      const ln = c.firstLine(name);
      if (ln !== null) this[attr] = ln.slice(0, size - 1);
    }
    if (this.littleOne === 'X') this.littleOne = '';
    for (const [name, attr] of TWO_INT) {
      if (c.has(name)) {
        const ls = c.lines(name);
        const v = [...this[attr]];
        v[0] = this._intLine(ls, 0, v[0]);
        v[1] = this._intLine(ls, 1, v[1]);
        this[attr] = v;
      }
    }
    for (const [name, attr] of TWO_INT_ONE_LINE) {
      const ln = c.firstLine(name);
      if (ln !== null) this[attr] = this._twoIntLine(ln, ...this[attr]);
    }
    this._parseNoTextureRotate();
    this._parseHeadShot();
    this._parseKeyBalls();
    if (this.defaultGlueBall < 0) this.defaultGlueBall = Math.max(this.keyBalls.chest, 0);
    if (c.has('[256 Eyelid Color]')) {
      const ln = c.firstLine('[256 Eyelid Color]');
      let a = this.eyelidColor[0], b = this.eyelidColor[2];
      if (ln !== null) [a, b] = this._twoIntLine(ln, a, b);
      a = fixColor(a);
      this.eyelidColor = [a, a, b];
    }
    this._parseAddBall();
    this._parseThinFat();
    this._parseOmissions();
    this._parseMove();
    this._parseProjectBall();
    const lt = c.firstLine('[Default Linez Thickness]');
    if (lt !== null) this.defaultLinezThickness = atoi(lt);
    this._parseLinez();
    this._parseBallzInfo();
    this._parseColorInfoOverride();
    this._genOverride('[Ball Size Override]', this.sizeDiff, 'ballSize');
    this._genOverride('[Fuzz Override]', this.fuzz, 'fuzz');
    this._genOverride('[Outline Color Override]', this.outlineColor, 'outlineColor');
    this._parseAddBallOverride();
    this._parseWhiskers();
    this._setBodyAreaDefaults();
    this._parseBodyAreas();
    this._parsePaintBallz();
    this._parseClothing();
    this._parseAdjustClothing();
    this._parseFur();
    this._initAddedBallz();
    this._calcUnusedColorAreas();
    this.baseColor = [...this.color];
    return this;
  }

  // Linez::ParseTexture 0x00448B30
  _parseTextures() {
    let flag = 0;
    for (const ln of this.c.lines('[Texture List]')) {
      const st = new IStream(ln);
      const tok = st.readWord('');
      if (tok.slice(0, 3).toLowerCase() === 'end') break;
      flag = st.readInt(flag);
      let p1 = 256, p2 = 256;
      st.ws();
      if (!st.eof()) { p1 = st.readInt(p1); st.skipComma(); p2 = st.readInt(p2); }
      const level = flag > 1 ? (flag >= 10 && flag < 150 ? Math.trunc((flag - 10) / 10) : 0) : -1;
      this.textureList.push({ file: tok, flag, solid: flag > 0, level, p1, p2 });
    }
  }

  _parseNoTextureRotate() {
    if (!this.c.has('[No Texture Rotate]')) return;
    this.textureRotate = fill(512, true);
    this.c.lines('[No Texture Rotate]').forEach((ln, i) => {
      const v = atoi(ln);
      if (i === 0 && v === -1) { this.textureRotate = fill(512, false); return; }
      if (v >= 0 && v < 512) this.textureRotate[v] = false;
      else this.warn(`[No Texture Rotate] ball ${v} out of range`);
    });
  }

  _parseHeadShot() {
    if (!this.c.has('[Head Shot]')) return;
    const ls = this.c.lines('[Head Shot]');
    const hs = { scale: this.defaultScales[0] };
    let tmp = 0;
    ['frame', 'rotation', 'roll', 'tilt'].forEach((key, i) => { tmp = this._intLine(ls, i, tmp); hs[key] = tmp; });
    ['headRotation', 'headTilt', 'headCock'].forEach((key, i) => { hs[key] = this._intLine(ls, 4 + i, null); });
    hs.eyelidHeight = ls.length > 7 ? this._twoIntLine(ls[7], null, null) : [null, null];
    hs.eyelidTilt = ls.length > 8 ? this._twoIntLine(ls[8], null, null) : [null, null];
    let [x, y] = ls.length > 9 ? this._twoIntLine(ls[9], 0, 0) : [0, 0];
    hs.eyeTarget = (x || y) ? [x, y] : null;
    this.headShot = hs;
  }

  // XSpeciesInfo::ParseKeyBalls 0x004663B0
  _parseKeyBalls() {
    if (this.c.has('[Key Balls]')) {
      const ls = this.c.lines('[Key Balls]');
      KEY_BALLS.forEach((k, i) => { if (i < ls.length) this.keyBalls[k] = atoi(ls[i]); });
    }
    const kb = this.keyBalls;
    this.hasTongue = kb.tongue1 >= 0 && kb.tongue2 >= 0;
    this.hasChin = this.hasTongue && kb.chin >= 0;
    this.hasJaw = this.hasTongue && kb.jaw >= 0;
    const ls = this.c.lines('[Eyes]');
    if (ls.length) [this.eyes.rightEye, this.eyes.leftEye] = this._twoIntLine(ls[0], this.eyes.rightEye, this.eyes.leftEye);
    if (ls.length > 1) [this.eyes.rightIris, this.eyes.leftIris] = this._twoIntLine(ls[1], this.eyes.rightIris, this.eyes.leftIris);
  }

  _parseAddBall() {
    for (const ln of this.c.lines('[Add Ball]')) {
      const st = new IStream(ln);
      const r = { base: -1, x: 0, y: 0, z: 0, color: 248, outlineColor: -1, fuzz: 0, group: -1, outline: -1,
        ballSize: 0, bodyArea: 0, addGroup: 0, texture: -1, sizeBaseBall: -1 };
      for (const k of ['base', 'x', 'y', 'z', 'color', 'outlineColor', 'speckle', 'fuzz', 'group', 'outline',
        'ballSize', 'bodyArea', 'addGroup']) {
        r[k] = st.readInt(r[k] ?? 0);
        st.skipComma();
      }
      delete r.speckle;
      st.ws();
      if (!st.eof()) { r.texture = st.readInt(r.texture); st.skipComma(); }
      st.ws();
      if (!st.eof()) r.sizeBaseBall = st.readInt(r.sizeBaseBall);
      if (r.sizeBaseBall >= 0) this.addBallSizeBaseUsed = true;
      r.color = fixColor(r.color);
      r.outlineColor = fixColor(r.outlineColor);
      r.declaredBase = r.base;
      if (r.base >= this.numBallz) {
        const pi = r.base - this.numBallz;
        if (pi < this.addBalls.length) {
          const p = this.addBalls[pi];
          r.base = p.base; r.x += p.x; r.y += p.y; r.z += p.z;
        } else this.warn(`[Add Ball] chains to not-yet-defined add ball ${r.base}`);
      }
      r.index = this.numBallz + this.addBalls.length;
      this.addBalls.push(r);
    }
    this.numAddBallz = this.addBalls.length;
  }

  _parseThinFat() {
    if (!this.c.has('[Thin/Fat]')) return;
    let ball = 0;
    for (const ln of this.c.lines('[Thin/Fat]')) {
      const st = new IStream(ln);
      ball = st.readInt(ball);
      st.skipComma();
      if (!(ball >= 0 && ball < 512)) { this.warn(`[Thin/Fat] ball ${ball} out of range`); continue; }
      this.thin[ball] = st.readInt(this.thin[ball]);
      st.skipComma();
      this.fat[ball] = st.readInt(this.fat[ball]);
    }
  }

  _parseOmissions() {
    for (const ln of this.c.lines('[Omissions]')) {
      const v = atoi(ln);
      if (v >= 0 && v < 512) this.omit[v] = true; else this.warn(`[Omissions] ball ${v} out of range`);
    }
  }

  _parseMove() {
    for (const ln of this.c.lines('[Move]')) {
      const st = new IStream(ln);
      const m = { ball: 0, x: 0, y: 0, z: 0 };
      for (const k of ['ball', 'x', 'y', 'z']) { m[k] = st.readInt(m[k]); st.skipComma(); }
      st.ws();
      m.key2 = !st.eof() ? st.readInt(0) : m.ball;
      this.moves.push(m);
    }
  }

  _parseProjectBall() {
    for (const ln of this.c.lines('[Project Ball]')) {
      const st = new IStream(ln);
      const a = st.readInt(0); st.skipComma();
      const b = st.readInt(0); st.skipComma();
      const amt = st.readInt(0);
      this.projectBalls.push({ stationary: a, projected: b, amount: amt });
      if (a >= this.numBallz || b >= this.numBallz) this.projectUsesAddBalls = true;
    }
  }

  // [Linez] -> Linez::ParseALineSpec 0x0044D600 / AddLineSpec 0x0044D930
  _parseLinez() {
    const defBool = this.drawLinezBeforeBallz === 0;
    const thick = this.defaultLinezThickness;
    for (const ln of this.c.lines('[Linez]')) {
      const st = new IStream(ln);
      const li = { start: 0, end: 0, fuzz: 0, color: -1, leftColor: 244, rightColor: 244, startThick: thick, endThick: thick };
      let a = -2, b = -1;
      li.start = st.readInt(0); st.skipComma();
      li.end = st.readInt(0); st.skipComma();
      for (const k of ['fuzz', 'color', 'leftColor', 'rightColor', 'startThick', 'endThick']) { li[k] = st.readInt(li[k]); st.skipComma(); }
      a = st.readInt(a); st.skipComma();
      b = st.readInt(b); st.skipComma();
      if (a === -2) a = (li.leftColor === -1 && li.rightColor === -1) ? -1 : 0;
      li.field20 = a;
      li.field24 = b === -1 ? defBool : b !== 0;
      for (const k of ['color', 'leftColor', 'rightColor']) li[k] = fixColor(li[k]);
      const s = li.start, e = li.end;
      if ((s >= 0 && s < 512 && this.omit[s]) || (e >= 0 && e < 512 && this.omit[e])) {
        this.warn(`#### WARNING: drawing line to omited ball (${s}, ${e})`);
        continue;
      }
      const idx = this.lineSpecs.length;
      this.lineSpecs.push(li);
      for (const bn of [s, e]) if (bn >= 0 && bn < 512) this.ballLines[bn].push(idx & 0xff);
    }
  }

  _parseBallzInfo() {
    if (!this.c.has('[Ballz Info]')) return;
    this.color = fill(512, 248);
    this.outlineColor = fill(512, 244);
    this.outlineType = fill(512, 2);
    this.baseColor = [...this.color];
    this.group = fill(512, -1);
    const ls = this.c.lines('[Ballz Info]');
    for (let i = 0; i < ls.length; i++) {
      if (i >= 512) { this.warn('[Ballz Info] more than 512 lines'); break; }
      const st = new IStream(ls[i]);
      this.color[i] = st.readInt(this.color[i]); st.skipComma();
      this.outlineColor[i] = st.readInt(this.outlineColor[i]); st.skipComma();
      st.readInt(0); st.skipComma();          // speckle colour, discarded
      this.fuzz[i] = st.readInt(this.fuzz[i]); st.skipComma();
      this.outlineType[i] = st.readInt(this.outlineType[i]); st.skipComma();
      this.sizeDiff[i] = st.readInt(this.sizeDiff[i]); st.skipComma();
      this.group[i] = st.readInt(this.group[i]); st.skipComma();
      this.ballTexture[i] = st.readInt(this.ballTexture[i]); st.skipComma();
      this.color[i] = fixColor(this.color[i]);
      this.outlineColor[i] = fixColor(this.outlineColor[i]);
    }
    this._cleanupTextureInfo();
  }

  // Linez::CleanupTextureInfo 0x00449160 (textures assumed to load: warnings only)
  _cleanupTextureInfo() {
    const n = this.textureList.length;
    const tot = Math.max(0, Math.min(this.numBallz + this.numAddBallz, 512));
    for (let i = 0; i < tot; i++) if (this.ballTexture[i] >= n) this.warn(`ball ${i} texture ${this.ballTexture[i]} >= texture count ${n}`);
  }

  _parseColorInfoOverride() {
    if (!this.c.has('[Color Info Override]')) return;
    let color = 0;
    for (const ln of this.c.lines('[Color Info Override]')) {
      const st = new IStream(ln);
      const ball = st.readInt(0); st.skipComma();
      color = st.readInt(color); st.skipComma();
      color = fixColor(color);
      let group = INT_MIN, texture = INT_MIN;
      st.ws();
      if (!st.eof()) { group = st.readInt(group); st.skipComma(); }
      st.ws();
      if (!st.eof()) texture = st.readInt(texture);
      if (ball < this.numBallz) {
        if (ball < 0) { this.warn(`[Color Info Override] negative ball ${ball}`); continue; }
        this.color[ball] = color;
        if (group >= -1) this.group[ball] = group;
        if (texture >= -1) this.ballTexture[ball] = texture;
      } else {
        const ab = this._add(ball, '[Color Info Override]');
        if (!ab) continue;
        ab.color = color;
        if (group >= -1) ab.group = group;
        if (texture >= -1) ab.texture = texture;
      }
    }
    this._cleanupTextureInfo();
  }

  _add(ball, sect) {
    const i = ball - this.numBallz;
    if (i >= 0 && i < this.addBalls.length) return this.addBalls[i];
    this.warn(`${sect}: add ball ${ball} not defined`);
    return null;
  }

  // Linez::DoGenOverride 0x0044DA10
  _genOverride(sect, arr, addfield) {
    for (const ln of this.c.lines(sect)) {
      const st = new IStream(ln);
      const ball = st.readInt(0); st.skipComma();
      const v = st.readInt(0); st.skipComma();
      if (ball < this.numBallz) { if (ball >= 0 && ball < 512) arr[ball] = v; } else {
        const ab = this._add(ball, sect);
        if (ab) ab[addfield] = v;
      }
    }
  }

  _parseAddBallOverride() {
    for (const ln of this.c.lines('[Add Ball Override]')) {
      const st = new IStream(ln);
      const ball = st.readInt(0); st.skipComma();
      const ab = this._add(ball, '[Add Ball Override]');
      if (!ab) continue;
      for (const k of ['x', 'y', 'z']) { ab[k] = st.readInt(ab[k]); st.skipComma(); }
    }
  }

  _colorOf(ball) {
    if (ball < this.numBallz) return ball >= 0 && ball < 512 ? this.color[ball] : 0;
    const ab = this._add(ball, '[Whiskers]');
    return ab ? ab.color : 0;
  }

  _parseWhiskers() {
    if (this.c.has('[Whiskers]')) {
      const w = fill(16, [0, 0, 0]);
      const ls = this.c.lines('[Whiskers]');
      for (let i = 0; i < ls.length; i++) {
        if (i >= 16) { this.warn('[Whiskers] more than 16 lines'); break; }
        const st = new IStream(ls[i]);
        const s = st.readInt(0); st.skipComma();
        const e = st.readInt(0);
        w[i] = [s, e, this._colorOf(e)];
      }
      this.whiskers = w;
    } else {
      this.whiskers = this.whiskers.map(([s, e, col]) => (s !== e ? [s, e, this._colorOf(e)] : [s, e, col]));
    }
  }

  // Linez::SetBodyAreaDefaults 0x004492A0
  _setBodyAreaDefaults() {
    const tbl = DEFAULT_AREAS[this.species];
    if (tbl) for (let i = 0; i < tbl.length; i++) this.bodyArea[i] = tbl[i];
    const nb = this.numBallz;
    this.addBalls.forEach((ab, i) => {
      let area = ab.bodyArea;
      if (area === 0) area = ab.base >= 0 && ab.base < 512 ? this.bodyArea[ab.base] : 0;
      if (nb + i >= 0 && nb + i < 512) {
        if (this.omit[nb + i]) area = 0;
        this.bodyArea[nb + i] = area;
      }
      ab.bodyArea = area;
    });
    this.addBalls.forEach((ab, i) => {
      const ball = nb + i;
      if (!(ball >= 0 && ball < 512) || this.bodyArea[ball] !== 8) return;
      let area = 8;
      const lst = this.ballLines[ball];
      for (let j = lst.length - 1; j >= 0; j--) {
        const spec = this.lineSpecs[lst[j]];
        if (!spec) continue;
        const other = spec.start === ball ? spec.end : spec.start;
        const oa = other >= 0 && other < 512 ? this.bodyArea[other] : 0;
        if (oa !== 8 && oa !== 1) area = oa;
      }
      this.bodyArea[ball] = area;
      ab.bodyArea = area;
    });
    // Linez::FixupBodyAreas 0x004493A0
    for (const [s, e] of this.whiskers) {
      if (s === e) break;
      if (e >= 0 && e < 512) this.bodyArea[e] = 14;
      if (e >= nb) { const ab = this._add(e, '[Whiskers]'); if (ab) ab.bodyArea = 14; }
    }
  }

  // XSpeciesInfo::ParseBodyAreas 0x004664C0 (only species 0 or lnzVersion > 1)
  _parseBodyAreas() {
    if (!(this.species === 0 || this.lnzVersion > 1)) return;
    BODY_AREAS.forEach(([name], idx) => {
      if (!name || !this.c.has(name)) return;
      for (const ln of this.c.lines(name)) {
        const v = atoi(ln);
        if (v >= 0 && v < 512) this.bodyArea[v] = idx; else this.warn(`${name} ball ${v} out of range`);
      }
    });
  }

  // [Paint Ballz] -> PaintBallInfo::Parse 0x0044EDB0
  _parsePaintBallz() {
    let ball = 0;
    for (const ln of this.c.lines('[Paint Ballz]')) {
      const st = new IStream(ln);
      ball = st.readInt(ball); st.skipComma();
      const pb = { diameter: 0, dir: [0, 0, 0], color: 0, outlineColor: 0, fuzz: 0, outline: 0, group: -1, texture: -1, flag44: true };
      pb.diameter = st.readInt(pb.diameter); st.skipComma();
      for (let j = 0; j < 3; j++) { pb.dir[j] = st.readDouble(pb.dir[j]); st.skipComma(); }
      for (const k of ['color', 'outlineColor', 'fuzz', 'outline', 'group', 'texture']) { pb[k] = st.readInt(pb[k]); st.skipComma(); }
      st.ws();
      if (!st.eof()) pb.flag44 = st.readInt(1) !== 0;
      pb.color = fixColor(pb.color);
      pb.outlineColor = fixColor(pb.outlineColor);
      pb.baseColor = pb.color;
      if (pb.outline === -1 || pb.outline === -4 || pb.outline === -3) pb.outlineColor = -1;
      const [dx, dy, dz] = pb.dir;
      const len = Math.sqrt((dx * dx + dy * dy) + dz * dz);
      if (len === 0) { this.warn('[Paint Ballz] zero direction vector'); pb.dir = [NaN, NaN, NaN]; } else {
        const k = 1.0 / len;                 // 0x0044F034: fdivr 1.0, then multiply
        pb.dir = pb.dir.map((d) => k * d);
      }
      if (pb.texture >= 0 && this.lnzVersion <= 1) {  // [ORIG-BUG OB-43]
        const t = pb.texture;
        pb.texture = t >= 0 && t < 512 ? this.ballTexture[t] : -1;
      }
      if (ball >= 0 && ball < 512) { pb.ball = ball; this.paintBallz[ball].push(pb); } else this.warn(`[Paint Ballz] ball ${ball} out of range`);
    }
  }

  // Clothing::Clothing 0x00404FA0 -> ClothingInfo::InitFromLnz 0x004010E0
  _parseClothing() {
    for (const [sect, out] of [['[Flat Clothing]', this.flatClothing], ['[Add Clothing]', this.addClothing]]) {
      for (const ln of this.c.lines(sect)) {
        const st = new IStream(ln);
        st.ws();
        const kind = st.readWord('');
        st.ws();
        const d1 = st.readChar();
        const dll = d1 ? st.getUntil(0x40, d1) : '';
        st.get();
        st.ws();
        const d2 = st.readChar();
        const clz = d2 ? st.getUntil(0x80, d2) : '';
        const si = CLOTHING_SLOTS.indexOf(kind);
        out.push({ kind, slot: si >= 0 ? si + 1 : 17, dll, clz, removesSlot: dll === 'none' });
      }
    }
  }

  // ClothingAdjustment::ClothingAdjustment 0x00405F50
  _parseAdjustClothing() {
    for (const ln of this.c.lines('[Adjust Clothing]')) {
      const st = new IStream(ln);
      st.ws();
      const name = st.readWord('');
      st.skipComma();
      const si = CLOTHING_SLOTS.indexOf(name);
      const x = st.readInt(0); st.skipComma();
      const y = st.readInt(0); st.skipComma();
      const z = st.readInt(0); st.skipComma();
      const scale = st.readDouble(1.0);
      this.clothingAdjust[name] = { slot: si >= 0 ? si + 1 : 17, offset: [x, y, z], scale };
    }
  }

  // XFurInfo::DoParse 0x00444C20 / XFurInfo::Parse 0x004450C0
  _parseFur() {
    const c = this.c;
    const names = ['[Fur Color Areas]', '[Fur Pattern Balls]', '[Fur Markings]', '[Marking Factor]', '[Spot Factor]'];
    // Parse's result (0x004450C0) is true for a line of the first two sections only: [Fur Markings] or a
    // factor alone leave no XFurInfo (+0x3214 NULL)
    if (!names.slice(0, 2).some((n) => c.lines(n).length)) return;
    const fur = { traits: Array.from({ length: 5 }, () => ({ baseBall: null, rampBase: null })),
      colorAreaTrait: fill(15, -1), excluded: [], patternAddBalls: [], markings: [], markingFactor: null, spotFactor: null };
    for (const ln of c.lines('[Fur Color Areas]')) {
      const st = new IStream(ln);
      const trait = st.readInt(0);
      const base = st.readInt(0);
      st.ws();
      const idx = trait - 1;
      if (!(idx >= 0 && idx < 5)) { this.warn(`[Fur Color Areas] trait ${trait} out of range`); continue; }
      fur.traits[idx].baseBall = base;
      if (st.peek() === 'r') { st.readWord(''); st.ws(); fur.traits[idx].rampBase = st.readInt(0) - 1; }
      while (!st.eof()) {
        if (st.peek() === '-') { const v = st.readInt(0); st.skipComma(); fur.excluded.push([idx, -v]); } else {
          const a = st.readInt(0); st.skipComma();
          if (a >= 0 && a < 15) fur.colorAreaTrait[a] = idx; else this.warn(`[Fur Color Areas] area ${a} out of range`);
        }
        if (st.failed() && !st.eof()) { this.warn(`[Fur Color Areas] unparsable text: game loops forever`); break; }
      }
    }
    for (const ln of c.lines('[Fur Pattern Balls]')) {
      const st = new IStream(ln);
      st.ws();
      if (st.readWord('') !== 'addballs:') continue;
      while (!st.eof()) {
        const v = st.readInt(0); st.skipComma();
        fur.patternAddBalls.push(v - this.numBallz);
        if (st.failed() && !st.eof()) { this.warn('[Fur Pattern Balls] unparsable text: game loops forever'); break; }
      }
    }
    for (const ln of c.lines('[Fur Markings]')) {
      const st = new IStream(ln);
      const g = { groupType: st.readInt(0), balls: [], paintBalls: [] };
      st.ws();
      while (!st.eof()) {
        const b = st.readInt(0);
        if (st.peek() === ':') { st.get(); g.paintBalls.push([b, st.readInt(0)]); } else g.balls.push(b);
        st.skipComma();
        if (st.failed() && !st.eof()) { this.warn('[Fur Markings] unparsable text: game loops forever'); break; }
      }
      fur.markings.push(g);
    }
    for (const [sect, key] of [['[Marking Factor]', 'markingFactor'], ['[Spot Factor]', 'spotFactor']]) {
      const ln = c.firstLine(sect);
      if (ln !== null) fur[key] = atoi(ln);
    }
    // DoParse copies its local XFurInfo with +0x8C into both +0x8C and +0x90 (0x00444E70..0x00444E9A)
    fur.spotFactor = fur.markingFactor;      // [ORIG-BUG OB-330]
    this.fur = fur;
  }

  // Linez::InitAddedBallz(0, n) 0x0044D400
  _initAddedBallz() {
    const nb = this.numBallz;
    this.addBalls.forEach((ab, i) => {
      const b = nb + i;
      if (!(b >= 0 && b < 512)) return;
      this.color[b] = ab.color;
      this.outlineColor[b] = ab.outlineColor;
      this.fuzz[b] = ab.fuzz;
      this.group[b] = ab.group;
      this.outlineType[b] = ab.outline;
      this.ballTexture[b] = ab.texture;
      this.bodyArea[b] = ab.bodyArea;
    });
    this.numAddGroups = Math.max(0, ...this.addBalls.map((ab) => ab.addGroup + 1));
  }

  // ---------------------------------------------------------------- the growth blend
  // Linez::Average(adult, child, w) 0x0044E080 on the working Linez: w percent of the child, 100 - w of
  // the adult.  No rand().
  average(adult, child, w) {
    const A = adult, B = child;
    this.copy(adult);                                  // Linez::Copy 0x0044DC80: all from the ADULT
    if (this.fur !== null) this.fur.spotFactor = this.fur.markingFactor;   // its XFurInfo copy, 0x0044DF88 [ORIG-BUG OB-180]
    for (const k of ['bodyExtension', 'faceExtension', 'earExtension']) this[k] = mix(A[k], B[k], w);
    for (const k of ['legExtension', 'headEnlargement', 'feetEnlargement', 'defaultScales', 'thin', 'fat', 'fuzz', 'sizeDiff']) {
      this[k] = A[k].map((a, i) => mix(a, B[k][i], w));
    }
    const ea = A.extraFuzz ?? null, eb = B.extraFuzz ?? null;
    this.extraFuzz = Array.from({ length: 512 }, (_, i) => mix(ea ? ea[i] : 0, eb ? eb[i] : 0, w));
    // AverageTextureInfo 0x0044E490: lists of other lengths stay the adult's [ORIG-BUG OB-181]
    for (let i = 0; i < 512; i++) {
      const pa = A.paintBallz[i], pb = B.paintBallz[i];
      if (pa.length !== pb.length) continue;           // "#### WARNING: paintball lists don't match (ball %d)"
      this.paintBallz[i].forEach((c, j) => {
        const a = pa[j], b = pb[j];
        c.diameter = mix(a.diameter, b.diameter, w);
        c.fuzz = mix(a.fuzz, b.fuzz, w);
        const [x, y, z] = a.dir.map((p, q) => (b.dir[q] - p) * w * 0.01 + p);
        const k = 1.0 / Math.sqrt((x * x + y * y) + z * z);
        c.dir = [k * x, k * y, k * z];
      });
    }
    this._averageMoves(A.moves, B.moves, w);
    // AverageBallAddedList 0x0044E910: another count stays the adult's [ORIG-BUG OB-181]
    if (A.addBalls.length === B.addBalls.length) {
      this.addBalls.forEach((c, i) => {
        for (const k of ['x', 'y', 'z', 'fuzz', 'ballSize']) c[k] = mix(A.addBalls[i][k], B.addBalls[i][k], w);
      });
    }
    this._averageProjects(A.projectBalls, B.projectBalls, w);
    // ClothingAdjustment::Average 0x00406280 (PORT: a child without the record: the adult's stays)
    for (const [name, c] of Object.entries(this.clothingAdjust)) {
      const a = A.clothingAdjust[name], b = B.clothingAdjust[name] ?? null;
      if (b === null) continue;
      c.offset = a.offset.map((p, i) => mix(p, b.offset[i], w));
      c.scale = (b.scale - a.scale) * w * 0.01 + a.scale;
    }
    return this;
  }

  // every field of src (its Clothing: Clothing::Clothing(const &) 0x00404E30)
  copy(src) {
    for (const k of Object.keys(this)) if (!(k in src)) delete this[k];
    for (const [k, v] of Object.entries(src)) {
      if (k === 'clothing') this.clothing = v ? v.copy() : null;
      else this[k] = k === 'c' || k === 'warn' ? v : copyValue(v);
    }
    return this;
  }

  // Linez::AverageBallMoveList 0x0044E720
  _averageMoves(am, bm, w) {
    const match = (m, lst) => lst.find((q) => q.ball === m.ball && q.key2 === m.key2) ?? null;
    const out = am.map((a) => {
      const c = { ...a }, b = match(a, bm);
      if (b !== null) for (const k of ['x', 'y', 'z']) c[k] = mix(a[k], b[k], w);
      return c;
    });
    for (const b of bm) if (match(b, am) === null) out.push({ ...b });     // [ORIG-BUG OB-182]
    this.moves = out;
  }

  // Linez::AverageBallProjectList 0x0044EAD0
  _averageProjects(ap, bp, w) {
    this.projectUsesAddBalls = false;
    const nb = this.numBallz, tot = nb + this.numAddBallz;
    const out = [];
    for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
      const a = ap[i] ?? null, b = bp[i] ?? null;
      let c;
      if (a !== null) {
        const same = b !== null && a.stationary === b.stationary && a.projected === b.projected;
        c = { ...a, amount: mix(a.amount, same ? b.amount : 100, w) };     // "can't average project ballz" [ORIG-BUG OB-183]
      } else c = { ...b, amount: mix(100, b.amount, w) };
      if (c.stationary >= tot || c.projected >= tot) continue;             // "refers to non-existant addball!"
      if (c.stationary >= nb || c.projected >= nb) this.projectUsesAddBalls = true;
      out.push(c);
    }
    this.projectBalls = out;
  }

  toJSON() {
    const tot = Math.max(0, Math.min(this.numBallz + this.numAddBallz, 512));
    const balls = [];
    for (let i = 0; i < tot; i++) {
      balls.push({ ball: i, color: this.color[i], outlineColor: this.outlineColor[i], outlineType: this.outlineType[i],
        fuzz: this.fuzz[i], sizeDiff: this.sizeDiff[i], group: this.group[i], texture: this.ballTexture[i],
        textureRotate: this.textureRotate[i], bodyArea: this.bodyArea[i], omit: this.omit[i], thin: this.thin[i],
        fat: this.fat[i], paintBallz: this.paintBallz[i] });
    }
    const d = {};
    for (const k of ['numBallz', 'numAddBallz', 'lnzVersion', 'species', 'drawLinezBeforeBallz', 'circleRenderMode',
      'lineRenderMode', 'defaultGlueBall', 'zShadeSlope', 'forceToFemale', 'forceToMale', 'drawSmallBalls', 'sounds',
      'breedName', 'littleOne', 'additionalFrames', 'headRotationLimits', 'headTiltLimits', 'eyelidColor',
      'bodyExtension', 'faceExtension', 'earExtension', 'legExtension', 'headEnlargement', 'feetEnlargement',
      'defaultScales', 'keyBalls', 'hasTongue', 'hasChin', 'hasJaw', 'eyes', 'headShot', 'textureList',
      'defaultLinezThickness', 'lineSpecs', 'addBalls', 'addBallSizeBaseUsed', 'numAddGroups', 'moves', 'projectBalls',
      'projectUsesAddBalls', 'whiskers', 'unusedColorAreas', 'flatClothing', 'addClothing', 'clothingAdjust', 'fur']) d[k] = this[k];
    d.balls = balls;
    return d;
  }

  // Linez::CalcUnusedColorAreas 0x0044D4F0
  _calcUnusedColorAreas() {
    if (this.numBallz <= 0) { this.unusedColorAreas = Array.from({ length: 15 }, (_, i) => i); return; }
    const used = fill(15, 0);
    for (let i = 0; i < Math.min(this.numBallz + this.numAddBallz, 512); i++) {
      const g = this.group[i];
      if (g >= 0 && g < 15) used[g]++;
      for (const pb of this.paintBallz[i]) if (pb.group >= 0 && pb.group < 15) used[pb.group]++;
    }
    this.unusedColorAreas = [];
    for (let g = 0; g < 15; g++) if (used[g] === 0) this.unusedColorAreas.push(g);
  }
}

