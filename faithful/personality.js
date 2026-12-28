// The pet's genome and personality: Allele / DataValue, the Genome a new pet is given (PetSprite::ConstructGenome
// 0x0053AEA0, its looks part, and every breed DLL's override: breedgenome.js), the
// SpriteDescriptor / GoalDescriptor attitudes (Allele::Combine 0x00539DF0), the AssociationMatrix
// and the Personality readers the brain calls. Every rand() draw is made in the original's order on
// the genome's own stream (PORT: seeded with the scene stream's state when the Brain is made; the
// original builds the genome at adoption).
import { DataValue as GFDataValue, Relationship } from './goalfilters.js';
import { EMPTY_SPRITE, NULL, regList } from './goalmanager.js';
import { BREED_GENOME } from './breedgenome.js';
import { BREED_INIT } from './breedinit.js';
import { buildLooks } from './genetics.js';
import { petIdent } from './petinit.js';
import { ALL_CLASS_IDS, classId, MOUSE_ID, OWN, sceneClassId, UTIL_ID } from './classids.js';
import * as SS from './spritesearch.js';

export const MID_DATA_VALUE = 50;          // Allele::cMidDataValueValue 0x0059D9E4
export const N_SPRITE = 41;
export const N_BEHAVIOR = 22;
export const N_LOOKS = 25;
const SPRITE_DESC_ADJ = 37;                // SpriteDescriptor(sprite) 0x004CFF00 fills 0..36 only

const cDiv = (a, b) => Math.trunc(a / b) + 0;
const draw100 = (rng) => (rng.rand() >> 2) % 100;
// AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC)
const percentChance = (rng, n) => draw100(rng) < n;
// rand2 0x0046C0E0: no draw when hi <= lo
const rand2 = (rng, lo, hi) => (hi - lo <= 0 ? lo : lo + (rng.rand() >> 2) % (hi - lo + 1));
const pickFrom4 = (rng, ...a) => a[(rng.rand() >> 2) & 3];       // PickFrom4 0x0046BF80
const pickFrom6 = (rng, ...a) => a[(rng.rand() >> 2) % 6];       // PickFrom6 0x0046C020

// MSVCRT rand(): the genome's own stream (PORT)
export class GenomeRand {
  constructor(seed = 1) { this.s = seed >>> 0; this.draws = 0; }
  rand() {
    this.s = (Math.imul(this.s, 214013) + 2531011) >>> 0;
    this.draws++;
    return (this.s >>> 16) & 0x7fff;
  }
}

// The holdrand of a scene stream, without drawing
export const rngState = (rng) => ((rng.s ?? rng.seed ?? 1) >>> 0);

// ------------------------------------------------------------------------------------------------
// Allele (vtable 0x0059DA24). Allele() 0x00539B90 = (-1, 0, 100, 1, 0, numeric)
export class Allele {
  constructor(value = -1, spread = 0, weight = 100, b10 = 1, b11 = 0, kind = false) {
    this.value = value; this.spread = spread; this.weight = weight;
    this.b10 = b10; this.b11 = b11; this.kind = kind;
  }
  // Allele(int, int, int, u8, u8) 0x00539BE0
  static numeric(value, spread, weight, b10, b11 = 0) { return new Allele(value, spread, weight, b10, b11, false); }
  // Allele(bool, int weight, u8) 0x00539C20
  static boolean(kind, weight, b10) { return new Allele(-1, 0, weight, b10, 0, !!kind); }
  // Allele(Allele const &) 0x00539C60
  copy() {
    const a = new Allele(this.value, this.kind ? 0 : this.spread, this.weight, this.b10, this.b11, this.kind);
    return a;
  }
  // Allele::operator= 0x00539D40: everything but +8 for the bool kind
  assign(o) {
    this.kind = o.kind; this.value = o.value;
    if (!o.kind) this.spread = o.spread;
    this.weight = o.weight; this.b10 = o.b10; this.b11 = o.b11;
  }
  center() { return this.value; }                                   // Allele::Center 0x005388D0
  dontCare() { return this.value === -1; }                          // 0x00539CB0
  // Allele::AddState 0x00539CD0
  addState(n) { if (this.value === -1) this.value = 0; this.value |= 1 << n; }
  hasState(n) { return this.value === -1 || (this.value & (1 << n)) !== 0; }   // 0x00539CF0
  // Allele::PickState 0x00539D20 (no draw; 0 loops forever in the original)
  pickState() {
    const v = this.value;
    if (v === -1) return -1;
    if (v === 0) throw new Error('Allele::PickState on 0: the original loops forever');
    let n = 0;
    while (!((v >> n) & 1)) n++;
    return n;
  }
  // Allele::GetAdjustedWeight 0x0053A040
  adjustedWeight(x) {
    const w = this.weight;
    if (w === 0) return 0;
    const t = cDiv(w * x, 100);
    return this.b10 === 2 ? w - t : t;
  }
}

// DataValue (vtable 0x0059DA3C): goalfilters' DataValue (Center / Overlap) with the Allele fields
export class DataValue extends GFDataValue {
  constructor(value = -1, spread = 0, kind = false, weight = 100, b10 = 1, b11 = 0) {
    super(value, spread, kind);
    this.weight = weight; this.b10 = b10; this.b11 = b11; this.rate = 0x3C;
  }
}
for (const k of ['assign', 'dontCare', 'addState', 'hasState', 'pickState', 'adjustedWeight']) {
  DataValue.prototype[k] = Allele.prototype[k];
}

// Allele::Combine 0x00539DF0
export function combine(rng, a, b) {
  const r = new DataValue(-1, 0, a.kind);
  if (a.kind) {
    if (a.value === -1) r.value = b.value;
    else if (b.value === -1) r.value = a.value;
    else r.value = a.value | b.value;
  } else if (a.value === -1) {
    r.value = b.center(); r.spread = b.spread;
  } else if (b.value === -1) {
    r.value = a.center(); r.spread = a.spread;
  } else if (a.b11) {
    r.value = -1; r.spread = 0;
  } else {
    const ca = a.center();
    const cb = b.center();
    if (draw100(rng) < 50) r.value = draw100(rng) < 50 ? ca : cb;
    else if (draw100(rng) < 25) r.value = cb >= ca ? rand2(rng, ca, cb) : rand2(rng, cb, ca);
    else r.value = cDiv(ca + cb, 2);
    r.spread = cDiv(a.spread + b.spread, 2);
  }
  r.weight = cDiv(a.weight + b.weight, 2);
  r.b10 = draw100(rng) < 50 ? a.b10 : b.b10;
  r.b11 = 0;
  return r;
}

// ------------------------------------------------------------------------------------------------
// Genome::Genome 0x00538570: a = set +0, b = set +0xC; each [sprite, behaviour, looks]
export class Genome {
  constructor() {
    const set = () => [Genome.sprite(), Array.from({ length: N_BEHAVIOR }, () => new Allele()),
      Array.from({ length: N_LOOKS }, () => new Allele())];
    this.a = set(); this.b = set();
  }
  // SpriteChromosome 0x0053A5A0: 0..7 and 37..39 Allele(bool true, 100, 1), the rest Allele()
  static sprite() {
    const s = Array.from({ length: N_SPRITE }, () => new Allele());
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 37, 38, 39]) s[i] = Allele.boolean(true, 100, 1);
    return s;
  }
  setBoth(chrom, i, allele) { this.a[chrom][i].assign(allele); this.b[chrom][i].assign(allele); }
  // Genome::CreateSpriteAttitudes 0x00538E80 / CreateBehaviorAttitudes 0x00538F20
  createSpriteAttitudes(rng) {
    return Array.from({ length: N_SPRITE }, (_, i) => combine(rng, this.a[0][i], this.b[0][i]));
  }
  createBehaviorAttitudes(rng) {
    return Array.from({ length: N_BEHAVIOR }, (_, i) => combine(rng, this.a[1][i], this.b[1][i]));
  }
}

// EZSetGene*Trait's value switch (jump tables 0x0051E38C / 0x0051E4BC)
function ezLevel(rng, level) {
  switch (level) {
    case 1: return rand2(rng, 0, 20);
    case 2: return rand2(rng, 30, 70);
    case 3: return rand2(rng, 80, 100);
    case 4: return 50;
    case 5: return 100;
    case 6: return rand2(rng, 0, 100);
    default: return 0;
  }
}

// EZSetGeneGoalTrait 0x0051E280 (vslot 0x96C, chrom 1) / EZSetGeneSpriteTrait 0x0051E3B0 (0x970, chrom 0)
function ezSet(rng, g, chrom, i, level) {
  const v = ezLevel(rng, level);
  const b10 = chrom === 1 ? 0 : 1;
  g.a[chrom][i].assign(Allele.numeric(v, rand2(rng, 0, 50), 100, b10, 0));
  g.b[chrom][i].assign(Allele.numeric(v, rand2(rng, 0, 50), 100, b10, 0));
}
const ezg = (rng, g, i, level) => ezSet(rng, g, 1, i, level);
const ezs = (rng, g, i, level) => ezSet(rng, g, 0, i, level);

// PetSprite::ConstructGenome 0x0053AEA0 (vslot 0x480); dog = GetAdjValue(1); fur: the looks part's
// looks: {classid, seed, L, pal} -> the looks chromosome built (genetics.js buildLooks)
export function constructGenome(rng, g, dog, fur = null, reseed = null, looks = null) {
  const cat = !dog;
  const pc = (n) => percentChance(rng, n);
  for (const i of [8, 9, 10, 12, 14, 21, 22]) g.setBoth(0, i, Allele.numeric(50, 0, 0, 1, 0));
  ezs(rng, g, 0xB, 5);
  ezs(rng, g, 0xD, 5);
  ezs(rng, g, 0xF, pc(50) ? 0 : 5);
  ezs(rng, g, 0x10, 0);
  ezs(rng, g, 0x11, 6);
  for (const s of [g.a, g.b]) {
    const sp = rand2(rng, 0, 25);
    const v = pc(90) ? 0 : 100;
    s[0][18].assign(Allele.numeric(v, sp, 100, 0, 0));
  }
  if (pc(90)) {
    for (const s of [g.a, g.b]) {
      const v = dog ? rand2(rng, 50, 100) : rand2(rng, 0, 25);
      s[0][19].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0));
    }
  } else {
    for (const s of [g.a, g.b]) {
      const v = dog ? rand2(rng, 0, 25) : rand2(rng, 75, 100);
      s[0][19].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0));
    }
  }
  if (pc(90)) {
    for (const s of [g.a, g.b]) {
      const v = dog ? rand2(rng, 50, 100) : 0;
      s[0][20].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0));
    }
  } else {
    for (const s of [g.a, g.b]) {
      const v = dog ? rand2(rng, 0, 25) : 0;
      s[0][20].assign(Allele.numeric(v, rand2(rng, 0, 25), 100, 1, 0));
    }
  }
  ezs(rng, g, 0x17, 5);
  ezs(rng, g, 0x18, cat ? 3 : 1);
  ezs(rng, g, 0x19, 5);
  ezs(rng, g, 0x1A, 5);
  ezs(rng, g, 0x1B, cat ? 3 : 1);
  ezs(rng, g, 0x1D, 0);
  ezs(rng, g, 0x1C, 2);
  ezs(rng, g, 0x1E, 0);
  ezs(rng, g, 0x1F, cat ? 3 : 1);
  ezs(rng, g, 0x20, pc(cat ? 90 : 20) ? 0 : 5);
  ezs(rng, g, 0x21, 5);
  ezs(rng, g, 0x22, 5);
  ezs(rng, g, 0x23, pc(50) ? 3 : 1);
  ezs(rng, g, 0x24, pc(cat ? 95 : 75) ? 5 : 0);
  const boolAllele = (v) => { const a = Allele.boolean(true, 100, 1); a.value = v; return a; };
  let s = pc(95) ? pickFrom4(rng, 4, 5, 2, 3) : pickFrom6(rng, 7, 9, 0, 1, 8, 11);
  g.setBoth(0, 6, boolAllele(1 << s));
  const cond = dog ? (pc(95) || pc(5)) : pc(5);
  s = cond ? pickFrom6(rng, 1, 1, 1, 1, 11, 7) : pickFrom6(rng, 0, 2, 2, 3, 7, 4);
  g.setBoth(0, 7, boolAllele(1 << s));
  let v;
  if (pc(15)) v = 1 << (pc(50) ? rand2(rng, 1, 7) : rand2(rng, 8, 24));
  else v = 1;
  g.setBoth(0, 37, boolAllele(v));
  if (pc(50)) {
    let r = rand2(rng, 1, 6);
    if (dog && r === 6) r = 0;
    v = 1 << r;
  } else v = 1;
  g.setBoth(0, 38, boolAllele(v));
  g.setBoth(0, 39, boolAllele(1));
  for (const st of [g.a, g.b]) st[0][40].assign(Allele.numeric(100, rand2(rng, 25, 75), 100, 1, 0));
  for (let i = 0; i < 7; i++) g.setBoth(1, i, Allele.numeric(50, 0, 100, 0, 0));
  ezg(rng, g, 7, 3);
  ezg(rng, g, 8, 3);
  ezg(rng, g, 9, cat ? 1 : 0);
  ezg(rng, g, 0xA, 2);
  ezg(rng, g, 0xB, 1);
  ezg(rng, g, 0xC, pc(15) ? 1 : 0);
  ezg(rng, g, 0xD, 0);
  ezg(rng, g, 0xE, 2);
  ezg(rng, g, 0xF, 2);
  if (dog) ezg(rng, g, 0x10, 5);
  else ezg(rng, g, 0x10, pc(10) ? 5 : 0);
  g.setBoth(1, 17, Allele.numeric(1, 0, 100, 0, 0));
  ezg(rng, g, 0x12, 5);
  ezg(rng, g, 0x13, 0);
  ezg(rng, g, 0x14, 2);
  ezg(rng, g, 0x15, 4);
  if (looks === null) { looksDraws(rng, fur, reseed); return; }
  if (reseed) reseed();
  buildLooks(g, looks.classid, looks.seed, looks.L, rng, looks.pal);
}

// ConstructGenome's looks part (0x0053BD4F): LnzInfo::LoadAdultSexLinez 0x00543A80's Linez, then
// XPhenotype::GetTraitValueFromLnz 0x004512B0 for traits 0xC..0x18; only the fur colour traits
// 0xE..0x11 draw: trait k without a base ball and a non-empty list of those with one -> one draw.
// fur: the 5 base balls (-1 none), null = no XFurInfo. PORT: without the Linez (a pet outside a
// session) the looks alleles are not built.
// A raw_ LNZ (Alley Cat, Poodle) is reloaded first, ending in Randomize: reseed() (petinit.js;
// null: the genome's own stream is not reseeded)
export function looksDraws(rng, fur, reseed = null) {
  if (reseed) reseed();
  if (fur === null || fur === undefined) return;
  const have = [0, 1, 2, 3, 4].filter((i) => fur[i] >= 0);
  for (let k = 0; k < 4; k++) if (fur[k] < 0 && have.length) rng.rand();
}

// The breed DLLs' overrides of vslot 0x480 (breedgenome.js, generated by
// py): run_ops
function runOps(rng, g, ops, env, dog, fur) {
  const ev = (x) => {
    if (typeof x === 'string') return env[x];
    if (Array.isArray(x)) return env[x[1]] ? ev(x[2]) : ev(x[3]);   // ['?', var, a, b]
    return x;
  };
  for (const op of ops) {
    switch (op[0]) {
      case 'base': constructGenome(rng, g, dog, fur, env['@reseed'] ?? null, env['@looks'] ?? null); break;
      case 'ezg': ezg(rng, g, ev(op[1]), ev(op[2])); break;
      case 'ezs': ezs(rng, g, ev(op[1]), ev(op[2])); break;
      case 'pc': env[op[1]] = percentChance(rng, ev(op[2])); break;
      case 'rand2': env[op[1]] = rand2(rng, ev(op[2]), ev(op[3])); break;
      case 'if': runOps(rng, g, env[op[1]] ? op[2] : op[3], env, dog, fur); break;
      case 'let': env[op[1]] = ev(op[2]); break;
      case 'bool': env[op[1]] = Allele.boolean(!!ev(op[2]), ev(op[3]), ev(op[4])); break;
      case 'num': env[op[1]] = Allele.numeric(ev(op[2]), ev(op[3]), ev(op[4]), ev(op[5]), ev(op[6])); break;
      case 'copy': env[op[1]] = [g.a, g.b][op[3]][op[2]][op[4]].copy(); break;
      case 'addstate': env[op[1]].addState(ev(op[2])); break;
      case 'assign': [g.a, g.b][op[2]][op[1]][op[3]].assign(env[op[4]]); break;
      default: throw new Error(`breed op ${JSON.stringify(op)}`);
    }
  }
}

export const breedFur = (breed) => BREED_GENOME[breed]?.looks.fur ?? null;

// A stream that counts its draws (the scene stream has no counter)
class Counted {
  constructor(rng) { this.rng = rng; this.draws = 0; }
  rand() { this.draws++; return this.rng.rand(); }
}

// GetIsDogz / GetIsCatz (0x0053BD4F, 0x0053BD5A): both false for a Bunny and a Pig, whose looks alleles stay
// as Allele() made them (-1)
export function hasLooks(breed) {
  const e = BREED_INIT[breed] ?? null;
  return e === null || (e.isCatz ?? true) || (e.isDogz ?? true);
}

// InitPetSprite's new-pet path on GenomeRand(seed), or on `rng` (the scene stream: petinit.js)
// with reseed() the raw_ LNZ's Randomize: the breed DLL's override (or, for an unknown breed, the
// base ConstructGenome); fur: the looks part's base balls (default: the breed's)
export function makePersonality(breed, dog, seed, fur = undefined, rng0 = null, reseed = null, looks = null) {
  const rng = rng0 === null ? new GenomeRand(seed) : new Counted(rng0);
  const g = new Genome();
  const e = BREED_GENOME[breed] ?? null;
  let f = fur === undefined ? (e ? e.looks.fur : null) : fur;
  if (!hasLooks(breed)) f = reseed = looks = null;
  if (e) runOps(rng, g, e.ops, { '@reseed': reseed, '@looks': looks }, dog, f); else constructGenome(rng, g, dog, f, reseed, looks);
  const sd = g.createSpriteAttitudes(rng);
  const gd = g.createBehaviorAttitudes(rng);
  return new Personality(g, sd, gd, rng.draws, e !== null);
}

// BehaviorDescriptor::Similarity 0x004CFA80
export function similarity(thisD, other) {
  let s = 0; let ws = 0; let n = 0;
  for (let i = 0; i < thisD.length; i++) {
    const t = thisD[i];
    if (t.weight === 0 || t.value === -1 || other[i].value === -1) continue;
    const o = t.overlap(other[i]);
    const aw = t.adjustedWeight(o);
    s += aw * o; ws += aw; n++;
  }
  return n > 0 && ws > 0 ? cDiv(s, ws) : MID_DATA_VALUE;
}

// SpriteDescriptor(XTSmartPtr) 0x004CFF00 over adj(i)
export function spriteDescriptor(adj) {
  const out = Array.from({ length: N_SPRITE }, () => new DataValue());
  for (let i = 0; i < SPRITE_DESC_ADJ; i++) {
    const a = adj(i);
    let d;
    if (i < 8) { d = new DataValue(-1, 0, true); if (a !== -1) d.addState(a); }
    else d = a !== -1 ? new DataValue(a, 0) : new DataValue();
    out[i] = d;
  }
  return out;
}

const copyDv = (d) => { const r = new DataValue(); r.assign(d); r.offset = d.offset; return r; };

export const GOAL_WORD_NONE = 0x4E20;
const N_EXE_GOALS = 109;

// The registered Goal's +0x28 word (Goal::Goal 0x004B8520's first argument): 0x4E21 + index for
// ids 0..77, 0x4E22 + index from 78; a DLL goal's RegisterGoal class word; -1 -> 0x4E20; PORT: 0
// outside the registry (a NULL Goal in the original)
export function goalClassWord(goal, dllGoals = []) {
  if (goal === -1) return GOAL_WORD_NONE;
  if (goal >= 0 && goal < N_EXE_GOALS) return 0x4E21 + goal + (goal >= 78 ? 1 : 0);
  const k = goal - N_EXE_GOALS;
  if (k >= 0 && k < dllGoals.length) return dllGoals[k].cls;
  return 0;
}

const clamp100 = (v) => (v < -100 ? -100 : (v > 100 ? 100 : v));

// AssociationMatrix (PetzInfo+0x5BB7C; ctor 0x004CE250): sprite keys, goal keys, values, stamps
export class AssociationMatrix {
  constructor() { this.spriteKeys = []; this.goalKeys = []; this.values = []; this.stamps = []; }
  static find(keys, k) { for (const e of keys) if (e[0] === k) return e; return null; }
  static shared(se, ge) { for (const i of se[1]) if (ge[1].includes(i)) return i; return -1; }
  // AssociationMatrix::ReinforceAssociation(sp, word, amount) 0x004CE710
  reinforce(ident, word, amount, now) {
    let se = AssociationMatrix.find(this.spriteKeys, ident);
    if (se === null) { se = [ident, []]; this.spriteKeys.push(se); }
    let ge = AssociationMatrix.find(this.goalKeys, word);
    if (ge === null) { ge = [word, []]; this.goalKeys.push(ge); }
    let i = AssociationMatrix.shared(se, ge);
    if (i >= 0) { this.values[i] = clamp100(this.values[i] + amount); this.stamps[i] = now; return; }
    i = this.values.length;
    se[1].push(i); ge[1].push(i);
    this.values.push(clamp100(amount)); this.stamps.push(now);
  }
  knows(ident) { return AssociationMatrix.find(this.spriteKeys, ident) !== null; }   // DoIKnowOfSprite's lookup
  // DeleteSpriteKey 0x004CF360: the key's values go to the NULL sprite's key (made when missing): a value
  // whose goal the NULL key already has is "added" to it by index arithmetic, on the values' indices
  // and at the goal's index [ORIG-BUG OB-223]
  deleteSpriteKey(ident) {
    const k = AssociationMatrix.find(this.spriteKeys, ident);
    if (k === null) return;
    let nul = AssociationMatrix.find(this.spriteKeys, '0|-1');
    if (nul === null) { nul = ['0|-1', []]; this.spriteKeys.push(nul); }
    const goalOf = (v) => this.goalKeys.findIndex((g) => g[1].includes(v));
    for (const v of [...k[1]]) {
      const gi = goalOf(v);
      const c = nul[1].findIndex((w) => goalOf(w) === gi);
      if (c < 0) nul[1].push(v);
      else if (gi >= 0 && gi < nul[1].length) nul[1][gi] = nul[1][c] + v;
    }
    this.spriteKeys = this.spriteKeys.filter((e) => e !== k);
  }
  // GetAssociation(sprite) 0x004CED90
  spriteAssociation(ident) {
    const se = AssociationMatrix.find(this.spriteKeys, ident);
    if (se === null || !se[1].length) return 0;
    return cDiv(se[1].reduce((t, i) => t + this.values[i], 0), se[1].length);
  }
  // GetAssociation(GoalToken) 0x004CEED0 (ident null: sp1 NULL or Empty)
  goalAssociation(ident, word) {
    const ge = AssociationMatrix.find(this.goalKeys, word);
    if (ident === null) {
      if (ge === null || !ge[1].length) return 0;
      return cDiv(ge[1].reduce((t, i) => t + this.values[i], 0), ge[1].length);
    }
    const se = AssociationMatrix.find(this.spriteKeys, ident);
    if (se === null || ge === null) return 0;
    const i = AssociationMatrix.shared(se, ge);
    return i >= 0 ? this.values[i] : 0;
  }
  relax() { this.values = this.values.map((v) => (v < 0 ? v + 1 : v)); }   // RelaxAssociations' loop
}

// Personality (pet +0x4BDC; ctor 0x004CCEE0) over PetzInfo+0x5BB80 / +0x5BB84 / +0x5BB7C
export class Personality {
  constructor(genome, spriteDesc, goalDesc, draws = 0, breedPorted = true) {
    this.genome = genome; this.spriteDesc = spriteDesc; this.goalDesc = goalDesc;
    this.draws = draws; this.breedPorted = breedPorted;
    this.matrix = new AssociationMatrix();
  }
  getBehavioralAttitude(trait) { return copyDv(this.goalDesc[trait]); }   // 0x004CD900
  getSpriteAttitude(n) { return copyDv(this.spriteDesc[n]); }             // 0x004CD990
  similarity(other) { return similarity(this.spriteDesc, other); }
  // Personality::ReinforceAssociation's amount (CalcReinforcementStrength 0x004CDA10)
  reinforcementStrength(small) { return small ? 1 : cDiv(this.goalDesc[10].center(), 25) + 1; }
  relaxInterval() { return this.goalDesc[10].center() + 10; }              // +4 (ctor 0x004CCEE0)
}

// ------------------------------------------------------------------------------------------------
// The Brain's readers
export class PersonalityMixin {
  // a pet made through petinit.js (pet.newpet): InitPetSprite's genome on the scene stream, or
  // the saved one; PORT: otherwise a new pet's on GenomeRand(seed)
  initPersonality(breed, seed) {
    const np = this.pet?.newpet ?? null;
    if (np) { np.initPersonality(this, breed); return; }
    this.personality = makePersonality(breed, this.adjSpecies === 1, seed);
  }
  // vslot 0x2F0 + Personality::GetBehavioralAttitude 0x004CD900. PORT: other pets DataValue(50, 0)
  getBehavioralAttitude(sp, trait) {
    if (sp === this.sprite) return this.personality.getBehavioralAttitude(trait);
    return new DataValue(MID_DATA_VALUE, 0);
  }
  genomeBehaviorAttitude(trait) { return this.personality.getBehavioralAttitude(trait); }
  traitCenter(sp, trait) { return this.getBehavioralAttitude(sp, trait).center(); }
  getTraitValue2(sp, trait) { return this.traitCenter(sp, trait); }       // 0x00531BB0 (vslot 0x418)
  getTraitValue(trait) { return this.traitCenter(this.sprite, trait); }
  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414)
  mapTraitToRange(trait, a, b) {
    const v = this.traitCenter(this.sprite, trait);
    if (b > a) return Math.trunc((b - a) * (v * 0.01)) + a;
    return Math.trunc((a - b) * (1.0 - v * 0.01)) + b;
  }
  getSpriteAttitude(n) { return this.personality.getSpriteAttitude(n); }   // 0x004CD990
  pickSpriteAttitudeState(n) { return this.personality.spriteDesc[n].pickState(); }   // + PickState 0x00539D20
  spriteAttitudeState(n) { return this.personality.spriteDesc[n].pickState(); }       // (locomote's name)
  spriteDescriptorOf(sp) { return spriteDescriptor((i) => this.getAdjValueOf(sp, i)); }
  // The AssociationMatrix key of sp (PORT: a test pet without a LoadInfo: its id)
  spriteIdent(sp) {
    if (sp === NULL) return '0|-1';
    if (sp === null || sp === undefined || sp === EMPTY_SPRITE) return `0|${UTIL_ID}`;
    if (typeof sp === 'string') return sp === 'cursor' ? '0|100' : `0|${sp}`;
    const cs = this.pet?.run?.case?.s ?? null;
    if (cs !== null && sp === cs) return '0|201';
    if (sp.name !== undefined && sp.id === undefined) return `0|${UTIL_ID}`;        // a PointSprite
    if (typeof sp === 'object') {
      const sid = String(sp.id ?? '?');
      if ((sp.pet ?? null) !== null || this.isThisAPet(sp)) {
        const np = sp.pet?.newpet ?? null;
        return np?.li ? petIdent(np.li.guid, np.cls) : `${sid}|pet`;
      }
      if (sp.mouse) return `0|${MOUSE_ID}`;
      let cls = classId(sid.startsWith('toy:') ? sid.split(':')[1] : sp.toy) ?? classId(sp.toy);
      const run = this.pet?.run;
      if (cls === null && (sid in (run?.props ?? {}) || sid in OWN) && !sid.startsWith('toy:')) cls = sceneClassId(sid, run?.name ?? null);   // an area's own sprite
      return cls === null ? `0|${sid}` : `0|${cls}`;
    }
    return '0|?';
  }
  matrixReinforce(sp, word, amount) {                                     // 0x004CE710
    const now = typeof this.timeNow === 'function' ? this.timeNow() : 0;
    this.personality.matrix.reinforce(this.spriteIdent(sp), word, amount, now);
  }
  goalWord(goal) { return goalClassWord(goal, regList(this.pet?.run, 'dllGoals')); }
  // Personality::ReinforceAssociation(GoalToken, b1, b2) 0x004CDB30
  reinforceAssociation(tok, b1, b2) {
    const word = this.goalWord(tok.goal);
    for (let sp of [tok.sp1, tok.sp2]) {
      if (sp === EMPTY_SPRITE || sp === undefined || sp === this.sprite) sp = NULL;
      const s = this.personality.reinforcementStrength(b2);
      this.matrixReinforce(sp, word, b1 ? s : -s);
    }
  }
  // InitPetSprite's LearnAboutSprite calls for itself, the cursor and the case
  learnNewPetSprites() {
    const cs = this.pet?.run?.case?.s ?? null;
    for (const sp of [this.sprite, this.cursorSprite, cs]) {
      if (sp === null || sp === undefined || this.personality.matrix.knows(this.spriteIdent(sp))) continue;
      this.matrixReinforce(sp, GOAL_WORD_NONE, 0);
    }
    if (this.pet?.run?.session?.petsKnowToys) this.knowAllToys();
  }
  // PORT (test setup, no original): a pet that has lived with every toy
  knowAllToys() {
    const now = typeof this.timeNow === 'function' ? this.timeNow() : 0;
    const m = this.personality.matrix;
    for (const i of ALL_CLASS_IDS) if (!m.knows(`0|${i}`)) m.reinforce(`0|${i}`, GOAL_WORD_NONE, 0, now);
  }
  // Personality::DoIKnowOfSprite 0x004CD690: a sprite key with sp's identifier (NULL: false; g_EmptySprite is of the same class as a point)
  doIKnowOfSprite(sp) {
    return sp !== NULL && this.personality.matrix.knows(this.spriteIdent(sp));
  }
  // PORT (test setup, no original): every toy and other pet of the run met
  knowRunToys() {
    const run = this.pet.run;
    for (const sp of [...run.toys, ...run.area.filter((q) => this.isThisAPet(q))]) {
      if (sp !== this.sprite && !this.doIKnowOfSprite(sp)) this.matrixReinforce(sp, GOAL_WORD_NONE, 0);
    }
  }
  forgetAboutSprite(sp) {                                                  // 0x004CD050
    if (sp !== NULL) this.personality.matrix.deleteSpriteKey(this.spriteIdent(sp));
  }
  spriteAssociation(sp) { return this.personality.matrix.spriteAssociation(this.spriteIdent(sp)); }   // 0x004CED90
  goalAssociation(tok) {                                                   // 0x004CEED0
    const sp = tok.sp1;
    const ident = sp === null || sp === undefined || sp === EMPTY_SPRITE || sp === NULL ? null : this.spriteIdent(sp);
    return this.personality.matrix.goalAssociation(ident, this.goalWord(tok.goal));
  }
  // Personality::GetAttitudeTowardsSprite 0x004CD140
  attitudeTowardsSprite(sp) {
    if (sp === null || sp === undefined || sp === EMPTY_SPRITE || sp === NULL) return MID_DATA_VALUE;
    let a = this.isThisAPet(sp) ? MID_DATA_VALUE : this.personality.similarity(this.spriteDescriptorOf(sp));
    a += this.spriteAssociation(sp);
    return Math.max(0, Math.min(100, a));
  }
  // Personality::GetFavoriteSprite(type) 0x004CD3E0: the sprite its matrix knows and likes best, among all
  // sprites of the game (g_Oberon+0x4C 0x00643B0C)
  getFavoriteSprite(kind) {
    const run = this.pet.run;
    const lst = [];
    for (const r of run.session ? [run.session.cribRun, ...run.session.runs()] : [run]) {
      SS.getHostList(SS.areaHost(r), lst, new SS.Match(), SS.F_ALL, r);
      lst.push(...r.crib);
    }
    const first = new Map();
    for (const sp of lst.filter((q) => q !== null && typeof q === 'object').sort((a, b) => (a.alpoN ?? 0) - (b.alpoN ?? 0))) {
      const k = this.spriteIdent(sp).split('|')[1];
      if (!first.has(k)) first.set(k, sp);
    }
    let best = null, top = 0;
    for (const [ident] of this.personality.matrix.spriteKeys) {
      const sp = first.get(ident.split('|')[1]);
      if (sp === undefined || this.isThisAPet(sp) || this.getAdjValueOf(sp, 0) !== kind || [5, 3].includes(this.getAdjValueOf(sp, 2))) continue;
      const a = this.attitudeTowardsSprite(sp);
      if (a > top) { best = sp; top = a; }
    }
    return best;
  }
  // MatchAttitude(dv, sprite) 0x004CE0E0's attitude: the same sum, a pet's association included (0x004CE13B)
  spriteAttitudeValue(sp) { return this.attitudeTowardsSprite(sp); }
  // Personality::GetAttitudeTowardsGoal 0x004CD290 / 0x004CD2C0: Similarity against a default
  // GoalDescriptor (always 50) + AssociationMatrix::GetAssociation(goal) 0x004CEED0
  attitudeTowardsGoal(tok) {
    const a = similarity(this.personality.goalDesc, Array.from({ length: N_BEHAVIOR }, () => new DataValue()));
    return Math.max(0, Math.min(100, a + this.goalAssociation(tok)));
  }
  // PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C)(sp, &rel, flag)
  relationship(sp, flag) {
    const known = !!this.doIKnowOfSprite(sp);
    const r = new Relationship(50, known ? 1 : 0, 1, 0);
    if (known && !this.shl2b()) { r.f0 = this.attitudeTowardsSprite(sp); return r; }
    if (!flag && !this.isThisAPet(sp) && !this.isThisATrainableTreat(sp) && !this.shl2b()
        && this.getAdjValueOf(sp, 2) !== 0xC) {
      if (this.percentChance(this.mapTraitToRange(3, 0x32, 0xA))) this.pushEvent(0x16, sp, EMPTY_SPRITE);
    }
    return r;
  }
  getSpriteRelationship(sp) { return this.relationship(sp, false); }
  sensorRelationship(sp, flag = true) { return this.relationship(sp, flag); }
  emotion(e) { return this.getOverallEmotionValue(e); }                    // vslot 0x2EC
  emotionToward(n, sp) { return this.emotions.getEmotionValueTowardsSprite(n, sp); }   // +0x3D58 slot 0x1C
}

// Replace every stand-in of these names on the Brain
export function installPersonality(cls) {
  const proto = cls.prototype;
  const src = PersonalityMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
}
