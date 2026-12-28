// Two pets together: function for
// function.
//
//   goals   0x6C GoalWrestlePet::Execute 0x004EF280
//   plans   3 PlanAmbushPet::Execute 0x004F0C20, 0x6E PlanWrestlePet::Execute 0x0050AC60
//   states  0x15 StateBounceContactDock 0x00497C50, 0x49 StateWrestler 0x0051F290,
//           0x4A StateWrestlee 0x0051F6D0, 0x4B StateWrestleSwitch 0x0051FA70
//   pet     BounceContactDockToSprite2 0x0048E350, WrestlePet2 0x00490110, CleanUpAfterWrestling
//           0x0051FD10, GetWrestlerAction 0x0051FD80, MapWrestlerMasterToSlave 0x0051FE40,
//           MapWrestlerSlaveToMaster 0x0051FF10, StopAnySocialDiversion 0x00514550,
//           AlreadyInvolvedWith 0x004BD440, IsPetInAnAlignmentGoal 0x0051B430
//   affinity GetSpriteRelationship 0x00512030's pet branch, SetFreshPetAffinity 0x00512250,
//           Personality::Get/Set/SetTemporary/ResetAffinity 0x004CDE30 / 0x004CDE60 / 0x004CDE90 /
//           0x004CDF00
//   courtship ModifyCourtshipStage 0x004C7B70 and its predicates (0x004C7550..0x004C7A80)
//   events  EventPet 0x0049EB80
//   other pets  GetBehavioralAttitude, GetPetBiorhythm2, GetActiveGoal, GetSpriteRelationship,
//           AmIAnAdultToYou, GetIsNewborn called on another pet

import { GoalToken, cDiv, cRem, nullIfNone } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed, END, V_ALIGN_BALL_TO_PT_SETUP, V_SET_FUDGER_RATE,
  V_SET_FUDGER_TARGET } from './goalexec.js';
import { brainOf, EmotionToken } from './petsensors.js';
import { ancestryOf } from './breeding.js';
import { normAngle } from './locomote.js';
import { EVENT_HANDLERS as GV_EVENT_HANDLERS } from './goalevent.js';
import { DataValue as GFDataValue, Relationship } from './goalfilters.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

// PetState
export const ST_BOUNCE_CONTACT_DOCK = 0x15;
export const ST_WRESTLER = 0x49;
export const ST_WRESTLEE = 0x4A;
export const ST_WRESTLE_SWITCH = 0x4B;
export const ST_NIP_TO_WRESTLE = 0x4E;     // StateNipToWrestle 0x004CC7B0 (PlanNipAtPet only; not here)
// PetPlanName
export const PLAN_AMBUSH_PET = 3;
export const PLAN_NUDGED = 0x3E;
export const PLAN_WRESTLE_PET = 0x6E;
// PetGoalName
const GOAL_ADOPTION_KIT_FACEOFF = 1;
const GOAL_CARRY_PET = 0xA;
const GOAL_CAT_FIGHT = 0xB;
const GOAL_EMOTIONAL = 0x19;
const GOAL_GREET_PET = 0x22;
const GOAL_GREET_USER = 0x25;
const GOAL_NUDGED = 0x42;
export const GOAL_WRESTLE_PET = 0x6C;
// UActions
const UA_HISS = 0x61;
const UA_PLAY_BOW = 0x5D;
const UA_AMBUSH_DOCK = 0xE0;
const UA_AMBUSH_POUNCE = 0xE1;
const UA_AMBUSHED = 0xE3;
const UA_WRESTLE_GRAB = 0xE4;
const UA_WRESTLE_GRABBED = 0xE5;
const UA_AMBUSH_STAND = 0x29;
const DETACH_ALL = 0x29A;
const NO_ROT = -999;
const FUDGER_ROTATION = 0x1E0;
const FUDGER_20C8 = 0x20C8;

const MASTER_TO_SLAVE = { 0xE6: 0xE7, 0xE8: 0xE9, 0xEC: 0xF5, 0xEE: 0xED, 0xF0: 0xEF, 0xF1: 0xF6,
  0xF2: 0xF7, 0xF3: 0xF8, 0xFD: 0xFB };          // MapWrestlerMasterToSlave 0x0051FE40
const SLAVE_TO_MASTER = { 0xEB: 0xEA, 0xF9: 0xF4, 0xFC: 0xFA };   // MapWrestlerSlaveToMaster 0x0051FF10
const SECONDS_TO_DAYS = 1.0 / 86400.0;          // c_SecondsToDays 0x0059BED8
const SECONDS_TO_MINUTES = 0.016666666666666666;   // 0x0059BFD8
const MID_DATA_VALUE = 50;

const ftol = (x) => Math.trunc(x);
const guidEq = (a, b) => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

class SocialMixin {
  // -- one pet reading another --------------------------------------------------------------
  // the brain behind sp: this one for its own sprite (or the brain itself: HandleBiorhythms'
  // GetTraitValue2(this, 0xB)), another pet's, else null
  _other(sp) { return sp === this.sprite || sp === this ? this : brainOf(sp); }

  // vslot 0x2F0 GetPersonality on sp, then Personality::GetBehavioralAttitude 0x004CD900
  getBehavioralAttitude(sp, trait) {
    const o = this._other(sp);
    if (o !== null && o !== undefined && o.personality) return o.personality.getBehavioralAttitude(trait);
    return new GFDataValue(MID_DATA_VALUE, 0);
  }

  // GetPetBiorhythm2(sp, n) 0x00490390 (vslot 0x718)
  getPetBiorhythm2Of(sp, n) {
    if (sp === this.sprite) return this.getPetBiorhythm2(n);
    const o = brainOf(sp);
    return o === null ? 0x32 : o.getPetBiorhythm2(n);
  }

  // GetSpriteRelationship (vslot 0x74C) called on the pet `who`
  getSpriteRelationshipOf(who, sp) {
    const o = this._other(who);
    return o === null ? new Relationship() : o.getSpriteRelationship(sp);
  }

  // AmIAnAdultToYou 0x0051C930 (vslot 0x91C) called on `who`
  amIAnAdultToYouOf(who, sp) {
    const o = this._other(who);
    return !!(o !== null && o.amIAnAdultToYou(sp));
  }

  activeGoalIdOf(sp) {
    const o = this._other(sp);
    if (o === null || !o.gm) return -1;
    return o.gm.activeGoalToken().goal;
  }

  // PetSprite::GetActiveGoal 0x0051B400 (vslot 0x904) on sp
  getActiveGoalOf(sp) {
    const o = this._other(sp);
    if (o === null || !o.gm) return null;
    return o.gm.activeGoalToken();
  }

  // sp's vslot 0x45C GetIsNewborn
  getIsNewbornOf(sp) {
    const o = this._other(sp);
    return !!(o !== null && o.getIsNewborn());
  }

  // PetSprite::AlreadyInvolvedWith 0x004BD440 (vslot 0x7D0)
  alreadyInvolvedWith(sp, event, flag) {
    if ((event >= 0x18 && event <= 0x25) || flag) return false;
    if (this.isPetInAnAlignmentGoal(sp)) return true;
    for (const g of this.gm.goals) {
      if (g.goal !== -1 && g.goal !== GOAL_NUDGED && g.priority >= 0x62 && (g.sp1 === sp || g.sp2 === sp)) return true;
    }
    return false;
  }

  // PetSprite::IsPetInAnAlignmentGoal 0x0051B430 (vslot 0x7D4)
  isPetInAnAlignmentGoal(sp) {
    const o = this._other(sp);
    if (o === null || !o.gm) return false;
    const reg = o.gm.registry;
    const goals = o.gm.goals;
    for (let i = 0; i < goals.length; i++) {
      const g = goals[i];
      if (g.goal === -1) return false;
      if (g.sp2 === null || g.sp2 === undefined) continue;
      const e = (g.goal >= 0 && g.goal < reg.goalCount()) ? reg.goal(g.goal) : null;
      if (e === null || !e.b[0]) continue;
      if (!this.getIsPetzOf(g.sp2)) continue;
      if (i === 0 || g.priority >= 0x62) return true;
    }
    return false;
  }

  // -- the affinity table --------------------------------------------------------------------
  // A pet's GUID (+0x39B8 = its LoadInfo's +0x320: SetLoadInfo 0x00521010). PORT: a test pet without
  // a LoadInfo: the sprite id's bytes, zero-padded to 16.
  _guid(sp) {
    const li = sp?.pet?.newpet?.li ?? null;
    if (li !== null) return li.guid;
    const sid = sp === null || sp === undefined ? '' : String(typeof sp === 'object' ? (sp.id ?? '') : sp);
    const g = new Uint8Array(16);
    for (let i = 0; i < Math.min(16, sid.length); i++) { const c = sid.charCodeAt(i); g[i] = c < 256 ? c : 0x3F; }
    return g;
  }
  _affinities(o = null) {
    const m = (o ?? this).personality.matrix;
    if (!m.affinities) m.affinities = [];
    return m.affinities;
  }
  _affEntry(sp, o = null) {
    const g = this._guid(sp);
    for (const e of this._affinities(o)) if (guidEq(e.guid, g)) return e;
    return null;
  }
  // Personality::GetAffinity 0x004CDE30 -> AssociationMatrix::GetAffinity 0x004CEA60
  getAffinity(sp) {
    const e = this._affEntry(sp);
    if (e === null) return [false, [1, 0]];
    return [true, [...(e.flag ? e.b : e.a)]];
  }
  // Personality::SetAffinity 0x004CDE60 -> AssociationMatrix::SetAffinity 0x004CEAE0
  setAffinity(sp, d) {
    const e = this._affEntry(sp);
    if (e === null) { this._affinities().push({ guid: this._guid(sp), a: [...d], b: [1, 0], flag: 0 }); return; }
    if (e.flag) e.b = [...d]; else e.a = [...d];
  }
  // Personality::SetTemporaryAffinity 0x004CDE90
  setTemporaryAffinity(sp, d, o = null) {
    const e = this._affEntry(sp, o);
    if (e !== null) { e.flag = 1; e.b = [...d]; }
  }
  // Personality::ResetAffinity 0x004CDF00
  resetAffinity(sp, o = null) {
    const e = this._affEntry(sp, o);
    if (e !== null) e.flag = 0;
  }

  // PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C)(sp, &rel, flag), with the pet branch
  relationship(sp, flag) {
    const known = !!this.doIKnowOfSprite(sp);
    const r = new Relationship(50, known ? 1 : 0, 1, 0);
    if (known && !this.shl2b()) {
      r.f0 = this.attitudeTowardsSprite(sp);
      if (this.isThisAPet(sp)) { const [, d] = this.getAffinity(sp); r.f8 = d[0]; r.fC = d[1]; }
      return r;
    }
    if (!flag && !this.isThisAPet(sp) && !this.isThisATrainableTreat(sp) && !this.shl2b()
        && this.getAdjValueOf(sp, 2) !== 0xC) {
      if (this.percentChance(this.mapTraitToRange(3, 0x32, 0xA))) this.pushEvent(0x16, sp, EMPTY);
    }
    return r;
  }

  // PetSprite::SetFreshPetAffinity 0x00512250 (vslot 0x750)
  setFreshPetAffinity(sp) {
    const d = [1, 0];
    if (sp !== this.sprite) {
      const r = this.rand2(1, 0x10);
      if (this.getAdjValueOf(sp, 1) === this.getAdjValue(1)) d[0] = r <= 8 ? 1 : (r <= 0xD ? 2 : 0);
      else d[0] = r <= 6 ? 1 : (r <= 9 ? 2 : 0);
      d[1] = 0;
    }
    if (sp !== null && sp !== undefined) this.learnAboutSprite(sp);
    this.setAffinity(sp, d);
  }

  // -- courtship -----------------------------------------------------------------------------
  _pi(sp = null) {
    const o = sp === null ? this : this._other(sp);
    return o !== null && o !== undefined ? (o.petzinfo ?? null) : null;
  }
  _piVal(sp, name, dflt = 0) { const pi = this._pi(sp); return pi === null || pi[name] === undefined ? dflt : pi[name]; }

  // PetSprite::GetIsAtBreedableAge 0x0054C380 -> PetzInfo 0x00556D20: age >= 30
  getIsAtBreedableAgeOf(sp) { return this._other(sp).getPetBiorhythm2(8) >= 0x1E; }

  // PetSprite::AmILoyalToSomeoneElse 0x004C7550 (vslot 0x558)
  amILoyalToSomeoneElse(sp) {
    const t = this.getTraitValue2(this.sprite, 0x13);
    if (t === 0) return false;
    const lovers = this._piVal(null, 'lovers', []);
    if (!lovers || lovers.length === 0) return false;
    const e = lovers[lovers.length - 1];
    if (guidEq(e.guid, this._guid(sp))) return false;
    if (t === 100) return true;
    return ftol((this.timeNow() - (e.time ?? 0)) * SECONDS_TO_DAYS) < t;
  }

  // PetSprite::AmIFertile 0x004C7620 (vslot 0x55C) on sp
  amIFertileOf(sp) {
    const o = this._other(sp);
    const t = o.getTraitValue2(o.sprite, 0x12);
    if (t === 0 || (o.petzinfo?.f5BBA1 ?? 0)) return false;
    if (t === 100) return true;
    return (o.petzinfo?.f5BBDC ?? 0) < t;
  }

  // PetSprite::AreWeDestinedToBeInLove 0x004C7660 (vslot 0x560)
  areWeDestinedToBeInLove(sp) {
    const a = this.getTraitValue2(this.sprite, 0x11);
    const b = this.getTraitValue2(sp, 0x11);
    const n = a > b ? a : b;
    if (n === 0) return false;
    const x = this._piVal(null, 'f5BBBC');
    const y = this._piVal(sp, 'f5BBBC');
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const div = acc >= 1 ? acc : 1;
      const c = cDiv(cRem(cDiv(y, div), 10), 3);
      const d = cDiv(cRem(cDiv(x, div), 10), 3);
      if (d === c) return true;
      acc += 10;
    }
    return false;
  }

  // PetSprite::GetFreeLoveMode 0x004C7760 (vslot 0x564)
  getFreeLoveMode(sp) {
    const m = this.shl.f20 ?? 0;
    if (m < 2) return true;
    if (m >= 4) return false;
    return ftol((this.timeNow() - (this.shl.f24 ?? 0)) * SECONDS_TO_DAYS) > m * 5 - 5;
  }

  // PetSprite::GetMyCompatibilityWithYou 0x004C77C0 (vslot 0x568)
  getMyCompatibilityWithYou(sp) { return 100; }

  // PetSprite::GetOurCombinedCompatibility 0x004C77D0 (vslot 0x56C)
  getOurCombinedCompatibility(sp) {
    const a = this.getMyCompatibilityWithYou(sp);
    const b = this.getMyCompatibilityWithYou(this.sprite);
    if (a < 0x19 || b < 0x19) return 0;
    return cDiv(a + b, 2);
  }

  // PetSprite::MutualHorniness 0x004C7810 (vslot 0x570)
  mutualHorniness(sp) {
    const a = this.getPetBiorhythm2(6);
    const b = this.getPetBiorhythm2Of(sp, 6);
    if (a <= 0x14 && b <= 0x14) return false;
    const s = a + b;
    return this.percentChance(s > 100 ? 100 : s);
  }

  _parentGuid(sp, k) { return this._parent(sp, k)?.guid ?? null; }
  // The AncestryInfo (PetzInfo+0x5BBA4) +0 (k 0: the mother's) or +4 (1: the father's) of a pet: from its
  // .pet or its birth; none for a pet that was adopted new (InitPetSprite 0x0054D7BE)
  _parent(sp, k) { return this._pi(sp)?.saved?.ancestry?.[`parent${k}`] ?? null; }
  // PetSprite::AmIYourFather 0x004C7880 (vslot 0x588)
  amIYourFather(sp) {
    if (sp === null || sp === undefined || !this.isThisAPet(sp)) return false;
    const g = this._parentGuid(sp, 1);
    return g !== null && guidEq(g, this._guid(this.sprite));
  }
  // PetSprite::AmIYourMother 0x004C78E0 (vslot 0x58C)
  amIYourMother(sp) {
    if (sp === null || sp === undefined || !this.isThisAPet(sp)) return false;
    const g = this._parentGuid(sp, 0);
    return g !== null && guidEq(g, this._guid(this.sprite));
  }
  // PetSprite::AmIYourChild 0x0051C9A0: my record of the parent of sp's sex has sp's AncestryInfo GUID (+0x1C)
  amIYourChild(sp) {
    const o = this._other(sp);
    if (o === null || !o.petzinfo) return false;
    const p = this._parent(this.sprite, o.petzinfo.f5BBA0 ? 0 : 1);
    return p !== null && guidEq(p.guid, ancestryOf(o).guid);
  }
  // PetSprite::AmIYourSibling 0x004C7940 (vslot 0x590): the same father record (+4) or mother record (+0):
  // the same pointer, not the same GUID, and each pet has its own clones, so no two siblings ever are
  // [ORIG-BUG OB-280]
  amIYourSibling(sp) {
    if (sp === null || sp === undefined || !this.isThisAPet(sp)) return false;
    if (this._other(sp) !== this) return false;
    return this._parent(sp, 1) !== null || this._parent(sp, 0) !== null;
  }
  // PetSprite::AreWeIncestuous 0x004C79B0 (vslot 0x574)
  areWeIncestuous(sp) {
    if (sp === null || sp === undefined || !this.isThisAPet(sp)) return false;
    const o = this._other(sp);
    return this.amIYourSibling(sp) || this.amIYourFather(sp) || this.amIYourMother(sp)
      || o.amIYourFather(this.sprite) || o.amIYourMother(this.sprite);
  }
  // PetSprite::AreEitherOfUsParents 0x004C7A30 (vslot 0x578)
  areEitherOfUsParents(sp) {
    if (this._piVal(null, 'f5BB8C')) return true;
    if (this._piVal(sp, 'f5BB8C')) return true;
    const o = this._other(sp);
    return (this.f4904 ?? -1) !== -1 || ((o && o.f4904) ?? -1) !== -1;
  }

  // PetSprite::GetCourtshipRate 0x004C7A80 (vslot 0x57C). The love mood (Area::GetLoveMood
  // 0x00526FB0, +0x668) is 0 in the original too: only the ctor 0x00528947 writes it, no area DLL overrides it
  getCourtshipRate(sp) {
    if (this.getFreeLoveMode(sp)) return 1;
    if (this.areWeDestinedToBeInLove(sp)) return 1;
    const a = this.getPetBiorhythm2(6);
    const b = this.getPetBiorhythm2Of(sp, 6);
    if (a > 0x32 && b > 0x32) return 1;
    const c = this.getOurCombinedCompatibility(sp);
    const mood = 0;
    let r = -cDiv(mood, 10) - cDiv(c, 10) + 0x1E;
    if (this.mutualHorniness(sp)) r -= 0xF;
    return r > 1 ? r : 1;
  }

  // PetSprite::ModifyCourtshipStage 0x004C7B70 (vslot 0x580)
  modifyCourtshipStage(sp, n) {
    const o = this._other(sp);
    if (o === null || o === undefined) return;
    const pi = this.petzinfo ?? null;
    if (!n) {
      if (ftol((this.timeNow() - (pi?.f5BBC4 ?? 0)) * SECONDS_TO_MINUTES) <= 0x14) return;
      const r1 = this.getSpriteRelationship(sp);
      if (!r1.f4) return;
      const r2 = o.getSpriteRelationship(this.sprite);
      if (!r2.f4) return;
      const [ok] = this.getAffinity(sp);
      if (!ok) this.setFreshPetAffinity(sp);
      const now = this.timeNow();
      if (pi !== null) pi.f5BBC4 = now;
      const opi = o.petzinfo ?? null;
      if (opi !== null) opi.f5BBC4 = now;
      const par = this.areEitherOfUsParents(sp);
      let d;
      if (r1.fC === 3) d = [2, 2];
      else if (r1.fC === 2) d = [2, 1];
      else if (par) d = [2, 1];
      else if (r1.fC === 1) d = [2, 0];
      else { this.resetAffinity(sp); o.resetAffinity(this.sprite); return; }
      this.setTemporaryAffinity(sp, d);
      o.setTemporaryAffinity(this.sprite, d);
      return;
    }
    const r1 = this.getSpriteRelationship(sp);
    if (!r1.f4) return;
    const r2 = o.getSpriteRelationship(this.sprite);
    if (!r2.f4) return;
    const [ok] = this.getAffinity(sp);
    if (!ok) this.setFreshPetAffinity(sp);
    const same = this.getAdjValueOf(sp, 1) === this.getAdjValue(1);
    const sexes = this._piVal(null, 'f5BBA0') !== this._piVal(sp, 'f5BBA0');
    const breed = this.getIsAtBreedableAgeOf(this.sprite) && this.getIsAtBreedableAgeOf(sp);
    const loyal = this.amILoyalToSomeoneElse(sp) || o.amILoyalToSomeoneElse(this.sprite);
    const fertile = this.amIFertileOf(this.sprite) && this.amIFertileOf(sp);
    const destined = this.areWeDestinedToBeInLove(sp);
    const free = this.getFreeLoveMode(sp);
    const compat = this.getOurCombinedCompatibility(sp) > 0;
    const horny = this.mutualHorniness(sp);
    const parents = this.areEitherOfUsParents(sp);
    const incest = this.areWeIncestuous(sp);
    if (!(same && sexes && breed && !loyal && fertile && !parents)) return;
    if (!((destined && !incest) || (free && compat) || (horny && !incest))) return;
    const mins = ftol((this.timeNow() - (pi?.f5BBC0 ?? 0)) * SECONDS_TO_MINUTES);
    if (mins < this.getCourtshipRate(sp)) return;
    const now = this.timeNow();
    if (pi !== null) pi.f5BBC0 = now;
    const opi = o.petzinfo ?? null;
    if (opi !== null) opi.f5BBC0 = now;
    let x;
    if (r1.f8 !== 2) x = 0;
    else if (r1.fC === 0) x = 1;
    else if (r1.fC === 1) x = 2;
    else x = r1.fC === 2 ? 3 : 4;
    const d = [2, x];
    this.setTemporaryAffinity(sp, d);
    o.setTemporaryAffinity(this.sprite, d);
    this.setPetBiorhythm3(0, 0x50);
    this.setPetBiorhythm3(1, 0x50);
    o.setPetBiorhythm3(0, 0x50);
    o.setPetBiorhythm3(1, 0x50);
  }

  // -- the social diversion -------------------------------------------------------------------
  // PetSprite::StopAnySocialDiversion 0x00514550 (vslot 0x5E4) [ORIG-BUG OB-26]
  stopAnySocialDiversion() {
    this.f3EA4 = 0;
    if (this.f48D0 === null || this.f48D0 === undefined) return;
    this.f48D0 = null;
    if (this.f3384 !== null && this.f3384 !== undefined) return;
    if (this.f48E0 === null || this.f48E0 === undefined) this.lookForward();
    else this.setHeadTracking(1, this.f48E0, 0, 0x9C4, 0);
  }

  // -- wrestling ------------------------------------------------------------------------------
  // PetSprite::BounceContactDockToSprite2 0x0048E350 (vslot 0x63C)
  bounceContactDockToSprite2(sp, ua) {
    this.f4B20 = sp;
    this.f4B34 = ua;
    this.resetStack(0, 5);
    this.newState(ST_BOUNCE_CONTACT_DOCK);
  }
  // PetSprite::WrestlePet2 0x00490110 (vslot 0x710)
  wrestlePet2(sp, flag) {
    this.f4B20 = sp;
    this.f4B7C = 0;
    this.resetStack(0, 5);
    this.newState(flag ? ST_WRESTLER : ST_WRESTLEE);
  }
  // PetSprite::CleanUpAfterWrestling 0x0051FD10 (vslot 0x618)
  cleanUpAfterWrestling(flag) {
    if (!this.f4989) return;
    this.f4989 = 0;
    const c = this.getControlSprite();
    if (c !== null && c !== undefined && this.getIsPetzOf(c)) this.detachSprites(-1, DETACH_ALL);
    if (flag) { this.resetStack(0, 5); this.setPlanStepStatus(3); }
  }
  // PetSprite::GetWrestlerAction 0x0051FD80 (vslot 0x624)
  getWrestlerAction() {
    this.f4B98 = 1;
    const d = crand(this.rng, 0x65);
    const pose = this.vm.startPose;
    if (pose === this.mapFromUNeutral(0x11)) return d < 0x1E ? 0xE6 : (d < 0x3C ? 0xE8 : 0xEC);
    if (pose === this.mapFromUNeutral(0x13)) {
      if (d < 0xF) return 0xF3;
      if (d < 0x1E) return 0xF1;
      if (d < 0x37) return 0xF2;
      if (d < 0x3C) return 0xEE;
      if (d < 0x41) return 0xF0;
      return 0xFD;
    }
    return 0;
  }
  // PetSprite::MapWrestlerMasterToSlave 0x0051FE40 (vslot 0x61C)
  mapWrestlerMasterToSlave(master) {
    const m = this._other(master);
    if (m === null || m === undefined || !m.f4B98) return 0;
    m.f4B98 = 0;
    const v = MASTER_TO_SLAVE[m.f4B34];
    if (v === undefined) { this.ev('log', '## WARNING: Unknown wrestle master animation: MapWrestlerMasterToSlave'); return 0; }
    return v;
  }
  // PetSprite::MapWrestlerSlaveToMaster 0x0051FF10 (vslot 0x620)
  mapWrestlerSlaveToMaster(slave) {
    const s = this._other(slave);
    const v = SLAVE_TO_MASTER[s !== null && s !== undefined ? (s.f4B34 ?? 0) : 0];
    if (v === undefined) { this.ev('log', '## WARNING: Unknown wrestle slave animation: MapWrestlerSlaveToMaster'); return 0; }
    return v;
  }
  _clearZfix() {
    this.f3B8C = null;
    this.f3B80 = null;
    this.f3B90 = -1;
    this.setZ(0x32);   // the sort's too
  }
}

// ---------------------------------------------------------------------------------------------
// PetSprite::EventPet 0x0049EB80 (vslot 0x7BC)
export function eventPet(b, t) {
  const sp2 = t.sp2;
  const rel = b.getSpriteRelationship(sp2);
  const me = b.sprite;
  if (sp2 === me && t.id !== 0 && t.id !== 4) return;
  const e = t.id;
  const gm = b.gm;
  const f4904 = b.f4904 ?? -1;
  if (e === 0) {
    if (sp2 === me) {
      if (f4904 === -1) gm.addGoal(new GoalToken(GOAL_GREET_USER, 0x62, EMPTY, EMPTY, -1, -1, -1));
      else {
        const p = nullIfNone(b.findPetByDependentId(b.getDependentId()));
        gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x63, EMPTY, p, 1, -1, -1));
      }
    } else gm.addGoal(new GoalToken(GOAL_GREET_PET, 0x62, EMPTY, sp2, -1, -1, -1));
  } else if (e === 1) {
    if (rel.f8 <= 0 && gm.activeGoalToken().priority <= 0x62) gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1FD, 1, 0));
    if (rel.f8 >= 2 && gm.activeGoalToken().priority <= 0x62) gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1F5, 0, 0));
    if (!b.shlByte('f274')) b.forgetAboutSprite(sp2);                // 0x004CD050
  } else if (e === 4) {
    b.f4915 = sp2 === me ? 1 : 0;
  } else if (e === 0x26) {
    if (gm.activeGoalToken().priority !== 100) gm.addGoal(new GoalToken(GOAL_NUDGED, 100, EMPTY, sp2, -1, -1, -1));
  } else if (e === 0x27) {
    if (f4904 === -1) gm.addGoal(new GoalToken(GOAL_WRESTLE_PET, 100, EMPTY, sp2, 0, 0, -1));
  } else if (e === 0x28) {
    if (f4904 === -1) gm.addGoal(new GoalToken(GOAL_WRESTLE_PET, 100, EMPTY, sp2, 0, 1, -1));
  } else if (e === 0x29) {
    if (f4904 === -1) gm.addGoal(new GoalToken(GOAL_CAT_FIGHT, 100, EMPTY, sp2, 0, 1, -1));
  } else if (e === 0x2B) {
    if (rel.f8 > 0 && !b.percentChance(b.mapTraitToRange(2, 0x19, 0))) return;
    b.emotions.addEmotion(new EmotionToken(8, sp2, sp2, 0, 100));
  } else if (e === 0x2C) {
    if (rel.f8 > 0) return;
    gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1FC, 1, 0));
  } else if (e === 0x2E) {
    gm.addGoal(new GoalToken(GOAL_ADOPTION_KIT_FACEOFF, 0x62, t.sp1, sp2, -1, -1, -1));
  }
}

// ---------------------------------------------------------------------------------------------
// States

// StateBounceContactDock::Execute 0x00497C50 (state 0x15)
function stateBounceContactDock(b, enter, exit) {
  if (enter) {
    b.f3CA0 = [...b.getSpriteLocation1(b.f4B20)];
    b.f3CA8 = [...b.getBallPoint(b.f4B20, b.f3C84)];
    let across = false;
    if (b.isShelfHere()) {
      const j = b.isSpriteJuxtaposedWithShelf1(b.f4B20, 1);
      across = b.isSpriteJuxtaposedWithShelf1(b.sprite, 1) !== j;
    }
    if (across) b.f4B34 = 1;
    else {
      if (b.f3C88 !== NO_ROT) {
        const rot = normAngle(b.getSpriteRotation1(b.f4B20) + b.f3C88);
        b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, rot, END);
      }
      if (b.f3C80 === b.mapFromUBall(0x16)) b.setFudgerNow(FUDGER_20C8, 100);
      b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.f3C80, b.f3CA8[0], b.f3CA8[1], END);
    }
    b.pushUAction(b.f4B34);
    b.f4B80 = [b.f3CA8[0], b.f3CA8[1]];
  }
  if (exit) { b.ev('fudger.reset', FUDGER_ROTATION); return; }
  const tol = b.f4B34 === UA_AMBUSH_DOCK ? 0x1E : 0xF;
  const [lx, ly] = b.getSpriteLocation1(b.f4B20);
  if (Math.abs(lx - b.f3CA0[0]) > tol || Math.abs(ly - b.f3CA0[1]) > tol) { b.setPlanStepStatus(4); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    const [px, py] = b.getBallPoint(b.sprite, b.f3C84);
    const rc = b.getSpriteDrawRect1(b.sprite);
    const dx = b.f4B80[0] - px;
    const dy = b.f4B80[1] - py;
    b.setDrawRect([rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy]);
  }
  if (r & 1) b.setPlanStepStatus(b.f4B34 === 1 ? 4 : 3);
}

const partner = (b) => brainOf(b.f4B20);
const partnerState = (b) => { const p = partner(b); return p !== null ? p.sm.cur : -1; };
const relUa = (b) => (b.getSpriteRelationship(b.f4B20).f8 === 0 ? UA_HISS : UA_PLAY_BOW);

// StateWrestler::Execute 0x0051F290 (state 0x49)
function stateWrestler(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f3EA4 = 0;
    b._clearZfix();
    b.f4B98 = 0;
    b.lookForward();
    if (!b.f4B7C) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      const sp = b.f4B20;
      const p = brainOf(sp);
      const fb = p !== null ? p.mapFromUBall(0x10) : -1;
      b.attachSprite(sp, b.mapFromUBall(0x14), 0, fb, null, 1, 0);
      b.f4B34 = UA_WRESTLE_GRAB;
    } else b.f4B34 = b.getWrestlerAction();
    b.f4B7C = 1;
    b.f4BA0 = 0;
    b.f4B78 = 0;
    b.f498C = 0;
    b.f4B9C = b.rand2(-1, 1);
    b.pushUAction(relUa(b));
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.sm.next === ST_WRESTLE_SWITCH) return;
    b.cleanUpAfterWrestling(0);
    return;
  }
  if (!enter) {
    const ps = partnerState(b);
    if (ps === ST_WRESTLE_SWITCH) { b.newState(ST_WRESTLE_SWITCH); return; }
    if (ps !== ST_WRESTLEE) { b.cleanUpAfterWrestling(1); return; }
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.f4B34 === 0xE8 && b.f4B9C !== 0 && crand(rng, 100) < 0x32) {
    b.f498C = b.rand2(1, 5) * b.f4B9C;
    b.setFudgerNow(FUDGER_ROTATION, normAngle(b.f498C + b.f31F8));
  } else b.f498C = 0;
  if (crand(rng, 100) < (b.f4B34 === 0xE8 ? 0xA : 2)) b.mapAndPlayPetSound(9);
  if (!(r & 1)) return;
  const rc = b.getSpriteDrawRect1(b.sprite);
  const [px0, py0, px1, py1] = b.pet.run.playpen;
  if (rc[0] < px0 || rc[2] > px1 || rc[1] < py0 || rc[3] > py1) b.f4BA0 += 1;
  if ((crand(rng, 100) < 5 && b.f4B78 > 1) || b.f4BA0 > 0) { b.cleanUpAfterWrestling(1); return; }
  b.f4B34 = b.getWrestlerAction();
  if (b.f4B9C !== 0) b.f4B9C = b.pickFrom2(-1, 1);
  b.pushUAction(b.f4B34);
  const [popped2] = b.popScript();
  if (!popped2) b.f4B78 += 1;
}

// StateWrestlee::Execute 0x0051F6D0 (state 0x4A)
function stateWrestlee(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f3EA4 = 0;
    b.f4B78 = 0;
    b._clearZfix();
    b.lookForward();
    if (!b.f4B7C) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.f4B34 = UA_WRESTLE_GRABBED;
      const p = partner(b);
      b.setFudgerNow(FUDGER_ROTATION, normAngle((p !== null ? p.f31F8 : 0) - 0x40));
    } else b.f4B34 = b.mapWrestlerMasterToSlave(b.f4B20);
    b.f4B7C = 1;
    if (b.f4B34 !== 0) {
      b.pushUAction(b.f4B34);
      b.pushUAction(relUa(b));
    }
  }
  if (exit) {
    if (b.sm.next === ST_WRESTLE_SWITCH) return;
    b.cleanUpAfterWrestling(0);
    return;
  }
  const ps = partnerState(b);
  if (ps !== ST_WRESTLER && ps !== ST_WRESTLE_SWITCH && ps !== ST_NIP_TO_WRESTLE) { b.cleanUpAfterWrestling(1); return; }
  const p = partner(b);
  const off = p !== null ? (p.f498C ?? 0) : 0;
  if (off !== 0) b.setFudgerNow(FUDGER_ROTATION, normAngle(b.f31F8 + off));
  const [popped, r] = b.popScript();
  if (popped) return;
  if (crand(rng, 100) < (b.f4B34 === 0xE9 ? 0xA : 2)) b.mapAndPlayPetSound(9);
  if (!(r & 1)) return;
  if (crand(rng, 100) < 5 && b.f4B78 > 2) { b.cleanUpAfterWrestling(1); return; }
  b.f4B34 = b.mapWrestlerMasterToSlave(b.f4B20);
  const t = b.getIsAdult() ? 0x19 : 0x50;
  if (crand(rng, 100) < t && b.f4B34 !== 0) { b.newState(ST_WRESTLE_SWITCH); return; }
  if (b.f4B34 !== 0) {
    b.pushUAction(b.f4B34);
    const [popped2] = b.popScript();
    if (popped2) return;
  }
  b.f4B78 += 1;
}

// StateWrestleSwitch::Execute 0x0051FA70 (state 0x4B)
function stateWrestleSwitch(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    const pose = b.vm.startPose;
    if (pose === b.mapFromUNeutral(0x11) || pose === b.mapFromUNeutral(0x13)) {
      b.f498A = 1;
      b.f4B34 = b.mapWrestlerSlaveToMaster(b.f4B20);
    } else if (pose === b.mapFromUNeutral(0x12)) {
      b.f498A = 0;
      const t = b.getIsAdult() ? 0x19 : 0x50;
      b.f4B34 = crand(rng, 100) >= t ? 0xFC : 0xEB;
    } else if (pose === b.mapFromUNeutral(0x14)) {
      b.f498A = 0;
      b.f4B34 = 0xF9;
    }
    if (b.f4B34 === 0) { b.cleanUpAfterWrestling(1); return; }
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.sm.next === ST_WRESTLER || b.sm.next === ST_WRESTLEE) return;
    b.cleanUpAfterWrestling(0);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(2) && !b.f498A) {
    const p = partner(b);
    if (p !== null) p.detachSprites(-1, DETACH_ALL);
    const fb = p !== null ? p.mapFromUBall(0x10) : -1;
    b.attachSprite(b.f4B20, b.mapFromUBall(0x14), 0, fb, null, 1, 0);
  }
  const s = partnerState(b);
  if (!enter && s !== ST_WRESTLE_SWITCH && s !== ST_NIP_TO_WRESTLE && s !== ST_WRESTLER && s !== ST_WRESTLEE) {
    b.cleanUpAfterWrestling(1);
    return;
  }
  if (b.f498A && s === ST_WRESTLER) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.newState(ST_WRESTLEE);
    return;
  }
  if (crand(rng, 100) < 0xA) b.mapAndPlayPetSound(9);
  if ((r & 1) && !b.f498A) b.newState(ST_WRESTLER);
}

// ---------------------------------------------------------------------------------------------
// Plans

export function petPlanTail(b, pt, before) {
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const sp2 = pt.sp2;
    const p = brainOf(sp2);
    if (b.isSpriteInContainer1(sp2) || b.isSpriteBeingHeldByCursor1(sp2) || (p !== null && p.f3E10)) {
      b.gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanAmbushPet::Execute 0x004F0C20 (plan 3)
function planAmbushPet(b, pt) {
  const gm = b.gm;
  const rng = b.rng;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    const rel = b.getSpriteRelationship(pt.sp2);
    pt.f6C = rel.f8 === 0 ? 1 : 0;
    b.resetStack(0, 5);
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  if (s === 0 || s === 4) {                                       // 0.0 / 1.0
    pt.f58 = 0;
    b.resetLocomoteVariables0();
    if (s === 0) {
      b.f3D74 = (pt.ticks14 === 0 && crand(rng, 100) < 0x32) ? 1 : 0;
      b.f3D6C = 0x40;
    } else b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.locomoteToSprite1(pt.p2);
    if (pt.f6C) b.pushUAction(UA_HISS);
  } else if (s === 8) {                                           // 2.0
    if (b.vm.startPose !== b.mapFromUNeutral(5)) { gm.setupGoToStep(pt, 0x1C); return; }
    b.resetDockingVariables0();
    b.f3C80 = b.mapFromUBall(0x14);
    const p = brainOf(pt.sp2);
    b.f3C84 = p !== null ? p.mapFromUBall(0x10) : -1;
    b.f3C88 = NO_ROT;
    b.lookForward();
    b.bounceContactDockToSprite2(pt.sp2, UA_AMBUSH_DOCK);
  } else if (s === 0xA) {                                         // 2.2
    const d = crand(rng, 100);
    let a;
    if (d < 0x50) a = 1;
    else if (b.getAdjValue(1) !== 0) a = 0;
    else if (pt.sp2 === null || pt.sp2 === undefined) a = 0;
    else a = b.getAdjValueOf(pt.sp2, 1) === 0 ? 1 : 0;
    pt.a2c = a;
    if (a === 1) { gm.setupGoToStep(pt, 0x20); return; }
    b.pushEventTo(pt.sp2, 0x27, EMPTY, b.sprite);
    gm.setupGoToStep(pt, 0xC);
    return;
  } else if (s === 0xB) {                                         // 2.3
    gm.planFailure();
    return;
  } else if (s === 0xC) {                                         // 3.0
    b.playUAction4(UA_AMBUSH_POUNCE, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0xE) {                                         // 3.2
    gm.setupGoToStep(pt, 0x20);
    return;
  } else if (s === 0x1C) {                                        // 7.0
    b.playUAction4(UA_AMBUSH_STAND, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x1E) {                                        // 7.2
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0x20 || s === 0x2C) {                          // 8.0 / 11.0
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {                                        // 10.0
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.lookAtSprite1(pt.sp2);
    b.playUAction4(UA_AMBUSHED, 0, pt.sp1, pt.sp2, true);
  }
  petPlanTail(b, pt, before);
}

// PlanWrestlePet::Execute 0x0050AC60 (plan 0x6E)
function planWrestlePet(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    b.f4989 = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  if (s === 0) {
    if (b.vm.startPose !== b.mapFromUNeutral(0x10)) { gm.planFailure(); return; }
    if (!b.f4989) { gm.setupGoToStep(pt, 4); return; }
    pt.goto = 0;
    b.pushEventTo(pt.sp2, 0x28, EMPTY, b.sprite);
    b.wrestlePet2(pt.sp2, 1);
  } else if (s === 4 || s === 0x2C) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    if (!b.f4989) { gm.setupGoToStep(pt, 0x2C); return; }
    pt.goto = 0x28;
    b.wrestlePet2(pt.sp2, 0);
  }
  petPlanTail(b, pt, before);
}

// PlanNudged::Execute 0x004FF160 (plan 0x3E; jump table 0x004FF350)
function planNudged(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    if (b.f3310 !== b.mapFromUBall(3)) b.detachSprites(-1, DETACH_ALL);
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    const d = b.getSpriteRotation1(pt.sp2) - b.getSpriteRotation1(b.sprite);
    let ua;
    if (d > -0x20 && d < 0x20) ua = 0x1EC;
    else if (d > -0x60 && d < -0x20) ua = 0x1EE;
    else if (d > 0x20 && d < 0x60) ua = 0x1EF;
    else ua = 0x1ED;
    b.playUAction4(ua, 0, pt.sp2, pt.sp2, true);
    if (b.getAdjValue(1) === 0) {
      if (before !== pt.plan) return;
      b.lookAtSprite1(pt.sp2);
    }
  } else if (s === 2) {
    if (b.getAdjValue(1) === 0) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) {
    b.lookAtSprite1(pt.sp2);
    b.playUAction4(0x1F0, 0, pt.sp2, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// ---------------------------------------------------------------------------------------------
// GoalNudged::Execute 0x004E2B00 (goal 0x42)
function goalNudgedExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) { g.f138 = 1; g.pt.plan = PLAN_NUDGED; }
  else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalWrestlePet::Execute 0x004EF280 (goal 0x6C)
function goalWrestlePetExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    if (g.a28 === 0 && g.a2c !== 0 && g.f3C === 0) g.f3C = 1;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_AMBUSH_PET;
      if (!b.isThisAPet(g.sp2) || g.sp2 === b.sprite) { g.status = 5; return; }
      const o = b.getActiveGoalOf(g.sp2);
      if (o !== null && o.goal === GOAL_WRESTLE_PET && o.a28 === g.a28) { g.status = 5; return; }
      g.pt.a28 = g.a28;
      g.pt.a2c = g.a2c;
      return;
    }
    if (g.f3C === 1) {
      g.pt.plan = PLAN_WRESTLE_PET;
      g.pt.a28 = g.a28;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C !== 0 || g.pt.a2c === 0) { g.status = 5; return; }
    b.gm.activeGoalToken().status = 0;
    g.f3C = 1;
    b.gm.updateGoals();
    return;
  }
  if (g.status === 4) g.status = 5;
}

export const STATES = {
  [ST_BOUNCE_CONTACT_DOCK]: stateBounceContactDock,
  [ST_WRESTLER]: stateWrestler,
  [ST_WRESTLEE]: stateWrestlee,
  [ST_WRESTLE_SWITCH]: stateWrestleSwitch,
};
export const PLANS = { [PLAN_AMBUSH_PET]: planAmbushPet, [PLAN_WRESTLE_PET]: planWrestlePet, [PLAN_NUDGED]: planNudged };
export const GOAL_EXECUTES = { [GOAL_WRESTLE_PET]: goalWrestlePetExecute, [GOAL_NUDGED]: goalNudgedExecute };
export const EVENT_HANDLERS = { EventPet: eventPet };
const OVERRIDES = ['getBehavioralAttitude', 'getPetBiorhythm2Of', 'getSpriteRelationshipOf',
  'amIAnAdultToYouOf', 'activeGoalIdOf', 'getActiveGoalOf', 'getIsNewbornOf', 'alreadyInvolvedWith',
  'isPetInAnAlignmentGoal', 'amIYourChild', 'relationship', 'modifyCourtshipStage', 'stopAnySocialDiversion'];

// After installPersonality (its relationship and getBehavioralAttitude are replaced here)
export function installGoalSocial(cls, registries = {}) {
  const proto = cls.prototype;
  const src = SocialMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
  Object.assign(GV_EVENT_HANDLERS, EVENT_HANDLERS);
}
