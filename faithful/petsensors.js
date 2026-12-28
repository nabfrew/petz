// The per-tick "sensors" of PetSprite::RunUpdate 0x0054E9A0: Events and the event dispatcher, XBrain
// biorhythms (LoadPetBiorhythms / HandleBiorhythms), EmotionManager and the emotions, social
// awareness, tugging, petting, voice, catnip, case z-sort, PetzInfo age predicates.
//
// `SensorsMixin` methods override petbrain.js Brain's stand-ins; `SensorsWorld` (the PORT world
// queries: a lone adult pet in a playscene with no user input) only fills what Brain lacks
// (petbrain.js installs both). Every rand() draw is at the original's
// place.
import { globalEvent } from './banner.js';
import { setZfix } from './hold.js';
import { GoalToken, EMPTY_SPRITE, cDiv, cRem, rand2 as gmRand2, getActiveGoal, generateNewGoal, maybeAddPauseGoal,
  SpritePair, NULL, nullIfNone }
  from './goalmanager.js';
import { ADJ_N, theCase } from './spritesearch.js';
import { loadChangedColors } from './paint.js';
import { timeNow, vetRecord } from './petinit.js';

const EMPTY = EMPTY_SPRITE;           // g_EmptySprite 0x00644018 (null: merged with NULL)

const TWO_PI = 6.283185307179586;     // double 0x0063B0D8
const u32 = (v) => v >>> 0;
const s32 = (v) => v | 0;
// _ftol 0x00585200: truncation toward zero (never -0)
const ftol = (x) => Math.trunc(x) + 0;

export const N_BIO = 9;
export const JUVENILE_AGE = 12;       // PetzInfo::GetJuvenileAge 0x00556BD0
export const ADULT_AGE = 30;          // PetzInfo::GetAdultAge 0x00556C70
export const INFANT_AGE = 6;          // PetzInfo::GetInfantAge 0x00556B90
export const AGE_WRAP = 0x127500;     // HandleBiorhythms: +0x3E40 ticks between age steps
const JUVENILE_SCALE = 5.555555555555555;   // double 0x005A0F58

// goal ids (petbrain GOAL_NAMES)
const G_CARRY_PET = 0x0A, G_DEFEND_ME = 0x15, G_EMOTIONAL = 0x19, G_GREET_PET = 0x22;
const G_IN_BASKET = 0x2E, G_INSANITY = 0x2F, G_NAUGHTY = 0x3E, G_SLEEP = 0x57, G_SUCKLE = 0x63;
const G_PAUSE = 0x45, G_LOOK_AROUND_AT_TOYS = 0x34, G_TRAIN_TRICKS = 0x67;
const G_ENTER_PET_DOOR = 0x1A, G_GO_TO_SPRITE = 0x23, G_RUN_AWAY_FROM_SPRITE = 0x52, G_SPRAYED = 0x5D;

// The x87 rounding in XBrain::SetVal / Update: half away from zero; 0 (or NaN): 0
export function roundHalfAway(x) {
  if (x > 0) { const c = ftol(x); return x - c >= 0.5 ? c + 1 : c; }
  if (x < 0) { const c = ftol(x); return c - x >= 0.5 ? c - 1 : c; }
  return 0;
}

const inRect = (x, y, r) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
// a.x0 < r.x1 and a.y0 < r.y1 and a.x1 > r.x0 and a.y1 > r.y0 (the inlined rect test)
const overlap = (a, r) => a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1];

// ------------------------------------------------------------------------------------------------
// XBrain (biorhythm), 0x2C bytes, vtable 0x00598344. clock17 stands for timeGetTime() / 17 (u32).
export class XBrain {
  constructor(clock17) {           // XBrain::XBrain 0x00430EE0
    this.clock17 = clock17;
    this.val = 50;                 // +0x04
    this.prev = 50;                // +0x08
    this.period = 0;               // +0x0C (seconds)
    this.weight = 50;              // +0x10
    this.center = 0;               // +0x14
    this.rate = 0;                 // +0x18 (seconds)
    this.type = 0;                 // +0x1C: 2 centring, 3 sine, 4 square, else static
    this.index = 0;                // +0x20
    this.next = 0;                 // +0x24 (clock17 units, u32)
    this.phase = 0;                // +0x28 (clock17 units)
  }

  initBrain(type, index) { this.type = type; this.index = index; }   // slot 0x04 0x00430F60
  getVal() { return this.val; }                                      // slot 0x0C 0x00430F80

  // slot 0x10, XBrain::SetVal 0x00430F90
  setVal(v) {
    v = v < 0 ? 0 : (v > 100 ? 100 : v);
    if (this.type === 3) {
      const p = (v || this.weight) ? Math.pow(v * 0.01, this.weight * 0.02) : 1.0;
      let s = Math.asin(Math.max(-1.0, Math.min(1.0, p + p - 1.0)));
      if (s < 0.0) s += TWO_PI;
      const p60 = u32(this.period * 60);
      const n = roundHalfAway(s * p60 / TWO_PI);
      this.phase = s32(n - this.clock17());
    }
    this.val = v;
  }

  increment(n) { this.setVal(this.val + n); }      // slot 0x14 0x004310A0
  decrement(n) { this.setVal(this.val - n); }      // slot 0x18 0x004310C0
  setPeriodicity(p) { this.period = p; }           // slot 0x1C
  setPeriodicityWeight(w) { this.weight = w; }     // slot 0x20
  getDerivative() { return this.val - this.prev; } // slot 0x24
  setCenterVal(c) { this.center = c < 0 ? 0 : (c > 100 ? 100 : c); }   // slot 0x28
  setCenteringRate(r) { this.rate = r; }           // slot 0x2C
  getCenterVal() { return this.center; }           // slot 0x30
  getType() { return this.type; }                  // slot 0x34

  // slot 0x08, XBrain::Update 0x00431140
  update() {
    const old = this.val;
    if (this.type === 2) {
      const now = u32(this.clock17());
      if (u32(this.next) < now) {
        if (this.val < this.center) this.val += 1;
        if (this.val > this.center) this.val -= 1;
        this.next = u32(this.clock17() + this.rate * 60);
      }
    } else if (this.type === 3) {
      const t = u32(this.clock17() + this.phase);
      const p60 = u32(this.period * 60);
      const x = p60 ? Math.sin(TWO_PI * t / p60) : NaN;
      const y = (x + 1.0) * 0.5;
      let v;
      // weight 0, or 0 to a negative power -> NaN
      if (this.weight === 0) v = NaN;
      else {
        const e = 50.0 / this.weight;
        v = (y === 0 && e < 0) ? NaN : Math.pow(y, e) * 100.0;
      }
      this.val = v === v ? roundHalfAway(v) : 0;
    } else if (this.type === 4) {
      const p60 = u32(this.period * 60);
      const m = p60 ? u32(this.clock17() + this.phase) % p60 : 0;
      const thr = ftol((this.weight * s32(p60)) * 0.01);
      this.val = m < thr ? 100 : 0;
    }
    if (this.val !== old) this.prev = old;
  }
}

// ------------------------------------------------------------------------------------------------
// Tokens

// EventToken (0x28 bytes): +4 id (-1 invalid), +0x14 sp1, +0x24 sp2
export class EventToken extends SpritePair {
  constructor(id = -1, sp1 = null, sp2 = null) { super(); this.id = id; this.sp1 = sp1; this.sp2 = sp2; }
  initialize() { this.id = -1; this.sp1 = NULL; this.sp2 = NULL; }
  same(o) { return this.id === o.id && this.p1 === o.p1 && this.p2 === o.p2; }   // 0x004B6CB0
}

// EmotionToken (0x30 bytes, vtable 0x0059AC34): +4 id, +0x14 sp1, +0x24 sp2, +0x28 dispatched once,
// +0x2C value
export class EmotionToken {
  constructor(id = -1, sp1 = null, sp2 = null, f28 = 0, value = 0) {
    this.id = id; this.sp1 = sp1; this.sp2 = sp2; this.f28 = f28; this.value = value;
  }
  clear() { this.id = -1; this.sp1 = null; this.sp2 = null; this.f28 = 0; this.value = 0; }
  assign(o) { this.id = o.id; this.sp1 = o.sp1; this.sp2 = o.sp2; this.f28 = o.f28; this.value = o.value; }
}

// VoicePhraseToken (0x10 bytes, ctor 0x0056C130)
export class VoicePhraseToken {
  constructor(phrase, frame) { this.phrase = phrase; this.frame = frame; this.handled = 0; }
}

export const N_EMOTIONS = 30;

// ------------------------------------------------------------------------------------------------
// Event routing between sprites

// g_PetSpriteList 0x00643B0C as PushEventToAllPetz screens it (0x0054B48B): every pet of the game, wherever it is, in the
// order of the list. PORT: those with a brain; without a session the run's
export function petBrains(run) {
  if (run.session) return run.session.allPets().filter((b) => typeof b.pushEvent === 'function');
  const out = [];
  for (const p of Object.values(run.beh ?? {})) {
    if (p.brain !== null && p.brain !== undefined && typeof p.brain.pushEvent === 'function') out.push(p.brain);
  }
  return out;
}

// The PetSprite behind a pet sprite argument (a run sprite with .pet), else null
export function brainOf(sp) {
  if (sp !== null && typeof sp === 'object' && sp.pet) return sp.pet.brain ?? null;
  return null;
}

// PushEventToAllPetz 0x0054B3B0 (cdecl)(e, sp1, sp2, exclude): e == 0xB: the mice's vslot 0x464
// (HandleSpriteDestroyed, mice.js); every pet but `exclude`: PushEvent(e, sp1, sp2); not those to be deleted
// themselves (Match::ScreenAlpo 0x00545980). No draws
const toBeDeleted = (sp) => !!sp?.vars?.delete;
export function pushEventToAllPetz(run, e, sp1, sp2, exclude) {
  if (e === 0xB) {
    for (const m of (run.session ?? null)?.mice ?? []) {
      if (exclude === null || exclude === undefined || m.s !== exclude) if (!toBeDeleted(m.s)) m.handleSpriteDestroyed(sp1);
    }
  }
  for (const b of petBrains(run)) {
    if ((exclude !== null && exclude !== undefined && b.sprite === exclude) || toBeDeleted(b.sprite)) continue;
    b.pushEvent(e, sp1, sp2);
  }
}

// The areas' Sprite_Util pet-event carriers: run event carrier -> name (+0x369A); adj 0 = 5
export const UTIL_SPRITES = { distantDog: 'DistantDog', actCold: 'ActCold', runAndSlide: 'RunAndSlide' };

// PORT: a stand-in for the area's Sprite_Util `key`, made once per run (run.vars.utilSprites)
export function utilSprite(run, key) {
  const utils = (run.vars.utilSprites ??= {});
  let sp = utils[key];
  if (sp === undefined) {
    const name = UTIL_SPRITES[key];
    const adj = new Array(ADJ_N).fill(-1);
    adj[0] = 5;
    sp = utils[key] = { id: name, rect: [0, 0, 0, 0], frame: -1, strip: null, vars: { name, adj } };
  }
  return sp;
}

// A logged PushEventToAllPetz of the playscene / toy code -> [e, sp1, sp2, exclude] or null
export function sceneEventArgs(run, ev) {
  const [, src, what, args] = ev;
  if (what === 'pushEvent' && args.length === 2) {     // a PushEvent on one pet (the Beach wave's 0xE)
    const sp1 = run.props[src] ?? run.area.find((q) => q.id === src) ?? null;
    return [args[0], sp1, EMPTY, ['only', args[1]]];
  }
  if (what === 'petEventFrom' && args.length === 2) {  // RunClicksGrabbed / Dropped: (2 / 3 / 5, this, the grabber)
    const sp1 = run.props[src] ?? run.area.find((q) => q.id === src) ?? null;
    return [args[0], sp1, args[1] ?? EMPTY, null];
  }
  if ((what !== 'petEvent' && what !== 'pet event') || !args || args.length === 0) return null;
  const e = args[0];
  let sp1;
  if (args.length > 1) {
    const c = args[1];
    sp1 = c in UTIL_SPRITES ? utilSprite(run, c) : (run.props[c] ?? c);
  } else {
    sp1 = run.props[src] ?? run.area.find((q) => q.id === src) ?? null;
  }
  return [e, sp1, EMPTY, null];
}

// The PushEvent(s) behind such a run event, made as it is logged (SceneRun.event)
export const SCENE_EVENTS = new Set(['petEvent', 'pet event', 'petEventFrom', 'pushEvent']);
export function deliverSceneEvent(run, ev) {
  const a = sceneEventArgs(run, ev);
  if (a === null) return;
  const [e, sp1, sp2, exclude] = a;
  if (!Array.isArray(exclude)) { pushEventToAllPetz(run, e, sp1, sp2, exclude); return; }
  for (const b of petBrains(run)) if (b.sprite?.id === exclude[1]) b.pushEvent(e, sp1, sp2);   // on one pet
}

// EmotionManager (vtable 0x0059AC40; the pet's at +0x3D58)
export class EmotionManager {
  constructor() {
    this.tokens = Array.from({ length: N_EMOTIONS }, () => new EmotionToken());
    this.countdown = 0;
    this.pet = null;
  }

  // InitEmotions 0x0049B380 (slot 4)
  initEmotions(pet) {
    this.pet = pet;
    this.countdown = 0x1C;
    for (const t of this.tokens) t.clear();
  }

  // UpdateEmotions 0x0049B3D0 (slot 8)
  updateEmotions() {
    this.countdown -= 1;
    if (this.countdown > 0) return;
    this.countdown = 0xE;
    for (let i = 0; i < N_EMOTIONS; i++) {
      const t = this.tokens[i];
      if (t.id === -1) break;
      if (t.value <= 0) this.deleteEmotion(i);
      else this.pet.dispatchEmotions(t);
    }
  }

  clearEmotion(i) { this.tokens[i].clear(); }                          // slot 0xC
  copyEmotion(src, dst) { this.tokens[dst].assign(this.tokens[src]); } // slot 0x10

  // AddEmotion 0x0049B490 (slot 0x14)
  addEmotion(tok) {
    if (this.pet.isNull(tok.sp1) || this.pet.isNull(tok.sp2)) return;
    let i = 0;
    while (i < N_EMOTIONS) {
      const t = this.tokens[i];
      if (t.id === -1) break;
      if (t.id === tok.id && t.sp1 === tok.sp1 && t.sp2 === tok.sp2) {
        if (t.value < tok.value) t.value = tok.value;
        return;
      }
      i += 1;
    }
    if (i === N_EMOTIONS) { this.pet.ev('emotion.full', tok.id); return; }
    if (this.pet.state() === 0x30) return;                           // GetPetCurrentState1
    this.tokens[i].assign(tok);
    this.tokens[i].f28 = 0;
  }

  // DeleteEmotion 0x0049B590 (slot 0x18)
  // DeleteAllEmotionsWithSprite 0x0049B700 (slot 0x24)
  deleteAllEmotionsWithSprite(sp) {
    for (let i = 0; i < N_EMOTIONS; i++) {
      const t = this.tokens[i];
      if (t.id === -1) break;
      if (t.sp1 === sp || t.sp2 === sp) { this.deleteEmotion(i); i = -1; }
    }
  }

  deleteEmotion(i) {
    for (let j = i; j < N_EMOTIONS - 1; j++) this.copyEmotion(j + 1, j);
    this.clearEmotion(N_EMOTIONS - 1);
  }

  // slot 0x1C, 0x0049B5D0
  getEmotionValueTowardsSprite(id, sp) {
    for (const t of this.tokens) {
      if (t.id === -1) break;
      if (t.id === id && t.sp1 === sp) return t.value;
    }
    return 0;
  }
}

// ------------------------------------------------------------------------------------------------
// The mixin

// UpdateLinezFileStuff 0x0051AA30's [fudge, blend] for an age
export function growthOf(age) {
  if (age < JUVENILE_AGE) return [ftol((JUVENILE_AGE - age) * 2.0), 0];
  return [0, ftol((age - JUVENILE_AGE) * 100.0 / (100 - JUVENILE_AGE))];
}

export class SensorsMixin {
  // -- init ---------------------------------------------------------------------------------
  initSensors() {
    const keep = (k, d) => (k in this ? this[k] : d);       // 
    this.f3E20 = keep('f3E20', 0);
    const run = this.pet?.run;
    this.f3E08 = keep('f3E08', 0x82);
    this.f3E10 = keep('f3E10', 0);
    this.f3E30 = -1;
    this.f3E39 = 0;
    this.f3E40 = 0;
    this.f3E44 = 0x46;
    this.f3E48 = -1;
    this.f3E4C = -1;
    this.f3EA4 = keep('f3EA4', 0);
    this.f3EA5 = 0;
    this.f3ED0 = 0;
    this.f3ED4 = 0;
    this.f3ED8 = 0;
    this.f3EE8 = 0;
    this.f3F38 = null;
    this.f3F3C = 300; this.f3F40 = 0x96; this.f3F44 = 0x46; this.f3F48 = 0x46; this.f3F4C = 0;
    // SocialAwareness +0x14: frame last noticed by sprite id. PORT: keyed by the sprite itself
    // 
    this.f3F50 = new Map();
    this.f48B0 = 0;
    this.f48C0 = null;
    this.f48D0 = null;
    this.f48E0 = null;
    this.f4910 = 0;
    this.f4916 = 0; this.f4917 = 0;
    this.f4919 = 0;
    this.f491A = keep('f491A', 0);
    this.f4924 = 1;
    this.f4928 = 0;
    this.f492C = keep('f492C', 0);
    this.f4930 = 0;
    this.f4940 = null;
    this.f4970 = 0;
    this.f4A50 = [0, 0, 0];
    this.f4A5C = [0, 0, 0];
    this.f4A78 = 0; this.f4A79 = 0; this.f4A7A = 0;
    this.f4A7C = 0;
    this.f4A80 = 0;
    this.f3DEC = 0; this.f3DF0 = 0; this.f3DF4 = 0; this.f3DF8 = 0;
    this.f3DFC = 0; this.f3E00 = 0; this.f3E04 = 0;
    this.f3B70 = keep('f3B70', 0);
    this.f3310 = keep('f3310', -1);
    this.f4B20 = null;
    this.f4BA0 = 0;
    this.f3B7C = 0;
    this.f3B8C = keep('f3B8C', null);
    this.f3B90 = keep('f3B90', -1);
    this.eventsQ = [];            // +0x4B4C EventList
    this.f4B58 = 0;
    this.voice = [];              // +0x4B5C pfvector<VoicePhraseToken>, the newest first
    // Personality (+0x4BDC, ctor 0x004CCEE0): +0 last relax time, +4 = goal attitude 10 + 10 (PORT:
    // 0x46 without a personality); then InitPetSprite's LearnAboutSprite calls (personality.js)
    this.personalityT0 = this.timeNow();
    const pers = this.personality ?? null;
    this.personalityDt = pers !== null ? pers.relaxInterval() : 0x46;
    if (pers !== null && (this.sprite ?? null) !== null) this.learnNewPetSprites();
    this.fatness = null;
    this.emotions = new EmotionManager();     // +0x3D58
    this.emotions.initEmotions(this);
    const clock17 = () => this.timeGetTime17();
    this.bio = Array.from({ length: N_BIO }, () => new XBrain(clock17));   // PetzInfo+0x9B0
    this.loadPetBiorhythms();
  }

  // PetSprite::IsThisATrainableTreat 0x0049CB00 (vslot 0x784)
  isThisATrainableTreat(sp) {
    if (sp === null) return false;
    return this.getAdjValueOf(sp, 0xB) > 0x59 && this.getAdjValueOf(sp, 2) !== 5
      && this.getAdjValueOf(sp, 0xC) === 100;
  }

  incrementTraitValue3() {}       // CharacterSprite::IncrementTraitValue3 0x00531C30: `ret 0xC`
  decrementTraitValue3() {}       // CharacterSprite::DecrementTraitValue3 0x00531C40: `ret 0xC`

  // PetSprite::AmIPetting 0x00552180 (vslot 0x5DC)
  amIPetting() { const s = this.state(); return s === 0x34 || s === 0x35 || s === 0x36 || s === 0x37; }

  // vslot 0x5EC 0x005145D0; a sprite not in the table (never noticed): -1000, noticed at once
  getFrameLastNoticed(id) { return id && this.f3F50.has(id) ? this.f3F50.get(id) : -1000; }
  // vslot 0x5F0 0x00514610: 300 places; when they are taken a new one is lost
  setFrameLastNoticed(id, f) { if (this.f3F50.has(id) || this.f3F50.size < 300) this.f3F50.set(id, f); }

  // -- biorhythms ---------------------------------------------------------------------------
  biorhythm(i) { return this.bio[i].getVal(); }
  getPetBiorhythm2(n) { return this.bio[n].getVal(); }           // vslot 0x718 0x00490390
  setPetBiorhythm3(n, v) { this.bio[n].setVal(v); }              // vslot 0x71C 0x004903D0

  // PetzInfo::GetIsNewborn 0x00556B60
  getIsNewborn() { const a = this.bio[8].getVal(); return a >= 0 && a < INFANT_AGE; }
  // PetzInfo::GetIsInfant 0x00556BA0
  getIsInfant() { const a = this.bio[8].getVal(); return a >= INFANT_AGE && a < JUVENILE_AGE; }
  // PetzInfo::GetIsAdult 0x00556C80 (one rand() draw between 12 and 30; sic: older is less adult)  [ORIG-BUG OB-59]
  getIsAdult() {
    const a = this.bio[8].getVal();
    if (a < JUVENILE_AGE) return false;
    if (a >= ADULT_AGE) return true;
    const r = (this.rng.rand() >> 2) % 100;
    return !(r < ftol((a - JUVENILE_AGE) * JUVENILE_SCALE));
  }

  // PetSprite::LoadPetBiorhythms 0x0051AB40 (vslot 0x8E4)
  loadPetBiorhythms() {
    const b = this.bio;
    for (const [i, t, c, r] of [[0, 2, 0, 30], [1, 2, 0, 30], [2, 1, null, null], [3, 2, 0, 5], [4, 2, 0, 5],
      [6, 2, 10, 10], [5, 1, null, null], [7, 1, null, null], [8, 1, null, null]]) {
      b[i].initBrain(t, i);
      if (c !== null) { b[i].setCenterVal(c); b[i].setCenteringRate(r); }
    }
    const f274 = this.shlByte('f274');
    const host = this.amIHostChar();
    if (f274 === 0 || host) {
      b[2].setVal(50);
      b[7].setVal(0);
      b[8].setVal(host ? ADULT_AGE : JUVENILE_AGE);
    } else {
      for (const [i, v] of Object.entries(this.PORT_SAVED_BIO)) b[i].val = v;   // PORT: the .pet file
      // its last time out in this session (petinit.js)
      (this.PORT_SAVED_BRAINS ?? []).forEach((q, i) => { [b[i].prev, b[i].next, b[i].phase] = q; });
    }
    let fresh = true;
    if (f274 !== 0 && !host && !this.shlByte('b2B') && !((this.petzinfo || {}).f4 || 0)) {
      if (ftol(this.PORT_MINUTES_SINCE_SAVE) <= 0x1E) fresh = false;
    }
    if (fresh) {
      b[0].setVal(100);
      b[1].setVal(50);
      const v3 = this.percentChance(b[2].getVal() >= 0x19 ? 5 : 0x19) ? this.rand2(0x32, 0x64) : 0;
      b[3].setVal(v3);
      b[4].setVal(0);
      let v5 = 0;
      if (this.percentChance(5) && b[8].getVal() > 0) v5 = this.rand2(0x32, 0x64);
      b[5].setVal(v5);
      b[6].setVal(0);
    }
    this.f3E48 = -1;
  }

  // Personality::RelaxAssociations 0x004CDAC0
  relaxAssociations() {
    if (ftol(this.timeNow() - this.personalityT0) > this.personalityDt) {
      if (this.personality) this.personality.matrix.relax();
      this.personalityT0 = this.timeNow();
    }
  }

  // PetSprite::UpdateLinezFileStuff 0x0051AA30 (vslot 0x8EC): at the pet's initialisation and when its
  // age changes: Linez::Average, the scale fudgers,
  // ReloadLinezFile, LoadChangedColors, the next BallState's scales.  Clothes put on since the load are
  // lost [ORIG-BUG OB-184], paint goes back to the last loaded or saved [ORIG-BUG OB-185].  No rand().
  updateLinezFileStuff() {
    const age = this.bio[8].getVal();
    const [fudge, blend] = growthOf(age);
    this.ev('linez.update', age, 100 - blend, 0 - fudge);
    const pd = this.pet?.drawer ?? null;
    if (pd === null) return;                            // the self-tests' fakes
    pd.average(100 - blend);
    this.setFudgerNow(0xED0, 0 - fudge);
    this.setFudgerNow(0xE18, 0 - fudge);
    pd.reloadLinezFile();
    loadChangedColors(pd, pd.savedColors);
    const nbs = this.pet.vm.nbs;
    [nbs.pet_scale, nbs.ball_scale] = pd.L.defaultScales;
  }

  // InitPetSprite 0x0054DAF2..0x0054DB17: +0x3E48 = the age, then UpdateLinezFileStuff
  initLinezFileStuff() {
    this.f3E48 = this.bio[8].getVal();
    this.updateLinezFileStuff();
  }

  // PetSprite::HandleBiorhythms 0x004BB870 (vslot 0x4E0)
  handleBiorhythms() {
    for (const x of this.bio) x.update();
    this.relaxAssociations();
    this.f3E40 += 1;
    if (this.f3E40 >= AGE_WRAP) { this.f3E40 = 0; this.bio[8].increment(6); }
    if (this.bio[8].getVal() !== this.f3E48) { this.f3E48 = this.bio[8].getVal(); this.updateLinezFileStuff(); }
    if (this.f3E40 % 0x9D8 === 0) {
      // 0x004BB98A, 0x004BBA35: GetOtherPetSprites' bool answer is taken for the count: the first alone [ORIG-BUG OB-370]
      for (const o of this.getOtherPetSprites(-1).slice(0, 1)) this.modifyCourtshipStage(o, 0);
    } else if (this.f3E40 % 0x690 === 0) {
      for (const o of this.getOtherPetSprites(-1).slice(0, 1)) this.modifyCourtshipStage(o, 1);
    }
    const v = this.bio[2].getVal();
    if (v !== this.f3E4C) {
      this.f3E4C = v;
      const hi = this.mapTraitToRange(0xF, 0x46, 0x50);
      const lo = this.mapTraitToRange(0xF, 0xA, 0x1E);
      let fat;
      if (v > hi) fat = 0x32 - ftol((v - hi) / (100 - hi) * -50.0);
      else if (v < lo) fat = 0x32 - ftol((lo - v) / lo * 50.0);
      else fat = 0x32;
      this.setFatness(fat, false);
    }
    if (this.f3E44 > 0) { this.f3E44 -= 1; return; }
    const g = getActiveGoal(this);
    if (g !== null && g.f17) return;                     // (the countdown stays 0)
    this.f3E44 = 0x8C;
    this.gm.searchAndAddGoal(1, -1, EMPTY, EMPTY, false);
    if (this.percentChance(this.shlByte('b2B') ? 0x19 : 0xF)) generateNewGoal(this);   // vslot 0x2DC
    this.f4A78 = 0;
    if (this.percentChance(1) && this.percentChance(0x1E)) this.f3E39 = 1;
    if (this.shlByte('f274') === 0 && this.percentChance(5)) this.pushEvent(0x33, EMPTY, this.cursorSprite);
    if (this.getPetBiorhythm2(2) > 0x5A || this.getPetBiorhythm2(1) > 0x5F) {
      this.decrementTraitValue3(this, 0, 0x19);
      this.decrementTraitValue3(this, 2, 0x19);
      this.incrementTraitValue3(this, 1, 0x19);
    }
    if (this.getPetBiorhythm2(2) < 0xA || this.getPetBiorhythm2(1) < 0xA) {
      this.incrementTraitValue3(this, 0, 3);
      this.incrementTraitValue3(this, 2, 3);
      this.decrementTraitValue3(this, 1, 3);
    }
    if (this.getTraitValue2(this, 0xB) === 100) {
      this.bio[5].setVal(100);
      this.bio[3].setVal(100);
      this.infectOthers(1);
    }
  }

  // -- events -------------------------------------------------------------------------------
  // A NULL sprite. With EMPTY merged into null a value cannot show it: the tokens' sp1Null / sp2Null do
  isNull(sp) { return sp === null && EMPTY !== null; }

  // PetSprite::PushEvent 0x0049BD30 (vslot 0x77C) + EventList::PushEvent 0x0049BC20
  pushEvent(e, sp1, sp2) {
    sp1 = sp1 === null ? EMPTY : sp1;
    sp2 = sp2 === null ? EMPTY : sp2;
    const tok = new EventToken(e, sp1, sp2);
    this.ev('pushEvent', e, sp1, sp2);
    if (e === 0xB) {
      this.f4B58 = 1;
      this.handleSpriteDestroyed(sp1);                    // vslot 0x4EC
      return;
    }
    if (!this.hostIsArea()) return;
    let free = -1;
    for (let i = 0; i < this.eventsQ.length; i++) {
      const t = this.eventsQ[i];
      if (t.same(tok)) return;
      if (free < 0 && t.id <= -1) free = i;
    }
    if (free >= 0) this.eventsQ[free] = tok; else this.eventsQ.push(tok);
  }

  // sp->PushEvent(e, sp1, sp2) (vslot 0x77C) on another pet; a pet without a brain (PORT): logged
  pushEventTo(sp, e, sp1, sp2) {
    this.ev('pushEventTo', sp, e, sp1, sp2);
    const o = brainOf(sp);
    if (o !== null) o.pushEvent(e, sp1, sp2);
  }

  // PushEventToAllPetz 0x0054B3B0(e, sp1, sp2, exclude) from this pet's code
  pushEventToAllPetz(e, sp1, sp2, exclude) {
    this.ev('pushEventToAllPetz', e, sp1, sp2, exclude);
    const run = this.pet?.run;
    if (run) pushEventToAllPetz(run, e, sp1, sp2, exclude);
  }

  // PetSprite::HandleEvents 0x0049BE40 (vslot 0x780; twice per RunUpdate)
  handleEvents() {
    const q = this.eventsQ;
    let flag = this.f4B58;
    for (let i = q.length - 1; i >= 0; i--) {
      const t = q[i];
      if (t.id === 0xC) {
        const sp = t.sp1; const p = t.p1;
        this.handleSpriteDestroyed(sp);                    // vslot 0x4EC
        for (let j = q.length - 1; j >= 0; j--) {
          const u = q[j];
          if (u.id > -1 && (u.p1 === p || u.p2 === p)) u.initialize();
        }
        flag = 1;
      }
      if (t.id > -1 && (t.sp1Null || t.sp2Null)) { t.initialize(); flag = 1; }   // 0x0049BF07: its sprite was freed since
    }
    for (let i = 0; i < q.length; i++) {             // the count re-read: events pushed meanwhile too
      const t = q[i];
      if (t.id > -1) this.handleOneEvent(t);
    }
    if (flag) this.gm.printOutGoals();
    this.eventsQ = [];
    this.f4B58 = 0;
  }

  handleOneEvent(t) {
    const e = t.id, sp1 = t.sp1, sp2 = t.sp2;
    const adj = (sp, n) => this.getAdjValueOf(sp, n);
    const gm = this.gm;
    const a0 = adj(sp1, 0);
    let spFlag = a0 === 4 || adj(sp1, 0) === 5;
    if (e === 0x14) {
      const g = gm.activeGoalToken().goal;
      if (g === G_PAUSE || gm.activeGoalToken().goal === G_LOOK_AROUND_AT_TOYS) this.resetStack(0, 5);
    }
    if (this.f3EE8 !== 0 || this.f3E10) return;
    if ((e === 3 || e === 5) && gm.activeGoalToken().goal === G_TRAIN_TRICKS
        && gm.activeGoalToken().sp1 === sp1 && this.f3E30 !== -1) {
      this.detachSprites(-1, 0x29A);
      if (this.getDistanceToSprite1(sp1) < this.f3E08 * 2) this.learnTrick(1);   // vslot 0x898
    }
    if (this.getIsNewborn()) {
      if (e === 0x14) {
        if (adj(sp1, 2) === 0x12 && this.isSpriteBeingHeldByCursor1(sp1)) {
          gm.addGoal(new GoalToken(G_SUCKLE, 0x63, sp1, sp2, -1, -1, -1));
          return;
        }
      } else if (e === 0x13) {
        if (sp2 !== null && sp2 !== EMPTY && sp2 !== this.cursorSprite
            && this.getIsPetzOf(sp2) && !this.amIYourChild(sp2)) {
          const o2 = brainOf(sp2);                                    // sp2 vslot 0x904: the registry Goal
          const g2 = o2 !== null && o2 !== undefined && o2.gm ? getActiveGoal(o2) : null;
          if (this.percentChance(0x14) && (g2 === null || !g2.f17)) {
            gm.addGoal(new GoalToken(G_DEFEND_ME, 0x63, sp1, sp2, -1, -1, -1));
            return;
          }
        }
      }
    }
    if (this.f3EA5) return;
    let love = adj(sp1, 0x11);
    let skipVoice = false;
    if (love !== 0) {
      if (love === -1) love = 0;
      if (e === 0x11) {
        if (this.getLoveOf(sp1)) love = 0x32;
        skipVoice = true;
      }
    }
    if (!skipVoice) {
      if (e === 0x35) { this.pushPhrase(this.voicePhrase0x35()); return; }
      if (e === 0x34) this.f4917 = 1;
      else if (e >= 0x36 && e <= 0x38) this.pushPhrase(e + 0x3B2);
    }
    if (adj(sp1, 0x12) === 100) this.eventHandler('EventDisciplineToy', t);   // 0x7A0
    if (adj(sp1, 0x10) === 100) this.eventHandler('EventMedicine', t);        // 0x7B0
    if (love) this.eventHandler('EventAphrodisiac', t);                        // 0x78C
    if (e === 9) this.eventLoudNoise(t, 100);                                 // 0x7AC
    else if (e === 0xA) this.eventHandler('EventIngested', t);                 // 0x7A4
    else if (e === 0x17) this.eventHandler('EventOverDisciplined', t);         // 0x7B4
    if (adj(sp1, 0x1E) >= 0x5A) this.eventHandler('EventPaint', t);            // 0x7B8
    if (e === 0xF || e === 0x10) this.eventHandler('EventClothed', t);         // 0x798
    if (adj(sp1, 2) === 0x25 || (this.getAdjValue(1) === 0 && adj(sp1, 2) === 0x24)) {
      this.eventHandler('EventWateringCan', t);                                // 0x7CC
    }
    if (e === 0x3F) this.eventHandler('EventLedgesRemoved', t);                // 0x7A8
    else if (e === 2 || e === 3) { if (t.sp2 === this.sprite) return; }
    const g = getActiveGoal(this);
    if (g !== null && g.f17) return;
    if (this.getIsNewborn()) return;
    if (e === 0x30) {
      this.eventHandler('EventCamera', t);                                     // 0x794
    } else if (e === 1) {
      if (!this.isThisAPet(sp1)) {
        if (this.percentChance(this.mapTraitToRange(2, 0x4B, 0x32)) || this.shlByte('b2B')) {
          gm.deleteAllGoalsWithSprite(sp1, false);
          maybeAddPauseGoal(this, -1);                                         // vslot 0x2E0(-1)
          gm.printOutGoals();
          return;
        }
      }
    } else if (e === 6) {
      this.f3ED4 += 5;
      if (this.f3ED4 < 6 && this.getDistanceToSprite1(sp1) > this.f3E08) return;
      this.f3ED4 = 0;
    } else if (e === 0xD) {
      if (this.f3EA4 && sp1 !== null) this.lookAtSprite1(sp1);                 // vslot 0x6AC
    }
    const to901 = !!this.shlByte('b2B') || !this.shl30();
    if (!to901) {
      const go886 = true;
      if (this.isThisAPet(sp2) && !(e >= 0x18 && e <= 0x25) && !(e >= 0x26 && e <= 0x2A)) {
        if (!this.getIsNewbornOf(sp2) || this.percentChance(0x19)) {
          const r = this.sensorRelationship(sp2);                              // vslot 0x74C(sp2, &r, 1)
          if ((!r.f4 && sp2 !== this.sprite) || e === 0x16) {
            gm.addGoal(new GoalToken(G_GREET_PET, 0x62, EMPTY, sp2, 0x168, -1, -1));
            return;
          }
        }
      }
      if (go886) {
        if (adj(sp1, 0) === 6 || this.isThisAMouse(sp1)) {
          if (this.isThisATrainableTreat(sp1)) {
            spFlag = true;
          } else {
            const r = this.sensorRelationship(sp1);
            if ((!r.f4 && sp1 !== this.sprite) || e === 0x16) {
              this.eventHandler('EventUnfamiliarSprite', t);                   // 0x7C4
              return;
            }
          }
        }
      }
    }
    if (sp2 === this.cursorSprite) this.eventCursor(t, 100);                   // 0x79C
    if (this.isThisAPet(sp2)) this.eventHandler('EventPet', t);                // 0x7BC
    if (this.isThisATrainableTreat(sp1)) this.eventHandler('EventTreat', t);   // 0x7C0
    if (e === 0x3B) this.eventHandler('EventBackgroundChange', t);             // 0x790
    if (sp2 === this.cursorSprite && e !== 0x13 && e !== 8) this.gotPlayedWith();   // 0x7DC
    gm.searchAndAddGoal(0, e, sp1, sp2, spFlag);
  }

  // PetSprite::EventCursor 0x0049D5F0 (vslot 0x79C)
  eventCursor(t, n) {
    const e = t.id;
    if (e === 0x33) {
      const prop = this.myGet1AlpoByAdj(0, 0, 2, 0, 2, -1);
      if (prop === null) return;
      if (this.gm.activeGoalToken().goal === G_IN_BASKET) return;
      this.gm.deleteAllGoalsBeyondIndex(-1, false);
      this.gm.addGoal(new GoalToken(G_IN_BASKET, 0x62, prop, EMPTY, 0, -1, -1));
    } else if (e === 0x2F || e === 0x31 || e === 0x32) {
      this.ev('unported', 'EventCursor', e);
    }
  }

  // PetSprite::EventLoudNoise 0x0049E170 (vslot 0x7AC; n = 100, unread):
  eventLoudNoise(t, n) {
    const gm = this.gm;
    const free = (this.f4904 ?? -1) === -1;
    if (this.percentChance(this.getTraitValue2(this.sprite, 0xD)) && free) {
      gm.addGoal(new GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1));
      return;
    }
    if (this.getDistanceToSprite1(t.sp1) < this.f3E08 * 2) {
      gm.addGoal(new GoalToken(G_SPRAYED, 0x64, t.sp1, t.sp2, 0x1FE, 0, -1));
      return;
    }
    if (this.getAdjValue(1) === 1 && this.percentChance(0x14) && free) {
      gm.addGoal(new GoalToken(G_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x1F6, 0, 0));
      return;
    }
    if (this.getAdjValue(1) === 0 && free) {
      gm.addGoal(new GoalToken(G_RUN_AWAY_FROM_SPRITE, 0x62, t.sp1, EMPTY, 0, -1, -1));
    }
  }

  // PetSprite::GotPlayedWith 0x004BD910 (vslot 0x7DC)
  gotPlayedWith() {
    const pi = this.petzinfo;
    const now = this.timeNow();
    // difftime * c_SecondsToDays (1/86400, 0x0059BED8); Record('PLAY', 100 - GetPetBiorhythm2(7), 0x3C)
    if (ftol((now - (pi.f30 ?? 0)) * (1.0 / 86400.0)) > 0) this.bio[7].decrement(pi.f18 ?? 0);
    this.ev('vetRecord', 'PLAY', 100 - this.getPetBiorhythm2(7), 0x3C);
    vetRecord(this, 'PLAY', 100 - this.getPetBiorhythm2(7), 0x3C);
    pi.f30 = now;
    pi.f44 = now;
  }

  // -- catnip -------------------------------------------------------------------------------
  // PetSprite::HandleCatnipped(bool) 0x004BC4D0 (vslot 0x4F4; RunUpdate passes false)
  handleCatnipped(flag) {
    const gm = this.gm;
    this.ev('vetRecord', 'CATN', this.getPetBiorhythm2(4), 0x3C);
    vetRecord(this, 'CATN', this.getPetBiorhythm2(4), 0x3C);
    if (this.f3F38 !== null) this.spritePlayFoleySound(this.f3F38, 5, -1);
    const s = this.pickSpriteAttitudeState(0x26);
    if (s === 1) {
      this.f3E39 = 1;
    } else if (s === 2) {
      gm.deleteAllGoalsBeyondIndex(-1, false);
      this.setPetBiorhythm3(0, 0);
      gm.addGoal(new GoalToken(G_SLEEP, 0x63, EMPTY, EMPTY, 1, 1, 0));
    } else if (s === 3) {
      gm.deleteAllGoalsBeyondIndex(-1, false);
      this.setPetBiorhythm3(3, 100);
      this.setPetBiorhythm3(0, 0x19);
      this.detachSprites(-1, 0x29A);
      gm.addGoal(new GoalToken(G_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0));
      return;
    } else if (s === 4) {
      this.incrementTraitValue3(this, 4, 100);
      gm.addGoal(new GoalToken(G_NAUGHTY, 0x63, EMPTY, EMPTY, -1, -1, -1));
      return;
    } else if (s === 5) {
      this.setPetBiorhythm3(5, 100);
    } else if (s === 6) {
      gm.addGoal(new GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1));
      return;
    }
    if (!flag) gm.addGoal(new GoalToken(G_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x12E, 0, -1));
  }

  // -- voice --------------------------------------------------------------------------------
  // VoicePhraseHistory::PushPhrase 0x0056C1E0 (+0x4B5C): the others move up one (memmove 0x0056C2D1) and
  // the new one becomes the FIRST
  pushPhrase(phrase) { this.voice.unshift(new VoicePhraseToken(phrase, this.frame())); }

  // PetSprite::HandleVoiceRecognition 0x0056C3D0 (vslot 0x610)
  handleVoiceRecognition() {
    let reacted = false;
    for (let i = this.voice.length - 1; i >= 0; i--) {
      const v = this.voice[i];
      if (cDiv(this.frame() - v.frame, 14) >= 0x14 && i >= 3) {
        this.voice.splice(i, 1);
      } else if (!v.handled) {
        this.unported('ReactToVoiceInterpretation', v.phrase);
        v.handled = 1;
        reacted = true;
      }
    }
    if (!reacted && this.f4917) this.unported('ReactToVoiceInterpretation', -2);
  }

  // -- social -------------------------------------------------------------------------------
  startDiversion(sp) {
    this.f48D0 = sp;
    this.f3F4C = this.rand2(0xA, 0x1E);
    this.f48E0 = this.f3384;
    this.setHeadTracking(1, sp, 0, 0x9C4, 0);
    this.f3F48 = this.rand2(-1, 4) + this.f3F44;
  }

  // PetSprite::HandleSocialAwareness 0x00513B30 (vslot 0x5E0)
  handleSocialAwareness() {
    const rect = this.getSpriteDrawRect1(this.sprite);
    const s = this.f3F3C, tt = this.f3F40;
    const A = [rect[0] - s, rect[1] - s, rect[2] + s, rect[3] + s];
    const B = [rect[0] - tt, rect[1] - tt, rect[2] + tt, rect[3] + tt];
    const w = this.getAdjValue(1) === 0 ? 0x1F4 : 0xC8;
    const C = [A[0] - w, A[1] - w, A[2] + w, A[3] + w];
    if (this.f48D0 !== null) {
      if (this.f3384 !== null && this.f3384 !== this.f48D0) {
        this.f48D0 = null;
      } else if (this.frame() - this.getFrameLastNoticed(this.spriteId(this.f48D0)) > this.f3F4C) {
        this.f48D0 = null;
        this.setHeadTracking(this.f48E0 === null ? 0 : 1, this.f48E0, 0, 0x9C4, 0);   // (1 with NULL: the same as off)
      }
    }
    for (const o of this.otherPets()) {
      if (o === this.sprite) continue;
      const r = this.getSpriteDrawRect1(o);
      if (!overlap(A, r)) continue;
      const so = this.spriteState(o);
      if (this.state() === 0xE || so === 0xE || so === 0x10) continue;
      const oid = this.spriteId(o);
      if (this.frame() - this.getFrameLastNoticed(oid) <= this.f3F48) continue;
      this.pushEvent(0x13, EMPTY, o);
      this.setFrameLastNoticed(oid, this.frame());
      if (this.f3EA4 && overlap(B, r) && this.f48D0 === null) this.startDiversion(o);
    }
    const lst = [];
    let evt = -1;
    if (this.f4919 || this.f3E20 % 0x2A === 0) {
      this.getAllToysInto(lst);
      evt = this.state() === 0xA ? 0x15 : 0x13;
    } else if (this.f3E20 % 5 === 0) {
      evt = 0x14;
      const ug = this.userGrab();
      if (ug !== null && !this.getIsPetzOf(ug)) lst.push(ug);
      const area = this.shl.r2AC ?? [0, 0, 0, 0];
      for (const m of this.miceInArea()) {
        if (this.spriteState(m) !== 1 && overlap(this.getSpriteDrawRect1(m), area)) lst.push(m);
      }
    }
    for (const sp of lst) {
      if (sp === null || this.isSpriteInShelf1(sp)) continue;
      if (this.isSpriteInStrongContainer1(sp) && !this.vslot264(sp)) continue;
      const [x, y] = this.getSpriteLocation1(sp);
      if (!this.isThisAMouse(sp) && this.getAdjValueOf(sp, 0x24) <= 0x32) {
        if (!inRect(x, y, B)) continue;
      } else if (!inRect(x, y, C)) continue;
      const fr = this.frame();
      const sid = this.spriteId(sp);
      if (!(fr - this.getFrameLastNoticed(sid) > this.f3F48 || evt === 0x14 || evt === 0x15)) continue;
      const ug = this.userGrab();
      if (!(sp === ug && this.f48C0 === ug && fr - this.f48B0 < 0x46)) {
        this.pushEvent(evt, sp, this.cursorSprite);
        if (sp === ug) { this.f48B0 = this.frame(); this.f48C0 = ug; }
      }
      this.setFrameLastNoticed(sid, this.frame());
      if (this.f3EA4 && this.f48D0 === null) this.startDiversion(sp);
    }
  }

  // -- tugging / petting --------------------------------------------------------------------
  // PetSprite::HandleUserTugging 0x004BBD70 (vslot 0x4E4): a goal of priority >= 100 -> CleanUpAfterTugging(0)
  // (0x004BBF9C); the draws only on a left press with the cursor in the held sprite's rect. (The brain runs
  // pethand.js's transcription, which overrides this one.)
  handleUserTugging() {
    if (this.f4970) {
      if (this.gm.getCurrentGoalOf(-1, null, null, 100) !== null) this.unported('CleanUpAfterTugging', 0);
      return;
    }
    const ctl = this.getControlSprite();
    if (ctl === null || this.isThisAPet(ctl)) return;
    if (!this.shlByte('b2DA') || this.shlByte('b2DB')) return;
    const [cx, cy] = this.getSpriteLocation1(this.cursorSprite);
    if (!inRect(cx, cy, this.getSpriteDrawRect1(ctl))) return;
    const h = this.hostAlpo();
    const hostFlag = false;
    if (h !== null) this.unported('host.vslot244');      // PORT: the host's IsBasketLike (vslot 0x244)
    const letGo = this.percentChance(this.mapTraitToRange(2, 0x50, 0))
      && this.percentChance(this.mapTraitToRange(4, 0x64, 0));
    if (this.f3310 === this.mapFromUBall(3) && this.shl30() && this.getAdjValue(1) !== 0
        && !hostFlag && !letGo) {
      this.f4970 = 1;
      this.f4B20 = this.cursorSprite;
      this.resetStack(1, 5);
      this.newState(0x3B);
      return;
    }
    this.detachSprites(-1, 0x29A);
    this.unported('AttachedToGrabbing', ctl);
    this.mapAndPlayPetSound(9);
  }

  // PetSprite::HandlePetting 0x004BBFC0 (vslot 0x4E8)
  handlePetting() {
    let f12 = false;
    if (this.f4970 || !this.gm.processing || this.state() === 0x41) return;
    let go34b = !!(this.amIPetting() || this.f4A78 || this.f4A80);
    if (!go34b) {
      const [x, y] = this.getSpriteLocation1(this.sprite);
      const inR = inRect(x, y, this.pettingRect());
      if (this.f491A) go34b = true;
      else if (this.whichBallBeingPet() === this.mapFromUBall(0)) go34b = true;
      else if (this.f3B70 === -30000 && inR) go34b = true;
    }
    if (!go34b) {
      const busy = this.gm.getCurrentGoalOf(-1, null, null, 100) !== null;
      const ug = this.userGrab();
      f12 = this.state() === 0x30;
      let f11;
      if (ug === null) { const s = this.state(); f11 = s === 0x43 || s === 0x3D; } else f11 = this.getAdjValueOf(ug, 2) !== 6;
      for (let k = 0; k < 3; k++) { this.f4A50[k] = this.mapFromUBall(0); this.f4A5C[k] = 0; }
      const h = this.hostAlpo();
      if (!f11 && h !== null) this.unported('host.vslot8/244');
      if (!(busy || f12 || f11)) {
        if (this.handleRewarded4) this.handleRewarded4(ug !== null ? ug : EMPTY, this.cursorSprite, false, true);   // 0x00517670
        else this.unported('HandleRewarded', ug !== null ? ug : EMPTY, this.cursorSprite, 0, 1);
        this.gotPlayedWith();
        if (this.pickSpriteAttitudeState(0x25) === 1 && this.percentChance(0x4B)) this.f3E39 = 1;
        if (this.f3310 !== this.mapFromUBall(3)) this.detachSprites(-1, 0x29A);
        this.f4A79 = 0;
        this.unported('InitPettingModes');
        this.f4A7A = 0;
        this.f4A7C = 6;
        this.f4BA0 = 0;
        this.ev('bannerEvent');
        globalEvent(this.pet.run, 0);
        if (this.getIsNewborn()) this.unported('ILoveYouMom', 0x23);
        this.unported('WhichRegionBeingPet');
        this.resetStack(1, 5);
        this.unported('PetRegionSwitch');
        return;
      }
    }
    if (this.amIPetting() || this.f4A80 || f12) {
      if (this.gm.getCurrentGoalOf(-1, null, null, 100) !== null && !this.f4A80 && !f12) {
        this.unported('CleanUpAfterPetting');
        return;
      }
      const ug = this.userGrab();
      if (ug !== null && this.getAdjValueOf(ug, 2) !== 6) return;
      this.unported('UpdatePettingCursor');
      this.unported('UpdatePettingFuzz');
    }
  }

  // -- case ---------------------------------------------------------------------------------
  // PetSprite::HandleCaseZSort 0x004BB0D0 (vslot 0x4DC): the pet's hand against
  // the carrying case's bottom edge. +0x4928 = 0; hp = GetHandBorderPoint (vslot 0x4F8); the case
  // held by the cursor (vslot 0x334 on g_Case_ptr) clears +0x4930; then, with the case here (vslot
  // 0x354), +0x4924, the case not held, no screen saver (g_ShlGlobals+0x2B), +0x3E10 clear, not in
  // states 0x10/0xD/9/0xA/0x2C/0x2F/0x30, not (state 0x41 and GetGrabbing, vslot 0x220) and the pet's
  // host (+0x3B68) not an AlpoSprite: caseZSort. Always last: +0x3DEC/+0x3DF0 = GetHandBorderPoint,
  // +0x3DF4/+0x3DF8 = GetDrawPoint (vslot 0x34).
  handleCaseZSort() {
    this.f4928 = 0;
    let [hx, hy] = this.getHandBorderPoint();                 // 0x004BB0EA
    const held = this.isSpriteBeingHeldByCursor1(this.caseObj()?.s ?? 'case');   // g_Case_ptr
    if (held) this.f4930 = 0;
    if (this.isShelfHere() && this.f4924 && !held && !this.shlByte('b2B')
        && !this.f3E10 && ![0x10, 0xD, 9, 0xA, 0x2C, 0x2F, 0x30].includes(this.state())
        && !(this.state() === 0x41 && this.getGrabbing() !== null)
        && this.hostAlpo() === null) {
      this.caseZSort(hx, hy);
    }
    [hx, hy] = this.getHandBorderPoint();                      // 0x004BB66B
    this.f3DEC = hx; this.f3DF0 = hy;
    const [dx, dy] = this.getDrawPoint();
    this.f3DF4 = dx; this.f3DF8 = dy;
    this.syncZfix();
  }

  // HandleCaseZSort 0x004BB1E6..0x004BB65B: the push of the
  // case (one rand() % 7 every 5th frame while it is pushed right or down) and the pet's fixed z
  // against the case
  caseZSort(hx, hy) {
    const kase = this.caseObj();
    const [cl, ct, cr, cb] = kase.s.rect;
    const dl = cl - 0x19 < hx && hx < cr + 0x19;
    const down = hy >= cb - 2 && this.f3DF0 <= cb + 2;
    const up = hy <= cb + 2 && this.f3DF0 >= cb - 2;
    const near = dl && (down || up);
    if (this.f4930 === 0 && !near) {
      if (this.f3DFC !== 0 || this.f3E00 !== 0) kase.setVelocity(this.f3DFC, this.f3E00);   // case vslot 0x29C
      this.f3DFC = 0; this.f3E00 = 0; this.f3E04 = 0;
    } else {
      if (near) {
        const v = up ? 1 : 2;
        this.f4928 = v;
        if (this.f4930 === 0) this.f4930 = v;
      }
      const rot = this.getSpriteRotation1(this.sprite);
      let s;
      if (this.getIsNewborn() || this.getIsInfant()) s = 0;
      else if (this.percentChance(0x19)) s = 1;
      else s = cDiv(this.getPetBiorhythm2(8), 50);
      const cx = cDiv(cl + cr, 2), cy = cDiv(ct + cb, 2);
      if (cb - this.areaHorizonAt(cx, cy) < 0x4B) s = 0;
      const lx = Math.min(s, Math.abs(this.f3DFC) + 1);
      const ly = Math.min(s, Math.abs(this.f3E00) + 1);
      let dx = Math.max(-lx, Math.min(lx, hx - this.f3DEC)) + 0;
      let dy = Math.max(-ly, Math.min(ly, hy - this.f3DF0)) + 0;
      if ((dy > 0 && this.f4930 === 1) || (dy < 0 && this.f4930 === 2)) dy = 0;
      if ((dx > 0 && rot > 0) || (dx < 0 && rot <= 0)) dx = 0;
      const [px, py] = kase.getDrawPoint();                    // case vslot 0x34
      kase.setDrawPoint(px + dx, py + dy);                     // case vslot 0x38
      kase.fixRects(false);                                    // case vslot 0x1B0
      if ((dx > 0 || dy > 0) && cRem(this.frame(), 5) === 0) {
        const cat = this.getAdjValue(1) === 0;
        const r = (this.rng.rand() >> 2) % 7;
        this.playSoundIndex(r + (cat ? 0x132 : 0x165), 0, 0x5A, 0, 0);
      }
      this.setHandBorderPoint(hx, hy, dx, dy);
      this.f3DFC = dx; this.f3E00 = dy;
    }
    // 0x004BB504: the pet's z against the case
    const c = kase.s.rect;
    const ov = overlap(c, this.sprite.rect);
    if (!ov) this.f4930 = 0;
    if (!(near || ov)) return;
    let mode;
    if (this.f4930 === 2) mode = 0;
    else if (this.f4930 === 1) mode = 3;
    else {
      const [, y] = this.getHandBorderPoint();                 // 0x004BB587
      mode = y < c[3] ? 0 : 3;
    }
    this.f3B80 = this.f3B8C = kase.s;                          // XTSmartPtr = g_Case_ptr
    this.f3B90 = mode;
    this.f3B7C = 1;
    this.sprite.flag = true;
  }

  // g_Case_ptr 0x00643E2C: the run's petcase.js Case (only read when IsShelfHere0)
  caseObj() { return this.pet?.run?.case ?? null; }

  // The pet's +0x3B8C / +0x3B90 as the scene's z sort reads them (sprite zfix = the target's id,
  // zmode; Brain.toZSort writes them at every change too), and +0x3B7C.
  syncZfix() {
    const t = this.f3B8C ?? null, sp = this.sprite;
    if (this.f3B7C) { this.f3B7C = 0; sp.flag = true; }
    if (t === null && (sp.zfix ?? null) === null) return;
    sp.zfix = t !== null && typeof t === 'object' ? t.id : null;
    sp.zmode = t !== null ? this.f3B90 : null;
  }

  // PetSprite::GetHandBorderPoint 0x004BB6B0 (vslot 0x4F8): j = IsSpriteJuxtaposedWithShelf1(this,
  // false); p1 = GetBallPoint(MapFromUBall(j and paw 8 in air ? 8 : 6)), p2 = (j and paw 0x10 in air ?
  // 9 : 7); r = GetSpriteRotation1: -0x40 <= r <= 0x40 -> the lower one, else the higher. No rand()
  getHandBorderPoint() {
    const j = this.isSpriteJuxtaposedWithShelf1(this.sprite, false);
    let u = j && this.getIfPawIsInAir(8) ? 8 : 6;
    const [x1, y1] = this.getBallPoint(this.sprite, this.mapFromUBall(u));
    u = j && this.getIfPawIsInAir(0x10) ? 9 : 7;
    const [x2, y2] = this.getBallPoint(this.sprite, this.mapFromUBall(u));
    const r = this.getSpriteRotation1(this.sprite);
    if (r >= -0x40 && r <= 0x40) return y1 > y2 ? [x1, y1] : [x2, y2];
    return y1 < y2 ? [x1, y1] : [x2, y2];
  }

  // PetSprite::SetHandBorderPoint 0x004BB7B0 (vslot 0x4FC) (hp, dx, dy; dx and dy are not read):
  // d = case draw rect bottom - hp.y; unless (+0x4930 == 2 and d > 0 and |rot| > 0x60) or (+0x4930 == 1
  // and d < 0 and |rot| < 0x20) the pet's SetDrawPoint moves it down by d
  setHandBorderPoint(hx, hy, dx, dy) {
    const cb = this.caseObj().s.rect[3];
    const [px, py] = this.getDrawPoint();
    const d = cb - hy;
    const a = this.f4930 === 2 && d > 0 && Math.abs(this.getSpriteRotation1(this.sprite)) > 0x60;
    const b = this.f4930 === 1 && d < 0 && Math.abs(this.getSpriteRotation1(this.sprite)) < 0x20;
    if (!a && !b) this.setDrawPoint(px, py + d);
  }

  // CharacterSprite::IsSpriteJuxtaposedWithShelf1 0x0052EDA0 (vslot 0x358) (sp, flag): false for NULL
  // or without the case. r = sp's draw rect, c = the case's: x = r.l or r.r within [c.l, c.r];
  // y = c.t - (r.b - r.t) / 2 < r.b < c.b; j = x and y. flag -> j; else j or GetDrawPoint(sp).y >
  // (c.t + c.b) / 2 (C divisions)
  isSpriteJuxtaposedWithShelf1(sp, flag) {
    if (sp === null || !this.isShelfHere()) return false;
    const r = this.spriteRect(sp), c = this.caseObj().s.rect;   // the cursor too (locomote.js)
    const h = r[3] - r[1];
    const jx = (c[0] <= r[0] && r[0] <= c[2]) || (c[0] <= r[2] && r[2] <= c[2]);
    const jy = c[1] - cDiv(h, 2) < r[3] && r[3] < c[3];
    const j = jx && jy;
    if (flag || j) return j;
    return cDiv(r[1] + r[3], 2) > cDiv(c[1] + c[3], 2);
  }

  // -- emotions -----------------------------------------------------------------------------
  updateEmotions() { this.emotions.updateEmotions(); }                 // 0x0049B3D0 on +0x3D58
  emotionOf(n, sp) { return this.emotions.getEmotionValueTowardsSprite(n, sp); }

  // PetSprite::GetOverallEmotionValue 0x004D2FD0 (vslot 0x2EC)
  getOverallEmotionValue(e) {
    if (!(e >= 1 && e <= 10)) return 0;
    const a = e & 1 ? e : e - 1;
    const b = a + 1;
    let d = 0;
    for (const t of this.emotions.tokens) {
      if (t.id === 0) break;
      if (t.id === a) d += t.value;
      else if (t.id === b) d -= t.value;
    }
    const v = Math.max(0, Math.min(100, d + 0x32));
    return e === a ? v : 100 - v;
  }

  // PetSprite::DispatchEmotions 0x004D2EF0 (vslot 0x300)
  dispatchEmotions(t) {
    if (this.state() === 0x30) return;
    if (ftol(this.timeNow() - this.f3ED0) < 5) return;
    const h = { 1: 'emotionHappy', 2: 'emotionSad', 4: 'emotionAnger', 5: 'emotionCrave', 6: 'emotionFear',
      8: 'emotionJealous', 10: 'emotionShame' }[t.id];
    if (h !== undefined) this[h](t);
  }

  emotionFirst(t, thr) {
    if (t.f28 === 0) {
      t.f28 = 1;
      if (t.value > thr) {
        this.gm.deleteAllGoalsWithSprite(t.sp1, false);
        this.gm.deleteAllGoalsWithSprite(t.sp2, false);
      }
    }
  }

  emotionHappy(t) { this.emotionFirst(t, 0x4B); t.value -= 1; }      // 0x004D30C0 (vslot 0x760)
  emotionSad(t) { this.emotionFirst(t, 0x4B); t.value -= 1; }        // 0x004D3110 (vslot 0x764)

  // 0x004D3160 (vslot 0x768)
  emotionAnger(t) {
    this.emotionFirst(t, 0x4B);
    if (t.value >= 0x5A && this.gm.getCurrentGoalOf(G_EMOTIONAL, t.sp1, null, 0) === null) {
      this.gm.addGoal(new GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2, 0x1F1, 1, 1));
    }
    t.value -= 1;
  }

  // 0x004D3380 (vslot 0x770)
  emotionCrave(t) {
    this.emotionFirst(t, 0x5A);
    if (t.value > 0x55 && this.gm.getCurrentGoalOf(-1, t.sp1, null, 0) === null
        && this.gm.getCurrentGoalOf(-1, null, t.sp2, 0) === null) {
      this.gm.searchAndAddGoal(0, 0x14, t.sp1, t.sp2, false);
    }
    t.value -= 1;
  }

  // PetSprite::EmotionFear 0x004D3420 (vslot 0x76C):
  emotionFear(t) {
    const gm = this.gm;
    this.emotionFirst(t, 0x4B);
    if (t.value <= 0x4B) { t.value -= 1; return; }
    if (this.shlByte('f274') !== 0 && !this.shlByte('b2B')
        && this.getPetBiorhythm2(7) >= (this.petzinfo.f1C ?? 0)) {
      const days = ftol((this.timeNow() - (this.petzinfo.f44 ?? 0)) * (1.0 / 86400.0));
      if (days > 0 && !this.shlByte('b2B')) {
        if (this.amIHostChar()) {
          this.f4B80 = this.getAnyOffEdgePoint(this.sprite);
          this.targetSpriteVslot38(this.f4B80[0], this.f4B80[1]);
          gm.deleteAllGoalsBeyondIndex(-1, false);
          this.detachSprites(5, 0x29A);
          this.f4B9A = 1;
          gm.addGoal(new GoalToken(G_GO_TO_SPRITE, 0x63, this.f4AF0, EMPTY, this.f3E08, -1, -1));
        } else {
          gm.addGoal(new GoalToken(G_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1));
        }
        return;                               // 0x004D3A28: past the decrement
      }
    }
    if (this.percentChance(this.mapTraitToRange(0xD, 0, 0x64))) {
      if (gm.getCurrentGoalOf(G_INSANITY, null, null, 0) === null) {
        gm.addGoal(new GoalToken(G_INSANITY, 0x63, EMPTY, EMPTY, -1, -1, -1));
      }
      t.value -= 1;
      return;
    }
    if (t.value <= 0x55) {
      const d = this.mapTraitToRange(3, 5, 1) * this.f3E08;
      if (this.getDistanceToSprite1(t.sp1) >= d) { t.value -= 1; return; }
    }
    if (gm.getCurrentGoalOf(G_RUN_AWAY_FROM_SPRITE, t.sp1, null, 0) === null) {
      const full = t.value === 100 ? 1 : 0;
      gm.addGoal(new GoalToken(G_RUN_AWAY_FROM_SPRITE, 0x62 + full, t.sp1, EMPTY, full, -1, -1));
    }
    t.value -= 1;
  }

  // 0x004D3A50 (vslot 0x774)
  emotionJealous(t) {
    this.emotionFirst(t, 0x4B);
    if (t.value === 100 && this.gm.getCurrentGoalOf(G_EMOTIONAL, t.sp1, null, 0) === null) {
      const r = this.sensorRelationship(t.sp1);
      this.gm.addGoal(new GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2, 0x1F1 + (r.f8 !== 0 ? 1 : 0), 1, r.f0 === 0 ? 1 : 0));
    }
    t.value -= 1;
  }

  // 0x004D3C60 (vslot 0x778)
  emotionShame(t) {
    this.emotionFirst(t, 0x4B);
    if (t.value === 100 && this.gm.getCurrentGoalOf(G_EMOTIONAL, t.sp1, null, 0) === null
        && this.getAdjValue(1) === 1) {
      this.gm.addGoal(new GoalToken(G_EMOTIONAL, 0x62, t.sp1, t.sp2, 0x1F4, 1, 0));
    }
    t.value -= 1;
  }

  // -- RunUpdate ----------------------------------------------------------------------------
  // RunUpdate after AlpoSprite::RunUpdate up to and including the second HandleEvents; false when
  // RunUpdate returns early (the +0x492C countdown)
  runSensorsPre() {
    this.f3E20 += 1;
    this.f4916 = 0;
    this.f4917 = 0;
    this.f3ED4 -= 1;
    if (this.f3ED4 < 0) this.f3ED4 = 0;
    if (this.f3ED8) { this.f3ED8 = 0; this.handleCatnipped(false); }
    if (this.f491A && !this.shlByte('b2DA')) this.f491A = 0;
    if (this.f4940 !== null) {
      const o = this.f4940;
      if (Object.getPrototypeOf(o) === Object.prototype) {   // a scene sprite: its AlpoSprite fields live in vars
        setZfix(o, null, -1);
      } else {
        o.f3B8C = null;
        o.f3B90 = -1;
      }
      this.f4940 = null;
    }
    this.handleEvents();
    if (this.f492C > 0) {
      this.f492C -= 1;
      if (this.f492C === 0 && this.carryBaby()) {
        const dep = nullIfNone(this.findPetByDependentId(this.getDependentId()));
        this.gm.addGoal(new GoalToken(G_CARRY_PET, 0x63, EMPTY, dep, 1, -1, -1));
      }
      return false;
    }
    this.handleVoiceRecognition();
    for (const name of ['handleMiscEnvironment', 'handleMiscLayering']) {
      if (typeof this[name] === 'function') this[name]();
    }
    this.handleSocialAwareness();
    this.handleUserTugging();
    this.handlePetting();
    this.handleBiorhythms();
    this.handleEvents();
    return true;
  }

  runEmotions() { this.updateEmotions(); }

  // RunUpdate after UpdateShiftSprite: the +0x330C sprite check, then +0x4910 = 0
  runSensorsTail() {
    const sp = this.sprite330C();
    if (sp !== null && this.getAdjValueOf(sp, 0) === 6 && this.getAdjValueOf(sp, 5) === 100) {
      const s = this.state();
      const args = [s !== 0x18 && s !== 0x1B, this.f3310 === this.mapFromUBall(3), !!this.f4970];
      const run = this.pet?.run ?? null;
      const b = run !== null && typeof sp === 'object' ? run.beh[sp.id] ?? null : null;
      if (b !== null && typeof b.alignToPet === 'function' && sp.ballz) b.alignToPet(run, sp, this.sprite, ...args);   // ToySprite3D::AlignToPet 0x00568FB0
      else this.unported('sprite330C.vslot2F4', ...args);
    }
    this.f4910 = 0;
  }
}
// PORT: the saved pet LoadPetBiorhythms reads (b2/b7/b8 from the .pet file), saved a day ago
SensorsMixin.prototype.PORT_SAVED_BIO = { 2: 50, 7: 0, 8: ADULT_AGE };
SensorsMixin.prototype.PORT_MINUTES_SINCE_SAVE = 24 * 60;

// ------------------------------------------------------------------------------------------------
// Stand-ins for the world queries, for a pet without the rest of the Brain;
// a session's pet overrides them

export class SensorsWorld {
  // pet methods petbrain's Brain also provides (its versions win)
  mapFromUBall() { return 0; }
  detachSprites(a, b) { this.ev('detachSprites', a, b); }
  resetStack(kind, keep) { this.ev('resetStack', kind, keep); }
  newState(s) { this.ev('newState', s); }
  setHeadTracking(on, sp, mode, rate, b) { this.ev('setHeadTracking', on, sp, mode, rate, b); }
  mapAndPlayPetSound(n) { this.ev('petSound', n); }
  myGet1AlpoByAdj() { return null; }
  getDistanceToSprite1() { return 2 ** 30; }
  amIHostChar() { return false; }

  // timeGetTime() / 17 (u32). PORT: the StateMachine clock
  timeGetTime17() {
    const sm = this.sm;
    if (sm && sm.clock) return u32(sm.clock());
    return u32(Math.trunc(this.f3E20 * 30 / 17));
  }

  // MSVCRT time(NULL). PORT: the GoalManager's clock; before it is made (InitPetSprite) the same clock
  timeNow() { return this.gm ? this.gm.clock() : this.pet?.run ? timeNow(this.pet.run) : 0; }

  // g_ShlGlobals+0x360, the global frame counter. PORT: shl.f360 or the pet's tick
  frame() { return this.shl.f360 !== undefined ? this.shl.f360 : this.f3E20; }

  shlByte(name) { const v = this.shl[name]; return v === undefined ? 0 : v; }

  percentChance(n) { return ((this.rng.rand() >> 2) % 100) < n; }     // 0x00520D10
  rand2(lo, hi) { return gmRand2(this, lo, hi); }                     // 0x0046C0E0

  state() { return this.sm ? this.sm.cur : 0; }                        // +0x3D0C
  hostIsArea() { return true; }
  hostAlpo() { return null; }
  userGrab() { return this.userGrabSprite ?? null; }                  // s_UserGrab_ptr 0x00643204
  otherPets() { return [this.sprite]; }
  miceInArea() { return []; }
  getAllToysInto(lst) { return lst; }
  getOtherPetSprites() { return this.otherPets().filter((p) => p !== this.sprite); }
  getSpriteDrawRect1() { return [0, 0, 0, 0]; }
  getSpriteLocation1() { return [0, 0]; }
  // word +0x3698 (the session id), the key of the frame-last-noticed table (0x005142DE): a new sprite with a freed
  // one's id was noticed when that one was. PORT: a sprite without a number (no session) itself
  spriteId(sp) { return typeof sp?.sid === 'number' ? sp.sid : sp; }
  spriteState() { return 0; }

  // AlpoSprite::GetAdjValue (vslot 0x18C) on the pet: adj 1 = species; PORT: others -1 (21: 50, 22: 0)
  getAdjValue(n) {
    if (n === 1) return this.adjSpecies ?? 0;
    return n === 21 ? 50 : n === 22 ? 0 : -1;
  }
  getAdjValueOf(sp, n) {
    if (sp === this.sprite) return this.getAdjValue(n);
    if (n === 0 && sp === 'cursor') return 4;        // its type: CursorSprite::InitCursorSprite 0x005334D0
    return n === 21 ? 50 : n === 22 ? 0 : -1;
  }
  getIsPetzOf(sp) { return sp !== null && sp === this.sprite; }
  isThisAPet(sp) { return sp !== null && this.getIsPetzOf(sp); }
  isThisAMouse() { return false; }
  // PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C). PORT: f0 50, f4 0, f8 0
  sensorRelationship() { return { f0: 50, f4: 0, f8: 0, fC: 0 }; }
  traitCenter() { return this.PORT_TRAIT; }
  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414)
  mapTraitToRange(trait, a, b) {
    const v = this.traitCenter(this.sprite, trait);
    let lo, rng, f;
    if (b > a) { lo = a; rng = b - a; f = v * 0.01; } else { lo = b; rng = a - b; f = 1.0 - v * 0.01; }
    return ftol(rng * f) + lo;
  }
  getTraitValue2(sp, trait) { return this.traitCenter(sp, trait); }   // 0x00531BB0 (vslot 0x418)
  isShelfHere() { return false; }
  getControlSprite() { return this.f32FC ?? null; }                   // 0x0045D510 (vslot 0x100)
  sprite330C() { return typeof this.vmSprite330C === 'function' ? this.vmSprite330C() : null; }
  whichBallBeingPet() { return this.mapFromUBall(0); }                // 0x005515F0 (vslot 0x5A4)
  // HandlePetting's rect (0x004BC03E): g_Adpt_ptr's when +0x274 == 0, else g_Case's, here or not
  pettingRect() {
    const run = this.pet?.run ?? null;
    const c = (this.shl?.f274 ?? 2) === 0 ? run?.adpt ?? null : theCase(run);
    return c?.s?.rect ?? [0, 0, 0, 0];
  }
  carryBaby() { this.ev('unported', 'CarryBaby'); return false; }    // 0x0051DDF0
  getDependentId() { return this.f4904 ?? -1; }                        // 0x0049F730
  findPetByDependentId() { return null; }
  unported(name, ...a) { this.ev('unported', name, ...a); }
  // XBallz::SetFatness 0x0042C670 on +0x3080: shows with the next BallState (the GetCartesian cache is
  // kept).  A brain without a drawer (the self-tests' fakes): the event only
  setFatness(n, flag) {
    this.fatness = n;
    this.ev('setFatness', n, flag ? 1 : 0);
    this.pet?.drawer?.xb.setFatness(n, flag);
  }
  modifyCourtshipStage(other, n) { this.unported('ModifyCourtshipStage', n); }   // vslot 0x580
  infectOthers(n) { this.unported('InfectOthers', n); }                           // vslot 0x5F4
  eventHandler(name, t) { this.ev('unported', name, t.id); }          // Event* vslots 0x78C..0x7CC
  voicePhrase0x35() { return -1; }

  isSpriteBeingHeldByCursor1() { return false; }   // vslot 0x334 0x0052EBF0
  amIYourChild() { return false; }                 // 0x0051C9A0
  getActiveGoalOf() { return null; }               // sp's vslot 0x904
  getLoveOf() { return false; }                    // sp's vslot 0x26C
  getIsNewbornOf() { return false; }               // sp's vslot 0x45C
  shl30() { return this.shl.f30 !== undefined ? this.shl.f30 : 1; }   // g_ShlGlobals+0x30
  lookAtSprite1(sp) { this.setHeadTracking(1, sp, 0, 0x9C4, 0); }   // PetSprite::LookAtSprite1 0x0048F150 (vslot 0x6AC -> 0xDC)
  pickSpriteAttitudeState() { return 0; }          // GetSpriteAttitude + Allele::PickState (PORT: 0)
  isSpriteInShelf1() { return false; }             // vslot 0x34C
  isSpriteInStrongContainer1() { return false; }   // vslot 0x360: petbrain.js has the real one
  vslot264(sp) { return !!(sp && sp.vars && sp.vars.rooted); }   // AlpoSprite::GetRooted 0x00520C50 (Sprite_Seed's: planted)
  // XSprite::GetDrawPoint 0x0045D180 (vslot 0x34) on this pet: its rect's centre (C division); (0, 0)
  // without a sprite rect (self-test)
  getDrawPoint() {
    const sp = this.sprite;
    if (sp === null || sp === undefined || typeof sp !== 'object' || !('rect' in sp)) return [0, 0];
    const r = sp.rect;
    return [cDiv(r[0] + r[2], 2) + 0, cDiv(r[1] + r[3], 2) + 0];
  }
  // HandleCaseZSort / GetHandBorderPoint callees (locomote.js's win in the Brain)
  getBallPoint() { return [0, 0]; }                // PORT: vslot 0xF8 ScriptSprite::GetBallPoint 0x00459C80
  getSpriteRotation1() { return 0; }               // PORT: vslot 0x378 CharacterSprite::GetSpriteRotation1 0x0052F2C0
  areaHorizonAt() { return 0; }                    // PORT: g_CurrentArea vslot 0x6C GetHorizonAt
  // ScriptSprite::GetIfPawIsInAir 0x00461240 (vslot 0xEC): petsprite.js pawInAir on the pet;
  // false without one
  getIfPawIsInAir(mask) {
    const pet = this.pet;
    return pet && typeof pet.pawInAir === 'function' ? !!pet.pawInAir(mask) : false;
  }
  getGrabbing() { return this.f3C40 ?? null; }     // AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220). pethand.js sets it
  // AlpoSprite::PlaySoundIndex 0x00522E60 (vslot 0x2A8) on this pet: no rand(); the run's sound log
  // (as petcase.js's door), else an event
  playSoundIndex(idx, loop, vol, pan, pitch) {
    const run = this.pet ? this.pet.run : null;
    if (run && typeof run.sound === 'function') {
      this.pet.forwardEvents?.(run, this.sprite);        // what its script has played this tick goes first
      run.sound(this.sprite, idx, loop, vol, pan, pitch);
    } else this.ev('playSoundIndex', idx, loop, vol, pan, pitch);
  }
}
SensorsWorld.prototype.PORT_TRAIT = 50;          // Center() of every genome behaviour trait

// Install the sensors on a Brain class: SensorsMixin's methods override,
// SensorsWorld's only fill what the class lacks.
export function installSensors(cls) {
  const proto = cls.prototype;
  for (const src of [SensorsMixin.prototype, SensorsWorld.prototype]) {
    const override = src === SensorsMixin.prototype;
    for (const k of Object.getOwnPropertyNames(src)) {
      if (k === 'constructor') continue;
      if (!override && k in proto) continue;
      Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
    }
  }
}
