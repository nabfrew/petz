// The goals the pet events start, and the event handlers a lone pet in a playscene can get.
//
//   goals   0x52 GoalRunAwayFromSprite::Execute 0x004E7650, 0x5D GoalSprayed::Execute 0x004EA7A0,
//           0x19 GoalEmotional::Execute 0x004DA5B0, 0x2F GoalInsanity::Execute 0x004DF270,
//           0x30 GoalInvestigateSprite::Execute 0x004DF710, 0x1A GoalEnterPetDoor 0x004DA8C0
//   plans   0x4D PlanRunAwayFromSprite 0x00503E00, 0x27 PlanHideBehindSprite 0x004FA0B0, 0x59
//           PlanSprayed 0x00507380, 0x1A PlanEmotional 0x004F6D50, 0x2A PlanInsanity 0x004FA8F0,
//           8 PlanBounceOffShelf 0x004F20F0, 0x1B PlanEnterPetDoor 0x004F70E0, 0x45 PlanPotatoBug
//           0x00501ED0, 0x2B PlanInvestigateSprite 0x004FAD60, 0x2D PlanJumpToCeiling 0x004FBAF0
//   states  0x40 StateSprayed::Execute 0x00512B60, 0x41 StatePotatoBug::Execute 0x00512F50, 0x32
//           StateCatJumpToCeiling::Execute 0x00512710
//   pet     BeSprayedBySprite3 0x0048E260, HandleOnLedge 0x0049CB60, GetPetCurrentState1 0x00490380,
//           PotatoBug2 0x00490870, PushCatLayeredAction 0x0051A630, LearnAboutSprite 0x004CD730,
//           JumpToCeiling1 0x0048EA90; Linez::SetExtraFuzz 0x00448AD0 (pet.js)
//   events  EventCursor 0x0049D5F0 cases 0x2F / 0x31 / 0x32, EventIngested 0x0049E0B0,
//           EventLedgesRemoved 0x0049E0D0, EventOverDisciplined 0x0049E840,
//           EventUnfamiliarSprite 0x0049F990, EventWateringCan 0x0049FCF0, EventDisciplineToy
//           0x0049DF40, EventAphrodisiac 0x0049CBD0, EventMedicine 0x0049E590, EventCamera 0x0049D1D0
//
// The other Event* handlers: goalsolo2.js (Clothed, BackgroundChange), goalpaint.js (Paint),
// goalsocial.js (Pet; and IsPetInAnAlignmentGoal), goaltricks.js (Treat).  JumpToCeiling needs
// climbable walls (Area_Playpen, exeareas.js).

import { globalEvent } from './banner.js';
import { GoalToken, cDiv, cRem, rand2, areWeAsleep, NULL } from './goalmanager.js';
import { knockCaseToy, pickFrom2, pickFrom3, projectPoint, roundDist, ptToPtAngle, ptInRect } from './locomote.js';
import { getAllToys, theCase } from './spritesearch.js';
import { crand, planTail, rewardAndSucceed, PLAN_SWAT_SPRITE } from './goalexec.js';
import { restartGoal } from './goalsolo.js';
import { SensorsMixin, brainOf, EmotionToken } from './petsensors.js';
import { normAngle as normalizeAngle } from './petmath.js';
import { END, V_ALIGN_BALL_TO_PT_SETUP } from './goalexec.js';
import { linezOf, setExtraFuzz } from './pet.js';

const V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007;

const EMPTY = null;                 // g_EmptySprite (as in petbrain)
const ftol = (x) => Math.trunc(x) + 0;
const SECONDS_TO_DAYS = 1.1574074074074073e-05;   // c_SecondsToDays 0x0059BED8

// PetState
export const ST_SPRAYED = 0x40;
const ST_ENTER_PET_DOOR = 0xD;      // StateEnterPetDoor 0x004A3720 (pethand.js)
const ST_POTATO_BUG = 0x41;
const ST_HELD = 0xA;
const ST_BE_ON_LEDGE = 0x30;
const ST_CAT_JUMP_TO_CEILING = 0x32;
// PetPlanName
export const PLAN_BOUNCE_OFF_SHELF = 8;
export const PLAN_EMOTIONAL = 0x1A;
export const PLAN_ENTER_PET_DOOR = 0x1B;
export const PLAN_HIDE_BEHIND_SPRITE = 0x27;
export const PLAN_INSANITY = 0x2A;
export const PLAN_JUMP_TO_CEILING = 0x2D;    // climbable walls only (Area_Playpen)
export const PLAN_POTATO_BUG = 0x45;
export const PLAN_RUN_AWAY_FROM_SPRITE = 0x4D;
export const PLAN_SPRAYED = 0x59;
export const PLAN_INVESTIGATE_SPRITE = 0x2B;
// PetGoalName
const GOAL_BE_ON_LEDGE = 5;
const GOAL_CHASE_SPRITE = 0xE;
export const GOAL_EMOTIONAL = 0x19;
const GOAL_ENTER_PET_DOOR = 0x1A;
const GOAL_FOLLOW_SPRITE = 0x1D;
export const GOAL_INSANITY = 0x2F;
const GOAL_INVESTIGATE_SPRITE = 0x30;
const GOAL_LONELY = 0x33;
const GOAL_PAUSE = 0x45;
export const GOAL_RUN_AWAY_FROM_SPRITE = 0x52;
export const GOAL_SPRAYED = 0x5D;

const Z_HIDDEN = -30000;

function activeGoalId(b, sp) {
  if (sp === b.sprite) return b.gm.activeGoalToken().goal;
  const br = brainOf(sp);
  return br && br.gm ? br.gm.activeGoalToken().goal : -1;
}

function zBias(b, sp) {
  if (sp === b.sprite) return b.f3B70;
  const br = brainOf(sp);
  return br ? (br.f3B70 ?? 0) : 0;
}

function screenWalk(b) {
  const [L, T, R, B] = b.screen();
  const cy = T + cDiv(B - T, 2);
  const y = rand2(b, cy - 100, cy + 100);
  const cx = L + cDiv(R - L, 2);
  const x = rand2(b, cx - 100, cx + 100);
  b.locomoteToPoint2(x, y);
}

// ------------------------------------------------------------------------------------------------
export class GoalEventMixin {
  beSprayedBySprite3(sp, ua, flag) {                 // 0x0048E260 (vslot 0x634)
    this.f4B20 = sp;
    this.f4B34 = ua;
    this.f4B98 = flag ? 1 : 0;
    this.newState(ST_SPRAYED);
  }
  eyesSad() { this.ev('eyes', 'sad'); }               // vslot 0x3C8
  eyesWideOpen() { this.ev('eyes', 'wide_open'); }    // 0x00530740 (vslot 0x3C4)
  areWeAsleep() { return areWeAsleep(this); }         // 0x0051B4B0 (vslot 0x314)
  getPetCurrentState1(sp) {                          // 0x00490380 (vslot 0x714)
    if (sp === this.sprite) return this.sm.cur;
    const br = brainOf(sp);
    return br ? br.sm.cur : -1;
  }
  getPetBiorhythmOf(sp, n) {
    if (sp === this.sprite) return this.getPetBiorhythm2(n);
    const br = brainOf(sp);
    return br ? br.getPetBiorhythm2(n) : 0;
  }
  // PetSprite::HandleDisciplined(sp1, sp2, flag) 0x00517990 (vslot 0x8A8)
  handleDisciplined(sp1, sp2, flag) {
    if (flag && this.percentChance(0x5F)) return;
    const gm = this.gm;
    let tok = gm.activeGoalToken();
    if (tok.p1 === sp1 && ftol(this.timeNow() - gm.savedTime) <= 5) tok = gm.saved;
    this.learnByReinforcement(tok, false, flag, true);
    const t = new GoalToken();
    t.sp1 = sp1; t.sp2 = sp2;
    this.learnByReinforcement(t, false, flag, true);
    if (flag) return;
    this.vetRecord('DISC', this.getTraitValue2(this.sprite, 4), 0x3C);
    this.decrementTraitValue3(this.sprite, 3, 3);
    this.bio[4].decrement(0x14);
    this.bio[6].decrement(0x32);
    const psp1 = tok.pt.sp1; const psp2 = tok.pt.sp2;
    const { sp1Null, sp2Null } = tok.pt;                // NULL, not g_EmptySprite: AddEmotion refuses (0x0049B49D)
    const ctl = this.getControlSprite();
    let f;
    if (!this.percentChance(this.mapTraitToRange(1, 0x46, 0xA)) && !this.amINeverAfraid()) f = true;
    else f = this.getTraitValue2(this.sprite, 0xD) > 0x14;
    const dog = this.getAdjValue(1) === 1;
    const s2 = sp2 === this.sprite ? this.cursorSprite : sp2;
    if (tok.goal === 0x3E || (dog && !f && this.percentChance(0x19))) {
      if (this.getAdjValue(1) === 0) return;
      if (!sp1Null && !sp2Null) this.emotions.addEmotion(new EmotionToken(0xA, psp1, psp2, 0, 100));
    } else if (f) {
      const v = this.percentChance(0x4B) ? this.mapTraitToRange(3, 0x64, 0x5F) : 0x61;
      this.emotions.addEmotion(new EmotionToken(6, sp1, s2, 0, v));
      if (ctl !== null && ctl !== undefined) {
        if (!sp2Null) this.emotions.addEmotion(new EmotionToken(6, ctl, psp2, 0, 0x63));
      } else if (psp1 !== this.sprite && !sp1Null && !sp2Null) this.emotions.addEmotion(new EmotionToken(6, psp1, psp2, 0, 0x63));
    } else {
      this.emotions.addEmotion(new EmotionToken(4, sp1, s2, 0, 100));
    }
    this.pushEventToAllPetz(0x2C, EMPTY, this.sprite, this.sprite);
    const h = [this.frame(), ...(this.f3E50 ?? new Array(10).fill(0)).slice(0, 9)];
    this.f3E50 = h;
    if (h[5] !== 0 && h[0] - h[5] < 0x1A4) this.f4918 = 1;
    const pi = this.petzinfo;
    if (sp2 === this.cursorSprite && !this.getIsDependent() && this.f4904 === -1) {
      const days = ftol((this.timeNow() - (pi.f40 ?? 0)) * SECONDS_TO_DAYS);
      if (days > 0) {
        this.bio[7].increment(pi.f14 ?? 0);
        if (this.getPetBiorhythm2(7) >= (pi.f1C ?? 0)) pi.f44 = 0;
      }
    }
    if (h[9] !== 0 && h[0] - h[9] < 0x9D8) {
      this.f3E50 = new Array(10).fill(0);
      this.f3E78 = (this.f3E78 ?? 0) + 1;
      if (this.f3E78 >= 3) pi.f40 = this.timeNow();
    }
  }
  // StateSprayed 0x00512C60: Linez::SetExtraFuzz(ball, n) on every ball (numBallz + the loaded add
  // balls (+0x10) - 1 down to 0)
  setExtraFuzz(n) {
    this.ev('linez.setExtraFuzz', n);
    const L = linezOf(this);
    if (L === null) return;
    for (let ball = L.numBallz + (L.nAddOrig ?? L.numAddBallz) - 1; ball >= 0; ball--) setExtraFuzz(L, ball, n);
  }
  // PetSprite::JumpToCeiling1 0x0048EA90 (vslot 0x688): +0x4B20 = sp, ResetStack(0, 5), NewState(0x32)
  jumpToCeiling1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_CAT_JUMP_TO_CEILING);
  }

  // PetSprite::PushCatLayeredAction 0x0051A630 (vslot 0x8C8): a cat -> PushLayeredAction(a, -1,
  // rep, layer, -1) (vslot 0xB8, the raw action); a dog nothing.  (Replaces goalfilters' no-op.)
  pushCatLayeredAction(a, rep, layer) {
    if (this.getAdjValue(1) === 0) this.vm.pushLayeredAction(a, -1, rep, layer, -1);
  }

  // Personality::LearnAboutSprite 0x004CD730: NULL, Empty or known -> nothing; else
  // ReinforceAssociation(sp, 0x4E20, 0) (the sprite key).
  learnAboutSprite(sp) {
    if (sp === null || sp === undefined || sp === EMPTY || sp === NULL || this.doIKnowOfSprite(sp)) return;
    this.ev('reinforceAssociation', 0x4E20, sp, null, 0, 0);
    this.matrixReinforce(sp, 0x4E20, 0);
  }

  // PetSprite::PotatoBug2 0x00490870 (vslot 0x73C): s = |sin(rot * pi / 128 + pi / 2)|; +0x4B9C =
  // ftol(MapBiorhythmToRange(8, 90, 100) * (n / (s + 0.75)) * 0.01); +0x4B34 = ua; NewState(0x41).
  potatoBug2(ua, n) {
    const rot = this.getSpriteRotation1(this.sprite);
    const sv = Math.abs(Math.sin(rot * (3.141592653589793 * 0.0078125) + 1.5707963267948966));
    const m = this.mapBiorhythmToRange(8, 0x5A, 0x64);
    this.f4B9C = ftol(m * (n / (sv + 0.75)) * 0.01);
    this.f4B34 = ua;
    this.newState(ST_POTATO_BUG);
  }

  // HandleOnLedge 0x0049CB60 (vslot 0x788)
  handleOnLedge(t) {
    const now = this.ledgeNow();
    if (ftol(now - this.f3ED0) < 5) return true;
    if (this.getPetCurrentState1(this.sprite) === ST_BE_ON_LEDGE) {
      this.f3EAC = t.id;
      this.f3EBC = t.sp1;
      this.f3ED0 = this.ledgeNow();
      return true;
    }
    return false;
  }

  eventHandler(name, t) {
    const f = EVENT_HANDLERS[name];
    if (f === undefined) { this.ev('unported', name, t.id); return; }
    f(this, t);
  }

  // EventCursor 0x0049D5F0 (vslot 0x79C)
  eventCursor(t, n) {
    const e = t.id;
    if (e === 0x2F) eventCursorClickNothing(this, t);
    else if (e === 0x31) eventCursorWiggle(this, t);
    else if (e === 0x32) eventCursorAreaChanged(this, t);
    else SensorsMixin.prototype.eventCursor.call(this, t, n);
  }
}

export const OVERRIDES = ['eventHandler', 'eventCursor', 'pushCatLayeredAction'];

// ------------------------------------------------------------------------------------------------
// Event handlers

function eventCursorClickNothing(b, t) {            // case 0x2F
  const gm = b.gm;
  b.gotPlayedWith();
  if (b.f3EA4) b.lookAtSprite1(t.sp2);
  const [x, y] = b.getSpriteLocation1(b.cursorSprite);
  const f = b.percentChance(b.mapTraitToRange(2, 0, 0x32));
  if (b.getAdjValue(1) === 0 && !f && (b.f4904 ?? -1) === -1 && y < b.areaHorizonAt(x, y)) {
    gm.addGoal(new GoalToken(GOAL_BE_ON_LEDGE, 0x63, EMPTY, EMPTY, 0, -1, -1));
    return;
  }
  const sp2 = t.sp2;
  if (b.f4B20 === sp2 || b.f4B30 === sp2) return;
  const found = gm.getCurrentGoalOf(GOAL_FOLLOW_SPRITE, sp2, null, 0) !== null;
  const pri = !found && f ? 0x4B : 0x62;
  const a2c = b.percentChance(b.getAdjValue(1) === 0 ? 0x32 : 0x50) ? 1 : 0x1B;
  gm.addGoal(new GoalToken(GOAL_FOLLOW_SPRITE, pri, EMPTY, sp2, b.f3E08, a2c, 0));
}

function eventCursorWiggle(b, t) {                  // case 0x31
  if ((b.f4904 ?? -1) !== -1) return;
  const shl = b.shl;
  const gm = b.gm;
  const b2b = b.shlByte('b2B');
  if (!(b2b || ((shl.f274 ?? 0) && b.shl30()) || (shl.f4D8 ?? 0))) {
    gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1));
    return;
  }
  let n = b.mapTraitToRange(2, 2, 0xF);
  if (n <= 0) n = 1;
  const m = n * 0x348;
  const w = b.pet.run.vars.cursorWiggles ?? 0;
  if (w < m || w % m !== 0) return;
  if (b.shlByte('b2B') || !b.shl30()) return;
  const other = b.getOtherSuitablePet();
  if (other != null && activeGoalId(b, other) === GOAL_LONELY) return;
  if (b.percentChance(0x19)) gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1));
  else gm.addGoal(new GoalToken(GOAL_LONELY, 0x63, EMPTY, EMPTY, -1, -1, -1));
}

function eventCursorAreaChanged(b, t) {             // case 0x32
  b.resetStack(0, 5);
  b.gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x203, 0, -1));
}

export function eventIngested(b, t) {               // 0x0049E0B0
  b.detachSprites(-1, 0x29A);
  const sp = t.sp1, run = b.pet.run;
  const beh = sp !== null && typeof sp === 'object' && sp.id !== undefined ? run.beh[sp.id] ?? null : null;
  if (beh !== null) beh.setShouldIBeDeleted(run, sp);   // vslot 0x6C
  else b.ev('ingested.setShouldIBeDeleted', 1);
}

export function eventLedgesRemoved(b, t) {          // 0x0049E0D0
  const gm = b.gm;
  if (b.f496C != null) {
    gm.deleteAllGoalsBeyondIndex(-1, false);
    b.resetStack(2, 5);
    gm.setGoalProcessing(false);
    b.detachSprites(0x14, 0x29A);
    b.supressNextAutoTransition();
    b.newState(ST_HELD);
    return;
  }
  for (let i = 0; i < 10; i++) if (gm.goals[i].goal === GOAL_BE_ON_LEDGE) gm.deleteGoal(i, true);
}

export function eventOverDisciplined(b, t) {        // 0x0049E840
  if (b.handleOnLedge(t)) return;
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x1F7, 0, 0));
}

function scaryAdj(b, sp) {
  return b.getAdjValueOf(sp, 0x24) > 0x32 || b.getAdjValueOf(sp, 2) === 3;
}

export function eventUnfamiliarSprite(b, t) {       // 0x0049F990
  const gm = b.gm;
  if (!b.shl30()) return;
  const cur = b.cursorSprite;
  if (b.getTraitValue2(b.sprite, 3) < 0x1E && b.percentChance(b.mapTraitToRange(3, 0x14, 0))
      && (b.f4904 ?? -1) === -1) {
    gm.addGoal(new GoalToken(GOAL_RUN_AWAY_FROM_SPRITE, t.sp2 === cur ? 0x62 : 0x4B, t.sp1, EMPTY, 0, -1, -1));
    return;
  }
  let pri;
  if (b.getAdjValueOf(t.sp1, 1) === 2) pri = 0x63;
  else pri = t.sp2 === cur ? 0x62 : 0x4B;
  const g = gm.getCurrentGoalOf(GOAL_INVESTIGATE_SPRITE, null, null, pri);
  const s = g !== null && g.sp1 != null && scaryAdj(b, g.sp1);
  const a = t.sp1 != null && scaryAdj(b, t.sp1);
  if (g !== null && t.id !== 0x14 && (!a || s)) return;
  gm.addGoal(new GoalToken(GOAL_INVESTIGATE_SPRITE, pri, t.sp1, EMPTY, -1, -1, -1));
}

// PetSprite::EventDisciplineToy 0x0049DF40 (vslot 0x7A0): only id 0xE; the Pig's own (Pig.dog
// 0x10002570) has no HandleDisciplined / HandleOnLedge and another tip
export function eventDisciplineToy(b, t) {
  if (t.id !== 0xE) return;
  const pig = b.pet.drawer?.breed === 'Dogz/Pig';
  b.detachSprites(0x32, 0x29A);
  if (!pig) {
    b.handleDisciplined(t.sp1, t.sp2, 0);
    if (b.handleOnLedge(t)) return;
  }
  b.gm.addGoal(new GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1));
  globalEvent(b.pet.run, pig ? 14 : 15);
}

export function eventWateringCan(b, t) {            // 0x0049FCF0
  const gm = b.gm;
  const f = b.getTraitValue2(b.sprite, 3) < 0x32 && b.percentChance(b.mapTraitToRange(3, 0x14, 0));
  const act = gm.activeGoalToken();
  if (t.id !== 0xE) return;
  if (b.getAdjValue(1) === 0 || f) {
    if (act.goal === GOAL_SPRAYED) return;
    b.handleDisciplined(t.sp1, t.sp2, 0);
    b.setPetBiorhythm3(6, 0);
    b.detachSprites(0x32, 0x29A);
    if (b.handleOnLedge(t)) return;
    gm.addGoal(new GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1));
    return;
  }
  if (b.handleOnLedge(t)) return;
  if (b.areWeAsleep()) {
    b.eyesWideOpen();
    b.makeVocalSound(null, true);
    gm.deleteGoal(0, true);
  }
  if (act.goal === GOAL_EMOTIONAL && act.priority === 0x63) return;
  if (act.priority >= 0x64) return;
  if (b.getAdjValue(1) === 1 && b.percentChance(0x32)) b.mapAndPlayPetSound(b.pickFrom(0x34, 0x1D, 0x2D, 0x34, 0xF));
  let ua;
  if (b.percentChance(0x32)) ua = b.pickFrom(0xB4, 0xAF, 0xB0, 0xB2, 0xB3);
  else if (b.percentChance(0x32)) ua = b.pickFrom(0xBC, 0xB5, 0xB6, 0xB7, 0xB8);
  else ua = b.pickFrom(0xBB, 0xAC, 0xC2, 0xC5, 0xC8);
  b.resetStack(0, 5);
  gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, ua, 0, 0));
}

// PetSprite::EventAphrodisiac 0x0049CBD0 (vslot 0x78C)
export function eventAphrodisiac(b, t) {
  const n = b.getAdjValueOf(t.sp1, 0x11);
  const gm = b.gm;
  if (t.id === 0x11) {
    if (!b.getIsAtBreedableAge()) return;
    b.setPetBiorhythm3(6, Math.min(b.getPetBiorhythm2(6) + 0x14, 0x32));
    b.mapAndPlayPetSound(1);
    return;
  }
  if (t.id !== 0xE) return;
  if (!b.getIsAtBreedableAge() || (b.f4904 ?? -1) !== -1) {
    b.detachSprites(-1, 0x29A);
    if (b.handleOnLedge(t)) return;
    gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0));
    return;
  }
  if (n > 0) {
    b.setPetBiorhythm3(6, Math.max(b.getPetBiorhythm2(6), n));
    b.detachSprites(0x32, 0x29A);
    if (b.handleOnLedge(t)) return;
    b.resetStack(2, 5);
    gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x199, 0, 0));
    return;
  }
  if (n >= -1) return;
  b.setPetBiorhythm3(6, 0);
  b.handleDisciplined(t.sp1, t.sp2, 0);
  if (b.handleOnLedge(t)) return;
  b.detachSprites(0x32, 0x29A);
  gm.addGoal(new GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1));
}

// PetSprite::EventMedicine 0x0049E590 (vslot 0x7B0): only id 0xE; sp1 adj 7 0x1A (flea) / 0x19
export function eventMedicine(b, t) {
  if (t.id !== 0xE) return;
  const k = b.getAdjValueOf(t.sp1, 7);
  const gm = b.gm;
  if (k === 0x1A) {
    b.vetRecord('MFLE', b.getPetBiorhythm2(5), 0x3C);
    b.setPetBiorhythm3(5, 0);
    b.bio[3].increment(0x14);
    if (b.getPetBiorhythm2(3) > 0x50) gm.addGoal(new GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1));
    b.detachSprites(-1, 0x29A);
    gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0));
  } else if (k === 0x19) {
    b.vetRecord('MSCK', b.getPetBiorhythm2(3), 0x3C);
    b.setPetBiorhythm3(3, 0);
  }
}

// PetSprite::EventCamera 0x0049D1D0 (vslot 0x794; id 0x30)
export function eventCamera(b, t) {
  const big = b.getTraitValue2(b.sprite, 9) > 0x32;
  if (!b.percentChance(b.mapTraitToRange(2, 0x4B, 5))) {
    if (!big || !b.percentChance(0x50)) return;
  }
  if (b.gm.activeGoalToken().priority > 0x62) return;
  b.gm.addGoal(new GoalToken(GOAL_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x202, 0, -1));
}

export const EVENT_HANDLERS = {
  EventAphrodisiac: eventAphrodisiac,
  EventCamera: eventCamera,
  EventMedicine: eventMedicine,
  EventDisciplineToy: eventDisciplineToy,
  EventIngested: eventIngested,
  EventLedgesRemoved: eventLedgesRemoved,
  EventOverDisciplined: eventOverDisciplined,
  EventUnfamiliarSprite: eventUnfamiliarSprite,
  EventWateringCan: eventWateringCan,
};

// ------------------------------------------------------------------------------------------------
// States

export function stateSprayed(b, enter, exit) {      // 0x00512B60 (state 0x40)
  if (enter) {
    b.gm.setGoalProcessing(false);
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.f4B78 = 0;
    b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (!b.gm.processing) b.gm.setGoalProcessing(true);
    b.defuzzPet();
    return;
  }
  if (b.f4B98) {
    const n = b.f4B78;
    if (n < 9) {
      let fz;
      if (n <= 3) fz = ftol(n * 3.3333332538604736);
      else fz = 10 - ftol((n - 3) * 1.6666666269302368);
      b.setExtraFuzz(fz);
      b.f4B78 = n + 1;
    } else if (n === 9) {
      b.defuzzPet();
    }
  }
  if (b.f4B78 === 5) b.detachSprites(100, 0x29A);
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) b.gm.setGoalProcessing(true);
}

// CharacterSprite::Map0To100ToRange 0x00531B20 (static cdecl)
function map0To100ToRange(v, a, c) {
  if (c > a) return ftol((c - a) * (v * 0.01)) + a;
  return ftol((a - c) * (1.0 - v * 0.01)) + c;
}

// StatePotatoBug 0x0051316F..0x00513363: the user lets go of the rolled-up pet
function potatoGrabRelease(b, shl) {
  const r = b.spriteRect(b.sprite);
  const pt0 = [r[0], r[1]];
  if (b.getGrabbing() === b.cursorSprite && !shl.b2DA && !shl.b2D0) {
    b.setGrabbing(null, 0);
    const d = roundDist(shl.f2F8 - shl.f300, shl.f2FC - shl.f304);
    b.f4B9C = cDiv(Math.abs(d), 2);
    const a = ptToPtAngle([shl.f300, shl.f304], [shl.f2F8, shl.f2FC]);
    b.f4BA0 = a === 0x7FFF ? 0 : a;
    if (pt0[1] < b.areaHorizonAt(pt0[0], pt0[1])) {
      b.f4B9A = 1;
      if (b.f4B9C < 0x32) b.f4B9C = 0x32;
      const a2 = b.f4BA0;
      const sign = a2 < 0 ? -1 : 1;
      b.f4BA0 = map0To100ToRange(Math.abs(cRem(a2, 100)), 0, 0x1E) * sign;
    }
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushCatLayeredAction(0x414, 1, 0);
    b.pushCatLayeredAction(0x583, 1, 2);
    b.pushUAction(0x1E4);
  }
  return pt0;
}

// StatePotatoBug's rolling tick (byte +0x4B98 set; 0x00513076..0x005137E2)
function potatoRoll(b) {
  const shl = b.shl;
  const cur = b.cursorSprite;
  if ((shl.b2DA && !shl.b2DB) || (shl.b2D0 && !shl.b2D1)) {
    if (b.getWhatThisSpriteIsHolding1(cur) === null &&
        ptInRect(b.getSpriteLocation1(cur), b.spriteRect(b.sprite))) {
      b.setGrabbing(cur, 0);
      b.f4B9C = 0;
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.pushUAction(0x1E4);
      b.pushCatLayeredAction(0x583, 1, 2);
      b.pushCatLayeredAction(0x414, 1, 0);
    }
  }
  const pt0 = potatoGrabRelease(b, shl);
  let [lx, ly] = b.getSpriteLocation1(b.sprite);
  const [L, T, R, B] = b.spriteRect(b.sprite);
  [lx, ly] = projectPoint([lx, ly], b.f4BA0, b.f4B9C);
  b.alpoSetDrawPoint(lx, ly);                                 // vslot 0x38
  let stop = false;
  let bounce = false;
  const [sL, , sR, sB] = b.screen();                          // g_ShlGlobals+0x2AC
  if (L < sL) {
    lx += 2 * (sL - L);
    const a = b.f4BA0;
    b.f4BA0 = a <= 0 ? a : -a;
    if (b.f4B9C <= 0) stop = true;
    bounce = true;
  } else if (R > sR) {
    lx += 2 * (sR - R);
    const a = b.f4BA0;
    b.f4BA0 = a >= 0 ? a : -a;
    if (b.f4B9C <= 0) stop = true;
    bounce = true;
  } else {
    const h = b.areaHorizonAt(pt0[0], pt0[1]);
    if (T < h && !b.f4B9A && b.getGrabbing() === null) {
      ly += 2 * (b.areaHorizonAt(pt0[0], pt0[1]) - T);
      const a = b.f4BA0;
      if (a > 0x40 || a < -0x40) {
        b.f4BA0 = normalizeAngle(0x80 - a);
        bounce = true;
      }
      if (b.f4B9C <= 0) stop = true;
    } else if (B > sB) {
      const a = b.f4BA0;
      if (-0x40 < a && a < 0x40) {
        b.f4BA0 = normalizeAngle(0x80 - a);
        bounce = true;
      }
      if (b.f4B9C <= 0) stop = true;
    }
  }
  if (b.f4B9A && T > b.areaHorizonAt(pt0[0], pt0[1])) b.f4B9A = 0;
  if (bounce) {
    const v = b.f4B9C;
    if (v > 0) b.f4B9C = v - Math.abs(cDiv(0x32 - v, 3));
    b.pushCatLayeredAction(0x5B9, 1, 2);
    if (!b.vm.layeredFramesRemaining(0) && crand(b.rng, 100) < 0x28) {
      b.pushCatLayeredAction(b.pickFrom2(0x5B0, 0x412), 1, 0);
    }
  }
  b.alpoSetDrawPoint(lx, ly);
  let v = b.f4B9C;
  if (v > 0) {
    if (v < 0x23) v -= 3;
    b.f4B9C = v - 1;
    if (stop) b.f4B9C = 1;
  }
  if (cRem(b.f3E20, 3) === 0 && b.getGrabbing() !== cur && b.f4B9C > 0) {
    b.bumpAnyToys();                                          // vslot 0x530
    const other = b.getOtherSuitablePet();                    // vslot 0x428
    if (other !== null && other !== undefined) {
      const bpt = b.getBallPoint(b.sprite, b.mapFromUBall(0xF));
      if (!b.amIAChildToYou(other) && ptInRect(bpt, b.spriteRect(other))) {
        b.pushEventTo(other, 0x26, EMPTY, b.sprite);          // other vslot 0x77C
      }
    }
  }
  // [0x00642E28] = pi, [0x00642E18] = pi/2 (static initializers 0x00512570 / 0x00512590)
  const ang = 3.141592653589793 * 0.0078125 * b.f4BA0 + 1.5707963267948966;
  const c = -Math.cos(ang);
  const sn = Math.sin(ang);
  let sp = b.f4B9C;
  if (sp > 0x14 && sp < 0x4B) sp = 0x4B;
  b.ev('fudger.setDriftTarget', 0x1E0, ftol(sp * c * 0.5));
  b.ev('fudger.setDriftTarget', 0x350, ftol(sp * sn * 0.5));
}

// StatePotatoBug's tick before it rolls (0x005137E7..0x005138C6).  PORT: the horizon point is an
// uninitialised local in the original; the draw rect's (L, T) here.
function potatoCurled(b) {
  const [sL, , sR, sB] = b.screen();
  let [L, T, R, B] = b.spriteRect(b.sprite);
  if (L < sL) { const d = sL - L; b.f4B9C = 0; L += d; R += d; }
  if (R > sR) { const d = sR - R; b.f4B9C = 0; L += d; R += d; }
  const pt = [L, T];
  if (T < b.areaHorizonAt(pt[0], pt[1])) {
    const d = b.areaHorizonAt(pt[0], pt[1]) - T;
    b.f4B9C = 0;
    T += d;
    B += d;
  }
  if (B > sB) { const d = sB - B; T += d; B += d; b.f4B9C = 0; }
  b.setDrawRect([L, T, R, B]);
}

export function statePotatoBug(b, enter, exit) {    // 0x00512F50 (state 0x41)
  if (enter) {
    b.f4BA0 = b.getSpriteRotation1(b.sprite);
    b.f4B98 = 0;
    b.f4B99 = 0;
    b.f4B9A = 0;
    b.vm.f214 = 0;                                            // byte +0x214
    b.ev('fudger.setAimOff', 0x350, 0);                       // byte +0x384
    b.ev('eyes', 'closed');                                   // vslot 0x3C0 EyesClosed
    b.pushCatLayeredAction(b.pickFrom2(0x5B1, 0x412), 1, 0);
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    b.vm.f214 = 1;
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.ev('fudger.setDriftTarget', 0x350, 0);
    b.ev('fudger.setAimTarget', 0x350, 0);
    b.setGrabbing(null, 0);
    return;
  }
  const [popped, res] = b.popScript();
  if (popped) return;
  if (b.f4B98) potatoRoll(b);
  else potatoCurled(b);
  if (!(res & 1)) return;
  if (crand(b.rng, 100) < 3) {
    b.gm.setPlanStepStatus(3);
    return;
  }
  b.f4B98 = 1;
  if (b.f4B9C <= 0) {
    b.f4B9C = 0;
    b.pushUAction(0x1E3);
  } else {
    b.pushCatLayeredAction(0x583, 1, 2);
    b.pushUAction(0x1E4);
  }
  b.popScript();
}

// StateCatJumpToCeiling::Execute 0x00512710 (state 0x32)
export function stateCatJumpToCeiling(b, enter, exit) {
  const vm = b.vm;
  if (enter) {
    b.f4B7C = 0;
    b.f4B78 = 0;
    b.resetStack(1, 5);
    b.setHeadTracking(0, b.f4B20, 0, 0x7D0, 0);
    vm.reverseHeadTrack = 1;                      // +0x3048
    b.eyesSad();
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    const x = b.getSpriteLocation1(b.sprite)[0];
    const top = b.screen()[1];
    b.f3CD4 = b.getSpriteRotation1(b.sprite) <= 0 ? -0x40 : 0x40;
    vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4, END);
    vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(6), x, top, END);
    b.pushUAction(0x96);
  }
  if (exit) {
    vm.reverseHeadTrack = 0;
    b.lookForward();
    return;
  }
  if (b.f4B7C && b.f4B20 != null) {
    const [x0, y0] = b.getSpriteLocation1(b.sprite);
    const [x1, y1] = b.getSpriteLocation1(b.f4B20);
    if (roundDist(x0 - x1, y0 - y1) < b.f3E08) { b.setPlanStepStatus(4); return; }
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (!b.f4B7C) {
    const top = b.screen()[1];
    const [, by] = b.getBallPoint(b.sprite, b.mapFromUBall(6));
    const h = by - top;
    if (h > 0) {
      const [dx, dy] = b.getDrawPoint();
      b.alpoSetDrawPoint(dx, dy - h);
    }
  }
  b.f4B78 += 1;
  b.f4B7C = 1;
  if (b.f4B78 > 3 && crand(b.rng, 100) < 0x14) { b.setPlanStepStatus(3); return; }
  if (crand(b.rng, 100) < 0x1E) b.mapAndPlayPetSound(0x16);
  if (b.getSpriteRotation1(b.sprite) === 0x40 && crand(b.rng, 100) < 0x14) b.pushUAction(0x97);
  else b.pushUAction(0x98);
  b.popScript();
}

export const STATES = { [ST_SPRAYED]: stateSprayed, [ST_POTATO_BUG]: statePotatoBug,
  [ST_CAT_JUMP_TO_CEILING]: stateCatJumpToCeiling };

// ------------------------------------------------------------------------------------------------
// Plans

export function planRunAwayFromSprite(b, pt) {      // 0x00503E00 (plan 0x4D)
  const rng = b.rng;
  const gm = b.gm;
  const before = pt.plan;
  const dog = b.getAdjValue(1) === 1;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.getSpriteHoldingSprite1(pt.sp1) === b.sprite) b.detachSprites(-1, 0x29A);
  }
  const s = pt.step;
  if (s === 0) {
    pt.fB8 = dog ? 1 : pickFrom3(b, 0x1D, 0x1C, 1);
    if (b.getDistanceToSprite1(pt.sp1) < 2 * b.f3E08) { gm.setupGoToStep(pt, 4); return; }
    if (crand(rng, 100) < 0x46) { gm.setupGoToStep(pt, 4); return; }
    b.playUAction4(0x1DC, 0, pt.sp1, pt.sp2, true);
  } else if (s === 1) {
    if (b.getDistanceToSprite1(pt.sp1) < 2 * b.f3E08) {
      b.resetStack(1, 5);
      gm.setupGoToStep(pt, 4);
      return;
    }
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    const [x, y] = b.targetACornerToAvoidSprite(pt.sp1);
    b.f3DE8 = pt.sp1;                                   // XTSmartPtr +0x3DDC
    b.f3D88 = 8;
    b.f3D84 = pt.a28 !== 0 && dog ? 0x21 : 0x16;
    b.resetStack(0, 5);
    b.locomoteToPoint2(x, y);
    b.pushUAction(0x60);
  } else if (s === 5) {
    if (pt.stepTicks14 > 1 && b.f3D84 === 0x21) { b.f3D84 = 0x16; pt.a28 = 0; }
  } else if (s === 8) {
    pt.a28 = 0;
    b.waitAndWatchSprite3(pt.sp1, pt.fB8, 0);
  } else if (s === 9) {
    if (b.getDistanceToSprite1(pt.sp1) < 2 * b.f3E08) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 0xA) {
    gm.setupGoToStep(pt, 8);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1)) { rewardAndSucceed(b); return; }
    if (pt.ticks14 > 10) {
      if (!(b.isThisAPet(pt.sp1) && activeGoalId(b, pt.sp1) === GOAL_CHASE_SPRITE)) { rewardAndSucceed(b); return; }
    }
  }
  planTail(b, pt, before);
}

export function planHideBehindSprite(b, pt) {       // 0x004FA0B0 (plan 0x27)
  const gm = b.gm;
  const before = pt.plan;
  const dog = b.getAdjValue(1) === 1;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f60 = rand2(b, 0xF, 0x1E);
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    pt.fB8 = dog ? 1 : pickFrom3(b, 0x1D, 0x1B, 1);
    b.f3DE8 = pt.sp1;
    b.f3D88 = 8;
    b.f3D84 = pt.a28 === 1 && dog ? 0x21 : 0x16;
    b.f3D79 = 1;
    b.f3F08 = b.caseSprite();
    b.setZ(Z_HIDDEN);
    b.f3D70 = 2;
    b.locomoteToSprite1(b.f3F08);
    b.resetStack(1, 5);
    b.pushUAction(0x60);
  } else if (s === 1) {
    if (pt.stepTicks14 > 1 && b.f3D84 === 0x21) { b.f3D84 = 0x16; pt.a28 = 0; }
  } else if (s === 4) {
    pt.goto = 0;
    b.waitAndWatchSprite3(pt.sp1, pt.fB8, 0);
  } else if (s === 5) {
    if (!b.amIOverlappingWithSprite1(b.f3F08)) { gm.setupGoToStep(pt, 0); return; }
  } else if (s === 8) {
    if (pt.ticks14 >= pt.f60) { rewardAndSucceed(b); return; }
    gm.setupGoToStep(pt, 4);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1)) { rewardAndSucceed(b); return; }
    if (zBias(b, pt.sp1) === Z_HIDDEN) { gm.planFailure(); return; }
  }
  planTail(b, pt, before);
}

export function planSprayed(b, pt) {                // 0x00507380 (plan 0x59)
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    b.f3E39 = 0;
    if (b.pickSpriteAttitudeState(0x25) === 2) b.f3E39 = 1;
  }
  const s = pt.step;
  if (s === 0) {
    b.beSprayedBySprite3(pt.sp1, pt.a28, pt.a2c !== 0);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

export function planEmotional(b, pt) {              // 0x004F6D50 (plan 0x1A)
  const rng = b.rng;
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 1) b.eyesMean();
    else if (pt.a30 === 0) b.eyesSad();
  }
  const s = pt.step;
  if (s === 0) {
    let target;
    if (pt.sp1 == null) target = rand2(b, -10, 10);
    else target = normalizeAngle(b.getAngleBetweenSprites2(b.sprite, pt.sp1) + 0x80);
    if (Math.abs(target - b.getSpriteRotation1(b.sprite)) < 0x19 || pt.a2c === 0) {
      gm.setupGoToStep(pt, 4);
      return;
    }
    b.bounceToRotation1(target);
    if (pt.sp1 != null) {
      if (before !== pt.plan) return;
      b.lookAtSprite1(pt.sp1);
    }
  } else if (s === 3) {
    if (pt.stepTicks14 > 10) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 4) {
    const ua = pt.a28;
    const sp1 = pt.sp1;
    if (ua === 0x1F1) {
      if (b.isThisAPet(sp1)) {
        const act = gm.activeGoalToken();
        if (b.getAdjValue(1) === 0 && b.getAdjValueOf(sp1, 1) === 0 && crand(rng, 100) < 0x50) {
          act.a28 = b.getPetBiorhythmOf(sp1, 8) > 0x14 ? 0xB : 0x6C;
        } else {
          act.a28 = 0x6C;
        }
        act.a2c = 1;
      } else {
        const tr = b.mapTraitToRange(1, 0x50, 0xA);
        if (crand(rng, 100) < tr && b.getAdjValue(1) === 1 && sp1 !== b.cursorSprite) gm.activeGoalToken().a28 = 9;
      }
    } else if (ua === 0x1F4) {
      if (!b.isThisAPet(sp1) && crand(rng, 100) < 0x4B) gm.activeGoalToken().a28 = 8;   // (+ a DebugLog line)
    }
    b.playUAction4(ua, 0, sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

export function planInsanity(b, pt) {               // 0x004FA8F0 (plan 0x2A)
  const rng = b.rng;
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.f6C = 0;
    pt.status = 1;
    if (pt.a30 === 1) { gm.setupGoToStep(pt, 0x20); return; }
    if (crand(rng, 100) < 0x32) { pt.f6C = 1; gm.setupGoToStep(pt, 0x10); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.playUAction4(0x1E6, 0, pt.sp1, pt.sp2, true);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x10) {
    if (crand(rng, 100) < 0x14) pt.f6C = 0;
    screenWalk(b);
  } else if (s === 0x11) {
    if (pt.stepTicks14 > 7) { rewardAndSucceed(b); return; }
  } else if (s === 0x14) {
    b.playUAction4(0x1F7, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x18) {
    if (crand(rng, 100) < 0x28) pt.f6C = 0;
    screenWalk(b);
  } else if (s === 0x1C) {
    pt.f6C = 0;
    screenWalk(b);
  } else if (s === 0x20) {
    b.playUAction4(0x1E5, 0, pt.sp1, pt.sp2, true);
  }
  if (before !== pt.plan) return;
  const ph = cRem(pt.step, 4);
  if (ph === 2) {
    if (pt.step > 0x10 && pt.f6C === 0 && pt.a30 === 0) { gm.setupGoToStep(pt, 4); return; }
    if (pt.step < 0x1C) { pt.status = 5; gm.updatePlan(pt); } else rewardAndSucceed(b);
  } else if (ph === 3) {
    gm.planFailure();
  }
}

// PlanBounceOffShelf 15.0's shelf part (0x004F22FC..0x004F24BF): the first toy in the case to pass
// crand(100) < 90 is knocked out (MoveAlpoToHere, a velocity, SetUsed).
function knockToyOutOfCase(b) {
  if (b.gm.activeGoalToken().goal === GOAL_INSANITY && !b.isShelfMinimized()) knockCaseToy(b);
}

// PlanJumpToCeiling::Execute 0x004FBAF0 (plan 0x2D): 0.0 JumpToCeiling1(sp1); 1.0 reward + success
export function planJumpToCeiling(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  if (pt.step === 0) b.jumpToCeiling1(pt.sp1);
  else if (pt.step === 4) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

export function planBounceOffShelf(b, pt) {         // 0x004F20F0 (plan 8)
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = b.getOverallEmotionValue(6) > 0x32 ? 1 : 0;
    gm.setupGoToStep(pt, 0x38);
    return;
  }
  const s = pt.step;
  if (s === 0x38) {
    if (!b.isShelfHere()) { gm.planFailure(); return; }
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D7C = -1;
    b.f3D76 = 1;
    b.f3D84 = b.getAdjValue(1) === 1 ? 0x2E : 0x39;
    b.locomoteToSprite1(b.caseSprite());
    b.ev('eyes', 'closed');                                 // vslot 0x3C0 EyesClosed
  } else if (s === 0x39) {
    const r = b.spriteRect(b.caseSprite());                 // g_Case vslot 0x28 GetDrawRect
    const L = r[0] + 0x14, T = r[1] + 0x14, R = r[2] - 0x14, B = r[3] - 0x14;
    const [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(10));
    if (L <= x && x < R && T <= y && y < B && Math.abs(b.getSpriteRotation1(b.sprite)) > 0x4B) {
      gm.setupGoToStep(pt, 0x3C);
      return;
    }
    if (pt.stepTicks14 > 5) { gm.planFailure(); return; }
  } else if (s === 0x3C) {
    const v = projectPoint([0, 0], b.getSpriteRotation1(b.sprite), 0x19);
    const kase = theCase(b.pet.run);
    kase.setVelocity(v[0], v[1]);                           // g_Case vslot 0x29C
    kase.playCaseSound(b.pet.run, crand(b.rng, 7) + 5);     // g_Case vslot 0x2A8
    knockToyOutOfCase(b);
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    const rot = b.getSpriteRotation1(b.sprite);
    if (rot > 0 && rot < 0x4B) b.ev('fudger.setNow', 0x1E0, rand2(b, 0x5A, 0x64));   // Fudger::SetFudgerNow 0x00443F50
    else if (rot < 0 && rot > -0x4B) b.ev('fudger.setNow', 0x1E0, rand2(b, -0x64, -0x5A));
    b.playUAction4(0x3E, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x3E) {
    if (crand(b.rng, 100) < 0x50) { gm.setupGoToStep(pt, 0x38); return; }
  } else if (s === 0x40) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// The door rect's centre and PlanEnterPetDoor's walk target (below 0: step 0's).
function doorTarget(b, door, below) {
  const [L, T, R, B] = door.rect;
  const cx = cDiv(L + R, 2), cy = cDiv(T + B, 2);
  if (below) return [cx, cy, cx, cy + below];
  if (!b.shlByte('f274')) return [cx, cy, cx + 0x190, cy + 0x96];
  return [cx, cy, cx, cy + 0x12C];
}

export function planEnterPetDoor(b, pt) {           // 0x004F70E0 (plan 0x1B)
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = b.getOverallEmotionValue(6) > 0x32 ? 1 : 0;
    if ((b.f4904 ?? -1) !== -1) {
      const carried = b.findPetById(b.f4904);
      pt.sp2 = carried !== null ? carried.sprite : null;
      if (!b.isThisAPet(pt.sp2)) {
        b.ev('log', "WARNING: for some reason, mom's baby isn't out");
        pt.sp2 = EMPTY;
      } else b.f4B98 = 1;
    }
  }
  const s = pt.step;
  const carrying = b.f4B98 ?? 0;
  if (s === 0) {
    const door = b.pickDoor();
    if (door === null) { gm.planFailure(); return; }
    b.resetLocomoteVariables0();
    const [cx, cy, x, y] = doorTarget(b, door, 0);
    if (carrying) {
      const [lx, ly] = b.getSpriteLocation1(b.sprite);
      if (roundDist(lx - cx, ly - cy) >= 4 * b.f3E08) b.f3D76 = 1;   // DetermineDistance (vslot 0x940)
    }
    b.f4AF0.place(x, y);
    if (pt.f6C && !carrying) { b.f3D84 = 0x16; b.eyesSad(); }
    b.f3D70 = 2;
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 1) {
    const door = b.pickDoor();
    if (door !== null) { const t = doorTarget(b, door, 0); b.f4AF0.place(t[2], t[3]); }
  } else if (s === 4) {
    const door = b.pickDoor();
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    if (door !== null) {
      const t = doorTarget(b, door, 0x32);
      b.f4AF0.place(t[2], t[3]);
      if (pt.f6C && !carrying) { b.f3D84 = 0x16; b.eyesSad(); }
      b.f3D70 = 2;
      b.f3D81 = 1;
      b.locomoteToSprite1(b.f4AF0);
    }
  } else if (s === 5) {
    const door = b.pickDoor();
    if (door !== null) { const t = doorTarget(b, door, 0x32); b.f4AF0.place(t[2], t[3]); }
  } else if (s === 8) {
    b.resetStack(0, 5);                                     // EnterPetDoor0 0x0048E970 (vslot 0x674)
    b.newState(ST_ENTER_PET_DOOR);
  } else if (s === 0xB) {
    gm.setupGoToStep(pt, 0x10);
    return;
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x10) {
    b.playUAction4(0x1F5, 0, pt.sp1, pt.sp1, true);
  } else if (s === 0x14) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanPotatoBug::Execute 0x00501ED0 (plan 0x45; byte table 0x005020CC, dword table 0x005020B4)
export function planPotatoBug(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.playUAction4(0x1E2, 0, pt.sp1, pt.sp2, true);
  } else if (s === 4) {
    const loc = b.getSpriteLocation1(b.sprite);
    const d = ftol(b.f3E08 * 2.2);
    const [x, y] = projectPoint(loc, b.getSpriteRotation1(b.sprite), d);
    const [sL, sT, sR, sB] = b.screen();                    // g_ShlGlobals+0x2AC
    if (sL <= x && x < sR && sT <= y && y < sB && crand(b.rng, 100) >= 0x14) {
      b.potatoBug2(0x1E7, 0x32);
    } else {
      gm.setupGoToStep(pt, 8);
      return;
    }
  } else if (s === 6) {
    gm.setupGoToStep(pt, 0xC);
    return;
  } else if (s === 8) {
    b.potatoBug2(0x1E8, 0);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanInvestigateSprite::Execute 0x004FAD60 (plan 0x2B; byte table 0x004FB56C, dword 0x004FB514)
export function planInvestigateSprite(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.sp1Null) { gm.planFailure(); return; }                // g_EmptySprite goes on (0x004FADB3)
    const a = b.getAdjValueOf(pt.sp1, 2);
    if (a === 0x12 || a === 0x23 || a === 0xB) { gm.setupGoToStep(pt, 0x14); return; }
    pt.f58 = 0;
  }
  let sp1 = pt.sp1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D74 = 1;
    b.f3D60 = b.f3E08 * 2;
    b.f3D81 = 1;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1 || s === 9) {
    if (pt.stepTicks14 > 0xF && b.isThisAMouse(sp1)) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 2) {
    if (sp1 === b.cursorSprite) { gm.setupGoToStep(pt, 0x18); return; }
  } else if (s === 4) {
    let t = b.mapTraitToRange(3, 0, 0x32);
    if (crand(b.rng, 100) < t && b.getAdjValueOf(sp1, 8) < 100 &&
        !b.getRootedOf(sp1) && b.getSpriteHoldingSprite1(sp1) === null) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    pt.goto = 0;
    t = b.mapTraitToRange(3, 0x4B, 0x19);
    b.waitAndWatchSprite3(sp1, 0x1DD + (crand(b.rng, 100) < t ? 1 : 0), 1);
  } else if (s === 5) {
    if (!b.isLocomotionTargetReached(sp1)) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 6) {
    if (crand(b.rng, 100) < 0x32 || b.getSpriteHoldingSprite1(sp1) !== null || b.getRootedOf(sp1)) {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 8) {
    b.resetLocomoteVariables0();
    b.f3DA8 = 1;
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0xA) {
    if (!b.canIPounce() || b.getAdjValueOf(sp1, 8) === 100) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 0xC) {
    pt.goto = 0;
    if (b.getSpriteHoldingSprite1(sp1) !== null) { gm.setupGoToStep(pt, 0); return; }
    b.resetDockingVariables0();
    b.pounceOnSprite1(sp1);
  } else if (s === 0xF) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0x10) {
    pt.goto = 0;
    b.playUAction4(0x9A, 0, sp1, pt.sp2, true);
  } else if (s === 0x11) {
    if (!b.amIAttachedToSprite1(sp1)) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 0x14) {
    b.learnAboutSprite(sp1);                                  // GetPersonality (vslot 0x2F0)
    b.pushEvent(0x15, sp1, EMPTY);                            // vslot 0x77C
    rewardAndSucceed(b);
    return;
  } else if (s === 0x18) {
    if (sp1 !== b.cursorSprite) pt.sp1 = sp1 = b.cursorSprite;
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0x1A) {
    [pt.f70, pt.f74] = b.getSpriteLocation1(sp1);
  } else if (s === 0x1C) {
    pt.goto = 0x18;
    b.lookForward();
    b.eyeTrackSprite1(sp1);
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(10);
    const r = b.getSpriteRotation1(b.sprite);
    b.f3C88 = Math.max(-0x40, Math.min(0x40, r));
    b.bounceDockToSprite2(sp1, -1);
  } else if (s === 0x1D) {
    const [x, y] = b.getSpriteLocation1(sp1);
    if (x !== pt.f70 || y !== pt.f74) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 0x1F) {
    if (pt.stepTicks14 > 0xA) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0x1C);
    return;
  } else if (s === 0x20) {
    pt.f58 += 1;
    if (pt.f58 > 1) { gm.setupGoToStep(pt, 0x14); return; }
    b.lookForward();
    b.eyeTrackSprite1(sp1);
    b.playUAction4(0x182, 0, sp1, sp1, true);
  } else if (s === 0x21) {
    const [x, y] = b.getSpriteLocation1(sp1);
    if (x !== pt.f70 || y !== pt.f74) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0x18);
      return;
    }
  } else if (s === 0x22) {
    if (pt.stepTicks14 < 0xA || crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 0x20); return; }
    gm.setupGoToStep(pt, 0x14);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    sp1 = pt.sp1;
    if (sp1 !== b.cursorSprite && b.isSpriteInContainer1(sp1) && !b.getRootedOf(sp1)) {
      gm.planFailure();
      return;
    }
    if (pt.ticks14 >= 0x1E && (pt.step === 0 || pt.step === 0x18)) { gm.planFailure(); return; }
  }
  planTail(b, pt, before);
}

export const PLANS = {
  [PLAN_INVESTIGATE_SPRITE]: planInvestigateSprite,
  [PLAN_POTATO_BUG]: planPotatoBug,
  [PLAN_ENTER_PET_DOOR]: planEnterPetDoor,
  [PLAN_RUN_AWAY_FROM_SPRITE]: planRunAwayFromSprite,
  [PLAN_HIDE_BEHIND_SPRITE]: planHideBehindSprite,
  [PLAN_SPRAYED]: planSprayed,
  [PLAN_EMOTIONAL]: planEmotional,
  [PLAN_INSANITY]: planInsanity,
  [PLAN_BOUNCE_OFF_SHELF]: planBounceOffShelf,
  [PLAN_JUMP_TO_CEILING]: planJumpToCeiling,
};

// ------------------------------------------------------------------------------------------------
// Goals

export function goalRunAwayFromSpriteExecute(b, g) {   // 0x004E7650
  const rng = b.rng;
  g.f139 = 1;
  if (g.status === 0) {
    if (g.sp1 === b.sprite) { g.status = 5; return; }
    if (g.sp2 != null) { g.pt.sp1 = g.p2; g.sp1 = g.sp2; }
    if (b.getAdjValue(1) === 0 && b.areaGetHasClimbableWalls()
        && b.sm.cur !== ST_CAT_JUMP_TO_CEILING && crand(rng, 100) < 0x19) {
      g.pt.plan = PLAN_JUMP_TO_CEILING;
      return;
    }
    g.pt.a28 = g.a28;
    if (b.isShelfHere() && !b.amIOverlappingWithSprite1(b.caseSprite()) && crand(rng, 100) < 0x19) {
      g.pt.plan = PLAN_HIDE_BEHIND_SPRITE;
    } else {
      g.pt.plan = PLAN_RUN_AWAY_FROM_SPRITE;
    }
  } else if (g.status === 3) {
    g.status = 5;
  } else if (g.status === 4) {
    if (b.isSpriteInContainer1(g.sp1)) { g.status = 5; return; }
    g.f134 += 1;
    if (g.f134 > 3) { g.status = 5; return; }
    restartGoal(b);
  }
}

export function goalSprayedExecute(b, g) {          // 0x004EA7A0
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_SPRAYED;
    g.pt.a28 = g.a28;
    g.pt.a2c = g.a2c;
  } else if (g.status === 3 || g.status === 4) {
    g.status = 5;
  }
}

export function goalEmotionalExecute(b, g) {        // 0x004DA5B0
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_EMOTIONAL;
    if (g.sp2 != null) { g.pt.sp1 = g.p2; g.sp1 = g.sp2; }
    g.pt.a28 = g.a28; g.pt.a2c = g.a2c; g.pt.a30 = g.a30;
    g.a28 = -1; g.a2c = -1; g.a30 = -1;
  } else if (g.status === 3) {
    g.status = 5;
    if (g.a28 !== -1) {
      if (b.isThisAPet(g.pt.sp1) && b.isPetInAnAlignmentGoal(g.sp2)) return;
      b.gm.addGoal(new GoalToken(g.a28, g.priority, g.sp1, EMPTY, g.a2c, g.a30, -1));
    }
  } else if (g.status === 4) {
    g.status = 5;
  }
}

function insanityDone(b, g) {
  b.gm.activeGoalToken().status = 5;
  b.gm.addGoal(new GoalToken(GOAL_PAUSE, g.priority, EMPTY, EMPTY, -1, -1, -1));
  b.gm.updateGoals();
}

export function goalInsanityExecute(b, g) {         // 0x004DF270
  const rng = b.rng;
  g.f139 = 0;
  const st = g.status;
  if (st === 0 && (g.f3C === 0 || g.f3C === 1)) {
    g.f138 = 1;
    if (g.f3C === 1) {
      g.pt.plan = PLAN_INSANITY;
      g.pt.a28 = g.a28; g.pt.a2c = g.a2c; g.pt.a30 = 1;
    } else if (crand(rng, 100) < 5 && !b.amIHostChar()) {
      g.pt.plan = PLAN_ENTER_PET_DOOR;
    } else if (b.shlByte('f274') && (b.getAdjValue(1) !== 0 || crand(rng, 100) < 0x14)) {
      g.pt.plan = PLAN_BOUNCE_OFF_SHELF;
    } else if (crand(rng, 100) < 0x23) {
      g.pt.plan = PLAN_POTATO_BUG;
    } else {
      g.pt.plan = PLAN_INSANITY;
      g.pt.a28 = g.a28; g.pt.a2c = g.a2c; g.pt.a30 = 0;
    }
    g.a28 = -1; g.a2c = -1; g.a30 = -1;
    return;
  }
  if (st === 0) g.f138 = 1;
  if (st === 0 || st === 3) {
    if (g.f3C < 1) { g.f3C += 1; restartGoal(b); } else insanityDone(b, g);
  } else if (st === 4) {
    insanityDone(b, g);
  }
}

export function goalEnterPetDoorExecute(b, g) {      // 0x004DA8C0
  g.f139 = 0;
  if (b.amIHostChar()) g.status = 4;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_ENTER_PET_DOOR;
  } else if (g.status === 3 || g.status === 4) {
    g.status = 5;
  }
}

// GoalInvestigateSprite::Execute 0x004DF710 (Filter 0x004DF700 returns 0)
export function goalInvestigateSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1) && !b.getRootedOf(g.sp1)) { g.status = 5; return; }
    g.f3C = (b.isSpriteInContainer1(g.sp1) && !b.getRootedOf(g.sp1)) ? 0 : 1;
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) g.pt.plan = PLAN_INVESTIGATE_SPRITE;
    return;
  }
  if (g.status === 3) {
    if (g.f3C >= 1) { g.status = 5; return; }
    restartGoal(b);
    return;
  }
  if (g.status === 4) g.status = 5;
}

export const GOAL_EXECUTES = {
  [GOAL_INVESTIGATE_SPRITE]: goalInvestigateSpriteExecute,
  [GOAL_ENTER_PET_DOOR]: goalEnterPetDoorExecute,
  [GOAL_RUN_AWAY_FROM_SPRITE]: goalRunAwayFromSpriteExecute,
  [GOAL_SPRAYED]: goalSprayedExecute,
  [GOAL_EMOTIONAL]: goalEmotionalExecute,
  [GOAL_INSANITY]: goalInsanityExecute,
};

// installGoalEvent(Brain, {STATES, PLANS, GOAL_EXECUTES}): what Brain lacks, OVERRIDES, the dicts.
// After installHand.
export function installGoalEvent(cls, registries = {}) {
  const proto = cls.prototype;
  const src = GoalEventMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
