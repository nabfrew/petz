// The solo goals that still ended at once: Metascript (0x3A), Clothed (0x12), PushWithNose (0x4A),
// SleepWalk (0x59), ActNeglected (0, plan 0), DefendMe (0x15, plan 0x14), Lonely (0x33, plan 0x2F),
// ComfortPet (0x13, plan 0x13), WatchObject (0x6B), SpraySprite (0x5E, plan 0x5A), PlanDropZone
// (0x17) and the events EventClothed / EventBackgroundChange.
import { globalEvent } from './banner.js';
import { cRem, cDiv, GoalToken, NULL, rand2, getActiveGoal } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed, END, V_ALIGN_BALL_TO_PT_SETUP } from './goalexec.js';
import { pickFrom2 } from './locomote.js';
import { brainOf } from './petsensors.js';
import { normAngle } from './petmath.js';
import { EVENT_HANDLERS as GV_EVENT_HANDLERS } from './goalevent.js';
import * as SS from './spritesearch.js';

export const GOAL_ACT_NEGLECTED = 0x00;
export const GOAL_CAT_NAP = 0x0C;
export const GOAL_CLOTHED = 0x12;
export const GOAL_COMFORT_PET = 0x13;
export const GOAL_DEFEND_ME = 0x15;
const GOAL_GO_TO_SPRITE = 0x23;
export const GOAL_HOARD_SPRITES = 0x2A;
export const GOAL_LURE_MOUSE = 0x37;
export const GOAL_IN_BASKET = 0x2E;
export const GOAL_JUMP_THROUGH_HOOP = 0x31;
export const GOAL_LONELY = 0x33;
export const GOAL_METASCRIPT = 0x3A;
export const GOAL_PUSH_WITH_NOSE = 0x4A;
export const GOAL_RIDE_ON_SPRITE = 0x4E;
export const GOAL_SLEEP_WALK = 0x59;
export const GOAL_SPRAY_SPRITE = 0x5E;
export const GOAL_TOSS_SPRITE_WITH_PET = 0x66;
export const GOAL_WATCH_OBJECT = 0x6B;

export const PLAN_ACT_NEGLECTED = 0x00;
export const PLAN_CAT_NAP = 0x0D;
export const PLAN_COMFORT_PET = 0x13;
export const PLAN_DEFEND_ME = 0x14;
export const PLAN_DROP_ZONE = 0x17;
const PLAN_FOLLOW_SPRITE = 0x1E;
const PLAN_GO_TO_SPRITE = 0x23;
const PLAN_GUARD_SPRITES = 0x25;
export const PLAN_HOARD_SPRITES = 0x28;
export const PLAN_LURE_MOUSE = 0x32;
export const PLAN_IN_BASKET = 0x29;
export const PLAN_JUMP_THROUGH_HOOP = 0x2C;
export const PLAN_LONELY = 0x2F;
const PLAN_METASCRIPT = 0x36;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_PUSH_WITH_NOSE = 0x46;
export const PLAN_RIDE_ON_SPRITE = 0x49;
const PLAN_SNAG_HANG_FROM_SPRITE = 0x54;
export const PLAN_SPRAY_SPRITE = 0x5A;
const PLAN_SWAT_SPRITE = 0x61;
export const PLAN_TOSS_SPRITE_WITH_PET = 0x63;

const ST_JUMP_ON_AND_RIDE_SPRITE = 0x1C;
const ST_JUMP_INTO_BASKET = 0x27;
const ST_PEEK_FROM_BASKET = 0x28;
const ST_END_PEEK_FROM_BASKET = 0x29;
const ST_JUMP_OUT_OF_BASKET = 0x2A;
const ST_TOSSER = 0x4F, ST_TOSSEE = 0x50, ST_TOSSEE_CATCH = 0x51;

const DETACH_ALL = 0x29A;
const C_HAUL_DISTANCE = 0x96;              // PetSprite::cHaulDistance 0x0059EF48
const EV_COMFORT = 0x1F;
const EV_CLOTHED_ON = 0xF;
const EV_CLOTHED_OFF = 0x10;
const EMPTY = null;                 // g_EmptySprite (as in petbrain)

const cursorWiggles = (b) => b.pet.run.vars.cursorWiggles ?? 0;   // g_CursorSprite+0x3CC4

class SoloTwoMixin {
  // PetSprite::GetCloseToy 0x0051D920 (vslot 0x954): replaces goalfilters' stand-in (OVERRIDES)
  getCloseToy(sp) { return getCloseToy(this, sp); }

  // PetSprite::GetOtherPetInBasket 0x00494830 (vslot 0x494)
  getOtherPetInBasket(sp) {
    const o = this.getOtherSuitablePet();
    if (o == null) return null;
    return getIsInside(this, o, sp) ? o : null;
  }

  // CharacterSprite::IsSpriteInThisContainer2 0x0052F0B0 (vslot 0x364)
  isSpriteInThisContainer2(sp, cont) {
    if (sp == null || cont == null) return false;
    return getIsInside(this, sp, cont);
  }

  // PetSprite::InBasket3 0x0048E9D0 (vslot 0x680); the basket states 0x27..0x2A: petbasket.js
  inBasket3(basket, jumpIn, endPeek) {
    this.gm.activeGoalToken().priority = 100;
    this.gm.printOutGoals();
    this.f4B20 = basket;
    this.resetStack(0, 5);
    if (endPeek) this.newState(ST_END_PEEK_FROM_BASKET);
    else if (jumpIn) this.newState(ST_JUMP_INTO_BASKET);
    else if ((this.f3E88 ?? 0) === 1) this.newState(ST_PEEK_FROM_BASKET);
    else this.newState(ST_END_PEEK_FROM_BASKET);
  }

  // PetSprite::DetermineDistance 0x0051CDB0 (vslot 0x940)
  determineDistance(p1, p2) {
    const dx = Math.abs(p1[0] - p2[0]);
    const dy = Math.abs(p1[1] - p2[1]);
    return roundHalfAway(Math.sqrt(((dx * dx + dy * dy) >>> 0)));
  }

  // PetSprite::PutUtilityAtMouseHole 0x0051CAF0 (vslot 0x930): +0x4AF0 to one of the area's lairs (a
  // draw), on the horizon + 1 below its middle; false in the screen saver, without one or offscreen
  putUtilityAtMouseHole() {
    const run = this.pet.run;
    const lairs = SS.lairList(run);
    if (this.shl?.f2B || lairs.length < 1) return false;
    const r = lairs[crand(this.rng, lairs.length)].rect;
    const x = cDiv(r[0] + r[2], 2);
    const y = this.areaHorizonAt(x, cDiv(r[1] + r[3], 2)) + 1;
    const [L, T, R, B] = run.playpen;
    if (x < L || x >= R || y < T || y >= B) return false;
    this.f4AF0.place(x, y);
    return true;
  }

  // PetSprite::GetPointNearMouseHole 0x0051CBD0 (vslot 0x938): 0x32 below +0x4AF0, 3 x +0x3E08 to the
  // side with room for it (both: a draw); null without room
  getPointNearMouseHole() {
    const [x, y] = this.drawPoint(this.f4AF0);
    const [L, , R] = this.pet.run.playpen;
    const d = this.f3E08 * 3;
    if (x - L > d) return [R - x > d ? pickFrom2(this, d, -d) + x : x - d, y + 0x32];
    return R - x > d ? [x + d, y + 0x32] : null;
  }

  // PetSprite::AreAnyMiceOut 0x0051CC80 (vslot 0x934): a mouse of the area not in its hole (state 1),
  // nor, with the flag, peeking (2)
  areAnyMiceOut(flag) {
    return this.miceInArea().some((m) => {
      const st = this.spriteState(m);
      return !(st === 1 || (flag && st === 2));
    });
  }

  // PetSprite::GetHoardingSprite 0x0051CE70 (vslot 0x93C)
  getHoardingSprite() {
    const m = adj([0, 0, 6], [2, 3, 0x1B], [2, 3, 0x10], [8, 2, 0x63]);
    let lst = [];
    if (this.isShelfHere() && this.percentChance(0x32)) caseList(this, lst, m);
    const ok = lst.filter((sp) => !this.isSpriteInStrongContainer1(sp));
    if (ok.length) return ok[crand(this.rng, ok.length)];
    lst = [];
    areaList(this, lst, m);
    const haul = this.f4908 ?? [0, 0];                  // PORT: the zero-filled ctor's (0, 0)
    const far = lst.filter((sp) => this.determineDistance(this.getSpriteLocation1(sp), haul) > C_HAUL_DISTANCE);
    if (!far.length) return null;
    return far[crand(this.rng, far.length)];
  }

  // PetSprite::TossSpriteWithPet2 0x0048FDA0 (vslot 0x700)
  tossSpriteWithPet2(sp1, sp2) {
    this.f4B30 = sp2;
    this.resetStack(0, 5);
    if (sp1 != null && this.amIAttachedToSprite1(sp1)) {
      this.f4B20 = sp1;
      this.newState(ST_TOSSER);
      return;
    }
    this.f4B20 = this.getWhatThisSpriteIsHolding1(sp2);
    this.newState(ST_TOSSEE);
  }

  // PetSprite::RideOnSprite1 0x0048F960 (vslot 0x6E0)
  rideOnSprite1(sp) {
    this.resetStack(1, 5);
    this.f4B20 = sp;
    this.newState(ST_JUMP_ON_AND_RIDE_SPRITE);
  }
}

// AlpoSprite::GetIsInside 0x00521D40 (vslot 0x1C0) on sp: up sp's host chain to x
function getIsInside(b, sp, x) {
  let h = b.hostAlpoOf(sp);
  while (h != null) {
    if (h === x) return true;
    h = b.hostAlpoOf(h);
  }
  return false;
}

// PetSprite::GetCloseToy 0x0051D920 (vslot 0x954)
export function getCloseToy(b, exclude) {
  const lst = b.getAllToys(null, true, true);
  const reach = Math.trunc(2.0 * b.f3E08);
  for (const sp of lst) {
    if (b.isSpriteInStrongContainer1(sp)) continue;
    if (b.getSpriteHoldingSprite1(sp) != null) continue;
    let picked = false;
    if (b.hostAlpoOf(sp) == null && b.getDistanceToSprite1(sp) <= reach) {
      if (b.percentChance(0x5A)) picked = true;
    }
    if (b.getAdjValueOf(sp, 8) === 0x64) continue;
    if (picked && sp !== exclude) return sp;
  }
  return null;
}

// ------------------------------------------------------------------------------------------------
// goals

// Host::GetHostList(g_Case_ptr+0x3430, lst, match, 0) 0x0053D220: appended
function caseList(b, lst, match) {
  const run = b.pet.run;
  SS.getHostList(SS.hostOf(SS.CASE, run), lst, match, 0, run);
}

// Area_CollectHosts 0x0048B340 appended to the one list
function areaList(b, lst, match) {
  for (const sp of b.areaCollectHosts(match, 0, 0)) lst.push(sp);
}

const adj = (...terms) => new SS.AdjMatch(SS.M_ALL, terms);

// GoalCatNap::Execute 0x004D6780 (goal 0x0C)
export function goalCatNapExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 3) {
    const m = g.f3C;
    if (m === 1 || m === 4) g.f3C = 3;
    else if (m === 2 || m === 8) g.f3C = 1;
    else if (m === 3 || m === 7) g.f3C = 6;
    else if (m === 6) { b.gm.activeGoalToken().status = 5; return; }
    else g.f3C = m + 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
    return;
  }
  if (st === 4) { b.gm.activeGoalToken().status = 5; return; }
  if (st !== 0) return;
  const lst = [];
  g.f138 = 1;
  g.pt.plan = -1;
  let sp = null;
  if (b.isThisAMouse(b.getWhatThisSpriteIsHolding1(b.sprite))) b.detachSprites(-1, DETACH_ALL);
  if (g.f3C === 1) {
    if (b.getPetBiorhythm2(8) <= b.getAdultAge()) {
      areaList(b, lst, adj([2, 0, 2]));
      sp = b.findSleepToy(lst);
      if (sp == null || crand(b.rng, 100) >= 0x5A || b.f4904 !== -1) {
        if (b.isShelfHere()) {
          caseList(b, lst, adj([2, 0, 2]));
          sp = b.findSleepToy(lst);
          if (sp != null && crand(b.rng, 100) < 0x2D && b.getOtherPetInBasket(sp) == null) g.f3C = 8;
        }
      } else if (b.getOtherPetInBasket(sp) == null) g.f3C = 7;
    }
    if (g.f3C === 1) {
      areaList(b, lst, adj([2, 0, 7]));
      sp = b.findSleepToy(lst);
      if (sp == null || crand(b.rng, 100) < 10) {
        areaList(b, lst, adj([2, 0, 0x12]));
        sp = b.findSleepToy(lst);
      }
      if (sp == null) g.f3C = 2;
      else if (b.getSpriteHoldingSprite1(sp) == null) {
        g.pt.sp1 = sp; g.sp1 = sp;
        g.pt.plan = PLAN_PICK_UP_SPRITE;
        g.pt.a2c = 0;
      }
    }
  }
  if (g.f3C === 2) {
    if (b.isShelfHere()) caseList(b, lst, adj([2, 0, 7]));
    sp = b.findSleepToy(lst);
    if (sp == null || crand(b.rng, 100) < 10) {
      caseList(b, lst, adj([2, 0, 0x12]));
      sp = b.findSleepToy(lst);
    }
    if (sp == null) g.f3C = 3;
    else { g.pt.sp1 = sp; g.sp1 = sp; g.pt.plan = PLAN_SWAT_SPRITE; }
  }
  const bed = [[0, 0, 6], [0x17, 1, 0x4B], [8, 1, 0x4B]];
  if (g.f3C === 3) {
    if (sp == null) {
      areaList(b, lst, adj(...bed));
      sp = b.findSleepToy(lst);
    }
    if (sp == null) g.f3C = 4;
    else { g.pt.sp1 = sp; g.sp1 = sp; g.pt.plan = PLAN_CAT_NAP; }
  }
  if (g.f3C === 4) {
    if (b.isShelfHere()) caseList(b, lst, adj(...bed));
    sp = b.findSleepToy(lst);
    if (sp != null) { g.pt.sp1 = sp; g.sp1 = sp; g.pt.plan = PLAN_SWAT_SPRITE; }
    else g.f3C = 5;
  }
  if (g.f3C === 7) {
    g.pt.sp1 = sp; g.sp1 = sp;
    g.pt.plan = PLAN_IN_BASKET;
    g.pt.a28 = 0;
    g.pt.f6C = 0;
  }
  if (g.f3C === 8) { g.pt.sp1 = sp; g.sp1 = sp; g.pt.plan = PLAN_SWAT_SPRITE; }
  g.pt.a2c = 0;
  g.pt.a30 = 0;
  const m = g.f3C;
  if (m === 0) {
    b.detachSprites(-1, DETACH_ALL);
    g.sp1 = NULL;                                   // not g_EmptySprite (0x004D7648)
    g.pt.plan = PLAN_CAT_NAP;
    g.pt.a28 = 0x24;
    g.pt.a2c = 0x1BB;
  } else if (m === 1) {
    g.pt.a28 = 0; g.pt.a2c = 0;
  } else if (m === 2 || m === 3) {
    g.pt.a28 = 0;
  } else if (m === 5) {
    g.pt.a28 = 8; g.pt.a30 = 1;
    g.pt.plan = PLAN_CAT_NAP;
    g.pt.sp1 = g.p1;
  } else if (m === 6) {
    g.pt.plan = PLAN_METASCRIPT;
    g.pt.a28 = 0x1C7; g.pt.a2c = 0; g.pt.a30 = 0;
  }
}

// GoalInBasket::Execute 0x004DF110 (goal 0x2E)
export function goalInBasketExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    g.priority = 0x62;
    b.gm.printOutGoals();
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    g.f3C = b.isSpriteInContainer1(g.sp1) ? 0 : 1;
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) { g.pt.plan = PLAN_IN_BASKET; g.pt.a28 = g.a28; }
  } else if (st === 3) {
    if (g.f3C === 0) { b.gm.activeGoalToken().status = 0; b.gm.updateGoals(); return; }
    g.status = 5;
  } else if (st === 4) g.status = 5;
}

// GoalMetascript::Execute 0x004E1100
export function goalMetascriptExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.a28 = g.a28; g.pt.a2c = g.a2c; g.pt.a30 = g.a30;
    g.pt.plan = PLAN_METASCRIPT;
  } else if (g.status > 2 && g.status <= 4) b.gm.activeGoalToken().status = 5;
}

// GoalClothed::Execute 0x004D8DA0
export function goalClothedExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.getIsNewborn()) { g.status = 5; return; }
    g.f138 = 1;
    g.pt.plan = PLAN_METASCRIPT;
    const t9 = b.getTraitValue2(b.sprite, 9);
    const t6 = b.getTraitValue2(b.sprite, 6);
    let ok = false;
    if (b.iFeelOkAbout(g.sp1) && !b.iFeelFinickyAbout(g.sp1) && t9 <= 0x4B) {
      ok = t6 >= 10 || crand(b.rng, 100) >= 0x19;
    }
    if (ok) g.pt.a28 = 0x17C;
    else if (b.getTraitValue2(b.sprite, 7) < 0x32) g.pt.a28 = 0x17D;
    else g.pt.a28 = 0x17E;
    g.pt.a2c = 0;
    g.pt.a30 = 0;
    g.sp1 = EMPTY;
    g.pt.sp1 = EMPTY;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalPushWithNose::Execute 0x004E4F30
export function goalPushWithNoseExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    g.pt.plan = PLAN_PUSH_WITH_NOSE;
    g.pt.sp1 = g.sp2 !== EMPTY ? g.sp2 : g.sp1;
    g.pt.sp2 = g.p2;
    g.pt.f58 = 0;
  } else if (g.status === 3) {
    b.eyesNormal();
    g.status = 5;
  } else if (g.status === 4) g.status = 5;
}

// GoalSleepWalk::Execute 0x004E96C0 (mode table 0x004E9A78)
export function goalSleepWalkExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 0) {
    if (b.getAdjValue(1) !== 1) { g.status = 5; return; }
    b.eyesClosed();
    b.lookForward();
    g.f138 = 1;
    g.pt.a28 = 0; g.pt.a2c = 0; g.pt.a30 = 0;
    g.pt.plan = -1;
    const m = g.f3C;
    if (m === 0) {
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = 0x1C3;
    } else if (m === 1) {
      let sp = null;
      for (;;) {
        g.f134 += 1;
        if (g.f134 >= 10) break;
        sp = getCloseToy(b, null);
        if (sp != null) break;
      }
      if (sp == null || crand(b.rng, 100) < 0x3C) {
        g.pt.plan = PLAN_METASCRIPT;
        g.pt.a28 = 0x1C2;
        g.a28 = 1;
        return;
      }
      b.f4BBC = sp;
      const [L, T, R, B] = b.screen();
      const x = rand2(b, -0x1E, 0x1E) + cDiv(R - L, 2) + L;
      const y = rand2(b, -0x1E, 0x1E) + cDiv(B - T, 2) + T;
      b.f4B80 = [x, y];
      g.pt.sp1 = sp;
      g.sp1 = sp;
      g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a2c = 0;
    } else if (m === 2) {
      const sp = b.f4BBC ?? null;
      g.pt.sp1 = sp;
      g.sp1 = sp;
      g.pt.a28 = 0;
      g.pt.plan = PLAN_DROP_ZONE;
    } else if (m === 3) {
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = 0x1C2;
      g.a28 = 1;
    } else if (m === 4) {
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = 0x1C4;
    }
  } else if (st === 3) {
    if (g.a28 === 1) {
      g.a28 = 0;
      g.f3C = 4;
    } else if (g.f3C === 4) {
      if (crand(b.rng, 100) >= 10) { b.gm.activeGoalToken().status = 5; return; }
      g.f3C = 3;
    } else if (g.f3C === 2) {
      g.f3C = crand(b.rng, 100) >= 0x32 ? 4 : 3;
    } else g.f3C += 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
  } else if (st === 4) b.gm.activeGoalToken().status = 5;
}

// GoalActNeglected::Execute 0x004D3FB0
export function goalActNeglectedExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_ACT_NEGLECTED;
    g.pt.sp2 = b.cursorSprite;
    g.pt.sp1 = b.cursorSprite;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalDefendMe::Execute 0x004D94B0
export function goalDefendMeExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_DEFEND_ME;
    g.pt.sp2 = g.p2;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalLonely::Execute 0x004DFF50
export function goalLonelyExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (g.f3C === 0) g.pt.plan = PLAN_LONELY;
    else if (g.f3C === 1) {
      g.pt.plan = PLAN_FOLLOW_SPRITE;
      g.pt.a28 = b.f3E08;
      g.pt.a2c = 0x1F9;
      g.pt.a30 = 0;
    }
  } else if (st === 3) {
    if (g.f3C >= 1) { g.status = 5; return; }
    g.f3C += 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
  } else if (st === 4) g.status = 5;
}

// GoalComfortPet::Execute 0x004D91C0
export function goalComfortPetExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_COMFORT_PET;
    const sp2 = g.sp2;
    const a = !!b.amIAnAdultToYou(sp2);
    const o = brainOf(sp2);
    const c = o ? !!o.amIAnAdultToYou(b.sprite) : false;
    if (a === c) { g.status = 5; return; }
    g.pt.a28 = a ? 1 : 0;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalWatchObject::Execute 0x004EEFF0
export function goalWatchObjectExecute(b, g) {
  g.f139 = 1;
  let st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_GO_TO_SPRITE;
      g.pt.sp1 = g.p1;
      g.pt.a28 = 0;
      g.pt.a2c = 2 * b.f3E08;
      g.pt.a30 = 1;
      return;
    }
    if (g.f3C === 1) {
      b.lookAtSprite1(g.sp1);
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = 0x1CE;
      g.pt.a2c = 1;
      g.pt.a30 = 0;
      return;
    }
    st = 3;
  }
  if (st === 3) {
    if (g.f3C !== 0) { g.status = 5; return; }
    g.f3C = 1;
    b.gm.goals[0].status = 0;
    b.gm.updateGoals();
  } else if (st === 4) g.status = 5;
}

// GoalRideOnSprite::Execute 0x004E62B0 (goal 0x4E)
export function goalRideOnSpriteExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 0) g.pt.plan = g.f134 ? PLAN_SWAT_SPRITE : PLAN_RIDE_ON_SPRITE;
  else if (st === 3) g.status = 5;
  else if (st === 4) {
    if (g.f134 === 0 && b.getSpriteHoldingSprite1(g.sp1) == null) {
      if (crand(b.rng, 100) < 0x32) g.f134 = 1;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
  }
}

// PlanRideOnSprite::Execute 0x00502E10 (plan 0x49)
export function planRideOnSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) { pt.status = 1; pt.f58 = 0; }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D88 = 3;
    b.f3D7C = -1;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1) {
    if (b.f3D90 !== -1) { gm.setupGoToStep(pt, 4); return; }
    if (b.getSpriteSpeed1(pt.sp1) < 5) { gm.planFailure(); return; }
  } else if (s === 2) {
    gm.planFailure();
    return;
  } else if (s === 4) {
    pt.goto = 0;
    b.rideOnSprite1(pt.sp1);
  } else if (s === 7) {
    pt.f58 += 1;
    if (pt.f58 >= 2 && crand(b.rng, 100) < 0x32) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && (b.isSpriteInContainer1(pt.sp1) || b.getSpriteHoldingSprite1(pt.sp1) != null)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// GoalHoardSprites::Execute 0x004DE210 (goal 0x2A)
export function goalHoardSpritesExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 4) { g.status = 5; return; }
  if (st === 3) {
    if (g.f3C >= 4 && crand(b.rng, 100) >= 0x5A) { g.status = 5; return; }
    if (g.f3C === 3) g.f3C = b.getAdjValue(1) === 0 && crand(b.rng, 100) < 0x19 ? 4 : 0;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
    return;
  }
  if (st !== 0) return;
  if (g.sp1 !== EMPTY && b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
  if (g.f3C === 0) {
    const sp = b.getHoardingSprite();
    g.pt.sp1 = sp; g.sp1 = sp;
    if (g.sp1 == null) { g.status = 5; return; }
  }
  if (g.f3C !== 4) {
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 1;
    else g.f3C = b.f330C === g.sp1 ? 3 : 2;
  }
  const m = g.f3C;
  if (m === 1) g.pt.plan = PLAN_SWAT_SPRITE;
  else if (m === 2) {
    const held = b.isSpriteBeingHeldByCursor1(g.sp1);
    g.pt.plan = held && b.shl30() ? PLAN_SNAG_HANG_FROM_SPRITE : PLAN_PICK_UP_SPRITE;
    g.pt.a28 = 0; g.pt.a2c = 0;
  } else if (m === 3) g.pt.plan = PLAN_HOARD_SPRITES;
  else if (m === 4) g.pt.plan = PLAN_GUARD_SPRITES;
}

// PlanHoardSprites::Execute 0x004FA400 (plan 0x28)
export function planHoardSprites(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) { pt.status = 1; gm.setupGoToStep(pt, 4); return; }
  const s = pt.step;
  if (s === 4) {
    b.resetLocomoteVariables0();
    const [x, y] = b.f4908 ?? [0, 0];
    b.f3D75 = 0;
    b.locomoteToPoint2(x, y);
  } else if (s === 5) {
    if (b.getSpriteHoldingSprite1(pt.sp1) !== b.sprite) { gm.planFailure(); return; }
  } else if (s === 8) {
    pt.goto = 4;
    b.dropSprite2(0x4E, null);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanGuardSprites::Execute 0x004F9C70 (plan 0x25)
export function planGuardSprites(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    const [x, y] = b.f4908 ?? [0, 0];
    b.f3D75 = 0;
    b.locomoteToPoint2(x, y);
  } else if (s === 4 || s === 8) {
    pt.goto = 0;
    b.playUAction4(0x1A4, 0, pt.sp1, b.f4AF0, true);
  } else if (s === 6) {
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 0xC); return; }
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// GoalLureMouse::Execute 0x004E09A0 (goal 0x37): modes 0 to the hole, 1 the cheese out of a toy, 2 take it,
// 3 put it down by the hole and lie in wait
export function goalLureMouseExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 4 || (st === 3 && g.f3C >= 3)) { g.status = 5; return; }
  if (st === 3) {
    if (g.f3C === 0) g.f3C = 1;
    g.status = 0;
    b.gm.updateGoals();
    return;
  }
  if (st !== 0) return;
  if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
  if (g.f3C >= 1) {
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 1;
    else g.f3C = b.f330C === g.sp1 ? 3 : 2;
  }
  const m = g.f3C;
  if (m === 0 || m === 3) {
    g.pt.plan = PLAN_LURE_MOUSE;
    g.pt.a28 = m === 3 ? 1 : 0;
  } else if (m === 1) g.pt.plan = PLAN_SWAT_SPRITE;
  else if (m === 2) {
    const snag = b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1) && b.shl30();
    g.pt.plan = snag ? PLAN_SNAG_HANG_FROM_SPRITE : PLAN_PICK_UP_SPRITE;
    g.pt.a28 = 0; g.pt.a2c = 0;
  }
}

// PlanLureMouse::Execute 0x004FC5B0 (plan 0x32):
export function planLureMouse(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  const play = (ua, sp1, sp2) => { pt.goto = 0; b.playUAction4(ua, 0, sp1, sp2, true); };
  const toHole = () => {
    pt.goto = 0;
    b.f4AF0.place(pt.f78, pt.f7C);
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D6C = 0x40;
  };
  if (s === 0) {
    if (!b.putUtilityAtMouseHole()) { gm.planFailure(); return; }
    b.playUAction4(0x92, 0, pt.sp1, b.f4AF0, true);
  } else if (s === 2 || s === 0x20) {
    rewardAndSucceed(b);
    return;
  } else if (s === 4) {
    if (b.shl?.f383) { gm.setupGoToStep(pt, 0x38); return; }      // "Cover Mouse Hole"
    // the point is taken by the hole of the last PutUtility, before the new draw [ORIG-BUG OB-391]
    const p = b.getPointNearMouseHole();
    if (p === null) { gm.planFailure(); return; }
    [pt.f70, pt.f74] = p;
    if (!b.putUtilityAtMouseHole()) { gm.planFailure(); return; }
    [pt.f78, pt.f7C] = b.drawPoint(b.f4AF0);
    b.resetLocomoteVariables0();
    b.f3DE8 = b.f4AF0;
    b.f3D75 = 0;
    [b.f3D64, b.f3D68] = pt.f70 < pt.f78 ? [-0x60, -0x20] : [0x20, 0x60];
    b.locomoteToPoint2(pt.f70, pt.f74);
    b.eyesMean();
  } else if (s === 5 || s === 9 || s === 0xD) {
    if (b.getSpriteHoldingSprite1(pt.sp1) !== b.sprite) { gm.planFailure(); return; }
  } else if (s === 8) play(0x93, pt.sp1, pt.sp2);
  else if (s === 0xC) {
    toHole();
    b.f3D88 = 6;
    b.f3D60 = cDiv(b.f3E08, 3);
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x10) {
    pt.goto = 0;
    pt.f58 = 0;
    b.dropSprite2(0x4E, null);
  } else if (s === 0x14) play(7, pt.sp1, pt.sp2);
  else if (s === 0x16) {
    const r = b.getSpriteDrawRect1(b.sprite);
    const there = pt.f70 < b.drawPoint(b.f4AF0)[0] ? r[0] <= pt.f70 : r[2] >= pt.f70;
    if (!there) {
      pt.f58 += 1;
      if (pt.f58 < 4) { gm.setupGoToStep(pt, 0x14); return; }
    }
  } else if (s === 0x18) play(0x95, pt.sp1, pt.sp2);
  else if (s === 0x19 && b.areAnyMiceOut(false)) { gm.setupGoToStep(pt, 0x1C); return; }
  else if (s === 0x19 || s === 0x1A) {
    if (pt.stepTicks14 >= b.mapBiorhythmToRange(1, 0x2D, 0xF)) gm.planFailure();
    else gm.setupGoToStep(pt, 0x18);
    return;
  } else if (s === 0x1C) play(0x1C, pt.sp1, pt.sp2);
  else if (s === 0x1E) { gm.setupGoToStep(pt, 0x1C); return; }
  else if (s === 0x38) {
    toHole();
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x3C) play(0x94, b.f4AF0, pt.sp2);
  else if (s === 0x40) { gm.planFailure(); return; }
  if (pt.plan === before && cRem(pt.step, 4) === 1) {
    b.f4AF0.place(pt.f78, pt.f7C);
    if (b.areAnyMiceOut(true)) { rewardAndSucceed(b); return; }
  }
  planTail(b, pt, before);
}

// GoalTossSpriteWithPet::Execute 0x004ED3F0 (goal 0x66)
export function goalTossSpriteWithPetExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 4) { g.status = 5; return; }
  if (st === 3) {
    if (g.f3C >= 2) { g.status = 5; return; }
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
    return;
  }
  if (st !== 0) return;
  g.f138 = 1;
  if (g.a28 !== 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else if (b.f330C !== g.sp1) g.f3C = 1;
    else g.f3C = 2;
  } else g.f3C = 2;
  carryMode(b, g, PLAN_TOSS_SPRITE_WITH_PET);
  if (g.f3C === 2) g.pt.a28 = g.a28;
}

function tossBallPoint(b, rot, pt, ball, ball2) {
  const b2 = b.mapFromUBall(ball2);
  const ua = b.mapFromUAction(0x208);
  return b.getBallPointAfterSimulation(b.mapFromUBall(ball), ua, -1, rot, pt, b2);
}

// PlanTossSpriteWithPet::Execute 0x00509CC0 (plan 0x63)
export function planTossSpriteWithPet(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  const other = brainOf(pt.sp2);
  if (s === 0) {
    pt.goto = 0;
    b.resetLocomoteVariables0();
    b.f3D60 = cDiv(b.f3E08, 2);
    const [L, , , B] = b.pet.run.playpen;
    b.locomoteToPoint2(L + 0x32, B - 0x96);
  } else if (s === 4) {
    if (Math.abs(-0x40 - b.getSpriteRotation1(b.sprite)) < 0xA) { gm.setupGoToStep(pt, 8); return; }
    b.bounceToRotation1(-0x40);
  } else if (s === 7) {
    if (pt.stepTicks14 > 0xA) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    const p = b.getBallPoint(b.sprite, b.mapFromUBall(4));
    const rot = b.getSpriteRotation1(b.sprite);
    b.f4B80 = tossBallPoint(b, rot, p, 0x14, 4);
    b.pushEventTo(pt.sp2, 0x1D, pt.sp1, b.sprite);
    gm.setupGoToStep(pt, 0xC);
    return;
  } else if (s === 0xC || s === 0x10) {
    b.waitAndWatchSprite3(pt.sp2, 1, 0);
  } else if (s === 0x11) {
    if (other != null && other.gm.activeGoalToken().pt.step >= 0x34) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 0x12) {
    gm.setupGoToStep(pt, 0x10);
    return;
  } else if (s === 0x14) {
    b.tossSpriteWithPet2(pt.sp1, pt.sp2);
  } else if (s === 0x18 || s === 0x38) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    pt.f54 = normAngle(b.getSpriteRotation1(pt.sp2) + 0x80);
    const q = other != null ? [other.f4B80[0], other.f4B80[1]] : [0, 0];
    b.f4B80 = tossBallPoint(b, pt.f54, q, 4, 0x14);
    gm.setupGoToStep(pt, 0x2C);
    return;
  } else if (s === 0x2C) {
    pt.goto = 0;
    b.resetLocomoteVariables0();
    b.f3D60 = cDiv(b.f3E08, 2);
    b.f3DE8 = pt.sp2;
    b.locomoteToPoint2(b.f4B80[0], b.f4B80[1]);
  } else if (s === 0x30) {
    b.f4AF0.place(b.f4B80[0], b.f4B80[1]);
    b.resetDockingVariables0();
    b.f3CB8 = b.f3C80 = b.mapFromUBall(4);
    b.f3C88 = pt.f54;
    b.bounceDockToSprite2(b.f4AF0, -1);
    if (before !== pt.plan) return;
    b.lookAtSprite1(pt.sp2);
  } else if (s === 0x33) {
    if (pt.stepTicks14 > 0xA) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0x30);
    return;
  } else if (s === 0x34) {
    b.tossSpriteWithPet2(null, pt.sp2);
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp2) || b.isSpriteBeingHeldByCursor1(pt.sp2) || (other != null && other.f3E10)) {
      gm.planFailure();
      return;
    }
    if (pt.step >= 0x10 && (other == null || other.gm.activeGoalToken().pt.plan !== pt.plan)) {
      gm.planFailure();
      return;
    }
    if (b.isSpriteInContainer1(pt.sp1) || b.isSpriteBeingHeldByCursor1(pt.sp1)) gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// ScriptSprite::GetStackRemaining 0x0045C710
function stackRemaining(o) {
  const st = o.vm.cur;
  return st.count - st.cursor;
}

// StateTosser::Execute 0x00496C00 (state 0x4F)
export function stateTosser(b, enter, exit) {
  if (enter) {
    if (b.vm.startPose !== b.mapFromUNeutral(0x1A)) {
      b.f4B7C = 0;
      b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(1));
    } else {
      b.f4B7C = 1;
      b.pushUAction(0x206);
    }
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (b.f4B7C) {
    b.detachSprites(-1, DETACH_ALL);
    b.newState(ST_TOSSEE);
    return;
  }
  b.f4B7C = 1;
  b.detachSprites(-1, DETACH_ALL);
  b.attachSprite(b.f4B20, b.mapFromUBall(0x14), 0, -1, 0, 1, 0);
  b.pushUAction(0x204);
  b.pushUAction(0x206);
  b.popScript();
}

// StateTossee::Execute 0x00496E20 (state 0x50)
export function stateTossee(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.setHeadTracking(1, b.f4B20, 1, 0x9C4, 0);
    b.pushUAction(0x1B);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const o = brainOf(b.f4B30);
  if (b.f4B7C && o != null && o.sm.cur === ST_TOSSER && o.f4B7C) {
    b.lookForward();
    if (stackRemaining(o) === 4) { b.newState(ST_TOSSEE_CATCH); return; }
  }
  if (r & 1) {
    b.f4B7C = 1;
    b.pushUAction(0x1B);
    b.popScript();
  }
}

// StateTosseeCatch::Execute 0x00497000 (state 0x51)
export function stateTosseeCatch(b, enter, exit) {
  if (enter) {
    b.f4B78 = 0;
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushUAction(0x207);
    b.pushUAction(0x205);
  }
  if (exit) return;
  b.f4B78 += 1;
  if (b.f4B78 === 2) {
    b.lookForward();
    const o = brainOf(b.f4B30);
    if (o != null) o.detachSprites(-1, DETACH_ALL);
    b.attachSprite(b.f4B20, b.mapFromUBall(0x14), 0, -1, 0, 1, 0);
    b.setUsed(b.f4B20);
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (crand(b.rng, 100) < 0xF) { b.setPlanStepStatus(3); return; }
  b.newState(ST_TOSSER);
}

// GoalJumpThroughHoop::Execute 0x004DFC90 (goal 0x31)
export function goalJumpThroughHoopExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 0) {
    if (!b.isSpriteBeingHeldByCursor1(g.sp1)) { g.status = 5; return; }
    if (g.f3C === 0) { g.pt.plan = PLAN_JUMP_THROUGH_HOOP; g.pt.sp1 = g.p1; }
  } else if (st === 3 || st === 4) g.status = 5;
}

// PlanJumpThroughHoop::Execute 0x004FB5D0 (plan 0x2C)
export function planJumpThroughHoop(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) { pt.f58 = 0; pt.status = 1; }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.f3D60 = cDiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 2) {
    [pt.f70, pt.f74] = b.getSpriteLocation1(pt.sp1);
  } else if (s === 4) {
    pt.goto = 0;
    b.lookForward();
    b.eyeTrackSprite1(pt.sp1);
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);
    if (b.getSpriteRotation1(b.sprite) > 0) {
      b.f3C88 = rand2(b, -10, 10) + 0x40;
      b.f3CB8 = b.mapFromUBall(0xA);
    } else {
      b.f3C88 = rand2(b, -10, 10) - 0x40;
      b.f3CB8 = b.mapFromUBall(0x16);
    }
    const [x, y] = b.getSpriteLocation1(pt.sp1);
    b.f4AF0.place(x, y + 0x19);
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 5) {
    const [x, y] = b.getSpriteLocation1(pt.sp1);
    if (x !== pt.f70 || y !== pt.f74) {
      if (pt.f58 <= 2 && crand(b.rng, 100) >= 0x46) { pt.f58 += 1; gm.setupGoToStep(pt, 0); return; }
      gm.setupGoToStep(pt, 0x10);
      return;
    }
  } else if (s === 7) {
    if (pt.stepTicks14 > 10) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    pt.f58 = 0;
    b.f3B8C = pt.sp1;
    b.f3B90 = pt.sp1 != null ? (b.f3C88 === 0x40 ? 2 : 1) : -1;
    b.f3B7C = 1;
    b.playUAction4(0x20E, 0, pt.sp1, pt.sp2, true);
  } else if (s === 9) {
    pt.f58 += 1;
    if (pt.f58 > 2) {
      b.f3B8C = pt.sp1;
      b.f3B90 = pt.sp1 != null ? (b.f3C88 === 0x40 ? 1 : 2) : -1;
      b.f3B7C = 1;
    }
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x10) {
    gm.planFailure();
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && !b.isSpriteBeingHeldByCursor1(pt.sp1)) { gm.planFailure(); return; }
  planTail(b, pt, before);
}


function roundHalfAway(v) {
  const n = Math.trunc(v);
  return v - n >= 0.5 ? n + 1 : n;
}

// StateJumpOnAndRideSprite::Execute 0x00499300 (state 0x1C)
export function stateJumpOnAndRideSprite(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4B7C = 0; b.f4B98 = 0; b.f4B78 = 0; b.f4B9C = 0;
    b.vm.f214 = 0;
    b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C);
    b.f3B8C = b.f4B20;
    b.f3B90 = b.f4B20 != null ? 3 : -1;
    const [x, y] = b.f3CCC;
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(0x14), x, y, END);
    b.pushUAction(0x53);
  }
  if (exit) {
    b.f3B8C = null;
    b.f3B90 = -1;
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.vm.f214 = 1;
    return;
  }
  if (crand(rng, 100) < 10) b.makeVocalSound(null, true);
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    const [px, py] = b.getSpriteLocation1(b.f4B20);
    const dx = b.f3CCC[0] - px;
    const dy = b.f3CCC[1] - py;
    const d = roundHalfAway(Math.sqrt(dx * dx + dy * dy));
    if (d > 0x19) { b.setPlanStepStatus(4); return; }
    b.f4B7C = 1;
    b.lookAtUser();
  }
  if (b.cued(3)) b.f4B7C = 0;
  if (b.f4B7C) {
    const [lx, ly] = b.getSpriteLocation1(b.f4B20);
    const [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(0x14));
    const [x, y] = b.drawPoint(b.sprite);              // vslot 0x34, 0x38: never the case's rect
    b.alpoSetDrawPoint(x + lx - bx, y + ly - by);
  }
  if (!(r & 1)) return;
  if (b.f4B98) { b.setPlanStepStatus(3); return; }
  b.f4B78 += 1;
  let off = SS.getSpeed(b.pet.run, b.f4B20) < 5.0;
  if (!off && b.f4B78 > 3 && b.mapTraitToRange(5, 0x32, 5) !== 0) off = true;
  if (off) {
    if (b.getTraitValue2(b.sprite, 5) > 0x32 && crand(rng, 100) < 0x4B) {
      b.f4B98 = 1;
      b.pushUAction(0x55);
    } else {
      b.setPlanStepStatus(3);
      return;
    }
  }
  if (crand(rng, 100) < 10) b.lookAtRandomPoint();
  else if (crand(rng, 100) < 10) b.lookAtUser();
  if (!b.f4B98) b.pushUAction(0x54);
  if (crand(rng, 100) < 10) b.f4B9C = Math.min(b.f4B9C + 1, 5);
  else if (crand(rng, 100) < 10) b.f4B9C = Math.max(b.f4B9C - 1, -5);
  b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C);
  b.popScript();
}

function carryMode(b, g, plan2) {
  const m = g.f3C;
  if (m === 0) g.pt.plan = PLAN_SWAT_SPRITE;
  else if (m === 1) {
    if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1) && b.shl30() !== 0) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
    else g.pt.plan = PLAN_PICK_UP_SPRITE;
    g.pt.a28 = 0;
    g.pt.a2c = 0;
  } else if (m === 2) g.pt.plan = plan2;
}

// GoalSpraySprite::Execute 0x004EADE0
export function goalSpraySpriteExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else if (b.f330C !== g.sp1) g.f3C = 1;
    else g.f3C = 2;
    carryMode(b, g, PLAN_SPRAY_SPRITE);
  } else if (st === 3) {
    if (g.f3C >= 2) { g.status = 5; return; }
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
  } else if (st === 4) g.status = 5;
}

// ------------------------------------------------------------------------------------------------
// plans

// PlanActNeglected::Execute 0x004F0300 (plan 0)
export function planActNeglected(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.eyesSad();
    const d = b.getSpriteRotation1(b.sprite);
    if (Math.abs(d) < 0x60) { b.gm.setupGoToStep(pt, 4); return; }
    const ua = crand(b.rng, 100) >= 0x32 ? 0x43 : 0x42;
    b.playUAction4(ua, 0, pt.sp1, pt.sp1, true);
  } else if (s === 4) {
    const k = pickFrom2(b, 0x10, 0x11);
    b.ev('banner', 'BEvent', k);
    globalEvent(b.pet.run, k);
    b.playUAction4(0x1F5, 0, pt.sp1, pt.sp1, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (cRem(pt.step, 4) === 1) {
    if (b.getPetBiorhythm2(7) < b.petzinfo.f1C) {
      b.resetStack(0, 5);
      rewardAndSucceed(b);
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanDefendMe::Execute 0x004F55D0 (plan 0x14)
export function planDefendMe(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const mom = b.findPetByDependentId(b.f4906 ?? -1);
  const mb = mom != null ? brainOf(mom) : null;
  if (mb == null) {
    b.ev('defendMe.noMother');                                      // PORT: NULL read in the original
    b.gm.planFailure();
    return;
  }
  const g = getActiveGoal(mb);
  const s = pt.step;
  if (s === 0 || s === 4) {
    if (g != null && g.f17) { b.gm.planFailure(); return; }
    if (s === 0) mb.gm.addGoal(new GoalToken(GOAL_GO_TO_SPRITE, 0x63, EMPTY, b.sprite, -1, -1, -1));
    else mb.gm.addGoal(new GoalToken(GOAL_METASCRIPT, 0x63, pt.sp2, pt.sp2, 0x1D1, 0, -1));
    b.playUAction4(0x1AB, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanLonely::Execute 0x004FBC50 (plan 0x2F; table 0x004FC120)
export function planLonely(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
    b.f4BBC = b.getOtherSuitablePet();
  }
  const s = pt.step;
  if (s === 0) {
    const r = rand2(b, -10, 10);
    if (Math.abs(r - b.getSpriteRotation1(b.sprite)) < 0x19) { gm.setupGoToStep(pt, 4); return; }
    b.bounceToRotation1(r);
    b.lookForward();
  } else if (s === 3) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 4) {
    b.playUAction4(0x1F6, 0, pt.sp1, pt.sp2, true);
    b.eyesSad();
  } else if (s === 5) {
    if (cursorWiggles(b) < 10) {
      pt.sp1 = b.cursorSprite;
      b.resetStack(1, 5);
      gm.setupGoToStep(pt, 8);
      return;
    }
    if ((b.f4BBC ?? null) == null) {
      const o = b.getOtherSuitablePet();
      if (o != null) {
        pt.sp1 = o;
        b.resetStack(1, 5);
        gm.setupGoToStep(pt, 8);
        return;
      }
    }
  } else if (s === 6) {
    pt.f58 += 1;
    if (pt.f58 < 3 || crand(b.rng, 100) < 0x4B) gm.setupGoToStep(pt, 4);
    else gm.planFailure();
    return;
  } else if (s === 8) {
    b.playUAction4(0x1F9, 0, pt.sp1, pt.sp2, true);
    if (pt.sp1 === b.cursorSprite) {
      b.lookAtUser();
      b.eyesNormal();
    } else {
      if (before !== pt.plan) return;
      b.lookAtSprite1(pt.sp1);
      b.eyesNormal();
    }
  } else if (s === 0xC) {
    gm.activeGoalToken().sp1 = pt.sp1;
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanComfortPet::Execute 0x004F5210 (plan 0x13; tables 0x004F5550 / 0x004F5520)
export function planComfortPet(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 0) {
      const o = brainOf(pt.sp2);
      if (o) o.pushEvent(EV_COMFORT, EMPTY, b.sprite);
      gm.setupGoToStep(pt, 0x28);
      return;
    }
  }
  const s = pt.step;
  if (s === 0 || s === 8) b.waitAndWatchSprite3(pt.sp2, 1, 0);
  else if (s === 2) {
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 0); return; }
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = cDiv(b.f3E08, 2);
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0xA) {
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 0xC || s === 0x34) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    b.playUAction4(1, 0, pt.sp1, pt.sp2, true);
    b.eyesSad();
  } else if (s === 0x2C) {
    b.playUAction4(0x1E1, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x2D) {
    if (b.getDistanceToSprite1(pt.sp2) < b.f3E08) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0x30);
      return;
    }
  } else if (s === 0x2E) {
    gm.setupGoToStep(pt, 0x2C);
    return;
  } else if (s === 0x30) {
    b.waitAndWatchSprite3(pt.sp2, 0x1F8, 0);
  } else if (s === 0x32) {
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 0x30); return; }
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const sp2 = pt.sp2;
    const o = brainOf(sp2);
    if (b.isSpriteInContainer1(sp2) || b.isSpriteBeingHeldByCursor1(sp2) || (o && o.f3E10)) {
      gm.planFailure();
      return;
    }
    if ((pt.step <= 0x24 || pt.step >= 0x2C) && (!o || o.gm.activeGoalToken().pt.plan !== pt.plan)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanSpraySprite::Execute 0x00507540 (plan 0x5A; tables 0x0050775C / 0x00507744)
export function planSpraySprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 4) {
    pt.goto = 0;
    const [x, y] = b.getSpriteLocation1(pt.sp2);
    b.f4AF0.place(x + b.f3E08, y);
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(10);
    b.f3C88 = rand2(b, 0x20, 0x40);
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 7) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    pt.goto = 0;
    b.dropSprite2(0x4E, null);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.step < 8 && !b.amIAttachedToSprite1(pt.sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanCatNap::Execute 0x004F38D0 (plan 0xD)
export function planCatNap(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 !== -1) { gm.setupGoToStep(pt, pt.a28); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D74 = crand(b.rng, 100) < 10 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1 || s === 5) {
    if (pt.stepTicks14 >= 8) { pt.sp1 = EMPTY; gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) {
    pt.goto = 0;
    b.f3B8C = pt.sp1;
    b.f3B90 = pt.sp1 != null ? 3 : -1;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);
    b.f3CB8 = b.mapFromUBall(0x1B);
    b.f3C88 = b.getSpriteRotation1(b.sprite);
    b.bounceDockToSprite2(pt.sp1, -1);
  } else if (s === 7) {
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8) {
    pt.goto = 0;
    b.playUAction4(0x1B9, 0, pt.sp1, pt.sp2, true);
  } else if (s === 9 || s === 0xD) {
    const sp1 = pt.sp1;
    if (sp1 != null && b.getSpriteHoldingSprite1(sp1) != null && b.getWhatThisSpriteIsHolding1(b.sprite) !== sp1) {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 0xC) {
    pt.goto = 0;
    b.playUAction4(0x1C6, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x10 || s === 0x26) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x14) {
    b.f3B8C = null;
    b.f3B90 = -1;
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.playUAction4(0x1FE, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x16) {
    gm.planFailure();
    return;
  } else if (s === 0x24) {
    b.playUAction4(pt.a2c, 0, pt.sp1, pt.sp2, true);
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (pt.sp1 != null && pt.sp1 !== EMPTY && b.isSpriteInContainer1(pt.sp1)) { gm.planFailure(); return; }
    if (pt.step < 8 && pt.ticks14 >= 0x14) { pt.sp1 = EMPTY; gm.setupGoToStep(pt, 8); return; }
  }
  planTail(b, pt, before);
}

// PlanInBasket::Execute 0x004FA5B0 (plan 0x29)
export function planInBasket(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = b.isSpriteInThisContainer2(b.sprite, pt.sp1) ? 1 : 0;
    if (pt.f6C) { gm.setupGoToStep(pt, 8); return; }
    if (b.getSpriteHoldingSprite1(pt.sp1) != null) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.waitAndWatchSprite3(pt.sp1, 1, 0);
  } else if (s === 2) {
    if (b.getSpriteHoldingSprite1(pt.sp1) != null) {
      if (pt.stepTicks14 < 0xB) { gm.setupGoToStep(pt, 0); return; }
      gm.planFailure();
      return;
    }
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    const [x, y] = b.getSpriteLocation1(pt.sp1);
    b.f3D6C = 0x80;
    b.f3DE8 = pt.sp1;
    b.locomoteToPoint2(x, y - 200);
    if (before !== pt.plan) return;
    b.lookAtSprite1(pt.sp1);
  } else if (s === 8) {
    b.inBasket3(pt.sp1, !pt.f6C, pt.a28 === 1);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1)) { gm.planFailure(); return; }
    if (b.getSpriteHoldingSprite1(pt.sp1) != null && pt.step > 3 && pt.step < 8) { gm.setupGoToStep(pt, 0); return; }
  }
  planTail(b, pt, before);
}

// PlanDropZone::Execute 0x004F6370 (plan 0x17; hostchar.js's, registered here too)
export function planDropZone(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) { b.gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) {
    pt.goto = 8;
    b.resetLocomoteVariables0();
    b.f3D60 = cDiv(b.f3E08, 3);
    b.f3D75 = 0;
    b.locomoteToPoint2(b.f4B80[0], b.f4B80[1]);
  } else if (s === 1) {
    if (b.getSpriteHoldingSprite1(pt.sp1) !== b.sprite) { b.gm.planFailure(); return; }
    if (pt.stepTicks14 >= 10) { b.gm.setupGoToStep(pt, 4); return; }
  } else if (s === 4) {
    pt.goto = 8;
    if (pt.sp1 === EMPTY || !b.amIAttachedToSprite1(pt.sp1)) { b.gm.planFailure(); return; }
    b.dropSprite2(0x4E, null);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// ------------------------------------------------------------------------------------------------
// the event handlers

// PetSprite::EventClothed 0x0049D3A0 (vslot 0x798)
export function eventClothed(b, t) {
  if (t.id === EV_CLOTHED_ON) b.gm.addGoal(new GoalToken(GOAL_CLOTHED, 0x63, t.sp1, t.sp2, -1, -1, -1));
  else if (t.id === EV_CLOTHED_OFF) b.gm.addGoal(new GoalToken(GOAL_METASCRIPT, 0x63, t.sp1, t.sp2, 0x17F, 1, -1));
}

// PetSprite::EventBackgroundChange 0x0049D020 (vslot 0x790)
export function eventBackgroundChange(b, t) {
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  if (b.handleOnLedge(t)) return;
  b.detachSprites(0x14, DETACH_ALL);
  b.gm.addGoal(new GoalToken(GOAL_METASCRIPT, 0x63, EMPTY, EMPTY, 0x17B, 1, 0));
}

export const EVENT_HANDLERS = { EventClothed: eventClothed, EventBackgroundChange: eventBackgroundChange };

export const STATES = {
  [ST_JUMP_ON_AND_RIDE_SPRITE]: stateJumpOnAndRideSprite,
  [ST_TOSSER]: stateTosser,
  [ST_TOSSEE]: stateTossee,
  [ST_TOSSEE_CATCH]: stateTosseeCatch,
};
export const PLANS = {
  [PLAN_ACT_NEGLECTED]: planActNeglected,
  [PLAN_DEFEND_ME]: planDefendMe,
  [PLAN_LONELY]: planLonely,
  [PLAN_COMFORT_PET]: planComfortPet,
  [PLAN_SPRAY_SPRITE]: planSpraySprite,
  [PLAN_CAT_NAP]: planCatNap,
  [PLAN_IN_BASKET]: planInBasket,
  [PLAN_RIDE_ON_SPRITE]: planRideOnSprite,
  [PLAN_JUMP_THROUGH_HOOP]: planJumpThroughHoop,
  [PLAN_HOARD_SPRITES]: planHoardSprites,
  [PLAN_LURE_MOUSE]: planLureMouse,
  [PLAN_GUARD_SPRITES]: planGuardSprites,
  [PLAN_TOSS_SPRITE_WITH_PET]: planTossSpriteWithPet,
};
const PLANS_DEFAULT = { [PLAN_DROP_ZONE]: planDropZone };
export const GOAL_EXECUTES = {
  [GOAL_METASCRIPT]: goalMetascriptExecute,
  [GOAL_CLOTHED]: goalClothedExecute,
  [GOAL_PUSH_WITH_NOSE]: goalPushWithNoseExecute,
  [GOAL_SLEEP_WALK]: goalSleepWalkExecute,
  [GOAL_ACT_NEGLECTED]: goalActNeglectedExecute,
  [GOAL_DEFEND_ME]: goalDefendMeExecute,
  [GOAL_LONELY]: goalLonelyExecute,
  [GOAL_COMFORT_PET]: goalComfortPetExecute,
  [GOAL_WATCH_OBJECT]: goalWatchObjectExecute,
  [GOAL_SPRAY_SPRITE]: goalSpraySpriteExecute,
  [GOAL_CAT_NAP]: goalCatNapExecute,
  [GOAL_IN_BASKET]: goalInBasketExecute,
  [GOAL_RIDE_ON_SPRITE]: goalRideOnSpriteExecute,
  [GOAL_JUMP_THROUGH_HOOP]: goalJumpThroughHoopExecute,
  [GOAL_HOARD_SPRITES]: goalHoardSpritesExecute,
  [GOAL_LURE_MOUSE]: goalLureMouseExecute,
  [GOAL_TOSS_SPRITE_WITH_PET]: goalTossSpriteWithPetExecute,
};
const OVERRIDES = ['getCloseToy'];

export function installGoalSolo2(cls, registries = {}) {
  const proto = cls.prototype;
  const src = SoloTwoMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) {
    Object.assign(pl, PLANS);
    for (const [k, v] of Object.entries(PLANS_DEFAULT)) if (!(k in pl)) pl[k] = v;
  }
  if (ge) Object.assign(ge, GOAL_EXECUTES);
  Object.assign(GV_EVENT_HANDLERS, EVENT_HANDLERS);
}
