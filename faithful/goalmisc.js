// The next goals a lone pet in the playscenes reaches: function for function.
//
//   goals   0x5C GoalSnubSprite::Execute 0x004EA660, 0x49 GoalPropUsed::Execute 0x004E4910,
//           0x3E GoalNaughty::Execute 0x004E1CC0, 8 GoalBringToyInShame::Execute 0x004D5740,
//           9 GoalBurySprite::Execute 0x004D5ED0, 0x17 GoalDigUpSprite::Execute 0x004D9C90
//   plans   0x3A PlanNaughtyMetascript 0x0050E2A0, 0x3B PlanNaughtyMakeAMess 0x0050DD10 (byte
//           table 0x0050E214, dword table 0x0050E1D4), 7 PlanBringToyInShame 0x004F1F00 (byte
//           table 0x004F2094, dword table 0x004F2080), 0x16 PlanDig 0x004F5A50 (byte table
//           0x004F6308, dword table 0x004F62B8)
//   pet     a sprite's PlayFoleySound (vslot 0x2AC), for StateMetascript's cues 8 / 9 (petbrain.js);
//           GetHoleToBuryInto 0x00530E30 (vslot 0x3F4), GetHoleToDigUp 0x00531040 (vslot 0x3F8)
//   sprites Sprite_Hole / Sprite_Dirt, MakeHoleHere / MakeDirtHere: digsprites.js
//
// Not here: 0x6C WrestlePet (two pets).

import { cRem, rand2, NULL } from './goalmanager.js';
import { CASE, CURSOR, getAdj, isMouse, isPet, AdjMatch, Match, M_ALL, T_EQ, hostOf, theCase } from './spritesearch.js';
import { crand, planTail, rewardAndSucceed, status34Done, pickFrom4 } from './goalexec.js';
import { normAngle } from './locomote.js';
import { makeHoleHere } from './digsprites.js';
import { playFoleySound } from './toybeh/_foley.js';
import { ownerRun } from './caseshelf.js';
import { restartGoal } from './goalsolo.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)
const isDict = (sp) => sp !== null && typeof sp === 'object' && !Array.isArray(sp) && 'id' in sp;
const cdiv2 = (a) => Math.trunc(a / 2);

// PetPlanName
export const PLAN_BRING_TOY_IN_SHAME = 7;
export const PLAN_DIG = 0x16;
const PLAN_GO_TO_SPRITE = 0x23;
export const PLAN_NAUGHTY_METASCRIPT = 0x3A;
export const PLAN_NAUGHTY_MAKE_A_MESS = 0x3B;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_SNUB_SPRITE = 0x57;
const PLAN_SNAG_HANG_FROM_SPRITE = 0x54;
const PLAN_SWAT_SPRITE = 0x61;
// PetGoalName
export const GOAL_BRING_TOY_IN_SHAME = 8;
export const GOAL_BURY_SPRITE = 9;
export const GOAL_DIG_UP_SPRITE = 0x17;
export const GOAL_NAUGHTY = 0x3E;
export const GOAL_PROP_USED = 0x49;
export const GOAL_SNUB_SPRITE = 0x5C;
// UActions
const UA_NAUGHTY = [0x23F, 0x240, 0x241, 0x242];
const UA_SHAME = 0x1F4;
const UA_SHAME_DROP = 0x4E;
const UA_DIG = 0x112, UA_FILL = 0x113, UA_DROP_IN_HOLE = 0x114, UA_DIG_OUT = 0x115;   // PlanDig 3.0 / 8.0 / 4.0
const DETACH_ALL = 0x29A;
const ptIn = (r, x, y) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];   // the inline point-in-rect test

class GoalMiscMixin {
  // sp->PlayFoleySound(kind, flavor) (vslot 0x2AC), which may draw rand(): a pet's and a mouse's are empty; a
  // toy's or prop's own is its behaviour's foley; every other sprite's is AlpoSprite's 0x00522EC0
  spritePlayFoleySound(sp, kind, flavor) {
    const run = this.pet.run;
    if (isPet(sp) || isMouse(sp)) return;
    let s;
    if (isDict(sp)) {
      const beh = run.beh[sp.id] ?? (run.session ? ownerRun(run.session, sp)?.beh[sp.id] : null);
      if (beh?.foley) { beh.foley(run, sp, kind, flavor); return; }
      s = { id: sp.id, rect: sp.rect ?? [0, 0, 0, 0], vars: { adj: Array.from({ length: 8 }, (_, i) => getAdj(sp, i)) } };
    } else {
      const pt = sp !== null && typeof sp === 'object' && 'place' in sp;
      const [x, y] = sp === CURSOR ? run.cursor ?? [0, 0] : [0, 0];
      s = { id: pt ? `pt:${sp.name}` : sp === CURSOR ? 'cursor' : 'empty', rect: pt ? [...sp.rect] : [x, y, x, y], vars: { adj: new Array(8).fill(-1) } };
    }
    playFoleySound(run, s, kind, flavor);
  }

  // CharacterSprite::GetHoleToBuryInto 0x00530E30 (vslot 0x3F4): the area's holes; the first with
  // adj 8 > 0; none and at least 2 -> one picked with (rand() >> 2) % count; else NULL
  getHoleToBuryInto() {
    const lst = this.areaCollectHosts(holeMatch(), 0, 0);
    for (const h of lst) if (h !== null && this.getAdjValueOf(h, 8) > 0) return h;
    if (lst.length >= 2) return lst[crand(this.rng, lst.length)];
    return null;
  }

  // CharacterSprite::GetHoleToDigUp 0x00531040 (vslot 0x3F8): the first hole whose
  // Host::GetHostSize(Match()) is not 0, else NULL.  No draws.
  getHoleToDigUp() {
    const run = this.pet.run;
    for (const h of this.areaCollectHosts(holeMatch(), 0, 0)) {
      const host = hostOf(h, run);
      if (host !== null && new Match(M_ALL).countMatch(host.children.filter((c) => c !== null))) return h;
    }
    return null;
  }
}

// AdjMatch(adj 2 == 0x10) (0x00530EC5..0x00530EF3)
const holeMatch = () => new AdjMatch(M_ALL, [[2, T_EQ, 0x10]]);

// ---------------------------------------------------------------------------------------------
// Plans

// PlanNaughtyMetascript::Execute 0x0050E2A0 (plan 0x3A; a28 the UAction)
export function planNaughtyMetascript(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    const a = pt.a28;
    if (a === 0x23F || a === 0x240) { gm.setupGoToStep(pt, 4); return; }
    if (a === 0x241 || a === 0x242) {
      b.detachSprites(-1, DETACH_ALL);
      const [lo, hi] = pt.a28 === 0x241 ? [0x1E, 0x32] : [-0x20, 0x20];
      const r = b.getSpriteRotation1(b.sprite);
      pt.f50 = r;
      if (r < lo) pt.f50 = lo;
      else if (r <= hi) { gm.setupGoToStep(pt, 4); return; }
      else pt.f50 = hi;
    } else {
      gm.planFailure();
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.lookAtUser();
    b.bounceToRotation1(pt.f50);
  } else if (s === 4) {
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// g_Case_ptr 0x00643E2C as a GetAllToys host: the case when the run has one, else NULL (the area)
const caseOrNull = (b) => (theCase(b.pet.run) !== null ? CASE : null);

// PlanNaughtyMakeAMess's list entry +0x58 of the toy list +0x48E4. PORT: past the port's list, or a
// toy that left the run, reads as NULL.
function messTarget(b, pt) {
  const lst = b.toys;
  const i = pt.f58;
  if (!(i >= 0 && i < lst.length)) return null;
  const sp = lst[i];
  if (isDict(sp) && (sp.vars ?? {}).delete) return null;
  return sp;
}

// PlanNaughtyMakeAMess::Execute 0x0050DD10 (plan 0x3B; a28 1 = every toy in the area, 0 = the case's)
export function planNaughtyMakeAMess(b, pt) {
  const gm = b.gm;
  const rng = b.rng;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    const shl = b.shl ?? null;
    if (shl !== null && shl.b2B) { gm.planFailure(); return; }
    const nCase = b.getAllToys(caseOrNull(b), false, true, b.toys).length;
    const n = b.getAllToys(null, false, false, b.toys).length;
    pt.a28 = ((nCase < 5 && n - nCase > 10) || b.shl.f274 === 0) ? 1 : 0;
    if (pt.a28 === 1) { pt.f50 = n; pt.f58 = 0; }
  }
  const s = pt.step;
  if (s === 0) {                                                  // 0.0
    if (!b.isShelfHere()) { gm.planFailure(); return; }
    if (pt.a28 === 1) {
      const sp = messTarget(b, pt);
      if (sp !== pt.sp1) pt.sp1 = sp;
      if (pt.sp1 === null) {
        b.ev('debugLog', 'WARNING: DESTROYED TOY IN PlanNaughtyMakeAMess');
        gm.planFailure();
        return;
      }
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    pt.f50 = b.getAllToys(caseOrNull(b), false, true, b.toys).length;
    if (pt.f50 <= 0) { gm.setupGoToStep(pt, 0x48); return; }
    pt.f58 = 0;
    pt.sp1 = b.toys[0];
    gm.setupGoToStep(pt, 4);
    return;
  }
  if (s === 4) {                                                  // 1.0
    b.resetLocomoteVariables0();
    b.f3D60 = cdiv2(b.f3E08);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 8 || s === 0x14) {                             // 2.0 / 5.0
    pt.goto = s === 8 ? 4 : 0x10;
    b.resetDockingVariables0();
    b.bounceDockToSprite2(pt.sp1, -1);
  } else if (s === 0xB) {                                         // 2.3
    // a pet that stopped with its rect across the case's edge from the toy's is refused the dock
    // (StateBounceDock 0x00497716) and is there already: it walks to where it stands, docks, is refused
    // .. for ever, unless something else interrupts it [ORIG-BUG OB-270]
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 0xC || s === 0x18) {                           // 3.0 / 6.0
    b.swatSprite1(pt.sp1);
  } else if (s === 0xD) {                                         // 3.1
    if (b.getDistanceToSprite1(pt.sp1) > b.f3E08) { gm.setupGoToStep(pt, 4); return; }
  } else if (s === 0xE) {                                         // 3.2
    if (b.isSpriteInShelf1(pt.sp1)) { gm.setupGoToStep(pt, 4); return; }
  } else if (s === 0x10) {                                        // 4.0
    b.resetLocomoteVariables0();
    b.f3D78 = 1;
    b.f3D60 = cdiv2(b.f3E08);
    b.f3D74 = crand(rng, 100) < 0x14 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0x12) {                                        // 4.2
    if (b.getSpriteSpeed1(pt.sp1) > 0) { gm.setupGoToStep(pt, 0x44); return; }
  } else if (s === 0x17 || s === 0x1B) {                          // 5.3 / 6.3
    gm.setupGoToStep(pt, 0x10);
    return;
  } else if (s === 0x19) {                                        // 6.1
    if (b.getDistanceToSprite1(pt.sp1) > b.f3E08) { gm.setupGoToStep(pt, 0x10); return; }
  } else if (s === 0x1A) {                                        // 6.2
    gm.setupGoToStep(pt, 0x44);
    return;
  } else if (s === 0x44) {                                        // 17.0
    pt.f58 += 1;
    gm.setupGoToStep(pt, pt.f58 >= pt.f50 ? 0x48 : 0);
    return;
  } else if (s === 0x48) {                                        // 18.0
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const h = b.getSpriteHoldingSprite1(pt.sp1);
    if (pt.step >= 4 && pt.step < 0x44) {
      if ((h !== null && h !== b.sprite) || b.isSpriteInStrongContainer1(pt.sp1)) { gm.setupGoToStep(pt, 0x44); return; }
    }
  }
  planTail(b, pt, before);
}

// PlanBringToyInShame::Execute 0x004F1F00 (plan 7)
export function planBringToyInShame(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08;
    b.f3D74 = 1;
    b.f3D84 = 0x16;
    b.f3DBC = 0x70;
    b.locomoteToSprite1(b.cursorSprite);
    b.eyesSad();
  } else if (s === 4) {
    pt.goto = 8;
    b.dropSprite2(UA_SHAME_DROP, null);
  } else if (s === 8) {
    b.playUAction4(UA_SHAME, 0, pt.sp1, pt.sp1, true);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && b.isSpriteInContainer1(pt.sp1)) { gm.planFailure(); return; }
  planTail(b, pt, before);
}

// g_Case_ptr as PlanDig hands it to TargetACornerToAvoidSprite / AmIOverlappingWithSprite1
const caseSprite = (b) => ((b.pet.run.case ?? null) !== null ? b.caseSprite() : null);

// PlanDig 0.0 / 5.0 with the shelf here: walk to the corner away from the case
function digCaseCorner(b) {
  b.resetLocomoteVariables0();                                   // vslot 0x72C
  const [x, y] = b.targetACornerToAvoidSprite(caseSprite(b));    // vslot 0x52C
  b.locomoteToPoint2(x, y);                                      // vslot 0x6A0
}

// PlanDig 0.1 / 5.1 -> whether it reset (clear of the case, on the screen)
function digCaseClear(b) {
  if (b.amIOverlappingWithSprite1(caseSprite(b))) return false;  // vslot 0x374
  const [x, y] = b.getSpriteLocation1(b.sprite);                 // vslot 0x31C
  if (!ptIn(b.screen(), x, y)) return false;
  const c = b.gCasePtr();
  b.f3B8C = c;
  b.f3B90 = c !== null ? 0 : -1;
  b.resetStack(0, 5);                                            // vslot 0x84
  return true;
}

// PlanDig::Execute 0x004F5A50 (plan 0x16; sp2 the hole; a28 1 = bury, 0 = dig up).
// Beside the case the dock 2.0 can fail and 2.3 tries again for ~150 frames, then gives up [ORIG-BUG OB-351]
export function planDig(b, pt) {
  const gm = b.gm, rng = b.rng;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.sp2 === null) {
      pt.sp2 = b.getHoleToBuryInto();                            // vslot 0x3F4
      if (pt.sp2 === null) {
        const rects = b.getAdjRegion(0);                         // area vslot 0x48
        if (!rects || rects.length === 0) { gm.planFailure(); return; }
        const r = rects[crand(rng, rects.length)];
        pt.f70 = rand2(b, r[0], r[2]);
        pt.f74 = rand2(b, r[1], r[3]);
        const hole = makeHoleHere(b.pet.run, pt.f70, pt.f74);   // area vslot 0x84
        if (hole === null) { b.detachSprites(5, DETACH_ALL); gm.planFailure(); return; }
        pt.sp2 = hole;
      }
    }
  }
  const s = pt.step;
  const hole = pt.sp2;
  if (s === 0 || s === 0x14) {                                   // 0.0 / 5.0
    if (!b.isShelfHere()) { gm.setupGoToStep(pt, s === 0 ? 4 : 0x18); return; }
    digCaseCorner(b);
  } else if (s === 1) {                                          // 0.1
    if (digCaseClear(b)) { gm.setupGoToStep(pt, 4); return; }
  } else if (s === 0x15) {                                       // 5.1
    if (digCaseClear(b)) { gm.setupGoToStep(pt, 0x18); return; }
  } else if (s === 2 || s === 0x16) {                            // 0.2 / 5.2
    gm.planFailure();
    return;
  } else if (s === 4) {                                          // 1.0
    pt.goto = 0;
    b.resetLocomoteVariables0();
    if (pt.a28 === 0) {
      b.f3D88 = 4;
      b.f3D75 = 0;
      b.lookForward();                                           // vslot 0x3B0
    }
    const d = crand(rng, 100);
    b.f3D6C = 0x20;
    b.f3D64 = -0x60;
    b.f3D68 = 0x60;
    b.f3D74 = d < 0x19 ? 1 : 0;
    b.locomoteToSprite1(pt.p2);                                   // vslot 0x6A4
  } else if (s === 6) {                                          // 1.2
    pt.f54 = rand2(b, -0x40, 0x40);
  } else if (s === 8) {                                          // 2.0
    pt.goto = 0;
    b.resetDockingVariables0();                                  // vslot 0x730
    b.ev('fudger.setNow', 0x20C8, 100);                          // Fudger::SetFudgerNow 0x00443F50
    b.f3CB8 = b.mapFromUBall(0x19);
    b.f3C88 = pt.f54;
    b.bounceDockToSprite2(hole, -1);                             // vslot 0x640
    if (before !== pt.plan) return;
    b.lookAtSprite1(hole);                                       // vslot 0x6AC
  } else if (s === 0xB) {                                        // 2.3
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0xC) {                                        // 3.0
    pt.goto = 0;
    b.playUAction4(UA_DIG, 0, pt.sp1, hole, true);
  } else if (s === 0xE) {                                        // 3.2
    if (b.getAdjValueOf(hole, 8) < 100) {
      if (crand(rng, 100) < 0xA) {
        pt.f54 = rand2(b, -0x40, 0x40);
        gm.setupGoToStep(pt, 8);
      } else gm.setupGoToStep(pt, 0xC);
      return;
    }
  } else if (s === 0x10) {                                       // 4.0
    pt.goto = 0;
    if (pt.a28 === 1) b.dropSprite2(UA_DROP_IN_HOLE, hole);      // vslot 0x664
    else {
      const sp = b.myGet1AlpoByAdj(false, hole, -1);             // vslot 0x384
      if (sp === null) { gm.setupGoToStep(pt, 0x1C); return; }
      pt.sp1 = sp;
      b.pickUpSprite4(pt.sp1, UA_DIG_OUT, hole, 0);              // vslot 0x6BC
    }
  } else if (s === 0x12) {                                       // 4.2
    gm.setupGoToStep(pt, 0x1C);
    return;
  } else if (s === 0x18) {                                       // 6.0
    pt.goto = 0x14;
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0x1C) {                                       // 7.0
    pt.goto = 0x14;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);
    b.f3CB8 = b.mapFromUBall(0x1A);
    const rot = b.getSpriteRotation1(b.sprite);
    b.f3C88 = normAngle(rot + rand2(b, -0x40, 0x40));
    b.f3C78 = 5;
    b.bounceDockToSprite2(hole, -1);
    if (before !== pt.plan) return;
    b.lookAtSprite1(hole);
  } else if (s === 0x20) {                                       // 8.0
    pt.goto = 0x14;
    b.playUAction4(UA_FILL, 0, pt.sp1, hole, true);
  } else if (s === 0x22) {                                       // 8.2
    if (b.getAdjValueOf(hole, 8) > 0) { gm.setupGoToStep(pt, 0x20); return; }
  } else if (s === 0x24) {                                       // 9.0
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.a28 !== 0 && pt.step < 0x10 && !b.amIAttachedToSprite1(pt.sp1)) {   // vslot 0x370
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

export const STATES = {};
export const PLANS = {
  [PLAN_NAUGHTY_METASCRIPT]: planNaughtyMetascript,
  [PLAN_NAUGHTY_MAKE_A_MESS]: planNaughtyMakeAMess,
  [PLAN_BRING_TOY_IN_SHAME]: planBringToyInShame,
  [PLAN_DIG]: planDig,
};

// ---------------------------------------------------------------------------------------------
// Goals

// GoalSnubSprite::Execute 0x004EA660
export function goalSnubSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_SNUB_SPRITE;
    if (g.sp2 !== EMPTY) { g.pt.sp1 = g.p2; g.sp1 = g.sp2; }
    return;
  }
  status34Done(g);
}

// GoalPropUsed::Execute 0x004E4910
export function goalPropUsedExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_GO_TO_SPRITE;
    g.pt.sp1 = g.p1;
    g.pt.sp2 = g.p2;
    g.pt.a28 = 1;
    g.pt.a2c = cdiv2(b.f3E08);
    return;
  }
  if (g.status > 2 && g.status <= 4) b.gm.activeGoalToken().status = 5;
}

// GoalNaughty::Execute 0x004E1CC0
export function goalNaughtyExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    if (crand(b.rng, 100) < 0x50) {
      g.pt.plan = PLAN_NAUGHTY_METASCRIPT;
      g.pt.a28 = pickFrom4(b, ...UA_NAUGHTY);
    } else {
      g.pt.plan = PLAN_NAUGHTY_MAKE_A_MESS;
    }
    return;
  }
  status34Done(g);
}

// GoalBringToyInShame::Execute 0x004D5740 (+0x139 = 0)
export function goalBringToyInShameExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    if (b.isSpriteInContainer1(g.sp1) || b.isSpriteBeingHeldByCursor1(g.sp1)) { g.status = 5; return; }
    g.f3C = b.vmSprite330C() === g.sp1 ? 1 : 0;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_BRING_TOY_IN_SHAME;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C !== 0) { g.status = 5; return; }
    restartGoal(b);
    return;
  }
  if (g.status === 4) g.status = 5;
}

// GoalBurySprite::Execute 0x004D5ED0 (+0x139 = 1): mode 0 swat it out of its container, 1 fetch
// it, 2 dig (in the mouth, or already in a hole).  No draws.
export function goalBurySpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    const sp1 = g.sp1;
    const inC = b.isSpriteInContainer1(sp1);                     // vslot 0x35C
    const host = isDict(sp1) ? b.hostAlpoOf(sp1) : null;
    const dig = host !== null && b.getAdjValueOf(host, 2) === 0x10;
    if (inC && !dig) g.f3C = 0;
    else if (b.vmSprite330C() !== sp1 && !dig) g.f3C = 1;
    else g.f3C = 2;
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) {
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(sp1) && b.shl30() !== 0) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (g.f3C === 2) {
      g.pt.plan = PLAN_DIG;
      g.pt.sp2 = NULL;                                // 0x004D5ED0
      g.pt.a28 = 1;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C >= 2) { g.status = 5; return; }
    restartGoal(b);
    return;
  }
  if (g.status === 4) g.status = 5;
}

// GoalDigUpSprite::Execute 0x004D9C90 (+0x139 = 1): plan 0x16 Dig, a28 = 0.  No draws.
export function goalDigUpSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_DIG;
    g.pt.a28 = 0;
    return;
  }
  status34Done(g);
}

export const GOAL_EXECUTES = {
  [GOAL_SNUB_SPRITE]: goalSnubSpriteExecute,
  [GOAL_PROP_USED]: goalPropUsedExecute,
  [GOAL_NAUGHTY]: goalNaughtyExecute,
  [GOAL_BRING_TOY_IN_SHAME]: goalBringToyInShameExecute,
  [GOAL_BURY_SPRITE]: goalBurySpriteExecute,
  [GOAL_DIG_UP_SPRITE]: goalDigUpSpriteExecute,
};
const OVERRIDES = ['getHoleToDigUp'];

// The mixin's members Brain lacks (and OVERRIDES), then the registries.
export function installGoalMisc(cls, registries = {}) {
  const proto = cls.prototype;
  const src = GoalMiscMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
