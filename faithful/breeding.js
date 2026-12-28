// Breeding: draw for draw.
//
//   Genome::GetGamete 0x005393E0, Genome::Genome(gamete, gamete) 0x00538A10,
//   PetSprite::Mate 0x0051C1D0, PetSprite::IsOffspringDue 0x0051BB60

import { Allele, Genome } from './personality.js';
import { lnzMate, GeneticsError } from './genetics.js';
import { randomize, identHash, vetRecord } from './petinit.js';

// petmodule.js sets savePetToDisk (no import of it here: the modules' order)
export const breedingHooks = { savePetToDisk: null };

export const DAYS_TO_TERM = 2;
const SECONDS_PER_DAY = 86400;

const draw100 = (rng) => (rng.rand() >> 2) % 100;
const rand2 = (rng, lo, hi) => (hi - lo <= 0 ? lo : lo + (rng.rand() >> 2) % (hi - lo + 1));

// Sprite- / Behavior- / LooksChromosome::Clone: fresh Allele()s, each Allele::operator= the source's
function clone(ch) {
  return ch.map((a) => { const n = new Allele(); n.assign(a); return n; });
}

// Genome::GetGamete 0x005393E0: per chromosome a draw100 < 50 (the set cloned) and a
// rand2(0, n) crossover point; six draws
export function getGamete(rng, g) {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const pick = draw100(rng) < 0x32;
    const src = pick ? g.a[k] : g.b[k];
    const oth = pick ? g.b[k] : g.a[k];
    const c = clone(src);
    const x = rand2(rng, 0, c.length);
    for (let i = x; i < c.length; i++) c[i].assign(oth[i]);
    out.push(c);
  }
  return out;
}

// Genome::Genome(gamete, gamete) 0x00538A10: A = the first (the mother's), B = the second
export function zygote(motherGamete, fatherGamete) {
  const z = new Genome();
  z.a = motherGamete.map(clone);
  z.b = fatherGamete.map(clone);
  return z;
}

// PetSprite::Mate's genetics: the father's gamete first, then the mother's
export function makeZygote(rng, fatherGenome, motherGenome) {
  const fg = getGamete(rng, fatherGenome);
  const mg = getGamete(rng, motherGenome);
  return zygote(mg, fg);
}

// PetSprite::Mate 0x0051C1D0's checks -> [mother, father] or null
export function canMate(p1, p2) {
  if (p1.getAdjValue(1) !== p2.getAdjValue(1)) return null;
  if (![p1, p2].every((p) => p.getIsDogz() || p.getIsCatz())) return null;      // (Bunny and Pig are neither)
  const i1 = p1.petzinfo, i2 = p2.petzinfo;
  if ((i1.f5BBA0 ?? 0) === (i2.f5BBA0 ?? 0)) return null;
  if (i1.f5BBA1 || i2.f5BBA1) return null;
  if (p1.getPetBiorhythm2(8) < 0x1E || p2.getPetBiorhythm2(8) < 0x1E) return null;
  const [mother, father] = i1.f5BBA0 ? [p1, p2] : [p2, p1];
  if (mother.petzinfo.f5BB8C) return null;
  if ((mother.f4904 ?? -1) !== -1) return null;
  return [mother, father];
}

// PetSprite::Mate 0x0051C1D0 (static): 12 genetics draws, percentChance(50) on the mother,
// LnzInfo::Mate's first draw (PORT: the rest of LnzInfo::Mate)
export function mate(p1, p2, now = null) {
  const mf = canMate(p1, p2);
  if (mf === null) return false;
  const [mother, father] = mf;
  const rng = mother.rng;
  const z = makeZygote(rng, father.personality.genome, mother.personality.genome);
  const pi = mother.petzinfo;
  pi.f5BB8C = z;
  pi.f5BB98 = mother.percentChance(0x32) ? 1 : 0;
  const ob = mother.pet.run.session ?? null;
  // time(NULL) 0x0051C3F4: the session's clock, as IsOffspringDue's
  pi.f5BB94 = Math.trunc(now ?? (ob !== null ? ob.timeNow() : Date.now() / 1000));
  const u = (rng.rand() >> 2) + 1;                       // LnzInfo::Mate's first draw (+0x5A75C)
  const ma = ancestryOf(mother), fa = ancestryOf(father);
  const purebred = !!(ma.flags & 1) && !!(fa.flags & 1) && bytesEq(ma.breed, fa.breed);
  const li = lnzMateOf(mother, z, u);
  let breed = null;
  if (li !== null) {
    breed = Uint8Array.from(li.breed, (c) => c.charCodeAt(0) & 0xFF);
    delete li.breed;
    delete li.module;
  }
  pi.f5BB9C = li ?? { u5a75c: u };
  pi.f5BB90 = offspringAncestry(ma, fa, pi.f5BB98, purebred, breed);
  if (ob !== null) pi.f5BB90.guid = identHash(`born:${ob.timeNow()}:${ob.tick}:${mother.petId}`);   // PORT: XGUID_Create 0x0051C4B5
  for (const p of [father, mother]) vetRecord(p, 'MATE', 1, 0x3C);
  if (ob !== null) breedingHooks.savePetToDisk?.(ob, mother);
  if (ob !== null) ob.reg.set('Number Conceptions', ++ob.shl.f20);   // GetFreeLoveMode reads it
  ob?.expecting?.(mother);                               // PORT: the page loads the litter's kit (born.js litterKit)
  mother.ev('conception');
  return true;
}

// the rest of LnzInfo::Mate in a session (genetics.js lnzMate)
function lnzMateOf(mother, z, u) {
  const run = mother.pet.run;
  const ob = run.session ?? null;
  if (ob === null || !ob.geneticsLib) return null;
  let r;
  try {
    r = lnzMate(mother.rng, z.a[2], z.b[2], u, ob.downloads.petz, ob.geneticsLib, () => randomize(run));
  } catch (ex) {
    if (!(ex instanceof GeneticsError)) throw ex;
    mother.ev('error', 4, 'LnzInfo::Mate', ex.message);
    return null;
  }
  delete r.phenotype;
  return r;
}

const bytesEq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xFF);

// the pet's AncestryInfo
export function ancestryOf(p) {
  const sv = p.petzinfo.saved ?? null;
  const anc = sv !== null && sv.ancestry ? sv.ancestry : newAncestry(p);
  if ((p.ancestryName ?? null) === null) return anc;
  // SetName alone (DoGrowingUpDialog 0x00480CEB): the adopter and the time stay
  return { ...anc, name: enc(p.ancestryName), adopter: p.ancestryAdopter === undefined ? anc.adopter : enc(p.ancestryAdopter ?? ''),
    i18: p.ancestryTime ?? anc.i18 };
}

// InitPetSprite 0x0054CF90's AncestryInfo for a pet without one
export function newAncestry(b = null) {
  const li = b?.loadinfo ?? {};
  const str = (s = new Uint8Array(0)) => (s.indexOf(0) < 0 ? s : s.slice(0, s.indexOf(0)));
  return { guid: li.guid ?? new Uint8Array(16), name: str(li.name), breed: str(li.breed),
    adopter: new Uint8Array(0), i18: 0, i14: 0, i2c: 1, flags: 1 | (b?.petzinfo?.f5BBA0 ? 2 : 0), parent0: null, parent1: null };
}

// PetSprite::Mate's AncestryInfo for the offspring
export function offspringAncestry(ma, fa, female, purebred, breed = null) {
  return { guid: new Uint8Array(16), name: new Uint8Array(0), breed: breed ?? ma.breed, adopter: new Uint8Array(0),
    i18: 0, i14: 0, i2c: Math.max(ma.i2c, fa.i2c) + 1, flags: (purebred ? 1 : 0) | (female ? 2 : 0),
    parent0: structuredClone(ma), parent1: structuredClone(fa) };
}

// PetSprite::IsOffspringDue 0x0051BB60
export function isOffspringDue(pi, now = null) {
  const t = now ?? Date.now() / 1000;
  return Math.trunc((t - (pi.f5BB94 ?? 0)) / SECONDS_PER_DAY) >= DAYS_TO_TERM;
}

// ------------------------------------------------------------------------------------------------
// unit check

export function testGenome(tag) {
  const g = new Genome();
  for (const [s, gs] of [[0, g.a], [1, g.b]]) {
    gs.forEach((ch, k) => ch.forEach((a, i) => {
      if (a.kind) a.value = (1 << ((i + s + tag) % 5)) | 1;
      else { a.value = tag * 1000 + s * 100 + k * 10 + i; a.spread = (i + tag) % 7; }
      a.weight = 50 + (i * 3 + s + tag) % 50;
      a.b10 = 1 + (i + k + s) % 2;
    }));
  }
  return g;
}

export const genomeSummary = (g) => [...g.a, ...g.b].map((ch) => ch.map((a) =>
  [a.value, a.spread, a.weight, a.b10, a.b11, a.kind ? 1 : 0]));

export function unit(Rand, seeds = [1, 2, 3]) {
  return seeds.map((seed) => {
    const rng = new Rand(seed);
    const z = makeZygote(rng, testGenome(1), testGenome(2));
    return { seed, zygote: genomeSummary(z), next: rng.rand() };
  });
}
