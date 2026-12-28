// Pets of the older games: Petz II .pet files, Dogz 1.0's dogz.ini and saved.lnz, Catz 1.0's .ini.
import * as PF from './petfile.js';
import * as PM from './petmodule.js';
import * as PI from './petimport.js';
import { IStream } from './lnz.js';
import { identHash, matrixOut, computeMatchmakerId } from './petinit.js';
import { AssociationMatrix } from './personality.js';
import { makeLoadinfo, pad } from './adoption.js';
import { createHeadShot } from './headshot.js';
import { loadChangedColors } from './paint.js';
import { xcursor } from './cursorsprite.js';

const DOG_NAMES = [['Bulldog', 'Chihuahua', 'Great Dane', 'Mutt', 'Scottish Terrier'],                  // 0x0062E8D8: English,
  ['Boxer', 'Chihuahua', 'Rottweiler', 'K\xf6ter', 'Scotchterrier'],                                    // German,
  ['Bouledogue', 'Chihuahua', 'Danois', 'Corniaud', 'Scottish-terrier'],                                // French,
  ['Bulldog', 'Chihuahua', 'Grande danese', 'Meticcio', 'Terrier Scozzese']];                           // Italian
const CAT_NAMES = [['B+W Shorthair', 'Calico', 'Orange Shorthair', 'Persian', 'Siamese'],
  ['Schwarzweisse', 'Kattunkatze', 'Kurzhaarkatze', 'Perserkatze', 'Siamkatze'],
  ['N+B \xe0 poils ras', 'Calicot', 'Roux \xe0 poils ras', 'Persan', 'Siamois'],
  ['Pelo Corto B e N', 'Calico', 'Soriano Fulvo', 'Persiano', 'Siamese']];

const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xFF);
const dec = (b) => { let s = ''; for (const c of b) s += String.fromCharCode(c); return s; };
const cstr = (b) => dec(b).split('\0', 1)[0];
const lower = (s) => s.toLowerCase();
const rand2 = (rng, lo, hi) => lo + (rng.rand() >> 2) % (hi - lo + 1);

// ------------------------------------------------------------------------------------------ Petz II
const V2_FIELDS = ['flag_04', 'f08', 'f0c', 'f10', 'f14', 'f18', 'neglect_limit', 'f20', 'f24', 'runaway_limit', 'flag_2c', 'time_30',
  'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved', 'f4c'];
const V2_TRICKS = 0x450C, V2_TRICK_ROWS = [0x14, 0x15, 0x16, 0x17, 0xF, 0xE, 0x11, 0x10];
const V2_BIO = [0x7C98, 0x7C9C, 0x7CA0, 0x7CA4, 0x7CA8, 0x7CAC, 0x7CD0, 0x7CD4, 0x7CD8];
const V2_DWORDS = 0x7CDC, V2_U9BC = 0x7D14;
const HEADER = 0x320;

// TranslateBreedName 0x0053EEF0  [ORIG-BUG OB-450] "Scottish Terrier" is no breed of Petz 4
export function translateBreedName(dog, name) {
  const rows = dog ? DOG_NAMES : CAT_NAMES;
  for (const row of rows) for (let i = 0; i < row.length; i++) if (lower(row[i]) === lower(name)) return rows[0][i];
  return name;
}

// LoadAV2Pet 0x005563C0  [ORIG-BUG OB-451] its attitudes are thrown away
function v2Petzinfo(li, blk, rng, user) {
  const dv = new DataView(blk.buffer, blk.byteOffset, blk.length);
  const pod = { magic: enc('p.f.magicpetzIII\0') };
  V2_FIELDS.forEach((k, i) => { const v = dv.getInt32(4 * i, true); pod[k] = k.startsWith('flag') ? Number(v !== 0) : v; });
  const tricks = new Uint8Array(300 * V2_TRICK_ROWS.length);
  V2_TRICK_ROWS.forEach((r, i) => tricks.set(blk.subarray(V2_TRICKS + 300 * r, V2_TRICKS + 300 * r + 300), 300 * i));
  const bio = V2_BIO.map((o) => dv.getInt32(o, true));
  bio[8] = (bio[8] + 12) | 0;
  pod.block_50 = tricks;
  pod.biorhythms = bio.map((v) => Math.max(0, Math.min(v, 100)));
  pod.u9bc = dv.getUint32(V2_U9BC, true);
  pod.colors = { b0: 0, b1: 0, u4: 0, bytes_008: new Uint8Array(0x200), words_208: new Array(0xF).fill(0), words_244: new Array(0x200).fill(0) };
  const female = Number((rng.rand() >> 2) % 100 < 0x32);
  const number = rand2(rng, 100000, 999999);
  return { pod, thumb_ptr: 0, v2: Array.from({ length: 14 }, (_, i) => dv.getUint32(V2_DWORDS + 4 * i, true)),
    lnz: { linez_1e274: new Uint8Array(0), linez_3c4e8: new Uint8Array(0), u5a75c: 0, clothing_specs: new Uint8Array(0xD04), clothing_list: [] },
    female, neutered: 0, dependent: 0, vet: { records: [], biorhythms: [] },
    genome: null, pregnancy: null, sprite_attitudes: null, goal_attitudes: null,
    associations: matrixOut(new AssociationMatrix()), i5bbf0: 0,
    ancestry: { guid: li.guid, name: enc(cstr(li.name)), breed: enc(cstr(li.breed)), adopter: enc(user), i18: 0, i14: 0,
      i2c: 1, flags: 1 | female << 1, parent0: null, parent1: null },
    text: enc(user), comment: { text: new Uint8Array(0), i0c: 0 }, comments: [], dependent_pet: null,
    i5bbbc: number, time_5bbc0: 0, time_5bbc4: 0, b5bbc8: 0, records_5bbcc: [], records_5bbd8: [], records_5bbe4: [] };
}

const findBreed = (ob, name) => ob.downloads.petz.find((d) => d.breed === name) ?? null;

// PetzInfo::CheckForValidV2Pet 0x00555C90 -> its type (1 dog, 0 cat), 5: its breed is not installed, or -1
export function checkForValidV2Pet(ob, data) {
  if (!data || data.length < HEADER + PF.V2_BLOCK) return -1;
  const li = PF.readLoadinfo(data);
  if (PF.loadinfoChecksum(li) !== li.loadinfo_checksum || li.version !== PF.VERSION2
    || PF.checksum(data.subarray(HEADER, HEADER + PF.V2_BLOCK)) !== li.petzinfo_checksum) return -1;
  return findBreed(ob, translateBreedName(li.load_type === 1, cstr(li.breed))) === null ? 5 : li.load_type;
}

// LoadAPet 0x00553D90 for a Petz II file whose header is good -> [what, LoadInfo, PetzInfo, the breed, the picture]
export function loadV2(ob, name, data) {
  const li = PF.readLoadinfo(data);
  li.guid = identHash(`v2:${name}:${ob.qpc()}:${ob.adopted.length}`);        // PORT: UuidCreate
  const breed = translateBreedName(li.load_type === 1, cstr(li.breed));
  const dl = findBreed(ob, breed);
  if (dl === null) return ['missing', li, null, null, null];
  const own = makeLoadinfo(dl, 0);
  Object.assign(li, { breed: pad(breed, 256), path: own.path, dll_index: own.dll_index, id_30c: own.id_30c,
    flags: ((li.flags & 0xC00) | own.flags) >>> 0 });
  const blk = data.subarray(HEADER, HEADER + PF.V2_BLOCK);
  if (blk.length < PF.V2_BLOCK || PF.checksum(blk) !== li.petzinfo_checksum) return ['bad', li, null, null, null];
  li.name = pad(name, 256);
  const p = v2Petzinfo(li, blk, ob.rng, ob.shl.f240);
  let thumb = null;
  try { thumb = PF.xdibIn(new PF.Reader(data.subarray(HEADER + PF.V2_BLOCK))); } catch { thumb = null; }
  return ['ok', li, p, dl, thumb];
}

// PetzInfo::FixUpVersionIIPetz 0x005568B0(noSave)  [ORIG-BUG OB-459] an id below 100: taken for a new pet (petinit.js unfound)
// [ORIG-BUG OB-452] in the Adoption Center the coat comes from a drawn seed
export function fixUpV2(ob, noSave) {
  for (const e of [...ob.adopted]) {
    const p = e.petzinfo ?? null;
    if (p === null || !p.v2) continue;
    const li = e.loadinfo;
    p.ancestry.i18 = ob.timeNow();
    const ask = !(li.flags & 0xC00);
    if (!ask) {
      const female = (li.flags >> 11) & 1;
      p.female = female;
      p.ancestry.flags = (p.ancestry.flags & ~2) | female << 1;
      li.flags = (li.flags & ~0xC00) >>> 0;
    }
    const run = ob.current.run;
    const b = ob.newPet(run, e.module, li, p);
    e.brain = b; b.entry = e;
    ob.event(b.pet.s, 'createHeadShot', 0xF3);
    createHeadShot(b.pet);
    e.thumb = b.pet.headShot;
    const q = PM.petzinfoOf(ob, b);
    // with noSave the file has no LNZ and no clothes (Linez::StreamOutCache 0x0044A050 asks IsValid)
    e.petzinfo = { ...q, pod: { ...q.pod, colors: p.pod.colors },
      lnz: { ...q.lnz, linez_1e274: new Uint8Array(0), linez_3c4e8: new Uint8Array(0), clothing_specs: p.lnz.clothing_specs } };
    b.noSave = noSave;
    run.freeSprite(b.pet.s);
    if (ask) li.flags = (li.flags | 0xC00) >>> 0;
    e.f314 = li.flags;
    li.version = PF.VERSION3;
  }
}

const NO_FILE = '2 = The system cannot find the file specified.\r\n';                                   // PORT: FormatMessage
const BAD_LENGTH = '24 = The program issued a command but the command length is incorrect.\r\n';

// ImportAPetzII 0x00540DA0  [ORIG-BUG OB-453] a file of 65000 bytes or more is refused
export function* importAPetz2(ob, path, dog, tell, check, count) {
  const data = ob.disk.get(path) ?? null;
  if (check) {
    const t = checkForValidV2Pet(ob, data);
    if (t === -1) {
      if (tell) { yield* PI.smartBox(ob, 7167, 7103, [path]); return; }
    } else if (t === 5) { yield* PI.smartBox(ob, 7174, 7103, [path]); return; }
    else if (ob.shl.f278 !== 2 && ob.shl.f278 !== t) { yield* PI.smartBox(ob, 7168, 7103, [PI.kindOf(t), PI.kindOf(ob.shl.f278 === 1)]); return; }
    dog = t === 1;
  }
  let title = PI.base(path);
  const name = PI.woExt(title);
  const r = yield* PI.sexDialog(ob, 171, name, dog);
  if (r === 2) return;
  for (let k = 1; PI.has(ob.store, title) !== null; k++) title = `${name}${k}.pet`;
  if (data === null || data.length >= 65000) {
    yield* ob.warnErrMessageBox(0x12, 0x15A1, 0x15A2, [data === null ? NO_FILE : BAD_LENGTH, name]);
    return;
  }
  const b = data.slice(), dv = new DataView(b.buffer);
  dv.setUint32(0x314, (dv.getUint32(0x314, true) | (r === PI.IDNO ? 0x800 : 0x400)) >>> 0, true);
  dv.setUint16(0x31C, 0, true);
  dv.setUint16(0x31C, PF.checksum(b.subarray(0, HEADER)), true);
  ob.store.set(title, b);
  count[0] += 1;
}

// ------------------------------------------------------------------------------------------ .ini files
function trim(s) {                                          // blanks and control characters off both ends
  let i = 0, j = s.length;
  while (i < j && s.charCodeAt(i) <= 0x20) i++;
  while (j > i && s.charCodeAt(j - 1) <= 0x20) j--;
  return s.slice(i, j);
}
const lowerAscii = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

export function profileValue(data, section, key) {
  if (!data) return null;
  let inside = false;
  for (const raw of dec(data).replace(/\r/g, '\n').split('\n')) {
    const line = trim(raw);
    if (line[0] === '[') {
      if (inside) return null;
      inside = lowerAscii(trim(line.slice(1).split(']', 1)[0])) === lowerAscii(section);
    } else if (inside && line.includes('=')) {
      const k = line.indexOf('=');
      if (lowerAscii(trim(line.slice(0, k))) !== lowerAscii(key)) continue;
      let v = trim(line.slice(k + 1));
      if (v.length > 1 && v[0] === v[v.length - 1] && (v[0] === '"' || v[0] === "'")) v = v.slice(1, -1);
      return v;
    }
  }
  return null;
}
export function profileString(data, section, key, size) {
  const v = profileValue(data, section, key);
  return v === null ? '' : v.slice(0, size - 1).split('\0', 1)[0];
}
export function profileInt(data, section, key, dflt) {
  let v = profileValue(data, section, key);
  if (!v) return dflt;
  while (v.length && !(v.charCodeAt(0) > 0x20 && v.charCodeAt(0) < 0x80)) v = v.slice(1);
  const neg = v[0] === '-';
  if (neg || v[0] === '+') v = v.slice(1);
  const base = { '0x': 16, '0o': 8, '0b': 2 }[v.slice(0, 2)] ?? 10;
  let n = 0;
  for (const c of base !== 10 ? v.slice(2) : v) {
    const d = '0123456789abcdef'.indexOf(lowerAscii(c));
    if (d < 0 || d >= base) break;
    n = (Math.imul(n, base) + d) >>> 0;
  }
  return (neg ? -n : n) | 0;
}

// ------------------------------------------------------------------------------------------ the coats
const CAT_RAMPS = '38d6ebe1c1114414eded2e9a87a6333333333311111111112222222222bbbbbbbbbb44444444446666666666aaaaaaaaaa666666666688888888887777777777'
  + '12c111111122336898888858425c33224454333222c1111111116aaacc41dd3ddddddd1e1bb131be1bb3eeeeeeeeeeeee33333333333333333333311c8dae7e1';
const DOG_RAMPS = '38d6ebe1c1114414cccccccccccccccccccc66666666666666666666666666666666666666668888888888888888888855555555555555555555888888888888'
  + '888888881887777a3eeeeedededde33ddeed333222c1111111116aaacc412bb95ee8156a6cac11add111ddd111c75887e7777181187887766776a711c8dae7e1';
const KEEP_DOG = [14, 38, 8, 32, 63, 64, 55];
const KEEP_CAT = [27, 28, 14, 15, 55, 56, 37, 57, 58, 59, 60, 61, 62];

// _findNearestRampColor 0x005404E0  [ORIG-BUG OB-454] a Dogz 1.0 colour's ramp is taken for its place in the palette
export const nearestRampColor = (c, dog) => parseInt((dog ? DOG_RAMPS : CAT_RAMPS)[c & 0xFF], 16) * 10;

class File {                                                // an MSVCIRT ifstream on a text file
  constructor(data) { this.s = new IStream(dec(data).split('\x1a', 1)[0].replace(/\r\n/g, '\n')); }
  line(n) {
    const s = this.s;
    if (s.state) { s.state |= 2; return ''; }
    const a = s.pos, end = s.s.indexOf('\n', a), stop = end < 0 ? s.s.length : end;
    if (stop - a >= n - 1) s.pos = a + n - 1;
    else if (end >= 0) s.pos = end + 1;
    else { s.pos = stop; s.state |= stop > a ? 1 : 3; }
    return s.s.slice(a, Math.min(stop, a + n - 1));
  }
}

// ReadLnzColorInfoRaw 0x00540560 -> [eyelid, balls] or null  [ORIG-BUG OB-455] a missing number: PORT: it ends there
export function readLnzColors(data) {
  if (!data) return null;
  const f = new File(data), s = f.s, balls = [];
  let eyelid = -1, n = 0;
  while (n < 2) {
    const line = f.line(0x200);
    if (s.state) break;
    if (line.startsWith('[256 Eyelid Color]')) {
      n++;
      s.eatwhite();
      eyelid = s.readInt(eyelid);
      f.line(0x80000000);
    } else if (line.startsWith('[256 Ball Color]')) {
      n++;
      for (let i = 0; i < 0x43 && !(s.state & 1); i++) {
        s.eatwhite();
        const v = s.readInt(0);
        f.line(0x80000000);
        if (s.state & 6) break;
        if (i < 0x41) balls.push(v);
      }
    }
  }
  return [eyelid, balls];
}

// GetDogColor / GetCatColor once the colours are read
function importColor(eyelid, own, breed, dog) {
  const balls = [...own];
  if (breed !== null) {
    if (eyelid === breed[0]) {
      const n = balls.length;                               // [ORIG-BUG OB-456] n bytes are compared, not n numbers
      if (n === breed[1].length) {
        const bytes = (l) => new Uint8Array(Int32Array.from(l).buffer).subarray(0, n);
        const y = bytes(breed[1]);
        if (bytes(balls).every((v, i) => v === y[i])) return null;
      }
      eyelid = -1;
    }
    for (let i = 0; i < Math.min(balls.length, breed[1].length); i++) if (balls[i] === breed[1][i]) balls[i] = -1;
  }
  if (balls.length >= 0x41) for (const i of dog ? KEEP_DOG : KEEP_CAT) balls[i] = -1;
  if (eyelid >= 0) eyelid = nearestRampColor(eyelid, dog);
  return importPetz1Color(eyelid, balls.map((c) => (c >= 0 ? nearestRampColor(c, dog) : c)));
}

// PetSavedColorInfo::ImportPetzIColor 0x0042D360  [ORIG-BUG OB-457] +1 is set: the colours are never shown
function importPetz1Color(eyelid, balls) {
  const flags = new Uint8Array(0x200), words = new Array(0x200).fill(0);
  balls.forEach((c, i) => { if (c >= 0) { flags[i] = 1; words[i] = c; } });
  return { b0: 1, b1: 1, u4: eyelid >>> 0, bytes_008: flags, words_208: new Array(0xF).fill(0xFFFFFFFF), words_244: words };
}

// GetDogColor 0x00540B60, GetCatColor 0x00540100; files: Map(lower case path -> bytes)
export function getDogColor(files, folder, lnz) {
  const own = readLnzColors(files.get(`${folder}saved.lnz`));
  return own === null ? null : importColor(own[0], own[1], readLnzColors(files.get(`${folder}data\\${lower(lnz)}`)), true);
}
export function getCatColor(files, path, lnz) {
  const ini = files.get(lower(path));
  const text = profileString(ini, 'Catz', 'saved Cat 256 color', 0x200);
  if (!text) return null;
  const s = new IStream(text), balls = [];
  for (let i = 0, v = 0; i < 0x43 && !(s.state & 1); i++) {
    s.eatwhite();
    v = s.readInt(v);
    if (i < 0x41) balls.push(v);
  }
  const eyelid = profileInt(ini, 'Catz', 'saved Cat 256 eyelid color', -1);
  const folder = lower(path.slice(0, path.lastIndexOf('\\') + 1));
  return importColor(eyelid, balls, readLnzColors(files.get(`${folder}ptzfiles\\cat\\resource\\${lower(lnz)}`)), false);
}

// ------------------------------------------------------------------------------------------ Dogz 1.0, Catz 1.0
const DOGS_1 = [['bigdog.lnz', 'Great Dane'], ['Bulldog.lnz', 'Bulldog'], ['Chiua.lnz', 'Chihuahua'], ['Scotty.lnz', 'Scottie'], ['Terrier.lnz', 'Mutt']];
const CATS_1 = [['Aclown.lnz', 'Calico'], ['Ahunter.lnz', 'B+W Shorthair'], ['Apersian.lnz', 'Persian'], ['Asiamese.lnz', 'Siamese'],
  ['Ascaredy.lnz', 'Orange Shorthair']];
const filesOf = (ob) => new Map([...ob.disk].map(([k, v]) => [lower(k), v]));
const rowOf = (rows, pet) => (pet.includes('\\') ? rows.find((r) => lower(r[0]) === lower(pet.slice(pet.lastIndexOf('\\') + 1))) : null) ?? null;

// ImportADog 0x00540820(the folder with its "\")
export function* importADog(ob, folder, tell, count) {
  const files = filesOf(ob), ini = files.get(`${lower(folder)}dogz.ini`);
  const name = profileString(ini, 'Dogz', 'Pet Name', 0x100), age = profileInt(ini, 'Dogz', 'age', 1);
  const row = rowOf(DOGS_1, profileString(ini, 'Dogz', 'Your Pet', 0x100));
  if (!name || row === null) {
    if (tell) yield* PI.smartBox(ob, 7104, 7103, [`${lower(folder)}dogz.ini`]);
    return;
  }
  yield* confirmAndCreate(ob, name, age, row, getDogColor(files, lower(folder), row[0]), true, count);
}

// ImportACat 0x0053FE50(the .ini file)
export function* importACat(ob, path, tell, count) {
  const files = filesOf(ob), ini = files.get(lower(path));
  const name = profileString(ini, 'Catz', 'petName', 0x100), age = profileInt(ini, 'Catz', 'Age1', 1);
  const row = rowOf(CATS_1, profileString(ini, 'Catz', 'Cat1', 0x200));
  if (!name || row === null) {
    if (tell) yield* PI.smartBox(ob, 7105, 7103, [lower(path)]);
    return;
  }
  yield* confirmAndCreate(ob, name, age, row, getCatColor(files, path, row[0]), false, count);
}

function* confirmAndCreate(ob, name, age, row, colors, dog, count) {
  const r = yield* PI.sexDialog(ob, 171, name, dog);
  if (r !== 2) yield* createPet(ob, name, age, row[1], colors, dog, r === PI.IDNO, count);
}

// XSystem::StripTrailingBlanksAndNonLegalChars 0x004165A0
export const stripName = (s) => s.replace(/ +$/, '').replace(/[\\/:*?<>|"]/g, '');

// CreatePet 0x00542310  [ORIG-BUG OB-458] the seed for the old breed's look is lost
function* createPet(ob, name, years, breed, colors, dog, female, count) {
  const shl = ob.shl;
  const age = Math.max(1, Math.min((12 + years) | 0, 99));
  const legal = stripName(name);
  if (legal !== name) {
    yield* PI.smartBox(ob, 7118, 7119, [name, legal]);
    name = legal;
  }
  while (PI.has(ob.store, `${name}.pet`) !== null) {
    ob.dlg.f34 += 1;
    const ans = (yield { kind: 'dialog', id: 170, name }) ?? null;
    if (ans === null) return;
    name = ans.slice(0, 0xFF);                              // (as typed: neither blanks nor characters are looked at)
  }
  const cursor = xcursor(ob.run);
  cursor.jumpCutToCursor(-0x63, false);                     // 0x00542577
  const sid = ob.newSessionId(3000);
  const dl = findBreed(ob, breed);
  ob.dlg.f34 += 1;
  ob.event(null, 'importWait', name);
  if (dl === null) {
    yield* PI.smartBox(ob, 7113, 7103, [name, `\\Resource\\${PI.kindOf(dog)}\\${breed}${dog ? '.dog' : '.cat'}`]);
    cursor.jumpCutToCursor(0, true);
    return;
  }
  const li = makeLoadinfo(dl, sid);
  Object.assign(li, { name: pad(name, 256), flags: 1, guid: identHash(`import:${name}:${ob.qpc()}:${ob.adopted.length}`) });
  const f274 = shl.f274;
  shl.f274 = 0;
  const run = ob.current.run;
  const b = ob.newPet(run, dl.module, li, null);
  const pi = b.petzinfo;
  loadChangedColors(b.pet.drawer, colors);
  b.bio[8].setVal(age);
  b.updateLinezFileStuff();
  ob.event(b.pet.s, 'createHeadShot', 0xF3);
  createHeadShot(b.pet);
  pi.f9BC = ob.qpc();
  pi.vet = { records: [], biorhythms: [] };
  b.newpet.initPersonality(b, dl.module);
  pi.f5BB94 = pi.f5BB98 = 0;
  pi.f5BBA0 = Number(female); pi.f5BBA1 = 0; pi.f5BBA2 = 0;
  b.ancestryName = name; b.ancestryAdopter = shl.f240; b.ancestryTime = ob.timeNow();
  b.adoptText = shl.f240;
  pi.commentTime = ob.timeNow();
  pi.f5BBBC = rand2(run.rng, 100000, 999999);
  pi.f5BBC0 = pi.f5BBC4 = pi.f5BBC8 = 0;
  pi.f5BBF0 = computeMatchmakerId(b);
  b.loadPetBiorhythms();
  b.bio[8].setVal(age);
  const e = PM.adoptedEntry(ob, b);
  ob.adopted.push(e);
  PM.setNumAdoptedPetz(ob);
  ob.event(null, 'SetNumAdoptedPetz', ob.adopted.length);
  PM.savePetzInfo(ob, b);
  PM.saveAnAdoptedPet(ob, e, true);
  shl.f274 = f274;
  run.freeSprite(b.pet.s);
  cursor.jumpCutToCursor(0, true);
  yield* PI.smartBox(ob, dog ? 7101 : 7102, 7100, [name, name]);
  count[0] += 1;
}

// The kits to load ahead for the page (index.html): the breeds' modules of the Petz II files among `files`, each made at once
// by fixUpV2
export function v2Modules(files, downloads) {
  const out = [];
  for (const b of files.values()) {
    try {
      const li = PF.readLoadinfo(b);
      const name = li.version === PF.VERSION2 ? translateBreedName(li.load_type === 1, cstr(li.breed)) : null;
      const d = name === null ? null : downloads.find((x) => x.breed === name);
      if (d) out.push(d.module);
    } catch { /* no pet file */ }
  }
  return out;
}
