// Pets in and out of the session: the adopted pets' arrays, the case's pet menu, runaways, saving and
// loading.
import { readPet, writePet, seal, MAGIC15F, readLoadinfo, loadinfoChecksum, petzinfoChecksum, VERSION2 } from './petfile.js';
import * as PI from './petimport.js';
import { toPetzinfo, dependentHooks, identHash, recordBiorhythms } from './petinit.js';
import { ancestryOf, breedingHooks } from './breeding.js';
import { saveChangedColors } from './paint.js';
import { createHeadShot, portraitOf } from './headshot.js';
import { pad, strcpy, breedLnz, makeLoadinfo } from './adoption.js';
import * as PD from './petdialogs.js';
import * as OP from './oldpets.js';

export const SECONDS_PER_DAY = 86400;
export const BIO_NEGLECT = 7, BIO_AGE = 8;

export const getJuvenileAge = () => 12;            // PetzInfo::GetJuvenileAge 0x00556BD0
const clamp = (v) => (v < 0 ? 0 : v > 100 ? 100 : v);
const enc = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF; return b; };
const days = (d) => Math.trunc(d / SECONDS_PER_DAY);

// ------------------------------------------------------------------------------ the arrays
export function adoptedIndex(ob, sid) { return ob.adopted.findIndex((e) => e.id === sid); }
export function live(e) { const b = e.brain ?? null; return b !== null && !b.freed ? b : null; }
export function bio(e, k) { const b = live(e); return b !== null ? b.bio[k].val : e.petzinfo.pod.biorhythms[k]; }
export function setBio(e, k, v) {
  const b = live(e);
  if (b !== null) b.bio[k].setVal(v); else e.petzinfo.pod.biorhythms[k] = clamp(v);
}
const pod = (e) => e.petzinfo.pod;
export function isDependent(e) { const b = live(e); return !!(b !== null ? b.petzinfo.f5BBA2 : e.petzinfo.dependent); }
// PetzInfo+0x5BC00: the live pet's link (born.js), else the stream's 'r' block
export function hasBaby(e) {
  const b = live(e);
  if (b !== null) return (b.petzinfo.f5BC00 ?? null) !== null;
  return (e.petzinfo.dependent_pet ?? null) !== null;
}

const sameBytes = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);

// the adopted entry of a carried baby's PetzInfo
export function dependentEntry(ob, d) {
  const guid = d.ancestry.guid;
  for (const e of ob.adopted) {
    const p = e.petzinfo ?? null;
    if (p !== null && p.dependent && sameBytes(e.loadinfo.guid, guid)) return e;
  }
  return null;
}

// LoadAdoptedPets' step for a pet with a baby
export function dependentLoadEntry(ob, e, babyThumb = null) {
  const d = e.petzinfo.dependent_pet;
  const anc = d.ancestry;
  const name = cstr(anc.name), breed = cstr(anc.breed);
  let dl = ob.downloads.petz.find((x) => x.breed === breed) ?? ob.downloads.petz.find((x) => x.module === e.module) ?? null;
  const li = { ...e.loadinfo, guid: anc.guid, session_id: -1, name: pad(name, 256), breed: pad(breed, 256) };
  if (dl === null) dl = breedMissing(li);
  else li.path = makeLoadinfo(dl, 0).path;
  d.dependent = 1;
  return { id: -1, species: dl.dog, module: dl.module, lnz: entryLnz(ob, dl), name,
    display: dl.display, f314: li.flags, loadinfo: li, petzinfo: d, brain: null, thumb: babyThumb };
}

// PetzInfo::GetBreedText 0x00556AF0
export function getBreedText(ob, e) {
  let b = live(e);
  if (b === null && (e.petzinfo ?? null) === null) b = ob.allPets().find((q) => q.petId === e.id && !q.freed) ?? null;
  if (b === null && (e.petzinfo ?? null) === null) return e.display;      // a fixture's LNZ-only entry
  return (b !== null ? ancestryOf(b) : e.petzinfo.ancestry).flags & 1 ? e.display : ob.petzString(7173);
}

// PetzInfo::GetIsRunaway 0x00556D50
export function getIsRunaway(e) {
  const b = live(e);
  const limit = b !== null ? b.petzinfo.f28 : pod(e).runaway_limit;
  if (limit <= bio(e, BIO_NEGLECT)) {
    if (!isDependent(e) && !hasBaby(e)) return true;
    setBio(e, BIO_NEGLECT, 0);
  }
  return false;
}

// PetzInfo+0x5BB8C (expecting) or +0x5BC00 (a baby carried): the screen saver leaves such a pet at home
const pregnant = (e) => { const b = live(e); return !!(b !== null ? b.petzinfo.f5BB8C : e.petzinfo.pregnancy); };
export const withYoung = (e) => pregnant(e) || hasBaby(e);

// CSSvGlobals::SetNumAdoptedPetz 0x004550E0
export function setNumAdoptedPetz(ob) {
  let n = ob.adopted.length;
  for (const e of ob.adopted) {
    if ((e.petzinfo ?? null) === null) continue;     // a fixture's LNZ-only entry
    if (isDependent(e)) n -= 2;
    if (pregnant(e)) n -= 1;
  }
  ob.ssv.f14 = Math.max(n, 0);
  ob.reg.set('SSV Num Adopted', ob.ssv.f14);
  return ob.ssv.f14;
}

// the fields petcase.js's CheckForPetToComeOut reads off an entry
export function refreshEntries(ob) {
  const now = ob.timeNow();
  for (const e of ob.adopted) {
    if ((e.petzinfo ?? null) === null) continue;
    const b = live(e);
    const t44 = b !== null ? b.petzinfo.f44 : pod(e).time_44;
    e.days_since_out = days(now - t44);
    e.bio7 = bio(e, BIO_NEGLECT);
    e.f1C = b !== null ? b.petzinfo.f1C : pod(e).neglect_limit;
    e.runaway = getIsRunaway(e);
    e.dependent = isDependent(e);
    e.withYoung = withYoung(e);
  }
}

const cstr = (b) => { let s = ''; for (const c of b) { if (c === 0) break; s += String.fromCharCode(c); } return s; };

export function adoptedEntry(ob, b) {
  const li = b.loadinfo;
  const e = { id: b.petId, species: li.load_type, module: b.module, lnz: b.lnz, name: cstr(li.name),
    display: b.display, f314: li.flags, loadinfo: li, petzinfo: null, brain: b, thumb: b.pet?.headShot ?? null };
  e.petzinfo = petzinfoOf(ob, b);
  b.entry = e;
  return e;
}

// ------------------------------------------------------------------------------ saving
dependentHooks.petzinfoOf = (b) => petzinfoOf(null, b);
breedingHooks.savePetToDisk = (ob, b) => savePetToDisk(ob, b);
export function petzinfoOf(ob, b) {
  const p = toPetzinfo(b);
  p.ancestry = { ...ancestryOf(b) };
  if ((b.adoptText ?? null) !== null) p.text = enc(b.adoptText);
  return p;
}

// PetSprite::SavePetzInfo 0x0051C7D0
export function savePetzInfo(ob, b) {
  const sid = b.petId;
  if (sid === null || sid === undefined || sid < 3000 || sid > 3999 || b.noSave) return;
  const k = adoptedIndex(ob, sid);
  if (k < 0) return;
  b.petzinfo.f48 = ob.timeNow();
  const p = petzinfoOf(ob, b);
  const pd = b.pet ? b.pet.drawer : null;
  if (pd) p.pod = { ...p.pod, colors: saveChangedColors(pd) };   // XBallz::SaveChangedColors 0x0042CE70
  ob.adopted[k].petzinfo = p;
}

// PetzInfo::SaveAPet 0x00554520
export function saveAPet(ob, name, e) {
  const li = { ...e.loadinfo };
  if (!li.guid) li.guid = new Uint8Array(16);
  let p = e.petzinfo;
  // XDib::Write of +0x1404, and the baby's (PORT: without a picture)
  const thumbs = e.thumb ? [e.thumb] : [];
  const de = (p.dependent_pet ?? null) !== null ? dependentEntry(ob, p.dependent_pet) : null;
  if (thumbs.length && de !== null && de.thumb) thumbs.push(de.thumb);
  if ((p.dependent_pet ?? null) !== null && live(e) === null) {    // +0x5BC00 is the baby's PetzInfo
    if (de !== null) {
      const b = live(de);
      p = { ...p, dependent_pet: b !== null ? petzinfoOf(ob, b) : de.petzinfo };
    }
  }
  const pet = seal({ loadinfo: li, petzinfo: p, magic: MAGIC15F, thumbs, trailing: new Uint8Array(0) });
  ob.store.set(name, writePet(pet));
  return true;
}

// PetzInfo::SaveAnAdoptedPet 0x005556E0
export function saveAnAdoptedPet(ob, e, livePet) {
  const name = `${e.name}.pet`;
  if (livePet) {
    const pets = ob.allPets();
    for (let i = pets.length - 1; i >= 0; i--) if (pets[i].petId === e.id && !pets[i].deleted) { savePetzInfo(ob, pets[i]); break; }
  }
  const b = live(e);
  if (b !== null && (b.petzinfo ?? null) !== null && (e.petzinfo ?? null) !== null) {      // one PetzInfo in the original
    const p = petzinfoOf(ob, b);
    p.pod = { ...p.pod, colors: e.petzinfo.pod.colors };                                  // (+0x9C0: SavePetzInfo's)
    e.petzinfo = p;
  }
  if (e.petzinfo.pod.u9bc === 0) {
    e.petzinfo.pod.u9bc = ob.qpc();
    if (b !== null) b.petzinfo.f9BC = e.petzinfo.pod.u9bc;
  }
  return saveAPet(ob, name, e);
}

// The screen saver's copy of a pet has its PetzInfo in common with the entry
export function syncSaverPet(ob, b) {
  const e = b.ssvEntry;
  const p = petzinfoOf(ob, b);
  const old = pod(e);
  p.pod = { ...p.pod, time_saved: old.time_saved, colors: old.colors };
  p.ancestry = e.petzinfo.ancestry;
  e.petzinfo = p;
}

// ~PetSprite's save tail (0x0054C88C .. 0x0054C9DF)
export function petDestroyed(ob, b) {
  const shl = ob.shl;
  if (shl.f2C && shl.f30 && !b.noSave) {               // (0x0054C91D)
    const dep = b.petzinfo ? !!b.petzinfo.f5BBA2 : false;
    if (!dep) { ob.events.push([ob.tick, b.pet.s.id, 'createHeadShot', [0xF3]]); createHeadShot(b.pet); }
    savePetzInfo(ob, b);
    if (!dep) savePetToDisk(ob, b);
  }
  // 0x0054C9E4 / 0x0054CA26: the adoption board's and the case's SetDirty(true), in the current area: the name goes
  for (const h of [ob.run?.adpt ?? null, ob.case ?? null]) if (h && ob.run.area.includes(h.s)) h.s.xsDirty = h.s.xsWhole = true;
  b.freed = true;
}

// PetSprite::SavePetToDisk 0x0051C720 (vslot 0x910)
export function savePetToDisk(ob, b) {
  if (!ob.shl.f2C || !ob.shl.f30 || b.noSave) return false;
  const k = adoptedIndex(ob, b.petId);
  return k >= 0 && saveAnAdoptedPet(ob, ob.adopted[k], true);
}

// CShlGlobals::SavePetsLeftOut 0x00454CC0; a travel host is one of them.  [ORIG-BUG OB-540]
export function savePetsLeftOut(ob) {
  const shl = ob.shl;
  if (shl.f2D || !shl.f30 || !shl.f2C) return;
  const ids = [];
  for (const b of ob.allPets()) {
    if (b.freed || b.deleted) continue;
    if (b.petzinfo && b.petzinfo.f5BBA2) continue;
    if (b.f3E10) continue;
    if ((b.petId ?? null) !== null) ids.push(b.petId);
  }
  shl.f348 = [...ids, 0, 0].slice(0, 2);
  ob.reg.set('Pets in Playpen', [...shl.f348]);
}

// PetzInfo::UpdatePetsStuff 0x005558C0; unlisted: a pet being made that is
// not in g_PetSpriteList yet
export function updatePetsStuff(ob, unlisted = null) {
  if (!ob.shl.f30 || !ob.shl.f2C) return false;
  const now = ob.timeNow();
  const yday = (t) => {
    const d = ob.localtime(t);
    return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
  };
  for (const b of [...ob.allPets()].reverse()) {
    if (b === unlisted || b.freed || b.deleted || (b.petzinfo ?? null) === null) continue;
    recordBiorhythms(b, now, yday);
    savePetzInfo(ob, b);
  }
  for (const e of ob.adopted) {
    if ((e.petzinfo ?? null) === null) continue;
    const p = pod(e), b = live(e);
    for (const [last, seen, a] of [['time_30', 'time_34', 'f34'], ['time_38', 'time_3c', 'f3C']]) {
      if (Math.trunc((now - p[last]) / SECONDS_PER_DAY) <= 0) continue;
      p[seen] = now;
      if (b !== null) b.petzinfo[a] = now;
    }
  }
  return true;
}

// PetzInfo::SaveAdoptedPets 0x00555AA0
export function saveAdoptedPets(ob) {
  if (!updatePetsStuff(ob)) return;
  for (const b of ob.allPets()) if (b.ssvEntry && (b.ssvEntry.petzinfo ?? null) !== null) syncSaverPet(ob, b);
  for (const e of ob.adopted) {
    if (!e.petzinfo.dependent) saveAnAdoptedPet(ob, e, false);
  }
}

// PetzApp::Cleanup's part for the pets, before KillOberon (oberon.js quit): SaveAdoptedPets,
// DontSavePetsInPetSpriteDestructor 0x00475820
export function quit(ob) {
  saveAdoptedPets(ob);
  for (const b of ob.allPets()) b.noSave = true;
  ob.ssv.saveGlobals(ob.reg);                      // CSSvGlobals::SaveGlobals 0x004550A0
}

// ------------------------------------------------------------------------------ loading
// A breed that is not installed: LoadAPet 0x00553D90 adopts the pet all the same; to bring it out is refused
// (petcase.js loadEntry: module '')
function breedMissing(li) {
  const breed = cstr(li.breed);
  return { dog: li.load_type, module: '', breed, display: breed };
}
const entryLnz = (ob, dl) => (dl.module ? breedLnz(ob.manifest, dl.module) : null);

// The s_DownloadedPetz entry whose DLL the LoadInfo names (+0x202)
export function breedOf(petz, li) {
  const p = cstr(li.path).replace(/\.[^.\\]*$/, '').replaceAll('\\', '/').replaceAll(' ', '_').toLowerCase();
  return petz.find((d) => p.endsWith(`/${d.module.toLowerCase()}`)) ?? null;
}

export function entryFromPet(ob, fname, data) {
  const pet = readPet(data);
  const li = pet.loadinfo, p = pet.petzinfo;
  const name = fname.toLowerCase().endsWith('.pet') ? fname.slice(0, -4) : fname;
  const dl = breedOf(ob.downloads.petz, li) ?? breedMissing(li);
  li.name = strcpy(li.name, name);                   // a saved name keeps what is behind its NUL (recording r1_second_in3)
  p.ancestry = { ...p.ancestry, name: enc(name) };
  repairAncestry(name, li, p.ancestry);
  synchTime(p, ob.timeNow());
  return { id: li.session_id, species: dl.dog, module: dl.module, lnz: entryLnz(ob, dl), name,
    display: dl.display, f314: li.flags, loadinfo: li, petzinfo: p, brain: null,
    thumb: pet.thumbs[0] ?? null, thumbs: pet.thumbs };
}

// A folder's files as FindFirstFile gives them on NTFS: by name without case
export const fileOrder = (m) => [...m.keys()].map((k) => [k.toUpperCase(), k]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map((x) => x[1]);

// LoadAPet 0x00553D90 as LoadAnAdoptedPet 0x005548C0 calls it -> [the entry or (header) the LoadInfo, null] or [null, why]:
// 'other' (of the product not installed), 'missing' (a Petz II file, its breed not installed), 'bad'
export function loadPetFile(ob, fname, header = false) {
  const data = ob.store.get(fname);
  // [ORIG-BUG OB-590] the type (+0x310) is looked at even when the header could not be read, and the LoadInfo is one for all files
  // (the callers set ob.liType to -1): a file that ends before its type has that of the file before it
  ob.liType.set(data.subarray(0x310, 0x314));
  const type = new DataView(ob.liType.buffer).getInt32(0, true);
  const other = (ob.shl.f278 === 1 && type === 0) || (ob.shl.f278 === 0 && type === 1);
  let li;
  try { li = readLoadinfo(data); } catch { return [null, other ? 'other' : 'bad']; }
  if (other) return [null, 'other'];
  if (loadinfoChecksum(li) !== li.loadinfo_checksum) return [null, 'bad'];
  if (header) return [li, null];
  if (li.version === VERSION2) {
    const name = fname.toLowerCase().endsWith('.pet') ? fname.slice(0, -4) : fname;
    const [what, l2, p, dl, thumb] = OP.loadV2(ob, name, data);
    if (what !== 'ok') return [null, what];
    p.pod.flag_04 = 0;                                   // 0x00554B05
    return [{ id: l2.session_id, species: dl.dog, module: dl.module, lnz: entryLnz(ob, dl), name, display: dl.display,
      f314: l2.flags, loadinfo: l2, petzinfo: p, brain: null, thumb, thumbs: thumb !== null ? [thumb] : [] }, null];
  }
  let good = false;
  try { good = petzinfoChecksum(readPet(data).petzinfo) === li.petzinfo_checksum; } catch { good = false; }
  if (!good) return [null, 'bad'];
  const e = entryFromPet(ob, fname, data);
  pod(e).flag_04 = 0;
  return [e, null];
}

// MoveBadPetzFile 0x00553CA0 into "\Petz Missing Breedz\" (storeMissing) or "\Invalid Petz II Petz\" (storeInvalid)
export function moveBadPetzFile(ob, fname, folder) {
  const d = ob[folder];
  for (const k of [...d.keys()]) if (k.toLowerCase() === fname.toLowerCase()) d.delete(k);
  d.set(fname, ob.store.get(fname));
  ob.store.delete(fname);
}

// LoadAnAdoptedPet's other half -> the box to show (a generator) or null
export function loadFault(ob, fname, why) {
  if (why === 'missing') {
    moveBadPetzFile(ob, fname, 'storeMissing');
    return PI.warningBox(ob, 0x44, 0x1588, 0x15B2, 'f173');
  }
  return why === 'bad' ? ob.warnErrMessageBox(9, 0x1597, 0x1598, [`\\${PI.FOLDER}\\${fname}`]) : null;
}

// LoadAPet 0x00553D90 after the checksum: all but one of the days since the pet was saved are left out of its
// life
export function synchTime(p, now) {
  const d = Math.trunc((now - p.pod.time_saved) / SECONDS_PER_DAY);
  if (d <= 1) return;
  const off = d * 86400 - 86400;
  for (const r of p.vet.records) r.times = r.times.map((t) => t + off);
  if (p.pregnancy !== null && p.pregnancy.conceived !== 0) p.pregnancy.conceived += off;
}

const zeroGuid = (g) => g.every((x) => x === 0);

// PORT: the ancestry a file of an older port lacks
export function repairAncestry(name, li, anc) {
  if (zeroGuid(anc.guid)) anc.guid = identHash(`repair:${name}`);
  if (li !== null) {
    if (zeroGuid(li.guid)) li.guid = anc.guid;
    if (!anc.breed.length) anc.breed = enc(cstr(li.breed));
  }
  const ps = [anc.parent0 ?? null, anc.parent1 ?? null].filter((q) => q !== null);
  for (const q of ps) repairAncestry(`${name}/${cstr(q.name)}`, null, q);
  if (anc.i2c === 0 && !ps.length) anc.flags |= 1;
  anc.i2c = Math.max(anc.i2c, 1, ...ps.map((q) => q.i2c + 1));
}

// LoadAnAdoptedPet 0x005548C0's long: the later of the .pet file's st_mtime and st_ctime.  PORT: when the pet
// was last saved
const fileTime = (e) => e.ftime ?? pod(e).time_saved;

// PetzInfo::FixUpGuids 0x00554BA0, before e is appended
export function fixUpGuids(ob, e) {
  const g = e.loadinfo.guid;
  const o = ob.adopted.find((x) => (x.petzinfo ?? null) !== null && sameBytes(x.loadinfo.guid, g)) ?? null;
  if (o === null) return;
  const q = ob.qpc();
  const t = fileTime(e) < fileTime(o) ? o : e;
  const guid = identHash(`fixup:${t.name}:${q}:${ob.adopted.length}`);
  t.loadinfo.guid = guid;
  const p = t.petzinfo;
  p.ancestry.guid = guid;
  p.pod.u9bc = q;
  const kid = p.dependent_pet ?? null;
  if (kid !== null && (kid.ancestry.parent0 ?? null) !== null) kid.ancestry.parent0.guid = guid;
}

// PetzInfo::LoadAdoptedPets 0x00554DD0
export function loadAdoptedPets(ob) {
  ob.liType = new Uint8Array(4).fill(0xFF);
  for (const fname of fileOrder(ob.store)) {
    const [e, why] = loadPetFile(ob, fname);
    if (e === null) {                                   // PORT: its box waits in ob.loadBoxes
      const g = loadFault(ob, fname, why);
      if (g !== null) ob.loadBoxes.push(g);
      continue;
    }
    e.ftime = fileTime(e);
    const o = ob.adopted.find((x) => x.id === e.id && (x.petzinfo ?? null) !== null) ?? null;
    if (o !== null) {                                   // 0x00554F57: the later file (equal: this one) loses its id
      const t = e.ftime < fileTime(o) ? o : e;
      t.id = t.loadinfo.session_id = -1;
      pod(t).u9bc = ob.qpc();
    }
    fixUpGuids(ob, e);
    ob.adopted.push(e);
    if ((e.petzinfo.dependent_pet ?? null) !== null) {
      repairAncestry(`${e.name}/baby`, null, e.petzinfo.dependent_pet.ancestry);
      const de = dependentLoadEntry(ob, e, e.thumbs[1] ?? null);
      de.ftime = e.ftime;
      fixUpGuids(ob, de);
      ob.adopted.push(de);
    }
  }
  const now = ob.timeNow();
  for (const e of ob.adopted) {
    if ((e.petzinfo ?? null) === null) continue;      // a fixture's LNZ-only entry
    if (e.id === -1) {
      e.id = ob.newSessionId(3000);
      e.loadinfo.session_id = e.id;
      if (!e.petzinfo.dependent && !e.petzinfo.v2) saveAnAdoptedPet(ob, e, false);
    }
    const pd = pod(e);
    const free = !e.petzinfo.dependent && !hasBaby(e);
    for (const [a, c, cap, step] of [['time_30', 'time_34', 'f20', 'f0c'], ['time_38', 'time_3c', 'f24', 'f10']]) {
      if (days(pd[c] - pd[a]) > 0 && days(now - pd[c]) > 0 && bio(e, BIO_NEGLECT) < (pd[cap] ?? 0)) {
        if (free) setBio(e, BIO_NEGLECT, bio(e, BIO_NEGLECT) + pd[step]);
        pd[a] = pd[c];
      }
    }
    pd.flag_04 = 0;
    if (ob.shl.f35C) {
      let v = bio(e, BIO_AGE);
      v = v <= 12 ? v + 3 : v + 6;
      setBio(e, BIO_AGE, Math.min(v, 100));
      pd.flag_04 = 1;
    }
  }
}

// ------------------------------------------------------------------------------ the case's menu
// Sprite_Case::PickPetz 0x0055E650
export function casePickPetz(ob, c, i) {
  c.pick = i;
  const outIds = ob.allPets().filter((b) => !b.freed).map((b) => b.petId);
  const items = [];
  for (const e of ob.adopted) {
    if (isDependent(e)) continue;
    items.push({ id: e.id, text: `${e.name} the ${getBreedText(ob, e)}` + (hasBaby(e) ? ' and child' : ''),
      disabled: outIds.includes(e.id), icon: PD.itemData(e), bmp: PD.getIcon(ob, e), module: e.module,
      portrait: portraitOf(e) });
  }
  const b = c.buttons[c.pick !== 0 ? 1 : 0];
  ob.pushRequest(9, { items, at: [b[2], b[1]] });
}

// MoveFileA of the pet's file to the folder `to`, a generator -> bool
function* moveOut(ob, name, to, err, caption, prologue) {
  const src = PI.has(ob.store, `${name}.pet`);
  if (src === null) {
    yield* ob.warnErrMessageBox(err, caption, prologue, [PI.NO_FILE, name]);
    return false;
  }
  let dst = `${name}.pet`, n = 2;
  while (PI.has(to, dst) !== null) dst = `${name}${n++}.pet`;
  to.set(dst, ob.store.get(src));
  ob.store.delete(src);
  return true;
}

// ThisPetIsStillHere 0x00485D40, a generator -> bool
export function* thisPetIsStillHere(ob, menuId) {
  const k = adoptedIndex(ob, menuId);
  if (k < 0) return true;
  const e = ob.adopted[k];
  if (!getIsRunaway(e)) return true;
  const shl = ob.shl;
  if (shl.f4D8 === 0) {
    shl.f4D8 = 1;
    ob.dlg.f34 += 1;
    yield { kind: 'dialog', id: 180, name: e.name, breed: getBreedText(ob, e) };
    shl.f4D8 -= 1;
  }
  if (!(yield* moveOut(ob, e.name, ob.storeRunaway, 0x28, 0x1594, 0x1595))) return false;
  ob.adopted.splice(k, 1);
  setNumAdoptedPetz(ob);
  ob.events.push([ob.tick, null, 'SetNumAdoptedPetz', [ob.adopted.length]]);
  ob.events.push([ob.tick, null, 'voiceRebuildPetNames', []]);
  return false;
}

// DoReturnPetDialog 0x0047D3A0, a generator
export function* returnPet(ob, k) {
  const e = ob.adopted[k];
  if (isDependent(e)) return;
  for (const did of [161, 162]) {
    ob.shl.f4D8 += 1;                              // 0x0047D3EF, 0x0047D45D
    ob.dlg.f34 += 1;
    const ok = yield { kind: 'dialog', id: did, name: e.name, breed: getBreedText(ob, e) };
    ob.shl.f4D8 -= 1;
    if (!ok) return;
  }
  if (ob.allPets().some((b) => b.petId === e.id && !b.freed)) {
    yield* ob.warnErrMessageBox(0x49, 0x15B4, 0x15B5, [e.name]);
    return;
  }
  if (!(yield* moveOut(ob, e.name, ob.storeReturned, 0x11, 0x15B4, 0x15B5))) return;
  if (hasBaby(e)) {                                // 0x0047D775: the baby she carries (after hers in the list)
    const j = ob.adopted.findIndex((x) => (x.petzinfo ?? null) !== null && isDependent(x)
      && x.petzinfo.ancestry.parent0 && sameBytes(x.petzinfo.ancestry.parent0.guid, e.loadinfo.guid));
    if (j >= 0) ob.adopted.splice(j, 1);
  }
  ob.adopted.splice(k, 1);
  setNumAdoptedPetz(ob);                           // 0x0047DA69
}
