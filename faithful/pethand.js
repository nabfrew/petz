// The user's hand on the pet: picking it up, holding it, dropping / throwing it, and petting it.
// From the disassembly of `Petz 4.exe`:
//
//   clicks  PetSprite::RunClicks 0x0054E510, XBallz::HitTest 0x0042D3D0, GetOkToBeGrabbed
//           0x0051E250, AlpoSprite::SetGrabbing 0x00522860, AlpoSprite::RunUpdate 0x005217F0 ->
//           RunUpdateGrabbed 0x00521910 -> SetDrawPoint 0x00522220
//   states  9 StateHeld 0x004A4040, 0xA StateDropped 0x004A5170, 0xB StateGimmeSpace 0x004A6A00,
//           0x34 StatePetting 0x0054FFC0, 0x35 StateMayEndPetting 0x00550F90, 0x36
//           StateAfterPetting 0x005512A0, 0x37 StateUpsetPetting 0x00551410
//   pet     HandlePetting 0x004BBFC0, HandleUserTugging 0x004BBD70, WhichBallBeingPet 0x005515F0,
//           WhichRegionBeingPet 0x00551750, PetRegionSwitch 0x005519D0, UpdatePettingCursor
//           0x00551D30, UpdatePettingFuzz 0x00551E60, CleanUpAfterPetting 0x00551C70,
//           GotPlayedWith 0x004BD910, HandleRewarded 0x00517670 (handleRewarded4), ...
//
// `installHand(Brain, STATES)` does what pethand.merge_into(petbrain) does: OVERRIDES replace the
// sensors' stand-ins, the rest fills what Brain lacks; the field defaults; AlpoSprite::RunUpdate at
// the head of Brain.runUpdate; the states. Every rand() draw is made in the original's order.
import { globalEvent } from './banner.js';
import { GoalToken, areWeAsleep } from './goalmanager.js';
import { cdiv, normAngle, projectPoint, ptToPtAngle, roundDist, NO_ANGLE } from './locomote.js';
import { CURSOR, crand } from './goalexec.js';
import { pickState } from './goalsolo.js';
import { EmotionToken, brainOf } from './petsensors.js';
import { userGrab as pcUserGrab, userStopped, setUserStop, ShlGlobals } from './petcase.js';
import * as SS from './spritesearch.js';
import { postPhoto } from './shell.js';
import { runLedges } from './ledges.js';
import { xcursor } from './cursorsprite.js';
import { hostRunClicks, hostRunUpdate, setZfix } from './hold.js';
import { hitTestForClothes, takeOff } from './clothes.js';
import { clipToPlaypen } from './toybeh/_foley.js';
import { setGrabbing as setToyGrabbing, setHoldPoint as setToyHoldPoint } from './toybeh/_grab.js';
import { linezOf, setExtraFuzz, clearExtraFuzz } from './pet.js';
import * as X87 from './x87.js';
import { vetRecord } from './petinit.js';

const EMPTY = null;

// PetState
export const ST_HELD = 0x09;
export const ST_DROPPED = 0x0A;
export const ST_GIMME_SPACE = 0x0B;
export const ST_ENTER_PET_DOOR = 0x0D;         // StateEnterPetDoor 0x004A3720
export const ST_DROPPED_IN_BASKET = 0x11;      // StateDroppedInBasket 0x004934E0 (petbasket.js)
export const ST_SNAG_HANGING = 0x22;           // StateSnagHanging 0x00492840 (goalexec.js)
export const ST_DROPPED_ONTO_LEDGE = 0x31;     // StateDroppedOntoLedge 0x004C1580 (goalledge.js, with the Ledges)
export const ST_TUGGING_TO_SNAGGING = 0x38;    // StateTuggingToSnagging 0x00519570
export const ST_TUGGER = 0x3A;                 // StateTugger 0x00518660 (goalrival.js)
export const ST_TUGGEE = 0x3B;                 // StateTuggee 0x00518AC0
export const ST_TUG_END = 0x3C;                // StateTugEnd 0x005193F0
export const ST_PETTING = 0x34;
export const ST_MAY_END_PETTING = 0x35;
export const ST_AFTER_PETTING = 0x36;
export const ST_UPSET_PETTING = 0x37;
// PetGoalName
const GOAL_PUT_TO_BED = 0x4B;
const GOAL_SLEEP = 0x57;
const GOAL_CARRY_PET = 0x0A;
const GOAL_ENTER_PET_DOOR = 0x1A;
const GOAL_GO_TO_SPRITE = 0x23;
const GOAL_PAUSE = 0x45;
// script elements
const END = 0x40000063;
const V_ENABLE_SWING = 0x40000010;
const V_ALIGN_BALL_TO_PT_SETUP = 0x40000004;
const V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007;
const V_THROW_ME = 0x40000062;
const UA_FALL = 0x84;
const UA_LAND = 0x85;
const SPEED_SWING = 10.0;                      // k_FudgerSwingGravity double 0x00599198
const FF_PETTING_LEVEL = 0.6000000238418579;   // float 0x005A0E18
const FF_TUGGING_LEVEL = 0.30000001192092896;  // float 0x0059C3A8
export const Z_GRABBED = 10000;
const N_PETTING_MODES = 0x28;

// WhichRegionBeingPet 0x00551750: ball + 1 -> PettingRegion (byte tables 0x0055182C cat /
// 0x00551890 dog); ball + 1 > 0x41 -> 6
const REGION_CAT = [0, 4, 4, 6, 7, 2, 2, 2, 2, 1, 1, 1, 1, 6, 6, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 7, 7,
  1, 1, 2, 2, 2, 6, 6, 3, 3, 2, 2, 2, 2, 2, 4, 4, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4,
  2, 2, 1, 1, 1, 1, 1, 1, 3, 3];
const REGION_DOG = [0, 4, 1, 1, 1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 4, 1, 1,
  1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 6, 7, 2, 2, 1, 2, 2,
  1, 2, 5, 5, 5, 5, 5, 5, 2, 2];

// XTRect::Contains: l <= x < r and t <= y < b
export const inRect = (x, y, r) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
const ftol = (x) => Math.trunc(x);

// BaskMatch (vtable 0x0059D550; Test 0x00531480 = sp->IsBasketLike, vslot 0x244). PORT: local
// (spritesearch.js has no BaskMatch yet)
class BaskMatch extends SS.Match {
  test(sp) { return SS.isBasketLike(sp); }
}

// ================================================================================================
// PetSprite / AlpoSprite members for the user's hand (`this` is the Brain)
export class HandMixin {
  // AlpoSprite +0x3B70 (the z bias): the scene object's z and the brain's f3B70
  setZ(v) { this.f3B70 = v; this.pet.s.z = v; }

  // g_Case_ptr: the carrying case's scene object when the run has one
  caseSprite() { return SS.theCase(this.pet.run)?.s ?? null; }

  // XBallz::HitTest(rect, BallState +0x31B8, pt) 0x0042D3D0
  hitTest(rect, pt) {
    const xb = this.pet.xb;
    const fx = xb.getCartesian(this.vm.nbs);
    const ox = rect[0] - fx.bbox[0];
    const oy = rect[1] - fx.bbox[1];
    const L = xb.L;
    const n = L.numBallz + L.numAddBallz;
    const balls = fx.balls, radii = fx.radii;
    for (let j = n - 1; j >= 0; j--) {
      const i = xb.order[j];
      if (i >= xb.nb && xb.addActive[i - xb.nb] <= 0) continue;
      if (L.omit[i]) continue;
      if (i >= balls.length) continue;               // PORT: past the projected balls (not reached)
      const x = balls[i][0] + ox;
      const y = balls[i][1] + oy;
      const r = radii[i];
      if (x - r < pt[0] && pt[0] < x + r && y - r < pt[1] && pt[1] < y + r) return i;
    }
    return -1;
  }

  // XBallz::GetBallSize(BallState +0x31B8, ball) 0x0042A050: ((base + fat) * +0x3C) >> 8
  getBallSize(ball) {
    const xb = this.pet.xb;
    return ((xb.base[ball] + xb.fat[ball]) * this.vm.nbs.ball_scale) >> 8;
  }

  // -- grabbing --------------------------------------------------------------------------------
  // PetSprite::RunClicks 0x0054E510 (with this = pet+0x3430). No draws except GetOkToBeGrabbed's
  runClicks() {
    const run = this.pet.run;
    const shl = this.shl;
    const cx = shl.f2F8, cy = shl.f2FC;
    const rect = [...this.pet.s.rect];
    hostRunClicks(run, this.pet.s);                                   // Host::RunClicks 0x0054E563
    if (this.getGrabbing() !== null || pcUserGrab(run) || userStopped(run)) return this.runClicksTail();
    const lpress = shl.b2DA && !shl.b2DB;
    const rpress = shl.b2D0 && !shl.b2D1;
    const clothes = lpress && !rpress && run.name === 'Clothes_Closet' && !this.f3E10;
    if (!inRect(cx, cy, rect)) return this.runClicksTail();
    const ball = clothes ? hitTestForClothes(this.pet.xb, rect, this.vm.nbs, [cx, cy], 10)   // +0x31B8, 10
      : this.hitTest(rect, [cx, cy]);                                    // XBallz::HitTest(+0x31B8)
    if (ball < 0) return this.runClicksTail();
    if (run.area.includes(this.pet.s)) setUserStop(run, this.pet.s);
    if (clothes) takeOff(run, this.pet, ball);       // 0x0054E6F3..0x0054E7B4 (clothes.js)
    if (rpress && !this.f3E10) {
      if (this.f3EE8) return this.runClicksTail();
      if (!this.shl30() && this.state() === 0xD) return;
      const f13 = this.f3B70 === -30000;
      // the case in the area with the pet's draw point in its draw rect: a pet behind the case is out of reach
      const f12 = f13 && this.isShelfHere() && this.caseIsInHere()
        && inRect(...this.getDrawPoint(), this.caseSprite().rect);
      const size = cdiv(this.vm.nbs.pet_scale * 150, this.petzinfo12D10());
      const [bx, by] = this.getBallPoint(this.sprite, this.mapFromUBall(2));
      const l = bx - cdiv(size, 2), t = by - cdiv(size, 2);
      if (inRect(cx, cy, [l, t, l + size, t + size]) && !(f13 && f12) && this.getOkToBeGrabbed()) {
        this.setGrabbing(this.cursorSprite, 0);
        this.newState(ST_HELD);
      }
    }
    return this.runClicksTail();
  }

  // RunClicks' tail: carried by a pet (+0x3EE8) and not in state 9 -> NewState(9)
  runClicksTail() {
    if (this.f3EE8 && this.state() !== ST_HELD) this.newState(ST_HELD);
  }

  // PetzInfo+0x12D10, the LNZ's [Default Scales] scale.
  petzinfo12D10() { return this.pet.xb.L.defaultScales[0]; }

  // g_Case vslot 0x1C4 AlpoSprite::GetIsInHere 0x00521DF0: its host is g_CurrentArea, IsShelfHere0's own test
  caseIsInHere() { return this.isShelfHere(); }

  // PetSprite::GetOkToBeGrabbed 0x0051E250
  getOkToBeGrabbed() {
    const s = this.state();
    if (s === 0xC) return this.percentChance(10);
    if (s === 0x41) return this.percentChance(20);
    return true;
  }

  getGrabbing() { return this.f3C40; }               // AlpoSprite::GetGrabbing 0x00520A50

  // AlpoSprite::SetGrabbing 0x00522860 (vslot 0x224)
  setGrabbing(grabber, arg) {
    const run = this.pet.run;
    if (this.f3C40 === CURSOR && (run.vars.sUserGrab ?? null) !== null) run.vars.sUserGrab = null;
    if (grabber === CURSOR) {
      run.vars.sUserGrab = this.pet.s;
      this.f3BC4 = 0;
      this.f3B74 = this.pet.s.z;
      this.setZ(Z_GRABBED);
      this.pet.s.flag = true;
      this.f3B80 = null;
      this.f3B90 = -1;
    }
    // 0x00522984 tests the argument again: the cursor too gets +0x3BA2 = 0, +0x3C18 = 1
    if (grabber === null) {
      this.setZ(this.f3B74);
    } else {
      this.f3BA2 = 0;
      this.f3C18 = 1;
    }
    this.f3C40 = grabber;
    this.f3C60 = arg;
  }

  // AlpoSprite::RunUpdate 0x005217F0, the head of PetSprite::RunUpdate
  // what the pet holds first, before the pet itself is moved to the hand
  alpoRunUpdate() {
    hostRunUpdate(this.pet.run, this.pet.s);
    if (this.f3C40 === CURSOR) this.runUpdateGrabbed();
  }

  // AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4)
  runUpdateGrabbed() {
    const shl = this.shl;
    if (this.f3BB0) { this.setHoldPoint(shl.f2F8, shl.f2FC); return; }   // 1 from the AlpoSprite ctor 0x00520433
    if (this.f3BC4) {
      this.f3BC8 += shl.f2F8 - shl.f300;
      this.f3BCC += shl.f2FC - shl.f304;
    } else {
      [this.f3BC8, this.f3BCC] = this.getDrawPoint();
      this.f3BC4 = 1;
    }
    this.alpoSetDrawPoint(this.f3BC8, this.f3BCC);
  }

  // AlpoSprite::SetHoldPoint 0x00522440 (vslot 0x40): SetDrawPoint(GetDrawPoint + pt - GetHoldPoint); a pet's
  // hold point is its ball +0x3310 when > -1, else the rect's centre (0x00459CD0)
  setHoldPoint(x, y) {
    const r = this.pet.s.rect;
    const cx = cdiv(r[0] + r[2], 2), cy = cdiv(r[1] + r[3], 2);
    const [hx, hy] = this.f3310 > -1 ? this.getBallPoint(this.sprite, this.f3310) : [cx, cy];
    this.alpoSetDrawPoint(cx + x - hx, cy + y - hy);
  }

  // AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38) on this pet
  alpoSetDrawPoint(x, y) {
    const s = this.pet.s;
    const r = s.rect;
    const dx = x - cdiv(r[0] + r[2], 2);
    const dy = y - cdiv(r[1] + r[3], 2);
    s.rect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    if (!s.vars) s.vars = {};
    s.vars.moved = true;
    s.vars.s3BB4 = [0, 0, 0, 0];
    if (this.pet.run.area.includes(s)) clipToPlaypen(this.pet.run, s);
  }

  // AlpoSprite::s_UserGrab_ptr 0x00643204: run.vars.sUserGrab (the held scene object)
  get userGrabSprite() { return this.pet.run.vars.sUserGrab ?? null; }
  set userGrabSprite(v) { this.pet.run.vars.sUserGrab = v; }

  userGrab() { return this.userGrabSprite; }

  // -- held / dropped helpers --------------------------------------------------------------------
  eyes(preset) { this.ev('eyes', preset); }

  // PetSprite::AmINeverAfraid 0x00512520 (vslot 0x748)
  amINeverAfraid() { return this.getTraitValue2(this.sprite, 3) === 100; }

  // CharacterSprite::AreWeNearPetDoor 0x00530AD0 (vslot 0x3E8)
  areWeNearPetDoor() {
    const door = this.pickDoor();
    if (door === null || door === undefined) return false;
    const [lx, ly] = this.getSpriteLocation1(this.sprite);
    const r = door.rect;
    return roundDist(lx - cdiv(r[0] + r[2], 2), ly - cdiv(r[1] + r[3], 2)) < 0x4B;
  }

  // CharacterSprite::GetBasketNearby 0x00531240 (vslot 0x3FC)
  getBasketNearby() {
    const out = this.areaCollectHosts(new BaskMatch(), 0);
    const [x, y] = this.getSpriteLocation1(this.sprite);
    for (const bk of out) {
      const r = this.getSpriteDrawRect1(bk);
      if (r[0] <= x && x < r[2] && r[1] - 0x32 <= y && y < r[3] - 0x32) return bk;
    }
    return null;
  }

  // PetSprite::GetInitialBasketPeekType 0x00494730 (vslot 0x490)
  getInitialBasketPeekType(bk) {
    if (!this.shl30()) return 1;
    const age = this.getPetBiorhythm2(8);
    if (this.getSpriteLocation1(this.sprite)[1] > this.getSpriteLocation1(bk)[1]) return 2;
    if (age > 30) return 1;
    return this.percentChance(50) ? 1 : 2;
  }

  // Area::GetLedgeList 0x00527670 (list, false, false): +0x29 set (the list: ledges.js)
  areaLedges() {
    return runLedges(this.pet.run).filter((L) => L.f29);
  }

  // PetSprite::GetLedgeNearby 0x0051DB00 (vslot 0x958)
  getLedgeNearby() {
    const p6 = this.getBallPoint(this.sprite, this.mapFromUBall(6));
    const p8 = this.getBallPoint(this.sprite, this.mapFromUBall(8));
    for (const L of this.areaLedges()) {
      const [l, t, r] = L.rect;
      if (l - 0x14 < p6[0] && p6[0] < r + 0x14 && l - 0x14 < p8[0] && p8[0] < r + 0x14 && t - 0x96 < p8[1] && p8[1] < t) return L;
    }
    return null;
  }

  // CharacterSprite::MapBiorhythmToRange 0x005319E0 (vslot 0x410)
  mapBiorhythmToRange(bio, a, c) {
    const v = this.getPetBiorhythm2(bio);
    if (c > a) return a + Math.trunc((c - a) * (v * 0.01));
    return c + Math.trunc((a - c) * (1.0 - v * 0.01));
  }

  // CharacterSprite::GetPillowWeWereDroppedOn 0x005316D0 (vslot 0x40C)
  getPillowWeWereDroppedOn() {
    const x = this.getDrawPoint()[0];
    const y = this.pet.s.rect[3] + 0xF;
    const m = new SS.AdjMatch(SS.M_ALL, [[8, SS.T_GE, 0x4B], [0x17, SS.T_GE, 0x4B]]);
    for (const sp of this.areaCollectHosts(m, 0)) {
      const r = this.getSpriteDrawRect1(sp);
      if (r[0] <= x && x < r[2] && r[1] <= y && y < r[3] + 0x28) return sp;
    }
    return null;
  }

  // PetSprite::BumpNearbyToys 0x0051D750 (vslot 0x950)
  bumpNearbyToys() {
    const me = this.getSpriteLocation1(this.sprite);
    const run = this.pet.run;
    for (const t of this.getAllToys(null, true, true)) {
      if (t === null || this.getDistanceToSprite1(t) >= 100) continue;
      if (!run.area.includes(t) || !(typeof t === 'object' && 'toy' in t)) continue;
      if (!(t.vars?.f3667 ?? true)) continue;                 // GetGrabable (vslot 0x218)
      const p = this.getSpriteLocation1(t);
      const dy = p[1] - me[1], dx = p[0] - me[0];
      const a = dx === 0 && dy === 0 ? 0.0 : X87.atan2(dy, dx);
      const v = (t.vars ??= {});
      v.s3BE0 = a;                                            // vslot 0x28C
      v.s3BD8 = 5.0;                                          // vslot 0x284
      this.setUsed(t);                                        // vslot 0x278
    }
  }

  // PetSprite::ResumeAfterHeld 0x004A7E90 (vslot 0x4D0)
  resumeAfterHeld(flag) {
    if (flag && !this.gm.processing) this.gm.setGoalProcessing(true);
    else this.gm.setPlanStepStatus(3);
  }

  // AlpoSprite::GetSpeed 0x00520CC0: 0 until a push, a swat or a stool pulled away writes it
  getSpeed() { return this.sprite.vars.s3BD8 ?? 0.0; }

  // PetSprite::AmITooCloseToSprite 0x004A78C0 (vslot 0x4C8): sp in an Area
  // (PORT: in no Host list), the two draw rects overlap with its bottom - my top > 0x32, and my
  // centre, else its centre, inside the screen. No draws.
  amITooCloseToSprite(sp) {
    if (sp === null || sp === undefined || this.hostAlpoOf(sp) !== null) return false;
    const [mL, mT, mR, mB] = this.getSpriteDrawRect1(this.sprite);
    const [iL, iT, iR, iB] = this.getSpriteDrawRect1(sp);
    if (!(mL < iR && mT < iB && mR > iL && mB > iT && iB - mT > 0x32)) return false;
    const [sL, sT, sR, sB] = this.screen();
    for (const [x, y] of [[cdiv(mR + mL, 2), cdiv(mB + mT, 2)], [cdiv(iL + iR, 2), cdiv(iT + iB, 2)]]) {
      if (sL <= x && x < sR && sT <= y && y < sB) return true;
    }
    return false;
  }

  // -- petting -----------------------------------------------------------------------------------
  // PetSprite::HandleUserTugging 0x004BBD70 (vslot 0x4E4)
  handleUserTugging() {
    if (this.f4970) {
      if (this.gm.getCurrentGoalOf(-1, null, null, 100) !== null) this.cleanUpAfterTugging(0);
      return;
    }
    const ctl = this.getControlSprite();
    if (ctl === null || this.isThisAPet(ctl)) return;
    if (!this.shl.b2DA || this.shl.b2DB) return;
    const [cx, cy] = this.getSpriteLocation1(this.cursorSprite);
    if (!inRect(cx, cy, this.getSpriteDrawRect1(ctl))) return;
    let basket = false;
    const h = this.hostAlpo();
    if (h !== null) basket = this.isBasketLikeOf(h);
    let letGo = false;
    if (this.percentChance(this.mapTraitToRange(2, 0x50, 0))) {
      if (this.percentChance(this.mapTraitToRange(4, 0x64, 0))) letGo = true;
    }
    if (this.f3310 === this.mapFromUBall(3) && this.shl30() && this.getAdjValue(1) !== 0 && !basket && !letGo) {
      this.f4970 = 1;
      this.f4B20 = this.cursorSprite;
      this.resetStack(1, 5);
      this.newState(ST_TUGGEE);
      return;
    }
    this.detachSprites(-1, 0x29A);
    this.attachedToGrabbing(ctl);                  // ctl vslot 0x228
    this.mapAndPlayPetSound(9);
  }

  // -- tugging: the user pulls at what a dog holds in its mouth ---------------
  // PetSprite::CleanUpAfterTugging 0x00519F70 (vslot 0x604): only while tugging (+0x4970): +0x4970 = 0,
  // +0x3CBC = -1; flag -> ResetStack(0, 5), SetGoalProcessing(1). No draws.
  cleanUpAfterTugging(flag) {
    if (!this.f4970) return;
    this.f4970 = 0;
    this.f3CBC = -1;
    if (flag) {
      this.resetStack(0, 5);
      this.gm.setGoalProcessing(true);
    }
  }

  // AlpoSprite::AttachedToGrabbing 0x00522A30 (vslot 0x228) on sp: SetGrabbing(g_CursorSprite, 0) and
  // SetHoldPoint (vslot 0x40) at the cursor: the user holds it now. Not a scene toy (self-test): the event alone
  attachedToGrabbing(sp) {
    this.ev('sprite.attachedToGrabbing', sp, this.shl.f2F8, this.shl.f2FC);
    if (SS.isMouse(sp)) {                            // (mice.js)
      sp.mouseObj.setGrabbing(this.cursorSprite);
      sp.mouseObj.setHoldPoint(this.shl.f2F8, this.shl.f2FC);
      return;
    }
    if (!SS.isToy(sp)) return;
    const run = this.pet.run;
    setToyGrabbing(run, sp, this.cursorSprite, null);
    setToyHoldPoint(run, run.beh[sp.id], sp, this.shl.f2F8, this.shl.f2FC);
  }

  // XCursor::SetCursorPosition 0x00434C70: SetCursorPos -> the next frame's GetCursorPos. PORT: the run's
  // `at` (the scripted mouse moves from there on its next event); the window is taken as topmost
  setCursorPosition(x, y) {
    const run = this.pet.run;
    if ('at' in run) run.at = [x, y];
    this.ev('cursor.setCursorPosition', x, y);
  }

  // PetSprite::TuggeeBecomesTugger 0x00519FC0 (vslot 0x600)(sp, the toy; a pet tugger only)
  tuggeeBecomesTugger(sp) {
    const p = brainOf(this.f4B20);
    if (p != null) p.detachSprites(-1, 0x29A);
    this.attachSprite(sp, this.mapFromUBall(3), 1, -1, this.f4B20, 1, 0);
    this.mapAndPlayPetSound(0x26);
    this.pushUAction(0xD0);
    this.newState(ST_TUGGER);
  }

  // XSound::XSoundStopMine 0x00467D60 on the pet's own XSound: its sounds stop
  soundStopMine() {
    this.ev('soundStopMine');
    this.pet.run?.event?.(this.sprite, 'sound_stop_mine');
  }

  // PetSprite::TuggeeDraw 0x0051A030 (vslot 0x608)(toy)
  tuggeeDraw(toy) {
    const p = this.getBallPoint(this.sprite, this.mapFromUBall(3));
    let r = [...this.getSpriteDrawRect1(this.sprite)];
    if (this.f4B20 === this.cursorSprite) {
      if (this.vm.startPose !== this.mapFromUNeutral(0xF)) {
        this.setSpriteDrawPoint(toy, p[0], p[1]);
        const [lx, ly] = this.getSpriteLocation1(toy);
        this.setCursorPosition(lx, ly);
      } else {
        const shl = this.shl;
        const dx = shl.f2F8 - shl.f300, dy = shl.f2FC - shl.f304;
        r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
      }
    } else {                                     // 0x0051A146: a pet tugging
      let q;
      if (toy != null && this.getAdjValueOf(toy, 5) === 0x64 && (this.f3CBC ?? -1) >= 0) q = this.getBallPoint(toy, this.f3CBC);
      else q = this.getSpriteLocation1(toy);
      q = [q[0], q[1]];
      let pp = [p[0], p[1]];
      const pb = brainOf(this.f4B20);
      const pa = pb != null ? (pb.f4B34 ?? 0) : 0;
      if (this.vm.startPose === this.mapFromUNeutral(0xF) && pa !== 0xCE
          && Math.abs(q[0] - pp[0]) <= 5 && Math.abs(q[1] - pp[1]) <= 5) pp = q;
      const dx = q[0] - pp[0], dy = q[1] - pp[1];
      r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    }
    this.setDrawRect(r);
  }

  // PetSprite::HandlePetting 0x004BBFC0 (vslot 0x4E8)
  handlePetting() {
    let f12 = false;
    if (this.f4970 || !this.gm.processing || this.state() === 0x41) return;
    if (!(this.amIPetting() || this.f4A78 || this.f4A80)) {
      const r = this.pettingRect();                  // 0x004BC03E: g_Adpt's (+0x274 == 0) or g_Case's
      const [x, y] = this.getSpriteLocation1(this.sprite);
      const inside = inRect(x, y, r);
      if (this.f491A) return this.pettingTail(f12);
      const none = this.mapFromUBall(0);
      if (this.whichBallBeingPet() === none) return this.pettingTail(f12);
      if (this.f3B70 === -30000 && inside) return this.pettingTail(f12);
      const busy = this.gm.getCurrentGoalOf(-1, null, null, 100) !== null;
      const ug = this.userGrab();
      const st = this.state();
      f12 = st === 0x30;
      const f11 = ug === null ? (st === 0x43 || st === 0x3D) : this.getAdjValueOf(ug, 2) !== 6;
      for (let k = 0; k < 3; k++) { this.f4A50[k] = this.mapFromUBall(0); this.f4A5C[k] = 0; }
      const h = this.hostAlpo();
      if (!f11 && h !== null && this.isBasketLikeOf(h)) {
        this.resetStack(0, 5);
        this.f4A80 = 1;
        return;
      }
      if (busy || f12 || f11) return this.pettingTail(f12);
      const sp1 = ug !== null ? ug : EMPTY;
      this.handleRewarded4(sp1, this.cursorSprite, false, true);
      this.gotPlayedWith();
      if (pickState(this.getSpriteAttitude(0x25)) === 1) {
        if (this.percentChance(0x4B)) this.f3E39 = 1;
      }
      if (this.f3310 !== this.mapFromUBall(3)) this.detachSprites(-1, 0x29A);
      this.f4A79 = 0;
      this.initPettingModes();
      this.f4A7A = 0;
      this.f4A7C = 6;
      this.f4BA0 = 0;
      this.ev('bannerEvent');
      globalEvent(this.pet.run, 0);
      if (this.getIsNewborn()) iLoveYouMom(this, 0x23);                 // vslot 0x984
      const region = this.whichRegionBeingPet();
      this.resetStack(1, 5);
      this.petRegionSwitch(region);
      return;
    }
    return this.pettingTail(f12);
  }

  // HandlePetting 0x004BC34B
  pettingTail(f12) {
    if (!(this.amIPetting() || this.f4A80 || f12)) return;
    if (this.gm.getCurrentGoalOf(-1, null, null, 100) !== null && !this.f4A80 && !f12) {
      this.cleanUpAfterPetting();
      return;
    }
    const ug = this.userGrab();
    if (ug !== null && this.getAdjValueOf(ug, 2) !== 6) return;
    this.updatePettingCursor();
    this.updatePettingFuzz();
  }

  // PetSprite::WhichBallBeingPet 0x005515F0 (vslot 0x5A4)
  whichBallBeingPet() {
    const ug = this.userGrab();
    const ok = ug === null || this.getAdjValueOf(ug, 2) === 6;
    if (!this.shl.b2DA || !ok) return this.mapFromUBall(0);
    if (this.isShelfHere() && this.getIsBehindCase()) {
      const [x, y] = this.drawPoint(this.cursorSprite);
      if (inRect(x, y, this.spriteRect(this.caseSprite()))) return this.mapFromUBall(0);
    }
    const rect = this.getSpriteDrawRect1(this.sprite);
    const pt = this.getSpriteLocation1(this.cursorSprite);
    const ball = this.hitTest(rect, pt);
    if (ball < 0 || ball >= this.mapFromUBall(0x1E) || ball === this.mapFromUBall(0x15) || ball === this.mapFromUBall(0x14)) {
      return this.mapFromUBall(0);
    }
    return ball;
  }

  // PetSprite::WhichRegionBeingPet 0x00551750 (vslot 0x5BC)
  whichRegionBeingPet() {
    const ball = this.whichBallBeingPet();
    let tbl;
    if (this.getAdjValue(1) === 0) tbl = REGION_CAT;
    else if (this.getAdjValue(1) === 1) tbl = REGION_DOG;
    else return 6;
    const i = (ball + 1) >>> 0;
    if (i > 0x41) return 6;
    return tbl[i];
  }

  // PetSprite::PetRegionSwitch 0x005519D0 (vslot 0x5AC)
  petRegionSwitch(region) {
    const r = this.shl30() ? region : 6;
    if (r === 3 || r === 4 || r === 5) {
      this.setPettingMode(1);
      this.resetStack(1, 5);
      if (r === 3) this.pushUAction(0xBE);
      else if (r === 4) this.pushUAction(0xC1);
      else {
        const rr = this.getBadPetReaction();
        if (rr === 3) {
          if (this.getAdjValue(1) === 0) this.pushCatAction(0x6C);
          else this.pushDogAction(0xDB);
        } else if (rr === 4) this.pushUAction(1);
      }
      this.newState(ST_UPSET_PETTING);
      return;
    }
    if (this.state() === ST_PETTING && this.f4A79) this.setPettingMode(3);
    else this.setPettingMode(2);
    this.f4A79 = 0;
    this.newState(ST_PETTING);
  }

  getBadPetReaction() { return this.percentChance(0x32) ? 3 : 4; }       // 0x00551D10
  initPettingModes() { this.f49B0 = new Array(N_PETTING_MODES).fill(0); }  // 0x00551490
  setPettingMode(mode) { this.f49B0 = [mode, ...this.f49B0.slice(0, N_PETTING_MODES - 1)]; }   // 0x005514B0
  getPettingModeHistory(i) { return this.f49B0[i]; }                       // 0x005514E0

  // PetSprite::IsPetGettingMoreIntimate 0x005514F0 (vslot 0x5B8)
  isPetGettingMoreIntimate() {
    const n = this.mapTraitToRange(1, 10, 6);
    for (let i = 0; i < n - 1; i++) {
      if (this.getPettingModeHistory(i) !== this.getPettingModeHistory(i + 1)) return false;
    }
    const m = this.getPettingModeHistory(0);
    const dog = this.getAdjValue(1) === 1;
    if (m === 5) return this.percentChance(5);
    if (m === 3 && dog) return this.percentChance(0x4B);
    if (m === 4 && dog) return this.percentChance(5);
    return this.percentChance(0xF);
  }

  // PetSprite::GetCursorMovement 0x005518E0 (vslot 0x5C0)
  getCursorMovement() {
    if (this.f4A68 === -1) return 1;
    const [x, y] = this.getSpriteLocation1(this.cursorSprite);
    return roundDist(x - this.f4A68, y - this.f4A6C);
  }

  // PetSprite::HasUserStoppedPetting 0x00551B70 (vslot 0x5C4)
  hasUserStoppedPetting() {
    let [l, t, r, bt] = this.getSpriteDrawRect1(this.sprite);
    l -= 10; t -= 10; r += 10; bt += 10;
    const shl = this.shl;
    const down = shl.b2DA || shl.b2DB || shl.b2DC || shl.b2DD;
    const mov = this.getCursorMovement();
    const [x, y] = this.getSpriteLocation1(this.cursorSprite);
    if (mov === 0 && !this.isUserHoldingBrush()) return true;
    if (l <= x && x < r && t <= y && y < bt && down) return false;
    return true;
  }

  // PetSprite::UpdatePettingCursor 0x00551D30 (vslot 0x5D0)
  updatePettingCursor() {
    if (!this.cursorStackEmpty()) return;
    if (this.isUserHoldingBrush()) return;
    const reg = this.whichRegionBeingPet();
    this.f4A7C = reg;
    if (reg === 0 && !this.f4A7A) return;
    if (!this.f4A7A) { this.f4A7A = 1; return; }
    this.f4A7A = 0;
    if (reg === 0) {
      this.ev('cursor.pushStoredAction', 4, 1);
      xcursor(this.pet.run).pushStoredAction(4, 1);
      this.ev('cursor.pushStoredAction', 5, 1);
      xcursor(this.pet.run).pushStoredAction(5, 1);
      return;
    }
    const mode = this.getPettingModeHistory(0);
    let seq;
    if (reg === 1 || reg === 5 || reg === 7) seq = 0xB;
    else if (reg === 2) seq = mode === 2 ? 0xE : 0xA;
    else if (reg === 3 || reg === 4) seq = mode === 2 ? 0xB : 0xA;
    else if (reg === 6) seq = 0xA;
    else return;
    this.playCursorAnimation(seq);
  }

  // CursorSprite::PlayCursorAnimation 0x00533770 (cursor vslot 0x2E0)
  playCursorAnimation(seq) {
    const snd = seq === 0xA ? 0xA + crand(this.rng, 4) : seq === 0xB || seq === 0xE ? 0xE + crand(this.rng, 4) : -1;
    if (snd >= 0) {
      this.ev('cursor.playSoundIndex', snd, 0, 100, 0, 0);
      this.pet.run?.event?.(null, 'cursor.playSoundIndex', snd, 0, 100, 0, 0);   // the player's (xsound.js)
    }
    this.ev('cursor.pushStoredAction', seq, 1);
    xcursor(this.pet.run).pushStoredAction(seq, 1);
  }

  cursorStackEmpty() { return xcursor(this.pet.run).isCursorStackEmpty(); }   // XCursor::IsCursorStackEmpty 0x00434E80

  // PetSprite::UpdatePettingFuzz 0x00551E60 (vslot 0x5D4)
  updatePettingFuzz() {
    const ball = this.whichBallBeingPet();
    if (ball !== this.f4A50[0] && [0xA, 0xB, 0xC, 0xD, 0xE].every((u) => ball !== this.mapFromUBall(u))) {
      this.f4A50[2] = this.f4A50[1];
      this.f4A5C[2] = this.f4A5C[1];
      this.f4A50[1] = this.f4A50[0];
      this.f4A5C[1] = this.f4A5C[0];
      this.f4A50[0] = ball;
    }
    this.f4A5C[0] += 1;
    if (this.f4A5C[0] > 7) this.f4A5C[0] -= 2;
    for (const k of [1, 2]) {
      this.f4A5C[k] -= 1;
      if (this.f4A5C[k] < 0) this.f4A5C[k] = 0;
    }
    this.defuzzPet();
    for (let k = 0; k < 3; k++) {
      if (this.f4A50[k] !== this.mapFromUBall(0)) {
        this.ev('linez.setExtraFuzz', this.f4A50[k], this.f4A5C[k]);
        const L = linezOf(this);
        if (L !== null) setExtraFuzz(L, this.f4A50[k], this.f4A5C[k]);
      }
    }
  }

  defuzzPet() {                                       // PetSprite::DefuzzPet 0x00551C50: Linez::ClearExtraFuzz
    this.ev('linez.clearExtraFuzz');
    const L = linezOf(this);
    if (L !== null) clearExtraFuzz(L);
  }

  // PetSprite::CleanUpAfterPetting 0x00551C70 (vslot 0x5C8)
  cleanUpAfterPetting() {
    this.ev('cursor.pushTransitionToNeutral', 0);
    xcursor(this.pet.run).pushTransitionToNeutral(0);
    this.defuzzPet();
    if (this.getIsNewborn()) this.eyes('closed'); else this.eyes('resetEyelids');
    this.lookForward();
    const g = this.gm.activeGoalToken();
    if (g.f138 && !this.f4A78) {
      this.gm.deleteGoal(0, true);
      this.gm.updateGoals();
    } else this.gm.setPlanStepStatus(2);
  }

  // PetSprite::CanGoToSleepAfterPetting 0x00551F70 (vslot 0x5D8): always true
  canGoToSleepAfterPetting() {
    this.f4A78 = 1;
    this.gm.deleteAllGoalsBeyondIndex(-1, false);
    this.gm.addGoal(new GoalToken(GOAL_SLEEP, 0x62, EMPTY, EMPTY, 1, 1, 0));
    this.cleanUpAfterPetting();
    return true;
  }

  // PetSprite::AmIPetting 0x00552180 (vslot 0x5DC)
  amIPetting() { const s = this.state(); return s === 0x34 || s === 0x35 || s === 0x36 || s === 0x37; }

  // PetSprite::GotPlayedWith 0x004BD910 (vslot 0x7DC)
  gotPlayedWith() {
    const pi = this.petzinfo;
    const now = this.timeNow();
    if (ftol((now - (pi.f30 ?? 0)) * (1.0 / 86400.0)) > 0) this.bio[7].decrement(pi.f18 ?? 0);
    this.ev('vetRecord', 'PLAY', 100 - this.getPetBiorhythm2(7), 0x3C);
    vetRecord(this, 'PLAY', 100 - this.getPetBiorhythm2(7), 0x3C);
    pi.f30 = now;
    pi.f44 = now;
  }

  // PetSprite::HandleRewarded(sp1, sp2, b3, b4) 0x00517670 (vslot 0x8A4)
  // null_: sp1 is NULL, not g_EmptySprite
  handleRewarded4(sp1, sp2, b3, b4, null_ = false) {
    if (sp1 === EMPTY && sp2 === EMPTY && !null_) return;
    if (b3 && this.percentChance(0x5F)) return;
    this.learnByReinforcement(this.gm.activeGoalToken(), true, b3, b4);
    const tok = new GoalToken();
    tok.sp1 = sp1;
    tok.sp2 = sp2;
    this.learnByReinforcement(tok, true, b3, b4);
    if (b3) return;
    this.incrementTraitValue3(this.sprite, 3, 3);
    const s2 = sp2 === this.sprite ? this.cursorSprite : sp2;
    this.emotions.addEmotion(new EmotionToken(5, sp1, s2, 0, 100));
  }

  // PetSprite::LearnByReinforcement 0x00518220 (vslot 0x8AC): Personality::ReinforceAssociation for the
  // token (goal -1 or its Goal byte +0x16), the banner event, then for the control sprite unless it
  // is the token's plan sp1 (+0x54)
  learnByReinforcement(tok, b1, b2, b3) {
    const g = tok.goal;
    const e = this.gm.registry.goal(g);
    if (g === -1 || (e !== null && e.f16)) {
      this.ev('reinforceAssociation', tok.goal, tok.sp1, tok.sp2, b1 ? 1 : 0, b2 ? 1 : 0);
      this.reinforceAssociation(tok, b1, b2);
      if (b1 && !b2 && b3) { this.ev('bannerEvent', 0x1F80); globalEvent(this.pet.run, 14); }
    }
    const ctl = this.getControlSprite();
    if (ctl !== null && ctl !== undefined && ctl !== tok.pt.sp1) {
      this.ev('reinforceAssociation', -1, ctl, null, b1 ? 1 : 0, b2 ? 1 : 0);
      const t = new GoalToken();
      t.sp1 = ctl;
      this.reinforceAssociation(t, b1, b2);
    }
  }

  // PetSprite::SetPurring 0x0050BAD0 (vslot 0x824)
  setPurring(level) {
    if (this.getAdjValue(1) === 1) return;
    const old = this.f3EA0;
    if (level) {
      if (old === 0) this.pushLayeredUAction(0x266, 1, 0);
    } else if (old) this.pushLayeredUAction(0x269, 1, 0);
    this.f3EA0 = level;
  }

  // CharacterSprite::IsUserHoldingBrush 0x005316A0 (vslot 0x408)
  isUserHoldingBrush() {
    const h = this.getWhatThisSpriteIsHolding1(this.cursorSprite);
    return h !== null && h !== undefined && this.getAdjValueOf(h, 2) === 6;
  }

  getStackRemaining() { const st = this.vm.cur; return st.count - st.cursor; }   // 0x0045C710
  ffLevel() { return this.shl.ff_level ?? 0.0; }    // (g_ShlGlobals+0x2CC)->+0x1C. PORT: 0.0
  pickFrom(...args) { return args[crand(this.rng, args.length)]; }   // PickFrom2..6 0x0046BF20..
}

// ================================================================================================
// StateHeld::Execute 0x004A4040 (9)

// the pet carrying b (+0x3EE8, a sprite: born.js setPetIAmCarrying) -> its brain
function carrierOf(b) {
  const sp = b.f3EE8;
  return (sp && sp.pet && sp.pet.brain) || null;
}

export function stateHeld(b, enter, exit) {
  const shl = b.shl;
  const size = b.getBallSize(b.mapFromUBall(2));
  const f12 = b.f3EE8 !== 0;
  const f13 = b.getTraitValue2(b.sprite, 7) === 100;
  if (enter) {
    b.gm.setGoalProcessing(false);
    b.f4930 = 0;
    shl.f2C8 = b.sprite;
    b.f3B80 = null;
    b.f3B90 = -1;
    b.f3EA4 = f13 ? 0 : 1;
    b.f4B7C = 0;
    b.f4915 = 0;
    b.f3E84 = 0;
    b.f4A80 = 0;
    b.resetStack(2, 5);
    b.vm.suppress = 1;
    b.vm.target = null;
    if (!f12) {
      b.f4B99 = 1;
      b.ev('cursor.jumpCutToCursor', 0, 0);
      xcursor(b.pet.run).jumpCutToCursor(0, false);
      b.ev('cursor.pushTransitionToNeutral', 1);
      xcursor(b.pet.run).pushTransitionToNeutral(1);
      b.ev('forceFeedback.setLevel', 'g_0x59ACC0');
    } else b.f4B99 = 0;
    if (b.vmSprite330C() !== null && b.f3310 !== b.mapFromUBall(3)) b.detachSprites(0x32, 0x29A);
    if (b.f3EF8) {                                                   // 0x004A41D1: carrying a pet
      // kept only when it is this pet's own dependent (+0x4904 -> g_PetSpriteList +0x3698)
      if (b.f4904 === -1 || b.findPetByDependentId(b.f4904) !== b.f3EF8) b.detachSprites(-1, 0x29A);
    }
    if (b.isSpriteInContainer1(b.sprite)) b.moveSpriteToHere(b.sprite);   // 0x004A42B1
    b.vm.resetLayeredAction(0);
    b.soundStopMine();
    if (areWeAsleep(b) && b.shl30() && b.f4904 === -1) {
      b.eyes('closed');
      b.pushUAction(0x80);
      if (f13) b.mapAndPlayPetSound(0x13);
      b.f3E84 = 100;
    } else if (b.getIsNewborn()) {
      // 0x004A434A: carried and the carrier's +0x3310 != MapFromUBall(3) -> 0x75, else 0x77
      const c = f12 ? carrierOf(b) : null;
      b.pushUAction(c !== null && c.f3310 !== b.mapFromUBall(3) ? 0x75 : 0x77);
    } else b.pushUAction(b.shl30() ? 0x73 : 0x255);
    // 0x004A43A6: enableSwing to the carrier (+0x3EE8) when carried, else g_CursorSprite
    b.vm.pushScriptElements(V_ENABLE_SWING, b.spriteToken(f12 ? b.f3EE8 : b.cursorSprite), END);
    b.vm.f214 = 0;
    b.lookForward();
    b.f4B78 = 0;
    b.f4B98 = 0;
    b.f4B9C = 0;
    if (b.getIsDependent()) {                                       // vslot 0x138, 0x004A4404
      // carried by someone other than its mother (+0x4906), or held by the cursor
      if (!f12 || b.f3EE8 !== b.findPetByDependentId(b.f4906)) iLoveYouMom(b, 0x1D);
    }
  }
  if (exit) {
    b.stopAnySocialDiversion();
    if (!f12) {
      b.ev('cursor.pushTransitionToNeutral', 0);
      xcursor(b.pet.run).pushTransitionToNeutral(0);
      b.ev('forceFeedback.setLevel', 1.0);
      b.ev('forceFeedback.stop');
    }
    if (b.sm.next !== ST_DROPPED) {
      b.ev('fudger.setDriftTarget', 0x1E0, 0);
      b.vm.f214 = 1;
      b.ev('fudger.reset', 0x350);
      b.ev('fudger.reset', 0x298);
    }
    b.vm.swing = null;
    b.setGrabbing(null, 0);
    return;
  }
  if (b.f4910 || (!f12 && !shl.b2D0)) {
    b.resetStack(2, 5);
    b.vm.suppress = 1;
    b.newState(ST_DROPPED);
    return;
  }
  let f14 = false;
  if (f12) {
    b.vm.f214 = 0;
    b.ev('fudger.setAimTarget', 0x1E0, normAngle(b.getSpriteRotation1(b.f3EE8) + 0x40));
  } else if (b.areWeNearPetDoor()) {
    b.vm.f214 = 0;
    b.ev('fudger.setAimTarget', 0x1E0, b.getSpriteRotation1(b.sprite) > 0 ? 0x80 : -0x80);
    b.f4B7C = 0;
    f14 = true;
  } else if (!b.f4B7C) {
    const v = crand(b.rng, 100) < 0x32 ? b.rand2(-3, -1) : b.rand2(1, 3);
    b.ev('fudger.setDriftTarget', 0x1E0, v);
    b.f4B7C = 1;
  }
  const [popped, flags] = b.popScript();
  if (popped) return;
  if (flags & 1) heldScriptEnd(b, f12, f13, f14);
  const [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(2));
  const r = b.getSpriteDrawRect1(b.sprite);
  if (!f12) {
    const dx = shl.f2F8 - bx;
    const dy = shl.f2FC + cdiv(size, 2) - by;
    b.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  } else {
    // 0x004A4FC9: this pet's ball at the CARRIER's MapFromUBall(3) index (sic) minus its ball 2, [ORIG-BUG OB-33]
    // plus half the ball size for a cat
    const c = carrierOf(b);
    const [px, py] = b.getBallPoint(b.sprite, c !== null ? c.mapFromUBall(3) : -1);
    const half = b.getAdjValue(1) === 0 ? cdiv(size, 2) : 0;
    const dx = px - bx;
    const dy = py - by + half;
    b.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  }
}

// PetSprite::ILoveYouMom 0x0051E6D0 (vslot 0x984): goalinfant.js
function iLoveYouMom(b, goal) {
  if (typeof b.iLoveYouMom === 'function') b.iLoveYouMom(goal);
  else b.ev('unported', 'ILoveYouMom', goal);
}

// StateHeld 0x004A47E8..0x004A49AC: dep (id +0x4904) is not the pet carried (+0x3EF8) and the rounded
// distance between it and this pet > +0x3E08 * 2 (dep gone: null, this pet's own place)
function babyFar(b) {
  const dep = b.findPetByDependentId(b.f4904);
  if (dep === (b.f3EF8 || null)) return false;
  const [dx, dy] = b.getSpriteLocation1(dep);
  const [x, y] = b.getSpriteLocation1(b.sprite);
  return roundDist(dx - x, dy - y) > b.f3E08 * 2;
}

// StateHeld 0x004A46FE..0x004A4F11: the reaction at each script end
function heldScriptEnd(b, f12, f13, f14) {
  const rng = b.rng;
  let afraid;
  if (b.getOverallEmotionValue(6) > 0x32) afraid = true;
  else {
    const m = b.mapTraitToRange(3, 0x19, 0);
    afraid = crand(rng, 100) < m && !b.amINeverAfraid();
  }
  const angry = b.getOverallEmotionValue(4) > 0x32;
  let f15 = false;
  if (b.getTraitValue2(b.sprite, 2) >= 0x32) f15 = crand(rng, 100) < 0x5A;
  if (f13) b.f3E84 = crand(rng, 100) < 0x41 ? 100 : 0x41;
  const dog = b.getAdjValue(1) === 1;
  if (!b.shl30()) b.pushUAction(0x256);
  else if (b.f4904 !== -1 && babyFar(b)) {                         // 0x004A47D7
    b.mapAndPlayPetSound(0x15);
    b.pushUAction(0x79);
    if (b.f4B78 >= 1) {
      b.resetStack(2, 5);
      b.f4BA0 = 1;
      b.vm.suppress = 1;
      b.newState(ST_DROPPED);
    }
  } else if (f12) {                                                 // 0x004A4A07
    const c = carrierOf(b);
    b.eyes('closed');
    b.pushUAction(b.getIsNewborn() && c !== null && c.f3310 !== b.mapFromUBall(3) ? 0xA7 : 0x75);
    b.f4B9C = 0;
  }
  else if (b.getIsNewborn()) { b.eyes('closed'); b.pushUAction(0x75); }
  else heldAdult(b, afraid, angry, f15, f14, dog);
  b.f4B78 += 1;
  b.f4915 = 0;
}

// 0x004A4A9A: the adult's reactions (draws as they go)
function heldAdult(b, afraid, angry, f15, f14, dog) {
  const rng = b.rng;
  let go;
  if (afraid || (f15 && b.f4B78 > 10) || f14) {
    if (crand(rng, 100) < 0x5A && b.f3E84 === 0) {
      if (afraid) {
        b.eyes('sad');
        b.mapAndPlayPetSound(b.pickFrom(0x16, dog ? 0x2E : 0x39, 0x20));
      } else if (crand(rng, 100) < 0x32) {
        b.eyes('mean');
        b.mapAndPlayPetSound(0x15);
      }
      b.pushUAction(0x78);
      b.f4B9C = 0;
      return;
    }
    if (afraid) go = 'X';
    else if (f14 && b.f4B78 > 4) go = 'ANGRY';
    else go = 'ANGRYTEST';
  } else go = 'ANGRYTEST';
  if (go === 'ANGRYTEST') go = angry ? 'ANGRY' : 'X';
  if (go === 'ANGRY') {
    if (crand(rng, 100) < 0x4B && b.f3E84 === 0) {
      b.eyes('mean');
      b.mapAndPlayPetSound(b.pickFrom(0x19, 7, dog ? 0x30 : 0x36));
      b.pushUAction(0x78);
      b.f4B9C = 0;
      return;
    }
  }
  if (b.f4915) { heldY(b); return; }
  if (f15 || b.f4B78 > 10) {
    if (crand(rng, 100) < 0x4B && b.f3E84 === 0) {
      if (b.f4915) { heldY(b); return; }
      if (crand(rng, 100) < 0x1E) b.mapAndPlayPetSound(0x15);
      heldW(b);
      return;
    }
  }
  b.f4B9C += 1;
  if (b.f4B9C === 5) {
    const chance = cdiv(100 - b.getPetBiorhythm2(8), 3);
    if (crand(rng, 100) < chance) {
      b.f3E84 = Math.min(b.f3E84 + 0x32, 100);
      b.f4B9C = 0;
    }
  }
  if (b.f3E84 === 100) {
    b.eyes('closed');
    b.lookForward();
    b.pushUAction(0x81);
    if (crand(rng, 100) < 0x14) b.mapAndPlayPetSound(0x13);
    else if (crand(rng, 100) < 0x14) b.mapAndPlayPetSound(0x14);
    else if (crand(rng, 100) < 0xA) { b.eyes('tired'); b.f3E84 = 0; }
  } else if (b.f3E84 >= 0x32) {
    b.eyes('tired');
    b.pushUAction(0x7C);
  } else b.pushUAction(0x74);
}

// 0x004A4D88: fear (6) or anger (4) at the cursor, a squeal; then W
function heldY(b) {
  const m = b.mapTraitToRange(3, 100, 0);
  const e = crand(b.rng, 100) < m && !b.amINeverAfraid() ? 6 : 4;
  b.emotions.addEmotion(new EmotionToken(e, CURSOR, CURSOR, 0, 0x5A));
  b.mapAndPlayPetSound(b.pickFrom(0x16, 0x18, 0x15));
  heldW(b);
}

// 0x004A4EDF
function heldW(b) {
  b.eyes('mean');
  b.pushUAction(0x7B);
  b.f4B9C = 0;
  b.f3E84 = 0;
}

// ================================================================================================
// StateDropped::Execute 0x004A5170 (10)
export function stateDropped(b, enter, exit) {
  const juxt = b.isSpriteJuxtaposedWithShelf1(b.sprite, 1);
  if (enter) {
    if (droppedEnter(b, juxt)) return;
  }
  if (exit) {
    b.stopAnySocialDiversion();
    b.f3E84 = 0;
    b.f4919 = 0;
    b.setZ(0x32);
    return;
  }
  if (!enter) b.f4919 = 0;
  const [popped, flags] = b.popScript();
  if (popped) return;
  if (b.getIsNewborn()) newbornDrift(b);                 // 0x004A6574
  if (juxt) b.setZ(20000);
  if (b.cued(0)) {
    b.f3F18 = b.getPillowWeWereDroppedOn();
    if (b.f3F18 !== null) {
      setZfix(b.f3F18, b.sprite, 0);                         // its XTSmartPtr +0x3B80 = this pet
      b.setUsed(b.f3F18);                                    // vslot 0x278
    }
  }
  if (b.cued(6) && b.getTraitValue2(b.sprite, 5) === 0) {
    b.f3F18 = b.getPillowWeWereDroppedOn();
    if (b.f3F18 === null) {
      b.detachSprites(-1, 0x29A);
      b.bumpNearbyToys();
    }
  }
  if (!(flags & 1)) return;
  if (b.f4B34 === UA_FALL) {
    const [, t, , bt] = b.pet.s.rect;
    const [x, y] = b.getDrawPoint();
    const above = b.areaHorizonAt(x, y) - y;
    if (above > cdiv(bt - t, 3) || juxt || b.getSpeed() > SPEED_SWING) {
      b.f4B34 = UA_FALL;
      b.pushUAction(UA_FALL);
    } else {
      b.f4B34 = UA_LAND;
      b.pushUAction(UA_LAND);
    }
    b.popScript();
  } else if (b.f3E84 === 100) b.resumeAfterHeld(1);
  else if (!b.getIsNewborn() && b.gm.activeGoalToken().goal !== GOAL_PUT_TO_BED) b.newState(ST_GIMME_SPACE);
  else b.resumeAfterHeld(1);
}

// 0x004A51D0..0x004A6211 -> true when it left the state
function droppedEnter(b, juxt) {
  const shl = b.shl;
  b.f4B34 = 0;
  b.ev('fudger.setDriftTarget', 0x1E0, 0);
  b.vm.f214 = 1;
  b.f3EA4 = 1;
  b.f4919 = 1;
  b.f4B80 = b.getBallPoint(b.sprite, b.mapFromUBall(15));
  if (b.amIHostChar() && b.areWeNearPetDoor()) {                // 0x004A524D: a host leaves (one draw)
    b.f4B80 = b.getAnyOffEdgePoint(b.sprite);
    b.targetSpriteVslot38(...b.f4B80);
    b.gm.deleteAllGoalsBeyondIndex(-1, false);
    b.detachSprites(5, 0x29A);
    b.f4B9A = 1;
    b.gm.addGoal(new GoalToken(GOAL_GO_TO_SPRITE, 0x63, b.f4AF0, EMPTY, b.f3E08, -1, -1));
  }
  let flag13 = false;                               // byte [esp+0x13]
  if (b.f4904 !== -1) flag13 = droppedMother(b);    // 0x004A5347
  if (b.getIsNewborn()) {                           // 0x004A57F4 far from its mother
    const m = b.findPetById(b.f4906);               // NULL: GetSpriteLocation1 = own
    const [mx, my] = b.getSpriteLocation1(m !== null ? m.sprite : null);
    const [lx, ly] = b.getSpriteLocation1(b.sprite);
    if (roundDist(lx - mx, ly - my) > cdiv(b.f3E08, 2)) b.iLoveYouMom(GOAL_GO_TO_SPRITE);
  }
  if (b.getIsDependent() && b.areWeNearPetDoor() && !b.f4910) {   // 0x004A58C8
    b.ev('banner', 'BEvent', 0x2880 / 0x240);
    globalEvent(b.pet.run, 18);
    b.iLoveYouMom(GOAL_ENTER_PET_DOOR);
    if (b.getIsInfant()) {
      b.gm.deleteAllGoalsBeyondIndex(-1, false);
      b.gm.addGoal(new GoalToken(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 5, -1, -1));
    }
  }
  if (b.areWeNearPetDoor() && !b.getIsDependent() && !flag13 && !b.amIHostChar()) {
    b.vm.f214 = 1;
    b.ev('fudger.setNow', 0x1E0, 0x80);
    b.popScript();
    if (b.f4904 !== -1) b.f4B98 = 1;                // going in with the baby
    b.newState(ST_ENTER_PET_DOOR);
    return true;
  }
  const bk = b.getBasketNearby();
  if (bk !== null && b.getInitialBasketPeekType(bk) && !b.getIsDependent()) {
    if (b.f4904 === -1) {
      b.f4B20 = bk;
      b.newState(ST_DROPPED_IN_BASKET);            // petbasket.js
      return true;
    }
  }
  b.f496C = b.getLedgeNearby();
  const L = b.f496C;
  if (L !== null && L.rect[0] <= L.rect[2] && L.rect[1] <= L.rect[3] && !b.getIsNewborn() && b.f4904 === -1 && L.f29) {
    if (!L.interested.includes(b.sprite)) L.interested.push(b.sprite);   // +0x1C: XTSmartPtr(this)
    b.newState(ST_DROPPED_ONTO_LEDGE);             // goalledge.js
    return true;
  }
  if (b.f4904 !== -1) {                             // 0x004A5C4E carrying its dependent
    const dep = b.findPetById(b.f4904);
    // PORT: the original also adds it with both NULL
    if (dep === null) b.ev('unported', 'StateDropped mother without her dependent');
    else if (dep.sprite === b.f3EF8) {
      b.gm.deleteAllGoalsBeyondIndex(-1, false);
      b.gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x63, EMPTY, dep.sprite, 1, -1, -1));
    }
  }
  const dx = shl.f2F8 - shl.f300;
  const dy = shl.f2FC - shl.f304;
  const speed = roundDist(dx, dy);
  let v = speed;
  if (b.getAdjValue(1) === 0 && b.shl30() && !b.getIsNewborn()) {
    flag13 = false;
    if (0x28 < speed && speed < 0x96) {
      v = dx;                                       // QUIRK (kept): ebx := dx [ORIG-BUG OB-34]
      const x3 = b.getSpriteLocation1(b.sprite)[0] + 3 * dx;
      const [px0, , px1] = b.pet.run.playpen;
      if (b.getSpriteRotation1(b.sprite) > 0 && Math.abs(x3 - px0) < b.f3E08) flag13 = true;
      else if (b.getSpriteRotation1(b.sprite) < 0 && Math.abs(x3 - px1) < b.f3E08) flag13 = true;
    }
  } else flag13 = false;
  if (!flag13) b.vm.pushScriptElements(V_THROW_ME, END);
  const [, t, , bt] = b.pet.s.rect;
  const h = bt - t;
  const [x, y] = b.getDrawPoint();
  const hz = b.areaHorizonAt(x, y);
  let ang = ptToPtAngle([shl.f300, shl.f304], [shl.f2F8, shl.f2FC]);
  if (ang === NO_ANGLE) ang = 0;
  if (hz - y > cdiv(h, 2) || juxt || ((ang > 0x50 || ang < -0x50) && v > 0x32)) {
    b.f4B34 = UA_FALL;
    b.pushUAction(UA_FALL);
  }
  const ly = b.getSpriteLocation1(b.sprite)[1];
  const nearBottom = b.pet.run.playpen[3] - ly < b.f3E0C * 4;
  let wall = false;
  if (b.f4B34 !== UA_FALL && b.getAdjValue(1) === 0 && b.shl30() && Math.abs(v) > 0x1E) {
    if (flag13) wall = true;
    else if (!b.getIsNewborn()) {
      b.pushCatAction(b.pickFrom(0x20B, 0x181));   // a mid-air twist
      return false;
    }
  } else if (flag13) wall = true;
  if (wall && !b.getIsNewborn()) { wallBounce(b); return false; }
  if (b.f4B34 === UA_FALL) return false;
  if (!b.shl30()) { b.pushUAction(0x257); return false; }
  if (!nearBottom && !b.getIsNewborn() && upsetLanding(b)) { b.pushUAction(0x7E); return false; }
  if (b.f3E84 === 100) {
    b.pushUAction(0x83);
    b.gm.deleteAllGoalsBeyondIndex(-1, false);
    b.gm.addGoal(new GoalToken(GOAL_SLEEP, 0x62, EMPTY, EMPTY, 1, 1, 0));
    return false;
  }
  if (b.getIsNewborn()) {                           // 0x004A64AA
    b.eyesClosed();
    if ((b.f4B9A ?? 0) === 1) { b.f4B9A = 0; b.pushUAction(0x1AD); }
    else if ((b.f4B99 ?? 0) === 1) { b.f4B99 = 0; b.eyesClosed(); b.pushUAction(0x83); }
    else { b.eyesClosed(); b.pushUAction(0x76); }
    return false;
  }
  b.pushUAction(0x7D);
  return false;
}

// 0x004A5347..0x004A57EF: a pet with a dependent dropped -> byte [esp+0x13]
function droppedMother(b) {
  const dep = b.findPetById(b.f4904);
  const dsp = dep !== null ? dep.sprite : null;
  if (b.areWeNearPetDoor()) {
    if (dsp === (b.f3EF8 || null)) return false;
    b.ev('banner', 'BEvent', 0x2AC0 / 0x240);
    globalEvent(b.pet.run, 19);
    if (dep === null) { b.ev('unported', 'StateDropped mother at the pet door without its baby'); return true; }
    if (dep.getIsInfant()) {
      dep.gm.deleteAllGoalsBeyondIndex(-1, false);
      dep.detachSprites(-1, 0x29A);
      dep.gm.addGoal(new GoalToken(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 5, -1, -1));
    }
    b.gm.deleteAllGoalsBeyondIndex(-1, false);
    b.lookAtUser();
    b.gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, dsp, -1, -1, -1));
    b.gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x64, EMPTY, dsp, 0, 1, -1));
    return true;
  }
  const [dx, dy] = b.getSpriteLocation1(dsp);
  const [lx, ly] = b.getSpriteLocation1(b.sprite);
  if (roundDist(lx - dx, ly - dy) > 2 * b.f3E08) {
    b.gm.addGoal(new GoalToken(GOAL_GO_TO_SPRITE, 0x63, EMPTY, dsp, -1, -1, -1));
  }
  return false;
}

// 0x004A6574..0x004A6650: a newborn sinks a pixel a tick. No draws
function newbornDrift(b) {
  b.eyesClosed();
  if (b.f4B34 === UA_FALL || b.f4B34 === UA_LAND || b.isSpriteAboveHorizon1(b.sprite)) return;
  b.f4B80 = [b.f4B80[0], b.f4B80[1] + 1];
  const [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(15));
  const r = b.getSpriteDrawRect1(b.sprite);
  const mx = b.f4B80[0] - x, my = b.f4B80[1] - y;
  b.setDrawRect([r[0] + mx, r[1] + my, r[2] + mx, r[3] + my]);
}

// 0x004A6297..0x004A6372: true -> UAction 0x7E
function upsetLanding(b) {
  const rng = b.rng;
  if (b.getTraitValue2(b.sprite, 5) === 0) return true;
  if (b.getPetBiorhythm2(1) > 0x62) {
    if (crand(rng, 100) < 10) return true;
  }
  if (b.getPetBiorhythm2(2) > 0x4B) {
    const m = b.mapBiorhythmToRange(2, 0, 10);
    if (crand(rng, 100) < m) return true;
  }
  if (b.getAdjValue(1) !== 0) return false;
  if (crand(rng, 100) >= 0x19) return false;
  return b.getTraitValue2(b.sprite, 0) < 0x14 && b.getTraitValue2(b.sprite, 1) > 0x50 && b.getTraitValue2(b.sprite, 2) < 0x14;
}

// 0x004A60EB..0x004A6211 (cats): bounce off the playpen wall
function wallBounce(b) {
  b.vm.swing = null;
  b.ev('fudger.reset', 0xA80);
  b.ev('fudger.reset', 0xB38);
  const [px0, , px1] = b.pet.run.playpen;
  const x = b.getSpriteRotation1(b.sprite) > 0 ? px0 + 4 : px1 - 4;
  const y = b.getSpriteLocation1(b.sprite)[1] + b.f3E0C;
  const ball = b.mapFromUBall(4);
  const f0 = b.getSpriteRotation1(b.sprite) > 0 ? 0x40 : -0x40;
  b.vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, f0, V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 1, 0,
    V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 2, 0, V_ALIGN_BALL_TO_PT_SETUP, ball, x, y, END);
  b.pushCatAction(0x20C);
  b.pushCatAction(0x130);
  b.mapAndPlayPetSound(b.pickFrom(0x20, 0x19, 0x15, 0x18));
}

// ================================================================================================
// StateGimmeSpace::Execute 0x004A6A00 (0xB)
export function stateGimmeSpace(b, enter, exit) {
  const off = !b.gm.processing;
  if (enter) {
    b.f3F28 = null;
    b.f4B7C = 0;
    for (const p of b.otherPets()) {
      if (b.f3F28 !== null) break;
      if (p === b.sprite || p === b.f3EF8) continue;
      if (b.amITooCloseToSprite(p)) b.f3F28 = p;
    }
    // vslot 0x424; its bool answer is taken for the count: the first alone (0x004A6B98) [ORIG-BUG OB-370]
    for (const p of b.getOtherPetSprites(-1).slice(0, 1)) {
      if (b.f3F28 !== null) break;
      if (p === b.sprite || p === b.f3EF8) continue;
      if (b.amITooCloseToSprite(p)) b.f3F28 = p;
    }
    if (b.f3F28 !== null) {
      b.setHeadTracking(1, b.f3F28, 0, 0x9C4, 0);
      b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(9));
    } else if (off) {
      if (b.f3F18 !== null && b.gm.activeGoalToken().priority <= 0x62) {
        const pillow = b.f3F18;
        b.gm.addGoal(new GoalToken(GOAL_SLEEP, 0x62, pillow, EMPTY, b.getPetBiorhythm2(0) < 0x28 ? 1 : 0, 0, 1));
        b.f3F18 = null;
        b.resumeAfterHeld(off);
        return;
      }
      b.f3F18 = null;
      b.f3EA4 = 1;
      const lx = b.getSpriteLocation1(b.sprite)[0];
      const [px0, , px1] = b.pet.run.playpen;
      const left = lx < px0 + cdiv(px1 - px0, 2) ? 1 : 0;
      const rot = b.getSpriteRotation1(b.sprite);
      let done = false;
      if (rot < -0x60 || rot > 0x60) {
        if (crand(b.rng, 100) < 0x4B) {
          if (b.getPetBiorhythm2(0) >= 0x32) b.pushUAction(0x40 + left);
          else b.pushUAction(0x42 + left);
          b.pushUAction(0x44);
          done = true;
        }
      }
      if (!done && crand(b.rng, 100) < 0x4B && b.shl30()) b.pushUAction(0x1DF);
    }
  }
  if (exit) {
    if (b.f3F28 === null) b.stopAnySocialDiversion();
    return;
  }
  let [popped, flags] = b.popScript();
  if (popped) return;
  if ((flags & 1) && b.f3F28 !== null) {
    if (b.amITooCloseToSprite(b.f3F28)) {
      b.pushUAction(b.getIsAdult() ? 0x13 : 0x14);
      [popped, flags] = b.popScript();
      if (popped) return;
    } else b.f3F28 = null;
  }
  if (b.f3F28 === null && !b.f4B7C) {
    b.f4B7C = 1;
    b.resumeAfterHeld(off);
  }
}

// ================================================================================================
// The petting states (0x34..0x37)

// StatePetting::Execute 0x0054FFC0 (0x34)
export function statePetting(b, enter, exit) {
  const rng = b.rng;
  const dog = b.getAdjValue(1) === 1;
  const cat = b.getAdjValue(1) === 0;
  if (enter) {
    b.shl.f2C8 = b.sprite;
    b.f4B7C = 0;
    b.f4A68 = -1;
    b.f4A6C = -1;
    b.f4BA0 = 0;
    b.f4B78 = 0;
    if (crand(rng, 100) < 0x32) {
      if (b.getIsNewborn()) b.mapAndPlayPetSound(b.pickFrom(0xD, 0xE));
      else {
        const s = dog ? 0x2F : 0x1F;
        b.mapAndPlayPetSound(b.pickFrom(s, s, s, 0x1E, 0x1E));
      }
    }
    if (!b.getIsNewborn()) { b.lookAtUser(); b.eyes('normal'); } else b.eyes('closed');
  }
  if (exit) {
    if (b.sm.next !== ST_PETTING) b.setPurring(0);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  b.f4BA0 += 1;
  if (b.shl.b2DA) {
    if (b.ffLevel() !== FF_PETTING_LEVEL) b.ev('forceFeedback.setLevel', FF_PETTING_LEVEL);
    if (!b.getIsNewborn() && cat) {
      if (crand(rng, 100) < 1) {
        if (b.f3EA0 === 0) b.setPurring(1 + (b.getTraitValue2(b.sprite, 1) >= 0x32 ? 1 : 0));
        else if (!b.getIsNewborn() && crand(rng, 100) < 0x19) b.setPurring(0);
      }
    }
    if (b.getIsNewborn()) {
      if (crand(rng, 100) < 0x14) b.mapAndPlayPetSound(b.pickFrom(0xD, 0xE));
    } else if (pettingButtonMode(b, dog, cat)) return;
  } else if (b.ffLevel() === FF_PETTING_LEVEL) {
    b.ev('forceFeedback.setLevel', 1.0);
    b.ev('forceFeedback.stop');
  }
  if (b.getStackRemaining() < 5 && b.f4B7C === 1) {
    [b.f4A68, b.f4A6C] = b.getSpriteLocation1(b.cursorSprite);
    b.f4B7C = 0;
  }
  if (b.f4BA0 === 1 || crand(rng, 100) < 1) {
    const other = b.getOtherSuitablePet();
    if (other !== null && other !== undefined) b.pushEventTo(other, 0x2B, EMPTY, b.sprite);   // other vslot 0x77C
  }
  if (!(r & 1)) return;
  b.incrementTraitValue3(b.sprite, 3, 1);
  const mov = b.getCursorMovement();
  const region = b.whichRegionBeingPet();
  if (!b.getIsNewborn() && b.getPettingModeHistory(0) === 2 && crand(rng, 100) < 0x1E && region >= 3 && region <= 5) {
    b.petRegionSwitch(region);
    return;
  }
  const stopped = b.hasUserStoppedPetting();
  if (stopped && crand(rng, 100) < 0x14) {
    if (b.getIsNewborn()) b.cleanUpAfterPetting();
    else b.newState(ST_MAY_END_PETTING);
    return;
  }
  b.f4B7C = 1;
  if (b.getIsNewborn()) {
    b.pushUAction(0x1AC);
    pettingEnd(b);
    return;
  }
  if (b.isPetGettingMoreIntimate() && !stopped) {
    b.setPettingMode(b.getPettingModeHistory(0) + 1);
    if (b.getPettingModeHistory(0) === 3 && dog && crand(rng, 100) < 0x32) b.setPettingMode(b.getPettingModeHistory(0) + 1);
    b.lookForward();
  } else b.setPettingMode(b.getPettingModeHistory(0));
  if (b.isUserHoldingBrush() || !b.shl30()) b.setPettingMode(2);
  let m = b.getPettingModeHistory(0);
  if (cat && m === 4) m = 5;
  if (m === 2) pettingMode2Action(b, region, mov, cat);
  else if (m === 3) {
    if (stopped) { b.lookAtUser(); b.pushUAction(0xA4); } else b.pushUAction(0xA9 + (mov >= 10 ? 1 : 0));
  } else if (m === 4) {
    if (stopped) { b.lookAtUser(); b.pushUAction(b.pickFrom(0xA5, 0xC8)); } else b.pushUAction(b.pickFrom(0xBB, 0xBB, 0xBB, 0xBB, 0xC5, 0xC6));
  } else if (m === 5) {
    if (stopped) { b.lookAtUser(); b.pushUAction(0xA5); }
    else if (crand(rng, 100) < 0x32) b.pushUAction(0xBB);
    else if (b.getPettingModeHistory(0) === 5) b.pushUAction(0xA6);
    else b.pushUAction(0xBA);
  } else if (m === 6) {
    b.newState(ST_AFTER_PETTING);
    return;
  }
  pettingEnd(b);
}

// StatePetting 0x00550B93
function pettingEnd(b) {
  b.f4B78 += 1;
  const [popped] = b.popScript();
  if (!popped) b.shl.f2C8 = b.sprite;
}

// StatePetting 0x0055026E: the button-down switch on the mode -> true when
// CanGoToSleepAfterPetting ran
function pettingButtonMode(b, dog, cat) {
  const rng = b.rng;
  const m = b.getPettingModeHistory(0);
  if (m === 2) {
    const sp = b.vm.startPose;
    const flag = sp === b.mapFromUNeutral(0x17) || sp === b.mapFromUNeutral(0x16) || sp === b.mapFromUNeutral(2)
      || sp === b.mapFromUNeutral(4) || sp === b.mapFromUNeutral(0xC);
    if (crand(rng, 100) < (cat ? 2 : 10) && b.f3EA0 === 0) {
      let s;
      if (!flag && b.f4B78 >= 3) s = b.pickFrom(dog ? 0x27 : 0x1B, dog ? 0x34 : 0x1C, 0x1A, 0xF);
      else s = b.pickFrom(0x1A, 0xF);
      b.mapAndPlayPetSound(s);
    }
    if (crand(rng, 100) < 5) {
      if (crand(rng, 2) === 0) b.lookAtUser(); else b.lookForward();
    }
    if (crand(rng, 100) < 5) {
      if (crand(rng, 2) === 0) b.eyes('normal'); else b.eyes('pleased');
    }
  } else if (m === 3) {
    if (crand(rng, 100) < (cat ? 5 : 0x14)) {
      b.mapAndPlayPetSound(b.pickFrom(dog ? 0x2D : 0x1F, dog ? 0x34 : 0x1F, 0x1D, 0xF));
    }
    if (crand(rng, 100) < 5) {
      const k = crand(rng, 3);
      if (k === 0) { b.lookAtUser(); b.lookForward(); }   // falls through (sic) [ORIG-BUG OB-35]
      else if (k === 1) b.lookAtRandomPoint();
      else b.lookForward();
    }
    if (crand(rng, 100) < 5) {
      const k = crand(rng, 3);
      if (k === 0) b.eyes('normal');
      else if (k === 1) b.eyes('closed');
      else b.eyes('pleased');
    }
  } else if (m === 4) {
    if (crand(rng, 100) < 0x1E) {
      if (dog) b.mapAndPlayPetSound(b.pickFrom(0x34, 0x1D, 0x2D, 0x34, 0xF));
      else if (crand(rng, 100) < 0x14) b.mapAndPlayPetSound(b.pickFrom(0x1F, 0xF));
      if (b.f4BA0 > 0x118 && crand(rng, 100) < 3) return b.canGoToSleepAfterPetting();
    }
  } else if (m === 5) {
    if (crand(rng, 100) < 0x1E) {
      const d1 = dog ? 0x34 : 0x1F;
      b.mapAndPlayPetSound(b.pickFrom(9, d1, d1, dog ? 0x2D : 0x1F, 0xF));
      if (b.f4BA0 > 0x276 && crand(rng, 100) < 10) return b.canGoToSleepAfterPetting();
    }
  }
  return false;
}

// StatePetting 0x005509B1: the mode-2 UAction (startPose = +0x302C)
function pettingMode2Action(b, region, mov, cat) {
  const rng = b.rng;
  const shl30 = b.shl30();
  if (region === 0) { b.pushUAction(1); return; }
  const sp = b.vm.startPose;
  const fast = mov >= 10 ? 1 : 0;
  if (sp === b.mapFromUNeutral(0x17) && b.f4B78 < 5 && shl30) { b.pushUAction(0xA7 + fast); return; }
  if (sp === b.mapFromUNeutral(0x16) && b.f4B78 < 5 && shl30) { b.pushUAction(0xA9 + fast); return; }
  if ((sp === b.mapFromUNeutral(2) || sp === b.mapFromUNeutral(3)) && b.f4B78 < 5) {
    b.pushUAction(shl30 ? 0xAB + fast : 0x1B);
    return;
  }
  if (sp === b.mapFromUNeutral(0xC) && b.f4B78 < 5 && shl30) { b.pushUAction(0xAD); return; }
  if (sp === b.mapFromUNeutral(4) && b.f4B78 < 5 && shl30) { b.pushUAction(0xAE); return; }
  const p = b.mapTraitToRange(0, 3, 8);
  if (crand(rng, 100) < p) { b.pushUAction(shl30 ? 0xBC : 0x25B); return; }
  if (region === 1) b.pushUAction(mov >= 10 && shl30 ? 0xB0 : 0xAF);
  else if (region === 2) b.pushUAction(mov >= 10 && shl30 ? 0xB2 : 0xB1);
  else if (region === 7) {
    if (!shl30 && cat) b.pushUAction(0xB4);
    else if (mov < 10) b.pushUAction(b.pickFrom(0xB3, 0xC2));
    else b.pushUAction(b.pickFrom(0xB4, 0xC3, 0xC4));
  } else if (mov > 0x1E && shl30) {
    if (crand(rng, 100) < 0x4B) {
      b.pushUAction(0xB6 + (crand(rng, 100) >= 0x32 ? 1 : 0));
      return;
    }
    const rr = b.getBadPetReaction();
    if (rr === 3) {
      b.pushUAction(0x61);
      b.setHeadTracking(1, b.cursorSprite, 0, 0x9C4, 0);
      if (cat) b.pushCatAction(b.pickFrom(0x6C, 0x257));
      else b.pushDogAction(0xDB);
    } else if (rr === 4) b.pushUAction(0xB5);
  } else if (shl30) b.pushUAction(0xB8 + (mov < 10 ? 1 : 0));
  else b.pushUAction(cat ? 0xB4 : 0xB3);
}

// StateMayEndPetting::Execute 0x00550F90 (0x35)
export function stateMayEndPetting(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4A70 = b.getPettingModeHistory(0);
    b.lookAtUser();
    const k = crand(rng, 4);
    if (k === 0) b.eyes('normal');
    else if (k === 1) b.eyes('wide_open');
    else b.eyes('sad');
  }
  if (exit) { b.lookForward(); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (crand(rng, 100) < 5) b.mapAndPlayPetSound(b.pickFrom(3, 0x1A, b.getAdjValue(1) === 1 ? 0x2F : 0x1F, 0x1C));
  if (!(r & 1)) return;
  b.lookAtUser();
  const mov = b.f4A68 !== -1 && b.f4A6C !== -1 ? b.getCursorMovement() : 0;
  const region = b.whichRegionBeingPet();
  if (region && mov && b.shl.b2DA) { b.petRegionSwitch(region); return; }
  if (b.getPettingModeHistory(0) <= 1) { b.cleanUpAfterPetting(); return; }
  const m = b.getPettingModeHistory(0);
  const p = b.mapTraitToRange(2, 0x14, 0x32);
  if ((m !== 2 && crand(rng, 100) < p) || crand(rng, 100) < cdiv(p, 2)) b.setPettingMode(m - 1);
  const ua = { 2: 1, 3: 0xA4, 4: 0xA5, 5: 0xA5, 6: 0xA5 }[b.f4A70];
  if (ua !== undefined) b.pushUAction(ua);
  b.popScript();
}

// StateAfterPetting::Execute 0x005512A0 (0x36)
export function stateAfterPetting(b, enter, exit) {
  if (enter) {
    b.resetStack(1, 5);
    if (crand(b.rng, 100) < 0x32) {
      if (b.canGoToSleepAfterPetting()) return;
    } else b.pushUAction(0xBD);
  }
  if (exit) { b.eyes('resetEyelids'); return; }
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) b.cleanUpAfterPetting();
}

// StateUpsetPetting::Execute 0x00551410 (0x37): no draws; the enter flag is not read
export function stateUpsetPetting(b, enter, exit) {
  if (exit) { b.eyes('resetEyelids'); return; }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (b.getPettingModeHistory(0) > 2) b.newState(ST_PETTING);
  else b.cleanUpAfterPetting();
}

// ================================================================================================
// Dropped at the pet door (the carrying case's): in through it
// g_ShlGlobals+0x2C8 == this: the port keeps a brain there (petcase.js) or the pet's sprite (here)
const isMe = (b, v) => v !== null && v !== undefined && (v === b || v === b.sprite);

// StateEnterPetDoor::Execute 0x004A3720 (0xD)
export function stateEnterPetDoor(b, enter, exit) {
  const door = b.pickDoor();
  const shl = b.shl;
  let carried = null;
  if (!exit && b.f4904 !== -1) {                   // 0x004A37F5
    carried = b.findPetById(b.f4904);
    const mine = b.getPetIAmCarrying();                             // +0x3EF8, a sprite
    if (mine !== (carried ? carried.sprite : null)) {
      b.ev('log', '====> Mommy Abadandoned Baby!!! <====');
      b.gm.setPlanStepStatus(4);
      return;
    }
  }
  if (door === null || door === undefined) return;
  if (enter) {                                     // 0x004A3889
    const wasOff = !b.gm.processing;
    if (b.f4904 === -1) b.detachSprites(0x4B, 0x5A);
    b.f4B78 = 0;
    b.f4B7C = 0;
    b.gm.setGoalProcessing(false);
    if (wasOff) { b.resetStack(2, 5); b.supressNextAutoTransition(); }
    const r = door.rect;
    const cx = cdiv(r[0] + r[2], 2), cy = cdiv(r[1] + r[3], 2);
    b.lookForward();                               // vslot 0x3B0
    const ball = b.mapFromUBall(1);
    const tgt = b.getSpriteRotation1(b.sprite) > 0 ? 0x80 : -0x80;
    const y = wasOff ? cy + 0x14 : cy - 0x14;
    b.vm.pushScriptElements(0x40000039, 0, 2000, 0x4000003A, 0, tgt, V_ALIGN_BALL_TO_PT_SETUP, ball, cx, y, END);
    b.f4B34 = wasOff ? 0x7F : 0x86;
    b.pushUAction(b.f4B34);
    b.f4B80 = [cx, cy];
  }
  if (exit) return;
  if (b.f4B7C) {                                   // 0x004A3A3D
    if (!(shl.f4D8 ?? 0)) {
      b.f3B80 = null;
      b.f3B90 = -1;
      b.enterBackyard();                           // vslot 0x3A8
    }
    return;
  }
  const r = door.rect;
  const cx = cdiv(r[0] + r[2], 2), cy = cdiv(r[1] + r[3], 2);
  if (cx !== b.f4B80[0] || cy !== b.f4B80[1]) {    // the case moved
    const [lx, ly] = b.getSpriteLocation1(b.sprite);
    b.alpoSetDrawPoint(lx + cx - b.f4B80[0], ly + cy - b.f4B80[1]);
    b.clipRect = [...door.rect];
    b.f4B80 = [cx, cy];
  }
  const [popped, flags] = b.popScript();
  if (popped || !(flags & 1)) return;
  if (b.f4B34 === 0x3E) {                          // 0x004A3B62
    b.gm.setGoalProcessing(true);
    b.gm.setPlanStepStatus(4);
    return;
  }
  if (b.f4B34 === 0x86 && door.locked && b.shl30() && b.f4904 === -1) {   // 0x004A3B8C
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.f4B34 = 0x3E;
    b.pushUAction(0x3E);
    const pt = projectPoint([0, 0], b.getSpriteRotation1(b.sprite), 0x19);
    if (b.f4904 === -1) b.detachSprites(0x4B, 0x5A);
    const kase = SS.theCase(b.pet.run);            // (0x004A3C35: no IsShelfHere0; the Adoption Center's door too)
    kase.setVelocity(pt[0], pt[1]);                // g_Case vslot 0x29C
    kase.playCaseSound(b.pet.run, crand(b.rng, 7) + 5);   // g_Case vslot 0x2A8
    b.popScript();
    return;
  }
  b.f4B34 = 0x13;                                  // 0x004A3C93
  b.pushUAction(0x13);
  const withCarried = carried !== null && carried !== undefined && b.f4B98;
  if (b.f4B78 === 1) {
    door.moveAlpoInside(b);                        // door Host vslot 0x14
    b.vm.f214 = 0;
    b.ev('fudger.setDriftTarget', 0x1E0, 2);
    door.setOpen(0, 1);
    if (isMe(b, shl.f2C8)) shl.f2C8 = b.getOtherSuitablePet();   // vslot 0x428
    if (withCarried) carried.f4913 = 0;
    b.f4913 = 0;
    b.ev('postMessage', 0x85D);                    // to g_DlgGlobals+0x24, if any
    postPhoto(b.pet.run);
    b.pushEventToAllPetz(1, b.sprite, b.sprite, b.sprite);
    if (withCarried) b.pushEventToAllPetz(1, carried.sprite, carried.sprite, carried.sprite);
  }
  if (b.f4B78 === 0) {                             // 0x004A3DDB
    b.f3E10 = 1;
    b.setClip(door.rect, -32000, 0);
    if (withCarried) { carried.f3E10 = 1; carried.setClip(door.rect, -32000, 0); }
    b.ev('fudger.setNow', 0x1E0, 0x80);
    b.ev('fudger.setAimOff', 0x350, 0);            // byte +0x384
    b.ev('fudger.setAimTarget', 0x350, 10);
    if (shl.f274 ?? 0) {
      for (const off of [0xE18, 0xED0]) {
        b.ev('fudger.setDefaultAimRate', off, 200, 3, 0x5A, 0);
        b.ev('fudger.setAimOff', off, 0);          // byte +0xE4C / +0xF04
        b.ev('fudger.setAimTarget', off, -0x1E);
      }
    }
    door.setOpen(2, 1);
  } else {                                         // 0x004A3EF7
    const d = door.rect;
    const p = b.getSpriteDrawRect1(b.sprite);
    if (!(d[0] < p[2] && d[1] < p[3] && d[2] > p[0] && d[3] > p[1])) b.f4B7C = 1;
  }
  b.f4B78++;
}

// ================================================================================================
// Tugging: the user pulls at the toy a dog holds in its mouth (HandleUserTugging -> 0x3B)
// StateTuggee::Execute 0x00518AC0 (0x3B)
// StateTuggee's enter with a pet tugger, |rotation| > 0x40 (as goalface's nip z-fix)
function tugZfix(b) {
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (p != null) { p.f3B80 = p.f3B8C = null; p.f3B90 = -1; }
  b.f3B80 = b.f3B8C = sp;
  b.f3B90 = sp != null ? 2 : -1;
  b.f3B7C = 1;
}

export function stateTuggee(b, enter, exit) {
  const rng = b.rng;
  const cursor = b.cursorSprite;
  if (enter) {
    b.gm.setGoalProcessing(false);
    b.f3EA4 = 0;
    b.f4970 = 1;
    if (b.f4B20 === cursor) {
      b.f4AB0 = b.f330C;
      b.forceFeedback(FF_TUGGING_LEVEL);           // 0x004CB9F0(&0.3f)
      b.f4988 = 1;
    } else {                                     // 0x00518B81: a pet tugger
      if (Math.abs(b.getSpriteRotation1(b.sprite)) > 0x40) tugZfix(b);
      const p = brainOf(b.f4B20);
      b.f4AB0 = p != null ? p.vmSprite330C() : null;   // the tugger's +0x330C
      b.f4988 = 0;
    }
    const loc = b.getSpriteLocation1(b.f4AB0);
    b.f4974 = [loc[0], loc[1]];
    b.f497C = [loc[0], loc[1]];
    b.f4984 = b.getSpriteRotation1(b.sprite);
    b.lookForward();
    b.eyeTrackSprite1(b.f4B20, true);                    // vslot 0x678
    if (b.isThisADogLieDownNeutral(b.vm.startPose)) {   // +0x302C
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.pushUAction(0xD8);
    }
    b.f4B34 = 0xCB;
    b.pushUAction(0x61);
    b.pushUAction(b.f4B34);
    b.mapAndPlayPetSound(0x26);
    b.f4B98 = 0;
    b.f4B78 = 0;
  }
  if (exit) {
    b.f3B80 = null;
    b.f3B90 = -1;
    b.vm.f214 = 1;
    if (b.f4988) { b.forceFeedback(1.0); b.forceFeedback('stop'); }   // 0x004CBB10
    const nx = b.sm.next;
    if (nx === ST_TUGGING_TO_SNAGGING || nx === ST_TUG_END || nx === ST_TUGGER) return;
    b.cleanUpAfterTugging(0);
    return;
  }
  if (crand(rng, 100) < 0x19) b.mapAndPlayPetSound(0x26);
  let [popped, flags] = b.popScript();
  if (popped) return;
  const l4 = b.getSpriteLocation1(b.f4AB0);
  b.f4974 = [l4[0], l4[1]];
  let done;
  if (b.f4B20 === cursor) done = !b.shl.b2DA && !b.shl.b2DB;
  else {
    const p = brainOf(b.f4B20);                  // its +0x3D08 vslot 8
    done = (p != null ? p.sm.cur : -1) !== ST_TUGGER;
  }
  let ang = ptToPtAngle(b.f497C, b.f4974);         // vslot 0x380
  if (ang === NO_ANGLE) ang = 0;
  const d = roundDist(b.f497C[0] - b.f4974[0], b.f497C[1] - b.f4974[1]);
  if (done) {
    if (d <= 0xA || b.f4B34 === 0xD2) { b.cleanUpAfterTugging(1); return; }
    b.f4B34 = 0xD4 + (b.f4B20 === cursor ? 1 : 0);
    b.newState(ST_TUG_END);
    return;
  }
  const pulled = Math.abs(normAngle(b.f4984 - ang)) > 0x5A && b.vm.startPose === b.mapFromUNeutral(0xF);
  if ((pulled || d > 0x1E) && b.f4B20 === cursor) {   // 0x00518F98: the user has it
    b.detachSprites(-1, 0x29A);
    b.attachedToGrabbing(b.f4AB0);
    if (b.canISnagHang()) {                        // vslot 0x3A0
      const chance = (b.mapTraitToRange(1, 0x4B, 0x19) !== 0 && b.getAdjValueOf(b.f4AB0, 5) !== 0x64) ? 1 : 0;
      if (crand(rng, 100) < chance) {
        b.f4B20 = b.f4AB0;                         // XTSmartPtr +0x4B14
        b.newState(ST_TUGGING_TO_SNAGGING);
        return;
      }
    }
    b.resetStack(1, 5);
    b.cleanUpAfterTugging(1);
    return;
  }
  if (b.f4988) {                                   // 0x0051909C: turn with the pull
    if (d > 0x14 || Math.abs(normAngle(b.f4984 - ang)) > 0x3C) {
      const a = ang + 0x80;
      let cur = b.f4984 + 0x80;
      if (a > cur) cur += Math.min(a - cur, 2);
      else if (a < cur) cur -= Math.min(cur - a, 2);
      b.f4984 = normAngle(cur - 0x80);
      b.f497C = b.f4974;
    }
    b.vm.f214 = 0;
    b.ev('fudger.setAimRate', 0x1E0, 600);
    b.ev('fudger.setAimTarget', 0x1E0, b.f4984);
  }
  if (flags & 1) {                                 // 0x0051918D
    const chance = (b.f4B20 === cursor && b.f4B78 === 0) ? b.mapTraitToRange(1, 0x14, 0x4B) : b.mapTraitToRange(1, 5, 0x1E);
    if (crand(rng, 100) < chance) {                // let go
      if (b.f4B20 === cursor) { b.detachSprites(-1, 0x29A); b.attachedToGrabbing(b.f4AB0); }
      b.cleanUpAfterTugging(1);
      return;
    }
    if (b.isThisAPet(b.f4B20) && crand(rng, 100) < 0x19) { b.tuggeeBecomesTugger(b.f4AB0); return; }
    const pt_ = brainOf(b.f4B20);
    if (b.isThisAPet(b.f4B20) && (pt_ != null ? (pt_.f4B34 ?? 0) : 0) !== 0xCE && crand(rng, 100) < 0x32) {
      b.f4B34 = 0xDB + (crand(rng, 100) >= 0x32 ? 1 : 0);
    } else {
      b.f4B34 = 0xCB + (b.f4B98 ? 8 : 0);
      b.f4B98 = 0;
    }
    b.pushUAction(b.f4B34);
    [popped, flags] = b.popScript();
    if (popped) return;
    b.f4B78++;
  }
  b.tuggeeDraw(b.f4AB0);                           // vslot 0x608
}

// StateTugEnd::Execute 0x005193F0 (0x3C)
export function stateTugEnd(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.vm.resetLayeredAction(0);
    b.soundStopMine();
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (!b.f4B7C) b.cleanUpAfterTugging(0);
    return;
  }
  const [popped, flags] = b.popScript();
  if (!popped && (flags & 1)) {
    b.f4B7C = 1;
    b.cleanUpAfterTugging(1);
  }
}

// StateTuggingToSnagging::Execute 0x00519570 (0x38): the user won the toy and the dog hangs on
export function stateTuggingToSnagging(b, enter, exit) {
  if (enter) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushUAction(0xCC);
  }
  if (exit) {
    if (b.sm.next !== ST_SNAG_HANGING) b.cleanUpAfterTugging(0);
    return;
  }
  const [popped, flags] = b.popScript();
  if (popped) return;
  if (flags & 1) { b.newState(ST_SNAG_HANGING); return; }
  b.snagHangDraw();
}

export const STATES = {
  [ST_HELD]: stateHeld, [ST_DROPPED]: stateDropped, [ST_GIMME_SPACE]: stateGimmeSpace,
  [ST_ENTER_PET_DOOR]: stateEnterPetDoor,
  [ST_PETTING]: statePetting, [ST_MAY_END_PETTING]: stateMayEndPetting,
  [ST_AFTER_PETTING]: stateAfterPetting, [ST_UPSET_PETTING]: stateUpsetPetting,
  [ST_TUGGING_TO_SNAGGING]: stateTuggingToSnagging, [ST_TUGGEE]: stateTuggee, [ST_TUG_END]: stateTugEnd,
};

// members replacing Brain's (the sensors' stand-ins and the accessor)
export const OVERRIDES = ['handleUserTugging', 'handlePetting', 'whichBallBeingPet', 'gotPlayedWith',
  'getGrabbing', 'userGrab', 'userGrabSprite', 'amIPetting', 'cleanUpAfterTugging'];
// the fields this module adds (prototype defaults; assignment makes them per pet)
export const FIELDS = { f3C40: null, f3C60: 0, f3B74: 0, f3BC4: 0, f3BC8: 0, f3BCC: 0, f3BA2: 0,
  f3C18: 0, f3BB0: 1, f4915: 0, f4906: -1, f3F18: null, f3F28: null, f496C: null,
  f49B0: Object.freeze(new Array(N_PETTING_MODES).fill(0)),       // inside the pet (OperatorNew 0x00439A60 callocs): 0 before the first InitPettingModes
  f4A68: -1, f4A6C: -1, f4A70: 0,
  f4AB0: null, f4974: [0, 0], f497C: [0, 0], f4984: 0, f4988: 0, f3CBC: -1, f4B98: 0 };
// g_ShlGlobals' input fields (sceneanim.js prepareDrawFrame writes them every frame)
export const SHL_FIELDS = { b2DA: 0, b2DB: 0, b2DC: 0, b2DD: 0, b2D0: 0, b2D1: 0, f2F8: 0, f2FC: 0,
  f300: 0, f304: 0, f2C8: null };

export function installHand(cls, states = null) {
  const proto = cls.prototype;
  const src = HandMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, { ...Object.getOwnPropertyDescriptor(src, k), configurable: true });
  }
  for (const [k, v] of Object.entries(FIELDS)) if (!(k in proto)) proto[k] = v;
  for (const [k, v] of Object.entries(SHL_FIELDS)) if (!(k in ShlGlobals.prototype)) ShlGlobals.prototype[k] = v;
  const runUpdate = proto.runUpdate;
  if (!runUpdate._hand) {
    // PetSprite::RunUpdate 0x0054E9A0: AlpoSprite::RunUpdate first, then the rest
    const wrapped = function runUpdateHand() { this.alpoRunUpdate(); return runUpdate.call(this); };
    wrapped._hand = true;
    proto.runUpdate = wrapped;
  }
  if (states) Object.assign(states, STATES);
}

// ================================================================================================
// Scripted hands
export function handScript(kind, x, y, t0, to = null) {
  const s = {};
  if (kind === 'grab') {
    s[t0] = ['press', x, y, 'right'];
    for (let k = 1; k < 30; k++) s[t0 + k] = ['move', x + 4 * k, y - 5 * k];
    s[t0 + 30] = ['release', x + 4 * 29, y - 5 * 29, 'right'];
    return s;
  }
  if (kind === 'door' || kind === 'ledge') {     // 'ledge': the same carry, over a ledge (state 0x31)
    const [tx, ty] = to;
    s[t0] = ['press', x, y, 'right'];
    for (let k = 1; k < 30; k++) {
      const k2 = Math.min(k, 20);
      s[t0 + k] = ['move', x + Math.floor((tx - x) * k2 / 20), y + Math.floor((ty - y) * k2 / 20)];
    }
    s[t0 + 30] = ['release', tx, ty, 'right'];
    return s;
  }
  if (kind === 'tug') {
    s[t0] = ['press', x, y];
    s[t0 + 80] = ['release', x, y];
    return s;
  }
  s[t0] = ['press', x, y];
  for (let k = 1; k < 120; k++) s[t0 + k] = ['move', x + (Math.trunc(k / 4) % 2 ? 12 : -12), y];
  s[t0 + 120] = ['release', x, y];
  return s;
}

// the ball point of MapFromUBall(2); 'tug': the centre of what the pet holds (its control sprite's rect)
export function handPoint(pet, kind = 'grab') {
  const b = pet.brain;
  if (kind === 'tug') {
    const r = b.getSpriteDrawRect1(b.getControlSprite());
    return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
  }
  return b.getBallPoint(b.sprite, b.mapFromUBall(2));
}
