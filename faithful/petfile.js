// Petz 4 saved-pet files (`Adopted Petz\<name>.pet`): reader and writer.
// Raw byte fields are Uint8Arrays; the 24-byte records are
// [Uint8Array(16), s32, s32]; clothing_list entries [s16, Uint8Array].
//   readPet(bytes) -> pet; writePet(pet) -> Uint8Array; seal(pet); checkChecksums(pet); asLoaded(p)

const enc = (s) => new TextEncoder().encode(s);
export const MAGIC17 = enc('p.f.magicpetzIII\0');     // 0x005A0EA0
export const MAGIC15A = enc('PfMaGiCpEtZIII\0');      // 0x005A0EC4
export const MAGIC15F = enc('PFMAGICPETZIII\0');      // 0x005A0EB4
export const LINEZ_MAGIC = 0x03BBCCAA;
export const VERSION3 = 0x0ACB0002;
export const VERSION2 = 0x4D3;
export const V2_BLOCK = 0x81C4;
export const BIORHYTHMS = ['b0', 'hunger', 'b2', 'b3', 'b4', 'b5', 'b6', 'neglect', 'age'];

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const eqBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export class Reader {
  constructor(data, pos = 0) {
    this.d = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.v = new DataView(this.d.buffer, this.d.byteOffset, this.d.byteLength);
    this.p = pos;
  }
  raw(n) {
    if (n < 0 || this.p + n > this.d.length) {
      throw new Error(`short read: ${n} bytes at 0x${this.p.toString(16).toUpperCase()} (file is 0x${this.d.length.toString(16).toUpperCase()})`);
    }
    const b = this.d.slice(this.p, this.p + n);
    this.p += n;
    return b;
  }
  _chk(n) { if (this.p + n > this.d.length) this.raw(n); }
  u8() { this._chk(1); return this.d[this.p++]; }
  u16() { this._chk(2); const x = this.v.getUint16(this.p, true); this.p += 2; return x; }
  s16() { this._chk(2); const x = this.v.getInt16(this.p, true); this.p += 2; return x; }
  i32() { this._chk(4); const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
  u32() { this._chk(4); const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
  // a u32 element count read as int: negative = no elements
  count() { return this.i32(); }
  until(delim = 0) {
    const k = this.d.indexOf(delim, this.p);
    if (k < 0) throw new Error(`no NUL terminator after 0x${this.p.toString(16).toUpperCase()}`);
    const b = this.d.slice(this.p, k);
    this.p = k;
    return b;
  }
  left() { return this.d.length - this.p; }
}

export class Writer {
  constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; }
  _grow(k) {
    if (this.n + k <= this.buf.length) return;
    let m = this.buf.length * 2;
    while (m < this.n + k) m *= 2;
    const b = new Uint8Array(m);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  raw(b) { this._grow(b.length); this.buf.set(b, this.n); this.n += b.length; }
  u8(v) { this._grow(1); this.buf[this.n++] = v & 0xFF; }
  u16(v) { this._grow(2); new DataView(this.buf.buffer).setUint16(this.n, v & 0xFFFF, true); this.n += 2; }
  s16(v) { this._grow(2); new DataView(this.buf.buffer).setInt16(this.n, v, true); this.n += 2; }
  i32(v) { this._grow(4); new DataView(this.buf.buffer).setInt32(this.n, v, true); this.n += 4; }
  u32(v) { this._grow(4); new DataView(this.buf.buffer).setUint32(this.n, v >>> 0, true); this.n += 4; }
  bytes() { return this.buf.slice(0, this.n); }
}

function magic(r, want, where) {
  const got = r.raw(want.length);
  if (!eqBytes(got, want)) throw new Error(`${where}: magic ${hex(got)} != ${hex(want)} (the original sets failbit)`);
}

// ----------------------------------------------------------------------------- LoadInfo
// LoadInfo::StreamIn 0x00545800 / StreamOut 0x005457C0
const LI_FIELDS = [['session_id', 's16'], ['name', 256], ['breed', 256], ['path', 260], ['pad306', 2],
  ['dll_index', 'i32'], ['id_30c', 'i32'], ['load_type', 'i32'], ['flags', 'u32'], ['version', 'u32'],
  ['loadinfo_checksum', 'u16'], ['petzinfo_checksum', 'u16']];

export function loadinfoIn(r) {
  const li = {};
  for (const [k, t] of LI_FIELDS) li[k] = typeof t === 'number' ? r.raw(t) : r[t]();
  if (li.version === VERSION3) li.guid = r.raw(16);
  return li;
}

export function loadinfoOut(w, li) {
  for (const [k, t] of LI_FIELDS) {
    if (typeof t === 'number') w.raw(li[k]); else w[t === 's16' ? 's16' : t](li[k]);
  }
  if (li.version === VERSION3) w.raw(li.guid);
}

// ----------------------------------------------------------------------------- strings
const mystringIn = (r) => r.raw(r.i32());                              // mystring::StreamIn 0x0046C8E0
const mystringOut = (w, s) => { w.u32(s.length); w.raw(s); };          // 0x0046C950
const lenstrIn = (r) => { const n = r.i32(); return n > 0 ? r.raw(n) : new Uint8Array(0); };
const lenstrOut = (w, s) => { w.u32(s.length); if (s.length) w.raw(s); };
const counted = (r, f) => { const n = Math.max(r.count(), 0); const out = []; for (let i = 0; i < n; i++) out.push(f()); return out; };

// ----------------------------------------------------------------------------- PetzInfoPOD
export const POD_FIELDS = [
  ['flag_04', 0x04, 'u8'], ['f08', 0x08, 'i32'], ['f0c', 0x0C, 'i32'], ['f10', 0x10, 'i32'],
  ['f14', 0x14, 'i32'], ['f18', 0x18, 'i32'], ['neglect_limit', 0x1C, 'i32'], ['f24', 0x24, 'i32'],
  ['runaway_limit', 0x28, 'i32'], ['flag_2c', 0x2C, 'u8'], ['time_30', 0x30, 'i32'],
  ['time_34', 0x34, 'i32'], ['time_38', 0x38, 'i32'], ['time_3c', 0x3C, 'i32'], ['time_40', 0x40, 'i32'],
  ['time_44', 0x44, 'i32'], ['time_saved', 0x48, 'i32'], ['f4c', 0x4C, 'i32'],
];

// PetSavedColorInfo::StreamIn 0x0042D180 / StreamOut 0x0042D260 [ORIG-BUG OB-11]
function savedColorIn(r) {
  const d = { b0: r.u8(), b1: r.u8(), u4: r.u32() };
  d.bytes_008 = r.raw(Math.max(r.count(), 0));
  d.words_208 = counted(r, () => r.u32());
  d.words_244 = counted(r, () => r.u32());
  return d;
}
function savedColorOut(w, d) {
  w.u8(d.b0); w.u8(d.b1); w.u32(d.u4);
  w.u32(d.bytes_008.length); w.raw(d.bytes_008);
  w.u32(d.words_208.length); for (const v of d.words_208) w.u32(v);
  w.u32(d.words_244.length); for (const v of d.words_244) w.u32(v);
}

// PetzInfoPOD::StreamIn 0x00557B40 (the leading magic is read and not checked) / StreamOut 0x00557A20
function podIn(r) {
  const d = { magic: r.raw(17) };
  for (const [k, , t] of POD_FIELDS) d[k] = t === 'u8' ? r.u8() : r.i32();
  d.block_50 = r.raw(0x960);
  d.biorhythms = Array.from({ length: 9 }, () => r.i32());
  d.u9bc = r.u32();
  d.colors = savedColorIn(r);
  return d;
}
function podOut(w, d) {
  w.raw(d.magic ?? MAGIC17);
  for (const [k, , t] of POD_FIELDS) (t === 'u8' ? w.u8(d[k]) : w.i32(d[k]));
  w.raw(d.block_50);
  for (const v of d.biorhythms) w.i32(v);
  w.u32(d.u9bc);
  savedColorOut(w, d.colors);
}

// ----------------------------------------------------------------------------- LnzInfo / Linez
// Linez::StreamInCache 0x00449EB0 / StreamOutCache 0x0044A050
function linezCacheIn(r) {
  const text = r.until(0);
  r.raw(1);
  const m = r.u32();
  if (m !== LINEZ_MAGIC) throw new Error(`Linez cache magic 0x${m.toString(16)} != 0x${LINEZ_MAGIC.toString(16)}`);
  return text;
}
function linezCacheOut(w, text) { w.raw(text); w.u8(0); w.u32(LINEZ_MAGIC); }

// LnzInfo::StreamIn 0x00543780 / StreamOut 0x005439C0
function lnzinfoIn(r) {
  const d = { linez_1e274: linezCacheIn(r), linez_3c4e8: linezCacheIn(r), u5a75c: r.u32(), clothing_specs: r.raw(0xD04) };
  d.clothing_list = counted(r, () => [r.s16(), mystringIn(r)]);
  return d;
}
function lnzinfoOut(w, d) {
  linezCacheOut(w, d.linez_1e274);
  linezCacheOut(w, d.linez_3c4e8);
  w.u32(d.u5a75c);
  w.raw(d.clothing_specs);
  w.u32(d.clothing_list.length);
  for (const [k, s] of d.clothing_list) { w.s16(k); mystringOut(w, s); }
}

// ----------------------------------------------------------------------------- vet history
function vetinfoIn(r) {                                                // VeterinaryInfo::StreamIn 0x0056ADD0
  const d = { tag: r.raw(4), u4: r.i32() };
  d.times = counted(r, () => r.i32());
  d.values = counted(r, () => r.i32());
  return d;
}
function vetinfoOut(w, d) {                                            // 0x0056AD40
  w.raw(d.tag); w.i32(d.u4);
  w.u32(d.times.length); for (const v of d.times) w.i32(v);
  w.u32(d.values.length); for (const v of d.values) w.i32(v);
}
function biorhythmInfoIn(r) {                                          // BiorhythmInfo layout, inline
  const values = Array.from({ length: 9 }, () => r.i32());
  return { values, time: r.i32() };
}
function biorhythmInfoOut(w, d) { for (const v of d.values) w.i32(v); w.i32(d.time); }
function vethistoryIn(r) {                                             // VeterinaryHistory::StreamIn 0x0056AF80
  const d = { records: counted(r, () => vetinfoIn(r)) };
  d.biorhythms = counted(r, () => biorhythmInfoIn(r));
  return d;
}
function vethistoryOut(w, d) {                                         // 0x0056AEF0
  w.u32(d.records.length); for (const v of d.records) vetinfoOut(w, v);
  w.u32(d.biorhythms.length); for (const b of d.biorhythms) biorhythmInfoOut(w, b);
}

// ----------------------------------------------------------------------------- genome
function alleleIn(r) {                                                 // Allele::StreamIn 0x0053A0D0
  const value = r.i32(), spread = r.i32();
  const kind = r.u8();
  const weight = r.i32();
  return { value, spread, bool: kind, weight, b10: r.u8(), b11: r.u8() };
}
function alleleOut(w, a) { w.i32(a.value); w.i32(a.spread); w.u8(a.bool); w.i32(a.weight); w.u8(a.b10); w.u8(a.b11); }
function datavalueIn(r) { const d = alleleIn(r); d.offset = r.i32(); d.rate = r.i32(); return d; }   // 0x0053A530
function datavalueOut(w, d) { alleleOut(w, d); w.i32(d.offset); w.i32(d.rate); }                    // 0x0053A4D0
const chromosomeIn = (r) => counted(r, () => alleleIn(r));             // Chromosome::StreamIn 0x00539AB0
function chromosomeOut(w, c) { w.u32(c.length); for (const a of c) alleleOut(w, a); }
const genomeIn = (r) => ({ a: [0, 1, 2].map(() => chromosomeIn(r)), b: [0, 1, 2].map(() => chromosomeIn(r)) });   // 0x00538FD0
function genomeOut(w, g) { for (const c of [...g.a, ...g.b]) chromosomeOut(w, c); }                  // 0x00539310
const descriptorIn = (r) => counted(r, () => datavalueIn(r));          // BehaviorDescriptor::StreamIn 0x004D1130
function descriptorOut(w, d) { w.u32(d.length); for (const v of d) datavalueOut(w, v); }

// ----------------------------------------------------------------------------- AssociationMatrix
const intvectorIn = (r) => counted(r, () => r.i32());
function intvectorOut(w, v) { w.u32(v.length); for (const x of v) w.i32(x); }
function assocMatrixIn(r) {                                            // AssociationMatrix::StreamIn 0x004D1870
  const d = {};
  d.sprite_keys = counted(r, () => { const indices = intvectorIn(r); return { indices, guid: r.raw(16), class: r.u16() }; });
  d.goal_keys = counted(r, () => { const indices = intvectorIn(r); return { indices, goal: r.u16() }; });
  d.values = counted(r, () => r.i32());
  d.timestamps = counted(r, () => r.i32());
  d.affinities = counted(r, () => {
    const guid = r.raw(16);
    const a = [r.i32(), r.i32()], b = [r.i32(), r.i32()];
    return { guid, a, b, flag: r.u8() };
  });
  return d;
}
function assocMatrixOut(w, d) {                                        // 0x004D1660
  w.u32(d.sprite_keys.length);
  for (const k of d.sprite_keys) { intvectorOut(w, k.indices); w.raw(k.guid); w.u16(k.class); }
  w.u32(d.goal_keys.length);
  for (const k of d.goal_keys) { intvectorOut(w, k.indices); w.u16(k.goal); }
  for (const key of ['values', 'timestamps']) { w.u32(d[key].length); for (const v of d[key]) w.i32(v); }
  w.u32(d.affinities.length);
  for (const a of d.affinities) { w.raw(a.guid); for (const v of [...a.a, ...a.b]) w.i32(v); w.u8(a.flag); }
}

// ----------------------------------------------------------------------------- ancestry, text
function ancestryIn(r) {                                               // AncestryInfo::StreamIn 0x0056B870
  const d = { guid: r.raw(16), name: lenstrIn(r), breed: lenstrIn(r), adopter: lenstrIn(r),
    i18: r.i32(), i14: r.i32(), i2c: r.i32(), flags: r.u8() };
  d.parent0 = r.u8() ? ancestryIn(r) : null;
  d.parent1 = r.u8() ? ancestryIn(r) : null;
  return d;
}
function ancestryOut(w, d) {                                           // 0x0056B700 (only bits 0/1 of the flags)
  w.raw(d.guid);
  for (const k of ['name', 'breed', 'adopter']) lenstrOut(w, d[k]);
  w.i32(d.i18); w.i32(d.i14); w.i32(d.i2c);
  w.u8(d.flags & 3);
  for (const k of ['parent0', 'parent1']) {
    w.u8(d[k] !== null ? 1 : 0);
    if (d[k] !== null) ancestryOut(w, d[k]);
  }
}
const textinfoIn = (r) => lenstrIn(r);                                 // TextInfo::StreamIn 0x00532B90
const textinfoOut = (w, s) => lenstrOut(w, s);
const commentinfoIn = (r) => ({ text: lenstrIn(r), i0c: r.i32() });   // CommentInfo::StreamIn 0x00532ED0
function commentinfoOut(w, d) { lenstrOut(w, d.text); w.i32(d.i0c); }

// ----------------------------------------------------------------------------- PetzInfo
function rec24In(r) { const g = r.raw(16); return [g, r.i32(), r.i32()]; }
function rec24Out(w, x) { w.raw(x[0]); w.i32(x[1]); w.i32(x[2]); }

// PetzInfo::StreamIn 0x00557090
export function petzinfoIn(r) {
  const p = { pod: podIn(r), thumb_ptr: r.u32() };
  magic(r, MAGIC17, 'PetzInfo+0x1404');
  p.lnz = lnzinfoIn(r);
  magic(r, MAGIC17, 'after LnzInfo');
  p.female = r.u8();
  p.neutered = r.u8();
  p.dependent = r.u8();
  const pregnant = r.u8();
  p.vet = vethistoryIn(r);
  p.genome = genomeIn(r);
  p.pregnancy = null;
  if (pregnant) {
    p.pregnancy = { genome: genomeIn(r), lnz: lnzinfoIn(r), ancestry: ancestryIn(r), conceived: r.i32(),
      offspring_female: r.u8() };
  }
  magic(r, MAGIC17, 'before the descriptors');
  p.sprite_attitudes = descriptorIn(r);
  p.goal_attitudes = descriptorIn(r);
  p.associations = assocMatrixIn(r);
  magic(r, MAGIC15A, 'after the AssociationMatrix');
  p.i5bbf0 = r.i32();
  p.ancestry = ancestryIn(r);
  p.text = textinfoIn(r);
  p.comment = commentinfoIn(r);
  p.comments = counted(r, () => commentinfoIn(r));
  p.dependent_pet = r.u8() ? petzinfoIn(r) : null;
  p.i5bbbc = r.i32();
  p.time_5bbc0 = r.i32();
  p.time_5bbc4 = r.i32();
  p.b5bbc8 = r.u8();
  for (const key of ['records_5bbcc', 'records_5bbd8', 'records_5bbe4']) p[key] = counted(r, () => rec24In(r));
  return p;
}

// PetzInfo::StreamOut 0x00556DA0
export function petzinfoOut(w, p) {
  podOut(w, p.pod);
  w.u32(p.thumb_ptr);
  w.raw(MAGIC17);
  lnzinfoOut(w, p.lnz);
  w.raw(MAGIC17);
  w.u8(p.female); w.u8(p.neutered); w.u8(p.dependent);
  w.u8(p.pregnancy !== null ? 1 : 0);
  vethistoryOut(w, p.vet);
  genomeOut(w, p.genome);
  if (p.pregnancy !== null) {
    const q = p.pregnancy;
    genomeOut(w, q.genome); lnzinfoOut(w, q.lnz); ancestryOut(w, q.ancestry); w.i32(q.conceived); w.u8(q.offspring_female);
  }
  w.raw(MAGIC17);
  descriptorOut(w, p.sprite_attitudes);
  descriptorOut(w, p.goal_attitudes);
  assocMatrixOut(w, p.associations);
  w.raw(MAGIC15A);
  w.i32(p.i5bbf0);
  ancestryOut(w, p.ancestry);
  textinfoOut(w, p.text);
  commentinfoOut(w, p.comment);
  w.u32(p.comments.length);
  for (const c of p.comments) commentinfoOut(w, c);
  w.u8(p.dependent_pet !== null ? 1 : 0);
  if (p.dependent_pet !== null) petzinfoOut(w, p.dependent_pet);
  w.i32(p.i5bbbc); w.i32(p.time_5bbc0); w.i32(p.time_5bbc4); w.u8(p.b5bbc8);
  for (const key of ['records_5bbcc', 'records_5bbd8', 'records_5bbe4']) {
    w.u32(p[key].length);
    for (const x of p[key]) rec24Out(w, x);
  }
}

// What the original holds after StreamIn of p: bool descriptor entries' [ORIG-BUG OB-12]
// spread 0 (DataValue::operator= 0x0053A3E0), AncestryInfo flags & 3
export function asLoaded(p) {
  const q = clone(p);
  asLoadedIn(q);
  return q;
}
function clone(x) {
  if (x instanceof Uint8Array) return x.slice();
  if (Array.isArray(x)) return x.map(clone);
  if (x !== null && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)]));
  return x;
}
function ancLoaded(a) { if (a === null) return; a.flags &= 3; ancLoaded(a.parent0); ancLoaded(a.parent1); }
function asLoadedIn(p) {
  for (const key of ['sprite_attitudes', 'goal_attitudes']) for (const d of p[key]) if (d.bool) d.spread = 0;
  ancLoaded(p.ancestry);
  if (p.pregnancy !== null) ancLoaded(p.pregnancy.ancestry);
  if (p.dependent_pet !== null) asLoadedIn(p.dependent_pet);
}

// ----------------------------------------------------------------------------- file level
export const xdibIn = (r) => r.raw(r.i32());                                  // XDib::Load 0x00435140
function xdibOut(w, dib) { w.u32(dib.length); w.raw(dib); }            // XDib::Write 0x00435270

// PetzInfo::LoadAPet 0x00553D90 order
export function readPet(data) {
  const r = new Reader(data);
  const pet = { loadinfo: loadinfoIn(r) };
  if (pet.loadinfo.version === VERSION2) {
    pet.v2_block = r.raw(V2_BLOCK);
    pet.petzinfo = null;
    pet.magic = null;
  } else {
    pet.petzinfo = petzinfoIn(r);
    pet.magic = r.raw(15);
  }
  pet.thumbs = [];
  const n = pet.petzinfo !== null && pet.petzinfo.dependent_pet !== null ? 2 : 1;
  for (let i = 0; i < n; i++) if (r.left() >= 4) pet.thumbs.push(xdibIn(r));
  pet.trailing = r.raw(r.left());
  return pet;
}

export const readLoadinfo = (data) => loadinfoIn(new Reader(data));   // LoadAPet's header-only mode

// PetzInfo::SaveAPet 0x00554520 file order
export function writePet(pet) {
  const w = new Writer();
  loadinfoOut(w, pet.loadinfo);
  if (pet.petzinfo === null) w.raw(pet.v2_block);
  else { petzinfoOut(w, pet.petzinfo); w.raw(pet.magic ?? MAGIC15F); }
  for (const t of pet.thumbs) xdibOut(w, t);
  w.raw(pet.trailing ?? new Uint8Array(0));
  return w.bytes();
}

// PetzInfo::CheckSum 0x00553C70: u16 sum of the bytes
export const checksum = (b) => b.reduce((s, x) => s + x, 0) & 0xFFFF;
export function petzinfoChecksum(p) { const w = new Writer(); petzinfoOut(w, p); return checksum(w.bytes()); }
export function loadinfoChecksum(li) { const w = new Writer(); loadinfoOut(w, { ...li, loadinfo_checksum: 0 }); return checksum(w.bytes()); }
export function checkChecksums(pet) {
  const li = pet.loadinfo;
  return [loadinfoChecksum(li) === li.loadinfo_checksum,
    pet.petzinfo === null || petzinfoChecksum(pet.petzinfo) === li.petzinfo_checksum];
}

// What SaveAPet does to its LoadInfo copy
export function seal(pet) {
  const li = pet.loadinfo;
  li.version = VERSION3;
  li.guid = li.guid ?? new Uint8Array(16);
  pet.petzinfo.thumb_ptr = 0;
  li.petzinfo_checksum = petzinfoChecksum(pet.petzinfo);
  li.loadinfo_checksum = 0;
  li.loadinfo_checksum = loadinfoChecksum(li);
  return pet;
}

// A JSON form of bytes ({__b: hex}) and back
export function toJson(x) {
  if (x instanceof Uint8Array) return { __b: hex(x) };
  if (Array.isArray(x)) return x.map(toJson);
  if (x !== null && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, toJson(v)]));
  return x;
}
export function fromJson(x) {
  if (Array.isArray(x)) return x.map(fromJson);
  if (x !== null && typeof x === 'object') {
    const ks = Object.keys(x);
    if (ks.length === 1 && ks[0] === '__b') return Uint8Array.from(x.__b.match(/../g) ?? [], (h) => parseInt(h, 16));
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fromJson(v)]));
  }
  return x;
}
