// Goal Executes and the Plans they push for the solo goals a lone pet picks on its own (sleep,
// grooming-like and region goals, eating). From the disassembly of `Petz 4.exe`:
//
//   goals   87 GoalSleep::Execute 0x004E8E50, 41 GoalHairball::Execute 0x004DDEE0,
//           79 GoalRollOnGround::Execute 0x004E6720, 80 GoalRunAround::Execute 0x004E6C50,
//           100 GoalSunYourself::Execute 0x004EC1B0, 106 GoalWatchClouds::Execute 0x004EE880,
//           24 GoalEat::Execute 0x004DA270
//   plans   38 PlanHairball::Execute 0x004F9E30, 74 PlanRollOnGround::Execute 0x00503060,
//           75 PlanRunAround::Execute 0x00503290, 81 PlanSleepOnSprite::Execute 0x005051A0,
//           96 PlanSunYourself::Execute 0x00508EE0, 109 PlanWatchClouds::Execute 0x0050AA60,
//           24 PlanEatCapturedSprite::Execute 0x004F6570, 25 PlanEatDrinkFromBowl::Execute
//           0x004F6700, 87 PlanSnubSprite::Execute 0x005069F0
//           (Sleep also uses petbrain's PlanMetascript 54 and locomote's PlanGoToSprite 35; Eat
//           also goalexec's PickUpSprite 65, SnagHangFromSprite 84, StalkAttackSprite 93,
//           SwatSprite 97 and PlanMetascript 54)
//   states  36 StateEatCapturedSprite::Execute 0x00499C40, 37 StateEatDrinkFromBowl::Execute
//           0x00499E40; else StateMetascript (petbrain), the walk (locomote), StateBounceDock /
//           WaitAndWatchSprite3 / PlayDogAction4 / StatePickUpSprite (goalexec.js)
//   pet     IngestSprite 0x0049A5C0, PetJustAteSomething 0x0049A700, MeetFoodFinickiness-
//           Requirement 0x0049A890 (replaces goalfilters' stand-in), GetIsEatableSizeObject
//           0x0051B4F0, EatCapturedSprite0 0x0048E8C0, EatDrinkFromBowl1 0x0048E8E0, EyesMean
//           0x005307A0; the food's vslots 0x254..0x260 / 0x2F8 / 0x2FC (AlpoSprite defaults here,
//           Sprite_Bowl's in toybeh/_sprite_bowl.js)
//
// Not here: 12 CatNap (see the notes).
//
// Same conventions as goalexec.js (whose states, plans and mixin members are reused, never
// redefined): states `stateX(b, enter, exit)`, plans `planX(b, pt)`, goals `goalXExecute(b, g)`;
// registries STATES, PLANS, GOAL_EXECUTES; GoalSoloMixin holds the PetSprite members Brain lacks;
// OVERRIDES names the ones that replace a stand-in Brain already has (goalfilters'
// meetFoodFinickinessRequirement). `installGoalSolo(Brain, {STATES, PLANS, GOAL_FILTERS,
// GOAL_EXECUTES})` does what goalsolo.merge_into(petbrain) does after goalexec's merge:
// petbrain.js already runs installGoalExec, so this only adds its own members and registries
// (before any Brain.start()). Every rand() draw is made in the original's order.
import { GoalToken, cRem, cDiv, rand2, nullIfNone } from './goalmanager.js';
import { PointSprite, cdiv, pickFrom2, PLAN_GO_TO_SPRITE } from './locomote.js';
import { PLAN_METASCRIPT, PLAN_SWAT_SPRITE, PLAN_SNAG_HANG_FROM_SPRITE, PLAN_PICK_UP_SPRITE,
  PLAN_STALK_ATTACK_SPRITE, CALICO, BULLDOG, CURSOR, NO_ROT, crand, planTail, rewardAndSucceed,
  status34Done, rooted } from './goalexec.js';
import { AdjMatch, M_ALL } from './spritesearch.js';
import { SpriteBowl } from './toybeh/_sprite_bowl.js';
import { vetRecord } from './petinit.js';

// PetState
export const ST_EAT_CAPTURED_SPRITE = 0x24;
export const ST_EAT_DRINK_FROM_BOWL = 0x25;
// PetPlanName (PLAN_GO_TO_SPRITE 0x23: locomote's planGoToSprite)
export const PLAN_EAT_CAPTURED_SPRITE = 0x18;
export const PLAN_EAT_DRINK_FROM_BOWL = 0x19;
export const PLAN_SNUB_SPRITE = 0x57;
export const PLAN_HAIRBALL = 0x26;
export const PLAN_ROLL_ON_GROUND = 0x4A;
export const PLAN_RUN_AROUND = 0x4B;
export const PLAN_SLEEP_ON_SPRITE = 0x51;
export const PLAN_SUN_YOURSELF = 0x60;
export const PLAN_WATCH_CLOUDS = 0x6D;
// PetGoalName
export const GOAL_EAT = 0x18;
export const GOAL_TRAIN_TRICKS = 0x67;
export const GOAL_HAIRBALL = 0x29;
export const GOAL_ROLL_ON_GROUND = 0x4F;
export const GOAL_RUN_AROUND = 0x50;
export const GOAL_SLEEP = 0x57;
export const GOAL_SLEEP_WALK = 0x59;
export const GOAL_SUN_YOURSELF = 0x64;
export const GOAL_WATCH_CLOUDS = 0x6A;
// EAreaAdj regions (Area::GetAdjRegion 0x00526EB0)
export const REGION_RUN = 4;
export const REGION_SKY = 6;
export const REGION_SUN = 7;
export const REGION_ROLL = 8;
// UActions of the eating
export const UA_EAT = 0x19C;                 // StateEatDrinkFromBowl: eat from a bowl
export const UA_DRINK = 0x19D;               // ... drink (a SpriteDrinkable, or adj 7 == 0xE: water)
// PORT: GoalEat mode 4's difftime(time(NULL), +0x4920): the PetSprite ctor's 0 is 1970 in the
// original (>= 30 s ago); the port's time(NULL) stand-in starts at 0, so "never snubbed" is null.
export const SNUB_NEVER = null;

// Allele::PickState 0x00539D20: value -1 -> -1; else the index of the lowest set bit (the original
// loops forever on 0; PORT: -1). No draws.
export function pickState(dv) {
  const v = dv.value;
  if (v === -1 || v === 0) return -1;
  let n = 0;
  while (!((v >> n) & 1)) n += 1;
  return n;
}

// isinstance(sp, dict): a scene object or a pet's sprite (not a PointSprite, not 'cursor', not NULL)
const isDict = (sp) => sp !== null && typeof sp === 'object' && !(sp instanceof PointSprite);
// ------------------------------------------------------------------------------------------------
// ------------------------------------------------------------------------------------------------
// PetSprite members the goals here need that petbrain.js Brain (with goalexec's mixin) lacks.
export class GoalSoloMixin {
  // The GoalSleep test `sp != g_EmptySprite && sp->+0x3B68 && dynamic_cast<Area *>(Host
  // sp->+0x3B68)`: sp's host is the area itself: a scene sprite whose host (spritesearch's
  // hostSpriteOf) is null (a held toy is in its pet's Host: hold.js moveAlpoToHost; the
  // control-sprite test is redundant since); the cursor and NULL: false.
  isSpriteDirectlyInArea(sp) {
    // isinstance(sp, dict): a scene object or a pet's sprite (not a PointSprite, not 'cursor', not NULL)
    if (sp === null || typeof sp !== 'object' || sp instanceof PointSprite) return false;
    if (this.getControlSprite() === sp) return false;
    return this.hostAlpoOf(sp) === null;
  }

  // The inlined `Area::GetAdjRegion(n)` (vslot 0x48) pick of Plans RollOnGround / RunAround /
  // SunYourself: count (owner +0x2C ? owner vslot 8(+0x30) : +4) <= 0 -> null (the caller fails
  // the plan, no draw); else rect (rand() >> 2) % count (one draw) -> +0x4B88..+0x4B94 (b.f4B88 =
  // [L, T, R, B]). Regions: goalfilters' getAdjRegion.
  pickAreaRegionRect(n) {
    const rects = this.getAdjRegion(n);
    if (rects.length <= 0) return null;
    const r = rects[crand(this.rng, rects.length)];
    this.f4B88 = [r[0], r[1], r[2], r[3]];
    return this.f4B88;
  }

  // CharacterSprite::EyesTired 0x00530820 (vslot 0x3D4): eyelid fudgers +0x6E8 / +0x630 aim 0x46,
  // +0x858 / +0x7A0 aim 10 (petfudge 'tired')
  eyesTired() {
    this.ev('eyes', 'tired');
  }

  // CharacterSprite::EyesMean 0x005307A0 (vslot 0x3CC): eyelid fudgers +0x6E8 / +0x630 aim 0x1E,
  // +0x858 / +0x7A0 aim -0x28 (petfudge 'mean')
  eyesMean() {
    this.ev('eyes', 'mean');
  }

  // VeterinaryHistory::Record 0x0056A970 on PetzInfo(+0x4B74)+0x5BB78 (code a FourCC, as the C
  // literal reads); an event besides (as petsensors' 'PLAY' / 'CATN')
  vetRecord(code, value, n) {
    this.ev('vetRecord', code, value, n);
    vetRecord(this, code, value, n);
  }

  // -- eating: the pet ----------------------------------------------------------------------------
  // PetSprite::EatCapturedSprite0 0x0048E8C0 (vslot 0x668): ResetStack(0, 5), NewState(0x24)
  eatCapturedSprite0() {
    this.resetStack(0, 5);
    this.newState(ST_EAT_CAPTURED_SPRITE);
  }

  // PetSprite::EatDrinkFromBowl1 0x0048E8E0 (vslot 0x66C): +0x4B20 = sp (XTSmartPtr +0x4B14),
  // ResetStack(0, 5), NewState(0x25)
  eatDrinkFromBowl1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_EAT_DRINK_FROM_BOWL);
  }

  // PetSprite::GetIsEatableSizeObject 0x0051B4F0 (vslot 0x8FC): sp adj 2 == 5 (a bowl), or adj 2 ==
  // 0x1F and sp->GetRooted() (vslot 0x264)
  getIsEatableSizeObject(sp) {
    if (this.getAdjValueOf(sp, 2) === 5) return true;
    return this.getAdjValueOf(sp, 2) === 0x1F && rooted(sp);
  }

  // PetSprite::GetIsAtBreedableAge 0x0054C380 (vslot 0x46C) -> PetzInfo::GetIsAtBreedableAge
  // 0x00556D20: XBrain 8 (the age) >= 30
  getIsAtBreedableAge() {
    return this.getPetBiorhythm2(8) >= 0x1E;
  }

  // CharacterSprite::CanISnagHang 0x005304C0 (vslot 0x3A0): true (`mov al, 1`)
  canISnagHang() {
    return true;
  }

  // PetSprite::PetJustAteSomething 0x0049A700 (vslot 0x4BC)(sp): a = sp adj 0x11;
  // GetIsAtBreedableAge and a > 0: GetPetBiorhythm2(self, 6) < 50 -> XBrain 6 Increment(a);
  // MapAndPlayPetSound(1). sp adj 7 == 6 (catnip): XBrain 4 Increment(10), +0x3F38 (XTSmartPtr
  // +0x3F2C) = sp, return. Else XBrain 1 Increment(MapTraitToRange(0xF, 3, 6)); n = sp adj 0xD; q =
  // n / MapTraitToRange(0xF, 0x32, 0x14) (C division); n > 0 and q == 0 and percentChance(25) (the
  // only draw) -> q = 1; XBrain 2 Increment(q); PetzInfo+0x38 = time(NULL).
  petJustAteSomething(sp) {
    const a = this.getAdjValueOf(sp, 0x11);
    if (this.getIsAtBreedableAge() && a > 0) {
      if (this.getPetBiorhythm2(6) < 0x32) this.bio[6].increment(a);
      this.mapAndPlayPetSound(1);
    }
    if (this.getAdjValueOf(sp, 7) === 6) {
      this.bio[4].increment(0xA);
      this.f3F38 = sp;
      return;
    }
    this.bio[1].increment(this.mapTraitToRange(0xF, 3, 6));
    const n = this.getAdjValueOf(sp, 0xD);
    let q = cdiv(n, this.mapTraitToRange(0xF, 0x32, 0x14));
    if (n > 0 && q === 0 && this.percentChance(0x19)) q = 1;
    this.bio[2].increment(q);
    this.petzinfo.f38 = this.timeNow();
  }

  // PetSprite::IngestSprite 0x0049A5C0 (vslot 0x4B8)(sp): PetJustAteSomething(sp); sp adj 0x10 ==
  // 100 or adj 0x11 == 100 -> PushEvent(0xE, sp, g_EmptySprite); PushEvent(0xA, sp,
  // g_EmptySprite); s = PickState(GetSpriteAttitude(0x25)); (adj 7, s) in (0, 3), (1, 4), (2, 5),
  // (3, 6), (7, 7) -> byte +0x3E39 = 1. Draws: PetJustAteSomething's.
  ingestSprite(sp) {
    this.petJustAteSomething(sp);
    if (this.getAdjValueOf(sp, 0x10) === 0x64 || this.getAdjValueOf(sp, 0x11) === 0x64) this.pushEvent(0xE, sp, null);
    this.pushEvent(0xA, sp, null);
    const s = pickState(this.getSpriteAttitude(0x25));
    const t = this.getAdjValueOf(sp, 7);
    if ((t === 0 && s === 3) || (t === 1 && s === 4) || (t === 2 && s === 5) || (t === 3 && s === 6) || (t === 7 && s === 7)) {
      this.f3E39 = 1;
    }
  }

  // PetSprite::MeetFoodFinickinessRequirement 0x0049A890 (vslot 0x4C0)(sp) -> bool (replaces
  // goalfilters' `true` stand-in). NULL -> false. t = sp adj 7; has = Allele::HasState(
  // GetSpriteAttitude(7), t); A = GetSpriteAttitude(0x28). f = t == 1, sp adj 2 == 5, trait 0x10 ==
  // 0 and (trait 2 < 50 or trait 9 > 0) (GetTraitValue2, vslot 0x418); g = (not f) and t == 7 and
  // (trait 0xA > 90 or trait 0 > 80). not has and (f or g) -> false. t == 0xE or 6, or has ->
  // true. GetPetBiorhythm2(self, 1) <= A.Update() + value (+4 + +0x14) -> true. Then PickState(
  // GetSpriteAttitude(0x27)) (table 0x0049ADD4 on state - 1): 1 -> false; 2 -> sp adj 0xE > 0; 3 ->
  // Area_CollectHosts(g_CurrentArea, AdjMatch(8 >= 75, 0x17 >= 75), 0, 0): some host's
  // GetSpriteDrawRect1 narrowed by 0x14 on the left and the right holds sp's GetSpriteLocation1 (L
  // <= x < R, T <= y < B); 4 -> GetPetBiorhythm2(self, 4) > 0; else true. No draws.
  meetFoodFinickinessRequirement(sp) {
    if (sp == null) return false;
    const t = this.getAdjValueOf(sp, 7);
    const has = this.hasState(this.getSpriteAttitude(7), t & 0x1F);    // shl masks the count
    const att = this.getSpriteAttitude(0x28);
    const tv = (n) => this.getTraitValue2(this.sprite, n);
    const f = t === 1 && this.getAdjValueOf(sp, 2) === 5 && tv(0x10) === 0 && (tv(2) < 0x32 || tv(9) > 0);
    const g = !f && t === 7 && (tv(0xA) > 0x5A || tv(0) > 0x50);
    if (!has && (f || g)) return false;
    if (t === 0xE || t === 6 || has) return true;
    if (this.getPetBiorhythm2(1) <= att.center()) return true;
    const s = pickState(this.getSpriteAttitude(0x27)) - 1;
    if (s === 0) return false;
    if (s === 1) return this.getAdjValueOf(sp, 0xE) > 0;
    if (s === 2) {
      const m = new AdjMatch(M_ALL, [[8, 1, 0x4B], [0x17, 1, 0x4B]]);
      const hosts = this.areaCollectHosts(m, 0, 0);
      const [x, y] = this.getSpriteLocation1(sp);
      let hit = false;
      for (const h of hosts) {
        const r = this.getSpriteDrawRect1(h);
        if (r[0] + 0x14 <= x && x < r[2] - 0x14 && r[1] <= y && y < r[3]) hit = true;
      }
      return hit;
    }
    if (s === 3) return this.getPetBiorhythm2(4) > 0;
    return true;
  }

  // -- eating: the food's vslots (AlpoSprite defaults; the bowls' in toybeh/_sprite_bowl) ---------
  // The scene object (toybeh / scenebeh) behind a sprite object, or null
  behOf(sp) {
    return isDict(sp) ? (this.pet.run.beh[sp.id] ?? null) : null;
  }

  // dynamic_cast<Sprite_Bowl *>(sp) (RTTI 0x006244A8)
  isSpriteBowl(sp) {
    return this.behOf(sp) instanceof SpriteBowl;
  }

  // dynamic_cast<SpriteDrinkable *>(sp) (RTTI 0x006244C8): a behaviour with a true DRINKABLE (the exe's
  // Sprite_HotC: toybeh/_sprite_hotc.js; WildWest.dll's Sprite_Trough is one too, not ported).
  isSpriteDrinkable(sp) {
    const b = this.behOf(sp);
    return b !== null && !!(b.DRINKABLE ?? b.constructor.DRINKABLE ?? false);
  }

  // sp vslot 0x254 GetEatenSize: AlpoSprite 0x00520C10 -> 0; Sprite_Bowl's +0x3C74
  getEatenSizeOf(sp) {
    const b = this.behOf(sp);
    return typeof b?.getEatenSize === 'function' ? b.getEatenSize(this.pet.run, sp) : 0;
  }

  // sp vslot 0x260 GetFullyEatenSize: AlpoSprite 0x00520C40 -> 0; Sprite_Bowl's +0x3C88
  getFullyEatenSizeOf(sp) {
    const b = this.behOf(sp);
    return typeof b?.getFullyEatenSize === 'function' ? b.getFullyEatenSize(this.pet.run, sp) : 0;
  }

  // sp vslot 0x258 Eat: AlpoSprite 0x00520C20 -> false; Sprite_Bowl::Eat (one draw)
  spriteEat(sp) {
    const b = this.behOf(sp);
    return typeof b?.eat === 'function' ? b.eat(this.pet.run, sp) : false;
  }

  // sp vslot 0x25C GetEatOffset(a): AlpoSprite 0x00520C30 -> (0, 0); Sprite_Bowl's
  getEatOffsetOf(sp, a) {
    const b = this.behOf(sp);
    return typeof b?.getEatOffset === 'function' ? b.getEatOffset(a) : [0, 0];
  }

  // Sprite_Bowl vslot 0x2F8 GetMedicated (only called on a Sprite_Bowl)
  getMedicatedOf(sp) {
    return this.behOf(sp).getMedicated(this.pet.run, sp);
  }

  // Sprite_Bowl vslot 0x2FC SetMedicated(bool) (only called on a Sprite_Bowl)
  setMedicatedOf(sp, on) {
    this.behOf(sp).setMedicated(this.pet.run, sp, on);
  }

  // StateEatDrinkFromBowl's SpriteDrinkable calls: its vslot 0(pet) DoDrink, then vslot 4() IsMoreToDrink
  // -> bool (the mugs: toybeh/_sprite_hotc.js). A DRINKABLE behaviour without them: an event, true.
  drinkableDrink(sp) {
    const b = this.behOf(sp);
    if (typeof b?.doDrink !== 'function') {
      this.ev('unported', 'SpriteDrinkable vslot 0 / 4', sp);
      return true;
    }
    b.doDrink(this.pet.run, sp, this.pet);
    return b.isMoreToDrink(this.pet.run, sp);
  }
}

export const OVERRIDES = ['meetFoodFinickinessRequirement'];

// g_CurrentArea vslot 0x6C GetHorizonAt(&pt) -> y (locomote's areaHorizonAt)
const areaHorizonY = (b, x, y) => b.areaHorizonAt(x, y);

// ------------------------------------------------------------------------------------------------
// Plans

// PlanHairball::Execute 0x004F9E30 (plan 0x26; byte table 0x004FA054, dword table 0x004FA038,
// steps 0..5). Status 0: status 1. 0.0 ResetLocomoteVariables0, crand(100), +0x3D64 = -0x40,
// +0x3D68 = 0x40, +0x3D74 = draw < 25; walk to (rand2(L + 100, R - 100), rand2(T + 100, B - 100))
// of the screen, **y drawn first**. 1.0 (+0x4C = 0) UAction 0x19A. 2.0 crand(100) < 10 -> step 4
// (return); else (+0x4C = 0) UAction 0x19B. 3.0 WaitAndWatchSprite3(sp1, 1, 0). 4.0 +0x4C = 0x14,
// UAction 0x194. 5.0 reward + success. The UActions: PlayUAction4(ua, 0, sp1, sp2, 1). Standard tail.
export function planHairball(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    const r = crand(b.rng, 100);
    b.f3D64 = -0x40;
    b.f3D68 = 0x40;
    b.f3D74 = r < 0x19 ? 1 : 0;
    const [L, T, R, B] = b.screen();
    const y = rand2(b, T + 0x64, B - 0x64);
    const x = rand2(b, L + 0x64, R - 0x64);
    b.locomoteToPoint2(x, y);
  } else if (s === 4) {
    pt.goto = 0;
    b.playUAction4(0x19A, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    if (crand(b.rng, 100) < 0xA) {
      b.gm.setupGoToStep(pt, 0x10);
      return;
    }
    pt.goto = 0;
    b.playUAction4(0x19B, 0, pt.sp1, pt.sp2, true);
  } else if (s === 12) {
    b.waitAndWatchSprite3(pt.sp1, 1, 0);
  } else if (s === 16) {
    pt.goto = 0x14;
    b.playUAction4(0x194, 0, pt.sp1, pt.sp2, true);
  } else if (s === 20) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanRollOnGround::Execute 0x00503060 (plan 0x4A, steps 0..2). Status 0: status 1. 0.0 the area's
// region 8 empty -> PlanFailure; else a rect of it (one draw), x = rand2(L, R) -> +0x70, y =
// rand2(T, B) -> +0x74 (x first), ResetLocomoteVariables0, LocomoteToPoint2(x, y). 1.0 (+0x4C = 0)
// PlayUAction4(0x1AA, 0, sp1, sp2, 1). 2.0 reward + success. Standard tail.
export function planRollOnGround(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    const r = b.pickAreaRegionRect(REGION_ROLL);
    if (r === null) {
      b.gm.planFailure();
      return;
    }
    pt.f70 = rand2(b, r[0], r[2]);
    pt.f74 = rand2(b, r[1], r[3]);
    b.resetLocomoteVariables0();
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 4) {
    pt.goto = 0;
    b.playUAction4(0x1AA, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanRunAround::Execute 0x00503290 (plan 0x4B; byte table 0x00503674, dword table 0x00503654,
// steps 0..3; a28 == 0x24: the run the Filter starts for a sprite with adj 2 == 0x24 (z)). Status
// 0: status 1.
// 0.0 z: the rect +0x4B88 = the screen, +0x4AF0 placed (vslot 0x38) at (L + (R - L) / 2, B + 1000),
// then L += 50, R -= 50, T = B - 50, B = B - 25; else a rect of the area's region 4 (empty ->
// PlanFailure; one draw). +0x70 = PickFrom2(L, R), SetupGoToStep(4) (return).
// 1.0 (+0x4C = 0) ResetLocomoteVariables0, +0x3D76 = 1, +0x3D60 = 2 x +0x3E08, +0x3D70 = 2; x = the
// other side (+0x70 == L ? R : L) -> +0x70, y = PickFrom2(T, B) -> +0x74, LocomoteToPoint2(x, y).
// 1.1 z: LookAtSprite1(+0x4AF0). 1.2 z: rand2(4, 7) > plan ticks/14 -> step 1, else a dog and
// crand(100) < 50 -> step 3, else on (tail: status 5); not z: ticks/14 >= 15 -> crand(100) < 50 ->
// step 1, else on; < 15 -> step 1. 2.0 reward + success. 3.0 PlayDogAction4(0x7D, 1, sp1, sp2).
// 3.2 -> step 2. Standard tail.
export function planRunAround(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  const gm = b.gm;
  if (s === 0) {
    if (pt.a28 === 0x24) {
      const [L, T, R, B] = b.screen();
      b.f4B88 = [L, T, R, B];
      b.f4AF0.place(cdiv(R - L, 2) + L, B + 0x3E8);
      b.f4B88 = [L + 0x32, B - 0x32, R - 0x32, B - 0x19];
    } else if (b.pickAreaRegionRect(REGION_RUN) === null) {
      gm.planFailure();
      return;
    }
    const r = b.f4B88;
    pt.f70 = pickFrom2(b, r[0], r[2]);
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 4) {
    pt.goto = 0;
    b.resetLocomoteVariables0();
    b.f3D76 = 1;
    b.f3D60 = b.f3E08 * 2;
    b.f3D70 = 2;
    const r = b.f4B88;
    pt.f70 = pt.f70 === r[0] ? r[2] : r[0];
    pt.f74 = pickFrom2(b, r[1], r[3]);
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 5) {
    if (pt.a28 === 0x24) b.lookAtSprite1(b.f4AF0);
  } else if (s === 6) {
    if (pt.a28 === 0x24) {
      if (pt.ticks14 < rand2(b, 4, 7)) {
        gm.setupGoToStep(pt, 4);
        return;
      }
      if (b.getAdjValue(1) === 1 && crand(b.rng, 100) < 0x32) {
        gm.setupGoToStep(pt, 0xC);
        return;
      }
    } else if (pt.ticks14 < 0xF || crand(b.rng, 100) < 0x32) {
      gm.setupGoToStep(pt, 4);
      return;
    }
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  } else if (s === 12) {
    b.playDogAction4Full(0x7D, 1, pt.sp1, pt.sp2);
  } else if (s === 14) {
    gm.setupGoToStep(pt, 8);
    return;
  }
  planTail(b, pt, before);
}

// PlanSleepOnSprite::Execute 0x005051A0 (plan 0x51; byte table 0x005055D4, dword table 0x005055A0,
// steps 0..6; sp1 the bed, a28 the sleep UAction, a2c == 1: no settling step, a30 == 1: start at
// step 3). Status 0: status 1; sp1 held by someone (GetSpriteHoldingSprite1, vslot 0x340) -> step
// 1 (return); a30 == 1 -> step 3 (return).
// 0.0 WaitAndWatchSprite3(sp1, 1, 0), EyesTired. 0.2 sp1 held: step ticks/14 > 10 -> PlanFailure,
// else step 0 (return). 1.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 10,
// LocomoteToSprite1(sp1). 2.0 (+0x4C = 0) +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL),
// ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x1B), +0x3C88 = own
// rotation, BounceDockToSprite2(sp1, -1). 2.3 -> step 1. 3.0 crand(100) < 50 and a2c == 0 -> step
// 4; sp1 a pet -> step 4; else (+0x4C = 0) UAction 0x1B9. 3.1 / 4.1 sp1 held -> step 6. 3.2 a2c ==
// 1 -> step 5 (else on). 4.0 (+0x4C = 0) UAction a28. 5.0 reward + success. 6.0 +0x3B8C = NULL,
// +0x3B90 = -1, ResetStack(2, 5), SupressNextAutoTransition, UAction 0x1FE. (UActions:
// PlayUAction4(ua, 0, sp1, sp2, 1).) Tail: phase 1: sp1 in a container -> PlanFailure; sp1 held
// and 4 <= step < 12 -> step 0 (return). Then phase 2 / 3 standard.
export function planSleepOnSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.getSpriteHoldingSprite1(sp1) != null) {
      gm.setupGoToStep(pt, 4);
      return;
    }
    if (pt.a30 === 1) {
      gm.setupGoToStep(pt, 0xC);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.waitAndWatchSprite3(sp1, 1, 0);
    b.eyesTired();
  } else if (s === 2) {
    if (b.getSpriteHoldingSprite1(sp1) != null) {
      if (pt.stepTicks14 > 0xA) {
        gm.planFailure();
        return;
      }
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D74 = crand(b.rng, 100) < 0xA ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 8) {
    pt.goto = 0;
    b.f3B8C = sp1;                                       // XTSmartPtr +0x3B80
    b.f3B90 = sp1 !== null ? 3 : -1;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                  // Fudger::SetFudgerNow 0x00443F50
    b.f3CB8 = b.mapFromUBall(0x1B);
    b.f3C88 = b.getSpriteRotation1(b.sprite);
    b.bounceDockToSprite2(sp1, -1);
  } else if (s === 11) {
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 12) {
    if ((crand(b.rng, 100) < 0x32 && pt.a2c === 0) || b.isThisAPet(sp1)) {
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    pt.goto = 0;
    b.playUAction4(0x1B9, 0, sp1, pt.sp2, true);
  } else if (s === 13 || s === 17) {
    if (b.getSpriteHoldingSprite1(sp1) != null) {
      gm.setupGoToStep(pt, 0x18);
      return;
    }
  } else if (s === 14) {
    if (pt.a2c === 1) {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 16) {
    pt.goto = 0;
    b.playUAction4(pt.a28, 0, sp1, pt.sp2, true);
  } else if (s === 20) {
    rewardAndSucceed(b);
    return;
  } else if (s === 24) {
    b.f3B8C = null;
    b.f3B90 = -1;
    b.resetStack(2, 5);
    b.vm.suppress = 1;                                   // vslot 0xBC SupressNextAutoTransition
    b.playUAction4(0x1FE, 0, sp1, pt.sp2, true);
  } else if (s === 26) {                                 // 0x00505542
    gm.setupGoToStep(pt, 0);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
    if (b.getSpriteHoldingSprite1(pt.sp1) != null && pt.step >= 4 && pt.step < 12) {
      gm.setupGoToStep(pt, 0);
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanSunYourself::Execute 0x00508EE0 (plan 0x60; byte table 0x00509104, dword table 0x005090F0,
// steps 0..3). Status 0: status 1. 0.0 the area's region 7 (sunny spots) empty -> PlanFailure;
// else a rect of it (one draw), x = rand2(L, R) -> +0x70, y = rand2(T, B) -> +0x74 (x first),
// ResetLocomoteVariables0, +0x3D64 = -0x40, +0x3D68 = 0x40, LocomoteToPoint2. 1.0 (+0x4C = 0)
// PlayUAction4(1, 0, sp1, sp2, 1). 2.0 (+0x4C = 0) PlayUAction4(0x1A8, 0, sp1, sp2, 1). 3.0 reward
// + success. Standard tail.
export function planSunYourself(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    const r = b.pickAreaRegionRect(REGION_SUN);
    if (r === null) {
      b.gm.planFailure();
      return;
    }
    pt.f70 = rand2(b, r[0], r[2]);
    pt.f74 = rand2(b, r[1], r[3]);
    b.resetLocomoteVariables0();
    b.f3D64 = -0x40;
    b.f3D68 = 0x40;
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 4) {
    pt.goto = 0;
    b.playUAction4(1, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    pt.goto = 0;
    b.playUAction4(0x1A8, 0, pt.sp1, pt.sp2, true);
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanWatchClouds::Execute 0x0050AA60 (plan 0x6D, steps 0..2). Status 0: status 1. 0.0 the area's
// region 6 (sky) empty -> PlanFailure (its count only: no rect is picked); ResetLocomoteVariables0,
// +0x3D64 = 100, +0x3D68 = -100, x = rand2(-200, 200) + L + (R - L) / 2 -> +0x70, y = the area's
// GetHorizonAt(&(+0x70, +0x74)) + 0x1E -> +0x74, LocomoteToPoint2. 1.0 (+0x4C = 0) LookForward,
// PlayUAction4(0x1A9, 0, sp1, sp2, 1). 2.0 reward + success. Standard tail.
export function planWatchClouds(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    if (b.getAdjRegion(REGION_SKY).length <= 0) {
      b.gm.planFailure();
      return;
    }
    b.resetLocomoteVariables0();
    b.f3D64 = 0x64;
    b.f3D68 = -0x64;
    const d = rand2(b, -0xC8, 0xC8);
    const [L, , R] = b.screen();
    pt.f70 = d + cdiv(R - L, 2) + L;
    pt.f74 = areaHorizonY(b, pt.f70, pt.f74) + 0x1E;
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 4) {
    pt.goto = 0;
    b.lookForward();
    b.playUAction4(0x1A9, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanEatCapturedSprite::Execute 0x004F6570 (plan 0x18; sp1 the food, if-chain, steps 0..2).
// Status 0: status 1; already holding at the mouth (+0x3310 == MapFromUBall(3)) -> step 1
// (return). 0.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 1). 1.0
// VeterinaryHistory::Record('TREA', GetPetBiorhythm2(self, 2), 0x3C), EatCapturedSprite0 (state
// 0x24). 2.0 reward + success. Standard tail. No draws of its own.
export function planEatCapturedSprite(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.f3310 === b.mapFromUBall(3)) {
      b.gm.setupGoToStep(pt, 4);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetPickUpVariables0();
    b.pickUpSprite4(pt.sp1, 0x5A, null, 1);
  } else if (s === 4) {
    b.vetRecord('TREA', b.getPetBiorhythm2(2), 0x3C);
    b.eatCapturedSprite0();
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanEatDrinkFromBowl::Execute 0x004F6700 (plan 0x19; sp1 the bowl / food; byte table 0x004F6CBC,
// dword table 0x004F6C80, steps 0..18). Status 0: status 1, byte +0x6C = 0.
//  0.0 AmIAttachedToSprite1(sp1) -> DetachSprites(-1, 0x29A); ResetLocomoteVariables0, crand(100),
//      +0x3DA8 = 1, +0x3D6C = 0x40, +0x3D74 = draw < 10, +0x3D78 = +0x6C, LocomoteToSprite1(sp1).
//  1.0 DetachSprites(-1, 0x29A), (+0x4C = 0) ResetDockingVariables0, +0x3C74 = 0x49, +0x3CB8 =
//      MapFromUBall(10), LookForward, EyeTrackSprite1(sp1), r = own GetSpriteRotation1; sp1 adj 7 ==
//      6: +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL); else +0x3C88 = 0x32 (0x40 < r < 0x80) / -0x32
//      (-0x80 < r < -0x40) / r, +0x3B8C = sp1, +0x3B90 = 1; (+0x3C8C, +0x3C90) =
//      sp1->GetEatOffset(+0x3C88, r when it is -999) (vslot 0x25C); BounceDockToSprite2(sp1, -1).
//      1.1 plan ticks/14 > 30 -> PlanFailure. 1.3 +0x6C = 1, step 0.
//  2.0 (+0x4C = 0) EatDrinkFromBowl1(sp1) (state 0x25), Record('BFED', GetPetBiorhythm2(self, 2),
//      0x3C). 2.2 crand(100) < MapTraitToRange(0, 25, 90) -> step 18.
//  3.0 +0x4C = 0x48, PlayUAction4(GetPetBiorhythm2(self, 1) <= 95 ? 0x19E : 0x200, 1, sp1, the
//      cursor, 1). 3.2 step 18.
//  9.0 ResetLocomoteVariables0, +0x3D6C = 0x20, LocomoteToSprite1(sp1). 9.1 nobody holds sp1
//      (GetSpriteHoldingSprite1) -> ResetStack(0, 5), step 0.
//  10.0 +0x4C = 0x24, PlayUAction4(0x210, 0, sp1, its holder, 1). 10.1 IsLocomotionTargetReached
//      (sp1) != 1 -> step 9; else as 9.1. 10.2 step ticks/14 > 10 -> PlanFailure, else step 10.
//  18.0 reward + success.
// Tail: phase 1: sp1 in a container, not rooted and step != 3 -> PlanFailure; sp1 held by another
// (not this pet) and step < 3 -> step 9. Phases 2 / 3 standard.
export function planEatDrinkFromBowl(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = 0;
  }
  const s = pt.step;
  if (s === 0) {
    if (b.amIAttachedToSprite1(sp1)) b.detachSprites(-1, 0x29A);
    b.resetLocomoteVariables0();
    const r = crand(b.rng, 100);
    b.f3DA8 = 1;
    b.f3D6C = 0x40;
    b.f3D74 = r < 0xA ? 1 : 0;
    b.f3D78 = pt.f6C;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    b.detachSprites(-1, 0x29A);
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3C74 = 0x49;
    b.f3CB8 = b.mapFromUBall(0xA);
    b.lookForward();
    b.eyeTrackSprite1(sp1);
    const r = b.getSpriteRotation1(b.sprite);
    if (b.getAdjValueOf(sp1, 7) === 6) {
      b.f3B8C = sp1;                                   // XTSmartPtr +0x3B80
      b.f3B90 = sp1 !== null ? 3 : -1;
    } else {
      if (0x40 < r && r < 0x80) b.f3C88 = 0x32;
      else if (-0x80 < r && r < -0x40) b.f3C88 = -0x32;
      else b.f3C88 = r;
      b.f3B8C = sp1;
      b.f3B90 = sp1 !== null ? 1 : -1;
    }
    const a = b.f3C88 === NO_ROT ? r : b.f3C88;
    [b.f3C8C, b.f3C90] = b.getEatOffsetOf(sp1, a);
    b.bounceDockToSprite2(sp1, -1);
  } else if (s === 5) {
    if (pt.ticks14 > 0x1E) {
      gm.planFailure();
      return;
    }
  } else if (s === 7) {
    pt.f6C = 1;
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8) {
    pt.goto = 0;
    b.eatDrinkFromBowl1(sp1);
    b.vetRecord('BFED', b.getPetBiorhythm2(2), 0x3C);
  } else if (s === 10) {
    const t = b.mapTraitToRange(0, 0x19, 0x5A);
    if (crand(b.rng, 100) < t) {
      gm.setupGoToStep(pt, 0x48);
      return;
    }
  } else if (s === 12) {
    pt.goto = 0x48;
    const ua = b.getPetBiorhythm2(1) <= 0x5F ? 0x19E : 0x200;
    b.playUAction4(ua, 1, sp1, CURSOR, true);
  } else if (s === 14) {
    gm.setupGoToStep(pt, 0x48);
    return;
  } else if (s === 36) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 40) {
    pt.goto = 0x24;
    b.playUAction4(0x210, 0, sp1, b.getSpriteHoldingSprite1(sp1), true);
  } else if (s === 42) {
    if (pt.stepTicks14 > 0xA) {
      gm.planFailure();
      return;
    }
    gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 72) {
    rewardAndSucceed(b);
    return;
  }
  if (s === 37 || s === 41) {
    if (s === 41 && +b.isLocomotionTargetReached(sp1) !== 1) {       // a bool compared with 1
      gm.setupGoToStep(pt, 0x24);
      return;
    }
    if (b.getSpriteHoldingSprite1(sp1) == null) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0);
      return;
    }
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(sp1) && !rooted(sp1) && cDiv(pt.step, 4) + 1 !== 4) {
      gm.planFailure();
      return;
    }
    const h = b.getSpriteHoldingSprite1(sp1);
    if (h != null && h !== b.sprite && pt.step < 0xC) {
      gm.setupGoToStep(pt, 0x24);
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanSnubSprite::Execute 0x005069F0 (plan 0x57; sp1 the food snubbed; byte table 0x00506DA0, dword
// table 0x00506D78, steps 0..5). Status 0: status 1.
//  0.0 EyesMean, ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2,
//      LocomoteToSprite1(sp1).
//  1.0 PlayUAction4(0x130, 0, sp1, sp2, 1), SetHeadTracking(1, sp1, 1, 0x9C4, 0). 1.2 (*).
//  2.0 PlayUAction4(0x132, 0, sp1, sp2, 1), SetHeadTracking(1, sp1, 1, 0x9C4, 0). 2.2 (*);
//      crand(100) < 50 -> step 4.
//  3.0 ResetLocomoteVariables0, (+0x70, +0x74) = TargetACornerToAvoidSprite(sp1) (vslot 0x52C),
//      +0x3D76 = 1, +0x3D84 = 7, +0x3DE8 (XTSmartPtr +0x3DDC) = sp1, LocomoteToPoint2(+0x70,
//      +0x74). 3.2 (*); the corner now differs from (+0x70, +0x74) -> step 3.
//  4.0 reward + success. 5.0 PushEvent(0x15, sp1, g_EmptySprite), reward + success.
// (*) the active goal is Eat (0x18) and MeetFoodFinickinessRequirement(sp1) -> step 5.
// Tail: phase 1: sp1 in a container and not rooted -> PlanFailure; phases 2 / 3 standard.
// Draws: 2.2's crand(100) only (when the (*) test fails).
export function planSnubSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  const changedMind = () => gm.activeGoalToken().goal === GOAL_EAT && b.meetFoodFinickinessRequirement(sp1);
  if (s === 0) {
    b.eyesMean();
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D60 = cdiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4 || s === 8) {
    b.playUAction4(s === 4 ? 0x130 : 0x132, 0, sp1, pt.sp2, true);
    b.setHeadTracking(1, sp1, 1, 0x9C4, 0);
  } else if (s === 6 || s === 10 || s === 14) {
    if (changedMind()) {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
    if (s === 10 && crand(b.rng, 100) < 0x32) {
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    if (s === 14) {
      const c = b.targetACornerToAvoidSprite(sp1);
      if (c[0] !== pt.f70 || c[1] !== pt.f74) {
        gm.setupGoToStep(pt, 0xC);
        return;
      }
    }
  } else if (s === 12) {
    b.resetLocomoteVariables0();
    [pt.f70, pt.f74] = b.targetACornerToAvoidSprite(sp1);
    b.f3D76 = 1;
    b.f3D84 = 7;
    b.f3DE8 = sp1;                                       // XTSmartPtr +0x3DDC
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 16 || s === 20) {
    if (s === 20) b.pushEvent(0x15, sp1, null);
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(sp1) && !rooted(sp1)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// ------------------------------------------------------------------------------------------------
// States

// StateEatCapturedSprite::Execute 0x00499C40 (state 0x24). Enter: byte +0x4B7C = 0,
// PushUAction(0x9F). Exit: StopAnySocialDiversion (and return). Tick: PopScript (popped -> return);
// cue 2 and +0x3310 != MapFromUBall(3) -> AttachSprite(+0x4B20, MapFromUBall(3), 0, -1, 0, 1, 0).
// +0x4B7C or +0x330C: cue 0 -> +0x4B7C = 1, IngestSprite(+0x330C), +0x3EA4 = 1, step status 3;
// else script end -> 4. Neither -> step status 4. Draws: IngestSprite's.
export function stateEatCapturedSprite(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.pushUAction(0x9F);
  }
  if (exit) {
    b.stopAnySocialDiversion();
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(2) && b.f3310 !== b.mapFromUBall(3)) b.attachSprite(b.f4B20, b.mapFromUBall(3), 0, -1, null, 1, 0);
  if (b.f4B7C || b.vmSprite330C() != null) {
    if (b.cued(0)) {
      b.f4B7C = 1;
      b.ingestSprite(b.vmSprite330C());
      b.f3EA4 = 1;
      b.setPlanStepStatus(3);
      return;
    }
    if (r & 1) b.setPlanStepStatus(4);
    return;
  }
  b.setPlanStepStatus(4);
}

// StateEatDrinkFromBowl::Execute 0x00499E40 (state 0x25; +0x4B20 the bowl).
// Enter: +0x4B34 = 0x19D (drink) for a SpriteDrinkable (RTTI 0x006244C8) or adj 7 == 0xE (water),
// else 0x19C (eat); PushUAction(+0x4B34); +0x4B78 = 0; |own rotation| <= 0x40 and adj 7 != 6 ->
// AttachSprite(+0x4B20, MapFromUBall(3), 0, -1, 0, 0, 1) (held stacked, not at the mouth); +0x4B80
// = GetSpriteLocation1(+0x4B20).
// Exit: GetPetBiorhythm2(self, 4) > 10 -> byte +0x3ED8 = 1 (HandleCatnipped next tick);
// DetachSprites(-1, 0x29A); return.
// Tick: PopScript (popped -> return). Cue 4: LookForward, EyeTrackSprite1(+0x4B20). Cue 0x11: adj 2
// == 5, a Sprite_Bowl (RTTI 0x006244A8) and GetMedicated -> SetMedicated(0), Record('MSCK',
// GetPetBiorhythm2(self, 3), 0x3C), SetPetBiorhythm3(self, 3, 0); then eating: crand(100) < 75 or
// adj 7 == 6 -> PetJustAteSomething; sp->Eat() (vslot 0x258); GetEatenSize <= GetFullyEatenSize ->
// ResetStack(0, 5); drinking: a SpriteDrinkable -> its vslot 0(pet), vslot 4() false ->
// ResetStack(0, 5); byte +0x3E39 = 0.
// Then: the bowl moved (GetSpriteLocation1 != +0x4B80) by >= 3 in x or y -> step status 4
// (return), else +0x4B80 = it; the chin (own GetBallPoint(MapFromUBall(3)).y) at or below the
// bowl's GetSpriteDrawRect1 bottom -> DebugLog "chin diff %d", step status 4 (return).
// Script end: ++(+0x4B78); drinking and > 3 and crand(100) < 10 -> step status 3; eating:
// GetPetBiorhythm2(self, 1) == 100 (inlined XBrain 1) -> crand(100) < MapTraitToRange(0, 0, 100) ->
// 3; else GetEatenSize <= GetFullyEatenSize -> 3. Otherwise PushUAction(+0x4B34) again, PopScript
// and (not popped) cue 4 -> LookForward, EyeTrackSprite1.
export function stateEatDrinkFromBowl(b, enter, exit) {
  if (enter) {
    const sp = b.f4B20;
    if (b.isSpriteDrinkable(sp) || b.getAdjValueOf(sp, 7) === 0xE) b.f4B34 = UA_DRINK;
    else b.f4B34 = UA_EAT;
    b.pushUAction(b.f4B34);
    b.f4B78 = 0;
    if (Math.abs(b.getSpriteRotation1(b.sprite)) <= 0x40 && b.getAdjValueOf(b.f4B20, 7) !== 6) {
      b.attachSprite(b.f4B20, b.mapFromUBall(3), 0, -1, null, 0, 1);
    }
    b.f4B80 = [...b.getSpriteLocation1(b.f4B20)];
  }
  if (exit) {
    if (b.getPetBiorhythm2(4) > 0xA) b.f3ED8 = 1;
    b.detachSprites(-1, 0x29A);
    return;
  }
  let [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(4)) {
    b.lookForward();
    b.eyeTrackSprite1(b.f4B20, true);
  }
  if (b.cued(0x11)) {
    const sp = b.f4B20;
    if (b.getAdjValueOf(sp, 2) === 5 && b.isSpriteBowl(sp) && b.getMedicatedOf(sp)) {
      b.setMedicatedOf(sp, 0);
      b.vetRecord('MSCK', b.getPetBiorhythm2(3), 0x3C);
      b.setPetBiorhythm3(3, 0);
    }
    if (b.f4B34 !== UA_DRINK) {
      if (crand(b.rng, 100) < 0x4B || b.getAdjValueOf(b.f4B20, 7) === 6) b.petJustAteSomething(b.f4B20);
      b.spriteEat(b.f4B20);
      const full = b.getFullyEatenSizeOf(b.f4B20);
      if (b.getEatenSizeOf(b.f4B20) <= full) b.resetStack(0, 5);
    } else {
      if (b.isSpriteDrinkable(sp) && !b.drinkableDrink(sp)) b.resetStack(0, 5);
      b.f3E39 = 0;
    }
  }
  const [x, y] = b.getSpriteLocation1(b.f4B20);
  if (x !== b.f4B80[0] || y !== b.f4B80[1]) {
    if (Math.abs(b.f4B80[0] - x) >= 3 || Math.abs(b.f4B80[1] - y) >= 3) {
      b.setPlanStepStatus(4);
      return;
    }
    b.f4B80 = [x, y];
  }
  const chin = b.getBallPoint(b.sprite, b.mapFromUBall(3))[1];
  const d = chin - b.getSpriteDrawRect1(b.f4B20)[3];
  if (d >= 0) {
    b.ev('log', `chin diff ${Math.trunc(d)}`);           // DebugLog_stub 0x00411440 (level 0x20)
    b.setPlanStepStatus(4);
    return;
  }
  if (!(r & 1)) return;
  b.f4B78 += 1;
  if (b.f4B34 === UA_DRINK && b.f4B78 > 3 && crand(b.rng, 100) < 0xA) {
    b.setPlanStepStatus(3);
    return;
  }
  if (b.f4B34 === UA_EAT) {
    if (b.getPetBiorhythm2(1) === 0x64) {
      const t = b.mapTraitToRange(0, 0, 0x64);
      if (crand(b.rng, 100) < t) {
        b.setPlanStepStatus(3);
        return;
      }
    } else {
      const full = b.getFullyEatenSizeOf(b.f4B20);
      if (b.getEatenSizeOf(b.f4B20) <= full) {
        b.setPlanStepStatus(3);
        return;
      }
    }
  }
  b.pushUAction(b.f4B34);
  [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(4)) {
    b.lookForward();
    b.eyeTrackSprite1(b.f4B20, true);
  }
}

export const STATES = { [ST_EAT_CAPTURED_SPRITE]: stateEatCapturedSprite,
  [ST_EAT_DRINK_FROM_BOWL]: stateEatDrinkFromBowl };
export const PLANS = { [PLAN_HAIRBALL]: planHairball, [PLAN_ROLL_ON_GROUND]: planRollOnGround,
  [PLAN_RUN_AROUND]: planRunAround, [PLAN_SLEEP_ON_SPRITE]: planSleepOnSprite,
  [PLAN_SUN_YOURSELF]: planSunYourself, [PLAN_WATCH_CLOUDS]: planWatchClouds,
  [PLAN_EAT_CAPTURED_SPRITE]: planEatCapturedSprite,
  [PLAN_EAT_DRINK_FROM_BOWL]: planEatDrinkFromBowl, [PLAN_SNUB_SPRITE]: planSnubSprite };

// ------------------------------------------------------------------------------------------------
// Goals

// `GetActiveGoal()->status = 0` (GoalManager vslot 0xC) + UpdateGoals (vslot 0x14)
export function restartGoal(b) {
  b.gm.activeGoalToken().status = 0;
  b.gm.updateGoals();
}

// GoalSleep::Execute 0x004E8E50 (sp1 the bed or g_EmptySprite, a28 == 1: very tired; mode +0x3C,
// dword table 0x004E9494): **+0x139 = 0**.
// Status 0: +0x138 = 1; holding a mouse (GetWhatThisSpriteIsHolding1 + IsThisAMouse) ->
// DetachSprites(-1, 0x29A). sp1 not g_EmptySprite, hosted by the area itself and mode < 3 -> plan
// 0x51 SleepOnSprite, mode 2 (bed); else plan 0x36 Metascript, plan a2c = a30 = 0; goal a2c == 1
// and mode 1 -> mode 2; not carrying (+0x4904 == -1), not GetIsDependent and mode < 1 -> mode 1.
// Mode 0: plan 0x23 GoToSprite, plan sp1 = goal sp1, plan sp2 = the pet whose token is +0x4904
// (else +0x4906), a28 = 1, a30 = 1, a2c = +0x3E08 / 2. 1: a28 = 0x1BA. 2: a30 = goal a30, a28 =
// (goal a28 == 1 ? 0x1C1 : 0x1BE) on a bed, (0x1C0 : 0x1BD) else. 3: a28 = 0x1C7.
// Status 3: mode 0 -> 1, restart; 1 -> crand(100) < (dog 60 / cat 90) -> mode 2, restart; 3 -> 5;
// 2: GetTraitValue2(self, 1) >= 70 and crand(100) < 30 and a dog -> AddGoal(SleepWalk 0x59, this
// priority, empty, empty) and return; else bio0 = GetPetBiorhythm2(self, 0), m =
// MapTraitToRange(0, 90, 50) (a28 == 1) / (0, 75, 40): (bio0 < m and crand(100) < 50) or bio0 > 90
// -> mode 3; restart. Status 4 -> 5.
export function goalSleepExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    const held = b.getWhatThisSpriteIsHolding1(b.sprite);
    if (b.isThisAMouse(held)) b.detachSprites(-1, 0x29A);
    const bed = g.sp1 !== null && b.isSpriteDirectlyInArea(g.sp1) && g.f3C < 3;
    const pt = g.pt;
    if (bed) {
      pt.plan = PLAN_SLEEP_ON_SPRITE;
      g.f3C = 2;
    } else {
      pt.plan = PLAN_METASCRIPT;
      pt.a2c = 0;
      pt.a30 = 0;
      if (g.a2c === 1 && g.f3C === 1) g.f3C = 2;
      if (b.f4904 === -1 && !b.getIsDependent() && g.f3C < 1) g.f3C = 1;
    }
    const m = g.f3C;
    if (m === 0) {
      pt.plan = PLAN_GO_TO_SPRITE;
      pt.sp1 = g.p1;
      // the g_PetSpriteList scans by token (+0x3698)
      if (b.f4904 !== -1) pt.sp2 = nullIfNone(b.findPetByDependentId(b.f4904));
      else pt.sp2 = nullIfNone(b.findPetByDependentId(b.f4906 ?? -1));
      pt.a28 = 1;
      pt.a30 = 1;
      pt.a2c = cdiv(b.f3E08, 2);
    } else if (m === 1) {
      pt.a28 = 0x1BA;
    } else if (m === 2) {
      pt.a30 = g.a30;
      if (bed) pt.a28 = g.a28 === 1 ? 0x1C1 : 0x1BE;
      else pt.a28 = g.a28 === 1 ? 0x1C0 : 0x1BD;
    } else if (m === 3) {
      pt.a28 = 0x1C7;
    }
    return;
  }
  if (g.status === 3) {
    const m = g.f3C;
    if (m === 0) {
      g.f3C = 1;
    } else if (m === 1) {
      const dog = b.getAdjValue(1) === 1;
      if (crand(b.rng, 100) < (dog ? 0x3C : 0x5A)) g.f3C = 2;
    } else if (m === 3) {
      g.status = 5;
      return;
    } else {
      if (b.getTraitValue2(b.sprite, 1) >= 0x46 && crand(b.rng, 100) < 0x1E && b.getAdjValue(1) === 1) {
        b.gm.addGoal(new GoalToken(GOAL_SLEEP_WALK, g.priority, null, null, -1, -1, -1));
        return;
      }
      const bio = b.getPetBiorhythm2(0);
      const t = g.a28 === 1 ? b.mapTraitToRange(0, 0x5A, 0x32) : b.mapTraitToRange(0, 0x4B, 0x28);
      if ((bio < t && crand(b.rng, 100) < 0x32) || bio > 0x5A) g.f3C = 3;
    }
    restartGoal(b);
    return;
  }
  if (g.status === 4) g.status = 5;
}

// GoalHairball::Execute 0x004DDEE0: **+0x139 = 0**. Status 0: DetachSprites(-1, 0x29A), plan 0x26
// Hairball (+0x138 not set). Status 3 / 4 -> 5. No draws.
export function goalHairballExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    b.detachSprites(-1, 0x29A);
    g.pt.plan = PLAN_HAIRBALL;
    return;
  }
  status34Done(g);
}

// The four region goals' Execute: +0x139 = 1; status 0: +0x138 = 1, the plan; status 3 / 4 -> 5
function simpleExecute(plan) {
  return (b, g) => {
    g.f139 = 1;
    if (g.status === 0) {
      g.f138 = 1;
      g.pt.plan = plan;
      return;
    }
    status34Done(g);
  };
}

// GoalRollOnGround::Execute 0x004E6720: +0x139 = 1; status 0: +0x138 = 1, plan 0x4A; status 3 / 4
// -> 5. No draws.
export function goalRollOnGroundExecute(b, g) { simpleExecute(PLAN_ROLL_ON_GROUND)(b, g); }

// GoalRunAround::Execute 0x004E6C50: +0x139 = 1; status 0: +0x138 = 1, plan 0x4B (the plan's a28 is
// the goal's only through AddGoal's copy: the Filter's 0x24); status 3 / 4 -> 5.
export function goalRunAroundExecute(b, g) { simpleExecute(PLAN_RUN_AROUND)(b, g); }

// GoalSunYourself::Execute 0x004EC1B0: +0x139 = 1; status 0: +0x138 = 1, plan 0x60; status 3 / 4 -> 5.
export function goalSunYourselfExecute(b, g) { simpleExecute(PLAN_SUN_YOURSELF)(b, g); }

// GoalWatchClouds::Execute 0x004EE880: +0x139 = 1; status 0: +0x138 = 1, plan 0x6D; status 3 / 4 -> 5.
export function goalWatchCloudsExecute(b, g) { simpleExecute(PLAN_WATCH_CLOUDS)(b, g); }

// GoalEat::Execute 0x004DA270 (sp1 the food; mode +0x3C, dword table 0x004DA538): +0x139 = 1.
// Status 0: ++(+0x134) > 3 -> +0x138 = 1, plan 0x36 Metascript with a28 = 0x1F3, a2c = 1, a30 = 0
// (give up; return). sp1 NULL / g_EmptySprite -> 5; in a strong container (vslot 0x360) and not
// rooted (sp1 vslot 0x264) -> 5. Mode: in a container (vslot 0x35C) and not rooted -> 0; not
// MeetFoodFinickinessRequirement (vslot 0x4C0) -> 4; GetIsEatableSizeObject (vslot 0x8FC) -> 3;
// held at the mouth (+0x330C == sp1) -> 2; else 1.
//  0 -> plan 0x61 SwatSprite.
//  1 -> ResetStack(1, 5); CanISnagHang (true), sp1 held by the cursor (vslot 0x334) and
//       g_ShlGlobals+0x30 -> plan 0x54 SnagHangFromSprite; else a cat (adj 1 == 0) plan 0x5D
//       StalkAttackSprite, any other species plan 0x41 PickUpSprite; a28 = 0, a2c = 1.
//  2 -> plan 0x18 EatCapturedSprite. 3 -> plan 0x19 EatDrinkFromBowl.
//  4 -> +0x138 = 1; ftol(difftime(time(NULL), +0x4920)) < 30 -> plan 0x61 SwatSprite, else plan
//       0x57 SnubSprite (+0x4920: PlanSnubSpriteFinicky 0x00506E00 writes time(); PORT null =
//       never, i.e. the ctor's 0).
// Status 3: plan 0x41 -> 5; mode >= 2 -> 5; +0x134 > 3 and crand(100) < 50 -> 5 (the only draw,
// 0x004DA321); else +0x134 = 0, the active goal's status 0 + UpdateGoals. Status 4: sp1 held by the
// cursor and GetCurrentGoalOf(0x67 TrainTricks, sp1, NULL, 0) (vslot 8) -> 5; else the active
// goal's status 0 + UpdateGoals.
export function goalEatExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f134 += 1;
    if (g.f134 > 3) {
      g.f138 = 1;
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = 0x1F3;
      g.pt.a2c = 1;
      g.pt.a30 = 0;
      return;
    }
    const sp = g.sp1;
    if (sp == null) {
      g.status = 5;
      return;
    }
    if (b.isSpriteInStrongContainer1(sp) && !rooted(sp)) {
      g.status = 5;
      return;
    }
    if (b.isSpriteInContainer1(sp) && !rooted(sp)) g.f3C = 0;
    else if (!b.meetFoodFinickinessRequirement(sp)) g.f3C = 4;
    else if (b.getIsEatableSizeObject(sp)) g.f3C = 3;
    else if (b.vmSprite330C() === sp) g.f3C = 2;
    else g.f3C = 1;
    const m = g.f3C;
    const pt = g.pt;
    if (m === 0) {
      pt.plan = PLAN_SWAT_SPRITE;
    } else if (m === 1) {
      b.resetStack(1, 5);
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(sp) && b.vm.env.shl30) pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else pt.plan = b.getAdjValue(1) !== 0 ? PLAN_PICK_UP_SPRITE : PLAN_STALK_ATTACK_SPRITE;
      pt.a28 = 0;
      pt.a2c = 1;
    } else if (m === 2) {
      pt.plan = PLAN_EAT_CAPTURED_SPRITE;
    } else if (m === 3) {
      pt.plan = PLAN_EAT_DRINK_FROM_BOWL;
    } else if (m === 4) {
      g.f138 = 1;
      const t = b.f4920 ?? SNUB_NEVER;
      if (t !== SNUB_NEVER && Math.trunc(b.timeNow() - t) < 0x1E) pt.plan = PLAN_SWAT_SPRITE;
      else pt.plan = PLAN_SNUB_SPRITE;
    }
    return;
  }
  if (g.status === 3) {
    if (g.pt.plan === PLAN_PICK_UP_SPRITE || g.f3C >= 2) {
      g.status = 5;
      return;
    }
    if (g.f134 > 3 && crand(b.rng, 100) < 0x32) {
      g.status = 5;
      return;
    }
    g.f134 = 0;
    restartGoal(b);
    return;
  }
  if (g.status === 4) {
    if (b.isSpriteBeingHeldByCursor1(g.sp1) && b.gm.getCurrentGoalOf(GOAL_TRAIN_TRICKS, g.sp1, null, 0) != null) {
      g.status = 5;
      return;
    }
    restartGoal(b);
  }
}

export const GOAL_EXECUTES = { [GOAL_EAT]: goalEatExecute,
  [GOAL_SLEEP]: goalSleepExecute, [GOAL_HAIRBALL]: goalHairballExecute,
  [GOAL_ROLL_ON_GROUND]: goalRollOnGroundExecute, [GOAL_RUN_AROUND]: goalRunAroundExecute,
  [GOAL_SUN_YOURSELF]: goalSunYourselfExecute, [GOAL_WATCH_CLOUDS]: goalWatchCloudsExecute };

// ------------------------------------------------------------------------------------------------
// merge_into(petbrain), less its first step (goalexec.merge_into: petbrain.js
// runs installGoalExec itself): the mixin fills what Brain lacks, the OVERRIDES replace Brain's
// stand-ins (goalfilters' meetFoodFinickinessRequirement); the registries are merged. Call after
// installGoalExec and before any Brain is started.
export function installGoalSolo(cls, registries = {}) {
  const proto = cls.prototype;
  const src = GoalSoloMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}

// ------------------------------------------------------------------------------------------------
// The self-test's goal setups, for test
// harnesses. Sprite names go through goalexec.js's selftestSprite. The area regions are the
// running scene's (petbrain.js getAdjRegion).

// name -> [goal, sp1, sp2, lnz, scene, [a28, a2c, a30] as the Filter gives them, traits whose
// MapTraitToRange is forced to 100]
export const SOLO_GOALS = {
  'sleep': [GOAL_SLEEP, null, null, CALICO, 'Family_Room', [0, -1, -1], []],
  'sleep-tired': [GOAL_SLEEP, null, null, CALICO, 'Family_Room', [1, -1, -1], []],
  'sleep-dog': [GOAL_SLEEP, null, null, BULLDOG, 'Family_Room', [0, -1, -1], []],
  'sleep-pillow': [GOAL_SLEEP, 'toy:Blue Tasselled Pillow@600,560', null, CALICO, 'Family_Room', [0, -1, -1], []],
  'hairball': [GOAL_HAIRBALL, null, null, CALICO, 'Family_Room', [-1, -1, -1], []],
  'roll': [GOAL_ROLL_ON_GROUND, null, null, BULLDOG, 'Beach', [-1, -1, -1], []],
  'runaround': [GOAL_RUN_AROUND, null, null, CALICO, 'Beach', [-1, -1, -1], []],
  // the Filter's z run (a28 = 0x24) never reaches the plan: UpdateGoals' PlanToken::Initialize
  // sets the plan's a28 to -1 and GoalRunAround::Execute does not copy it
  'runaround-z': [GOAL_RUN_AROUND, null, null, BULLDOG, 'Beach', [0x24, -1, -1], []],
  'sun': [GOAL_SUN_YOURSELF, null, null, CALICO, 'Beach', [-1, -1, -1], []],
  'clouds': [GOAL_WATCH_CLOUDS, null, null, CALICO, 'Beach', [-1, -1, -1], []],
  // Eat (the Filter's sp1, sp2 g_EmptySprite, args -1) on the Kitchen's bowls (product 2: all four)
  'eat': [GOAL_EAT, 'toy:Green Cat Food Bowl', null, CALICO, 'Kitchen', [-1, -1, -1], []],
  'eat-dog': [GOAL_EAT, 'toy:Gray Dog Food Bowl', null, BULLDOG, 'Kitchen', [-1, -1, -1], []],
  'drink': [GOAL_EAT, 'toy:Brown Water Bowl', null, CALICO, 'Kitchen', [-1, -1, -1], []],
  'drink-dog': [GOAL_EAT, 'toy:White Water Bowl', null, BULLDOG, 'Kitchen', [-1, -1, -1], []],
};
// test-only scene additions made before the pet: (run). The toys they make must be loaded first
// (SceneRun.loadToy; SOLO_PREP_TOYS lists them).
export const SOLO_PREP = {
  'sleep-pillow': (run) => run.makeToy('Blue Tasselled Pillow', [600, 560]),
};
export const SOLO_PREP_TOYS = { 'sleep-pillow': ['Blue Tasselled Pillow'] };
// a longer run for the variants whose sleep lasts (else 2500 ticks)
// (sleep-pillow seed 1: the bed's sleep script and the wake script 0x1C7 run ~1300 ticks each,
// SCP loops with rand counts; it ends at t2911)
export const SOLO_TICKS = { sleep: 4000, 'sleep-tired': 6000, 'sleep-dog': 4000, 'sleep-pillow': 4000 };
// clouds: since the walks steer (790fb33) seeds 1..4 all arrive (they used to circle); seed 4 kept.
// runaround-z (a Bulldog): its z branch is dead from the goal; seeds 1..4 end.
export const SOLO_DEFAULT_SEEDS = { 'clouds': [4] };
export const SOLO_NOT_DEFAULT = ['runaround-z'];
