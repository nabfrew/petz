// A pet's initialisation: PetSprite::InitPetSprite 0x0054CF90 for a pet with no saved PetzInfo
// (LoadPetzInfo 0x0051BA00 -> InitNewPetSprite 0x0051B7B0, then the genome) or with one (a
// loaded pet), every rand() draw in the original's order, and the live pet <-> PetzInfo mapping
// (petfile.js's object) both ways.
import { clothesHooks } from './clotheshooks.js';
import { BREED_INIT, TRICK_TABLES } from './breedinit.js';
import { BREED_GENOME } from './breedgenome.js';
import { MsvcRand, timeGetTime } from './petmath.js';
import { SCRIPT_RAND_N } from './scriptvm.js';
import { rngState, makePersonality, breedFur, Genome, Allele, DataValue, Personality, AssociationMatrix } from './personality.js';
import { breedLooksLnz } from './genetics.js';
import { newAncestry } from './breeding.js';
import { fromLnz, streamOut } from './xsex.js';

export const PORT_EPOCH_MINUTES = 15000000;   // PORT: difftime(time(NULL), 0) / 60 for a real clock
export const N_TRICKS = 120;                   // InitTrickMemory: 8 passes x 5 gestures x 3

export { timeGetTime };
// PORT: time(NULL) = the run's clock in seconds, in a session plus its start-up time (oberon.js `now`) or a lone scene's (run.now);
// the GoalManager's clock too (petbrain.js Brain.start)
export const timeNow = (run) => ((run.session ?? run).now || 0) + Math.trunc(run.tick * 30 / 1000);
// Randomize 0x0046BA90: srand(timeGetTime() / 17)
export function randomize(run) { run.rng.srand(Math.trunc(timeGetTime(run) / 17) >>> 0); }

const percentChance = (rng, n) => (rng.rand() >> 2) % 100 < n;          // 0x00520D10
const rand2 = (rng, lo, hi) => (hi - lo <= 0 ? lo : lo + (rng.rand() >> 2) % (hi - lo + 1));   // 0x0046C0E0
const cRem = (a, b) => a % b;                                             // C remainder

// The live PetzInfo (PetzInfo::PetzInfo 0x00553800, pet +0x4B74), fields named by offset
export class PetzInfo {
  constructor() {
    this.f4 = 1;
    for (let off = 0x8; off < 0x50; off += 4) this[`f${off.toString(16).toUpperCase()}`] = 0;
    this.tricks = Array.from({ length: N_TRICKS }, () => [0, 0, 0, 0, 0]);
    this.f5BBA0 = 0; this.f5BBA1 = 0; this.f5BBA2 = 0;
    // the pregnancy (breeding.js mate): zygote Genome, AncestryInfo, time_t, sex, LnzInfo
    this.f5BB8C = 0; this.f5BB90 = null; this.f5BB94 = 0; this.f5BB98 = 0; this.f5BB9C = null;
    this.f5BC00 = null;              // the carried baby's PetzInfo: its adopted entry (born.js) or the dict as loaded
    this.lovers = [];                // +0x5BBCC records [{guid, time}]
    this.f5BBBC = 0; this.f5BBC0 = 0; this.f5BBC4 = 0; this.f5BBC8 = 0; this.f5BBF0 = 0;
    this.f9BC = 0;
    this.vet = { records: [], biorhythms: [] };                // +0x5BB78 VeterinaryHistory
    this.saved = null;
  }
}

const fkey = (off) => `f${off.toString(16).toUpperCase()}`;

// PetSprite::InitNewPetSprite 0x0051B7B0
export function initNewPetSprite(rng, pi, breed, dog, femalePct, force, trickPlus = null) {
  pi.f8 = rand2(rng, 1, 3);
  pi.fC = 10; pi.f10 = 10; pi.f14 = 1; pi.f18 = 10;
  pi.f1C = rand2(rng, 30, 50);
  pi.f28 = rand2(rng, 80, 100);
  pi.f20 = pi.f24 = 0x65;
  runNewPetOps(BREED_INIT[breed]?.newPet.ops ?? [], rng, pi);
  trickMemory(rng, pi, dog, trickPlus);                  // vslot 0x888
  pi.f2C = 0;
  pi.f4 = 0;
  pi.f5BBA0 = percentChance(rng, femalePct) ? 1 : 0;
  pi.f5BBA1 = 0;                                         // (after the breed's 0x448: Bunny / Pig's 1 is lost) [ORIG-BUG OB-10]
  if (!pi.f5BBA2) {
    if (force[0]) pi.f5BBA0 = 1;
    if (force[1]) pi.f5BBA0 = 0;
  }
  pi.f5BBBC = rand2(rng, 100000, 999999);
  pi.f5BBC0 = pi.f5BBC4 = 0;
  pi.f5BBC8 = 0;
  pi.f5BBF0 = 0;
}

// The breed DLL's vslot 0x448 (breedinit.js op list)
export function runNewPetOps(ops, rng, pi, env = {}) {
  for (const op of ops) {
    switch (op[0]) {
      case 'pc': env[op[1]] = percentChance(rng, op[2]); break;
      case 'if': runNewPetOps(env[op[1]] ? op[2] : op[3], rng, pi, env); break;
      case 'rand2': pi[fkey(op[1])] = rand2(rng, op[2], op[3]); break;
      case 'set': pi[fkey(op[1])] = op[2]; break;
      default: throw new Error(`newPet op ${JSON.stringify(op)}`);
    }
  }
}

// PetSprite::InitTrickMemory 0x00517020 / GetRandomNewTrickForThisGesture 0x00517200
export function trickMemory(rng, pi, dog, plus = null) {
  let k = 0;
  for (let p = 0; p < 8; p++) {
    for (let g = 0; g < 5; g++) {
      for (let i = 0; i < 3; i++) {
        const more = plus !== null && plus();                  // 0x00517200..0x00517254: before the species is asked
        const rows = dog ? TRICK_TABLES[g][more ? 'dogPlus' : 'dog'] : TRICK_TABLES[g].cat;
        const row = rows[rand2(rng, 0, rows.length - 1)];
        pi.tricks[k++] = [...row.slice(0, 4), 10];
      }
    }
  }
}

// PetSprite::ComputeMatchmakerID 0x004C80C0 (vslot 0x584) -> PetzInfo+0x5BBF0
export function computeMatchmakerId(b) {
  const pi = b.petzinfo;
  let v = pi.f5BBBC >= 1000000 ? pi.f5BBBC % 1000000 : pi.f5BBBC;
  if (b.getAdjValue(1) === 1) v += 1000000;
  if (b.getIsAtBreedableAge()) v += 10000000;
  if (b.amILoyalToSomeoneElse(b.sprite)) v += 100000000;
  if (b.amIFertileOf(b.sprite) && !pi.f5BB8C) v += 1000000000;
  return v | 0;
}

// The looks part's base balls of a Linez ([Fur Color Areas]; null without XFurInfo)
export function lnzFur(L) {
  if (!L.fur) return null;
  return L.fur.traits.map((t) => (t.baseBall === null || t.baseBall === undefined ? -1 : t.baseBall));
}

// InitPetSprite's draws around petsprite.js's PetSprite construction
// LnzInfo::Load 0x00543B30 of a pet with this PetzInfo (petfile.js), before its LNZ is read: LnzInfo_BuildLibraryList
// 0x005432E0 with more than one breed in its list (+0xD0C), and for a pregnant pet (+0x5BB8C) the offspring's, however long
// (0x00543B78: NULL for the pet's own library): DLLNew makes a PetSprite of each breed only to read its library: the ctor's
// draw (PetzInternals::Init).  PORT: a breed that is not installed is passed over (the original stops with error 0x46).
export function libraryDraws(run, saved) {
  const own = saved.lnz?.clothing_list ?? [];
  const q = saved.pregnancy;
  const ids = new Set((run.session?.downloads?.petz ?? []).map((d) => d.id));
  for (const [cid] of [...(own.length > 1 ? own : []), ...(q ? q.lnz.clothing_list ?? [] : [])]) if (ids.has(cid)) run.rng.rand();
}

export class NewPet {
  constructor(breed, femalePct, { host = false, lnzSeed = 0, fur = false, raw = null, loaded = null } = {}) {
    this.breed = breed;
    this.femalePct = femalePct;
    this.host = host;
    this.lnzSeed = lnzSeed;
    this.fur = fur;
    if (raw === null) {
      const e = BREED_GENOME[breed];
      raw = !!(e && e.looks.lnz.split('/').pop().toUpperCase().startsWith('RAW_'));
    }
    this.raw = raw;
    this.loaded = loaded;
    this.petz2 = !!loaded?.v2;          // of a Petz II file (oldpets.js): no genome yet, dressed as its LNZ says
    this.pi = new PetzInfo();
    this.f3ED9 = 0;
    this.haul = null;
    this.seed = null;
    this.coat = null;                   // the drawer's LNZ seed (coatSeed)
    this.li = null;                     // the LoadInfo (SetLoadInfo 0x00521010: its GUID -> +0x39B8)
    this.cls = 0xFFFE;                  // +0x3696, GetClassID: the breed's RCDATA 1003 id
  }

  // LoadLinezFileStuff's: +0x3E14, or a loaded pet's PetzInfo+0x4C outside the Adoption Center (PORT: only a Petz II pet
  // being fixed up can be made there).  [ORIG-BUG OB-459]: 0x0051A96D, the pet not found among the adopted: +0x3E14 too
  firstSeed(run) {
    return this.loaded === null || this.unfound() || (this.petz2 && run.session?.shl.f274 === 0) ? this.lnzSeed : this.loaded.pod.f4c;
  }

  // The LNZ seed the drawer is built with, before the draws it comes from are made: the saved PetzInfo+0x4C,
  // else +0x3E14, else (0) the rand() of afterScriptSprite, found on a copy of the stream (no draw)
  coatSeed(run) {
    let seed = this.firstSeed(run);
    if (seed === 0) {
      const r = new MsvcRand(rngState(run.rng));
      for (let i = 0; i < 2 + SCRIPT_RAND_N + 2; i++) r.rand();       // PetzInternals::Init x2, InitScriptSprite, GetHaulToPoint
      seed = Math.max(r.rand(), 1);
    }
    return this.coat = seed;
  }

  beforeScriptSprite(pet) {
    const rng = pet.run.rng;
    this.f3ED9 = percentChance(rng, 5) ? 1 : 0;           // the ctor's PetzInternals::Init
    this.f3ED9 = percentChance(rng, 5) ? 1 : 0;           // InitPetSprite's (0x0054CFC3)
  }

  afterScriptSprite(pet) {
    const run = pet.run, rng = run.rng;
    const [L, T, R, B] = run.playpen;
    const x = cRem(rng.rand() >> 2, R - L - 100) + L + 50;   // GetHaulToPoint 0x0051D380
    const y = cRem(rng.rand() >> 2, B - T - 100) + T + 50;
    this.haul = [x, y];
    if (this.loaded !== null) libraryDraws(run, this.loaded);
    let seed = this.firstSeed(run);
    if (seed === 0) seed = Math.max(rng.rand(), 1);            // ReallyLoadLinezFile 0x0044B19E
    if (seed !== this.coat) throw new Error(`the drawer's LNZ seed ${this.coat} is not ${seed}`);
    this.seed = seed;
    randomize(run);                                            // LinezCache::SetupCache -> Randomize
    if (this.loaded === null || this.petz2) clothesHooks.dressLnz?.(pet);   // Clothing::Clothing 0x00404FA0 (its LNZ's)
    else if (clothesHooks.dressSaved) clothesHooks.dressSaved(pet, this.loaded.lnz.clothing_specs);   // LnzInfo::LoadClothes 0x00543C80
  }

  afterLoadScripts(pet) {
    const run = pet.run;
    const pi = this.pi;
    let plus = null;
    if (this.loaded !== null) {
      petzinfoFromSaved(pi, this.loaded);
      if (!this.unfound()) return;
      pi.vet = { records: [], biorhythms: [] };                // [ORIG-BUG OB-459]: as a new pet, on the PetzInfo it has
      pi.f5BB94 = 0;
      if (run.session.shl.f274 !== 0) plus = this.noAttitudes(run.rng);
    }
    const L = pet.xb.L;
    initNewPetSprite(run.rng, pi, this.breed, pet.species !== 1, this.femalePct, [L.forceToFemale, L.forceToMale], plus);
    const now = timeNow(run);
    pi.f30 = pi.f34 = pi.f3C = now;
    pi.f38 = pi.f40 = pi.f44 = pi.f48 = 0;
    pi.f4C = this.seed;                                        // LoadPetzInfo: Linez::GetRandSeed
  }

  // A Petz II pet being fixed up whose LoadInfo has an id below 100: AlpoSprite::FixSessionID 0x00521190 has given the
  // sprite another, so GetMyAdoptedPetIndex 0x0051B3B0 is -1
  unfound() { return this.petz2 && !!this.li && this.li.session_id < 100; }

  // GetRandomNewTrickForThisGesture's test in a playscene for such a pet: GetIsAdult 0x00556C80 (a draw from 12 to 29), and for an
  // adult the attitudes, which it has not: the original crashes (0x004CD918).  PORT: no, from then on
  noAttitudes(rng) {
    const age = this.loaded.pod.biorhythms[8];
    let dead = age >= 30;
    return () => {
      if (!dead && age >= 12) dead = !((rng.rand() >> 2) % 100 < Math.trunc((age - 12) * 5.555555555555555));
      return false;
    };
  }

  // the looks part's {classid, seed, adult Linez} for a session's pet of a breed (PORT: null outside a session or for a pet of its own LNZ)
  looksLinez(run, breed) {
    const ob = run.session ?? null;
    if (ob === null || !ob.geneticsLib || this.fur !== false) return null;
    const rel = breedLooksLnz(breed);
    const d = ob.downloads.petz.find((x) => x.module === breed) ?? null;
    if (rel === null || d === null) return null;
    const lb = ob.geneticsLib;
    return { classid: d.id, seed: this.seed, L: lb.load(rel, this.seed), pal: lb.pal };
  }

  initPersonality(b, breed) {
    if (this.loaded !== null) {
      b.personality = this.petz2 ? this.newPersonality(b, breed) : personalityFromSaved(this.loaded);
      b.PORT_SAVED_BIO = Object.fromEntries(this.loaded.pod.biorhythms.map((v, i) => [i, v]));
      // out before in this session: the very same PetzInfo (Sprite_Case::LoadPetz 0x0055EC8B), so the same XBrains;
      // InitBrain 0x00430F60 leaves their +8, +0x24 and +0x28
      b.PORT_SAVED_BRAINS = this.loaded.brains ?? null;
      b.PORT_MINUTES_SINCE_SAVE = (timeNow(b.pet.run) - this.loaded.pod.time_saved) / 60;
      if (this.unfound() || this.loaded.pod.flag_04) b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES;   // PetzInfo+4, loadAdoptedPets' on a new day: rolled again (0x0051ADFC)
      return;
    }
    b.personality = this.newPersonality(b, breed);
    b.PORT_SAVED_BIO = {};                                     // nothing streamed in: the ctor's values
    b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES;            // PORT: the port's clock starts at 0
  }

  // Genome::Genome, PetSprite::CreateGenome 0x0053AE50 and the two lots of attitudes
  newPersonality(b, breed) {
    const run = b.pet.run;
    let fur = this.fur;
    if (fur === false) fur = breedFur(breed);
    else if (fur === 'lnz') fur = lnzFur(b.pet.xb.L);
    // GetIsDogz or GetIsCatz (0x0053BD4F), else no looks part: the Bunny and the Pig have none
    const own = b.pet.isCatz || b.pet.isDogz;
    return makePersonality(breed, b.adjSpecies === 1, null, own ? fur : null, run.rng,
      this.raw && own ? () => randomize(run) : null, own ? this.looksLinez(run, breed) : null);
  }

  finish(b) {
    b.f3ED9 = this.f3ED9;
    b.f4908 = this.haul;
    const pi = this.pi;
    const now = timeNow(b.pet.run);
    if (this.petz2) pi.saved = { ...pi.saved, comment: { text: new Uint8Array(0), i0c: now }, lnz: { ...pi.saved.lnz, u5a75c: this.seed } };   // (LoadAV2Pet makes no CommentInfo)
    if (this.loaded === null) pi.commentTime = now;            // CommentInfo::CommentInfo 0x00532BE0, +0xC
    pi.f5BBC4 = pi.f5BBC0 = now;                               // InitPetSprite 0x0054DD7A / 0x0054DD89: loaded or not
    b.petzinfo = pi;
    b.newpet = this;
    pi.f5BBF0 = computeMatchmakerId(b);                        // 0x0054DDBE
  }
}

// ------------------------------------------------------------------------------------------------
// live pet <-> PetzInfo (petfile.js's object)

export const POD_ATTR = {
  flag_04: 'f4', f08: 'f8', f0c: 'fC', f10: 'f10', f14: 'f14', f18: 'f18', neglect_limit: 'f1C',
  f24: 'f24', runaway_limit: 'f28', flag_2c: 'f2C', time_30: 'f30', time_34: 'f34', time_38: 'f38',
  time_3c: 'f3C', time_40: 'f40', time_44: 'f44', time_saved: 'f48', f4c: 'f4C',
};

const alleleOut = (a, dv = false) => {
  const d = { value: a.value, spread: a.spread, bool: a.kind ? 1 : 0, weight: a.weight, b10: a.b10, b11: a.b11 };
  if (dv) { d.offset = a.offset; d.rate = a.rate; }
  return d;
};
const alleleIn = (d, dv = false) => {
  if (dv) {
    const a = new DataValue(d.value, d.spread, !!d.bool, d.weight, d.b10, d.b11);
    a.offset = d.offset; a.rate = d.rate;
    return a;
  }
  return new Allele(d.value, d.spread, d.weight, d.b10, d.b11, !!d.bool);
};

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));

// PORT: 16 bytes for a sprite ident with no GUID: four FNV-1a 32-bit hashes (salt 0..3)
export function identHash(ident) {
  const src = new TextEncoder().encode(ident);
  const out = new Uint8Array(16);
  const dv = new DataView(out.buffer);
  for (let salt = 0; salt < 4; salt++) {
    let h = 0x811C9DC5;
    for (const c of [salt, ...src]) h = Math.imul(h ^ c, 0x01000193) >>> 0;
    dv.setUint32(4 * salt, h, true);
  }
  return out;
}

// PORT: the AssociationMatrix sprite key -> [GUID, class word]
export function identKey(ident) {
  const k = ident.lastIndexOf('|');
  const g = ident.slice(0, k), c = ident.slice(k + 1);
  if (!/^-?\d+$/.test(c)) return [identHash(ident), 0xFFFE];
  const cls = Number(c) & 0xFFFF;
  if (g === '0') return [new Uint8Array(16), cls];
  if (g.startsWith('X:') && g.length === 34) return [unhex(g.slice(2)), cls];
  return [identHash(ident), 0xFFFE];
}

// the AssociationMatrix sprite key of a pet with that GUID (+0x39B8) and class word (+0x3696)
export const petIdent = (guid, cls) => keyIdent(guid, cls & 0xFFFF);

export function keyIdent(guid, cls) {
  if (guid.every((x) => x === 0)) return `0|${cls === 0xFFFF ? -1 : cls}`;
  return `X:${hex(guid)}|${cls}`;
}

export function matrixOut(m) {
  return {
    sprite_keys: m.spriteKeys.map(([k, ix]) => { const [guid, cls] = identKey(k); return { indices: [...ix], guid, class: cls }; }),
    goal_keys: m.goalKeys.map(([w, ix]) => ({ indices: [...ix], goal: w & 0xFFFF })),
    values: [...m.values], timestamps: [...m.stamps], affinities: [...(m.affinities ?? [])],
  };
}

export function matrixIn(d) {
  const m = new AssociationMatrix();
  m.spriteKeys = d.sprite_keys.map((k) => [keyIdent(k.guid, k.class), [...k.indices]]);
  m.goalKeys = d.goal_keys.map((k) => [k.goal, [...k.indices]]);
  m.values = [...d.values];
  m.stamps = [...d.timestamps];
  m.affinities = [...d.affinities];
  return m;
}

export function personalityFromSaved(p) {
  const g = new Genome();
  g.a = p.genome.a.map((c) => c.map((x) => alleleIn(x)));
  g.b = p.genome.b.map((c) => c.map((x) => alleleIn(x)));
  const pers = new Personality(g, p.sprite_attitudes.map((x) => alleleIn(x, true)),
    p.goal_attitudes.map((x) => alleleIn(x, true)), 0, true);
  pers.matrix = matrixIn(p.associations);
  return pers;
}

export function petzinfoFromSaved(pi, p) {
  const pod = p.pod;
  for (const [k, a] of Object.entries(POD_ATTR)) pi[a] = pod[k];
  pi.f20 = pod.f20 ?? 0;                               // (not in the file: the ctor's 0; a Petz II file has it)
  const dv = new DataView(pod.block_50.buffer, pod.block_50.byteOffset, pod.block_50.byteLength);
  pi.tricks = Array.from({ length: N_TRICKS }, (_, k) => Array.from({ length: 5 }, (__, j) => dv.getInt32(20 * k + 4 * j, true)));
  pi.f9BC = pod.u9bc;
  pi.f5BBA0 = p.female; pi.f5BBA1 = p.neutered; pi.f5BBA2 = p.dependent;
  pi.f5BBBC = p.i5bbbc; pi.f5BBC0 = p.time_5bbc0; pi.f5BBC4 = p.time_5bbc4; pi.f5BBC8 = p.b5bbc8;
  pi.f5BBF0 = p.i5bbf0;
  pi.lovers = p.records_5bbcc.map(([guid, time]) => ({ guid, time }));
  const q = p.pregnancy;
  if (q !== null) {
    const z = new Genome();
    z.a = q.genome.a.map((c) => c.map((x) => alleleIn(x)));
    z.b = q.genome.b.map((c) => c.map((x) => alleleIn(x)));
    pi.f5BB8C = z; pi.f5BB9C = q.lnz; pi.f5BB90 = q.ancestry;
    pi.f5BB94 = q.conceived; pi.f5BB98 = q.offspring_female;
    pi.loadedZygote = z;
  }
  pi.f5BC00 = p.dependent_pet ?? null;
  pi.vet = vetCopy(p.vet);
  pi.saved = p;
}

const vetCopy = (v) => ({ records: v.records.map((r) => ({ ...r, times: [...r.times], values: [...r.values] })),
  biorhythms: v.biorhythms.map((x) => ({ ...x, values: [...x.values] })) });

const VET_KEEPS = 0x1E;          // VeterinaryInfo+4
const MAX_BIORHYTHM_CHECKS = 10;

// VeterinaryHistory::Record 0x0056A970: the tag's VeterinaryInfo gets time(NULL) and
// the value, the oldest of 0x1E going first; nothing within n seconds of the tag's last one
export function vetRecord(b, code, value, n) {
  const vet = b.petzinfo.vet ?? null;
  if (vet === null) return;                              // a test's stand-in
  const now = b.timeNow();
  const tag = Uint8Array.from([3, 2, 1, 0], (i) => code.charCodeAt(i));
  let r = vet.records.find((x) => x.tag.every((c, i) => c === tag[i]));
  if (!r) {
    r = { tag, u4: VET_KEEPS, times: [], values: [] };
    vet.records.push(r);
  } else if (r.times.length && now - r.times[r.times.length - 1] <= n) return;
  if (r.values.length === r.u4) { r.values.shift(); r.times.shift(); }
  r.values.push(value);
  r.times.push(now);
}

// VeterinaryHistory::RecordBiorhythms 0x0056AB20: once a day (localtime's tm_yday) the 9 biorhythms, the last 10 kept
export function recordBiorhythms(b, now, yday) {
  const v = b.petzinfo.vet.biorhythms;
  if (v.length && yday(v[v.length - 1].time) === yday(now)) return;
  if (v.length === MAX_BIORHYTHM_CHECKS) v.shift();
  v.push({ values: b.bio.map((x) => x.val), time: now });
}

// petmodule.js sets petzinfoOf (its petzinfo_of: a live pet's PetzInfo with the adoption's names)
export const dependentHooks = { petzinfoOf: null };

// PetzInfo::StreamOut's 'r' block: the carried baby's PetzInfo (+0x5BC00) as it is now
export function dependentOut(pi) {
  const dep = pi.f5BC00 ?? null;
  if (dep === null) return null;
  if (dep.petzinfo !== undefined) {
    const b = dep.brain ?? null;
    if (b !== null && !b.freed && dependentHooks.petzinfoOf) {
      const p = dependentHooks.petzinfoOf(b);
      if (dep.petzinfo !== null) p.pod = { ...p.pod, colors: dep.petzinfo.pod.colors };   // (+0x9C0 as its last SavePetzInfo left it)
      return p;
    }
    return dep.petzinfo;
  }
  return dep;
}

// PetzInfo::StreamOut's pregnancy block from the live fields
export function pregnancyOut(pi, sv) {
  const z = pi.f5BB8C;
  if (!z) return null;
  const q = sv.pregnancy;
  if (q && z === pi.loadedZygote) return { ...q, conceived: pi.f5BB94, offspring_female: pi.f5BB98 };
  const lnz = pi.f5BB9C && pi.f5BB9C.linez_1e274 !== undefined ? pi.f5BB9C
    : { ...sv.lnz, u5a75c: pi.f5BB9C?.u5a75c ?? 0 };
  return {
    genome: { a: z.a.map((c) => c.map((x) => alleleOut(x))), b: z.b.map((c) => c.map((x) => alleleOut(x))) },
    lnz, ancestry: pi.f5BB90, conceived: pi.f5BB94, offspring_female: pi.f5BB98,
  };
}

// The parts of a PetzInfo the port does not model, as a new pet has them (the LNZ texts: ownTexts; PORT)
export function defaultSaved(b = null) {
  return {
    thumb_ptr: 0,
    lnz: { linez_1e274: new Uint8Array(0), linez_3c4e8: new Uint8Array(0), u5a75c: b?.petzinfo?.f4C ?? 0,
      clothing_specs: new Uint8Array(0xD04), clothing_list: [] },
    colors: { b0: 0, b1: 0, u4: 0, bytes_008: new Uint8Array(0x200), words_208: new Array(0xF).fill(0),
      words_244: new Array(0x200).fill(0) },
    vet: { records: [], biorhythms: [] },
    pregnancy: null,
    ancestry: newAncestry(b),
    text: new Uint8Array(0), comment: { text: new Uint8Array(0), i0c: b?.petzinfo?.commentTime ?? 0 }, comments: [], dependent_pet: null,
    records_5bbcc: [], records_5bbd8: [], records_5bbe4: [],
  };
}

// LnzInfo::StreamOut 0x005439C0 of a pet made from its breed's LNZ: a purebred's file has its own LNZ too
function ownTexts(pd) {
  if (!pd.ownLnz) {
    pd.loadGrowth?.();
    const text = (L) => Uint8Array.from(streamOut(fromLnz(L)), (c) => c.charCodeAt(0));
    pd.ownLnz = { linez_1e274: text(pd.adult), linez_3c4e8: text(pd.child), own: true };
  }
  return pd.ownLnz;
}

// The live pet b -> petfile.js's PetzInfo object
export function toPetzinfo(b) {
  const pi = b.petzinfo;
  const sv = pi.saved ?? defaultSaved(b);
  const pod = { magic: sv.pod ? sv.pod.magic : new TextEncoder().encode('p.f.magicpetzIII\0') };
  for (const [k, a] of Object.entries(POD_ATTR)) pod[k] = pi[a];
  const blk = new Uint8Array(20 * N_TRICKS);
  const dv = new DataView(blk.buffer);
  pi.tricks.forEach((r, k) => r.forEach((v, j) => dv.setInt32(20 * k + 4 * j, v, true)));
  pod.block_50 = blk;
  pod.biorhythms = b.bio.map((x) => x.val);
  pod.u9bc = pi.f9BC;
  pod.colors = sv.pod ? sv.pod.colors : sv.colors;
  const pers = b.personality, g = pers.genome;
  const pd = b.pet?.drawer ?? null;
  const texts = pd !== null && !sv.lnz.linez_1e274.length ? { ...sv.lnz, ...ownTexts(pd) } : sv.lnz;
  const cl = pd?.L?.clothing ?? null;       // Clothing::SaveClothingSpec 0x00405780 (a stub has no pet)
  const lnz = cl ? { ...texts, clothing_specs: clothesHooks.specsOf(cl) } : texts;
  return {
    pod, thumb_ptr: 0, lnz, female: pi.f5BBA0, neutered: pi.f5BBA1, dependent: pi.f5BBA2,
    vet: vetCopy(pi.vet),
    genome: { a: g.a.map((c) => c.map((x) => alleleOut(x))), b: g.b.map((c) => c.map((x) => alleleOut(x))) },
    pregnancy: pregnancyOut(pi, sv),
    sprite_attitudes: pers.spriteDesc.map((x) => alleleOut(x, true)),
    goal_attitudes: pers.goalDesc.map((x) => alleleOut(x, true)),
    associations: matrixOut(pers.matrix),
    i5bbf0: pi.f5BBF0, ancestry: sv.ancestry, text: sv.text, comment: sv.comment, comments: sv.comments,
    dependent_pet: dependentOut(pi),
    i5bbbc: pi.f5BBBC, time_5bbc0: pi.f5BBC0, time_5bbc4: pi.f5BBC4, b5bbc8: pi.f5BBC8,
    records_5bbcc: sv.records_5bbcc, records_5bbd8: sv.records_5bbd8, records_5bbe4: sv.records_5bbe4,
    ...(b.bio.some((x) => x.phase === undefined) ? {} : { brains: b.bio.map((x) => [x.prev, x.next, x.phase]) }),   // (not in the file)
  };
}
