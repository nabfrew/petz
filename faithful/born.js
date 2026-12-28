// Births, newborns, mothering and growing up: function for function.
//
//   shell   PetSprite::DeliverOffspring 0x0051BBA0, the family branch of InitPetSprite_LearnAboutSelf
//           (0x0054DDD1 .. 0x0054E26E), PetSprite::CarryBaby 0x0051DDF0, DoBirthDialog 0x00481800
//           (DIALOG 188, proc 0x00480E80), DoGrowingUpDialog 0x00480BC0 (DIALOG 186 / 187, proc
//           0x004808A0), Sprite_Case::FixIconList 0x0055F0C0 (vslot 0x2EC)
//   pet     (SetPetIAmCarrying 0x00490440 / GetPetIAmCarrying 0x0054C400: goalexec.js),
//           GetIsDependent 0x0054C350 (vslot 0x138), FindPetByDependentID 0x0049F6F0,
//           CrawlToSprite1 0x0048E780 (vslot 0x660), GetIsNewborn / GetIsInfant (0x00556B60 /
//           0x00556BA0, vslots 0x45C / 0x460)
//   goals   2 GoalAdultAndChildTogether::Execute 0x004D4270, 0x3B GoalMothering::Execute 0x004E1430,
//           0x3C GoalMotheringGroom::Execute 0x004E17B0, 0x3F GoalNesting::Execute 0x004E2260,
//           0x40 GoalNewbornWriggle::Execute 0x004E2750, 0x43 GoalNurse::Execute 0x004E2E40
//   plans   0x37 PlanMothering::Execute 0x004FDCB0, 0x3C PlanNewbornCrawl::Execute 0x004FEA50,
//           0x3F PlanNurse::Execute 0x004FF3C0

import { cRem, cDiv, GoalToken } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed, PLAN_METASCRIPT as GE_PLAN_METASCRIPT } from './goalexec.js';
import { brainOf, petBrains } from './petsensors.js';
import { pickFrom3, normAngle } from './locomote.js';
import { NewPet, initNewPetSprite, identHash, defaultSaved, randomize, libraryDraws, PORT_EPOCH_MINUTES } from './petinit.js';
import { Personality } from './personality.js';
import { isOffspringDue } from './breeding.js';
import { newbornLnz, kitName } from './genetics.js';
import { readPet } from './petfile.js';
import { createHeadShot, portraitOf, Portrait } from './headshot.js';
import { makeLoadinfo, strcpy, cstr, femalePct, breedLnz, validateNewPetName, stripUserName, ERR_NAME_EMPTY } from './adoption.js';
import { petzinfoOf, adoptedIndex, savePetzInfo, saveAnAdoptedPet, breedOf, updatePetsStuff } from './petmodule.js';


// PetPlanName
const PLAN_METASCRIPT = GE_PLAN_METASCRIPT;   // 0x36
export const PLAN_MOTHERING = 0x37;
export const PLAN_NEWBORN_CRAWL = 0x3C;
export const PLAN_NURSE = 0x3F;
const PLAN_SLEEP_ON_SPRITE = 0x51;
const PLAN_SLEEP_TOGETHER = 0x52;
const PLAN_SWAT_SPRITE = 0x61;
// PetGoalName
export const GOAL_ADULT_AND_CHILD_TOGETHER = 2;
export const GOAL_MOTHERING = 0x3B;
export const GOAL_MOTHERING_GROOM = 0x3C;
export const GOAL_NESTING = 0x3F;
export const GOAL_NEWBORN_WRIGGLE = 0x40;
export const GOAL_NURSE = 0x43;
const ST_NEWBORN_CRAWL = 5;         // StateNewbornCrawl 0x004C4720 (goalinfant.js)
const UA_MOTHERING = 0x1B0;
const UA_MOTHERING_GROOM = 0x1B1;
const UA_NURSE_WAIT = 0x1B2;
const UA_NURSE_BABY = [0x1AE, 0x1AB];
const UA_WRIGGLE = [0x2A, 0x1AD];
const UA_CRAWL = [0x22, 0x21, 0x20];
const ACT_PAIRS = { 1: [0x145, 0x146], 2: [0x147, 0x148], 3: [0x157, 0x158], 4: [0x159, 0x15A], 5: [0x15B, 0x15C] };
const DETACH_ALL = 0x29A;
const NEWBORN_AGE = 0;              // PetzInfo::GetNewbornAge 0x00556B50
const INFANT_AGE = 6;               // PetzInfo::GetInfantAge 0x00556B90
export const JUVENILE_AGE = 12;     // PetzInfo::GetJuvenileAge 0x00556BD0
export const POD_BIO = { 0: 0x32, 1: 0x32, 2: 0x32, 3: 0, 4: 0, 5: 0, 6: 0xA, 7: 0, 8: 0 };   // PetzInfoPOD 0x005532D0
export const WM_BIRTH = 10;         // CommandList request / WM_USER 0x864 -> DoBirthDialog
export const WM_GROWING_UP = 11;    // CommandList request / WM_USER 0x865 -> DoGrowingUpDialog
export const DLG_BIRTH = 188;
export const DLG_GROWING_UP = 186;  // 187 when the name is taken

const has = (p) => p !== null && p !== undefined;
const phase = (pt) => cRem(pt.step, 4);
const enc = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF; return b; };
const sameBytes = (a, b) => has(a) && has(b) && a.length === b.length && a.every((v, i) => v === b[i]);
const cs = (v) => (v instanceof Uint8Array ? cstr(v) : (v ?? ''));

// g_PetSpriteList 0x00643B0C: every pet of the session, else the self-test's run.brains, else the
// run's brain pets
export function petSpriteList(run) {
  const ob = run.session ?? null;
  if (ob !== null) return ob.allPets();
  if (run.brains && run.brains.length) return run.brains.filter((b) => !b.deleted);
  return petBrains(run);
}

// ---------------------------------------------------------------------------------------------
// the pet

class BornMixin {
  // PetSprite::GetIsDependent 0x0054C350 (vslot 0x138) -> PetzInfo::GetIsDependent 0x00556D40
  getIsDependent() { return !!(this.petzinfo?.f5BBA2); }

  // FindPetByDependentID 0x0049F6F0 (cdecl): the g_PetSpriteList pet whose +0x3698 == id -> its sprite
  findPetByDependentId(i) {
    const o = this.findPetById(i);
    return o !== null ? o.sprite : null;
  }

  // the inlined g_PetSpriteList scan on +0x3698 -> that pet's brain, else null
  findPetById(i) {
    for (const o of petSpriteList(this.pet.run)) if ((o.petId ?? null) === i) return o;
    return null;
  }

  // vslots 0x45C GetIsNewborn / 0x460 GetIsInfant: the age (biorhythm 8) in 0..5 / 6..11, no draw;
  // petbrain.js's `newborn` / `infant` constants become these (its constructor's assignments
  // are dropped); `adult` stays (GetIsAdult draws)
  get newborn() { const a = this.bio[8].getVal(); return a >= 0 && a < INFANT_AGE; }
  set newborn(v) { /* dropped */ }
  get infant() { const a = this.bio[8].getVal(); return a >= INFANT_AGE && a < JUVENILE_AGE; }
  set infant(v) { /* dropped */ }

  // PetSprite::CarryBaby 0x0051DDF0
  carryBaby() {
    if (this.f4904 === -1) return false;
    const dep = this.findPetByDependentId(this.f4904);
    if (dep === null) return false;
    const ball = this.f3CC8 ?? this.mapFromUBall(3);
    const [x, y] = this.getBallPoint(this.sprite, this.mapFromUBall(3));
    this.setSpriteDrawPoint(dep, x, y);
    if (!this.isSafeToAttachSprite(dep, ball, 0x1E)) return false;
    this.attachSprite(dep, ball, 0, this.getAdjValueOf(dep, 1) === 0 ? 0x24 : 0x36, 0, 1, 0);
    this.setPetIAmCarrying(dep);
    return true;
  }

  // PetSprite::CrawlToSprite1 0x0048E780 (vslot 0x660): +0x3DD8 = +0x4B30 = sp, ResetStack(0, 5),
  // NewState(5) (StateNewbornCrawl: goalinfant.js)
  crawlToSprite1(sp) {
    this.f3DD8 = sp;
    this.f4B30 = sp;
    this.resetStack(0, 5);
    this.newState(ST_NEWBORN_CRAWL);
  }

  // CharacterSprite::EyesClosed 0x00530720 (vslot 0x3C0)
  eyesClosed() { this.ev('eyes', 'closed'); }

  // sp vslot 0xE8 MapFromUBall(n): this pet's or another pet's; -1 for anything else
  mapFromUBallOf(sp, n) {
    const o = sp === this.sprite ? this : brainOf(sp);
    return has(o) ? o.mapFromUBall(n) : -1;
  }
}
const OVERRIDES = ['getIsDependent', 'findPetByDependentId', 'findPetById', 'carryBaby', 'newborn', 'infant'];

// ---------------------------------------------------------------------------------------------
// goals

// the tail at 0x004E1443 / 0x004E17C3 / 0x004E2E71: a plan done (3) or failed (4) ends the goal
function goalTail34(g) { if (g.status === 3 || g.status === 4) g.status = 5; }

// GoalMothering::Execute 0x004E1430 (goal 0x3B): one draw (a28)
function goalMotheringExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_MOTHERING;
    g.pt.sp2 = g.p2;
    g.pt.a2c = UA_MOTHERING;
    g.pt.a28 = crand(b.rng, 100) < 0x32 ? 0 : -2;
  } else goalTail34(g);
}

// GoalMotheringGroom::Execute 0x004E17B0 (goal 0x3C)
function goalMotheringGroomExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_MOTHERING;
    g.pt.sp2 = g.p2;
    g.pt.a28 = -2;
    g.pt.a2c = UA_MOTHERING_GROOM;
  } else goalTail34(g);
}

// GoalNurse::Execute 0x004E2E40 (goal 0x43)
function goalNurseExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    const a = b.gm.activeGoalToken();
    if (a.priority < 100) a.priority = 100;
    g.f138 = 0;
    g.pt.plan = PLAN_NURSE;
    g.pt.a28 = b.getIsNewborn() ? 0 : 1;
  } else goalTail34(g);
}

// GoalNewbornWriggle::Execute 0x004E2750 (goal 0x40): up to two draws
function goalNewbornWriggleExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    b.eyesClosed();
    g.pt.plan = PLAN_METASCRIPT;
    const age = b.bio[8].getVal();
    if (age > NEWBORN_AGE && crand(b.rng, 100) < age * 2) {
      if (crand(b.rng, 100) < 0x19) g.pt.plan = PLAN_NEWBORN_CRAWL;
      else g.pt.a28 = UA_WRIGGLE[0];
    } else g.pt.a28 = UA_WRIGGLE[1];
    g.pt.a2c = g.pt.a30 = 0;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalNesting::Execute 0x004E2260 (goal 0x3F).  Plan 0x52 is in goalmore.js
function goalNestingExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else if (g.f3C < 2) g.f3C = 1;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_SWAT_SPRITE;
      g.pt.sp1 = g.p1;
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_SLEEP_ON_SPRITE;
      g.pt.sp1 = g.p1;
      g.pt.a28 = 0; g.pt.a2c = 1; g.pt.a30 = 0;
    } else if (g.f3C === 2) {
      g.pt.plan = PLAN_SLEEP_TOGETHER;
      g.pt.a28 = 1;
      g.pt.a2c = crand(b.rng, 100) < 0x46 ? 1 : 0;
      g.pt.a30 = 1;                    // plan 0x52 PlanSleepTogether: goalmore.js
    }
  } else if (g.status === 3) {
    if (g.f3C >= 2) g.status = 5;
    else {
      g.f3C += 1;
      b.gm.setActiveGoalStatus(0);
      b.gm.updateGoals();
    }
  } else if (g.status === 4) g.status = 5;
}

// GoalAdultAndChildTogether::Execute 0x004D4270 (goal 2): rand2(1, 5), maybe PickFrom3
function goalAdultAndChildTogetherExecute(b, g) {
  g.f139 = 1;
  let r = b.rand2(1, 5);
  if ((r === 3 || r === 4) && has(g.sp2)) {
    if (b.getAdjValue(1) === 0 || b.getAdjValueOf(g.sp2, 1) === 0) r = pickFrom3(b, 1, 2, 5);
  }
  const [a, c] = ACT_PAIRS[r];
  if (b.amIAnAdultToYou(g.sp2)) b.standardFaceToFaceGoalLogic(g, a, c, 0x4B);
  else b.standardFaceToFaceGoalLogic(g, c, a, 0x4B);
}

// ---------------------------------------------------------------------------------------------
// plans

// PlanMothering::Execute 0x004FDCB0 (plan 0x37)
function planMothering(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3DE8 = sp2;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 1 || s === 5) {
    if (pt.stepTicks14 > 10) {
      const t = b.mapTraitToRange(2, 3, 8);
      if (crand(b.rng, 100) < t) { rewardAndSucceed(b); return; }
    }
  } else if (s === 4) {
    b.detachSprites(-1, DETACH_ALL);
    const o = brainOf(sp2);
    const nose = has(o) ? o.getNosePointIfFacingForward() : b.getSpriteLocation1(sp2);
    const d = pt.a28 === -2 ? 10 : pt.a28;
    const p = b.projectPointGivenRotation(nose, b.getSpriteRotation1(sp2), 0, d, 0);
    b.f4AF0.place(p[0], p[1]);
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.f3D84 = 5;
    b.locomoteToSprite1(b.f4AF0);
    b.vm.headTrackAcuteness = 4;                                // +0x303C
  } else if (s === 8) {
    b.lookForward();
    b.eyeTrackSprite1(sp2);
    b.resetDockingVariables0();
    const m = b.mapFromUBall(10);
    b.f3CB8 = b.f3C80 = m;
    if (pt.a28 === -2) {
      let [x, y] = b.getBallPoint(sp2, b.mapFromUBallOf(sp2, 0x10));
      if (b.getSpriteRotation1(sp2) < 1) {
        b.f3C88 = -0x28;
        x -= 0xF;
      } else {
        b.f3C88 = 0x28;
        x += 0xF;
      }
      b.f4AF0.place(x, y);
      b.f3B8C = sp2;
      b.f3B90 = has(sp2) ? 3 : -1;
    } else b.f3C88 = b.rand2(0x78, 0x88);
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(sp2, b.mapFromUBall(0x1D));
  } else if (s === 0xB) {
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 0xC) {
    b.playUAction4(UA_MOTHERING, 0, pt.sp1, sp2, 1);
  } else if (s === 0x10) {
    rewardAndSucceed(b);
    return;
  }
  if (before === pt.plan && phase(pt) === 1 && pt.ticks14 > 10) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

// PlanNurse 6.3 / 12.0: sp2 ResetStack(0, 5), PlanFailure
function nurseFail(b, pt) {
  b.resetStackOf(pt.sp2, 0, 5);
  b.gm.planFailure();
}

// PlanNurse::Execute 0x004FF3C0 (plan 0x3F)
function planNurse(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp1 = pt.sp1, sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) {
      const pr = gm.activeGoalToken().priority;
      b.addGoalTo(sp2, new GoalToken(GOAL_NURSE, pr, b.sprite, b.sprite, -1, -1, -1));
    } else {
      gm.setupGoToStep(pt, 0x20);
      return;
    }
  }
  const o = b.getActiveGoalOf(sp2);
  const same = has(o) && o.pt.plan === pt.plan;
  const s = pt.step;
  if ([0, 8, 0xC, 0x10, 0x14, 0x18, 0x20, 0x24, 0x28, 0x2C].includes(s)) pt.goto = 0x30;
  if (s === 0) {
    b.detachSprites(-1, DETACH_ALL);
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3DE8 = sp2;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 1) {
    if (pt.stepTicks14 > 0xF) { gm.setupGoToStep(pt, 0x1B); return; }
  } else if (s === 4) {
    const [x, y] = b.getSpriteLocation1(sp2);
    b.f4AF0.place(x, y - 0x37);
    let ball;
    if (crand(b.rng, 100) < 0x32) {
      pt.f6C = 1;
      ball = b.mapFromUBall(0x10);
    } else {
      pt.f6C = 0;
      ball = b.mapFromUBall(10);
    }
    b.f3CB8 = ball;
    b.f3DA8 = 1;
    b.f3C78 = 0;
    b.f3D64 = -0x40;
    b.f3D68 = 0x40;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 8) {
    b.eyeTrackSprite1(sp2);
    b.resetDockingVariables0();
    const rot = b.getSpriteRotation1(b.sprite);
    let r;
    if (pt.f6C) r = rot < 0 ? b.rand2(-0x46, -0x32) : b.rand2(0x32, 0x46);
    else r = b.rand2(-0x14, 0x14);
    if (Math.abs(r - rot) < 0x19) { gm.setupGoToStep(pt, 0xC); return; }
    b.lookForward();
    b.bounceToRotation1(r);
  } else if (s === 0xC) {
    b.playUAction4(UA_NURSE_WAIT, 0, sp1, sp2, 1);
  } else if (s === 0x10) {
    const rot = b.getSpriteRotation1(b.sprite);
    let ua;
    if (pt.a28 !== 1) ua = 0;                                  // 0x004FF72F: past the choice, no draw
    else if (pt.f6C) {
      if (rot > 0) { b.f4B9C = -5; ua = 0x1B8; pt.fB0 = 0x166; } else { b.f4B9C = -6; ua = 0x1B7; pt.fB0 = 0x165; }
    } else if (crand(b.rng, 100) < 0x32) { b.f4B9C = -6; ua = 0x1B5; pt.fB0 = 0x165; } else { b.f4B9C = -5; ua = 0x1B6; pt.fB0 = 0x166; }
    b.playUAction4(ua, 0, sp1, sp2, 1);
  } else if (s === 0x14) {
    if (crand(b.rng, 100) < 0x19) b.lookAtSprite1(sp2);
    else if (crand(b.rng, 100) < 0x19) b.lookAtUser();
    b.playUAction4(pt.fB0 === 0x166 ? 0x1B4 : 0x1B3, 0, sp1, sp2, 1);
  } else if (s === 0x15) {
    if (same && o.pt.step >= 0x2C) { gm.setupGoToStep(pt, 0x18); return; }
    if (pt.stepTicks14 > 0x14 || !same) { gm.setupGoToStep(pt, 0x1B); return; }
  } else if (s === 0x16) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x18) {
    let ua;
    if (pt.a28 === 1) ua = pt.fB0;
    else {
      if (!same) { gm.setupGoToStep(pt, 0x1B); return; }
      ua = o.pt.fB0;
      b.f3B8C = sp1;
      b.f3B90 = has(sp1) ? 3 : -1;
      if (ua === 0) { gm.setupGoToStep(pt, 0x1B); return; }    // 0x004FF949: the baby's only, the mother jumps past it (0x004FF8BE)
    }
    b.playMaltoUAction4(ua, 0x167, 0, sp2);
  } else if (s === 0x1B || s === 0x30) {
    nurseFail(b, pt);
    return;
  } else if (s === 0x1C) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x20) {
    b.playUAction4(UA_NURSE_BABY[0], 0, sp1, sp2, 1);
  } else if (s === 0x21) {
    if (same) {
      if (o.pt.step >= 0x14) { gm.setupGoToStep(pt, 0x24); return; }
    } else { gm.setupGoToStep(pt, 0x33); return; }
  } else if (s === 0x22) {
    gm.setupGoToStep(pt, 0x20);
    return;
  } else if (s === 0x24) {
    b.resetStack(0, 5);
    b.f3B8C = sp1;
    b.f3B90 = has(sp1) ? 3 : -1;
    b.playUAction4(UA_NURSE_BABY[1], 0, sp1, sp2, 1);
  } else if (s === 0x28) {
    b.f3B8C = sp1;
    b.f3B90 = sp1 !== null && sp1 !== undefined ? 3 : -1;
    b.f3DB4 = b.mapFromUBallOf(sp2, 0x10);
    b.crawlToSprite1(sp2);
  } else if (s === 0x29) {
    if (pt.stepTicks14 > 0x14 || !same) { gm.setupGoToStep(pt, 0x33); return; }
  } else if (s === 0x2C) {
    b.f3B8C = sp1;
    b.f3B90 = sp1 !== null && sp1 !== undefined ? 3 : -1;
    b.playUAction4(UA_NURSE_BABY[1], 0, sp1, sp2, 1);
  } else if (s === 0x2D) {
    if (same && o.pt.step >= 0x18) { gm.setupGoToStep(pt, 0x18); return; }
  } else if (s === 0x2E) {
    gm.setupGoToStep(pt, 0x28);
    return;
  }
  planTail(b, pt, before);
}

// PlanNewbornCrawl 2.0's edge test
function crawlEdge(b) {
  const r = b.getSpriteRotation1(b.sprite);
  const [x, y] = b.getSpriteLocation1(b.sprite);
  const w = b.f3E08 * 2;
  const [L, T, R, B] = b.screen();
  if (r >= -0x20 && r < 0x20) return y >= B - w;
  if (r >= 0x20 && r < 0x60) return x <= L + w;
  if (r >= -0x60 && r < -0x20) return x >= R - w;
  return y >= b.areaHorizonAt(L, T) + w;
}

// PlanNewbornCrawl::Execute 0x004FEA50 (plan 0x3C).  PORT: the rotation Fudger is an event
function planNewbornCrawl(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    b.vm.f214 = 0;
    b.ev('fudger.setAimRate', 0x1E0, 1);
    pt.status = 1;
    pt.f58 = 0;
    const m = b.findPetByDependentId(b.f4906 ?? -1);
    b.f4B9C = m !== null ? normAngle(b.getAngleBetweenSprites2(b.sprite, m)) : 0;
    if (crand(b.rng, 100) < 0x28) { gm.setupGoToStep(pt, 8); return; }
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0 || s === 4) {
    b.getSpriteRotation1(b.sprite);
    const rot = b.getSpriteRotation1(b.sprite);
    b.ev('fudger.setNow', 0x1E0, normAngle(rot + (s === 0 ? 2 : -2)));
    pt.f58 += 1;
    b.playUAction4(s === 0 ? UA_CRAWL[0] : UA_CRAWL[1], 0, pt.sp1, pt.sp2, 1);
  } else if (s === 2 || s === 6) {
    if (crand(b.rng, 100) < 0x4B && pt.f58 < 0xB) gm.setupGoToStep(pt, s === 2 ? 0 : 4);
    else gm.setupGoToStep(pt, 0x10);
    return;
  } else if (s === 8) {
    if (crawlEdge(b)) { gm.setupGoToStep(pt, 0x14); return; }
    pt.f58 += 1;
    b.playUAction4(UA_CRAWL[2], 0, pt.sp1, pt.sp2, 1);
  } else if (s === 0xA) {
    if (crand(b.rng, 100) < 0x4B && pt.f58 < 5) gm.setupGoToStep(pt, 8);
    else gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x10) {
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.vm.f214 = 1;
    rewardAndSucceed(b);
    return;
  } else if (s === 0x14) {
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.vm.f214 = 1;
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

export const STATES = {};
export const PLANS = { [PLAN_MOTHERING]: planMothering, [PLAN_NEWBORN_CRAWL]: planNewbornCrawl, [PLAN_NURSE]: planNurse };
export const GOAL_EXECUTES = {
  [GOAL_MOTHERING]: goalMotheringExecute, [GOAL_MOTHERING_GROOM]: goalMotheringGroomExecute,
  [GOAL_NURSE]: goalNurseExecute, [GOAL_NEWBORN_WRIGGLE]: goalNewbornWriggleExecute,
  [GOAL_NESTING]: goalNestingExecute, [GOAL_ADULT_AND_CHILD_TOGETHER]: goalAdultAndChildTogetherExecute,
};

// merge_into (petbrain.js has installed goallove / goalpaint already)
export function installBorn(cls, registries = {}) {
  const proto = cls.prototype;
  const src = BornMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}

// self-test / harness set-up
export function makeFamily(b1, b2, age) {
  b1.petzinfo.f5BBA0 = 1;
  b2.petzinfo.f5BBA2 = 1;
  b2.bio[8].setVal(age);
  b1.f4904 = b2.petId;
  b2.f4906 = b1.petId;
}

// ---------------------------------------------------------------------------------------------
// the shell: the birth

// A pet's two LNZ names from its LnzInfo -> [adult, child]: a mixed pet's
// texts, else the breed's file and null (the child: the adult's [Little one], pet.js create)
export function petLnz(manifest, module, lnz) {
  const l = lnz && typeof lnz === 'object' && !lnz.own ? lnz : {};     // (own: texts made from the breed's file, petinit.js ownTexts)
  return [newbornLnz(module, l.linez_1e274) ?? breedLnz(manifest, module), newbornLnz(module, l.linez_3c4e8)];
}

// the kit the birth asks for (deliverOffspring), null: a breed's own, loaded at the start.  The page loads it when
// the mother conceives: with the page open for the DAYS_TO_TERM no start comes between
export function litterKit(ob, mother) {
  const { f5BB90: anc, f5BB9C: lnz } = mother.petzinfo, breed = cs((anc ?? {}).breed);
  const dl = ob.downloads.petz.find((d) => d.breed === breed);
  if (!dl || !lnz || !(lnz.linez_1e274?.length || lnz.linez_3c4e8?.length)) return null;
  return kitName(petLnz(ob.manifest, dl.module, lnz));
}

// The page's kits to load ahead (index.html; a kit is made asynchronously, NewPet runs in a
// frame): the kit names of the stored mixed pets, pregnancies and dependent babies
export function storedMixedKits(store, manifest, downloads) {
  const out = [];
  const byBreed = (breed) => downloads.find((d) => d.breed === cs(breed)) ?? null;
  const add = (dl, lnz) => {
    if (dl === null || !lnz || !(lnz.linez_1e274?.length || lnz.linez_3c4e8?.length)) return;
    const k = kitName(petLnz(manifest, dl.module, lnz));
    if (!out.includes(k)) out.push(k);
  };
  for (const bytes of store.values()) {
    let pet;
    try { pet = readPet(bytes); } catch { continue; }
    const pz = pet.petzinfo;
    if (!pz) continue;
    add(breedOf(downloads, pet.loadinfo), pz.lnz);
    if (pz.pregnancy) add(byBreed(pz.pregnancy.ancestry?.breed), pz.pregnancy.lnz);
    if (pz.dependent_pet) add(byBreed(pz.dependent_pet.ancestry?.breed), pz.dependent_pet.lnz);
  }
  return out;
}

// PORT: XGUID_Create (UuidCreate, no rand() draw) hashed from `parts`
export const portGuid = (...parts) => identHash('born:' + parts.join(':'));

// the NewPet hook for the newborn DeliverOffspring makes
class Delivery extends NewPet {
  constructor(breed, fem, middle) {
    super(breed, fem);
    this.loaded = { newborn: true, pod: { colors: null } };   // LoadChangedColors: no saved colours
    this.middle = middle;
    this.zygote = this.sd = this.gd = null;
  }

  coatSeed() { return this.coat = this.lnzSeed; }              // the zygote's +0x5A75C (>= 1)

  beforeScriptSprite(pet) {
    const rng = pet.run.rng;
    this.f3ED9 = (rng.rand() >> 2) % 100 < 5 ? 1 : 0;          // the ctor's PetzInternals::Init
    this.middle(this, pet);
    this.f3ED9 = (rng.rand() >> 2) % 100 < 5 ? 1 : 0;          // InitPetSprite's
  }

  afterScriptSprite(pet) {
    const run = pet.run, rng = run.rng;
    const [L, T, R, B] = run.playpen;
    const x = cRem(rng.rand() >> 2, R - L - 100) + L + 50;     // GetHaulToPoint
    const y = cRem(rng.rand() >> 2, B - T - 100) + T + 50;
    this.haul = [x, y];
    libraryDraws(run, this.pi.saved);
    let seed = this.pi.f4C;                                     // LnzInfo+0x5A75C
    if (seed === 0) seed = Math.max(rng.rand(), 1);
    this.seed = seed;
    randomize(run);
  }

  afterLoadScripts(pet) { /* LoadPetzInfo: the adopted PetzInfo is the newborn's own */ }

  initPersonality(b, breed) {
    b.personality = new Personality(this.zygote, this.sd, this.gd, 0, true);
    b.PORT_SAVED_BIO = { ...POD_BIO };
    b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES;
  }
}

// Oberon.newPet's body (oberon.js) with a given NewPet hook and LNZ names [adult, child]
function makePet(ob, run, module, li, np, lnz) {
  const dl = ob.downloads.petz.find((d) => d.module === module);
  np.li = li; np.cls = dl.id;                             // who it is: the GUID +0x39B8, the class +0x3696
  const ident = `pet:${ob.petSerial++}`;
  const kit = kitName(lnz);
  ob.made.push(kit);
  const k = ob.kitFor(kit);
  const pet = new ob.PetSprite(run, k.pd, k.getBdt, k.scp, [], [0, 0], ident, k.tables, { newpet: np, start: false });
  pet.s.sid = li.session_id;
  run.beh[pet.s.id] = pet;
  run.props[pet.s.id] = pet.s;
  const b = pet.brain;
  np.finish(b);
  b.shl = ob.shl;
  pet.vm.sprite = pet;
  b.loadinfo = li;
  b.module = module;
  b.lnz = lnz[0];
  b.display = dl.display;
  b.noSave = false;
  b.freed = false;
  (pet.s.dlinks ??= []).push(() => ob.petFreed(b));
  return b;
}

// vslot 0x450 CreateHeadShot(0xF3) (PORT: an event)
function headShot(ob, b) { ob.events.push([ob.tick, b.pet.s.id, 'createHeadShot', [0xF3]]); createHeadShot(b.pet); }

// g_NoSaveRetryDialog (inside a frame) ? CommandList::Push(kind, idx) : PostMessage(0x864 / 0x865), before the next frame
export function postShell(ob, kind, idx) {
  if (ob.inFrame) ob.pushRequest(kind, idx); else ob.posted.push([kind, idx]);
}

// PetSprite::DeliverOffspring 0x0051BBA0 on the mother -> the newborn's brain
export function deliverOffspring(ob, mother) {
  const pi = mother.petzinfo;
  const anc = { ...(pi.f5BB90 ?? {}) };
  const breed = cs(anc.breed);
  const dl = ob.downloads.petz.find((d) => d.breed === breed) ?? null;
  if (dl === null) {
    mother.ev('error', 6, 'DeliverOffspring: FindLoadInfo', breed);
    return null;
  }
  const run = mother.pet.run;
  const module = dl.module;
  const li = makeLoadinfo(dl, 0);
  const zygote = pi.f5BB8C;
  const offLnz = pi.f5BB9C && typeof pi.f5BB9C === 'object' ? pi.f5BB9C : {};
  const u = offLnz.u5a75c ?? 0;
  const holder = {};

  const middle = (np, pet) => {
    const rng = pet.run.rng;
    const npi = np.pi;
    npi.f4C = u;
    pi.f5BB8C = 0;
    pi.f5BB90 = null;
    pi.f5BB9C = null;
    pi.f5BB94 = 0;
    np.sd = zygote.createSpriteAttitudes(rng);
    np.gd = zygote.createBehaviorAttitudes(rng);
    // Mate's XGUID_Create. PORT: a file of an older port has none
    if (!anc.guid || anc.guid.every((x) => x === 0)) anc.guid = portGuid(ob.timeNow(), ob.tick, ob.adopted.length);
    li.guid = anc.guid;
    const sid = ob.newSessionId(3000);
    li.session_id = sid;
    const base = cstr(li.name);
    let n = 2;
    let name;
    for (;;) {
      if (ob.store.has(`${base}${n}.pet`)) { n += 1; continue; }
      name = `${base}${n}`;
      if (ob.adopted.some((e) => e.name.toLowerCase() === name.toLowerCase())) { n += 1; continue; }
      break;
    }
    li.name = strcpy(li.name, name);                     // 0x0051BEB0
    const now = ob.timeNow();
    anc.name = enc(name);
    anc.adopter = enc(cs(ob.shl.f240));
    anc.i14 = now;
    npi.f5BBA2 = 1;
    const e = { id: sid, species: dl.dog, module, lnz: null, name, display: dl.display, f314: li.flags,
      loadinfo: li, petzinfo: null, brain: null };
    ob.adopted.push(e);
    holder.entry = e;
    // its species (+0x3ACC, GetAdjValue(1)) is still 0, InitPetSprite sets it later: a puppy gets the cats'
    // tricks [ORIG-BUG OB-411]
    initNewPetSprite(rng, npi, module, false, 0x32, [0, 0]);
    npi.f30 = npi.f34 = npi.f3C = now;
    npi.f38 = npi.f40 = npi.f44 = npi.f48 = 0;
    npi.f4C = u;                                            // (InitNewPetSprite leaves +0x4C)
    const sv = defaultSaved();
    sv.ancestry = anc;
    sv.comment.i0c = now;                                  // CommentInfo::CommentInfo 0x00532BE0
    if (has(offLnz.linez_1e274)) sv.lnz = { ...offLnz, clothing_specs: new Uint8Array(0xD04) };
    sv.lnz = { ...sv.lnz, u5a75c: u };
    npi.saved = sv;
  };

  const lnz = petLnz(ob.manifest, module, offLnz);           // LnzInfo::Mate's mixed Linez
  const np = new Delivery(module, femalePct(module), middle);
  np.lnzSeed = u;
  np.zygote = zygote;
  const nb = makePet(ob, run, module, li, np, lnz);
  const e = holder.entry;
  e.lnz = lnz[0];
  e.brain = nb;
  nb.entry = e;
  nb.ancestryName = e.name;
  nb.ancestryAdopter = cs(ob.shl.f240);
  nb.ancestryTime = 0;                                     // (+0x18; the birth is +0x14)
  nb.petzinfo.f5BBA0 = pi.f5BB98;
  nb.f3EA5 = 1;
  pi.f5BB98 = 0;
  const seed = mother.newpet?.seed ?? null;
  if (seed !== null) pi.f4C = seed;                         // Linez::GetRandSeed 0x00448A10
  e.petzinfo = petzinfoOf(ob, nb);
  pi.f5BC00 = e;
  ob.startPet(nb, true);                                    // InitPetSprite's tail (+0x4912 = 0)
  nb.f3EA5 = 1;
  updatePetsStuff(ob, mother);                             // (InitPetSprite adds her to the list later, 0x0054DF02)
  headShot(ob, nb);
  ob.events.push([ob.tick, null, 'voiceRebuildPetNames', []]);
  postShell(ob, WM_BIRTH, adoptedIndex(ob, nb.petId));
  return nb;
}

// InitPetSprite_LearnAboutSelf's family branch (0x0054DDD1 .. 0x0054E26E).  She joins g_PetSpriteList only after it (AddAlpo 0x0054DF02), so the
// baby, whose own InitPetSprite did, comes before her there.  No draws of its own
export function learnAboutSelfFamily(ob, run, b) {
  try {
    learnFamily(ob, run, b);
  } finally {
    const k = b.pet.s.id;
    if (run.beh?.[k] === b.pet) { delete run.beh[k]; run.beh[k] = b.pet; }          // the list's end
  }
}

function learnFamily(ob, run, b) {
  const pi = b.petzinfo;
  if (!pi.f5BBA0) return;
  const shl = ob.shl;
  let nb = null;
  let headshot;
  if (pi.f5BB8C) {
    if (pi.f4) {
      b.bio[2].increment(cDiv(400, b.mapTraitToRange(0xF, 0x32, 0x19)));
      b.bio[0].increment(cDiv(250, b.mapTraitToRange(0, 0x32, 0x19)));
    }
    if (!isOffspringDue(pi, ob.timeNow())) return;
    nb = deliverOffspring(ob, b);
    if (nb === null) return;
    nb.f491C = 0;
    b.bio[0].decrement(0x14);
    b.bio[2].decrement(0x32);
    headshot = true;
  } else {
    const dep = pi.f5BC00 ?? null;
    if (dep === null) return;
    let de = dep.petzinfo !== undefined ? dep : null;
    if (de === null) {
      const guid = dep.ancestry ? dep.ancestry.guid : null;
      de = ob.adopted.find((e) => has(e.petzinfo) && sameBytes(e.loadinfo.guid, guid) && e.petzinfo.dependent) ?? null;
    }
    if (de === null) {
      b.ev('bug', 'LearnAboutSelf: the baby has no adopted entry (index = the count)');
      return;
    }
    pi.f5BC00 = de;
    const np = new NewPet(de.module, femalePct(de.module), { loaded: de.petzinfo });
    const lnz = petLnz(ob.manifest, de.module, (de.petzinfo ?? {}).lnz);
    de.lnz = lnz[0];
    nb = makePet(ob, run, de.module, de.loadinfo, np, lnz);
    de.brain = nb;
    nb.entry = de;
    nb.f491C = 0;
    ob.startPet(nb, true);
    headShot(ob, nb);
    if (nb.bio[8].getVal() >= JUVENILE_AGE) {
      nb.f3EA5 = 0;
      nb.f491C = 0;
      pi.f5BC00 = null;
      b.f4904 = -1;
      nb.petzinfo.f5BBA2 = 0;
      de.petzinfo.dependent = 0;
      updatePetsStuff(ob, b);
      headShot(ob, b);
      postShell(ob, WM_GROWING_UP, adoptedIndex(ob, nb.petId));
      fixIconList(ob, b, nb);
      b.setShouldIBeDeleted();
      return;
    }
    nb.f3EA5 = 1;
    nb.f491C = 1;
    headshot = false;
  }
  b.f4904 = nb.petId;
  nb.f4906 = b.petId;
  if (headshot) headShot(ob, b);
  if (shl.f30 && shl.f274) b.carryBaby();
}

// Sprite_Case::FixIconList 0x0055F0C0 (vslot 0x2EC)(a, c).  PORT: a.iconFixedTo for
// Sprite_Case::LoadPetz, which sets the slot after the port's makePet (petcase.js loadPetz)
export function fixIconList(ob, a, c) {
  a.iconFixedTo = c;
  const cs_ = ob.case ?? null;
  if (cs_ === null) return;
  for (let i = 0; i < 2 && i < cs_.pickSlots.length; i++) {
    if (cs_.pickSlots[i] === a) { cs_.pickSlots[i] = c; return; }
  }
}

// the ScreenList(g_PetSpriteList, PetzMatch) scan on +0x3698 (none: index 0 of the list, sic)
function findOut(ob, sid) {
  const pets = ob.allPets();
  for (const p of pets) if (p.petId === sid) return p;
  return pets.length ? pets[0] : null;
}

// the names BirthDlgProc paints (the ancestry's two parents' +8), for the eye only as a Portrait
class Parents extends Portrait {}
function parentsOf(e, b) {
  const anc = (b !== null ? b.petzinfo.saved?.ancestry : null) ?? e.petzinfo?.ancestry ?? null;
  const p = new Parents(null);
  p.names = [anc?.parent0, anc?.parent1].map((a) => (a ? cs(a.name) : ''));
  return p;
}

// DoBirthDialog 0x00481800 (WM_USER 0x864 / shell request 10), a generator
// The two dialogs' strcpy into s_AdoptedPetLoadInfo[idx]+2: what is behind the NUL stays, and the live pet's own LoadInfo
// (+0x369A), which the case's label shows (Sprite_Case::Draw 0x0055F348), keeps the old name [ORIG-BUG OB-510]
function renameEntry(e, name) { e.loadinfo = { ...e.loadinfo, name: strcpy(e.loadinfo.name, name) }; }

export function* doBirthDialog(ob, idx) {
  const shl = ob.shl, dlg = ob.dlg;
  if (shl.f4D8) return;
  ob.events.push([ob.tick, null, 'adoptFonts', []]);
  shl.f4D8 += 1;
  ob.cursorFoley(0x12);
  dlg.f34 += 1;
  const e = ob.adopted[idx];
  let female = has(e.petzinfo) ? (e.petzinfo.female ? 1 : 0) : 0;
  const b = e.brain ?? null;
  if (b !== null) female = b.petzinfo.f5BBA0;
  for (;;) {
    const ans = yield { kind: 'dialog', id: DLG_BIRTH, user: shl.f240, female, text: female ? 3 : 2,
      breed: e.display, dog: e.loadinfo.load_type === 0 ? 1 : 0, portrait: portraitOf(e), parents: parentsOf(e, b) };
    if (ans === null || ans === undefined) break;
    ob.dlgPetName = ans[0].slice(0, 0xFF);
    shl.f240 = ans[1].slice(0, 0x31);
    const [ok, name, err] = validateNewPetName(ob, ob.dlgPetName, idx);
    ob.dlgPetName = name;
    if (!ok) { yield* ob.warnErrMessageBox(err, 0x158B, 0x1589); continue; }
    shl.f240 = stripUserName(shl.f240);
    if (!shl.f240) { yield* ob.warnErrMessageBox(ERR_NAME_EMPTY, 0x158B, 0x1589); continue; }
    break;
  }
  shl.f4D8 -= 1;
  const name = ob.dlgPetName ?? '';
  e.name = name;
  renameEntry(e, name);                                  // 0x00481909..0x00481938
  if (b !== null) {
    b.ancestryName = name;
    b.adoptText = shl.f240;
    b.ancestryAdopter = shl.f240;
  }
  if (has(e.petzinfo)) {
    e.petzinfo.ancestry = { ...e.petzinfo.ancestry, name: enc(name), adopter: enc(shl.f240) };
    e.petzinfo.text = enc(shl.f240);
  }
  const p = findOut(ob, e.id);
  if (p !== null) {
    p.f491B = 0;
    p.f491C = 1;
  }
}

// DoGrowingUpDialog 0x00480BC0 (WM_USER 0x865 / shell request 11), a generator
export function* doGrowingUpDialog(ob, idx) {
  const shl = ob.shl, dlg = ob.dlg;
  if (idx >= ob.adopted.length || shl.f4D8) return;
  const e = ob.adopted[idx];
  const dup = ob.adopted.some((q, k) => k !== idx && q.name.toLowerCase() === e.name.toLowerCase());
  shl.f4D8 += 1;
  dlg.f34 += 1;
  for (;;) {
    const ans = yield { kind: 'dialog', id: DLG_GROWING_UP + (dup ? 1 : 0), name: e.name, breed: e.display,
      dog: e.loadinfo.load_type === 0 ? 1 : 0, portrait: portraitOf(e) };
    if (!dup || ans === null || ans === undefined || ans === false) break;
    ob.dlgPetName = typeof ans === 'string' ? ans : ans[0];
    const [ok, name, err] = validateNewPetName(ob, ob.dlgPetName, idx);
    ob.dlgPetName = name;
    if (ok) break;
    yield* ob.warnErrMessageBox(err, 0x158B, 0x1589);
  }
  shl.f4D8 -= 1;
  if (dup) {
    const name = ob.dlgPetName ?? '';
    e.name = name;
    renameEntry(e, name);                                // 0x00480CF0..0x00480D28
    const b = e.brain ?? null;
    if (b !== null) b.ancestryName = name;
    if (has(e.petzinfo)) e.petzinfo.ancestry = { ...e.petzinfo.ancestry, name: enc(name) };
  }
  saveAnAdoptedPet(ob, e, true);
  const p = findOut(ob, e.id);
  if (p !== null) {
    p.f491B = 0;
    p.f491C = 1;
  }
}

// PetzApp::HandleShlRequests 0x00472950's cases 10 / 11 (also DoWndProc's WM_USER 0x864 / 0x865) -> its generator or null
export function handleRequest(ob, kind, data) {
  if (kind === WM_BIRTH) return doBirthDialog(ob, data);
  if (kind === WM_GROWING_UP) return doGrowingUpDialog(ob, data);
  return null;
}

// wire the shell part into oberon.js's Oberon
export function installBornShell(Oberon) {
  if (Oberon.bornInstalled) return;
  Oberon.bornInstalled = true;
  const proto = Oberon.prototype;
  const make = proto.makeAdoptedPet;
  const request = proto.shlRequest;
  proto.makeAdoptedPet = function makeAdoptedPet(run, e) {
    const b = make.call(this, run, e);
    if (has(b) && has(e.petzinfo)) learnAboutSelfFamily(this, run, b);
    return b;
  };
  proto.shlRequest = function shlRequest(kind, data) { return handleRequest(this, kind, data) ?? request.call(this, kind, data); };
}
