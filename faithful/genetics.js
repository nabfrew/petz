// The looks genetics: draw
// for draw.  The looks chromosome (ConstructGenome's looks part 0x0053BD4F: buildLooks), LnzInfo::
// Mate 0x00543E40's phenotype / DoLnzMate / library list (lnzMate), the mixed Linez texts
// (xsex.js: XSex::MixTraits, Linez::StreamOut) and the newborn drawn from the kitten's
// (newbornLnz).  The Linez files are read synchronously from a library preloaded once
// (GeneticsLib.create: every breed LNZ, the BHD numBallz, the mothers' BHD and stand frames;
// oberon.js makes it).

import { Allele } from './personality.js';
import { BREED_GENOME } from './breedgenome.js';
import { LinezCache, Linez, Resolver, lnzText, atoi, MEM_LNZ } from './lnz.js';
import { BallzHeader, readRawFrame } from './ballz_data.js';
import { Mother, mix } from './xsex.js';

export const EYE_TABLE = [75, ...range(20, 30), 244, ...range(171, 179), 6, ...range(110, 120), ...range(130, 136), 2,
  ...range(136, 140), 203, ...range(120, 130), ...range(100, 110), ...range(60, 70), ...range(50, 60), ...range(90, 100)];
export const EYELID_TABLE = [18, 19, 25, 28, 29, 30, 35, 36, 39, 59, 65, 91, 95, 99, 105, 109, 125, 244];
export const FUR_SELF = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11];
export const FUR_INV = new Array(14).fill(0);
FUR_SELF.forEach((v, i) => { FUR_INV[v] = i; });
export const FUR_DEF = [0, 5, 2, 7, 1];
export const ANC_TRAITS = new Set([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22]);
const N_TRAITS = 25;
const EYE_120 = EYE_TABLE.indexOf(120);

function range(a, b) { const o = []; for (let i = a; i < b; i++) o.push(i); return o; }
const cDiv = (a, b) => Math.trunc(a / b);
const draw100 = (rng) => (rng.rand() >> 2) % 100;
const rand2 = (rng, lo, hi) => (hi - lo <= 0 ? lo : lo + (rng.rand() >> 2) % (hi - lo + 1));

export function staticInfo(t) {
  if (t === 2) return [75, 160, 100];
  if (t === 12) return [0, 92, 46];
  if (t === 13) return [0, 17, 8];
  if (t >= 14 && t <= 18) return [0, 9, FUR_DEF[t - 14]];
  if (t === 19 || t === 20) return [0, 100, 100];
  if (t === 23) return [-20, 20, 0];
  if (t === 24) return [-50, 30, 0];
  return [0, -0x8000, 0];
}

export function getInfo(t, nAnc) {
  if (ANC_TRAITS.has(t)) return [1, 0, Math.max(nAnc - 1, 0), 0];
  return [0, ...staticInfo(t)];
}

export function getIntVal(t, v) {
  if (t === 12) return EYE_TABLE[v];
  if (t === 13) return EYELID_TABLE[v];
  if (t >= 14 && t <= 18) return FUR_SELF[v];
  return v;
}

// -- XPhenotype::GetTraitValueFromLnz ------------------------------------------------------------

export function colorDistance(a, b, pal) {
  const pa = pal[a & 0xFF], pb = pal[b & 0xFF];
  let s = 0;
  for (let i = 0; i < 3; i++) s += (pa[i] - pb[i]) * (pa[i] - pb[i]);
  return s;
}

export function nearestIndex(c, table, pal) {
  let bi = 0, best = colorDistance(c, table[0], pal);
  if (best <= 0) return 0;
  for (let i = 1; i < table.length; i++) {
    const d = colorDistance(c, table[i], pal);
    if (d < best) {
      bi = i; best = d;
      if (d <= 0) break;
    }
  }
  return bi;
}

const furBall = (L, k) => L.fur.traits[k].baseBall ?? -1;

// -1 reads the last entry
const at = (arr, i) => arr[i < 0 ? arr.length + i : i];

export function traitValueFromLnz(t, L, rng, pal) {
  if (t === 12) return nearestIndex(at(L.outlineColor, L.eyes.rightIris), EYE_TABLE, pal);
  if (t === 13) return nearestIndex(L.eyelidColor[1], EYELID_TABLE, pal);
  if (t >= 14 && t <= 18) {
    if (L.fur === null || L.fur === undefined) return 0;
    let k = t - 14;
    if (furBall(L, k) < 0) {
      const have = [0, 1, 2, 3, 4].filter((i) => furBall(L, i) >= 0);
      if (have.length) k = t < 18 ? have[(rng.rand() >> 2) % have.length] : have[0];
    }
    const ball = furBall(L, k);
    if (ball < 0) return 0;
    let c = L.baseColor[ball];
    if (c >= 10 && c < 150) c = (Math.trunc((c - 10) / 10) + 1) * 10;
    if (c === 244) return FUR_INV[2];
    return c >= 10 && c < 150 ? FUR_INV[Math.trunc((c - 10) / 10)] : FUR_INV[0];
  }
  if (t === 19 || t === 20) {
    if (L.fur === null || L.fur === undefined) return staticInfo(t)[2];
    const v = L.fur[t === 19 ? 'markingFactor' : 'spotFactor'];
    return v === null || v === undefined ? 100 : v;
  }
  if (t === 23) return cDiv(L.legExtension[0] + L.legExtension[1], 2);
  if (t === 24) return L.bodyExtension;
  return 0;
}

// ConstructGenome's looks part with the adult Linez L
export function buildLooks(g, classid, seed, L, rng, pal) {
  for (const i of [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22]) g.setBoth(2, i, Allele.numeric(classid, seed, 100, 1, 0));
  g.setBoth(2, 2, Allele.numeric(L.defaultScales[0], 0, 100, 1, 0));
  for (const t of [12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24]) {
    g.setBoth(2, t, Allele.numeric(traitValueFromLnz(t, L, rng, pal), 0, 100, 1, 0));
  }
}

// -- the Linez library ------------------------------------------------------------------------

export function memHash(text) {
  let h = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) {
    const b = text.charCodeAt(i) & 0xFF;
    h = Math.imul(h ^ b, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export class GeneticsLib {
  // every LNZ of the pet modules (Catz/*, Dogz/*, the Rez DLLs) and the BHD headers, read once
  static async create(io) {
    const lb = new GeneticsLib();
    lb.manifest = io.manifest ?? await io.fetchJson('manifest.json');
    lb.resolver = new Resolver(lb.manifest);
    lb.texts = new Map();
    lb.bhd = new Map();
    lb.cache = new Map();
    const pal = io.palette ?? await io.fetchJson('palette.json');
    lb.pal = pal.map((c) => [c[0], c[1], c[2]]);
    const jobs = [];
    for (const dir of Object.keys(lb.manifest)) {
      const top = dir.split('/')[0];
      if (!/\/(LNZ|BHD)$/.test(dir) || !['Catz', 'Dogz', 'Catz_4_Rez', 'Dogz_4_Rez', 'Petz_4', 'Petz_4_Rez'].includes(top)) continue;
      for (const f of lb.manifest[dir]) {
        const p = `${dir}/${f}`;
        if (/\.lnz$/i.test(f)) jobs.push(io.fetchBuf(p).then((b) => { lb.texts.set(p, lnzText(b)); }));
        else if (/\.bhd$/i.test(f)) jobs.push(io.fetchBuf(p).then((b) => { lb.bhd.set(p, new DataView(b).getInt16(6, true)); }));
      }
    }
    await Promise.all(jobs);
    // the mothers' XBallzQuick (xsex.js Mother): CAT.bhd / DOG.bhd and their stand frames' BDT
    lb.mothers = new Map();
    for (const [sp, dir, pre] of [[1, 'Catz_4_Rez', 'CAT'], [2, 'Dogz_4_Rez', 'DOG']]) {
      const hp = lb.findIn(`${dir}/BHD`, `${pre}.bhd`);
      if (hp === null) continue;
      const buf = await io.fetchBuf(hp);
      const h = new BallzHeader(buf);
      const sf = h.firstFrame + (h.unk10 | 0);
      let frame = null;
      if ((h.unk10 | 0) >= 0) {
        const bp = lb.findIn(`${dir}/BDT`, `${pre}${h.groupOf(sf)}.bdt`);
        const bdt = await io.fetchBuf(bp);
        frame = readRawFrame(bdt, h.frameOffset[sf], h.numBallz).balls.map((b) => [b.x, b.y, b.z, b.a, b.b]);
      }
      lb.mothers.set(sp, new Mother(buf, (f) => { if (f !== sf || frame === null) throw new Error('stand frame'); return frame; }));
    }
    return lb;
  }

  mother(species) {
    const m = this.mothers.get(species === 2 ? 2 : 1);
    if (!m) throw new Error(`no ${species === 2 ? 'DOG' : 'CAT'}.bhd in the genetics library`);
    return m;
  }

  listing(d) { return [...(this.manifest[d] ?? [])].sort(); }

  findIn(d, name) {
    const u = name.toUpperCase();
    const f = this.listing(d).find((x) => x.toUpperCase() === u);
    return f === undefined ? null : `${d}/${f}`;
  }

  rawFirst(rel) {
    const i = rel.lastIndexOf('/');
    return this.findIn(rel.slice(0, i), 'RAW_' + rel.slice(i + 1)) ?? rel;
  }

  readText(p) {
    const mem = MEM_LNZ.get(p.slice(p.lastIndexOf('/') + 1).toUpperCase());
    if (mem !== undefined) return mem.replace(/\r/g, '');
    const t = this.texts.get(p);
    if (t === undefined) throw new Error(`${p}: not in the genetics library`);
    return t;
  }

  // load_cache (the [Default Linez File] chain) and guess_num_ballz
  load(rel, seed) {
    const key = `${rel.toUpperCase()}|${seed >>> 0}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const cache = new LinezCache(seed, null, null);
    let cur = rel;
    const seen = new Set();
    while (cur) {
      const k = cur.toUpperCase();
      if (seen.has(k)) break;
      seen.add(k);
      const nxt = cache.parseFile(this.readText(cur), cur);
      if (nxt === null) break;
      const [found] = this.resolver.find(nxt, cur);
      if (!found) break;
      cur = found;
    }
    const L = new Linez(cache, this.numBallz(cache), null).load();
    L.portPath = rel;
    L.portSeed = seed >>> 0;
    this.cache.set(key, L);
    return L;
  }

  numBallz(cache) {
    for (const f of cache.chain) {
      const stem = f.slice(f.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '').toUpperCase();
      const hits = this.resolver.index.get(stem + '.BHD');
      if (hits && hits.length) return this.bhd.get(hits[0]);
    }
    const sp = atoi(cache.firstLine('[Species]') ?? '0');
    let stem = { 1: 'CAT.BHD', 2: 'DOG.BHD' }[sp] ?? null;
    if (stem === null) {
      const chain = cache.chain.join(' ').toUpperCase();
      stem = chain.includes('CATZ') ? 'CAT.BHD' : chain.includes('DOGZ') ? 'DOG.BHD' : null;
    }
    const h = stem ? this.resolver.index.get(stem) : null;
    return h && h.length ? this.bhd.get(h[0]) : -1;
  }

  kittenOf(rel, L) {
    const d = rel.slice(0, rel.lastIndexOf('/'));
    const name = L.littleOne.replace(/\//g, '\\').split('\\').pop().trim();
    const hit = name ? this.findIn(d, name) : null;
    return this.rawFirst(hit ?? rel);
  }
}

export const breedLooksLnz = (module) => BREED_GENOME[module]?.looks.lnz ?? null;

// -- LnzInfo::Mate --------------------------------------------------------------------------

export class GeneticsError extends Error {}

export function mixNumeric(t, a, b, rng) {
  let v = draw100(rng) < 50 ? a : b;
  if ([2, 0x13, 0x14, 0x17, 0x18].includes(t)) {
    v = a < b ? rand2(rng, a, b) : rand2(rng, b, a);
  } else if (t === 0xC) {
    if ((a < EYE_120) !== (b < EYE_120)) v = a < EYE_120 ? b : a;
    if (draw100(rng) < 20) {
      const r = rand2(rng, 0, 10) - 5;
      if (r !== 0) {
        const x = r + v;
        if (x !== 0) return Math.max(0, Math.min(92, x));
      }
    }
  }
  return v;
}

function mixAllele(t, za, zb, rng) {
  if ([12, 13, 14, 15, 16, 17, 19, 20].includes(t)) {
    if (draw100(rng) < 10) {
      const [lo, hi] = staticInfo(t);
      za[t].assign(Allele.numeric(rand2(rng, lo, hi), 0, 100, 1, 0));
    }
  }
  return Allele.numeric(mixNumeric(t, za[t].center(), zb[t].center(), rng), 0, 100, 1, 0);
}

export class Phenotype {
  constructor() { this.t = new Array(N_TRAITS).fill(0); this.anc = []; this.ancBreed = []; this.seed = 0; }

  setTrait(t, v) {
    const [, lo, hi] = getInfo(t, this.anc.length);
    this.t[t] = Math.max(lo, Math.min(hi, v));
  }

  // XPhenotype::AppendAncestor 0x00451900: the name asked for is compared with the name loaded, so a breed with a
  // raw_ file (Alley Cat, Poodle) is never found: a new ancestor each time [ORIG-BUG OB-412]
  // (rel0 may be the raw_ file already: breedLooksLnz)
  appendAncestor(rel0, seed, lb, reseed) {
    const rel = lb.rawFirst(rel0);
    for (let i = 0; i < this.anc.length; i++) {
      const a = this.anc[i];
      if (a.portSeed === (seed >>> 0) && a.portPath.toUpperCase() === rel.toUpperCase() && !rel.toUpperCase().includes('/RAW_')) return i;
    }
    this.anc.push(lb.load(rel, seed));
    if (reseed) reseed();
    return this.anc.length - 1;
  }

  calculatePrimaryBreed() {
    const t = this.t;
    let best = 4;
    for (let i = 3; i < 11; i++) {
      const a = this.anc[t[i]], b = this.anc[t[best]];
      if (a !== b && Math.abs(a.defaultScales[0] - t[2]) < Math.abs(b.defaultScales[0] - t[2])) best = i;
    }
    t[1] = t[best];
  }

  kitten(lb, reseed) {
    const k = new Phenotype();
    k.t = [...this.t];
    k.seed = this.seed;
    k.ancBreed = [...this.ancBreed];
    for (const a of this.anc) {
      k.anc.push(lb.load(lb.kittenOf(a.portPath, a), a.portSeed));
      if (reseed) reseed();
    }
    const i9 = this.t[9];
    k.t[2] = cDiv(k.anc[i9].defaultScales[0] * this.t[2] * 100, this.anc[i9].defaultScales[0] * 100);
    return k;
  }
}

export function dllPath(d) {
  const folder = d.dog ? 'Dogz' : 'Catz';
  return `\\Resource\\${folder}\\${d.breed}${d.dog ? '.dog' : '.cat'}`;
}

export function buildPhenotype(za, zb, rng, downloads, lb, reseed) {
  const byId = new Map(downloads.map((d) => [d.id, d]));
  const ids = [];
  for (const s of [za, zb]) {
    for (let t = 2; t < N_TRAITS; t++) {
      if (!ANC_TRAITS.has(t)) continue;
      const cid = s[t].center();
      // _find 0x00544F80 gives the index or -1, and an id is left out only when that is 0: every id but
      // the first is in the list as often as it occurs [ORIG-BUG OB-410]
      if (!ids.length || cid !== ids[0]) ids.push(cid);
    }
  }
  for (const cid of ids) {
    if (!byId.has(cid)) throw new GeneticsError(`FindBreedClassLoadInfo(${cid}): no such breed (error 4)`);
    rng.rand();
  }
  const mixed = new Array(N_TRAITS).fill(null);
  const breedIdx = new Array(N_TRAITS).fill(-1);
  for (let t = 2; t < N_TRAITS; t++) {
    if (!ANC_TRAITS.has(t)) continue;
    const src = draw100(rng) < 50 ? za[t] : zb[t];
    mixed[t] = src.copy();
    breedIdx[t] = ids.indexOf(mixed[t].center());
  }
  for (let t = 2; t < N_TRAITS; t++) if (!ANC_TRAITS.has(t)) mixed[t] = mixAllele(t, za, zb, rng);
  const ph = new Phenotype();
  for (let t = 2; t < N_TRAITS; t++) {
    if (ANC_TRAITS.has(t)) {
      const d = byId.get(mixed[t].center());
      const i = ph.appendAncestor(breedLooksLnz(d.module), mixed[t].spread, lb, reseed);
      while (ph.ancBreed.length < ph.anc.length) ph.ancBreed.push(-1);
      ph.ancBreed[i] = breedIdx[t];
      ph.setTrait(t, i);
    } else ph.setTrait(t, mixed[t].center());
  }
  ph.calculatePrimaryBreed();
  const breeds = [];
  for (const b of [ph.ancBreed[ph.t[1]], ...ph.ancBreed]) {
    const cid = ids.at(b);
    if (breeds.every((x) => x[0] !== cid)) {
      const d = byId.get(cid);
      breeds.push([cid, dllPath(d), d.module]);
    }
  }
  let breed = breeds[0][1].replace(/\//g, '\\').split('\\').pop();
  if (breed.includes('.')) breed = breed.slice(0, breed.lastIndexOf('.'));
  return [ph, breeds, breed];
}

// XSex::MixTraits 0x00464AB0(phenotype) (xsex.js) -> [the mixed Linez, its LNZ text]
export function mixTraits(ph, reseed, lb) { return mix(ph, reseed, lb); }

const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xFF);

export function lnzMate(rng, za, zb, u, downloads, lb, reseed = null) {
  const [ph, breeds, breed] = buildPhenotype(za, zb, rng, downloads, lb, reseed);
  ph.seed = u;
  const kit = ph.kitten(lb, reseed);
  const adult = mixTraits(ph, reseed, lb)[1];
  const child = mixTraits(kit, reseed, lb)[1];
  for (let i = 0; i < breeds.length; i++) rng.rand();
  return {
    linez_1e274: latin1(adult), linez_3c4e8: latin1(child), u5a75c: u,
    clothing_specs: new Uint8Array(0xD04), clothing_list: breeds.map(([cid, p]) => [cid, latin1(p)]),
    breed, module: breeds[0][2], phenotype: ph, kitten: kit,
  };
}

// a mixed pet's LNZ name: one of its LnzInfo's Linez texts registered in MEM_LNZ (null: no text)
export function newbornLnz(module, text) {
  let s = text;
  if (s instanceof Uint8Array) { s = ''; for (const b of text) s += String.fromCharCode(b); }
  if (!s) return null;
  const name = `MIX${memHash(s).toString(16).toUpperCase().padStart(8, '0')}.lnz`;
  MEM_LNZ.set(name.toUpperCase(), s);
  return `${module}/LNZ/${name}`;
}

// a pet's kit name (kitFor, Oberon.made): the adult LNZ, '|' and the child's when it has its own
export const kitName = ([adult, child]) => (child === null ? adult : `${adult}|${child}`);
export const kitLnz = (name) => { const [a, c] = name.split('|'); return [a, c ?? null]; };
