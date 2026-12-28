// The pet brain, first slice: StateMachine (+0x3D08), PetSprite::NewState, UAction mapping, StateMetascript / StateCatMoment,
// PlanMetascript / PlanCatMoment, GoalIdle / GoalPause, LookAroundAtToys. Field names carry the
// PetSprite offset. The RunUpdate sensors are petsensors.js, installed on Brain at the end.
import { timeGetTime } from './petmath.js';
import * as SS from './spritesearch.js';
import * as hold from './hold.js';
import { areaAdjRegions } from './xregion.js';
import { installSensors, SensorsWorld, brainOf } from './petsensors.js';
import { installLocomote, normAngle, projectPoint, ptToPtAngle, NO_ANGLE, cdiv as lmCdiv } from './locomote.js';
import { installFilters, GOAL_FILTERS as GF_FILTERS, getOtherSuitablePet } from './goalfilters.js';
import { installCase, initPetSpriteTail } from './petcase.js';
import { installGoalExec } from './goalexec.js';
import { installGoalSolo } from './goalsolo.js';
import { installGoalLedge } from './goalledge.js';
import { installHand } from './pethand.js';
import { installGoalEvent } from './goalevent.js';
import { installGoalMisc } from './goalmisc.js';
import { installGoalSocial } from './goalsocial.js';
import { installGoalFace } from './goalface.js';
import { installGoalRival } from './goalrival.js';
import { installGoalLove } from './goallove.js';
import { installGoalVoice } from './goalvoice.js';   // VOICE
import { installGoalPaint } from './goalpaint.js';
import { installBorn } from './born.js';
import { installGoalTricks } from './goaltricks.js';
import { installGoalMore } from './goalmore.js';
import { installGoalSolo2 } from './goalsolo2.js';
import { installGoalCarry } from './goalcarry.js';
import { installGoalInfant } from './goalinfant.js';
import { installGoalPet2 } from './goalpet2.js';
import { installGoalSsv } from './goalssv.js';
import { installPetBasket } from './petbasket.js';
import { installHost } from './hostchar.js';
import { makeDirtHere } from './digsprites.js';
import { installPersonality, rngState } from './personality.js';
import { PetzInfo, timeNow } from './petinit.js';
import { GoalManager, GoalEntry, PlanEntry, Registry, GOAL_BYTES, percentChance, rand2, areWeAsleep,
  GoalToken, SpritePair, dllState } from './goalmanager.js';
import { setSpeed as cursorSetSpeed, setAngle as cursorSetAngle } from './cursorsprite.js';

export const UACTION_N = 0x2D8;
const UA_BREED_LO = 0x26C, UA_BREED_HI = 0x2D8;
export const LIBRARY_BASE = 100000;
export const ST_METASCRIPT = 1, ST_PRE_EXIT_PET_DOOR = 0x0E, ST_EXIT_PET_DOOR = 0x10, ST_CAT_MOMENT = 0x33;
export const ST_LOOK_AROUND_AT_TOYS = 0x23;
export const PLAN_CAT_MOMENT = 12, PLAN_METASCRIPT = 54, PLAN_LOOK_AROUND_AT_TOYS = 48;
export const GOAL_IDLE = 44, GOAL_PAUSE = 69, GOAL_LOOK_AROUND_AT_TOYS = 52;
const GOAL_CARRY_PET = 10;
export const PET_SOUND_RESET = [2, 0x11, 0x18, 0x1E, 0x20];
export const EMPTY = null;          // g_EmptySprite
export const CURSOR = 'cursor';     // g_CursorSprite
export const CASE = 'case';         // g_Case_ptr 0x00643E2C

// s_registeredStates names
export const STATE_NAMES = [
  "State", "StateMetascript", "StateMaltoscript", "StateLocomote", "StatePerformLocomote",
  "StateNewbornCrawl", "StateSpinOnAFoot", "StateTripAndSkid", "StateWaitBelowHorizon", "StateHeld",
  "StateDropped", "StateGimmeSpace", "StateSleepWalk", "StateEnterPetDoor", "StatePreExitPetDoor",
  "StateWaitBehindPetDoor", "StateExitPetDoor", "StateDroppedInBasket", "StateBlendDock", "StateBounceDock",
  "StateSkidorJumpDock", "StateBounceContactDock", "StateCarryPetDock", "StateBounceToRotation",
  "StatePickUpSprite", "StateDropSprite", "StateThrowSprite", "StateRegrabSprite", "StateJumpOnAndRideSprite",
  "StateLeanOnLedge", "StatePreStalking", "StateCatStalking", "StatePouncing", "StateSnagPouncing",
  "StateSnagHanging", "StateLookAroundAtToys", "StateEatCapturedSprite", "StateEatDrinkFromBowl",
  "StateEatFromHand", "StateJumpIntoBasket", "StatePeekFromBasket", "StateEndPeekFromBasket",
  "StateJumpOutOfBasket", "StatePrepareForJump", "StateJumpToEdge", "StateCrawlUpEdge",
  "StateCrawlAlongCeiling", "StateJumpToLedge", "StateBeOnLedge", "StateDroppedOntoLedge",
  "StateCatJumpToCeiling", "StateCatMoment", "StatePetting", "StateMayEndPetting", "StateAfterPetting",
  "StateUpsetPetting", "StateTuggingToSnagging", "StateStealToyAttempt", "StateTugger", "StateTuggee",
  "StateTugEnd", "StateUserTugToyTugging", "StateSwatting", "StateMayEndSwatting", "StateSprayed",
  "StatePotatoBug", "StatePainted", "StateSucklingStand", "StateSucklingOnBack", "StateMounter",
  "StateSniffer", "StateContactee", "StateConceive", "StateWrestler", "StateWrestlee", "StateWrestleSwitch",
  "StateNipper", "StateNippee", "StateNipToWrestle", "StateTosser", "StateTossee", "StateTosseeCatch",
  "StateCatFighter", "StateCatFightee", "StateCatFightEnd", "StateFailSafeState",
];

// s_registeredGoals names
export const GOAL_NAMES = [
  "ActNeglected", "AdoptionKitFaceoff", "AdultAndChildTogether", "AffectionToCursor", "BattEyes", "BeOnLedge",
  "BondWithBuddy", "BringSpriteToSprite", "BringToyInShame", "BurySprite", "CarryPet", "CatFight", "CatNap",
  "ChaseFlirt", "ChaseSprite", "ChewOnSprite", "CircleTogether", "ClimbWall", "Clothed", "ComfortPet",
  "DealWithEnemy", "DefendMe", "DefendToy", "DigUpSprite", "Eat", "Emotional", "EnterPetDoor",
  "ExploreOceanWaves", "FierceInfant", "FollowSprite", "GiveGiftSolo", "GivingGiftsTogether",
  "GoToOpenFullscreenArea", "GravityGame", "GreetPet", "GoToSprite", "GreetNewSpecies", "GreetUser", "Groom",
  "GroomCapturedSprite", "GroomOther", "Hairball", "HoardSprites", "HostPassThrough", "Idle", "IdleWithPet",
  "InBasket", "Insanity", "InvestigateSprite", "JumpThroughHoop", "LickNoses", "Lonely", "LookAroundAtToys",
  "LookAtLover", "LoveEyes", "LureMouse", "MarkTerritory", "Mate", "Metascript", "Mothering",
  "MotheringGroom", "MountSprite", "Naughty", "Nesting", "NewbornWriggle", "NipAtPet", "Nudged", "Nurse",
  "Painted", "Pause", "PlayFetch", "PlayWithSprite", "PostMating", "PropUsed", "PushWithNose", "PutToBed",
  "ReactToSound", "ReactToYesNo", "RideOnSprite", "RollOnGround", "RunAround", "RunAwayFlirt",
  "RunAwayFromSprite", "ScarePet", "SharpenClawsOnSprite", "ShowOff", "SinkDrink", "Sleep", "SleepTogether",
  "SleepWalk", "SniffPet", "SniffSprite", "SnubSprite", "Sprayed", "SpraySprite", "SSBringProp", "SSIdle",
  "StalkAttackSprite", "StealToy", "SuckleSprite", "SunYourself", "SwitchSprite", "TossSpriteWithPet",
  "TrainTricks", "TugOnSprite", "VoiceBringSprite", "WatchClouds", "WatchObject", "WrestlePet",
];

// s_registeredPlans names
export const PLAN_NAMES = [
  "ActNeglected", "AdoptionKitFaceoff", "AffectionToCursor", "AmbushPet", "BattEyes", "BeOnLedge",
  "BringSpriteToSprite", "BringToyInShame", "BounceOffShelf", "CaptureSprite", "CarryPet", "CatFight",
  "CatMoment", "CatNap", "ChaseFlirt", "ChaseSprite", "ChewOnSprite", "CircleTogether", "ClimbWall",
  "ComfortPet", "DefendMe", "DefendToy", "Dig", "DropZone", "EatCapturedSprite", "EatDrinkFromBowl",
  "Emotional", "EnterPetDoor", "ExploreOceanWaves", "FierceInfant", "FollowSprite", "GetFaceToFace",
  "GivingGifts", "GoToOpenArea", "GoToOpenFullscreenArea", "GoToSprite", "GroomCapturedSprite",
  "GuardSprites", "Hairball", "HideBehindSprite", "HoardSprites", "InBasket", "Insanity", "InvestigateSprite",
  "JumpThroughHoop", "JumpToCeiling", "LeanOnLedge", "Lonely", "LookAroundAtToys", "LookAtLover", "LureMouse",
  "Maltoscript", "MarkTerritory", "Mate", "Metascript", "Mothering", "MountSprite", "NaughtyHideAllToys",
  "NaughtyMetascript", "NaughtyMakeAMess", "NewbornCrawl", "NipAtPet", "Nudged", "Nurse", "Painted",
  "PickUpSprite", "PlayFetch", "PlayWithCapturedSprite", "PostMating", "PotatoBug", "PushWithNose",
  "PutToBed", "ReactToSound", "RideOnSprite", "RollOnGround", "RunAround", "RunAwayFlirt",
  "RunAwayFromSprite", "ScarePet", "SharpenClawsOnSprite", "SinkDrink", "SleepOnSprite", "SleepTogether",
  "SleepWalk", "SnagHangFromSprite", "SniffPet", "SniffSprite", "SnubSprite", "SnubSpriteFinicky", "Sprayed",
  "SpraySprite", "SSBringProp", "SSIdle", "StalkAttackSprite", "StealToy", "SuckleSprite", "SunYourself",
  "SwatSprite", "SwitchSprite", "TossSpriteWithPet", "TrickBounceOnSprite", "TrickFetchSprite",
  "TrickPerformLeftOrRight", "TrickPerformMetascript", "TrickPreWait", "TrickSlideOnWall", "TrickToyBalance",
  "TugOnSprite", "WantAttention", "WatchClouds", "WrestlePet",
];

// The Brain's tables for a pet: io.exeTables (exe_tables.json) + its breed's breed_uactions.json
// entry. lnz: 'Catz/Calico/LNZ/CA.lnz' -> breed 'Catz/Calico'.
export async function brainTables(io, lnz) {
  const parts = lnz.replace(/\\/g, '/').split('/');
  const i = parts.indexOf('LNZ');
  const key = `${parts[i - 2]}/${parts[i - 1]}`;
  if (!io.breedUactions) io.breedUactions = await io.fetchJson('breed_uactions.json');
  const t = io.exeTables;
  return { uaCat: t.uaCat, uaDog: t.uaDog, petSound: t.petSound, breed: io.breedUactions[key], key };
}

// (rand() >> 2) % n
export const crand = (rng, n) => (rng.rand() >> 2) % n;

// The regions of the run's area (one set for all its pets)
function areaAdj(run) {
  if (!run._areaAdj || run._areaAdj[0] !== run.sc) run._areaAdj = [run.sc, areaAdjRegions(run.sc)];
  return run._areaAdj[1];
}

// StateMachine 0x0046B070
export class StateMachine {
  constructor(dispatch, clock = () => 0) {
    this.dispatch = dispatch;
    this.clock = clock;
    this.cur = 0; this.next = 0;
    this.history = new Array(10).fill(0);
    this.time = 0;
    this.entering = false;   // +0x40
    this.exiting = false;    // +0x41
  }

  // BaseNewState 0x0046B110
  baseNewState(s) {
    if (!this.entering) {
      this.exiting = true; this.next = s;
      this.dispatch(false, true);
      this.exiting = false;
      this.history = [s, ...this.history.slice(0, 9)];
      this.time = this.clock();
      this.cur = s;
      this.entering = true;
      this.dispatch(true, this.exiting);
      this.entering = false;
      return;
    }
    this.entering = false; this.exiting = true; this.next = s;
    this.dispatch(false, true);
    this.exiting = false; this.entering = true;
    this.history = [s, ...this.history.slice(0, 9)];
    this.cur = s;
    this.dispatch(this.entering, this.exiting);
    this.entering = false;
  }

  // UpdateState 0x0046B1F0
  updateState() { this.dispatch(this.entering, this.exiting); }
}

export class Brain {
  // pet: petsprite.js PetSprite; tables: {uaCat, uaDog, petSound} (exe_tables.json) + breed
  // (the pet's breed_uactions.json entry)
  constructor(pet, tables, gm = null) {
    this.pet = pet;
    this.vm = pet.vm;
    this.rng = pet.run.rng;
    this.catUa = tables.uaCat; this.dogUa = tables.uaDog;
    this.petSound = tables.petSound; this.breedUa = tables.breed;
    this.gm = gm;
    this.sm = new StateMachine((en, ex) => this.dispatch(en, ex));
    this.adjSpecies = pet.species === 1 ? 0 : 1;
    // the genome and attitudes (personality.js). PORT: a new pet's, on a stream of its own
    // seeded with the scene stream's state (which is not drawn)
    this.initPersonality(tables.key ?? null, rngState(this.rng));
    // the VM's sprite token 3 (GetSpritePtrFromGenericType 0x0052FBA0): GetOtherSuitablePet
    // (vslot 0x428), asked at every use
    pet.vm.env.otherFn = () => this.getOtherSuitablePet();
    pet.vm.env.adultFn = () => this.canISoundAdult();
    this.f4B34 = 0; this.f4B20 = EMPTY; this.f4B30 = EMPTY; this.f4B98 = 0; this.f4B99 = 0;
    this.f4B9A = 0; this.f3EA4 = 0; this.f4B7C = 0; this.f4AD0 = null; this.f48D0 = null;
    this.f3E90 = 0; this.f3E94 = 0; this.f3E98 = 0; this.f4B78 = 0;
    this.f4B88 = [0, 0, 0, 0]; const [L, T, R, B] = pet.run?.playpen ?? [0, 0, 0, 0];
    this.f3CCC = [((R - L) >> 1) + L, ((B - T) >> 1) + T];      // the head target point (InitPetSprite 0x0054D355)
    this.newborn = false; this.infant = false; this.adult = true; this.f4904 = -1;
    // StateLookAroundAtToys: GetAllToys' list (+0x48E4 / +0x48E8), the index looked at (+0x4BA0)
    this.toys = []; this.f4BA0 = 0;
    // the GoalManager's pet interface; PORT values
    this.sprite = pet.s; this.cursorSprite = CURSOR;
    // (userGrabSprite is the run's, pethand.js: a new pet leaves what the user holds alone)
    // g_ShlGlobals: the run's (petcase.js ShlGlobals) when it has a case. PORT: else the
    // GoalManager's few bytes (no screen saver; +0x274 = 2 playscene mode)
    this.shl = (pet.run.session ?? null) !== null || (pet.run.case ?? null) !== null ? pet.run.shl : { b2B: 0, b2DA: 0, f274: 2, f4D8: 0 };
    this.petzinfo = Object.assign(new PetzInfo(), { f4: 0 });   // (a test pet's)
    // PetzInternals at +0x3E08 (PetzInternals::Init 0x0054CD80)
    this.f3E20 = 0; this.f3E08 = 0x82; this.f3E34 = 0; this.f3E38 = 0; this.f3E39 = 0; this.f3E3C = 0;
    this.f3E84 = 0; this.f3E9C = 0x2A; this.f3EA0 = 0; this.f3ED4 = 0; this.f3ED8 = 0;
    // PORT: Init's +0xD1 byte = percentChance(5) in the PetSprite ctor is not drawn
    this.f3DC0 = 0; this.f3B70 = 0; this.f4914 = 0; this.f4916 = 0; this.f4917 = 0; this.f4918 = 0;
    this.f491A = 0; this.f492C = 0; this.f4910 = 0;
    this.f3EF8 = 0; this.f3310 = -1; /* ScriptSprite::ScriptSprite 0x00456972 */ this.f4AF0 = null; this.f4B80 = [0, 0];
    this.f338C = 0; this.f3389 = 0; this.f3CE8 = -1;
    this.f3B8C = null; this.f3B90 = -1; this.f3F08 = null;
    this.f3E10 = 0;                                  // GetShouldIDoHorizon off (pet-door exit)
    this.caseInitFields();                           // petcase.js CaseMixin: the door states' fields
    this.initLocomote();                             // locomote.js
    this.initSensors();                              // petsensors.js (LoadPetBiorhythms draws)
    this.initGoalExec();                             // goalexec.js (no draws)
  }

  // A GoalManager with the registry, then: with a case in the run (run.case, petcase.js),
  // InitPetSprite 0x0054CF90's tail: the pet comes out of the pet door (states 0xE / 0xF / 0x10);
  // without one (PORT), the pet as if it had just come out: state 0x10 ExitPetDoor not entered and
  // SetGoalProcessing(true) as at the end of StateExitPetDoor.
  start(clock = null, wasOut = false) {
    const run = this.pet.run;
    const tickClock = clock || (() => timeNow(run));                       // PORT: time(NULL), 30 ms ticks
    this.sm.clock = () => Math.trunc(timeGetTime(run) / 17);
    this.gm = new GoalManager(makeRegistry(), tickClock);
    this.f3ED0 = tickClock();                                              // PetzInternals::Init 0x0054CD80
    this.gm.initGoalManager(this);
    if ((run.case ?? null) !== null || (run.session ?? null) !== null || this.pet.hostChar || this.shl?.f2B) {     // InitPetSprite's tail (a host has no door; a Trn's run no case)
      initPetSpriteTail(this, wasOut);
      return;
    }
    this.sm.cur = ST_EXIT_PET_DOOR;
    this.gm.setGoalProcessing(true);
  }

  // PetSprite::RunUpdate 0x0054E9A0 after its AlpoSprite::RunUpdate 0x005217F0 (pethand.js
  // alpoRunUpdate, called before this one); the sensors up to the second HandleEvents (petsensors.js
  // runSensorsPre, false on the +0x492C early return), UpdateEmotions, the GoalManager, the
  // StateMachine, HandleCaseZSort, UpdateShiftSprite (vslot 0x108, 0x0054ECE5; goalexec.js),
  // then the +0x330C check and +0x4910 = 0.
  runUpdate() {
    if (!this.runSensorsPre()) return;
    this.runEmotions();
    this.gm.updateGoals();
    this.sm.updateState();
    this.handleCaseZSort();
    if (this.updateShiftSprite) this.updateShiftSprite();
    this.runSensorsTail();
  }

  // A bare Brain's answers; the modules installed below replace them all (what a session gets)
  handleEvents() {}               // vslot 0x780 0x0049BE40
  handleVoiceRecognition() {}     // vslot 0x610 0x0056C3D0
  handleSocialAwareness() {}      // vslot 0x5E0 0x00513B30
  handleUserTugging() {}          // vslot 0x4E4 0x004BBD70
  handlePetting() {}              // vslot 0x4E8 0x004BBFC0
  handleBiorhythms() {}           // vslot 0x4E0 0x004BB870
  updateEmotions() {}             // EmotionManager::UpdateEmotions 0x0049B3D0
  handleCaseZSort() {}            // vslot 0x4DC 0x004BB0D0
  carryBaby() { return false; }   // PetSprite::CarryBaby 0x0051DDF0: born.js
  biorhythm() { return 0x32; }    // XBrain i's value: petsensors.js
  amIOverlappingWithSprite1() { return false; }   // vslot 0x374: goalexec.js

  // PetSprite::HandleMiscEnvironment 0x004BB060 (vslot 0x4D8)
  handleMiscEnvironment() {
    if (this.f3B70 === -30000 && this.f3F08 === null && this.isShelfHere() && !this.amIOverlappingWithSprite1(this.caseSprite())) {
      this.setZ(0x32);   // the sort's too
    }
    if (this.f4918) { this.pushEvent(0x17, EMPTY, EMPTY); this.f4918 = 0; }
  }

  // PetSprite::HandleMiscLayering 0x004BAD70 (vslot 0x4F0)
  handleMiscLayering() {
    const vm = this.vm;
    this.handleBlinking();
    if (this.f3DC0 && !vm.layeredFramesRemaining(1)) this.pushLayeredUAction(this.f3DC0, 1, 1);
    if (this.f3EA0 && !vm.layeredFramesRemaining(0)) this.pushLayeredUAction(0x267 + (this.f3EA0 !== 1 ? 1 : 0), 1, 0);
    if (this.f3E9C > 0) {
      this.f3E9C -= 1;
    } else {
      if (!vm.layeredFramesRemaining(0) && percentChance(this, 25) && this.f3E84 !== 100 && !areWeAsleep(this)) {
        if (percentChance(this, 50) && (this.adjSpecies !== 0 || vm.env.shl30)) this.pushLayeredUAction(0x20B, 1, 0);
        else if (vm.nbs.head[1] === 0) this.pushLayeredUAction(0x20C, 1, 2);      // BallState+0x58
      }
      this.f3E9C = 0x3C + crand(this.rng, 200);
    }
    if (this.f4914) {
      this.pushLayeredUAction(0x263, rand2(this, 1, 2), 0);
      this.pushLayeredUAction(0x264, 1, 0);
      this.f4914 = 0;
    }
  }

  // PetSprite::HandleBlinking 0x004BAF00 (vslot 0x4D4): the eyelids (BallState +0x70 / +0x74)
  handleBlinking() {
    const lids = this.vm.nbs.lids;
    if (this.f3E34 > 0) { this.f3E34 -= 1; return; }
    if (!this.f3E38) {
      this.f3E3C = lids[1];
      lids[0] = lids[1] = 100;
      this.f3E34 = 2 + crand(this.rng, 2);
      this.f3E38 = 1;
      return;
    }
    lids[0] = lids[1] = this.f3E3C;
    this.f3E38 = 0;
    this.f3E34 = 0x1E + crand(this.rng, 100);
    if (this.f3E39 && this.vm.env.shl30 && !areWeAsleep(this)) {
      this.mapAndPlayPetSound(10);
      if (percentChance(this, 50)) this.f3E34 *= 2;
      if (percentChance(this, 5)) this.f3E39 = 0;
      return;
    }
    if ((this.biorhythm(1) >= 0x62 || this.biorhythm(2) >= 0x5A) && percentChance(this, 10)) this.mapAndPlayPetSound(4);
  }

  // -- the GoalManager's pet interface (attitudeTowardsGoal: personality.js)
  isSpriteInContainer1(sp) { return SS.isSpriteInContainer(this, sp); }          // vslot 0x35C
  mapFromUBall(n) { return this.pet.mapFromUBall(n); }
  detachSprites(a, b) { this.ev('detachSprites', a, b); }   // vslot 0x3A4
  getDistanceToSprite1(sp) { return SS.getDistanceToSprite(this, sp); }          // vslot 0x318
  getWhatThisSpriteIsHolding1(sp) { return SS.getWhatThisSpriteIsHolding(this, sp); }   // vslot 0x344
  myGet1AlpoByAdj(recurse, host, ...terms) { return SS.myGet1AlpoByAdj(this, recurse, host || null, ...terms); }   // vslot 0x384
  getPetBiorhythm2() { return 0x32; }                  // vslot 0x718
  amIHostChar() { return false; }
  getAnyOffEdgePoint() { return [0, 0]; }
  targetSpriteVslot38() {}
  findPetByDependentId() { return null; }
  getSpriteRotation1() { return 0; }                 // CharacterSprite::GetSpriteRotation1 0x0052F2C0: locomote.js

  // -- what the sensors call, unless locomote.js is installed
  getTraitValue() { return 50; }                       // personality.js
  getTraitValue2(sp, trait) { return this.getTraitValue(trait); }   // 0x00531BB0 (vslot 0x418)
  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414)
  mapTraitToRange(trait, lo, hi) {
    const v = this.getTraitValue(trait);
    if (hi > lo) return Math.trunc((hi - lo) * (v * 0.01)) + lo;
    return Math.trunc((lo - hi) * (1.0 - v * 0.01)) + hi;
  }
  // sp vslot 0x28 GetDrawRect (+0x140); the cursor's: the run's cursor sprite (SS.cursorRect)
  spriteRect(sp) {
    if (sp === this.sprite) return [...this.pet.s.rect];
    if (sp === CURSOR) return SS.cursorRect(this);
    if (sp !== null && typeof sp === 'object' && 'rect' in sp) return [...sp.rect];
    return [0, 0, 0, 0];
  }
  // XSprite::GetDrawPoint 0x0045D180 (C division)
  drawPointOf(sp) {
    const r = this.spriteRect(sp);
    return [Math.trunc((r[0] + r[2]) / 2), Math.trunc((r[1] + r[3]) / 2)];
  }
  // CharacterSprite::GetSpriteLocation1 0x0052E630 (vslot 0x31C); the minimized shelf's stand-in
  // sprite is NULL (PORT: no case in a playscene)
  getSpriteLocation1(sp) {
    if (sp === null) return this.drawPointOf(this.sprite);
    if (this.isSpriteInShelf1(sp) && this.isShelfMinimized()) return this.drawPointOf(null);
    return this.drawPointOf(sp);
  }
  // CharacterSprite::GetSpriteDrawRect1 0x0052E920 (vslot 0x32C): NULL -> the cursor's rect
  getSpriteDrawRect1(sp) {
    if (sp === null) return SS.cursorRect(this);
    if (this.isSpriteInShelf1(sp) && this.isShelfMinimized()) {
      const [x, y] = this.drawPointOf(null);
      return [x - 10, y - 10, x + 10, y + 10];
    }
    return this.spriteRect(sp);
  }
  // CharacterSprite::IsSpriteInShelf1 0x0052ECA0 (vslot 0x34C)
  isSpriteInShelf1(sp) {
    if (sp === null) return false;
    const obj = typeof sp === 'object';
    if (obj && sp.mouse) return sp.state === 1;
    if (!this.isShelfHere()) return false;
    return obj && !!sp.in_case;
  }
  // sp vslot 0x270 IsThisAPet
  isThisAPet(sp) { return sp === this.sprite || (sp !== null && typeof sp === 'object' && sp.pet != null); }

  ev(...a) {
    this.vm.events.push(['brain', ...a]);
    if (this.vm.fudge) this.vm.fudge.brainEvent(a);    // petfudge.js: the pet's own fudger calls
  }

  // PetSprite::Dispatch 0x0054EE60
  dispatch(enter, exit) {
    let fn = STATES[this.sm.cur];
    if (!fn && this.sm.cur >= STATE_NAMES.length) fn = dllState(this.pet.run, this.sm.cur)?.execute;   // a DLL's state
    if (!fn) { if (enter) this.ev('state.unported', this.sm.cur); return; }
    fn(this, enter, exit);
  }

  // PetSprite::NewState 0x0054ED90: BaseNewState, then, but for the states 9, 0xA, 0x11 and 0x22, a pet left
  // tilted (BallState +0x44) or rolled (+0x48) is righted over 5 frames, its swing (+0x3358) dropped
  newState(s) {
    this.ev('newState', s);
    this.sm.baseNewState(s);
    if ([9, 0xA, 0x11, 0x22].includes(s)) return;
    const { tilt, roll } = this.vm.nbs;
    if (!tilt && !roll) return;
    this.vm.swing = null;                                // [0x3364]
    if (tilt) this.ev('fudger.alignOverSteps', 0x350, 0, 5);
    if (roll) this.ev('fudger.alignOverSteps', 0x298, 0, 5);
  }

  // PetSprite::PopScript 0x0054F090 -> [alreadyPopped, result]
  popScript() {
    const r = this.vm.petPopScript(this.pet.run.tick);
    return r === null ? [true, 0] : [false, r];
  }

  setPlanStepStatus(s) {
    if (this.gm) this.gm.setPlanStepStatus(s); else this.ev('planStepStatus', s);
  }

  // MapFromUAction 0x0051A470. No bounds check: -1 (a plan without a movement) reads the int before the table, for a dog the
  // cat table's last, 0; for a cat the address of a string (0x0062A950), no action at all (OB-610)
  mapFromUAction(ua) {
    if (ua === -1 && this.adjSpecies !== 0) return 0;
    if (ua >= UA_BREED_LO && ua < UA_BREED_HI) return this.breedUa[ua - UA_BREED_LO];
    return (this.adjSpecies === 0 ? this.catUa : this.dogUa)[ua];
  }

  // PushLayeredUAction 0x0051A5B0
  pushLayeredUAction(ua, repeat, layer) {
    const a = this.mapFromUAction(ua);
    if (a === -1) { this.ev('log', `Un-mapped action couldn't be layered: ${ua}`); return; }
    this.vm.pushLayeredAction(a, -1, repeat, layer, -1);
  }

  // +0x3B8C / +0x3B90 as the scene's z sort reads them (the sprite's zfix, an id, and zmode): at once,
  // since another pet that is updated later in the frame may set or clear them
  toZSort() {
    const sp = this.sprite ?? null, t = this.zfixObj ?? null;
    if (sp === null || typeof sp !== 'object') return;
    sp.zfix = t !== null && typeof t === 'object' ? t.id : null;
    sp.zmode = t !== null ? this.zfixMode : null;
  }
  get f3B8C() { return this.zfixObj; }                // the object of the z fix's XTSmartPtr +0x3B80
  set f3B8C(sp) { this.zfixObj = sp; this.toZSort(); }
  get f3B90() { return this.zfixMode; }
  set f3B90(mode) { this.zfixMode = mode; this.toZSort(); }
  get f3B80() { return this.f3B8C; }                  // XTSmartPtr +0x3B80: its sprite is +0x3B8C
  set f3B80(sp) { this.f3B8C = sp; }
  // MapPetSound 0x0050B6C0
  mapPetSound(t) {
    const adult = this.vm.handleCallbacks(1, 0) !== 0;
    if (!(t >= 1 && t < this.petSound.length)) return 0;
    return this.petSound[t][adult ? 1 : 0];
  }

  // MapAndPlayPetSound 0x0050B640
  mapAndPlayPetSound(t) {
    if (this.vm.layeredFramesRemaining(0) > 0) {
      if (!PET_SOUND_RESET.includes(t)) return;
      this.vm.resetLayeredAction(0);
    }
    this.pushLayeredUAction(this.mapPetSound(t), 1, 0);
  }

  // PushUAction 0x0051A410
  pushUAction(ua) {
    let a = this.mapFromUAction(ua);
    if (a === -1) {
      this.ev('log', `Un-mapped action couldn't be layered: ${ua}`);
      a = this.adjSpecies ? 0x111 : 0x14A;
    }
    this.vm.pushStoredAction(a, -1);
  }

  knownAction(a) {
    return (a >= 0 && a < this.vm.actions.length) || (a >= LIBRARY_BASE && a < LIBRARY_BASE + this.libraryCount());
  }
  // +0x33B0: the downloaded records' count (the file's record count; UnloadDownloadedScripts empties it)
  libraryCount() { return this.vm.dlSize; }
  // PetSprite::CanISoundAdult 0x0051B2A0 (vslot 0x8E0)
  canISoundAdult() {
    const age = this.getPetBiorhythm2(8), cat = this.getAdjValue(1) === 0, soft = cat && this.vm.env.shl30 !== 0;
    const lo = soft ? 12 : 30, hi = cat ? 30 : 42;
    if (age < lo) return false;
    if (age > hi) return true;
    return percentChance(this, Math.trunc((age - lo) * 100 / Math.max(hi - lo, 1))) || (soft && percentChance(this, 50));
  }

  // the ScriptSprite's downloaded-scripts bytes (scriptvm.js), as the GoalManager reads them
  get f31F8() { return this.vm.nbs.rot; }                             // +0x31F8: the next BallState's rotation (+0x31B8 + 0x40)
  set f31F8(v) { this.vm.nbs.rot = v; }
  get f3384() { return this.vm.tracked; }                             // +0x3384: the sprite the head or the eyes follow
  set f3384(v) { this.vm.tracked = v; }
  get f338C() { return this.vm.dlCount; }                             // +0x338C
  set f338C(v) { this.vm.dlCount = v; }
  get f3388() { return this.vm.dlSafe; }                              // +0x3388
  set f3388(v) { this.vm.dlSafe = v; }
  get f3389() { return this.vm.dlRemove; }                            // +0x3389 m_HasRemoveDownloadActionReqest
  set f3389(v) { this.vm.dlRemove = v; }

  // PushCatAction 0x0051A4D0
  pushCatAction(a) {
    if (this.adjSpecies !== 0) return;
    this.vm.pushStoredAction(this.knownAction(a) ? a : this.catUa[1], -1);
  }
  pushDogAction(a) {                                                  // PORT: as PushCatAction
    if (this.adjSpecies !== 1) return;
    this.vm.pushStoredAction(this.knownAction(a) ? a : this.dogUa[1], -1);
  }
  resetStack(kind, keep) { this.vm.resetStack(kind, keep); }

  // PlayUAction4 0x0048F6A0
  playUAction4(ua, flag, sp1, sp2, reset) {
    this.f4B34 = ua; this.f4B20 = sp1; this.f4B30 = sp2; this.f4B98 = flag ? 1 : 0;
    if (reset) this.resetStack(0, 5);
    this.newState(ST_METASCRIPT);
  }
  // PlayCatAction4 0x0048F400
  playCatAction4(a, flag, sp1, sp2) {
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.f4B34 = 0; this.f4B20 = sp1; this.f4B30 = sp2;
    this.pushCatAction(a);
    this.newState(ST_METASCRIPT);
  }
  // PlayDogAction4 0x0048F4E0
  playDogAction4(a, flag) {
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.f4B34 = 0;
    this.pushDogAction(a);
    this.newState(ST_METASCRIPT);
  }
  // CatMoment0 0x0048E670
  catMoment0() { this.resetStack(0, 5); this.newState(ST_CAT_MOMENT); }
  // LookAroundAtToys1 0x0048F120 (vslot 0x6A8)
  lookAroundAtToys1(ua) { this.f4B34 = ua; this.resetStack(0, 5); this.newState(ST_LOOK_AROUND_AT_TOYS); }
  // CharacterSprite::GetAllToys 0x0052F780 as StateLookAroundAtToys calls it: (false, around, list, false, false)
  // PetSprite::GetFavoriteToy 0x00512410 (vslot 0x754)
  getAllToys(around, recurse = false, extra = false, out = null) { return SS.getAllToys(this, recurse, around, out ?? [], extra, false); }
  isShelfHere() { return SS.isShelfHere(this); }                                  // vslot 0x354
  isShelfMinimized() { return SS.isShelfMinimized(this); }                        // vslot 0x350
  pushEvent(e, sp1, sp2) { this.ev('pushEvent', e, sp1, sp2); }   // vslot 0x77C: petsensors.js
  // CharacterSprite::LookAtRandomPoint 0x00530540
  lookAtRandomPoint() {
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    const [x0, y0, x1, y1] = this.getSpriteDrawRect1(this.sprite);   // not its own rect in a minimized shelf
    const x = x0 + crand(this.rng, (x1 - x0) || 1);
    const y = y0 + crand(this.rng, (y1 - y0) || 1);
    this.ev('setHeadTarget', x, y, 0);
  }
  gimmeSpace0() { this.ev('unported', 'GimmeSpace0'); }
  // `HandleRewarded(sp, g_EmptySprite, 1, 0)` (vslot 0x8A4) as the plans' success steps call it:
  // PetSprite::HandleRewarded 0x00517670 (pethand.js handleRewarded4): sp not Empty -> percentChance(0x5F)
  // sp is always the active goal's: a NULL stored there (sp1Null) is not g_EmptySprite, so it draws too (0x0051769D)
  handleRewarded(sp) { this.handleRewarded4(sp, EMPTY, true, false, sp === null && this.gm.activeGoalToken().sp1Null); }

  setHeadTracking(on, sprite, mode, rate, b) { this.ev('setHeadTracking', on ? 1 : 0, sprite, mode, rate, b ? 1 : 0); }
  // CharacterSprite::LookAtUser 0x00530630
  lookAtUser() {
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    this.ev('fudger.setAimTarget', 0x408, (-this.f31F8 | 0));
    this.ev('fudger.setAimTarget', 0x4C0, 0);
    this.ev('fudger.setAimTarget', 0x578, 0);
    this.vm.lookMode = 2;                                 // [0x3240]
    this.vm.f3230 = 0;                                    // [0x3230]
  }
  // CharacterSprite::LookForward 0x00530690
  lookForward() {
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    this.ev('fudger.setAimTarget', 0x408, 0);
    this.ev('fudger.setAimTarget', 0x4C0, 0);
    this.ev('fudger.setAimTarget', 0x578, 0);
  }
  lookAt(sprite) {
    if (sprite === CURSOR) this.lookAtUser(); else this.setHeadTracking(1, sprite, 0, 0x9C4, 0);
  }
  // StopAnySocialDiversion 0x00514550
  stopAnySocialDiversion() {
    this.f3EA4 = 0;
    if (this.f48D0 !== null) this.ev('unported', 'StopAnySocialDiversion target');
  }

  // PetSprite::HandleSpriteDestroyed 0x004BC400 (vslot 0x4EC)(sp, id; the id is not read): event 0xB
  // (~AlpoSprite's PushEventToAllPetz) or a queued event 0xC
  handleSpriteDestroyed(sp, id = -1) {
    this.gm.deleteAllGoalsWithSprite(sp, true);
    this.emotions.deleteAllEmotionsWithSprite(sp);
    if ((this.f48E0 ?? null) === sp) {
      this.f48E0 = null;
      this.stopAnySocialDiversion();
    }
    if (this.f48D0 === sp) this.stopAnySocialDiversion();
    if ((this.vm.tracked ?? null) === sp) this.lookForward();
    if ((this.f3F38 ?? null) === sp) this.f3F38 = null;
  }

  // The freed sprite's XSmartObject::~XSmartObject 0x004291E0: each XDLink on its list gets vslot 0,
  // XTSmartPtr<AlpoSprite>::vf00 0x004910D0 (Detach, pointer +0xC = NULL). PORT: every reference to
  // sp the brain, its ScriptSprite, goal / plan / request, event and emotion tokens hold is emptied
  // (NULL, not g_EmptySprite, in the first four: HandleEvents 0x0049BE40 drops such an event).
  spriteFreed(sp) {
    const gm = this.gm;
    if (this.f3DD8 === sp) this.f3DD8Null = true;          // the walk's target, before StateLocomote's enter tick
    const objs = [this, this.vm, gm, gm.saved, ...gm.goals, ...gm.goals.map((g) => g.pt), gm.saved.pt,
      ...(gm.todo ?? []), ...(this.eventsQ ?? []), ...this.emotions.tokens];
    for (const o of objs) {
      if (o === null || o === undefined) continue;
      if (o instanceof SpritePair) o.forgetSprite(sp);
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (v === sp) o[k] = null;
        else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) if (v[i] === sp) v[i] = null;
      }
    }
  }

  // IfOffscreenThenAnimateOnscreen 0x004A7A10 (vslot 0x4CC): if_offscreen_then_animate_onscreen (the newborn / carrying branch, the +0x31F8 turn, the sleeping
  // dog). No draws of its own (PORT: `adult` is the scene pets' constant)
  ifOffscreenThenAnimateOnscreen() {
    let [x0, y0, x1, y1] = this.getSpriteDrawRect1(this.sprite);
    if (x1 - x0 > 20) { x0 += 10; x1 -= 10; }
    if (y1 - y0 > 20) { y0 += 10; y1 -= 10; }
    const [px0, py0, px1, py1] = this.pet.run.playpen;
    if ((x0 < px1 && y0 < py1 && px0 < x1 && py0 < y1) || this.f4B7C) return false;
    this.f4B7C = 1;
    let b11 = false, b12 = true, b13 = true;
    const loc = this.getSpriteLocation1(this.sprite);
    let dep = null;
    if (this.getIsNewborn()) {
      if (!this.f3EE8) { this.iLoveYouMom(GOAL_CARRY_PET); return false; }
    } else if (this.f4904 !== -1) {
      const d = this.findPetById(this.f4904);
      const dsp = d !== null ? d.sprite : null;
      if (dsp !== (this.getPetIAmCarrying() || null)) {
        dep = d;
        const q = this.getSpriteDrawRect1(dsp);
        if (q[0] < px1 && q[1] < py1 && q[2] > px0 && q[3] > py0) return false;
        b11 = true;
      }
    }
    let [tx, ty] = loc;
    if (x1 < px0) tx = px0 + this.f3E08;
    else if (x0 > px1) tx = px1 - this.f3E08;
    else if (b11) b12 = false;
    if (y1 < py0) ty = py0 + this.f3E08;
    else if (y0 > py1) ty = py1 - this.f3E08;
    else if (b11) b13 = false;
    const a = ptToPtAngle(loc, [tx, ty]);
    this.f31F8 = a === NO_ANGLE ? 0 : a;
    this.ev('log', `Pet IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle ${this.vm.nbs.rot}`);
    if (b11 && (b12 || b13) && this.carryBaby()) {
      this.pushUAction(0x36);
      if (dep !== null) dep.gm.deleteAllGoalsBeyondIndex(-1, false);
      return true;
    }
    this.resetStack(2, 5);
    this.vm.suppress = 1;                                              // vslot 0xBC
    if (this.getAdjValue(1) === 1 && this.areWeAsleep()) {
      let [x, y] = this.getDrawPoint();
      this.eyesClosed();
      const h = lmCdiv(this.f3E08, 2), v = lmCdiv(this.f3E0C, 2);
      if (x1 - 10 < px0) x -= h;
      else if (x0 + 10 > px1) { x += h; y += h; }
      if (y1 - 10 < py0) { x -= v; y -= v; }
      else if (y0 + 10 > py1) { x += v; y += v; }
      this.setDrawPoint(x, y);
      this.vm.pushStoredAction(0xBC, -1);
      return true;
    }
    this.pushUAction(0x14 - (this.getIsAdult() ? 1 : 0));   // vslot 0x468 (0x004A7E5C)
    return true;
  }
  cued(n) { return ((this.vm.cueMain >>> n) & 1) !== 0; }               // IsCued 0x004591B0
  vmSprite330C() { return EMPTY; }                                     // PORT
}

// StateMetascript's exit: +0x4AD0 (the dirt, digsprites.js) SetShouldIBeDeleted(1)
export function deleteDigSprite(b) {
  const d = b.f4AD0, run = b.pet.run;
  const beh = d !== null && typeof d === 'object' ? run.beh[d.id] : undefined;
  if (!beh) { b.ev('unported', 'StateMetascript exit dig sprite'); return; }
  beh.setShouldIBeDeleted(run, d);
}

// StateMetascript cues 10 / 11 (0x004A08A6..0x004A0A94)
function digCues(b) {
  const hole = b.f4B30;
  if (b.getAdjValueOf(hole, 2) !== 0x10) return;
  const run = b.pet.run;
  if (b.f4AD0 === null) {
    const [x, y] = b.getDrawPoint();
    b.f4AD0 = makeDirtHere(run, x, y);
  }
  const dirt = b.f4AD0;
  if (dirt !== null && b.isShelfHere()) {
    const c = b.gCasePtr();
    hold.setZfix(dirt, c, c !== null ? 0 : -1);
  }
  const hb = hole !== null && typeof hole === 'object' ? run.beh[hole.id] : undefined;
  const db = run.beh[dirt.id];
  for (const [cue, deeper, spread, ball] of [[10, true, 15, 0x14], [11, false, 5, 0x1B]]) {
    if (!b.cued(cue)) continue;
    if (hb) hb.dig(run, hole, deeper); else b.ev('unported', 'Sprite_Hole::Dig', hole, deeper ? 1 : 0);
    const a = normAngle(b.getSpriteRotation1(b.sprite) + rand2(b, -spread, spread));
    const [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(ball));
    if (deeper) db.doDigsAnimation(run, dirt, x, y, a); else db.doFillAnimation(run, dirt, x, y, a);
  }
}

// StateMetascript cue 6 with +0x4B9A set (PlanPushWithNose 2.0's push; 0x004A05FD..0x004A07E0):
// +0x4B30 a pet: newborn -> its ResetStack(2, 5), SupressNextAutoTransition, PushUAction(0x20);
// else not AmIAChildToYou -> its AddGoal(Nudged 0x42, 100, Empty, this), then SetPlanStepStatus(3)
// and the Execute returns (true). Not a pet: +0x4B20 SetSpeed(rand2(5, 0x14) [draw]),
// SetAngle(NormalizeAngle(rot < 0 ? rot + 0x80 : 0x80 - rot)), SetUsed(this).
function metascriptPushCue(b) {
  const sp = b.f4B30;
  if (b.getIsPetzOf(sp)) {
    const o = brainOf(sp);
    const has = o !== null && o !== undefined;
    if (has && o.getIsNewborn()) {
      o.resetStack(2, 5);
      o.supressNextAutoTransition();
      o.pushUAction(0x20);
      return false;
    }
    if (!b.amIAChildToYou(sp) && has) o.gm.addGoal(new GoalToken(0x42, 100, EMPTY, b.sprite, -1, -1, -1));
    b.setPlanStepStatus(3);
    return true;
  }
  const t = b.f4B20;
  const v = rand2(b, 5, 0x14);
  const r = b.getSpriteRotation1(b.sprite);
  const a = normAngle(r < 0 ? r + 0x80 : 0x80 - r);
  if (t?.vars) { hold.setSpeed(t, v); hold.setAngle(t, a); } else {   // a pet or a mouse too: GetSpeed tells it
    if (t === SS.CURSOR) { cursorSetSpeed(b.pet.run, v); cursorSetAngle(b.pet.run, a); }   // it stays so: no physics
    b.ev('sprite.setSpeed', t, v);
    b.ev('sprite.setAngle', t, a);
  }
  b.setUsed(t);
  return false;
}

// StateMetascript::Execute 0x004A0490
export function stateMetascript(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0; b.f3EA4 = b.f4B98; b.f4B99 = 0;
    if (b.f4B34 !== 0) b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.f4AD0 !== null) { deleteDigSprite(b); b.f4AD0 = null; }   // the dirt: SetShouldIBeDeleted(1)
    b.stopAnySocialDiversion();
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    return;
  }
  b.ifOffscreenThenAnimateOnscreen();
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(5)) b.lookAt(b.f4B30);
  if (b.cued(4) && b.vmSprite330C() !== b.f4B20) b.lookAt(b.f4B20);
  if (b.cued(6) && b.f4B9A && metascriptPushCue(b)) return;      // 0x004A05FD
  if (b.cued(8)) {                                               // 0x004A07E6
    b.spritePlayFoleySound(b.f4B20, 2, -1);                      // +0x4B20 vslot 0x2AC
    if (b.getAdjValueOf(b.f4B20, 7) !== 0xC) b.setUsed(b.f4B20); // +0x4B20 vslot 0x278
  }
  if (b.cued(9)) b.spritePlayFoleySound(b.f4B20, 8, -1);         // 0x004A0829
  if (b.cued(0x12)) {                                             // 0x004A0848
    const o = b.isThisAPet(b.f4B30) ? brainOf(b.f4B30) : null;
    if (o !== null && o !== undefined && o.sm.cur === 1) {         // +0x3D0C: StateMetascript
      o.resetStack(2, 5);
      o.supressNextAutoTransition();
      o.pushUAction(0x1FE);                                         // (PlanScarePet's scare)
    }
  }
  if (b.cued(10) || b.cued(11)) digCues(b);                       // 0x004A08A6
  if (b.cued(0xD) && !b.newborn) b.f4B99 = 1;
  if (b.f4B34 === 0x19B && b.cued(3)) hairballCue(b);   // 0x004A0ACD
  if (b.f4B99) {
    if (b.cued(0xE) && crand(b.rng, 100) < 50) {
      b.bio[0].increment(b.mapTraitToRange(0, 1, 3));                // 0x004A0E7D: sleep gives energy back
      if (crand(b.rng, 100) < 20) b.mapAndPlayPetSound(0x13);
    }
    if (b.cued(0xF) && crand(b.rng, 100) < 10) b.mapAndPlayPetSound(0x14);
    if (b.cued(0x10)) b.mapAndPlayPetSound(8);
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// StateMetascript cue 3 of UAction 0x19B (0x004A0ACD..0x004A0E52): a Hair Ball, or for trait 11 == 100 a
// Fish Bone half the time, out of the mouth, unless 3 such toys (adj 7 == 0x11) lie about; the plan's
// sp1 = it, or the cursor; the kits: sceneanim.js PET_TOYS
function hairballCue(b) {
  const am = new SS.AdjMatch(SS.M_ALL, [[7, SS.T_EQ, 0x11]]);
  const n = b.areaCollectHosts(am, 0, 0).filter((h) => h !== null).length;
  const bone = b.getTraitValue2(b.sprite, 11) === 100 && crand(b.rng, 100) < 50;
  const run = b.pet.run, name = bone ? 'Fish Bone' : 'Hair Ball';
  let sp = b.cursorSprite;
  if (n < 3) {
    const t = run.dllNew(name);
    run.initToy(t, true);
    hold.moveAlpoToHere(run, t, -1);
    const [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
    b.setSpriteDrawPoint(t, x, y);
    const v = projectPoint([0, 0], b.getSpriteRotation1(b.sprite), 10);
    b.setSpriteVelocity(t, v[0], v[1]);
    sp = t;
  }
  b.gm.activeGoalToken().pt.sp1 = sp;
  b.f3ED9 = b.getTraitValue2(b.sprite, 11) > 0 && crand(b.rng, 100) < 50 ? 1 : 0;
}

// StateCatMoment::Execute 0x004A7110
export function stateCatMoment(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4B78 = 0; b.f4B7C = 0; b.f3EA4 = 1; b.f3E90 = 0; b.f3E94 = 1;
    b.f3E98 = crand(rng, 3) + 1;
    const [px0, py0, px1, py1] = b.pet.run.playpen;
    const x0 = crand(rng, (px1 - px0) || 1) + px0;
    const y0 = crand(rng, (py1 - py0) || 1) + py0;
    let x1 = crand(rng, 90) + x0;
    let y1 = crand(rng, 90) + y0;
    if (x0 === x1) x1 += 1;
    if (y0 === y1) y1 += 1;
    b.f4B88 = [x0, y0, x1, y1];
  }
  if (exit) {
    b.stopAnySocialDiversion();
    b.ev('fudger.setAimTarget', 0x578, 0);
    b.ev('fudger.reset', 0x578);
    b.lookForward();
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.ifOffscreenThenAnimateOnscreen()) { b.setPlanStepStatus(3); return; }
  if (b.f3E90 === 0) {
    b.f4B78 += 1;
    b.f3E90 = crand(rng, 40) + 9;
    if (crand(rng, 100) < 75) {
      const [x0, y0, x1, y1] = b.f4B88;
      const hx = crand(rng, (x1 - x0) || 1) + x0;
      const hy = crand(rng, (y1 - y0) || 1) + y0;
      b.f3CCC = [hx, hy];
      b.lookForward();
      b.ev('fudger.setAimRate', 0x408, 0x9C4);
      b.ev('fudger.setAimRate', 0x4C0, 0x9C4);
      b.ev('setHeadTarget', hx, hy, 0);
    } else {
      b.lookAtUser();
    }
    if (crand(rng, 100) < 70) {
      b.ev('fudger.setAimRate', 0x578, 2000);
      b.ev('fudger.setAimTarget', 0x578, crand(rng, 20) - 10);
    }
    if (b.f4B78 > 5 && crand(rng, 100) < 40) b.f3E94 = b.f3E94 === 2 ? 0x1B : 2;
  } else {
    b.f3E90 -= 1;
  }
  if (r & 1) {
    if (b.f4B7C) { b.setPlanStepStatus(3); return; }
    if (b.f3E98 < b.f4B78) {
      const chance = b.f4B78 > 4 ? 90 : 25;
      if (crand(rng, 100) < chance) b.f4B7C = 1;
    }
    b.pushUAction(b.f4B7C === 1 ? 1 : b.f3E94);
    b.popScript();
  }
}

// StateLookAroundAtToys::Execute 0x004A7580
export function stateLookAroundAtToys(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    if (!b.isShelfHere() || crand(rng, 100) > 49 || b.isShelfMinimized()) b.toys = b.getAllToys(null);
    else b.toys = b.getAllToys('case');
    b.f4BA0 = 0; b.f4B78 = 0; b.f3EA4 = 0;
    if (b.f4B34 !== 0) b.pushUAction(b.f4B34);
    if (b.toys.length < 1 || b.toys[b.f4BA0] === null) b.lookAtRandomPoint();
    else b.setHeadTracking(1, b.toys[b.f4BA0], 0, 0x9C4, 0);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  b.ifOffscreenThenAnimateOnscreen();
  const [popped, r] = b.popScript();
  if (popped) return;
  b.f4B78 += 1;
  if (b.f4B78 > 8 && crand(rng, 100) < 10) {
    for (;;) {
      b.f4BA0 += 1;
      if (b.f4BA0 >= b.toys.length) break;
      if (b.toys[b.f4BA0] !== null) { b.setHeadTracking(1, b.toys[b.f4BA0], 0, 0x9C4, 0); break; }
    }
    b.f4B78 = 0;
  }
  if (r & 1) {
    const chance = Math.min(b.f4BA0 * 3 + 5, 100);
    if (b.f4BA0 < b.toys.length && crand(rng, 100) >= chance) { b.pushUAction(b.f4B34); b.popScript(); return; }
    let pick = null;
    if (b.toys.length > 0) pick = b.toys[crand(rng, b.toys.length)];
    if (pick !== null && b.gm.activeGoalToken().priority < 0x4C) b.pushEvent(0x15, pick, EMPTY);
    b.setPlanStepStatus(3);
  }
}

export const STATES = { [ST_METASCRIPT]: stateMetascript, [ST_CAT_MOMENT]: stateCatMoment,
  [ST_LOOK_AROUND_AT_TOYS]: stateLookAroundAtToys };

function planTail(b, pt, before) {
  if (before !== pt.plan) return;
  const ph = pt.step & 3;
  if (ph === 2) { pt.status = 5; b.gm.updatePlan(pt); } else if (ph === 3) b.gm.planFailure();
}

// PlanCatMoment::Execute 0x004F37C0
export function planCatMoment(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  if (pt.step === 0) b.catMoment0();
  else if (pt.step === 4) { b.handleRewarded(b.gm.activeGoalToken().sp1); b.gm.planSuccess(); return; }
  planTail(b, pt, before);
}

// PlanMetascript::Execute 0x004FDAD0
export function planMetascript(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 1) { b.gm.setupGoToStep(pt, 8); return; }
  }
  if (pt.step === 0) {
    if (pt.a28 < LIBRARY_BASE) b.playUAction4(pt.a28, pt.a2c !== 0, pt.sp1, pt.sp2, true);
    else if (b.adjSpecies === 1) b.playDogAction4(pt.a28, pt.a2c !== 0);
    else b.playCatAction4(pt.a28, pt.a2c !== 0, pt.sp1, pt.sp2);
  } else if (pt.step === 4) { b.handleRewarded(b.gm.activeGoalToken().sp1); b.gm.planSuccess(); return; }
  else if (pt.step === 8) b.gimmeSpace0();
  else if (pt.step === 10) { b.gm.setupGoToStep(pt, 0); return; }
  planTail(b, pt, before);
}

// PlanLookAroundAtToys::Execute 0x004FC1A0
export function planLookAroundAtToys(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  if (pt.step === 0) b.lookAroundAtToys1(1);
  else if (pt.step === 4) { b.handleRewarded(b.gm.activeGoalToken().sp1); b.gm.planSuccess(); return; }
  planTail(b, pt, before);
}

export const PLANS = { [PLAN_CAT_MOMENT]: planCatMoment, [PLAN_METASCRIPT]: planMetascript,
  [PLAN_LOOK_AROUND_AT_TOYS]: planLookAroundAtToys };

// GoalIdle::Filter 0x004DE730 -> [weight, priority] or null
export function goalIdleFilter(b, context, event, sp1, sp2) {
  if (b.newborn) return null;
  if (context !== 3) return null;
  if (sp1 !== EMPTY || sp2 !== EMPTY) return null;
  return [0x32, 0x4B];
}

// GoalIdle::Execute 0x004DE980
export function goalIdleExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    const pt = g.pt;
    pt.plan = -1;
    if (b.adjSpecies === 0 && crand(b.rng, 100) < 50) pt.plan = PLAN_CAT_MOMENT;
    if (pt.plan === -1) {
      pt.plan = PLAN_METASCRIPT;
      if (b.vm.env.shl30 === 0) pt.a28 = 0x259;
      else pt.a28 = g.a28 === 0 ? 0x185 : 0x186;
      pt.a2c = g.a28 === 0 ? 1 : 0;
      pt.a30 = 0;
    }
    return;
  }
  if (g.status === 3) {
    if (g.a28 !== 0 && g.f134 < g.a28) {
      g.status = 0; g.f134 += 1; b.gm.updateGoals(); g.status = 5; return;
    }
    g.status = 5;
  } else if (g.status === 4) g.status = 5;
}

// GoalPause::Execute 0x004E3000
export function goalPauseExecute(b, g) {
  g.f139 = 1;
  if (g.status !== 0) {
    if (g.status === 3) {
      if (g.a28 !== 0 && g.f134 < g.a28) { g.status = 0; g.f134 += 1; b.gm.updateGoals(); return; }
    } else if (g.status !== 4) return;
    g.status = 5;
    return;
  }
  g.f138 = 1;
  b.resetStack(1, 5);
  const pt = g.pt;
  pt.plan = PLAN_METASCRIPT;
  const e = (i) => b.emotion(i);
  if (e(6) > 50 || e(2) > 50 || e(10) > 50) pt.a28 = 0x1EA;
  else if (e(4) < 51 && e(8) < 51) pt.a28 = 0x1E9;
  else pt.a28 = 0x1EB;
  pt.a2c = 1; pt.a30 = 0;
}

// GoalLookAroundAtToys::Execute 0x004E0060 (its Filter returns 0: only MaybeAddPauseGoal adds it)
export function goalLookAroundAtToysExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) { g.f138 = 1; g.pt.plan = PLAN_LOOK_AROUND_AT_TOYS; } else if (g.status > 2 && g.status < 5) g.status = 5;
}

// PORT: a goal whose Execute is not transcribed yet ends at once
export function goalUnportedExecute(b, g) { b.ev('goal.unported', g.goal); g.status = 5; }

export const GOAL_FILTERS = { [GOAL_IDLE]: goalIdleFilter };
export const GOAL_EXECUTES = { [GOAL_IDLE]: goalIdleExecute, [GOAL_PAUSE]: goalPauseExecute,
  [GOAL_LOOK_AROUND_AT_TOYS]: goalLookAroundAtToysExecute };

// SBehaviorRegistry for goalmanager.js
export function makeRegistry() {
  const goals = GOAL_NAMES.map((n, i) => new GoalEntry(i, n, GOAL_BYTES[i], GOAL_FILTERS[i] || null,
    GOAL_EXECUTES[i] || goalUnportedExecute));
  const plans = PLAN_NAMES.map((n, i) => new PlanEntry(i, n, PLANS[i] || null));
  return new Registry(goals, plans);
}

// The RunUpdate sensors (petsensors.js): SensorsMixin overrides Brain's stand-ins; SensorsWorld
// (its PORT world queries) only fills what Brain lacks; the world queries the sprite searches answer
// are then routed to spritesearch.js.
// The walking (locomote.js) first: its members override Brain's stand-ins.
installLocomote(Brain, { STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES });
installSensors(Brain);
Object.assign(Brain.prototype, {
  // 0x0048B060's list: the pets directly in the area (PetzMatch, flags 0), this one included
  otherPets() {
    const run = this.pet.run;
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.PetzMatch(SS.M_ALL), 0, run);
    return lst;
  },
  getOtherPetSprites(kind) { return SS.getOtherPetSprites(this, [], kind)[1]; },
  // HandleSocialAwareness's MiceMatch over Host_GetHostListSmart(g_CurrentArea, .., 0): the
  // MouseSprites directly in the area (mice.js; not those in a lair)
  miceInArea() {
    const run = this.pet.run;
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.MiceMatch(SS.M_ALL), 0, run);
    return lst;
  },
  // +0x3D0C of another sprite: a mouse's or a pet's StateMachine state
  spriteState(sp) { return SS.isMouse(sp) ? (sp.state ?? 0) : SS.isPet(sp) ? (sp.pet.brain?.sm.cur ?? 0) : 0; },
  isThisAMouse(sp) { return sp !== null && sp !== undefined && SS.isMouse(sp); },   // vslot 0x274 (0x1C)
  getOtherSuitablePet() { return getOtherSuitablePet(this); },   // vslot 0x428 (spritesearch.get_other_suitable_pet)
  getAllToysInto(lst) { return SS.getAllToys(this, false, null, lst, false, false); },
  getIsPetzOf(sp) { return SS.isPet(sp); },
  // GetAdjValue on the pet itself: InitPetSprite's values (SS petAdj). 21 = 50, 22 = 0 are the original's too
  getAdjValue(n) {
    if (n === 21) return 50;
    if (n === 22) return 0;
    return SS.getAdj(this.sprite, n);
  },
  getAdjValueOf(sp, n) {
    if (sp === this.sprite) return this.getAdjValue(n);
    if (sp !== null && typeof sp === 'object') return SS.getAdj(sp, n);
    return SensorsWorld.prototype.getAdjValueOf.call(this, sp, n);
  },
  // The Filters' world queries the scene model answers (goalfilters' FilterMixin
  // keeps its stand-ins for its own self-test pet).
  // Area::GetAdjRegion(n) 0x00526EB0 (vslot 0x48) of the current area: the rects of region n as the
  // area's SetAdjRegion built them (xregion.js from run.sc adjRegion; computed once per scene)
  getAdjRegion(n) {
    return (areaAdj(this.pet.run)[n] || []).map((r) => [...r]);
  },
  // the area's region dst = its region src (Pig.dog 0x10002F0D, pigbeh.js)
  copyAdjRegion(src, dst) { const r = areaAdj(this.pet.run); r[dst] = (r[src] || []).map((q) => [...q]); },
  // vslot 0x14 CatSprite::GetIsCatz 0x0054F7E0 / 0x18 DogSprite::GetIsDogz 0x0054F900, unless the
  // breed DLL overrides them (Bunny 0x10001210 / 0x10001200, Pig: false; petsprite.js isCatz).
  // The adj 1 value (adjSpecies) stays the species' (InitPetSprite's EChrz: the Bunny's 0).
  getIsCatz() { return !!(this.pet.isCatz ?? this.adjSpecies === 0); },
  getIsDogz() { return !!(this.pet.isDogz ?? this.adjSpecies === 1); },
  getIsCatzOf(sp) { return sp === this.sprite ? this.getIsCatz() : SS.isPet(sp) && !!sp.pet.isCatz; },
  getIsDogzOf(sp) { return sp === this.sprite ? this.getIsDogz() : SS.isPet(sp) && !!sp.pet.isDogz; },
  getIsMiceOf(sp) { return SS.isMouse(sp); },                       // vslot 0x1C
  getIsToyzOf(sp) { return SS.isToy(sp); },                         // vslot 0x20
  // Area_CollectHosts 0x0048B340(g_Area, &list, Match &, flags) into a fresh list (the 5th argument
  // the Filters push is never read): Host::GetHostList on the area
  areaCollectHosts(match, flags) {
    const run = this.pet.run;
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, match, flags, run);
    return lst;
  },
  // XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): a scene sprite's rect centre; the cursor: the
  // run's cursor sprite (SS.cursorPoint). PORT: [0, 0] for anything else
  getDrawPointOf(sp) {
    if (sp !== null && typeof sp === 'object') return SS.drawPoint(sp);
    if (sp === SS.CURSOR) return SS.cursorPoint(this);
    return [0, 0];
  },
  getDrawRect() { return [...this.pet.s.rect]; },                   // vslot 0x28, +0x140
  // AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220) on sp: its +0x3C40, the cursor or the pet / mouse holding it
  getGrabbingOf(sp) {
    if (sp === null || typeof sp !== 'object') return null;
    if (sp === this.userGrabSprite) return this.cursorSprite;
    return (SS.isPet(sp) ? sp.pet.brain?.f3C40 : (sp.vars || {}).s3C40) ?? null;
  },
  // vslot 0x264 GetRooted (AlpoSprite 0x00520C50 false). A toy's: vars.rooted, set by its behaviour
  getRootedOf(sp) { return sp !== null && typeof sp === 'object' ? !!((sp.vars || {}).rooted) : false; },
  vslot264(sp) { return this.getRootedOf(sp); },
  // vslot 0x26C GetLove (AlpoSprite false): the Music Box playing a love song (its DLL's 0x100012D0)
  getLoveOf(sp) {
    const beh = SS.isToy(sp) ? this.pet.run.beh[sp.id] : null;
    return beh?.getLove ? beh.getLove(this.pet.run, sp) : false;
  },
  isSpriteInStrongContainer1(sp) { return SS.isSpriteInStrongContainer(this, sp); },   // vslot 0x360 0x0052EF40
  isBasketLikeOf(sp) { return SS.isBasketLike(sp); },               // vslot 0x244
  getSpriteHoldingSprite1(sp) { return SS.getSpriteHoldingSprite(this, sp); },   // vslot 0x340
  shl2b0() { return this.pet.run.playpen[1]; },                     // g_ShlGlobals+0x2B0
});

// The carrying case's pet door (petcase.js): states 0xE / 0xF / 0x10 and the CaseMixin members
// Brain lacks (its other-pet / location stand-ins are the self-test's), Brain.petId
installCase(Brain, STATES);

// The goal Filters (goalfilters.js, all 76 non-stub ones; Idle's stays the one above):
// FilterMixin fills what Brain lacks; its Relationship record is the one GetSpriteRelationship fills.
installFilters(Brain);
for (const [g, f] of Object.entries(GF_FILTERS)) if (!(g in GOAL_FILTERS)) GOAL_FILTERS[g] = f;

// The goal behaviour (goalexec.js): the transcribed goals' Executes, plans and states; its
// OVERRIDES replace the stand-ins above, the rest fills what Brain lacks.
installGoalExec(Brain, { STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES });
// ... and the solo goals (goalsolo.js: Sleep, Hairball, RollOnGround, RunAround, Eat,
// SunYourself, WatchClouds).
installGoalSolo(Brain, { STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES });
// ... and the ledges (goalledge.js: the area's Ledge objects, BeOnLedge, GravityGame, states
// 0x2B / 0x2F / 0x30). Before installHand: both fill only what Brain lacks and share
// run.vars.ledgeObjs.
installGoalLedge(Brain, { STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES });
// ... and the user's hand (pethand.js): RunClicks, picking up / holding / dropping (states
// 9 / 0xA / 0xB) and petting (HandlePetting, states 0x34..0x37).
installHand(Brain, STATES);
// ... and the goals the pet events start (goalevent.js: RunAwayFromSprite, Sprayed, Emotional,
// Insanity, state 0x40) and the transcribed Event* handlers / EventCursor cases (OVERRIDES).
installGoalEvent(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and the next goals a lone pet reaches (goalmisc.js: SnubSprite, PropUsed, Naughty,
// BringToyInShame; a sprite's PlayFoleySound for StateMetascript's cues 8 / 9).
installGoalMisc(Brain, { STATES, PLANS, GOAL_EXECUTES });
// The genome, attitudes and emotion readers (personality.js) replace every stand-in above.
installPersonality(Brain);
// ... then two pets together (goalsocial.js: WrestlePet, EventPet, another pet's traits /
// biorhythms / goal / relationship, the affinity table, ModifyCourtshipStage), over personality's.
installGoalSocial(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and two pets face to face (goalface.js: IdleWithPet, GreetPet, DealWithEnemy,
// BondWithBuddy, plans GetFaceToFace / Maltoscript, states Maltoscript / Contactee).
installGoalFace(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and two pets at odds (goalrival.js: ScarePet, CatFight, StealToy).
installGoalRival(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and love (goallove.js: the courtship goals, Mate, StateConceive; GimmeSpace0).
installGoalLove(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and voice commands (goalvoice.js: ReactToVoiceInterpretation, ReactToSound,
// ReactToYesNo, BringSpriteToSprite).  VOICE
installGoalVoice(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and a painted pet (goalpaint.js: EventPaint, Painted).
installGoalPaint(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and births, newborns and mothering (born.js).
installBorn(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and trick training (goaltricks.js; GreetUser)
installGoalTricks(Brain, { STATES, PLANS, GOAL_EXECUTES });
// ... and more lovers' goals (goalmore.js)
installGoalMore(Brain, { STATES, PLANS, GOAL_EXECUTES });
installGoalSolo2(Brain, { STATES, PLANS, GOAL_EXECUTES });
installGoalCarry(Brain, { STATES, PLANS, GOAL_EXECUTES });
installGoalInfant(Brain, { STATES, PLANS, GOAL_EXECUTES });
installGoalPet2(Brain, { STATES, PLANS, GOAL_EXECUTES });
installGoalSsv(Brain, { PLANS, GOAL_EXECUTES });   // the Playpen's walls, the screen saver
// ... and a pet in the Wicker Basket (petbasket.js: the basket states, the basket clip)
installPetBasket(Brain, { STATES });
// ... and the hosts' (hostchar.js: amIHostChar, getAnyOffEdgePoint, the pet's target point)
installHost(Brain, { PLANS, GOAL_EXECUTES });
