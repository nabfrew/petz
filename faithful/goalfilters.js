// Every goal's Filter (Goal vslot 0xC): GoalManager::SearchGoals 0x004B9B30 calls the Filter of all 109 registered
// goals in registry order; many draw MSVCRT rand() (directly or through the pet functions they
// call), so the random stream only matches the original's with every Filter here, draws in order.
// 2-byte Filters (`xor eax, eax; ret 0x24`) are not transcribed. GoalIdle's is petbrain's.
//
//   goalXFilter(b, context, event, sp1, sp2) -> null | [w, prio] | [w, prio, sp1, sp2, a, b, c]
//
// `b` is the pet (a Brain with the FilterMixin members installed by installFilters: they only fill
// names Brain lacks). null is g_EmptySprite (and NULL), b.sprite the pet, b.cursorSprite the cursor.
// `PORT` marks a stand-in for the self-test pet only (a lone adult, no toys, no other pets, no user input): a real
// session's Brain has its own of every one that the original does not answer with a constant.
import * as SS from './spritesearch.js';
import { EMPTY_SPRITE, GOAL_BYTES, nullIfNone, rand2 as gmRand2 } from './goalmanager.js';

export const EMPTY = EMPTY_SPRITE;   // g_EmptySprite 0x00644018 (null, as in petbrain / goalmanager)
export const MID_DATA_VALUE = 50;    // Allele::cMidDataValueValue 0x0059D9E4
export const DEFAULT_SPREAD = 100;   // 0x0059D9E8; also DataValue +0xC
export const PERCENT = 0.01;         // double 0x00597800

// the inlined `sp == NULL || sp == g_EmptySprite`
export const isEmpty = (sp) => sp === null || sp === EMPTY;
// C integer division / _ftol 0x00585200 (truncation); `+ 0` turns -0 into 0
export const cDiv = (a, b) => Math.trunc(a / b) + 0;
export const ftol = (x) => Math.trunc(x) + 0;
const w32 = (x) => x | 0;
// the pointer test (+0xC != NULL): g_EmptySprite passes it, so null (= g_EmptySprite) passes too
const ptr = (sp) => sp !== null || EMPTY === null;
// `sp == NULL` where g_EmptySprite is not NULL in the original (never true here)
const isNullPtr = (sp) => sp === null && EMPTY !== null;
const PROMPT_EVENTS = [0x14, 5, 6, 0x15, 4];
const promptEvent = (e) => PROMPT_EVENTS.includes(e);

// ------------------------------------------------------------------------------------------------
// DataValue (vtable 0x0059DA3C, an Allele): +4 value (-1 unset), +8 spread, +0x12 bool kind,
// +0x14 drift offset (0 for a fresh one: Update 0x0053A290 is a no-op)
export class DataValue {
  constructor(value = -1, spread = 0, kind = false) {
    this.value = value; this.spread = spread; this.kind = kind; this.offset = 0;
  }
  static fromBool(b) { return new DataValue(-1, 0, !!b); }       // DataValue(bool) 0x0053A1D0
  center() { return this.offset + this.value; }                  // Center 0x0053A020
  // DataValue::Overlap 0x0053A330
  overlap(other) {
    if (this.value === -1 || other.value === -1) return 50;
    if (this.kind) return (other.value & this.value) ? 100 : 0;
    const d = Math.abs(this.center() - other.center()) * 100;
    const r = 100 - cDiv(d, other.spread + this.spread + 1);
    return r >= 0 ? r : 0;
  }
}

// RelationshipRange (9 dwords by value): only [2] [3] [6] [7] [8] are read
export class RelationshipRange {
  constructor(lo1, lo2, hi1, hi2, mode) {
    this.lo1 = lo1; this.lo2 = lo2; this.hi1 = hi1; this.hi2 = hi2; this.mode = mode;
  }
}

// The 0x10-byte struct GetSpriteRelationship (vslot 0x74C) fills
export class Relationship {
  constructor(f0 = 50, f4 = 0, f8 = 0, fC = 0) { this.f0 = f0; this.f4 = f4; this.f8 = f8; this.fC = fC; }
}

// The prologue every non-stub Filter inlines: carrying a dependent needs Goal +0x19, a newborn
// +0x1A, an infant +0x1B. false = return 0.
function gate(b, gid) {
  const g = GOAL_BYTES[gid];
  if (b.f4904 !== -1 && !g[5]) return false;
  if (b.getIsNewborn() && !g[6]) return false;
  if (b.getIsInfant() && !g[7]) return false;
  return true;
}

// An AdjMatch (EMatch 0), AdjMatch::Append 0x004C11A0 (adj, test, value) per entry
function adjMatch(...tests) {
  const m = new SS.AdjMatch(SS.M_ALL);
  for (const [adj, test, value] of tests) m.append(adj, test, value);
  return m;
}

// spritesearch.get_other_suitable_pet: CharacterSprite::GetOtherSuitablePet 0x00531EA0 (vslot
// 0x428). +0x3CE4: PlanPetTheOtherPet's (goalface.js)
export function getOtherSuitablePet(b) {
  const [ok, lst] = SS.getOtherPetSprites(b, [], -1);
  if (!ok) return null;
  const f = b.f3CE4 ?? null;
  if (f !== null && SS.isPet(f)) return f;
  for (const sp of lst) {
    const br = sp.pet ? sp.pet.brain : undefined;
    if (!(br && br.getIsDependent())) return sp;            // vslot 0x138
  }
  return null;
}

// ------------------------------------------------------------------------------------------------
// The pet / world interface. petbrain's
// Brain replaces the stand-ins the scene model answers (getAdjRegion, getIsCatzOf / Dogz / Mice /
// Toyz, areaCollectHosts, getDrawPointOf, getDrawRect, getGrabbingOf, getRootedOf, isBasketLikeOf,
// getSpriteHoldingSprite1, shl2b0): the ones here serve the self-test pet.
export class FilterMixin {
  // -- rand
  rand() { return this.rng.rand(); }
  percentChance(n) { return ((this.rng.rand() >> 2) % 100) < n; }     // 0x00520D10 (vslot 0x2BC)
  rand2(lo, hi) { return gmRand2(this, lo, hi); }                    // 0x0046C0E0

  // -- the pet's age / kind
  getIsNewborn() { return !!this.newborn; }                          // 0x0054C330 (vslot 0x45C)
  getIsInfant() { return !!this.infant; }                            // 0x0054C340 (vslot 0x460)
  getIsAdult() { return this.adult === undefined ? true : !!this.adult; }   // 0x0054C370 (vslot 0x468)
  getIsCatz() { return this.adjSpecies === 0; }                      // vslot 0x14
  getIsDogz() { return this.adjSpecies === 1; }                      // vslot 0x18
  getIsPetzOf(sp) { return sp !== null && sp === this.sprite; }      // vslot 0x10. PORT: no other pets
  getIsCatzOf(sp) { return sp === this.sprite && this.getIsCatz(); }
  getIsDogzOf(sp) { return sp === this.sprite && this.getIsDogz(); }
  getIsMiceOf() { return false; }                                    // vslot 0x1C. PORT: no mice
  getIsToyzOf() { return false; }                                    // vslot 0x20. PORT: no toys
  isThisAPet(sp) { return sp !== null && this.getIsPetzOf(sp); }     // 0x00520C80 (vslot 0x270)
  amIHostChar() { return false; }                                    // 0x0054C410. PORT

  // -- adj values (PORT: the AlpoSprite constructor's: -1; adj 21 = 50, adj 22 = 0)
  getAdjValue(n) {
    if (n === 1) return this.adjSpecies;
    return n === 21 ? 50 : n === 22 ? 0 : -1;
  }
  getAdjValueOf(sp, n) {
    if (sp === this.sprite) return this.getAdjValue(n);
    if (n === 0 && sp === 'cursor') return 4;        // its type: CursorSprite::InitCursorSprite 0x005334D0
    return n === 21 ? 50 : n === 22 ? 0 : -1;
  }

  // -- biorhythms, traits, attitudes
  getPetBiorhythm2() { return this.PORT_BIORHYTHM; }                // 0x00490390 (vslot 0x718)
  getPetBiorhythm2Of(sp, n) {
    if (sp === this.sprite) return this.getPetBiorhythm2(n);
    if (!this.getIsPetzOf(sp)) return 0x32;
    return this.PORT_BIORHYTHM;
  }
  // Personality::GetBehavioralAttitude 0x004CD900. PORT: DataValue(50, 0), its own fallback
  getBehavioralAttitude() { return new DataValue(MID_DATA_VALUE, 0); }
  getTraitValue2(sp, trait) { return this.getBehavioralAttitude(sp, trait).center(); }   // 0x00531BB0
  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414)
  mapTraitToRange(trait, a, b) {
    const v = this.getBehavioralAttitude(this.sprite, trait).center();
    let lo, rng, f;
    if (b > a) { lo = a; rng = b - a; f = v * PERCENT; } else { lo = b; rng = a - b; f = 1.0 - v * PERCENT; }
    return ftol(rng * f) + lo;
  }
  genomeBehaviorAttitude() { return new DataValue(MID_DATA_VALUE, 0); }   // PORT
  // Personality::MatchAttitude(DataValue const &, int) 0x004CE060
  matchAttitude(dv, trait) { return this.genomeBehaviorAttitude(trait).overlap(dv); }
  spriteAttitudeValue() { return MID_DATA_VALUE; }                   // PORT: Similarity + Association
  // Personality::MatchAttitude(DataValue const &, XTSmartPtr const &) 0x004CE0E0
  matchAttitudeSprite(dv, sp) {
    const a = isEmpty(sp) ? MID_DATA_VALUE : this.spriteAttitudeValue(sp);
    return new DataValue(a, 0).overlap(dv);
  }

  // -- moods
  emotionOf() { return 0; }                                          // PORT: emotions not ported
  // PetSprite::AmIOKToDoStuff 0x004BD600 (vslot 0x7D8): all three tests evaluated
  amIOkToDoStuff() {
    const b0 = this.getPetBiorhythm2(0);
    const b1 = this.getPetBiorhythm2(1);
    const b3 = this.getPetBiorhythm2(3);
    const ok0 = b0 > 0x14 || this.percentChance(b0);
    const ok1 = b1 > 0x14 || this.percentChance(b1);
    const ok3 = b3 < 0x32 || this.percentChance(100 - b3);
    return ok0 && ok1 && ok3;
  }
  getSpriteRelationship() { return new Relationship(); }            // 0x00512030 (vslot 0x74C). PORT
  getSpriteRelationshipOf() { return new Relationship(); }          // PORT
  // PetSprite::IFeelOKAbout 0x004BD6B0 (vslot 0x7E0)
  iFeelOkAbout(sp) {
    if (isEmpty(sp)) return true;
    const r = this.getSpriteRelationship(sp);
    if (r.f0 < 0x32 && this.percentChance(100 - r.f0)) return false;
    if (this.isThisAPet(sp)) {
      for (const e of [2, 4, 6, 8, 10]) if (this.emotionOf(e, sp) > 0x32) return false;
    }
    return true;
  }
  meetFoodFinickinessRequirement() { return true; }                  // 0x0049A890. PORT
  // PetSprite::IFeelFinickyAbout 0x004BD7B0 (vslot 0x7E4)
  iFeelFinickyAbout(sp) {
    if (isNullPtr(sp)) return false;
    if (this.getTraitValue2(this.sprite, 9) <= 0x32) return false;
    const hi = this.getPetBiorhythm2(1) > 0x5A;
    if (sp === this.cursorSprite) {
      if ((hi || this.percentChance(10)) && this.percentChance(0x19)) return true;
    }
    if (this.getAdjValueOf(sp, 0xC) > 0) return !this.meetFoodFinickinessRequirement(sp);
    if (this.getIsToyzOf(sp)) {
      if (this.getAdjValueOf(sp, 0x1D) > 0) return false;
      if (this.getAdjValueOf(sp, 0x1F) > 0) return false;
      return this.percentChance(0x32);
    }
    if (this.getIsMiceOf(sp)) return this.percentChance(0x5A);
    if (this.getIsPetzOf(sp)) return this.getTraitValue2(sp, 9) <= 0x32;
    return false;
  }

  // -- other pets (MCIFilter)
  alreadyInvolvedWith() { return false; }                            // 0x004BD440. PORT
  // PetSprite::AmIAnAdultToYou 0x0051C930 (vslot 0x91C)
  amIAnAdultToYou(sp) {
    return this.getPetBiorhythm2(8) >= 0x32 && this.getPetBiorhythm2Of(sp, 8) <= 0x1E;
  }
  amIAnAdultToYouOf() { return false; }                              // PORT: no other pets
  activeGoalIdOf() { return -1; }                                    // PORT
  // PetSprite::ChanceOfInteractingWithNearbyPet 0x004BD8E0 (vslot 0x7E8)
  chanceOfInteractingWithNearbyPet() {
    const v = this.f3E20;
    if (v < 0x1A4) return 0x5A;
    return v < 0x348 ? 0x46 : 0x28;
  }
  // PetSprite::MatchRelationships 0x004EFAA0 (vslot 0x810)
  matchRelationships(sp2, rr, flag) {
    if (rr.lo1 === -1) return true;
    const ra = this.getSpriteRelationship(sp2);
    const rb = this.getSpriteRelationshipOf(sp2, this.sprite);
    if (rr.lo1 >= 1) {
      if (!this.iFeelOkAbout(sp2)) return false;
      if (this.iFeelFinickyAbout(sp2)) return false;
      if (!(rr.lo1 <= ra.f8 && ra.f8 <= rr.hi1) || !(rr.lo1 <= rb.f8 && rb.f8 <= rr.hi1)) return false;
      if (rr.lo1 < 2) return true;
      return rr.lo2 <= ra.fC && ra.fC <= rr.hi2 && rr.lo2 <= rb.fC && rb.fC <= rr.hi2;
    }
    if (flag) return rr.lo1 <= ra.f8 && ra.f8 <= rr.hi1;
    return true;
  }

  // -- world
  // g_ShlGlobals+0x30: the script VM's Env when the brain has one, else PORT_SHL_30
  shl30() {
    const env = this.vm ? this.vm.env : undefined;
    if (env !== undefined && env !== null) return env.shl30;
    return this.PORT_SHL_30;
  }
  cursorF3cc4() { return this.pet?.run?.vars.cursorWiggles ?? 0; }   // g_CursorSprite+0x3CC4 (cursorsprite.js)
  petzinfoF5bb8c() { return this.petzinfo?.f5BB8C ?? 0; }            // PetzInfo+0x5BB8C: pregnant
  didGoalRecently(goal, seconds) { return this.gm.didGoalRecently(goal, seconds); }   // 0x004B98D0
  // Area::GetAdjRegion(n) 0x00526EB0 (vslot 0x48): [[left, top, right, bottom], ...]. Here
  // PORT_AREA_ADJ_REGIONS (the self-test pet's); petbrain's Brain reads the running scene's
  getAdjRegion(n) { return [...(this.PORT_AREA_ADJ_REGIONS[n] || [])]; }
  areaAdjRegionCount(n) { return this.getAdjRegion(n).length; }
  shl2b() { return this.shl.b2B; }                                   // g_ShlGlobals+0x2B
  // PetSprite::MatchRelationshipRangeCheck 0x004EFB90 (vslot 0x814)
  matchRelationshipRangeCheck(rr, adult) {
    if (rr.mode === 1) return true;
    if (adult) return rr.mode !== 0;
    return rr.mode !== 2;
  }
  // PetSprite::GetFavoriteToy 0x00512410 (vslot 0x754): Personality::GetFavoriteSprite(6), only when it is among
  // GetAllToys(1, NULL, &l, 1, 0)
  getFavoriteToy() {
    const fav = this.getFavoriteSprite(6);
    return fav !== null && this.getAllToys(null, true, true).includes(fav) ? fav : null;
  }
  isSpriteInStrongContainer1() { return false; }                     // 0x0052EF40: petbrain.js has the real one
  getSpriteAttitude() { return new DataValue(MID_DATA_VALUE, 0); }   // 0x004CD990. PORT
  // PetSprite::FindSomethingToEat 0x0049ADF0 (vslot 0x4C4)
  findSomethingToEat() {
    let r;
    if (this.getPetBiorhythm2(1) < 0x32) r = this.myGet1AlpoByAdj(false, null, 0xC, 1, 0x32, 7, 3, 0xE, 7, 3, 6, -1);
    else r = this.myGet1AlpoByAdj(false, null, 0xC, 1, 0x32, 7, 3, 0xE, -1);
    if (r !== null) return r;
    if (this.getPetBiorhythm2(1) < 0x32) {
      return this.myGet1AlpoByAdj(true, null, 0xC, 1, 0x32, 7, 3, 0xE, 7, 3, 6, 2, 3, 0x21, -1);
    }
    return this.myGet1AlpoByAdj(true, null, 0xC, 1, 0x32, 7, 3, 0xE, 2, 3, 0x21, -1);
  }
  // PickFrom2 0x0046BF20
  pickFrom2(a, b) { const r = (this.rand() >> 2) % 2; return r === 1 ? b : a; }
  getWhatThisSpriteIsHolding1() { return null; }                     // 0x0052F1A0. PORT
  areaCollectHosts() { return []; }                                  // 0x0048B340. PORT: no toys
  areaGetHasClimbableWalls() { return !!this.pet?.run?.user?.climbable; }   // Area vslot 0xA0: only Area_Playpen (exeareas.js)
  // PetSprite::FindAttackableToy 0x005111B0 (vslot 0x870)
  findAttackableToy() {
    const a = this.genericFindToyMatch(adjMatch([0x24, 1, 1], [8, 2, 0x63]), false);
    const b = this.genericFindToyMatch(adjMatch([2, 0, 0xB]), false);
    const c = this.genericFindToyMatch(adjMatch([0x18, 1, 0x32], [8, 2, 0x63]), false);
    if (c === null || this.percentChance(0x32)) {
      if (a !== null) {
        if (b === null) return a;
        return this.percentChance(0x32) ? a : b;
      }
      if (b !== null) return b;
    }
    if (c !== null && this.percentChance(0x4B)) return c;
    return this.findPlayToy();
  }
  // PetSprite::FindBuryToy 0x0050EC60 (vslot 0x840)
  findBuryToy() {
    if (this.percentChance(0x32)) return this.genericFindToyMatch(adjMatch([8, 2, 0x63]), false);
    const t1 = this.genericFindToyMatch(adjMatch([2, 0, 0x1D]), false);
    const t2 = this.genericFindToyMatch(adjMatch([2, 0, 4]), false);
    if (t1 !== null || t2 !== null) {
      if (this.percentChance(0x4B)) {
        if (t1 === null) return t2;
        if (t2 === null) return t1;
        return this.percentChance(0x32) ? t1 : t2;
      }
    }
    return this.genericFindToyMatch(
      adjMatch([8, 2, 0x63], [0xF, 2, 0], [0x10, 2, 0], [0x12, 2, 0], [0x1E, 2, 0]), false);
  }
  // PetSprite::FindChewToy 0x0050F1B0 (vslot 0x844)
  findChewToy() {
    const m = this.percentChance(0x32) ? adjMatch([0, 0, 6], [8, 2, 0x63]) : adjMatch([0x13, 1, 1], [8, 2, 0x63]);
    return this.genericFindToyMatch(m, true);
  }
  // PetSprite::FindChildToy 0x0050FBF0 (vslot 0x854)
  findChildToy() {
    const t = this.genericFindToyMatch(adjMatch([0xC, 1, 1]), false);
    if (t !== null && this.percentChance(0x32)) return t;
    return this.genericFindToyMatch(
      adjMatch([8, 2, 0x63], [0xF, 2, 0], [0x10, 2, 0], [0x12, 2, 0], [0x1E, 2, 0]), true);
  }
  // PetSprite::FindFetchPartner 0x00511C10 (vslot 0x87C)
  findFetchPartner() {
    let p = this.getOtherSuitablePet();
    if (p !== null) {
      if (this.getTraitValue2(p, 0x10) >= 0x64) {
        const r = this.getSpriteRelationship(p);
        if (r.f8 === 0 || !this.iFeelOkAbout(p)) p = null;
      } else {
        p = null;
      }
    }
    const cur = this.cursorSprite;
    if (this.iFeelOkAbout(cur) && cur !== null) {
      if (p !== null) return this.percentChance(0x4B) ? cur : p;
      return cur;
    }
    return p;
  }
  // PetSprite::FindFetchToy 0x005104D0 (vslot 0x860)
  findFetchToy() {
    if (this.percentChance(0x19)) return this.genericFindToyMatch(adjMatch([8, 2, 0x63]), false);
    const r1 = this.genericFindToyMatch(adjMatch([2, 0, 0x1D]), false);
    const r2 = this.genericFindToyMatch(adjMatch([2, 0, 1]), false);
    const r3 = this.genericFindToyMatch(adjMatch([2, 0, 0x22]), false);
    if ((r1 !== null || r2 !== null || r3 !== null) && this.percentChance(0x4B)) {
      if (r1 !== null && this.percentChance(0x1E)) return r1;
      if (r2 !== null && this.percentChance(0x1E)) return r2;
      if (r3 !== null && this.percentChance(0x1E)) return r3;
      if (r1 !== null) return r1;
      return r2 !== null ? r2 : r3;
    }
    const m = adjMatch([8, 2, 0x63]);
    for (const adj of [0xF, 0x10, 0x12, 0x1E]) m.append(adj, 2, 0);
    return this.genericFindToyMatch(m, false);
  }
  // PetSprite::FindGroomVanityToy 0x0050F900 (vslot 0x850)
  findGroomVanityToy() {
    const t1 = this.genericFindToyMatch(adjMatch([0x1F, 1, 1]), false);
    const t2 = this.genericFindToyMatch(adjMatch([0x1D, 1, 1]), false);
    if (t1 === null) return t2;
    if (t2 === null) return t1;
    return this.percentChance(0x32) ? t1 : t2;
  }
  findPetByDependentId() { return null; }                            // PORT: no other pets
  // PetSprite::FindPlayToy 0x0050F380 (vslot 0x848)
  findPlayToy() {
    const m = this.percentChance(0x32) ? adjMatch([0, 0, 6])
      : adjMatch([0xF, 2, 0], [0x10, 2, 0], [0x12, 2, 0], [0x1E, 2, 0]);
    return this.genericFindToyMatch(m, true);
  }
  // PetSprite::FindRideableToy 0x00510C40 (vslot 0x864)
  findRideableToy() {
    const v = this.pickFrom2(0x32, 0x5A);
    return this.genericFindToyMatch(adjMatch([0x23, 1, v]), false);
  }
  // PetSprite::FindRomanticToy 0x00510200 (vslot 0x85C)
  findRomanticToy() {
    const t = this.genericFindToyMatch(adjMatch([0x1C, 1, 0x32], [8, 2, 0x63]), false);
    if (t !== null && this.percentChance(0x32)) return t;
    return this.genericFindToyMatch(adjMatch([0x11, 1, 1], [8, 2, 0x63]), false);
  }
  // PetSprite::FindSharpenableToy 0x00510E10 (vslot 0x868)
  findSharpenableToy() {
    const v = this.pickFrom2(0x32, 0x5A);
    let toy = this.genericFindToyMatch(adjMatch([0x23, 1, v]), false);
    if (toy === null) toy = this.isShelfHere() ? this.gCasePtr() : null;
    return toy;
  }
  // PetSprite::FindSleepToy 0x0051A8D0 (vslot 0x8DC)
  findSleepToy(lst) {
    for (const sp of lst) {
      if (this.getGrabbingOf(sp) !== null) continue;
      if (this.isSpriteInStrongContainer1(sp)) continue;
      if (this.getSpriteHoldingSprite1(sp) !== null) continue;
      return sp;
    }
    return null;
  }
  // PetSprite::FindSmallDesktopToy 0x0050FF10 (vslot 0x858)
  findSmallDesktopToy() {
    let t = this.genericFindDesktopToyMatch(adjMatch([8, 2, 0x28]), 0);
    if (t === null) t = this.genericFindDesktopToyMatch(adjMatch([8, 2, 0x50]), 0);
    return t;
  }
  // PetSprite::FindSniffableToy 0x00510F80 (vslot 0x86C)
  findSniffableToy() {
    const toy = this.genericFindToyMatch(adjMatch([8, 0, 100]), false);
    const shelf = this.isShelfHere() ? this.gCasePtr() : null;
    if (toy === null) return shelf;
    if (shelf === null) return toy;
    return this.percentChance(0x4B) ? toy : shelf;
  }
  // PetSprite::FindSweetKindToy 0x0050F580 (vslot 0x84C)
  findSweetKindToy() {
    const t1 = this.genericFindToyMatch(adjMatch([2, 0, 0x12]), true);
    const t2 = this.genericFindToyMatch(adjMatch([2, 0, 7]), true);
    if (t1 === null) {
      if (t2 === null) return this.findChildToy();
      return t2;
    }
    if (t2 === null) return t1;
    return this.percentChance(0x32) ? t1 : t2;
  }
  // PetSprite::FindTossToy 0x00511640 (vslot 0x874)
  findTossToy() {
    return this.genericFindToyMatch(adjMatch([8, 2, 0x28]), false)
      ?? this.genericFindToyMatch(adjMatch([8, 2, 0x50]), false);
  }
  findTugToy() { return null; }                                      // 0x00511930. PORT
  gCasePtr() { return SS.theCase(this.pet?.run)?.s ?? null; }              // g_Case_ptr 0x00643E2C
  // PetSprite::GenericFindDesktopToyMatch 0x0050EA80 (vslot 0x83C)
  genericFindDesktopToyMatch(match, flag) {
    if (flag) {
      const fav = this.getFavoriteToy();
      if (!this.isSpriteInContainer1(fav) && fav !== null && !this.isSpriteInContainer1(fav)) {
        if (!this.percentChance(0x28)) return fav;
      }
    }
    let lst = this.removeRootedSprites([...this.getAllToys(null)]);
    if (lst.length === 0) return null;
    lst = this.screenList(match, lst);
    const n = lst.length;
    if (n === 0) return null;
    let pick = lst[(this.rand() >> 2) % n];
    if (this.isSpriteInContainer1(pick)) {
      pick = lst[(this.rand() >> 2) % n];
      if (this.isSpriteInContainer1(pick)) pick = null;
    }
    return pick;
  }
  // PetSprite::GenericFindToyMatch 0x0050E8A0 (vslot 0x838)
  genericFindToyMatch(match, flag) {
    if (flag) {
      const fav = this.getFavoriteToy();
      if (fav !== null && !this.isSpriteInContainer1(fav)) {
        if (!this.percentChance(0x19)) return fav;          // the test the wrong way round [ORIG-BUG OB-18]
      }
    }
    let toys = [...this.getAllToys(null)];
    if (toys.length === 0 || this.percentChance(0x32)) {
      if (this.isShelfHere() && !this.isShelfMinimized()) toys = toys.concat(this.getAllToys('case'));
    }
    toys = this.removeSpritesWeDontKnowAbout(toys);
    toys = this.removeRootedSprites(toys);
    if (toys.length === 0) return null;
    toys = this.screenList(match, toys);
    const n = toys.length;
    if (n === 0) return null;
    return toys[(this.rand() >> 2) % n];
  }
  getActiveGoalToken() { return this.gm.activeGoalToken(); }         // 0x004B93A0
  getActiveOf() { return false; }                                    // 0x00520860. PORT: no sink
  getAdultAge() { return 0x1E; }                                     // PetzInfo::GetAdultAge 0x00556C70
  getAllToys() { return []; }                                        // 0x0052F780. PORT
  getCloseToy() { return null; }                                     // 0x0051D920: stand-in, goalsolo2.js overrides it
  getDrawPointOf() { return [0, 0]; }                                // 0x0045D180. PORT
  getDrawRect() { return [0, 0, 0, 0]; }                             // 0x0045D130. PORT
  getGrabbingOf() { return null; }                                   // 0x00520A50. PORT
  getHoleToDigUp() { return null; }                                  // 0x00531040: stand-in, goalmisc.js overrides it
  getIsNewbornOf() { return false; }                                 // PORT: no other pets
  getNameOf() { return ''; }                                         // +0x369A. PORT
  getOtherSuitablePet() { return null; }                             // 0x00531EA0. PORT
  getPpomOf(sp) { return sp?.vars?.s3C70 ?? null; }                  // Sprite_Danc::GetPPom 0x005763E0
  getRootedOf(sp) { return sp !== null && typeof sp === 'object' ? !!((sp.vars || {}).rooted) : false; }   // vslot 0x264: Sprite_Seed's live
  getSpriteHoldingSprite1() { return null; }                         // 0x0052F180. PORT
  getSpriteSpeed1() { return 0; }                                    // 0x0052E830. PORT
  // Allele::HasState(int n) 0x00539CF0
  hasState(dv, n) {
    if (dv.value === -1) return true;
    return (dv.value & (1 << n)) !== 0;
  }
  isBasketLikeOf() { return false; }                                 // 0x00520BB0. PORT
  isShelfHere() { return false; }                                    // 0x0052ED60. PORT
  isShelfMinimized() { return false; }                               // 0x0052ED30. PORT
  isSpriteAboveHorizon1() { return false; }                          // 0x0052F0F0. PORT
  // CharacterSprite::IsSpriteBeingHeldByCursor1 0x0052EBF0 (vslot 0x334)
  isSpriteBeingHeldByCursor1(sp) {
    if (sp === null) return false;
    return this.getGrabbingOf(sp) === this.cursorSprite || sp === this.cursorSprite;
  }
  isSpriteInContainer1() { return false; }                           // 0x0052EEA0. PORT
  // PetSprite::IsThisATrainableTreat 0x0049CB00 (vslot 0x784)
  isThisATrainableTreat(sp) {
    if (isNullPtr(sp)) return false;
    return this.getAdjValueOf(sp, 0xB) >= 0x5A && this.getAdjValueOf(sp, 2) !== 5
      && this.getAdjValueOf(sp, 0xC) === 0x64;
  }
  lookAtSprite1(sp) { this.setHeadTracking(1, sp, 0, 0x9C4, 0); }   // PetSprite::LookAtSprite1 0x0048F150 (vslot 0x6AC -> 0xDC)
  mapAndPlayPetSound() {}                                            // 0x0050B640. PORT
  myGet1AlpoByAdj() { return null; }                                 // 0x0052F450. PORT
  pushCatLayeredAction() {}                                          // 0x0051A630. PORT
  // PetSprite::RemoveRootedSprites 0x0051E0A0 (vslot 0x964)
  removeRootedSprites(lst) { return lst.filter((s) => !this.getRootedOf(s)); }
  removeSpritesWeDontKnowAbout(lst) { return lst.filter((s) => this.doIKnowOfSprite(s)); }   // 0x0051DEE0
  // Match::ScreenList 0x00545B50(pfvector &, false): the sprites whose ScreenAlpo is non-NULL
  screenList(match, lst) {
    if (lst.length === 0) return [...lst];
    return lst.filter((sp) => match.screenAlpo(sp) !== null);
  }
  shl2b0() { return 0; }                                             // g_ShlGlobals+0x2B0. PORT
  targetSpriteVslot38() {}                                           // pet+0x4AF0 vslot 0x38. PORT
}
// the class attributes (prototype data)
Object.assign(FilterMixin.prototype, {
  PORT_BIORHYTHM: 0x32,          // PORT: every biorhythm
  PORT_SHL_30: 1,                // PORT: g_ShlGlobals+0x30 without a script VM env
  PORT_AREA_ADJ_REGIONS: {},     // the self-test pet's area regions (none; Brain: the scene's)
  f3E08: 0,                      // PORT: [pet+0x3E08]
  f3ED9: 0,                      // PORT: byte [pet+0x3ED9] (Hairball)
  f3EA4: 0,                      // PORT: byte pet+0x3EA4
});

// Install on a Brain class: FilterMixin only fills the names the class
// lacks; GetSpriteRelationship becomes FilterMixin's (a Relationship record).
export function installFilters(cls) {
  const proto = cls.prototype;
  const src = FilterMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor' || k in proto) continue;
    Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  proto.getSpriteRelationship = src.getSpriteRelationship;
}

// ------------------------------------------------------------------------------------------------
// MCIFilter and the "multi-character interaction" goals

// PetSprite::MCIFilter 0x004EF5A0 (vslot 0x80C); `a` is the caller's out value so far
export function mciFilter(b, goalIndex, context, event, sp1, sp2, rr, ev2, a = -1) {
  if (context !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.isThisAPet(sp2)) return null;
  if (b.alreadyInvolvedWith(sp2, event, 0)) return null;
  const adult = b.amIAnAdultToYou(sp2) || b.amIAnAdultToYouOf(sp2, b.sprite);
  if (rr.mode !== 1) {
    if (adult) {
      if (rr.mode === 0) return null;
    } else if (rr.mode === 2) return null;
  }
  if (ev2 === -1 && event >= 0x18 && event <= 0x25) {
    const gid = b.activeGoalIdOf(sp2);
    const reg = b.gm.registry;
    if (gid < 0 || gid >= reg.goalCount()) return null;
    const g = reg.goal(gid);
    if (g === null || g.index !== goalIndex) return null;
    ev2 = event;
  } else if (event !== ev2 && event !== 0x13) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!adult) {
    if (!b.matchRelationships(sp2, rr, event !== ev2)) return null;
  }
  const att = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(rr.lo1 >= 1 ? 100 : 0, 100), sp2);
  let k = 1.0;
  if (event === 0x13) {
    if (!b.percentChance(b.chanceOfInteractingWithNearbyPet())) return null;
    k = 10.0;
    a = 1;
  } else if (event === ev2) {
    k = 10.0;
    a = 0;
  }
  const m = b.matchAttitude(new DataValue(100, 100), 2);
  const w = ftol((cDiv(att, 3) + m) * k);
  return [w, 0x62, sp1, sp2, a, -1, -1];
}

// The plain MCIFilter wrappers: gate, then MCIFilter(Goal+0x20, ..., rr, ev2)
function mci(gid, rr, ev2 = -1) {
  return (b, context, event, sp1, sp2) => {
    if (!gate(b, gid)) return null;
    return mciFilter(b, gid, context, event, sp1, sp2, rr, ev2);
  };
}
const RR = (...a) => new RelationshipRange(...a);
export const goalAdultAndChildTogetherFilter = mci(2, RR(1, 0, 1, 0, 2));   // 0x004D4160
export const goalBattEyesFilter = mci(4, RR(2, 1, 2, 3, 0));                // 0x004D4B10
export const goalBondWithBuddyFilter = mci(6, RR(2, 0, 2, 0, 1));           // 0x004D5400
export const goalChaseFlirtFilter = mci(13, RR(2, 1, 2, 2, 0));             // 0x004D77B0
export const goalCircleTogetherFilter = mci(16, RR(2, 1, 2, 2, 0));         // 0x004D8790
export const goalComfortPetFilter = mci(19, RR(1, 0, 1, 0, 2));             // 0x004D90B0
export const goalDealWithEnemyFilter = mci(20, RR(0, 0, 0, 0, 0));          // 0x004D92C0
export const goalGivingGiftsTogetherFilter = mci(31, RR(2, 1, 2, 2, 1));    // 0x004DC0D0
export const goalGroomOtherFilter = mci(40, RR(2, 2, 2, 3, 1));             // 0x004DDA00
export const goalIdleWithPetFilter = mci(45, RR(1, 0, 1, 0, 1));            // 0x004DEAF0
export const goalLickNosesFilter = mci(50, RR(2, 2, 2, 3, 0));              // 0x004DFDA0
export const goalLookAtLoverFilter = mci(53, RR(2, 1, 2, 3, 0));            // 0x004E00F0
export const goalLoveEyesFilter = mci(54, RR(2, 2, 2, 3, 0));               // 0x004E02E0
export const goalRunAwayFlirtFilter = mci(81, RR(2, 1, 2, 2, 0));           // 0x004E6CE0
export const goalScarePetFilter = mci(83, RR(0, 0, 0, 0, 0));               // 0x004E7870
export const goalShowOffFilter = mci(85, RR(2, 2, 2, 2, 0));                // 0x004E80B0
export const goalSleepTogetherFilter = mci(88, RR(2, 2, 2, 3, 1));          // 0x004E9500
export const goalSniffPetFilter = mci(90, RR(2, 1, 2, 2, 0));               // 0x004E9AF0

// GoalCatFight::Filter 0x004D6150
export function goalCatFightFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 11)) return null;
  if (!b.getIsCatz()) return null;
  if (isNullPtr(sp2)) return null;
  if (!b.getIsCatzOf(sp2)) return null;
  if (event >= 0x18 && event <= 0x25) return null;
  return mciFilter(b, 11, context, event, sp1, sp2, RR(0, 0, 0, 0, 0), -1, 1);
}

// GoalGreetPet::Filter 0x004DCCA0: the event test comes before the gate
export function goalGreetPetFilter(b, context, event, sp1, sp2) {
  if (event < 0x18 || event > 0x25) return null;
  if (!gate(b, 34)) return null;
  return mciFilter(b, 34, context, event, sp1, sp2, RR(-1, 0, -1, 0, 1), -1);
}

// GoalMate::Filter 0x004E0EA0
export function goalMateFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 57)) return null;
  if (b.cursorF3cc4() > 0x20D0) return null;
  if (b.petzinfoF5bb8c() !== 0) return null;
  if (b.f4904 !== -1) return null;
  if (b.amIHostChar()) return null;
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  const r = mciFilter(b, 57, context, event, sp1, sp2, RR(2, 4, 2, 4, 0), -1);
  if (r === null) return null;
  return [Math.imul(r[0], 20), ...r.slice(1)];
}

// GoalNipAtPet::Filter 0x004E28B0
export function goalNipAtPetFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 65)) return null;
  if (b.getAdjValue(1) !== 1) return null;
  return mciFilter(b, 65, context, event, sp1, sp2, RR(1, 0, 2, 0, 0), -1);
}

// GoalWrestlePet::Filter 0x004EF160
export function goalWrestlePetFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 108)) return null;
  if (event >= 0x18 && event <= 0x25) return null;
  return mciFilter(b, 108, context, event, sp1, sp2, RR(0, 0, 1, 0, 0), -1, 1);
}

// ================================================================================================
// The per-goal Filters, in registry order

// Personality(vslot 0x2F0)::MatchAttitude(DataValue(value, spread), trait) 0x004CE060
const ma = (b, value, spread, trait) => b.matchAttitude(new DataValue(value, spread), trait);

// `sp1 != NULL && (sp1->GetAdjValue(0) == 4 || == 5)` (two calls)
export function adj04or05(b, sp1) {
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return true;
    if (b.getAdjValueOf(sp1, 0) === 5) return true;
  }
  return false;
}
// g_ShlGlobals+0x2B; false when g_ShlGlobals is NULL
const shlB2b = (b) => b.shl !== null && b.shl !== undefined && !!b.shl.b2B;
// `sp1 == g_EmptySprite ? 0 : MatchAttitude(DataValue(100, 100), sp1)`
export const attDv100 = (b, sp1) => (sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1));

// GoalAffectionToCursor::Filter 0x004D43F0
export function goalAffectionToCursorFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 3)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (b.shl2b()) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (adj04or05(b, sp1)) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
  } else {
    sp2 = b.cursorSprite;
  }
  if (!b.iFeelOkAbout(sp2)) return null;
  if (b.iFeelFinickyAbout(sp2)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  const prio = 0x4B;
  const e = ma(b, 0, 0x96, 2) + ma(b, 100, 0x4B, 7);
  const x = ma(b, 100, 0x32, 3) + ma(b, 100, 0x32, 9);
  const w = cDiv(e, 2) + cDiv(att, 3) + cDiv(x, 6);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalBeOnLedge::Filter 0x004D4D00
export function goalBeOnLedgeFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 5)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.f4904 !== -1) return null;
  if (adj04or05(b, sp1)) return null;
  if (context === 0 && event !== 0x3E) return null;
  let k = 1.0;
  if (isEmpty(sp1)) {
    sp1 = EMPTY;
  } else {
    if (b.getAdjValue(1) === 1) return null;
    if (b.getAdjValueOf(sp1, 2) !== 0x17) return null;
  }
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    sp2 = EMPTY;
    k = 0.5;
  } else {
    sp2 = EMPTY;
  }
  let prio;
  if (event === 0x3E) {
    const r = (b.rand() >> 2) % 100;
    k = k * 1.5;                                   // double 0x0059BF40
    prio = 0x63 + (r >= 0x32 ? 1 : 0);
  } else {
    prio = 0x4B;
  }
  const a = 0;
  let w;
  if (b.getAdjValue(1) === 0) {
    const e = ma(b, 100, 0x46, 0) + ma(b, 100, 100, 5);
    const s = ma(b, 100, 0x32, 2);
    w = cDiv(e, 2) + cDiv(s, 3);
  } else {
    if (b.getTraitValue2(b.sprite, 3) <= 0x4B) return null;
    if (b.getTraitValue2(b.sprite, 5) <= 0x4B) return null;
    const e = ma(b, 100, 0x46, 0) + ma(b, 100, 0x19, 3) + ma(b, 100, 0x19, 5);
    w = cDiv(e, 3);
  }
  w = ftol(w * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, a, -1, -1];
}

// GoalBurySprite::Filter 0x004D5870
export function goalBurySpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 9)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (adj04or05(b, sp1)) return null;
  if (b.areaAdjRegionCount(0) === 0) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getIsMiceOf(sp1)) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
  } else {
    sp1 = b.findBuryToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  let k = 1.0, bonus = 0, prio;
  if (!isEmpty(sp2)) {
    if (sp2 === b.cursorSprite) { sp2 = EMPTY; k = 0.25; } else if (event !== 0x3C) return null;
  } else {
    sp2 = EMPTY;
  }
  if (event === 0x3C) { bonus = 0xBB8; prio = 0x63; } else if (context !== 0 || promptEvent(event)) prio = 0x4B;
  else prio = 0x19;
  const e = ma(b, 100, 0x32, 1) + ma(b, 100, 0x32, 0);
  const s = ma(b, 0, 0x32, 4);
  let w = cDiv(e, 2) + (cDiv(att, 3) + bonus + cDiv(s, 3));
  w = ftol(w * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalCatNap::Filter 0x004D6440
export function goalCatNapFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 12)) return null;
  if (![2, 3].includes(context)) return null;
  if (b.shl30() === 0) return null;
  if (b.getAdjValue(1) === 1) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  if (b.getPetBiorhythm2(0) > 0x50) return null;
  const prio = 0x4B;
  const e = ma(b, 0, 0x32, 0) + ma(b, 100, 0x32, 7);
  const s = ma(b, 0, 0x32, 2);
  const w = cDiv(e, 2) + cDiv(s, 3);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalChaseSprite::Filter 0x004D79A0 (an inlined MCIFilter variant)
export function goalChaseSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 14)) return null;
  if (context !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (adj04or05(b, sp1)) return null;
  if (!b.isThisAPet(sp2)) return null;
  if (b.alreadyInvolvedWith(sp2, event, 0)) return null;
  const rr = RR(0, 0, 0, 0, 0);
  const adult = b.amIAnAdultToYou(sp2) || b.amIAnAdultToYouOf(sp2, b.sprite);
  if (!b.matchRelationshipRangeCheck(rr, adult)) return null;
  if (event !== 0x23 && event !== 0x13) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!adult) {
    if (!b.matchRelationships(sp2, rr, event !== 0x23)) return null;
  }
  const att = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(0, 100), sp2);
  let a;
  if (b.getAdjValue(1) === 1 && event === 0x23) {
    a = 0;
  } else {
    if (event !== 0x13) return null;
    const chance = b.chanceOfInteractingWithNearbyPet();
    if ((b.rand() >> 2) % 100 >= chance) return null;
    a = 1;
  }
  const prio = 0x62;
  const m = ma(b, 100, 100, 2);
  const w = ftol((cDiv(att, 3) + m) * 10.0);         // double 0x00599198
  if (w === 0) return null;
  return [w, prio, sp1, sp2, a, -1, -1];
}

// GoalChewOnSprite::Filter 0x004D8060
export function goalChewOnSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 15)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (adj04or05(b, sp1)) return null;
  let k = 1.0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 0x13) >= 0x32) k = 2.0;
  } else {
    sp1 = b.findChewToy();
    if (sp1 === null) return null;
  }
  if (sp1 === null) return null;                     // the NULL test again (0x004D820C)
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    sp2 = EMPTY;
    k = k * 0.5;                                     // k_dHalf 0x005982F8
  } else {
    sp2 = EMPTY;
  }
  let prio;
  if (context === 0 && !promptEvent(event)) prio = 0x19;
  else prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  const m = ma(b, 0x1E, 0x32, 0);
  if (b.getAdjValue(1) === 1 && b.getPetBiorhythm2(8) === 0x64 && b.getTraitValue2(b.sprite, 0) < 0x14) {
    k = k * 3.0;                                     // double 0x0059C110
  }
  const w = ftol((cDiv(att, 3) + m) * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalClimbWall::Filter 0x004D8980
export function goalClimbWallFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 17)) return null;
  if (![2, 3].includes(context)) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (!b.areaGetHasClimbableWalls()) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const e = ma(b, 100, 0x4B, 5) + ma(b, 100, 0x4B, 0);
  const w = cDiv(e, 2);
  if (w === 0) return null;
  return [w, 0x4B, sp1, sp2, 0, -1, -1];
}

// GoalDefendToy::Filter 0x004D9580
export function goalDefendToyFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 22)) return null;
  if (context !== 0) return null;
  if (event !== 0x2A) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (adj04or05(b, sp1)) return null;
  if (!b.isThisAPet(sp2)) return null;
  const rr = RR(0, 0, 1, 0, 0);
  const adult = b.amIAnAdultToYou(sp2) || b.amIAnAdultToYouOf(sp2, b.sprite);
  if (!b.matchRelationshipRangeCheck(rr, adult)) return null;
  if (isEmpty(sp1)) return null;
  if (!adult) {
    if (!b.matchRelationships(sp2, rr, false)) return null;
  }
  return [0x2710, 0x63];
}

// GoalDigUpSprite::Filter 0x004D97E0
export function goalDigUpSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 23)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.shl30() === 0) return null;
  if (adj04or05(b, sp1)) return null;
  if (!isEmpty(sp1)) {
    if (b.getAdjValueOf(sp1, 2) !== 0x10) return null;
    sp2 = sp1;
    sp1 = EMPTY;
  } else {
    sp1 = EMPTY;
  }
  if (!isEmpty(sp2)) {
    if (b.getAdjValueOf(sp2, 2) !== 0x10) return null;
  } else {
    sp2 = b.getHoleToDigUp();
    if (sp2 === null) return null;
  }
  const prio = context === 0 && !promptEvent(event) ? 0x19 : 0x4B;
  const e = ma(b, 100, 0x32, 1) + ma(b, 0x4B, 0x32, 0);
  const x = ma(b, 100, 0x32, 4) + ma(b, 100, 0x32, 0xA);
  const w = cDiv(e, 2) + cDiv(x, 6);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalEat::Filter 0x004D9D20
export function goalEatFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 24)) return null;
  if (![0, 1, 3].includes(context)) return null;
  if (b.shl30() === 0) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  const bio1 = b.getPetBiorhythm2(1);
  let att = 0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1) && !b.getRootedOf(sp1)) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 0xC) <= 0x32) return null;
    if (!b.iFeelOkAbout(sp1)) return null;
    if (bio1 > 0xA && b.getSpriteHoldingSprite1(sp1) !== b.cursorSprite) {
      if (b.iFeelFinickyAbout(sp1)) return null;
    }
    if (sp1 !== EMPTY) att = b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  } else {
    sp1 = b.findSomethingToEat();
    if (sp1 === null) return null;
  }
  if (isEmpty(sp2)) sp2 = EMPTY;
  else if (sp1 === EMPTY) return null;
  const bio0 = b.getPetBiorhythm2(0);
  const bowl = ptr(sp1) && b.getAdjValueOf(sp1, 7) === 0xE;
  let prio, k;
  if (bio1 < 0xA && bio0 > 0xA && !bowl) {
    prio = 0x63; k = 10.0;
  } else if (bio1 < 0x5F && b.getSpriteHoldingSprite1(sp1) === b.cursorSprite && !bowl) {
    prio = 0x62; k = 10.0;
  } else if (b.isThisATrainableTreat(sp1)) {
    if (![3, 5, 6, 0x13, 0x15].includes(event)) return null;   // jump table 0x004DA254
    if (b.meetFoodFinickinessRequirement(sp1)) {
      const tok = b.getActiveGoalToken();
      if (tok.goal === 7 && tok.sp1 === sp1) { prio = 0x4B; k = 1.0; } else { prio = 0x63; k = 10.0; }
    } else {
      prio = 0x4B; k = 1.0;
    }
  } else if (bio1 < 0x14) {
    prio = 0x4B; k = 1.0;
  } else {
    return null;
  }
  const w = ftol((cDiv(att, 3) + 0x32) * k);
  return w ? [w, prio, sp1, sp2, -1, -1, -1] : null;
}

// GoalFierceInfant::Filter 0x004DA9F0: the gate refuses the pet that f4904 asks for [ORIG-BUG OB-360]
export function goalFierceInfantFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 28)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.f4904 === -1) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = b.getCloseToy(null);
  if (isEmpty(sp1)) return null;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  return [100, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalFollowSprite::Filter 0x004DAD10
export function goalFollowSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 29)) return null;
  if (![0, 3].includes(context)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1) && !b.getRootedOf(sp1)) return null;
  } else if (!isEmpty(sp2)) {
    sp1 = sp2;
  } else {
    sp1 = b.cursorSprite;
  }
  const speed = b.getSpriteSpeed1(sp1);
  const notNull = ptr(sp1);
  const flagA = notNull && b.getAdjValueOf(sp1, 0x22) >= 0x32 && speed > 0;
  const dv = b.getSpriteAttitude(0x1C);
  const flagB = notNull && b.getAdjValueOf(sp1, 0x22) > 0 && b.getAdjValueOf(sp1, 0x1C) > 0 && dv.center() >= 0x32;
  const rr = RR(1, 0, 2, 1, 1);
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  if (b.isThisAPet(sp1)) {
    if (!b.matchRelationships(sp1, rr, 1)) return null;
  }
  let k;
  if ((flagA && b.getAdjValue(1) === 0) || flagB) {
    k = 3.0;
    sp2 = EMPTY;
  } else {
    k = speed > 0 ? 0.5 : 0.1;                       // k_dHalf / 0x00599720
  }
  if (b.getRootedOf(sp1)) {
    if (b.didGoalRecently(29, flagB ? 60 : 180)) {   // Goal+0x20
      if (((b.rand() >> 2) % 100) < 0x5F) return null;
    }
  }
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  sp2 = EMPTY;
  const prio = context !== 0 || promptEvent(event) ? 0x4B : 0x19;
  const a = (flagA || flagB) ? b.f3E08 * 2 : b.f3E08;
  const cat = b.getAdjValue(1) === 0;
  const r = (b.rand() >> 2) % 100;
  const bb = r >= (cat ? 0x32 : 0x50) ? 0x1B : 1;
  const c = 0;
  let m = b.matchAttitude(new DataValue(100, 100), 3);
  m += b.matchAttitude(new DataValue(100, 0x32), 1);
  m += b.matchAttitude(new DataValue(0x32, 0x32), 2);
  const m10 = b.matchAttitude(new DataValue(100, 0x32), 0xA);
  const w = ftol((cDiv(m, 3) + cDiv(att, 3) + cDiv(m10, 3)) * k);
  return w ? [w, prio, sp1, sp2, a, bb, c] : null;
}

// GoalGiveGiftSolo::Filter 0x004DB720
export function goalGiveGiftSoloFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 30)) return null;
  if (![0, 3].includes(context)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  const rr = RR(2, 0, 2, 2, 1);
  if (!isEmpty(sp2)) {
    if (!b.iFeelOkAbout(sp2)) return null;
    if (b.iFeelFinickyAbout(sp2)) return null;
    if (b.isThisAPet(sp2)) {
      if (!b.matchRelationships(sp2, rr, 1)) return null;
    }
  } else {
    sp2 = b.findFetchPartner();
    if (sp2 === null) return null;
  }
  const att = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp2);
  let prio = 0x4B;
  if (!isEmpty(sp1)) return null;
  const isPet = b.isThisAPet(sp2);
  const rel = b.getSpriteRelationship(sp2);
  let k = 1.0;
  if (isPet && b.amIAnAdultToYou(sp2)) {
    sp1 = b.findChildToy(); k = 10.0; prio = 0x62;
  } else if (isPet && rel.f8 === 2 && rel.fC >= 1) {
    sp1 = b.findRomanticToy(); k = 5.0;
  } else if (b.getTraitValue2(b.sprite, 1) === 0x64 && b.getTraitValue2(b.sprite, 2) < 0x1E) {
    sp1 = b.findPlayToy(); k = 3.0;
  } else if (b.getTraitValue2(b.sprite, 9) > 0x4B) {
    sp1 = b.findGroomVanityToy(); k = 3.0;
  } else if (b.getTraitValue2(b.sprite, 7) > 0x4B && ((b.rand() >> 2) % 100) < 0x4B) {
    sp1 = b.findSweetKindToy(); k = 1.5;
  } else {
    sp1 = b.findPlayToy();
  }
  if (sp1 === null) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  const m2 = b.matchAttitude(new DataValue(0, 0x4B), 2);
  const m7 = b.matchAttitude(new DataValue(100, 0x4B), 7);
  const m3 = b.matchAttitude(new DataValue(100, 0x32), 3);
  const w = ftol((cDiv(m3, 3) + cDiv(att, 3) + cDiv(m2 + m7, 2)) * k);
  return w ? [w, prio, sp1, sp2, -1, -1, -1] : null;
}

// GoalGravityGame::Filter 0x004DC510
export function goalGravityGameFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 33)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
    if (b.isThisAPet(sp1)) return null;
  } else {
    sp1 = b.findPlayToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  let k;
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    k = 0.5;
  } else {
    k = 1.0;
  }
  sp2 = EMPTY;
  const m = b.matchAttitude(new DataValue(100, 100), 1) + b.matchAttitude(new DataValue(100, 100), 5);
  const w = ftol((cDiv(att, 3) + cDiv(m, 2)) * k);
  return w ? [w, 0x4B, sp1, sp2, 0, -1, -1] : null;
}

// GoalGroom::Filter 0x004DD1C0
export function goalGroomFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 38)) return null;
  if (![1, 3].includes(context)) return null;
  if (b.shl30() === 0) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  let bio5 = b.getPetBiorhythm2(5);
  if (b.shl.b2B) bio5 = 0;                           // g_ShlGlobals != NULL && +0x2B
  const prio = bio5 <= 0x5A ? 0x4B : 0x62;
  let base;
  if (bio5 > 0x46) {
    base = 0x64;
  } else {
    if (context === 1 && ((b.rand() >> 2) % 100) < 0x5A) return null;
    base = b.getAdjValue(1) === 0 ? 0x32 : 0x19;
  }
  const w = b.matchAttitude(new DataValue(100, 0x4B), 9) + base;
  return w ? [w, prio, sp1, sp2, -1, -1, -1] : null;
}

// GoalGroomCapturedSprite::Filter 0x004DD540
export function goalGroomCapturedSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 39)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (b.f4904 === -1) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  const dep = b.findPetByDependentId(b.f4904);
  if (!b.getIsNewbornOf(dep)) return null;          // TBD: NULL dep crashes the original
  if (!isEmpty(sp2)) {
    if (sp2 !== dep) return null;
  } else {
    sp2 = dep;
  }
  return [100, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalHairball::Filter 0x004DDBA0
export function goalHairballFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 41)) return null;
  if (![1, 3].includes(context)) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.getIsDogz() && !b.getIsCatz()) return null;
  if (!b.f3ED9) return null;
  if (((b.rand() >> 2) % 100) >= 5) {
    if (b.f3E20 >= 0x1A4) return null;
    if (((b.rand() >> 2) % 100) >= 0x19) return null;
  }
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  let total, n, base;
  if (b.getTraitValue2(b.sprite, 0xB) > 0) { total = b.matchAttitude(new DataValue(100, 0x4B), 0xB); n = 1; base = 0; } else { total = 0; n = 0; base = 0xC8; }
  const k = b.getPetBiorhythm2(3) > 0xA ? 3.0 : 1.0;   // PetzInfo+0x9B0 XBrain 3, inlined
  const w = ftol(((n ? cDiv(total, n) : 0) + base) * k);
  return w ? [w, 0x63, sp1, sp2, -1, -1, -1] : null;
}

// GoalMothering::Filter 0x004E11C0 and GoalMotheringGroom::Filter 0x004E1540 (identical code)
function motheringFilter(b, gid, context, event, sp1, sp2) {
  if (!gate(b, gid)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (b.f4904 === -1) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  const dep = b.findPetByDependentId(b.f4904);
  if (isEmpty(sp2)) sp2 = nullIfNone(dep);            // NULL (not g_EmptySprite) when that pet is not out
  else if (sp2 !== dep) return null;
  return [0x64, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalHoardSprites::Filter 0x004DDF90
export function goalHoardSpritesFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 42)) return null;
  if (context !== 2) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const w = b.matchAttitude(new DataValue(100, 0x32), 0xC);
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalInBasket::Filter 0x004DED00
export function goalInBasketFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 46)) return null;
  if (context !== 0) return null;
  if (!b.amIOkToDoStuff() && b.f4904 === -1) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (isEmpty(sp1)) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (!b.isBasketLikeOf(sp1)) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const m7 = b.matchAttitude(new DataValue(100, 0x4B), 7);
  const m3 = b.matchAttitude(new DataValue(0, 0x32), 3);
  const w = cDiv(att, 3) + (m7 + cDiv(m3, 3));
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalJumpThroughHoop::Filter 0x004DF860
export function goalJumpThroughHoopFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 49)) return null;
  if (context !== 0) return null;
  if (!b.amIOkToDoStuff() && b.f4904 === -1) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  if (isEmpty(sp1)) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== 0x28) return null;
  if (!b.isSpriteBeingHeldByCursor1(sp1)) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 0x32), sp1);
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
  } else {
    sp2 = b.cursorSprite;
  }
  const m5 = b.matchAttitude(new DataValue(100, 0x32), 5);
  const m10 = b.matchAttitude(new DataValue(100, 0x32), 10);
  const k = b.areaAdjRegionCount(10) > 0 ? 3.0 : 1.0;   // double 0x0059C110 / 1.0
  const w = ftol((cDiv(att, 3) + (m5 + cDiv(m10, 3))) * k);
  return [w, 0x63, sp1, sp2, -1, -1, -1];
}

// GoalLureMouse::Filter 0x004E0480
export function goalLureMouseFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 55)) return null;
  if (context !== 0 && context !== 2) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  if (b.getTraitValue2(b.sprite, 10) <= 0x62) return null;
  if (context === 0 && event !== 0x13) return null;
  if (isEmpty(sp1)) {
    const lst = b.areaCollectHosts(adjMatch([7, 0, 7]), 2, 0);
    const n = lst.length;
    if (n === 0) return null;
    sp1 = lst[(b.rand() >> 2) % n];
  }
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 7) !== 7) return null;
  if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const w = b.matchAttitude(new DataValue(100, 100), 10);
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalMarkTerritory::Filter 0x004E0B50
export function goalMarkTerritoryFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 56)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const m2 = b.matchAttitude(new DataValue(0x32, 0x32), 2);
  const m7 = b.matchAttitude(new DataValue(0x32, 0x32), 7);
  return [cDiv(m2 + m7, 2), 0x19, sp1, sp2, -1, -1, -1];
}

export const goalMotheringFilter = (b, context, event, sp1, sp2) => motheringFilter(b, 59, context, event, sp1, sp2);
export const goalMotheringGroomFilter = (b, context, event, sp1, sp2) => motheringFilter(b, 60, context, event, sp1, sp2);

// GoalNaughty::Filter 0x004E1A30
export function goalNaughtyFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 62)) return null;
  if (context !== 2 && context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const w = b.matchAttitude(new DataValue(100, 0x32), 4);
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalNesting::Filter 0x004E1D90 (a faithful bug: FindSleepToy gets a fresh, empty list)
export function goalNestingFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 63)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (b.f4904 === -1) return null;
  if (!isEmpty(sp1)) {
    if (b.getAdjValueOf(sp1, 8) < 0x4B) return null;
    if (b.getAdjValueOf(sp1, 0x17) < 0x4B) return null;
  } else {
    adjMatch([0, 0, 6], [0x17, 1, 0x4B], [8, 1, 0x4B]);   // unused
    sp1 = b.findSleepToy([]);
    if (sp1 === null) return null;
  }
  const dep = b.findPetByDependentId(b.f4904);
  if (isEmpty(sp2)) sp2 = nullIfNone(dep);            // NULL (not g_EmptySprite) when that pet is not out
  else if (sp2 !== dep) return null;
  if (b.getPetBiorhythm2(0) > 0x50) return null;
  return [0x50, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalNewbornWriggle::Filter 0x004E2470
export function goalNewbornWriggleFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 64)) return null;
  if (context !== 2 && context !== 3) return null;
  if (!b.getIsNewborn()) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  return [0x64, 0x63, sp1, sp2, -1, -1, -1];
}

// GoalNurse::Filter 0x004E2BA0
export function goalNurseFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 67)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (b.f4904 === -1) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  const dep = b.findPetByDependentId(b.f4904);
  if (!b.getIsNewbornOf(dep)) return null;
  if (isEmpty(sp2)) sp2 = dep;
  else if (sp2 !== dep) return null;
  return [0x64, 0x62, sp1, sp2, 1, -1, -1];
}

// GoalPlayFetch::Filter 0x004E3190
export function goalPlayFetchFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 70)) return null;
  if (context !== 0 && context !== 3) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (b.getTraitValue2(b.sprite, 0x10) < 0x32) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
    if (b.isThisAPet(sp1)) return null;
  } else {
    sp1 = b.findFetchToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att1 = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (isEmpty(sp2)) {
    sp2 = b.findFetchPartner();
    if (sp2 === null) return null;
  }
  if (!b.iFeelOkAbout(sp2)) return null;
  if (b.iFeelFinickyAbout(sp2)) return null;
  const att2 = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp2);
  let k = 1.0;
  if (b.getTraitValue2(b.sprite, 0x10) > 0x4B) k = event === 5 ? 3.0 : 1.5;   // 0x0059C110 / 0x0059BF40
  let prio;
  if (context === 0 && !promptEvent(event)) prio = 0x19;
  else prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  const m1 = b.matchAttitude(new DataValue(100, 0x4B), 1);
  const m0 = b.matchAttitude(new DataValue(100, 0x4B), 0);
  const m2 = b.matchAttitude(new DataValue(0, 0x32), 2);
  const t = cDiv(att1, 3) + (cDiv(att2, 3) + cDiv(m2, 3)) + cDiv(m1 + m0, 2);
  const w = ftol(t * k);
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalPlayWithSprite::Filter 0x004E3910
export function goalPlayWithSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 71)) return null;
  if (context !== 0 && context !== 3) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 2) === 0xB) {
      const pp = b.getPpomOf(sp1);
      if (pp !== null) sp1 = pp;
    }
  }
  let factor = 1.0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 0x1B) >= 0x32) factor = b.getAdjValue(1) === 0 ? 2.5 : 1.5;   // 0x0059C118 / 0x0059BF40
    else if (b.getAdjValueOf(sp1, 0x24) > 0x32) factor = 10.0;
    else if (b.getAdjValueOf(sp1, 0xB) > 0x28 && b.getAdjValueOf(sp1, 0xC) < 0x64) factor = 1.5;
  } else {
    sp1 = b.findPlayToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = attDv100(b, sp1);
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    sp2 = EMPTY;
    factor *= 0.5;                                   // k_dHalf 0x005982F8
  } else {
    sp2 = EMPTY;
  }
  let prio;
  if (b.getAdjValueOf(sp1, 0x24) > 0x32 && !shlB2b(b)) prio = 0x63;
  else if (context !== 0 || promptEvent(event)) prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  else prio = 0x19;
  const m1 = b.matchAttitude(new DataValue(100, 0x4B), 1);
  const m0 = b.matchAttitude(new DataValue(100, 0x4B), 0);
  const m2 = b.matchAttitude(new DataValue(0, 0x32), 2);
  const s = cDiv(att, 3) + cDiv(m2, 3) + cDiv(m1 + m0, 2);
  const w = ftol(s * factor);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalPropUsed::Filter 0x004E4530
export function goalPropUsedFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 73)) return null;
  if (context !== 0) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (event !== 0x11 && event !== 0x12) return null;
  if (isEmpty(sp1)) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = attDv100(b, sp1);
  if (sp2 === null) sp2 = EMPTY;                     // NULL test only
  const prio = 0x62 + ((b.rand() >> 2) % 100 >= 0x3C ? 1 : 0);
  const m10 = b.matchAttitude(new DataValue(100, 0x4B), 10);
  const m2 = b.matchAttitude(new DataValue(0, 0x64), 2);
  const w = m10 + cDiv(m2, 3) + cDiv(att, 3);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalPushWithNose::Filter 0x004E4A70
export function goalPushWithNoseFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 74)) return null;
  if (context !== 3 && context !== 2) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (b.getIsAdult()) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) > 0x50) return null;
    if (sp1 === b.cursorSprite) return null;
  } else {
    sp1 = b.findSmallDesktopToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = attDv100(b, sp1);
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  let bonus = 0, m10;
  if (!b.getIsInfant()) {
    bonus = 0x19;
    m10 = b.matchAttitude(new DataValue(0, 0x32), 10);
  } else {
    m10 = b.matchAttitude(new DataValue(100, 0x32), 10);
  }
  const m1 = b.matchAttitude(new DataValue(100, 0x4B), 1);
  const w = cDiv(att, 3) + bonus + cDiv(m10, 3) + m1;
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalPutToBed::Filter 0x004E51B0 (original bug: FindSleepToy gets a fresh empty list)
export function goalPutToBedFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 75)) return null;
  if (context !== 3) return null;
  if (b.shl30() === 0) return null;
  if (b.f4904 === -1) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) {
    if (b.getAdjValueOf(sp1, 8) < 0x4B) return null;
    if (b.getAdjValueOf(sp1, 0x17) < 0x4B) return null;
  } else {
    sp1 = b.findSleepToy([]);
    if (sp1 === null) return null;
  }
  const baby = b.findPetByDependentId(b.f4904);   // inlined g_PetSpriteList scan (+0x3698)
  if (baby === null || !b.getIsNewbornOf(baby)) return null;
  if (!isEmpty(sp2)) {
    if (sp2 !== baby) return null;
  } else {
    sp2 = baby;
  }
  return [100, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalRideOnSprite::Filter 0x004E5CF0
export function goalRideOnSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 78)) return null;
  if (context !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  let factor = 1.0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 0x23) !== 0x64) return null;
    if (b.getSpriteSpeed1(sp1) > 0) factor = 2.0;
  } else {
    sp1 = b.findRideableToy();
    if (sp1 === null) return null;
    if (b.isSpriteInContainer1(sp1)) return null;
  }
  if (b.getAdjValueOf(sp1, 0x23) === 0x64) factor = factor + factor;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = attDv100(b, sp1);
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    sp2 = EMPTY;
    factor *= 0.5;                                   // k_dHalf 0x005982F8
  } else {
    sp2 = EMPTY;
  }
  let prio;
  if (promptEvent(event)) prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  else prio = 0x19;
  const m5 = b.matchAttitude(new DataValue(100, 100), 5);
  const m0 = b.matchAttitude(new DataValue(100, 100), 0);
  const w = ftol((cDiv(att, 3) + cDiv(m5 + m0, 2)) * factor);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalRollOnGround::Filter 0x004E63C0
export function goalRollOnGroundFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 79)) return null;
  if (context !== 0 && context !== 3 && context !== 2) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (context === 0 && event !== 0x3D) return null;
  if (!isEmpty(sp1)) return null;
  if (b.areaAdjRegionCount(8) === 0) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) {
    if (event !== 0x3D) return null;
  } else {
    sp2 = EMPTY;
  }
  let prio, bonus;
  if (context === 0 && event === 0x3D) { prio = 0x63; bonus = 0xBB8; } else { prio = 0x4B; bonus = 0; }
  const m0 = b.matchAttitude(new DataValue(100, 100), 0);
  const factor = context === 3 ? 2.0 : 1.0;          // double 0x0059C120
  const w = ftol((bonus + m0) * factor);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalRunAround::Filter 0x004E67B0
export function goalRunAroundFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 80)) return null;
  const z = ptr(sp1) && b.getAdjValueOf(sp1, 2) === 0x24;
  if (context !== 3 && context !== 2) {
    if (context !== 0 || !z) return null;
  }
  if (!b.amIOkToDoStuff()) return null;
  let a = -1;
  let t45 = false;
  if (ptr(sp1)) t45 = b.getAdjValueOf(sp1, 0) === 4 || b.getAdjValueOf(sp1, 0) === 5;
  if (t45 && !z) return null;
  let prio, total, n;
  if (z) {
    if (b.getTraitValue2(b.sprite, 3) < 0x32) return null;
    sp1 = EMPTY;
    a = 0x24;
    prio = 0x63;
    total = b.matchAttitude(new DataValue(100, 100), 3);
    n = 1;
  } else {
    if (b.didGoalRecently(80, 0xB4)) {              // Goal+0x20, 180 s
      if ((b.rand() >> 2) % 100 < 0x5F) return null;
    }
    if (!isEmpty(sp1)) return null;
    if (b.areaAdjRegionCount(4) === 0) return null;
    sp1 = EMPTY;
    prio = 0x4B;
    total = 0; n = 0;
  }
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  total += b.matchAttitude(new DataValue(100, 100), 0);
  n += 1;
  const factor = context === 3 ? 2.0 : 1.0;          // double 0x0059C120
  const w = ftol(cDiv(total, n) * factor);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, a, -1, -1];
}

// GoalRunAwayFromSprite::Filter 0x004E6ED0
export function goalRunAwayFromSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 82)) return null;
  const ev22 = event === 0x22;
  const z = ptr(sp1) && b.getAdjValueOf(sp1, 2) === 0x24;
  if (context !== 0) return null;
  if (!ev22 && !z) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4 || b.getAdjValueOf(sp1, 0) === 5) {
      if (!z) return null;
    }
  }
  const big = ptr(sp1) && b.getAdjValueOf(sp1, 0x24) > 0x32;
  let scared = b.getTraitValue2(b.sprite, 3) < 0x19;
  if (z) {
    if (scared || b.getAdjValue(1) === 0) {
      scared = true;
    } else if (b.getTraitValue2(b.sprite, 3) >= 0x32) {
      scared = false;
    } else {
      const p = b.mapTraitToRange(3, 0x32, 0);
      scared = (b.rand() >> 2) % 100 < p;
    }
  }
  if (isEmpty(sp1)) {
    if (isEmpty(sp2)) return null;
    sp1 = sp2;
  }
  let att = 0, total = 0, n = 0, bonus = 0, factor = 1.0, a = -1, prio;
  if (!z) {
    if (b.iFeelOkAbout(sp1) && !big && !scared && !ev22) return null;
    att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(0, 100), sp1);
    if (!b.iFeelOkAbout(sp1)) factor = 2.0;
    prio = promptEvent(event) ? 0x63 : 0x62;
    total = b.matchAttitude(new DataValue(0, 0x32), 3);
    n = 1;
  } else {
    const d = b.getDrawRect()[3] - b.shl2b0();
    let look;
    if (d > 0x12C) look = b.f3EA4 !== 0;
    else if ((b.rand() >> 2) % 100 >= 0x1E) look = false;
    else look = b.f3EA4 !== 0;
    const [x, y] = b.getDrawPointOf(sp1);
    b.targetSpriteVslot38(x, y);
    sp1 = b.f4AF0;
    if (!scared) {
      if (look) b.lookAtSprite1(sp1);
      return null;
    }
    prio = 0x63;
    a = 1;
    const catAction = () => {
      if (b.getAdjValue(1) === 0) b.pushCatLayeredAction(b.pickFrom2(0x5B1, 0x412), 1, 0);
      else b.mapAndPlayPetSound(0x18);
    };
    if (event === 0xE) {
      bonus = 0x2710;
      catAction();
    } else if (event === 0xD) {
      if (d < 0x1C2) {
        if (look) b.lookAtSprite1(sp1);
        return null;
      }
      if (b.getAdjValue(1) === 0) {
        bonus = 0x2710;
        if ((b.rand() >> 2) % 100 < 0x32) catAction();
      } else {
        total = b.matchAttitude(new DataValue(0, 0x32), 3);
        n = 1;
      }
    } else {
      return null;
    }
  }
  sp2 = EMPTY;
  const s = cDiv(att, 3) + (n ? cDiv(total, n) : 0) + bonus;
  const w = ftol(s * factor);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, a, -1, -1];
}

// -- the shared tails of SharpenClawsOnSprite / SniffSprite

// A region of the current area with rects: a toy found -> (rand() >> 2) % 100 >= pct keeps it;
// else a point of the region: (+0x4AF0)->vslot 0x38(rect[i].left, .top), sp1 = +0x4AF0
function toyOrRegionPoint(b, toy, region, pct) {
  const rects = b.getAdjRegion(region);
  if (rects.length > 0) {
    if (toy === null || ((b.rand() >> 2) % 100) < pct) {
      const i = (b.rand() >> 2) % rects.length;
      const r = rects[i];
      b.targetSpriteVslot38(r[0], r[1]);
      return b.f4AF0;
    }
  }
  if (toy === null) return null;
  return toy;
}
// sp2 empty -> [g_EmptySprite, 1.0]; the cursor -> [g_EmptySprite, 0.5]; else null
function sp2EmptyOrCursor(b, sp2) {
  if (isEmpty(sp2)) return [EMPTY, 1.0];
  if (sp2 === b.cursorSprite) return [EMPTY, 0.5];
  return null;
}
// sp1 != +0x4AF0: IFeelOKAbout / not IFeelFinickyAbout, att; the point sprite: 0. null = weight 0
function attUnlessPoint(b, sp1) {
  if (sp1 === b.f4AF0) return 0;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  if (sp1 === EMPTY) return 0;
  return b.matchAttitudeSprite(new DataValue(100, 100), sp1);
}
// `sp1 pointer != NULL: adj 0 of sp1 is not 4 and not 5`; false = weight 0
function sp1NotType45(b, sp1) {
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return false;
    if (b.getAdjValueOf(sp1, 0) === 5) return false;
  }
  return true;
}

// GoalSharpenClawsOnSprite::Filter 0x004E7A10
export function goalSharpenClawsOnSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 84)) return null;
  if (context !== 0 && context !== 3) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!sp1NotType45(b, sp1)) return null;
  if (!b.getIsCatz() && !b.getIsDogz()) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) < 0x64) return null;
  } else {
    const toy = b.findSharpenableToy();
    sp1 = toyOrRegionPoint(b, toy, 9, 0x28);
    if (sp1 === null) return null;
  }
  const att = attUnlessPoint(b, sp1);
  if (att === null) return null;
  const r = sp2EmptyOrCursor(b, sp2);
  if (r === null) return null;
  let k;
  [sp2, k] = r;
  let prio;
  if (context === 0 && !promptEvent(event) && sp1 !== b.f4AF0) prio = 0x19;
  else prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  const m = b.matchAttitude(new DataValue(100, 100), 9);
  const w = ftol((cDiv(m, 3) + cDiv(att, 3) + 0x32) * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalSinkDrink::Filter 0x004E8250
export function goalSinkDrinkFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 86)) return null;
  if (context !== 3 && context !== 0) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!b.getIsCatz()) return null;
  if (event !== 0x11) return null;
  if (b.getNameOf(sp1) !== 'Sink') return null;
  if (isEmpty(sp1)) return null;
  if (b.getNameOf(sp1) !== 'Sink') return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  if (context === 3 && !b.getActiveOf(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const prio = 0x62 + (((b.rand() >> 2) % 100) >= 0x14 ? 1 : 0);
  const m15 = b.matchAttitude(new DataValue(100, 0x4B), 0xF);
  const m5 = b.matchAttitude(new DataValue(100, 0x32), 5);
  const w = m15 + cDiv(m5, 3) + cDiv(att, 3);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, 0, -1, -1];
}

// GoalSleep::Filter 0x004E8840
export function goalSleepFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 87)) return null;
  if (context !== 0 && context !== 1) return null;
  if (b.shl30() === 0) return null;
  if (!sp1NotType45(b, sp1)) return null;
  let att = 0;
  if (b.f4904 !== -1) {
    sp1 = b.findPetByDependentId(b.f4904);
  } else if (isEmpty(sp1)) {
    sp1 = EMPTY;
  } else {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (!b.iFeelOkAbout(sp1)) return null;
    if (b.iFeelFinickyAbout(sp1)) return null;
    att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  }
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const bio0 = b.getPetBiorhythm2(0);
  let base, k, prio, a, m;
  if (bio0 < 0xA) {
    base = 0x19; k = 10.0; prio = 0x63; a = 1; m = 0;
  } else if (bio0 < 0x1E) {
    base = 0x19; k = 1.0; prio = 0x4B; a = 0; m = 0;
  } else {
    // the g_EmptySprite test only (a NULL sp1, a dependent gone, would crash the original)
    if (isEmpty(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) < 0x4B) return null;
    if (b.getAdjValueOf(sp1, 0x17) < 0x4B) return null;
    if (bio0 >= 0x4B) return null;
    const t = b.mapTraitToRange(0, 0x64, 0x19);
    if (((b.rand() >> 2) % 100) >= t) return null;
    m = b.matchAttitude(new DataValue(0, 0x64), 0);
    prio = context === 0 && !promptEvent(event) ? 0x19 : 0x4B;
    a = bio0 < 0x28 ? 1 : 0;
    base = 0; k = 1.0;
  }
  const w = ftol((cDiv(att, 3) + m + base) * k);
  if (w === 0) return null;
  if (b.f4904 !== -1) sp1 = nullIfNone(sp1);          // NULL (not g_EmptySprite) when that pet is not out
  return [w, prio, sp1, sp2, a, -1, -1];
}

// GoalSniffSprite::Filter 0x004E9C90
export function goalSniffSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 91)) return null;
  if (context !== 3) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!sp1NotType45(b, sp1)) return null;
  if (!isEmpty(sp1)) return null;
  const toy = b.findSniffableToy();
  sp1 = toyOrRegionPoint(b, toy, 5, 0x41);
  if (sp1 === null) return null;
  const att = attUnlessPoint(b, sp1);
  if (att === null) return null;
  const r = sp2EmptyOrCursor(b, sp2);
  if (r === null) return null;
  let k;
  [sp2, k] = r;
  const prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  const w = ftol((cDiv(att, 3) + 0x4B) * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalSnubSprite::Filter 0x004EA220
export function goalSnubSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 92)) return null;
  if (context !== 0 && context !== 2) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!sp1NotType45(b, sp1)) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) {
      if (!b.getRootedOf(sp1)) return null;
    }
  } else if (!isEmpty(sp2)) {
    sp1 = sp2;
  } else {
    if (context !== 2) return null;
    sp1 = b.cursorSprite;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (!b.iFeelFinickyAbout(sp1)) return null;
  sp2 = EMPTY;
  const prio = context === 0 && !promptEvent(event) ? 0x19 : 0x62;
  const m9 = b.matchAttitude(new DataValue(100, 0x32), 9);
  const m2 = b.matchAttitude(new DataValue(100, 0x32), 2);
  const m7 = b.matchAttitude(new DataValue(0, 0x32), 7);
  const m6 = b.matchAttitude(new DataValue(0, 0x32), 6);
  const w = cDiv(m2 + m7 + m6, 9) + m9;
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalSpraySprite::Filter 0x004EA840
export function goalSpraySpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 94)) return null;
  if (context !== 0) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!sp1NotType45(b, sp1)) return null;
  if (!b.isThisAPet(sp2)) return null;
  if (b.alreadyInvolvedWith(sp2, event, 0)) return null;
  let ev2 = -1;
  if (event >= 0x18 && event <= 0x25) {
    const gid = b.activeGoalIdOf(sp2);
    const reg = b.gm.registry;
    if (gid < 0 || gid >= reg.goalCount()) return null;
    const g = reg.goal(gid);
    if (g === null || g.index !== 94) return null;
    ev2 = event;
  } else if (event !== -1 && event !== 0x13) return null;
  if (isEmpty(sp1)) {
    const hosts = b.areaCollectHosts(adjMatch([2, 0, 0x1B]), 2, 0);
    if (hosts.length === 0) return null;
    sp1 = hosts[(b.rand() >> 2) % hosts.length];
  }
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== 0x1B) return null;
  if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
  if (!b.matchRelationships(sp2, RR(0, 0, 0, 0, 0), event !== ev2)) return null;
  let k = 1.0, a = -1;
  if (event === 0x13) {
    const t = b.chanceOfInteractingWithNearbyPet();
    if (((b.rand() >> 2) % 100) >= t) return null;
    k = 10.0; a = 1;
  } else if (event === ev2) {
    k = 10.0; a = 0;
  }
  const m = b.matchAttitude(new DataValue(100, 100), 10);
  const w = ftol(m * k);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, a, -1, -1];
}

// GoalStalkAttackSprite::Filter 0x004EB1D0
export function goalStalkAttackSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 97)) return null;
  if (![0, 2, 3].includes(context)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.getAdjValue(1) !== 0) return null;
  if (!sp1NotType45(b, sp1)) return null;
  let k = 1.0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
    if (b.getAdjValueOf(sp1, 0x24) > 0x5A) k = 10.0;
    else if (b.getSpriteSpeed1(sp1) > 0 || b.isSpriteBeingHeldByCursor1(sp1)) k = 2.0;
    else if (b.getAdjValueOf(sp1, 0x24) > 0x32) k = 1.5;
  } else {
    sp1 = b.findAttackableToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (isEmpty(sp2)) {
    sp2 = EMPTY;
  } else if (sp2 === b.cursorSprite) {
    sp2 = EMPTY;
    k = k * 0.75;                                    // double 0x0059A850
  } else {
    return null;
  }
  let prio;
  if (b.getAdjValueOf(sp1, 0x24) > 0x5A && !shlB2b(b)) prio = 0x63;
  else if (context === 0 && !promptEvent(event)) prio = 0x19;
  else prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  const m1 = b.matchAttitude(new DataValue(0, 0x96), 1);
  const m0 = b.matchAttitude(new DataValue(100, 0x96), 0);
  const w = ftol((cDiv(att, 3) + cDiv(m1 + m0, 2)) * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalStealToy::Filter 0x004EB8D0
export function goalStealToyFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 98)) return null;
  if (context !== 0) return null;
  if (![0x13, 0x15, 0x21].includes(event)) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.isThisAPet(sp2)) return null;
  if (!b.getIsDogzOf(sp2)) return null;
  const held = b.getWhatThisSpriteIsHolding1(sp2);
  if (held === null) return null;                    // NULL (the smart pointer's +0xC)
  sp1 = held;
  const gid = b.activeGoalIdOf(sp2);
  if (!(gid === 0xF || (gid === 0x68 && event === 0x21))) return null;
  const rr = RR(0, 0, 1, 0, 0);
  const adult = b.amIAnAdultToYou(sp2) || b.amIAnAdultToYouOf(sp2, b.sprite);
  if (!b.matchRelationshipRangeCheck(rr, adult)) return null;
  if (!adult) {
    if (!b.matchRelationships(sp2, rr, true)) return null;
  }
  const prio = 0x62;
  let k = 1.0, s;
  if (event === 0x21) {
    s = 0x2710;
  } else {
    const m = b.matchAttitude(new DataValue(100, 0x32), 4);
    if (b.getTraitValue2(b.sprite, 4) > 0x32) k = 10.0;
    s = m + 0;
  }
  const w = ftol(s * k);
  if (w === 0) return null;
  return [w, prio, sp1, sp2, -1, -1, -1];
}

// GoalSuckleSprite::Filter 0x004EC740 (outputs: prio only)
export function goalSuckleSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 99)) return null;
  if (context !== 0) return null;
  if (shlB2b(b)) return null;
  if (b.shl30() === 0) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (event !== 0x14) return null;
  if (isEmpty(sp1)) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== 0x12) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  const m1 = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (isEmpty(sp2)) return null;
  if (sp2 !== b.cursorSprite) return null;
  if (!b.iFeelOkAbout(sp2)) return null;
  if (b.iFeelFinickyAbout(sp2)) return null;
  const m2 = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp2);
  const prio = 0x62;
  const young = b.getPetBiorhythm2Of(b.sprite, 8) <= b.getAdultAge();
  const finicky = b.iFeelFinickyAbout(sp1);
  const shy = b.getTraitValue2(b.sprite, 0) <= 0x1E && b.getTraitValue2(b.sprite, 2) <= 0x1E
    && b.getTraitValue2(b.sprite, 1) >= 0x46;
  const state = b.hasState(b.getSpriteAttitude(7), 4);
  let base, s3;
  if (young || shy || state) {
    base = 0x1F4; s3 = 0;
  } else {
    if (finicky) return null;
    let s = b.matchAttitude(new DataValue(0, 0x19), 0);
    s += b.matchAttitude(new DataValue(0, 0x19), 2);
    s += b.matchAttitude(new DataValue(100, 0x19), 1);
    base = 0; s3 = cDiv(s, 3);
  }
  const w = w32(s3 + cDiv(m2, 3) + cDiv(m1, 3) + base);
  if (w === 0) return null;
  return [w, prio];
}

// GoalSunYourself::Filter 0x004EBEC0
export function goalSunYourselfFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 100)) return null;
  if (context !== 3 && context !== 2) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) return null;
  if (b.areaAdjRegionCount(7) === 0) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const m = b.matchAttitude(new DataValue(0, 100), 0);
  const k = context === 3 ? 3.0 : 1.0;               // double 0x0059C110
  const w = ftol(m * k);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalSwitchSprite::Filter 0x004EC240
export function goalSwitchSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 101)) return null;
  if (context !== 2) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (shlB2b(b)) return null;
  if (!b.shl.f274) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.getTraitValue2(b.sprite, 10) < 0x5F) return null;
  if (!isEmpty(sp1)) return null;
  sp1 = EMPTY;
  let toys = b.getAllToys(null);
  if (toys.length === 0 || ((b.rand() >> 2) % 100) < 0x32) {
    if (b.isShelfHere()) toys = b.getAllToys('case');   // g_Case_ptr 0x00643E2C
  }
  b.toys = toys;                                      // the pet's list +0x48E4
  toys = b.removeSpritesWeDontKnowAbout(toys);
  b.toys = toys;
  if (toys.length === 0) return null;
  for (const t of toys) {
    if (sp1 !== EMPTY) break;
    if (b.getSpriteRelationship(t).f0 < 0x28 && t !== sp1) sp1 = t;
  }
  if (sp1 === EMPTY) return null;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const w = b.matchAttitude(new DataValue(100, 100), 10);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalTossSpriteWithPet::Filter 0x004ECE50
export function goalTossSpriteWithPetFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 102)) return null;
  if (context !== 0) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!b.isThisAPet(sp2)) return null;
  if (b.alreadyInvolvedWith(sp2, event, 0)) return null;
  let ev2 = -1;
  if (event >= 0x18 && event <= 0x25) {
    const gid = b.activeGoalIdOf(sp2);
    const reg = b.gm.registry;
    if (gid < 0 || gid >= reg.goalCount()) return null;
    const g = reg.goal(gid);
    if (g === null || g.index !== 102) return null;   // Goal+0x20 of both
    ev2 = event;
  } else if (event !== -1 && event !== 0x13) return null;
  let k = 1.0;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (sp1 === b.cursorSprite) return null;
    if (b.getAdjValueOf(sp1, 8) >= 0x32) return null;
    if (b.isThisAPet(sp1)) return null;
    if (b.getAdjValueOf(sp1, 0x19) > 0x32 && b.getAdjValueOf(sp1, 0x1A) > 0x32) k = 1.5;
  } else {
    sp1 = b.findTossToy();
    if (sp1 === null) return null;
  }
  if (!b.matchRelationships(sp2, RR(1, 0, 2, 0, 0), event !== ev2)) return null;
  const m = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp2);
  let a = -1;
  if (event === 0x13) {
    const c = b.chanceOfInteractingWithNearbyPet();
    if (((b.rand() >> 2) % 100) >= c) return null;
    k *= 10.0;                                       // double 0x00599198
    a = 1;
  } else if (event === ev2) {
    k *= 10.0;
    a = 0;
  }
  const m2 = b.matchAttitude(new DataValue(100, 0x32), 5);
  const w = ftol((cDiv(m, 3) + m2) * k);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, a, -1, -1];
}

// GoalTugOnSprite::Filter 0x004ED940
export function goalTugOnSpriteFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 104)) return null;
  if (context !== 0) return null;
  if (b.getAdjValue(1) !== 1) return null;
  if (b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  let A = 0, d1 = 0, B = 0, d2 = 0, bonus = 0;       // [esp+0x40] [0x18] [0x3C] [0x48] [0x4C]
  if (event === 0x13) {
    if (!b.isThisAPet(sp2)) return null;
    if (!b.getIsDogzOf(sp2)) return null;
    const c = b.chanceOfInteractingWithNearbyPet();
    if (((b.rand() >> 2) % 100) >= c) return null;
    if (b.alreadyInvolvedWith(sp2, 0x13, 0)) return null;
    if (!isEmpty(sp1)) return null;
    sp1 = b.findTugToy();
    if (sp1 === null) return null;
    const rr = RR(1, 0, 2, 0, 0);
    const adult = b.amIAnAdultToYou(sp2) || b.amIAnAdultToYouOf(sp2, b.sprite);
    if (!b.matchRelationshipRangeCheck(rr, adult)) return null;
    if (!adult) {
      if (!b.matchRelationships(sp2, rr, true)) return null;
    }
    A = b.matchAttitude(new DataValue(100, 100), 1);
    A += b.matchAttitude(new DataValue(100, 100), 0);
    d1 = 2;                                          // (its low byte held `adult` before)
  } else if (event === 0x14) {
    if (isEmpty(sp1)) return null;
    if (b.isSpriteInStrongContainer1(sp1)) return null;
    if (b.getAdjValueOf(sp1, 2) !== 0x23) return null;
    if (sp2 !== b.cursorSprite) return null;
    bonus = 0x1F4;
    B = b.matchAttitude(new DataValue(100, 0x32), 0);
    B += b.matchAttitude(new DataValue(100, 0x32), 1);
    d2 = 2;
  } else {
    return null;
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const m1 = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!b.iFeelOkAbout(sp2)) return null;
  if (b.iFeelFinickyAbout(sp2)) return null;
  const m2 = sp2 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp2);
  const qa = d1 ? cDiv(A, d1) : 0;
  const qb = d2 ? cDiv(B, d2 * 3) : 0;
  const w = w32(cDiv(m1, 3) + qb + cDiv(m2, 3) + qa + bonus);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalWatchClouds::Filter 0x004EE530
export function goalWatchCloudsFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 106)) return null;
  if (context !== 3 && context !== 2) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  if (!isEmpty(sp1)) return null;
  if (b.areaAdjRegionCount(6) === 0) return null;
  sp1 = EMPTY;
  if (!isEmpty(sp2)) return null;
  sp2 = EMPTY;
  const m = b.matchAttitude(new DataValue(0, 0x96), 0);
  const k = context === 3 ? 3.0 : 1.0;
  const m2 = b.matchAttitude(new DataValue(100, 0x4B), 10);
  const w = ftol((cDiv(m2, 3) + m) * k);
  if (w === 0) return null;
  return [w, 0x62, sp1, sp2, -1, -1, -1];
}

// GoalWatchObject::Filter 0x004EE910: NO gate (only the dynamic_cast)
export function goalWatchObjectFilter(b, context, event, sp1, sp2) {
  if (context !== 0 && context !== 3) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (ptr(sp1)) {
    if (b.getAdjValueOf(sp1, 0) === 4) return null;
    if (b.getAdjValueOf(sp1, 0) === 5) return null;
  }
  const gid = b.gm.activeGoalToken().goal;
  if (b.gm.getCurrentGoalOf(gid, null, null, 0) !== null) return null;
  if (event !== 0x13 && event !== 0x15) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInStrongContainer1(sp1)) {
      if (!b.getRootedOf(sp1)) return null;
    }
    if (b.getAdjValueOf(sp1, 0x1C) < 0x32) return null;
    if (b.getAdjValueOf(sp1, 8) === 0x64) return null;
  } else {
    const hosts = b.areaCollectHosts(adjMatch([2, 0, 0x15]), 0, 0);
    if (hosts.length === 0) return null;
    sp1 = hosts[(b.rand() >> 2) % hosts.length];
    if (sp1 === null) return null;
    if (!b.isSpriteAboveHorizon1(sp1)) return null;
  }
  if (b.getRootedOf(sp1)) {
    if (b.didGoalRecently(107, 0xB4)) {              // Goal+0x20
      if (((b.rand() >> 2) % 100) < 0x5F) return null;
    }
  }
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const m1 = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!(isEmpty(sp2) || sp2 === b.cursorSprite)) return null;
  sp2 = EMPTY;
  const sa = b.getSpriteAttitude(0x1C);              // DataValue::Update, then +4 / +0x14
  const s = b.getAdjValueOf(sp1, 0x1C) + sa.offset + sa.value;
  const m3 = b.matchAttitude(new DataValue(100, 0x4B), 7);
  const w = w32(cDiv(m3, 3) + s + cDiv(m1, 3));
  if (w === 0) return null;
  return [w, 0x4B, sp1, sp2, -1, -1, -1];
}

// ================================================================================================
// The registry: {goal id: Filter} for every transcribed Filter (GoalIdle's is petbrain's)
export const GOAL_FILTERS = {
  2: goalAdultAndChildTogetherFilter, 3: goalAffectionToCursorFilter, 4: goalBattEyesFilter,
  5: goalBeOnLedgeFilter, 6: goalBondWithBuddyFilter, 9: goalBurySpriteFilter, 11: goalCatFightFilter,
  12: goalCatNapFilter, 13: goalChaseFlirtFilter, 14: goalChaseSpriteFilter, 15: goalChewOnSpriteFilter,
  16: goalCircleTogetherFilter, 17: goalClimbWallFilter, 19: goalComfortPetFilter,
  20: goalDealWithEnemyFilter, 22: goalDefendToyFilter, 23: goalDigUpSpriteFilter, 24: goalEatFilter,
  28: goalFierceInfantFilter, 29: goalFollowSpriteFilter, 30: goalGiveGiftSoloFilter,
  31: goalGivingGiftsTogetherFilter, 33: goalGravityGameFilter, 34: goalGreetPetFilter,
  38: goalGroomFilter, 39: goalGroomCapturedSpriteFilter, 40: goalGroomOtherFilter, 41: goalHairballFilter,
  42: goalHoardSpritesFilter, 45: goalIdleWithPetFilter, 46: goalInBasketFilter,
  49: goalJumpThroughHoopFilter, 50: goalLickNosesFilter, 53: goalLookAtLoverFilter, 54: goalLoveEyesFilter,
  55: goalLureMouseFilter, 56: goalMarkTerritoryFilter, 57: goalMateFilter, 59: goalMotheringFilter,
  60: goalMotheringGroomFilter, 62: goalNaughtyFilter, 63: goalNestingFilter, 64: goalNewbornWriggleFilter,
  65: goalNipAtPetFilter, 67: goalNurseFilter, 70: goalPlayFetchFilter, 71: goalPlayWithSpriteFilter,
  73: goalPropUsedFilter, 74: goalPushWithNoseFilter, 75: goalPutToBedFilter, 78: goalRideOnSpriteFilter,
  79: goalRollOnGroundFilter, 80: goalRunAroundFilter, 81: goalRunAwayFlirtFilter,
  82: goalRunAwayFromSpriteFilter, 83: goalScarePetFilter, 84: goalSharpenClawsOnSpriteFilter,
  85: goalShowOffFilter, 86: goalSinkDrinkFilter, 87: goalSleepFilter, 88: goalSleepTogetherFilter,
  90: goalSniffPetFilter, 91: goalSniffSpriteFilter, 92: goalSnubSpriteFilter, 94: goalSpraySpriteFilter,
  97: goalStalkAttackSpriteFilter, 98: goalStealToyFilter, 99: goalSuckleSpriteFilter,
  100: goalSunYourselfFilter, 101: goalSwitchSpriteFilter, 102: goalTossSpriteWithPetFilter,
  104: goalTugOnSpriteFilter, 106: goalWatchCloudsFilter, 107: goalWatchObjectFilter, 108: goalWrestlePetFilter,
};
