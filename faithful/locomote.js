// Walking: The pet's
// locomotion states, the plan primitives that start them and GoToSprite, from the disassembly of
// `Petz 4.exe`:
//
//   states  3 StateLocomote::Execute 0x004C2210, 4 StatePerformLocomote::Execute 0x004C26A0,
//           6 StateSpinOnAFoot::Execute 0x004C4E00, 7 StateTripAndSkid::Execute 0x004C4F70,
//           8 StateWaitBelowHorizon::Execute 0x004C5100
//   plan    35 PlanGoToSprite::Execute 0x004F9560
//   goal    35 GoalGoToSprite (Filter 0x004DC390 stub, Execute 0x004DC3A0)
//   plan primitives  LocomoteToPoint2 0x0048F040 (vslot 0x6A0), LocomoteToSprite1 0x0048F0B0 (0x6A4),
//                    ResetLocomoteVariables0 0x00490190 (0x72C)
//   pet helpers (LocomoteMixin)  GetSpriteScreenArea 0x004C60D0, IsLocomotionTargetReached 0x004C5B70,
//           CheckForCustomLocomoteConditions 0x004C6460, CheckForBlendAlign 0x004C69A0, BumpAnyToys
//           0x004C61A0, Start/StopLocomotionLayering 0x004C6D60 / 0x004C6E30, DoLocomoteHeadTracking
//           0x004C6F00, PetGetsTiredAndHungry 0x0051A830, MakeVocalSound 0x0050B260, MapFromUNeutral
//           0x0051A6B0 and the CharacterSprite geometry they call.
//
// `installLocomote(Brain, {STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES})` does this: LocomoteMixin's members override Brain's (as if Brain derived from it) and
// the registries get the states / plan / goal; it must run before installSensors (later installs
// override getOtherSuitablePet and getSpriteRelationship). The Brain constructor calls
// `this.initLocomote()` just before initSensors.
//
// Sprite arguments follow petbrain: null is g_EmptySprite, 'cursor' the cursor, `b.sprite` this pet,
// other sprites are scene objects ({rect, token, speed, pet, ...}) or PointSprite.
// Every rand() draw is made in the original's order. What the port
// cannot know yet is a `PORT:` stand-in that logs `b.ev(...)`.
import { BREED_INIT } from './breedinit.js';
import { cRem, percentChance, rand2, getActiveGoal, areWeAsleep, GoalToken, NULL } from './goalmanager.js';
import { horizonAt, worldBoundary } from './toybeh/_foley.js';
import { getSpeed as ssGetSpeed, getAdj, isSpriteInShelf, hostSpriteOf } from './spritesearch.js';
import { postPhoto } from './shell.js';

const EMPTY = null;                 // g_EmptySprite
export const CURSOR = 'cursor';     // g_CursorSprite

// (rand() >> 2) % n
const crand = (rng, n) => (rng.rand() >> 2) % n;

// The loop of PlanBounceOffShelf 15.0 (0x004F22FC) and of KnockRandomToyOffShelf (0x0051D5A2)
export function knockCaseToy(b) {
  const kase = b.caseSprite();
  for (const t of b.getAllToys(null, true, true)) {
    if (crand(b.rng, 100) >= 0x5A) continue;
    if (kase === null || b.hostAlpoOf(t) !== kase || b.isShelfMinimized()) continue;
    b.moveSpriteToHere(t);
    let hi = rand2(b, 0x23, 0x32);
    let lo = rand2(b, -0x32, -0x23);
    const vx = pickFrom2(b, lo, hi);
    hi = rand2(b, 0x23, 0x32);
    lo = rand2(b, -0x32, -0x23);
    const vy = pickFrom2(b, lo, hi);
    b.setSpriteVelocity(t, vx, vy);                        // toy vslot 0x29C
    b.setUsed(t);                                           // toy vslot 0x278 SetUsed(pet)
    return;
  }
}

export const ST_METASCRIPT = 1;
export const ST_LOCOMOTE = 3;
export const ST_PERFORM_LOCOMOTE = 4;
export const ST_SPIN_ON_A_FOOT = 6;
export const ST_TRIP_AND_SKID = 7;
export const ST_WAIT_BELOW_HORIZON = 8;
export const PLAN_GO_TO_SPRITE = 0x23;
export const PLAN_SWITCH_SPRITE = 0x62;      // its steps 0x24/0x25, 0x2C/0x2D/0x30/0x31, 0x34/0x35 change walking
export const GOAL_ENTER_PET_DOOR = 0x1A;
export const GOAL_GO_TO_SPRITE = 0x23;
export const GOAL_METASCRIPT = 0x3A;
export const GOAL_TRAIN_TRICKS = 0x67;

export const END = 0x40000063;               // script endPos
export const V_SET_FUDGER_RATE = 0x40000039;   // setFudgerRate(f, #)
export const V_SET_FUDGER_TARGET = 0x4000003A; // setFudgerTarget(f, #)
export const V_TARGET_SPRITE = 0x40000061;   // targetSprite(o, #, #, #)

export const FUDGER_ROTATION = 0x1E0;        // ScriptSprite +0x1E0 "rotation" fudger (BallState +0x40 = +0x31F8)
export const ADULT_AGE = 0x1E;               // PetzInfo::GetAdultAge 0x00556C70 (biorhythm 8 = age)
export const JUVENILE_AGE = 0x0C;            // PetzInfo::GetJuvenileAge 0x00556BD0
export const SPEED_FAST = 5.0;               // double 0x0059ABA8, compared with AlpoSprite::GetSpeed (+0x3BD8)
export const NO_ANGLE = 0x7FFF;              // PtToPtAngle of two equal points

// MapFromUNeutral 0x0051A6B0 (vslot 0x8B0): neutral-pose index -> the species' pose id
// (cat table 0x0062C014, dog table 0x0062C088; 29 entries).
export const U_NEUTRAL = [
  [-1, 130, 116, 116, 67, 146, -1, -1, 148, 40, 40, 130, 24, 129, 122, 170, 172, 174, 175, 176,
    177, 12, 61, 118, 1, 5, -1, 163, 166],
  [-1, 61, 47, 49, 25, 67, 105, 95, 74, 17, 18, 37, -1, 60, 57, 70, 0, 81, 82, 91, 92, 6, 53,
    52, 125, 150, 66, -1, -1],
];

// InitMath 0x0046BAB0: theSinTable 0x00641078 / theCosTable 0x0064147C, index -128..128
const PI = 3.141592653589793;
export const TWO_PI = 6.283185307179586;     // double 0x0059D520 -> 0x00643480 (static init 0x0052E3D0)

// The inline x87 rounding (fcom 0 / _ftol / compare 0.5): half away from zero (never -0)
export function xround(v) {
  if (v > 0.0) { const n = Math.trunc(v); return (v - n < 0.5 ? n : n + 1) + 0; }
  if (v < 0.0) { const n = Math.trunc(v); return (n - v < 0.5 ? n : n - 1) + 0; }
  return 0;
}

const SIN = new Map(), COS = new Map();
for (let i = 0; i < 257; i++) {
  SIN.set(i - 128, xround(Math.sin((i - 128) * PI * 0.0078125) * 256.0));
  COS.set(i - 128, xround(Math.cos((i - 128) * PI * 0.0078125) * 256.0));
}

// C integer division (truncates toward zero; never -0)
export const cdiv = (a, b) => Math.trunc(a / b) + 0;

// NormalizeAngleFunc 0x0046BC80 -> [-128, 128] (256 units a turn)
export function normAngle(a) {
  if (a < -0x80) a += Math.floor(((0x7F - a) >>> 0) / 256) * 256;
  if (a > 0x80) a -= Math.floor(((a + 0x7F) >>> 0) / 256) * 256;
  return a;
}

// The inline round(sqrt(dx*dx + dy*dy)) (fild / fsqrt / _ftol / +0.5 compare)
export const roundDist = (dx, dy) => xround(Math.sqrt(dx * dx + dy * dy));

// CharacterSprite::PtToPtAngle 0x0052F350 (vslot 0x380): dx = p1.x - p2.x, dy = p1.y - p2.y;
// both 0 -> 0x7FFF; else Normalize(round(atan2(dy, dx) * 256 / 2pi) + 0x40).
export function ptToPtAngle(p1, p2) {
  const dx = p1[0] - p2[0], dy = p1[1] - p2[1];
  if (dx === 0 && dy === 0) return NO_ANGLE;
  const v = Math.atan2(dy, dx) * 256.0 / TWO_PI;
  return normAngle(xround(v) + 0x40);
}

const angleOr0 = (a) => (a === NO_ANGLE ? 0 : a);

// CharacterSprite::GetAndrewFuturePoint 0x005309D0 (vslot 0x3E0): p1 + n * (p1 - p2)
export const andrewFuturePoint = (n, p1, p2) => [p1[0] + n * (p1[0] - p2[0]), p1[1] + n * (p1[1] - p2[1])];

// ProjectPoint 0x0046BDA0 (cdecl): x -= sin[a] * d / 256, y += cos[a] * d / 256 (C division).
// The table index is a - 256 above 0x80 but -256 - a below -0x80 (a sign bug, kept).
export function projectPoint(p, angle, dist) {
  const i = angle > 0x80 ? angle - 0x100 : angle < -0x80 ? -0x100 - angle : angle;
  const x = p[0] - cdiv(SIN.get(i) * dist, 256);
  const y = p[1] + cdiv(COS.get(i) * dist, 256);
  return [x, y];
}

// PickFrom2 0x0046BF20: one draw, (rand() >> 2) % 2: 0 -> x, 1 -> y
export const pickFrom2 = (b, x, y) => (crand(b.rng, 2) === 0 ? x : y);
// PickFrom3 0x0046BF50: one draw, (rand() >> 2) % 3: 0 -> x, 1 -> y, 2 -> z
export function pickFrom3(b, x, y, z) {
  const r = crand(b.rng, 3);
  return r === 0 ? x : r === 1 ? y : z;
}

// XTRect::Contains (half-open): x0 <= x < x1, y0 <= y < y1
export const ptInRect = (p, r) => r[0] <= p[0] && p[0] < r[2] && r[1] <= p[1] && p[1] < r[3];
// The inline strict rect overlap: a.x0 < b.x1, a.y0 < b.y1, a.x1 > b.x0, a.y1 > b.y0
export const rectsOverlap = (a, b) => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];

// The pet's internal XSprites used as walk targets: +0x4AE0 (the point target of LocomoteToPoint2
// and every off-screen / below-horizon / dock-offset stand-in), +0x4B00 (the walk-around-the-case
// point), +0x4AF0 (the dock point of PlanGoToSprite step 3).  Sprite_Util objects (InitUtil 0x00566FE0: Oberon::AddAlpo
// puts them in the area without a name, so their host is an Area), of no size.
export class PointSprite {
  constructor(name, token, owner = null) {
    Object.defineProperty(this, 'owner', { value: owner });      // the pet's Brain
    this.name = name;
    this.token = token;          // word +0x3698 (PORT: made-up sprite tokens)
    this.rect = [0, 0, 0, 0];
  }
  // vslot 0x38(&out, x, y) AlpoSprite::SetDrawPoint 0x00522220: its ClipToPlaypen (0x005222B5) keeps the point in the
  // current area's GetWorldBoundary, right, bottom, left, top (0x00522642..0x005226AE)
  place(x, y) {
    const run = this.owner?.pet?.run;
    if (run?.name !== undefined) {                  // (not the tests' stand-ins)
      const [bl, bt, br, bb] = worldBoundary(run);
      x = Math.max(Math.min(x, br), bl);
      y = Math.max(Math.min(y, bb), bt);
    }
    this.rect = [x, y, x, y];
  }
  toString() { return `<${this.name} ${this.rect[0]},${this.rect[1]}>`; }
}

// a plain object among the sprite arguments: a scene object (not a PointSprite, not a string)
const isDict = (sp) => sp !== null && typeof sp === 'object' && !(sp instanceof PointSprite);

// ------------------------------------------------------------------------------------------------
// PetSprite members the walking code needs that petbrain.js Brain does not have (or has as
// stand-ins).
export class LocomoteMixin {
  // +0x3DE8, the sprite looked at while walking (XTSmartPtr +0x3DDC): Set by a plan, null is
  // g_EmptySprite (the pet looks at (0, 0)); only lookAtNone (ResetLocomoteVariables0) makes it NULL
  get f3DE8() { return this._f3DE8 ?? null; }
  set f3DE8(sp) { this._f3DE8 = sp; this.looksAtEmpty = sp === null; }
  lookAtNone() { this.f3DE8 = null; this.looksAtEmpty = false; }

  // The fields ResetLocomoteVariables0 does not set, with their constructor / Init values.
  initLocomote() {
    // PetzInternals::Init 0x0054CD80 (PetzInternals at +0x3E08)
    this.f3E08 = 0x82;         // +0x3E08 nominal pet width (also the targetSprite verb's 2nd arg)
    this.f3E0C = 0x46;         // +0x3E0C nominal pet height
    this.f3E24 = 0;            // +0x3E24 PerformLocomote tick counter (PetzInternals +0x1C)
    // internal walk-target sprites
    this.f4AE0 = new PointSprite('pt4AE0', 0x4AE, this);
    this.f4B00 = new PointSprite('pt4B00', 0x4B0, this);
    if ((this.f4AF0 ?? null) === null) this.f4AF0 = new PointSprite('pt4AF0', 0x4AF, this);
    // PerformLocomote's per-walk state
    this.f3C68 = 0;            // byte: CheckForBlendAlign found a close future point
    this.f3C6C = 0;            // closest future-point distance (CheckForBlendAlign)
    this.f3C70 = 0;            // closest dry-run ball distance (CheckForBlendAlign)
    this.f3CB8 = 0;            // ball index for the blend align (MapFromUBall(3) by default)
    this.f3D8C = 0;            // byte: blend align found
    this.f3DC4 = 0;            // the gait UAction chosen this cycle (0 = none / handled)
    this.f3DD8 = null;         // the walk target sprite (XTSmartPtr +0x3DCC -> pointer +0x3DD8)
    this.f3DD8Null = true;     // null there is NULL (walk to the point +0x3CCC), else g_EmptySprite
    this.lookAtNone();         // head-track override sprite (XTSmartPtr +0x3DDC -> +0x3DE8)
    this.f4B9C = 0;            // StateWaitBelowHorizon: script runs so far
    this.f4BA4 = 0;            // StateSpinOnAFoot: signed angle still to turn
    this.f4928 = 0;            // HandleCaseZSort: 1 the hand met the case's bottom edge from below, 2 from above
    this.f3F38 = null;         // the catnip eaten (goalsolo petJustAteSomething): its foley (5, -1)
    this.controlSprite = null;     // vslot 0x100 GetControlSprite (PORT: none)
    this.resetLocomoteVariables0();
  }

  // g_CursorSprite's draw rect (vslot 0x28, +0x140): the run's (sceneanim.js SceneRun.cursorRect, a
  // 0-size rect PetModule::DoDrawFrame 0x0056F3C0 puts on the cursor every frame)
  get cursorRect() {
    const r = this.pet.run.cursorRect;
    return r ? [...r] : [0, 0, 0, 0];
  }
  // PORT (self-tests only): put the cursor at the rect's centre, as a mouse move does
  set cursorRect(r) {
    const run = this.pet.run;
    const x = cdiv(r[0] + r[2], 2), y = cdiv(r[1] + r[3], 2);
    if (run.move) run.move(x, y);
    if (run.setCursorDrawPoint) run.setCursorDrawPoint(x, y);
  }

  // the eyelids +0x3228 / +0x322C are BallState +0x70 / +0x74 (the VM's nbs.lids)
  get f3228() { return this.vm.nbs.lids[0]; }
  get f322C() { return this.vm.nbs.lids[1]; }

  // -- ResetLocomoteVariables0 and the plan primitives
  // PetSprite::ResetLocomoteVariables0 0x00490190 (vslot 0x72C): the locomotion parameter block
  // +0x3D60..+0x3DE8, set by plans before LocomoteTo*.
  resetLocomoteVariables0() {
    this.f3D60 = this.f3E08;   // arrival distance (beyond both half widths, unless +0x3D80)
    this.f3D64 = -0x80;        // arrival heading window low (GetSpriteRotation1)
    this.f3D68 = 0x80;         // arrival heading window high
    this.f3D6C = 0x80;         // max |heading - angle to the target| on arrival
    this.f3D70 = 1;            // wanted screen area (GetSpriteScreenArea): 1 fully on screen
    this.f3D74 = 0;            // byte: StateLocomote pushes a gait-start UAction
    this.f3D75 = 1;            // byte: "social" (+0x3EA4) while walking
    this.f3D76 = 0;            // byte: always run (0x13/0x14)
    this.f3D77 = 0;            // byte: run when the target is fast; long walk from 250
    this.f3D78 = 0;            // byte: never arrive before one gait was pushed
    this.f3D79 = 0;            // byte: arrival needs the rects to overlap
    this.f3D7C = 10000;        // max target speed on arrival
    this.f3D80 = 0;            // byte: arrival distance is centre to centre
    this.f3D81 = 0;            // byte: a below-horizon target is not waited for (state 8)
    this.f3D84 = 0;            // PetSoundType made while walking (0 = MakeVocalSound at 3 %)
    this.f3D88 = 0;            // walk mode: 1 SniffPet, 2 PlayFetch, 3 RideOnSprite, 4 Mark / Sniff,
    //   5 Sniff, 6 ScarePet / LureMouse, 7 ScarePet / SwitchSprite, 8 HideBehind, 9 Carry
    this.f3D8C = 0;
    this.f3D90 = -1;           // UAction for the catch / intercept (0x53), read by PlayFetch
    this.f3D94 = 0;            // this tick's own location (x, y)
    this.f3D98 = 0;
    this.f3D9C = 0;            // last tick's own location
    this.f3DA0 = 0;
    this.f3DA8 = 0;            // SetHeadTracking mode for the target
    this.f3DAC = 0;            // dock offset (ProjectPointGivenRotation) along / across
    this.f3DB0 = 0;
    this.f3DB4 = this.mapFromUBall(0);   // ball of a pet target to walk to (UBall 0 = none)
    this.f3CB8 = this.mapFromUBall(3);   // own ball for the blend align
    this.f3DB8 = 1;            // byte: locomotion layering allowed
    this.f3DBC = 0;            // the layered UAction while walking (0x67/0x6A/0x6D/0x70)
    this.f3DC0 = 0;            // the layered UAction now running
    this.f3DC4 = 0;
    this.f3DC8 = 0;            // byte: walking around the case (target +0x4B00)
    this.lookAtNone();         // +0x3DE8
  }

  // PetSprite::LocomoteToPoint2 0x0048F040 (vslot 0x6A0)
  locomoteToPoint2(x, y) {
    this.f3CCC = [x, y];
    this.f3DD8 = null;
    this.f3DD8Null = true;
    this.resetStack(0, 5);
    this.newState(ST_LOCOMOTE);
  }

  // PetSprite::LocomoteToSprite1 0x0048F0B0 (vslot 0x6A4): the point +0x3CCC is left as it is.
  // sp a pointer as it is (a token's p1 / p2): NULL walks to that point, null is g_EmptySprite and walks to it
  locomoteToSprite1(sp) {
    this.f3DD8Null = sp === NULL;
    this.f3DD8 = sp === NULL ? null : sp;
    this.resetStack(0, 5);
    this.newState(ST_LOCOMOTE);
  }

  // -- species / personality / biorhythms
  mapFromUNeutral(n) { return U_NEUTRAL[this.adjSpecies][n]; }   // 0x0051A6B0 (vslot 0x8B0)
  // Personality::GetBehavioralAttitude(trait) value. PORT: Personality not ported; 50
  getTraitValue(trait) { return 50; }
  // CharacterSprite::GetTraitValue2 0x00531BB0 (vslot 0x418). PORT: every pet's traits are getTraitValue's
  getTraitValue2(sp, trait) { return this.getTraitValue(trait); }
  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414)
  mapTraitToRange(trait, lo, hi) {
    const v = this.getTraitValue(trait);
    if (hi > lo) return Math.trunc((hi - lo) * (v * 0.01)) + lo + 0;
    return Math.trunc((lo - hi) * (1.0 - v * 0.01)) + hi + 0;
  }
  // Allele::PickState 0x00539D20 of Personality::GetSpriteAttitude 0x004CD990(n). No rand(). PORT: 0
  spriteAttitudeState(n) { return 0; }
  // XBrain[n] vslot 0xC = GetPetBiorhythm2(self, n)
  getBiorhythm(n) { return this.getPetBiorhythm2(n); }
  // dword PetzInfo(+0x4B74)+0x5BB8C, nonzero -> the slow gaits 9 / 0xF. TBD. PORT: 0
  petzinfo5BB8C() { return this.petzinfo?.f5BB8C ?? 0; }
  // (+0x3D58) vslot 0x1C(n, sp): emotion n toward a sprite. PORT: 0
  emotionToward(n, sp) { return 0; }
  // sp vslot 0x18C GetAdjValue(n) (AlpoSprite::GetAdjValue 0x00520730, spritesearch getAdj).
  // PORT: 0 for what is not a scene object
  spriteAdjValue(sp, n) {
    if (isDict(sp)) return getAdj(sp, n);
    return 0;
  }
  // PetSprite::AreWeAsleep 0x0051B4B0 (vslot 0x314)
  _asleep() { return this.gm !== null ? areWeAsleep(this) : false; }
  // `GetActiveGoal() && GetActiveGoal()->byte +0x17` (vslot 0x904)
  _goalNonInterruptible() {
    const g = this.gm !== null ? getActiveGoal(this) : null;
    return g !== null && g.f17 !== 0;
  }

  // -- sprite geometry (CharacterSprite)
  screen() { return this.vm.env.screen(); }             // g_ShlGlobals+0x2AC..+0x2B8
  // sp vslot 0x28 GetDrawRect (+0x140). PORT: scene objects / PointSprite / this pet
  spriteRect(sp) {
    if (sp === this.sprite) return [...this.pet.s.rect];
    if (sp instanceof PointSprite) return [...sp.rect];
    if (sp === CURSOR) return [...this.cursorRect];
    if (isDict(sp) && 'rect' in sp) return [...sp.rect];
    return [0, 0, 0, 0];
  }
  // XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): the centre of +0x140 (C division)
  drawPoint(sp) {
    const r = this.spriteRect(sp);
    return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
  }
  // The sprite GetSpriteLocation1 / DrawRect1 use for a sprite in a minimized shelf: the case. PORT:
  // (g_Adpt_ptr 0x00643D94 without g_ShlGlobals+0x274 / +0x30: never with a minimized case)
  _shelfStandIn() { return this.gCasePtr(); }
  // CharacterSprite::GetSpriteLocation1 0x0052E630 (vslot 0x31C)
  getSpriteLocation1(sp) {
    if (sp === null) return [0, 0];                    // g_EmptySprite: its rect is empty
    if (this.isSpriteInShelf1(sp) && this.isShelfMinimized()) return this.drawPoint(this._shelfStandIn());
    return this.drawPoint(sp);
  }
  // CharacterSprite::GetSpriteDrawRect1 0x0052E920 (vslot 0x32C): null is g_EmptySprite: empty
  getSpriteDrawRect1(sp) {
    if (sp === null) return [0, 0, 0, 0];
    if (this.isSpriteInShelf1(sp) && this.isShelfMinimized()) {
      const [x, y] = this.drawPoint(this._shelfStandIn());
      return [x - 10, y - 10, x + 10, y + 10];
    }
    return this.spriteRect(sp);
  }
  // CharacterSprite::IsSpriteInShelf1 0x0052ECA0 (vslot 0x34C)
  isSpriteInShelf1(sp) {
    if (sp === null) return false;
    if (isDict(sp) && sp.mouse) return sp.state === 1;
    return isSpriteInShelf(this, sp);
  }
  // sp vslot 0x270 IsThisAPet
  isThisAPet(sp) { return sp === this.sprite || (isDict(sp) && (sp.pet ?? null) !== null); }
  // CharacterSprite::GetSpriteRotation1 0x0052F2C0 (vslot 0x378): a pet -> its heading +0x32DC;
  // a mouse -> +0x31F8; else 0. (sp null / omitted = this pet, for petsprite's mustDoHorizon.)
  getSpriteRotation1(sp = null) {
    if (sp === null || sp === this.sprite) return this.vm.nbs.heading ?? 0;
    if (isDict(sp)) {
      if ((sp.pet ?? null) !== null) return sp.pet.vm.nbs.heading ?? 0;
      if (sp.mouse) return (sp.mouseObj ? sp.mouseObj.vm.nbs.rot : sp.rot) ?? 0;
    }
    return 0;
  }
  // CharacterSprite::GetAngleBetweenSprites2 0x0052E6F0 (vslot 0x320)
  getAngleBetweenSprites2(a, bsp) {
    return angleOr0(ptToPtAngle(this.getSpriteLocation1(bsp), this.getSpriteLocation1(a)));
  }
  // sp vslot 0x280 AlpoSprite::GetSpeed 0x00520CC0 (spritesearch.getSpeed: the double +0x3BD8, and
  // three toys' own constant); the self-test toy's 'speed'
  spriteSpeed(sp) {
    if (isDict(sp) && sp.speed !== undefined && (sp.vars ?? {}).s3BD8 === undefined) return Number(sp.speed);
    return ssGetSpeed(this.pet.run, sp);
  }
  // word sp+0x3698 (the sprite token the targetSprite verb takes)
  spriteToken(sp) {
    if (sp === null || sp === undefined) return 0;
    const env = this.vm.env;                    // the session ids of g_Oberon+0x4C (scriptvm Env)
    if (sp instanceof PointSprite) return env.sessionId(sp, sp.token);
    if (isDict(sp) && 'token' in sp) return env.sessionId(sp, sp.token);
    if (isDict(sp)) return env.sessionId(sp, Number.isInteger(sp.sid) ? sp.sid : null);
    return env.sessionId(sp);
  }
  // [0x643AD0] (the Area) vslot 0x6C GetHorizonAt(&pt) -> y
  areaHorizonAt(x, y) {
    const run = this.pet.run ?? null;
    if (run === null || (run.surface ?? null) === null) return 0;
    return horizonAt(run, x, y);
  }
  // CharacterSprite::IsPointAboveHorizon1 0x0052F140 (vslot 0x36C)
  isPointAboveHorizon1(x, y) { return this.areaHorizonAt(x, y) > y; }
  // CharacterSprite::IsSpriteAboveHorizon1 0x0052F0F0 (vslot 0x368)
  isSpriteAboveHorizon1(sp) {
    if (sp === null) return false;
    const [x, y] = this.getSpriteLocation1(sp);
    return this.isPointAboveHorizon1(x, y);
  }
  // CharacterSprite::AmIOverlappingWithSprite1 0x0052F240 (vslot 0x374)
  amIOverlappingWithSprite1(sp) {
    return rectsOverlap(this.spriteRect(this.sprite), this.getSpriteDrawRect1(sp));
  }
  // sp vslot 0xF8 GetBallPoint (ScriptSprite::GetBallPoint 0x00459C80 -> XBallz::GetBallOffset
  // 0x0042A880, petsprite.js getBallPoint): this pet's or another pet's (its own drawer, the
  // caller's ball index). PORT: no ballz (toys, points, the cursor) or a ball outside the other pet's
  // ballz -> the draw point
  getBallPoint(sp, ball) {
    if (sp === this.sprite && this.pet.xb !== undefined) {
      const fx = this.pet.xb.getCartesian(this.vm.nbs);
      const rect = this.pet.s.rect;
      return [fx.balls[ball][0] - fx.bbox[0] + rect[0], fx.balls[ball][1] - fx.bbox[1] + rect[1]];
    }
    const body = sp !== null && typeof sp === 'object' ? sp.ballz ?? null : null;   // a ToySprite3D: its own ball
    if (body !== null && body.vm !== null && ball >= 0 && ball < body.xb.nb) return body.ballOffset(ball);
    const p = sp !== null && typeof sp === 'object' ? sp.pet : undefined;
    if (p !== undefined && p !== null && p.xb !== undefined && p.vm !== undefined) {
      const fx = p.xb.getCartesian(p.vm.nbs);
      if (ball >= 0 && ball < fx.balls.length) {
        const rect = p.s.rect;
        return [fx.balls[ball][0] - fx.bbox[0] + rect[0], fx.balls[ball][1] - fx.bbox[1] + rect[1]];
      }
    }
    return this.drawPoint(sp);
  }
  // PetSprite::GetSpriteDrawPointLog 0x0051E530 (vslot 0x978): the log is
  // written by AlpoSprite::RunAlways (vars.s3BA4, newest first; the cursor's on cursorsprite.js)
  getSpriteDrawPointLog(sp, i) {
    let o = sp;
    if (sp === this.sprite) o = this.pet.s;
    else if (sp === CURSOR) {
      const run = this.pet.run;
      o = ((run?.session || run)?.cursorSpriteState) ?? null;
    }
    const log = o !== null && typeof o === 'object' ? (o.vars?.s3BA4 ?? []) : [];
    if (log.length > i) {
      const r = log[i];
      return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
    }
    return this.drawPoint(sp);
  }
  // CharacterSprite::ProjectPointGivenRotation 0x00530A10 (vslot 0x3E4). TBD: not read;
  // PORT: ProjectPoint(along) then ProjectPoint(across) at rot + 0x40
  // CharacterSprite::ProjectPointGivenRotation 0x00530A10 (vslot 0x3E4)(p, rot, off, flag): off.x
  // at NormalizeAngle(rot + 0x40), then off.y at rot (each only when non-zero); flag (a pet) ->
  // +0x3D64 / +0x3D68 = NormalizeAngle(PtToPtAngle(result, p) -/+ 0x20).  No draws.
  projectPointGivenRotation(p, rot, offx, offy, flag) {
    let q = p;
    if (offx) q = projectPoint(q, normAngle(rot + 0x40), offx);
    if (offy) q = projectPoint(q, rot, offy);
    if (flag) {
      const a = ptToPtAngle(q, p);
      this.f3D64 = normAngle(a - 0x20);
      this.f3D68 = normAngle(a + 0x20);
    }
    return q;
  }

  // -- pet helpers (PetSprite)
  // PetSprite::GetSpriteScreenArea 0x004C60D0 (vslot 0x520): 1 at least half the nominal pet size
  // inside the screen, 2 inside, 3 outside
  getSpriteScreenArea(sp) {
    const [x, y] = this.getSpriteLocation1(sp);
    const hw = cdiv(this.f3E08, 2), hh = cdiv(this.f3E0C, 2);
    const [L, T, R, B] = this.screen();
    if (T + hh <= y && y <= B - hh && L + hw <= x && x <= R - hw) return 1;
    if (T <= y && y <= B && L <= x && x <= R) return 2;
    return 3;
  }

  // PetSprite::IsLocomotionTargetReached 0x004C5B70 (vslot 0x524); the angle is to +0x3DD8 even
  // when `sp` is another sprite
  isLocomotionTargetReached(sp) {
    if (sp === null) return false;
    let limit, lo, hi, maxAng, centre;
    if (this.f3DC8) [limit, lo, hi, maxAng, centre] = [this.f3E08, -0x80, 0x80, 0x80, 0];
    else [limit, lo, hi, maxAng, centre] = [this.f3D60, this.f3D64, this.f3D68, this.f3D6C, this.f3D80];
    const t = this.getSpriteLocation1(sp);
    const p = this.getSpriteLocation1(this.sprite);
    let d = roundDist(t[0] - p[0], t[1] - p[1]);
    if (!centre) {
      const rt = this.getSpriteDrawRect1(sp);
      const rs = this.getSpriteDrawRect1(this.sprite);
      d = d - cdiv(rt[2] - rt[0], 2) - cdiv(rs[2] - rs[0], 2);
    }
    if (d > limit) return false;
    let facing;
    if (this.isSpriteInShelf1(sp) || this.isSpriteAboveHorizon1(sp)) {
      const rot = this.getSpriteRotation1(this.sprite);
      facing = rot >= 0x40 || rot <= -0x40;
    } else {
      const top = lo > hi ? hi + 0x100 : hi;
      const rot = this.getSpriteRotation1(this.sprite);
      facing = lo <= rot && rot <= top;
    }
    const tt = this.getSpriteLocation1(this.f3DD8);
    const a = angleOr0(ptToPtAngle(p, tt));
    const e = Math.abs(normAngle(this.getSpriteRotation1(this.sprite) - a));
    return facing && maxAng >= e;
  }

  // PetSprite::GetMyLocomoteFuturePt 0x004C6D20 (vslot 0x544)
  getMyLocomoteFuturePt(n) {
    return [this.f3D94 + n * (this.f3D94 - this.f3D9C), this.f3D98 + n * (this.f3D98 - this.f3DA0)];
  }
  // PetSprite::GetNumFramesInJumpOrSkid 0x004C6640 (vslot 0x538). PORT: table not dumped, 10
  getNumFramesInJumpOrSkid(ua) {
    return { 0x31: 15, 0x33: 9, 0x3B: 7, 0x3C: 9, 0x3D: 8 }[ua] ?? 10;
  }
  // PetSprite::ComputeCatchToyStuff 0x004C66B0 (vslot 0x53C)(my, toy, prev) -> [ok, UAction, point]:
  // a leap at a toy behind the dog, or a skid to one in front
  computeCatchToyStuff(myPt, toyPt, prevUa) {
    const no = [false, prevUa, [0, 0]], toy = [toyPt[0], toyPt[1]];
    const a = angleOr0(ptToPtAngle(this.getSpriteLocation1(this.sprite), toyPt));
    const d = roundDist(toyPt[0] - myPt[0], toyPt[1] - myPt[1]);
    const pose = this.vm.startPose;
    const young = this.getPetBiorhythm2(8) <= 0x19;
    if (Math.abs(a) > 0x60 && toyPt[1] < myPt[1] && d < 400 && pose === this.mapFromUNeutral(young ? 10 : 9)) {
      if (prevUa) return [true, prevUa, toy];
      if (this.getPetBiorhythm2(8) < 5 && percentChance(this, 0x32)) return no;
      if (young && percentChance(this, this.mapTraitToRange(5, 100, 50))) return no;
      if (!this.vm.env.shl30) return [true, 0x3C, toy];
      const t = percentChance(this, this.mapTraitToRange(5, 0, 100));
      if (young) return [true, 0x3C + (t ? 1 : 0), toy];
      return [true, t ? pickFrom2(this, 0x33, 0x34) : 0x32, toy];
    }
    if (Math.abs(normAngle(this.getSpriteRotation1(this.sprite) - a)) >= 0x20) return no;
    if (pose !== this.mapFromUNeutral(young ? 10 : 9)) return no;
    const ua = prevUa || (this.getPetBiorhythm2(8) > 0x19 && this.vm.env.shl30 ? 0x31 : 0x3B);
    if (d >= this.getNumFramesInJumpOrSkid(ua) * 10) return no;
    return [true, ua, toy];
  }
  // PetSprite::CheckForCustomLocomoteConditions 0x004C6460 (vslot 0x534): a dog playing fetch
  checkForCustomLocomoteConditions() {
    if (!(this.f3E24 > 0 && this.f3D88 === 2 && this.adjSpecies === 1)) return false;
    const [L, T, R, B] = this.screen();
    const tgt = this.f3DD8;
    let a = this.getSpriteDrawPointLog(tgt, 1);
    let bp = this.getSpriteDrawPointLog(tgt, 0);
    let f = andrewFuturePoint(10, bp, a);
    let m = this.getMyLocomoteFuturePt(10);
    if (!(L <= f[0] && f[0] < R && T <= f[1] && f[1] < B)) return false;
    let [ok, ua, pt] = this.computeCatchToyStuff(m, f, 0);
    if (!ok) return false;
    const n = this.getNumFramesInJumpOrSkid(ua);
    a = this.getSpriteDrawPointLog(tgt, 1);
    bp = this.getSpriteDrawPointLog(tgt, 0);
    f = andrewFuturePoint(n, bp, a);
    m = this.getMyLocomoteFuturePt(n);
    if (!(L <= f[0] && f[0] < R && T <= f[1] && f[1] < B)) return false;
    let ua2;
    [ok, ua2, pt] = this.computeCatchToyStuff(m, f, ua);
    if (!ok) return false;
    this.f3CCC = [pt[0], pt[1]];
    this.f3D90 = ua2;
    return true;
  }
  // CheckForBlendAlign's dry run: SaveEnvironment(0), ResetStack(1, 5), PushTransitionToNeutralPos(
  // MapFromUNeutral(1)), PopScript until bit 0, GetBallPoint(+0x3CB8), RestoreEnvironment
  dryRunNeutralBallPoint() {
    const saved = this.saveEnvironment();
    this.resetStack(1, 5);
    this.vm.pushTransitionToNeutralPos(this.mapFromUNeutral(1));
    for (let i = 0; i < 1000; i++) if (this.vm.popScript() & 1) break;   // PORT: a bound
    const pt = this.getBallPoint(this.sprite, this.f3CB8);
    this.restoreEnvironment(saved);
    return pt;
  }
  // PetSprite::CheckForBlendAlign 0x004C69A0 (vslot 0x540): walk modes 1 / 2 only
  checkForBlendAlign() {
    const mode = this.f3D88;
    if (mode <= 0 || mode > 2) { this.f3DA4 = 1; return false; }
    const pose = this.vm.startPose;
    if (pose === this.mapFromUNeutral(9) || pose === this.mapFromUNeutral(10) || pose === this.mapFromUNeutral(1)) return false;
    const k = pose === this.mapFromUNeutral(5) ? 4 : 15;
    const tgt = this.f3DD8;
    const a = this.getSpriteDrawPointLog(tgt, 1);
    const bp = this.getSpriteDrawPointLog(tgt, 0);
    const f = andrewFuturePoint(k, bp, a);
    const p = this.getSpriteLocation1(this.sprite);
    const ang = angleOr0(ptToPtAngle(p, f));
    const d = roundDist(f[0] - p[0], f[1] - p[1]);
    if (d < 0x4B) {
      if (d <= this.f3C6C) {
        this.f3C6C = d;
        this.f3C68 = 1;
      } else if (this.f3C68) {
        this.f3DA4 = 1;
        return false;
      }
    }
    const [L, T, R, B] = this.screen();
    if (L <= f[0] && f[0] < R && T <= f[1] && f[1] < B) {
      const e = Math.abs(normAngle(this.getSpriteRotation1(this.sprite) - ang));
      if (e < 0x20 && d < 0x4B) {
        this.f4B7C = 1;
        const bpt = this.dryRunNeutralBallPoint();
        const d2 = roundDist(bpt[0] - f[0], bpt[1] - f[1]);
        if (d2 < 0x1E) {
          this.f3CCC = [f[0], f[1]];
          this.f3D8C = 1;
          return true;
        }
        if (d2 > this.f3C70) { this.f3DA4 = 1; return false; }
        this.f3C70 = d2;
        return false;
      }
    }
    if (this.f4B7C) this.f3DA4 = 1;
    return false;
  }

  // PetSprite::BumpAnyToys 0x004C61A0 (vslot 0x530)
  bumpAnyToys() {
    if (this.isShelfHere() && this.getIsBehindCase()
        && rectsOverlap(this.spriteRect(this.gCasePtr()), this.spriteRect(this.sprite))) return;
    let r = this.spriteRect(this.sprite);
    r = [r[0] + 10, r[1] + 10, r[2] - 10, r[3] - 10];
    for (const t of this.getAllToys(null)) {
      if (t === null || t === this.f3DD8) continue;
      if (this.getSpriteHoldingSprite1(t) !== null || this.spriteAdjValue(t, 8) >= 100) continue;
      if (hostSpriteOf(this, t) !== null) continue;         // +0x3B68 cast to Area
      if (!rectsOverlap(r, this.getSpriteDrawRect1(t))) continue;
      if (!this.getRootedOf(t)) {
        const speed = rand2(this, 5, 0xF);
        const ang = this.getSpriteRotation1(this.sprite) + rand2(this, -0x28, 0x28);
        const v = projectPoint([0, 0], ang, speed);
        this.setSpriteVelocity(t, v[0], v[1]);                // vslot 0x29C
      }
      if (percentChance(this, 0x50)) this.setUsed(t);        // vslot 0x278
    }
  }

  // PetSprite::KnockRandomToyOffShelf 0x0051D4B0 (vslot 0x94C)
  knockRandomToyOffShelf() {
    if (!this.isShelfHere()) return;
    this.resetStack(2, 5);
    this.supressNextAutoTransition();
    const r = this.getSpriteRotation1(this.sprite);
    if (r > 0 && r < 0x4B) this.ev('fudger.setNow', FUDGER_ROTATION, rand2(this, 0x5A, 0x64));
    else if (r < 0 && r > -0x4B) this.ev('fudger.setNow', FUDGER_ROTATION, rand2(this, -0x64, -0x5A));
    const v = projectPoint([0, 0], this.getSpriteRotation1(this.sprite), 0x19);
    this.caseSetVelocity(v[0], v[1]);
    this.casePlaySound(crand(this.rng, 7) + 5);
    knockCaseToy(this);
  }

  // PetSprite::StartLocomotionLayering 0x004C6D60 (vslot 0x548)
  startLocomotionLayering(ua) {
    if (this.f3DC0 === 0 && this.vm.env.shl30 && ua) {
      const start = { 0x67: 0x66, 0x6A: 0x69, 0x6D: 0x6C, 0x70: 0x6F }[ua];
      if (start !== undefined) this.pushLayeredUAction(start, 1, 1);
      this.f3DC0 = ua;
    }
  }
  // PetSprite::StopLocomotionLayering 0x004C6E30 (vslot 0x54C)
  stopLocomotionLayering() {
    if (this.f3DC0 && this.vm.env.shl30) {
      const stop = { 0x67: 0x68, 0x6A: 0x6B, 0x6D: 0x6E, 0x70: 0x71 }[this.f3DC0];
      if (stop !== undefined) this.pushLayeredUAction(stop, 1, 1);
      this.f3DC0 = 0;
    }
  }
  // PetSprite::GetPostureLayerToDo 0x0054C3E0 (vslot 0x554): 0, or the breed DLL's constant
  // (breedinit.js postureLayer)
  getPostureLayerToDo() { return BREED_INIT[this.pet.drawer?.breed]?.postureLayer ?? 0; }

  // PetSprite::SnootyNose 0x00490E70 (vslot 0x744): the eyes on +0x3DE8, the head aimed level, tilted up
  // (0x2A) and straight, tired eyes (vslot 0x3D4)
  snootyNose() {
    this.eyeTrackSprite1(this.f3DE8, true);
    this.ev('fudger.setAimTarget', 0x408, 0);
    this.ev('fudger.setAimTarget', 0x4C0, 0x2A);
    this.ev('fudger.setAimTarget', 0x578, 0);
    this.eyes('tired');
  }

  // PetSprite::DoLocomoteHeadTracking 0x004C6F00 (vslot 0x550)
  doLocomoteHeadTracking(dist) {
    const snooty = this.getTraitValue2(this.sprite, 9) > 0x32;
    if (this.f3DE8 !== null || this.looksAtEmpty) {
      const mode = this.isSpriteInShelf1(this.f3DE8) ? 1 : this.f3DA8;
      this.setHeadTracking(1, this.f3DE8, mode, 0x9C4, 0);
    } else if (snooty && dist > 300) {
      this.snootyNose();                                  // vslot 0x744
    } else if (this.f3EF8) {
      this.eyeTrackSprite1(null, true);                         // vslot 0x678
    } else if (this.f3D88 === 4) {
      this.lookForward();                                 // vslot 0x3B0
    } else if (this.f3DD8 === CURSOR) {
      this.lookAtUser();
    } else if (dist > 300 && percentChance(this, 50)) {
      this.lookAtUser();
    } else {
      const mode = this.isSpriteInShelf1(this.f3DD8) ? 1 : this.f3DA8;
      this.setHeadTracking(1, this.f3DD8, mode, 0x9C4, 0);
    }
  }

  // PetSprite::PetGetsTiredAndHungry 0x0051A830 (vslot 0x8D8): energy down by a; fullness, then
  // fatness, down by c (XBrain::Decrement 0x004310C0, XBrain vslot 0x18)
  petGetsTiredAndHungry(a, c) {
    if (percentChance(this, this.mapTraitToRange(0, 10, 5))) this.bio[0].decrement(a);
    if (percentChance(this, c === 1 ? 10 : 15)) {
      this.bio[1].decrement(c);
      if (percentChance(this, 0x32)) this.bio[2].decrement(c);
    }
  }

  // PetSprite::MakeVocalSound 0x0050B260 (vslot 0x818): a PetSoundType chosen from the emotions
  // toward `sp`, the relationship and energy (biorhythm 0); eye expressions on the way.  sp null is
  // g_EmptySprite (a goal token's sp2), a real Sprite_Util: its relationship is asked, and may draw; isNull:
  // the callers that pass 0
  makeVocalSound(sp, isNull = false) {
    if (this.f3310 === this.mapFromUBall(3) || this.f3EF8 !== 0) return;
    const e6 = this.emotionToward(6, sp);
    const e1 = this.emotionToward(1, sp);
    const e2 = this.emotionToward(2, sp);
    const e8 = this.emotionToward(8, sp);
    const e4 = this.emotionToward(4, sp);
    let friend = 0;            // [esp+0x14]
    let foe = 0;               // [esp+0x54] (the argument slot reused)
    let rival = 0;             // ebx
    let rel = 0x32;            // [esp+0x10]
    const energy = this.getPetBiorhythm2(0);
    const dog = this.adjSpecies === 1;
    if (!isNull && sp !== NULL) {
      if (this.isThisAPet(sp)) {
        // AmIAnAdultToYou (0x91C) / AmIAChildToYou (0x920), Personality::GetAffinity
        const [aff, kind] = this.affinityToward(sp);
        if (aff === 2) friend = 1;
        else if (aff === 0) { if (kind === 5) rival = 1; else foe = 1; }
      } else {
        // vslot 0x74C (sp, &rec, 0), then rec+0 (the installed GetSpriteRelationship's record)
        rel = this.getSpriteRelationship(sp);
        if (rel !== null && typeof rel === 'object' && 'f0' in rel) rel = rel.f0;
      }
    }
    const m = this.mapTraitToRange(0, 0x28, 0x14);
    if (this.getTraitValue2(this.sprite, 0xA) === 0 && this.getTraitValue2(this.sprite, 0xF) < 0x28 && this._asleep()) {
      this.mapAndPlayPetSound(pickFrom2(this, 0x16, dog ? 0x2E : 0x39));
      return;
    }
    if (e6 > 0x32 || rival) {
      this.ev('eyes', 'sad');                             // vslot 0x3C8 EyesSad
      this.mapAndPlayPetSound(pickFrom2(this, 0x16, dog ? 0x2E : 0x39));
      return;
    }
    const tired = energy < m || (energy < m + 10 && percentChance(this, 0x32));
    if (tired) {
      this.ev('eyes', 'tired');                           // vslot 0x3D4 EyesTired
      if (percentChance(this, 10)) this.mapAndPlayPetSound(0x17);
      else if (dog) this.mapAndPlayPetSound(pickFrom3(this, 3, 0x28, 0x2A));
      else this.mapAndPlayPetSound(pickFrom3(this, 0x1C, 0x1B, 0x1F));
      return;
    }
    if (e2 > 0x32) {
      this.ev('eyes', 'sad');
      this.mapAndPlayPetSound(dog ? pickFrom2(this, 0x33, 0x2E) : pickFrom2(this, 0x16, 0x39));
      return;
    }
    if (e8 > 0x32) {
      this.ev('eyes', 'mean');                            // vslot 0x3CC EyesMean
      this.mapAndPlayPetSound(dog ? pickFrom2(this, 0x19, 7) : pickFrom3(this, 0x19, 7, 0x36));
      return;
    }
    if (e4 <= 0x32 && !foe && rel >= 0x19) {
      if (e1 <= 0x32 && !friend && rel !== 0x64) {
        this.mapAndPlayPetSound(pickFrom2(this, 0x1B, 0x1C));
        return;
      }
      this.ev('eyes', 'normal');                          // vslot 0x3BC EyesNormal
      this.mapAndPlayPetSound(dog ? pickFrom2(this, 0x1B, 0x2F) : pickFrom3(this, 0x1C, 0x1B, 0x1F));
      return;
    }
    this.ev('eyes', 'mean');
    this.mapAndPlayPetSound(dog ? pickFrom2(this, 0x19, 0x30) : pickFrom3(this, 0x19, 7, 0x36));
  }

  // MakeVocalSound's pet branch: (AffinityDescriptor value, kind) from Personality::GetAffinity 0x004CDE30,
  // skipped (-1, -1) when AmIAnAdultToYou / AmIAChildToYou; not known: (1, 0)
  affinityToward(sp) {
    if (this.amIAnAdultToYou(sp) || this.amIAChildToYou(sp)) return [-1, -1];
    const d = this.getAffinity(sp)[1];
    return [d[0], d[1]];
  }
  // PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C). PORT: 0x32 (petbrain.js installs
  // goalfilters.js's record version over it afterwards)
  getSpriteRelationship(sp) { return 0x32; }
  // vslot 0x428 GetOtherSuitablePet(&sp, -1). PORT: no other pet (petbrain.js routes it to the
  // sprite searches afterwards)
  getOtherSuitablePet() { return null; }
  amIAChildToYou(sp) { return false; }                   // vslot 0x920. PORT
  // PetSprite::ResetDockingVariables0 0x004902C0 (vslot 0x730). PORT: not transcribed
  resetDockingVariables0() { this.ev('port', 'ResetDockingVariables0'); }
  // PetSprite::BounceToRotation1 0x0048E550 (vslot 0x648) -> state 0x17. PORT: unported state
  bounceToRotation1(rot) {
    this.ev('bounceToRotation1', rot);
    this.resetStack(0, 5);
    this.newState(0x17);
  }
  // PetSprite::BounceDockToSprite2 0x0048E3D0 (vslot 0x640) -> state 0x13. PORT: unported state
  bounceDockToSprite2(sp, n) {
    this.ev('bounceDockToSprite2', sp, n);
    this.resetStack(0, 5);
    this.newState(0x13);
  }
  // PushScriptElements(targetSprite(token(G), +0x3E08, +0x3E0C, 3), endPos) (vslot 0x90)
  pushTargetSprite(g) {
    this.vm.pushScriptElements(V_TARGET_SPRITE, this.spriteToken(g), this.f3E08, this.f3E0C, 3, END);
  }
}

// ------------------------------------------------------------------------------------------------
// States: Execute(brain, enter, exit)

// The three PlanSwitchSprite (0x62) step tests both locomote states make on the active goal's
// PlanToken (+0x44 plan id, +0x78 step)
function switchSpriteFlags(b) {
  const pt = b.gm.activeGoalToken().pt;
  const sw = pt.plan === PLAN_SWITCH_SPRITE;
  const s = pt.step;
  return [sw && (s === 0x24 || s === 0x25), sw && (s === 0x2C || s === 0x30 || s === 0x2D || s === 0x31),
    sw && (s === 0x34 || s === 0x35)];
}

// StateLocomote::Execute 0x004C2210 (state 3): the start of a walk
export function stateLocomote(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    if (!b._asleep() && b.f322C === 100 && b.f3228 === 100) b.ev('eyes', 'resetEyelids');   // vslot 0x3B8
    if (b.controlSprite !== null && b.f3310 !== b.mapFromUBall(3) && b.f3310 !== b.mapFromUBall(2)) {
      b.detachSprites(-1, 0x29A);
    }
    b.f3EA4 = b.f3D75 && b.f3EF8 === 0 ? 1 : 0;
    if (b.f3DD8 === null && b.f3DD8Null) {
      const [bA, bB, bC] = switchSpriteFlags(b);
      if (!b.shl.b2B && !bB && !bA && !bC) {
        const [L, T, R, B] = b.screen();
        let [x, y] = b.f3CCC;
        x = x < L ? L : x;
        y = y < T ? T : y;
        x = x > R ? R : x;
        y = y > B ? B : y;
        b.f3CCC = [x, y];
      }
      b.f3DD8 = b.f4AE0;
      b.f3DD8.place(b.f3CCC[0], b.f3CCC[1]);
    }
    b.f4B98 = 1;
    if (b.f3D74 && b.getSpriteScreenArea(b.sprite) === 1 && !b._goalNonInterruptible()) {
      let g = 0;
      if (b.vm.env.shl30) g = b.spriteAttitudeState(0x25);
      const ua = g >= 8 && g <= 0x18 ? g + 0x23C : 0;
      let start;
      if (b.vm.env.shl30 === 0) start = 1;
      else if (ua !== 0 && crand(rng, 100) < 10) start = ua;
      else start = 0x1E0;
      b.pushUAction(start);
    }
    if (b.emotion(6) > 0x32) b.ev('eyes', 'sad');        // vslot 0x3C8
    if (b.f3EF8) {
      b.eyeTrackSprite1(b.f3DD8);                         // vslot 0x678
    } else if (b.f3D88 !== 4) {
      if (crand(rng, 100) < 0x4B) {
        const mode = b.isSpriteInShelf1(b.f3DD8) ? 1 : b.f3DA8;
        b.setHeadTracking(1, b.f3DD8, mode, 0x9C4, 0);
      } else {
        b.lookAtUser();
      }
    }
    b.f3D74 = 0;
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) b.newState(ST_PERFORM_LOCOMOTE);
}

// StatePerformLocomote::Execute 0x004C26A0 (state 4): the walk loop
export function statePerformLocomote(b, enter, exit) {
  const area = b.getSpriteScreenArea(b.sprite);
  const [bA, bB, bC] = switchSpriteFlags(b);
  if (enter) {
    b.f3E24 = 0;
    b.f3C68 = 0;
    b.f3C6C = 10000;
    b.f3C70 = 10000;
    b.f4B78 = 0;
    b.f3DA4 = b.f3D88 !== 1 ? 1 : 0;     // byte: no blend align this walk
    b.f4B7C = 0;
    b.f3EA4 = b.f3D75 && b.f3EF8 === 0 && !b._asleep() ? 1 : 0;
    b.doLocomoteHeadTracking(0);
  }
  if (exit) {
    b.stopAnySocialDiversion();
    b.stopLocomotionLayering();
    b.vm.target = null;                                  // vslot 0xD8 SetTargetSprite(0)
    b.ev('setTargetSprite', null);
    b.ev('fudger.reset', FUDGER_ROTATION);
    return;
  }
  const [L, T, R, B] = b.screen();
  const tl = b.getSpriteLocation1(b.f3DD8);
  const p = b.getSpriteLocation1(b.sprite);
  [b.f3D9C, b.f3DA0] = [b.f3D94, b.f3D98];
  [b.f3D94, b.f3D98] = p;
  const q = [...tl];
  let below = false;            // [esp+0x13]: the target is below the horizon (state 8)
  let tgt;
  if (b.shl.b2B || bB || bC) {
    tgt = b.f3DD8;
  } else {
    let offs = false;
    const r = b.getSpriteDrawRect1(b.f3DD8);
    if (r[2] < L) { q[0] = L; offs = true; } else if (r[0] > R) { q[0] = R; offs = true; }
    if (r[3] < T) { q[1] = T; offs = true; } else if (r[1] > B) { q[1] = B; offs = true; }
    const h = b.areaHorizonAt(q[0], q[1]);
    if (h > r[3]) {
      q[1] = h;
      below = b.f3D81 === 0;
      b.f4AE0.place(q[0], q[1]);
      tgt = b.f4AE0;
    } else if (offs) {
      b.f4AE0.place(q[0], q[1]);
      tgt = b.f4AE0;
    } else {
      tgt = b.f3DD8;
    }
  }
  if ((b.f3DAC || b.f3DB0) && b.isThisAPet(b.f3DD8)) {
    const pt = b.projectPointGivenRotation(b.getSpriteLocation1(b.f3DD8), b.getSpriteRotation1(b.f3DD8),
      b.f3DAC, b.f3DB0, 1);
    b.f4AE0.place(pt[0], pt[1]);
    tgt = b.f4AE0;
  }
  if (b.f3DB4 !== b.mapFromUBall(0) && b.isThisAPet(b.f3DD8)) {
    const pt = b.getBallPoint(b.f3DD8, b.f3DB4);
    b.f4AE0.place(pt[0], pt[1]);
    tgt = b.f4AE0;
    b.setHeadTracking(1, b.f4AE0, 1, 0x9C4, 0);
  }
  if (b.f3D88 === 3 && b.vm.startPose === b.mapFromUNeutral(5)
      && !b.isSpriteBeingHeldByCursor1(tgt) && b.spriteSpeed(tgt) >= SPEED_FAST) {
    const a = b.getSpriteDrawPointLog(tgt, 1);
    const bp = b.getSpriteDrawPointLog(tgt, 0);
    const f = andrewFuturePoint(b.adjSpecies === 1 ? 10 : 12, bp, a);
    const ang = angleOr0(ptToPtAngle(p, f));
    const d = Math.abs(normAngle(ang - b.getSpriteRotation1(b.sprite)));
    if (L <= f[0] && f[0] < R && T <= f[1] && f[1] < B && d < 0x5A && roundDist(f[0] - p[0], f[1] - p[1]) < 2 * b.f3E08) {
      b.f3CCC = [f[0], f[1]];
      b.f3D90 = 0x53;
    }
  }
  let shelfOver = false;
  if (b.isSpriteInShelf1(b.f3DD8) && b.isShelfHere()) {
    const me = b.spriteRect(b.sprite), c = b.spriteRect(b.gCasePtr());   // 0x004C2DC9
    shelfOver = rectsOverlap(me, c) && c[3] - me[3] > 10;
  }
  if (b.f3DC8 === 0 && (shelfOver || (b.f4928 !== 0 && (!b.isSpriteInShelf1(b.f3DD8) || b.f4928 !== 1)))) {
    b.f3DC8 = 1;
    const c = b.getSpriteDrawRect1(b._shelfStandIn());   // the case (g_Case_ptr)
    const x = c[0] - L > R - c[2] ? c[0] - 100 : c[2] + 100;
    let y = c[3] - (b.f4928 === 1 ? 60 : 0);
    const h = b.areaHorizonAt(x, y) + 25;
    if (y <= h) y = h;
    b.f4B00.place(x, y);
    b.mapAndPlayPetSound(crand(b.rng, 100) < 50 ? 7 : 9);
  }
  const g = b.f3DC8 ? b.f4B00 : tgt;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (!b.f3DA4 && !b.f3DC8 && b.checkForBlendAlign()) return;
  if (b.f3D84) {
    if (crand(b.rng, 100) < 10 || b.f3D84 === 0x21) b.mapAndPlayPetSound(b.f3D84);
  } else if (crand(b.rng, 100) < 3) {
    const tok = b.gm.activeGoalToken();
    const s1 = tok.sp1;
    if (tok.goal === GOAL_TRAIN_TRICKS && s1 !== null && b.spriteAdjValue(s1, 0xB) >= 0x4B
        && b.spriteAdjValue(s1, 0xC) > 0) {
      b.pushLayeredUAction(0x20B, 1, 0);
    } else {
      b.makeVocalSound(tok.sp2);
    }
  }
  if (!(r & 1)) {
    b.f3E24 += 1;
    return;
  }
  // -- the gait script ended
  if (b.f3DC4 === 0x13 || b.f3DC4 === 0x14 || b.f3DC4 === 0x15 || b.f3DC4 === 0x35) {
    const other = b.getOtherSuitablePet();
    if (other !== null) {
      const bpt = b.getBallPoint(b.sprite, b.mapFromUBall(0xF));
      if (!b.amIAChildToYou(other) && ptInRect(bpt, b.spriteRect(other))) {
        b.pushEventTo(other, 0x26, EMPTY, b.sprite);   // other vslot 0x77C
      }
    }
  }
  const overlap = b.f3D79 ? b.amIOverlappingWithSprite1(b.f3DD8) : true;
  const slow = b.f3D7C >= b.spriteSpeed(b.f3DD8);
  if (!rectsOverlap(b.getSpriteDrawRect1(b.sprite), [L, T, R, B]) && !bB && !bC) {
    const a = angleOr0(ptToPtAngle(p, tl));
    b.vm.nbs.rot = a;                                    // +0x31F8
    b.f31F8 = a;
    b.ev('log', `pet IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle ${a}`);
  } else {
    if (!b.f3DC8 && b.checkForCustomLocomoteConditions()) return;
    let go = false;
    if (!b.f3DA4 && b.f3E24 !== 0 && !b.f3DC8) go = true;
    else if (!b.isLocomotionTargetReached(g)) go = true;
    else if (area !== b.f3D70 && area !== 1 && b.f3D70 !== 0 && !b.f3DC8) go = true;
    else if (b.f3D78 && b.f4B78 === 0) go = true;
    else if (below && !b.isSpriteInShelf1(b.f3DD8)) { b.newState(ST_WAIT_BELOW_HORIZON); return; }
    else if (b.f3DC8) { b.f3DC8 = 0; go = true; }
    else if (!overlap || !slow) go = true;
    if (!go) { b.setPlanStepStatus(3); return; }
  }
  chooseGait(b, area, tl, p, g, bA, bB);
}

// StatePerformLocomote 0x004C3252..0x004C4683: choose and push the next gait UAction (+0x3DC4),
// with its rand() draws in order
function chooseGait(b, area, tl, p, g, bA, bB) {
  const rng = b.rng;
  const shl30 = b.vm.env.shl30;
  const prev = b.vm.startPose;                // +0x302C: the pose the last action started from
  b.f3DC4 = 0;
  const bC = false;
  const clumsy = b.getTraitValue2(b.sprite, 5) === 0 || b.infant;
  const dist = roundDist(tl[0] - p[0], tl[1] - p[1]);
  const lazy = dist < 500 && b.getTraitValue2(b.sprite, 3) <= 0x14;
  const walkN = prev === b.mapFromUNeutral(5) || prev === b.mapFromUNeutral(8) || prev === b.mapFromUNeutral(9)
    || prev === b.mapFromUNeutral(10);
  let layer = false;                          // [esp+0x13]: locomotion layering for this gait
  const dog = b.adjSpecies === 1;
  const aim = (n) => b.ev('fudger.setAimRate', FUDGER_ROTATION, n);   // Fudger::SetAimRate(+0x1E0, n)

  for (;;) {                                  // a block with `break` = goto POST
    if (prev === b.mapFromUNeutral(0xB) && shl30) {
      const a = b.getAngleBetweenSprites2(g, b.sprite);
      if (Math.abs(normAngle(b.getSpriteRotation1(b.sprite) - a)) > 0x40) { b.f3DC4 = 0x35; break; }
    }
    const e = cdiv(b.getBiorhythm(4), 4);
    if (crand(rng, 100) < e && area === 1) {
      const k = b.spriteAttitudeState(0x26);
      if (k !== 0 && crand(rng, 100) < 50) {
        b.handleCatnipped(true);                          // vslot 0x4F4
      } else {
        b.f3DC4 = 0x12F;
        if (b.f3F38 !== null) b.spritePlayFoleySound(b.f3F38, 5, -1);   // its vslot 0x2AC
      }
      break;
    }
    if (b.f3D76 || (b.f3D77 && b.spriteSpeed(g) >= SPEED_FAST)) {
      aim(800);
      b.f3DC4 = b.getBiorhythm(8) > ADULT_AGE && !clumsy ? 0x13 : 0x14;
      break;
    }
    if (area === 3 && !bB && !bC && !b.f3D76 && !b.f3D77 && b.f3D88 !== 8) {
      aim(600);
      b.f3DC4 = 0xC;
      layer = true;
      break;
    }
    const tok = b.gm.activeGoalToken();
    if ((b.f3EF8 && b.f4904 === -1 && tok.goal !== GOAL_ENTER_PET_DOOR) || b.f3D88 === 5 || b.f3D88 === 6) {
      aim(100);
      b.f3DC4 = 6;
      layer = true;
      break;
    }
    const modeGaits = { 4: [100, 8], 7: [100, 0x1F], 8: [800, 0x15], 3: [600, 0xC] };
    if (b.f3D88 in modeGaits) {
      const [rate, ua] = modeGaits[b.f3D88];
      b.f3DC4 = ua;
      aim(rate);
      break;
    }
    // POST2 cases (same POST code)
    if (!b._goalNonInterruptible() && b.getBiorhythm(5) >= 0x32 && shl30) {
      const t = cdiv(b.getPetBiorhythm2(5) - 0x32, 2);
      if (crand(rng, 100) < t && walkN && b.emotion(6) <= 0x32 && area === 1 && b.f3EF8 === 0) {
        b.infectOthers(0);                  // vslot 0x5F4 InfectOthers 0x00514670 (goalpet2)
        b.f3DC4 = 0x197;
        break;
      }
    }
    if (b.getBiorhythm(3) >= 0x32 && shl30 && b.f3310 !== b.mapFromUBall(3)) {
      const t = cdiv(b.getPetBiorhythm2(3) - 0x32, 2);
      if (crand(rng, 100) < t && walkN && b.emotion(6) <= 0x32 && area === 1 && !b.f3EF8) {
        b.infectOthers(0);
        b.f3DC4 = 0x198;
        break;
      }
    }
    if (b.getPetBiorhythm2(1) > 0x62 || b.getPetBiorhythm2(2) > 0x5F) {
      if (crand(rng, 100) < 3 && shl30 && area === 1) { b.f3DC4 = 0x200; break; }
    }
    if ((dist > 300 || (b.f3D77 && dist > 250)) && !bA) {
      if (b.getPetBiorhythm2(0) > b.mapTraitToRange(0, 0x28, 0x14) && b.getPetBiorhythm2(2) < 0x5A) {
        aim(800);
        b.f3DC4 = b.getPetBiorhythm2(8) >= ADULT_AGE && !clumsy ? 0x13 : 0x14;
        break;
      }
    }
    if (shl30 && crand(rng, 100) < 10 && b.emotion(6) > 0x32 && walkN && area === 1) { b.f3DC4 = 0x1DC; break; }
    const bio0 = b.getPetBiorhythm2(0);
    if (shl30 && b.emotion(6) <= 0x32 && (bio0 < 10 || (dist < 250 && bio0 < 30) || lazy)) {
      if (b.getPetBiorhythm2(8) < ADULT_AGE && crand(rng, 100) < 10 && shl30) {
        b.f3DC4 = 0xB;
        layer = true;
        break;
      }
      aim(100);
      b.f3DC4 = 4;
      layer = true;
      if (lazy) {
        b.ev('eyes', 'sad');
        b.stopLocomotionLayering();
        if (b.vm.layeredFramesRemaining(1) === 0) b.pushLayeredUAction(0x72, 1, 1);
      }
      break;
    }
    if (shl30 && (b.getPetBiorhythm2(2) > 0x5A || b.petzinfo5BB8C())) {
      if (dist < 250) { aim(100); b.f3DC4 = 9; } else { aim(600); b.f3DC4 = 0xF; }
      break;
    }
    if (b.getPetBiorhythm2(8) < ADULT_AGE && crand(rng, 100) < 10 && shl30) {
      b.f3DC4 = 0x11;
    } else {
      aim(600);
      b.f3DC4 = 0xC;
    }
    layer = true;
    break;
  }
  postGait(b, area, p, g, dist, clumsy, walkN, layer, dog);
}

// The case half of 0x004C3EA3 / 0x004C401B. No draws. The second test
// asks for ball 10 without MapFromUBall (0x004C4076) [ORIG-BUG OB-220]
function hitsCase(b, clumsy, rawBall) {
  if (!(b.isShelfHere() && clumsy && (b.f3DC4 === 0x14 || b.f3DC4 === 0x13))) return false;
  const c = b.spriteRect(b.gCasePtr());
  const pt = b.getBallPoint(b.sprite, rawBall ? 10 : b.mapFromUBall(10));
  if (!ptInRect(pt, [c[0] + 0x14, c[1] + 0x14, c[2] - 0x14, c[3] - 0x14])) return false;
  if (Math.abs(b.getSpriteRotation1(b.sprite)) <= 0x4B) return false;
  return [5, 8, 9, 10].some((n) => b.mapFromUNeutral(n) === b.vm.startPose);
}

// StatePerformLocomote 0x004C3CE1 (POST): spin first if facing away near the target; trips, shelf
// knocks, hops; push the targetSprite verb and the gait; tiredness, toy bumps, PopScript, head tracking
function postGait(b, area, p, g, dist, clumsy, walkN, layer, dog) {
  const rng = b.rng;
  const shl30 = b.vm.env.shl30;
  if (b.vm.startPose === b.mapFromUNeutral(1) && b.f3DC4 === 0xC && b.f4B98) {
    const a = b.getAngleBetweenSprites2(g, b.sprite);
    const d = normAngle(b.getSpriteRotation1(b.sprite) - a);
    if (Math.abs(d) > 0x14 && dist < 2 * b.f3E08) {
      b.f4BA0 = a;
      b.f4BA4 = d;
      b.newState(ST_SPIN_ON_A_FOOT);
      return;
    }
  }
  b.f4B98 = 1;
  const free = !b._goalNonInterruptible();
  if (free) {
    const t = (clumsy ? 25 : 10) - cdiv(b.getPetBiorhythm2(8), 12);
    if (crand(rng, 100) < t && walkN && (dog || shl30) && area === 1) {
      if (b.f3DC4 === 0x14 && b.getPetBiorhythm2(8) < 0x19) {
        b.f3DC4 = pickFrom3(b, 0x17, 0x18, 0x18);
      } else if (b.f3DC4 === 0x13) {
        b.newState(ST_TRIP_AND_SKID);
        return;
      }
    }
  }
  if (!b._goalNonInterruptible() && hitsCase(b, clumsy, false) && (b.adjSpecies !== 0 || shl30)) {
    if (crand(rng, 100) < 0x19) {                         // 0x004C3FC9
      b.f3DC4 = 0x3E;
      b.knockRandomToyOffShelf();
      layer = true;
    }
  }
  if (!b._goalNonInterruptible() && dog && hitsCase(b, clumsy, true)) {
    if (crand(rng, 100) < 0x3C) {                         // 0x004C4152
      b.f3DC4 = 0x3E;
      b.gm.addGoal(new GoalToken(GOAL_METASCRIPT, 0x63, b.gCasePtr(), EMPTY, 0x1D0, 0, 0));
      layer = true;
    }
  }
  if (!b._goalNonInterruptible() && !clumsy && b.f3DC4 === 0x14
      && b.getPetBiorhythm2(8) >= JUVENILE_AGE && shl30 && dog) {
    if (crand(rng, 100) < b.mapTraitToRange(5, 0, 10)) b.f3DC4 = 0x19;
  }
  b.pushTargetSprite(g);
  if (b.f3DC4 !== 0) {
    if (layer && b.f3DB8 && shl30) b.startLocomotionLayering(b.f3DBC || b.getPostureLayerToDo());
    else b.stopLocomotionLayering();
    if (b.f3DC0 && b.vm.layeredFramesRemaining(1) === 0) b.pushLayeredUAction(b.f3DC0, 1, 1);
    if (clumsy && dog) {
      if (b._asleep()) {
        b.ev('eyes', 'closed');                           // vslot 0x3C0
        b.pushDogAction(dist < 2 * b.f3E08 ? 0xBC : 0x54A);
      } else if (b.f3DC4 === 4 && crand(rng, 100) < 60) {
        b.f3DC4 = 0;
        b.pushUAction(5);
      } else if (b.f3DC4 === 0xC && crand(rng, 100) < 60) {
        b.f3DC4 = 0;
        b.pushUAction(0xD);
      } else {
        b.pushUAction(b.f3DC4);
      }
    } else {
      b.pushUAction(b.f3DC4);
    }
    b.f4B78 += 1;
  }
  if (b.f3DC4 === 0x13 || b.f3DC4 === 0x14 || crand(rng, 100) < 20) b.petGetsTiredAndHungry(1, 1);
  b.bumpAnyToys();
  const [popped] = b.popScript();
  if (popped) return;
  b.doLocomoteHeadTracking(dist);
  b.f3E24 += 1;
}

// StateSpinOnAFoot::Execute 0x004C4E00 (state 6): turn on the spot toward +0x4BA0 (spin UAction
// 0x25..0x28 by side and size of +0x4BA4) with the rotation fudger aimed at rate 1000
export function stateSpinOnAFoot(b, enter, exit) {
  if (enter) {
    const d = b.f4BA4;
    let ua;
    if (Math.abs(d) > 0x40) ua = d <= 0 ? 0x28 : 0x26;
    else ua = d <= 0 ? 0x27 : 0x25;
    b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x3E8, V_SET_FUDGER_TARGET, 0, b.f4BA0, END);
    b.pushUAction(ua);
  }
  if (exit) {
    b.ev('fudger.reset', FUDGER_ROTATION);
    return;
  }
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) {
    b.f4B98 = 0;
    b.newState(ST_PERFORM_LOCOMOTE);
  }
}

// StateTripAndSkid::Execute 0x004C4F70 (state 7): UAction 0x16; on cue 0xC: 15 % drop what is held,
// random rotation drift (rand % 8 - 4)
export function stateTripAndSkid(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.pushUAction(0x16);
  }
  if (exit) {
    b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0);
    b.vm.f214 = 1;                            // byte +0x214 = 1
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0xC)) {
    if (crand(b.rng, 100) < 15) b.detachSprites(0xA, b.getSpriteRotation1(b.sprite));
    b.vm.f214 = 0;
    b.ev('fudger.setDriftTarget', FUDGER_ROTATION, crand(b.rng, 8) - 4);
  }
  if (r & 1) {
    if (!b.f4B7C) {
      b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0);
      b.vm.f214 = 1;
    }
    b.newState(ST_PERFORM_LOCOMOTE);
  }
}

// StateWaitBelowHorizon::Execute 0x004C5100 (state 8): stand (UAction 1) while the target is below
// the horizon; walk on when it comes back up; after 3 stands, 25 % per stand: give up
export function stateWaitBelowHorizon(b, enter, exit) {
  if (enter) {
    b.pushUAction(1);
    b.doLocomoteHeadTracking(0);
    b.f4B9C = 0;
  }
  if (exit) return;
  const [x, y] = b.getSpriteLocation1(b.f3DD8);
  if (b.areaHorizonAt(x, y) < y) {
    b.resetStack(0, 5);
    b.newState(ST_PERFORM_LOCOMOTE);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  const c = b.f4B9C;
  b.f4B9C = c + 1;
  if (c > 2 && crand(b.rng, 100) < 0x19) {
    b.setPlanStepStatus(4);
    return;
  }
  b.pushUAction(1);
  if (crand(b.rng, 100) < 0x32) b.doLocomoteHeadTracking(0);
  else b.lookAtUser();
  b.popScript();
}

export const STATES = { [ST_LOCOMOTE]: stateLocomote, [ST_PERFORM_LOCOMOTE]: statePerformLocomote,
  [ST_SPIN_ON_A_FOOT]: stateSpinOnAFoot, [ST_TRIP_AND_SKID]: stateTripAndSkid,
  [ST_WAIT_BELOW_HORIZON]: stateWaitBelowHorizon };

// ------------------------------------------------------------------------------------------------
// Plans

// PlanGoToSprite: the screen rect saved at the start (+0x90..+0x9C) differs from now
function screenChanged(b, pt) {
  const [L, T, R, B] = b.screen();
  return pt.f90 !== L || pt.f94 !== T || pt.f98 !== R || pt.f9C !== B;
}

// PlanGoToSprite, a host character with +0x4B9A whose draw rect left the screen: the area saves it
// (SetHostCharacterInfo, PORT: an event), SetShouldIBeDeleted(1), PostMessage (an event)
function petOffscreenLeave(b) {
  if (b.areaSetHostCharacterInfo) b.areaSetHostCharacterInfo();   // area vslot 0xBC (hostchar.js)
  else b.ev('area.setHostCharacterInfo', null);
  b.ev('setShouldIBeDeleted', 1);
  b.setShouldIBeDeleted();
  b.ev('postMessage', 0x85D, 0x84A50000, 0);
  postPhoto(b.pet.run);
}

function hostOffscreen(b) {
  const [L, T, R, B] = b.screen();
  return !rectsOverlap([L, T, R, B], b.spriteRect(b.sprite));
}

// PlanGoToSprite::Execute 0x004F9560 (plan 35). Steps: 0 walk; 1 reward; 2 BounceToRotation(+-0x40);
// 3 dock beside the target
export function planGoToSprite(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    if (pt.sp1 === null) {
      if (pt.sp2 === null) { b.gm.planFailure(); return; }
      pt.sp1 = pt.sp2;
    }
    pt.status = 1;
    [pt.f90, pt.f94, pt.f98, pt.f9C] = b.screen();
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    if (pt.a28 === 1) {
      b.vm.headTrackAcuteness = 4;                       // +0x303C
      b.f3D6C = 0x20;
    }
    b.f3D60 = pt.a2c;
    if (pt.a30 !== -1) b.f3D81 = pt.a30 !== 0 ? 1 : 0;
    b.f3D81 = 1;                                         // overwritten (kept)
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1) {
    if (b.amIHostChar() && b.f4B9A && hostOffscreen(b)) petOffscreenLeave(b);
  } else if (s === 2) {
    if (b.amIHostChar() && b.f4B9A && hostOffscreen(b)) petOffscreenLeave(b);
    else if (pt.a28 === -3) { b.gm.setupGoToStep(pt, 8); return; }
    else if (pt.a28 === -4) { b.gm.setupGoToStep(pt, 0xC); return; }
  } else if (s === 4 || s === 10 || s === 14) {
    const g = b.gm.activeGoalToken();
    b.handleRewarded(g.sp1);                             // vslot 0x8A4(sp1, empty, 1, 0)
    b.gm.planSuccess();
    return;
  } else if (s === 8) {
    b.bounceToRotation1(pickFrom2(b, 0x40, -0x40));
  } else if (s === 12) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                  // Fudger::SetFudgerNow
    let [x, y] = b.getSpriteLocation1(pt.sp1);
    x += rand2(b, 10, 0x14);
    y += rand2(b, 10, 0x14);
    if (b.isPointAboveHorizon1(x, y)) {
      b.bounceToRotation1(normAngle(b.getSpriteRotation1(pt.sp1) + 0x80));
    } else {
      b.f4AF0.place(x, y);
      b.f3CB8 = b.mapFromUBall(0x18);
      b.bounceDockToSprite2(b.f4AF0, -1);
    }
  }
  if (before !== pt.plan) return;
  if (b.amIHostChar() && b.f4B9A && cRem(pt.step, 4) === 1 && screenChanged(b, pt)) {
    b.gm.planFailure();
    return;
  }
  const ph = cRem(pt.step, 4);
  if (ph === 2) {
    pt.status = 5;
    b.gm.updatePlan(pt);
  } else if (ph === 3) {
    b.gm.planFailure();
  }
}

export const PLANS = { [PLAN_GO_TO_SPRITE]: planGoToSprite };

// ------------------------------------------------------------------------------------------------
// Goals

// GoalGoToSprite::Filter 0x004DC390: returns 0 (added explicitly only)
export function goalGoToSpriteFilter(b, context, event, sp1, sp2) { return null; }

// GoalGoToSprite::Execute 0x004DC3A0: status 0 -> plan 35 with the goal's sprites, a28 = 1, a2c =
// the goal's a28 (0 or -1 -> +0x3E08 / 2), a30 = 1; status 3 / 4 -> the active goal's status 5
export function goalGoToSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    const pt = g.pt;
    pt.plan = PLAN_GO_TO_SPRITE;
    pt.sp1 = g.p1;
    pt.sp2 = g.p2;
    pt.a28 = 1;
    pt.a2c = g.a28 !== 0 && g.a28 !== -1 ? g.a28 : cdiv(b.f3E08, 2);
    pt.a30 = 1;
  } else if (g.status > 2 && g.status <= 4) {
    b.gm.activeGoalToken().status = 5;
  }
}

export const GOAL_FILTERS = { [GOAL_GO_TO_SPRITE]: goalGoToSpriteFilter };
export const GOAL_EXECUTES = { [GOAL_GO_TO_SPRITE]: goalGoToSpriteExecute };

// ------------------------------------------------------------------------------------------------
// py's `import locomote as _LM`: LocomoteMixin's members (accessors included)
// override Brain's, and the registries get the walking states, PlanGoToSprite and GoalGoToSprite.
export function installLocomote(cls, registries = {}) {
  const proto = cls.prototype;
  const src = LocomoteMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_FILTERS: gf, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (gf) Object.assign(gf, GOAL_FILTERS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
