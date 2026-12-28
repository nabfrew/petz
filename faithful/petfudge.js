// The pet's 59 fudgers wired to its script VM and brain (ScriptSprite::PopScript 0x0045D830).
// PetFudge is fudger.js FudgerSprite with its fields kept on the VM, so ScriptSprite::Clone
// (the align dry run) takes them along.
import * as FG from './fudger.js';
import * as AR from './alignreq.js';
import { BREED_INIT } from './breedinit.js';

const CURSOR = 'cursor';
// breeds whose EyesNormal (vslot 0x3BC) is CharacterSprite's (no rand()); the breed DLLs' own
// (breedinit.js eyesNormal): Calico and Mutt 4 rand2 draws (FudgerSprite.eyesNormalBreed), the
// others four fixed lid targets (Alley Cat then SetPetBiorhythm3(this, 2, 0)).
// BASE_EYES_NORMAL: the fallback for a breed not in the table.
export const BASE_EYES_NORMAL = ['Catz/Siamese', 'Dogz/Chihuahua', 'Dogz/Scottie'];

// The breed's vslot 0x3BC override: null (CharacterSprite's), 'rand2' or {aim, bio, ...}
export function eyesNormalOf(breed) {
  const e = BREED_INIT[breed];
  if (!e) return BASE_EYES_NORMAL.includes(breed) ? null : 'rand2';
  return e.eyesNormal ?? null;
}

const PROXY = {  // FudgerSprite field -> VM field
  acuteness: 'headTrackAcuteness', acutenessDefault: 'headTrackDefault', eyesOnly: 'trackEyesOnly',
  headTrackMode: 'headTrackMode', reverse: 'reverseHeadTrack', lookState: 'lookMode', tracked: 'tracked',
  alignSetup: 'alignSetup', f3230: 'f3230', swingFlagRoll: 'swingFlagRoll', swingFlagTilt: 'swingFlagTilt',
  swingAutoLen: 'swingAutoLen', swingLen: 'swingLen', swingDamp: 'swingDamp',
};
// the events PopScript itself acts on (scriptvm.js calls align / throwMe / processAlign)
const VM_SKIP = new Set(['initializeAlignRequest', 'initializeThrowRequest', 'processAlignRequest']);
const cdiv = (a, b) => Math.trunc(a / b) + 0;

// 'Catz/Calico/LNZ/CA.lnz' -> 'Catz/Calico'
export function breedKey(lnzPath) {
  const parts = (lnzPath || '').replace(/\\/g, '/').split('/');
  const i = parts.indexOf('LNZ');
  return i >= 2 ? `${parts[i - 2]}/${parts[i - 1]}` : null;
}

// g_EmptySprite where NULL is another thing: its rect is empty
export const EMPTY_STAND_IN = { id: 'Empty', rect: [0, 0, 0, 0], frame: -1, strip: null, vars: { name: 'Empty' } };

export class PetFudge extends FG.FudgerSprite {
  constructor(pet, breed = null) {
    super({ fudgers: [], ballstate: {} });     // the base fields are dropped below (they live on the VM)
    for (const k of ['neckOffset', 'bellyOffset', 'spritePoint', 'spriteSide', 'bs', 'heading',
      'alignKind', 'drawRect', ...Object.keys(PROXY)]) delete this[k];
    this.pet = pet;
    const vm = this.vm = pet.vm;
    const L = pet.xb.L;
    const F = FG.makeFudgers('pet', {
      pet_scale: vm.nbs.pet_scale, ball_scale: vm.nbs.ball_scale, growth: 0,
      head_rot_limits: [...L.headRotationLimits], head_tilt_limits: [...L.headTiltLimits] });
    vm.fudgers = F;
    vm.f3230 = 0;                      // [0x3230]
    vm.swingFlagRoll = 0;              // [0x2D38]
    vm.swingFlagTilt = 0;              // [0x2D39]
    vm.swingAutoLen = 1;               // [0x2D3A] (PetSprite ctor 0x0054C0DC)
    vm.swingLen = 0x93;                // [0x2D3C]
    vm.swingDamp = 0.2;                // [0x2D40]
    AR.ensureFields(vm, AR.HEFT_PET);  // [0x3038] = 8 (InitPetSprite 0x0054D31A)
    this.fudgers = F;
    this.rng = vm.rng;
    this.mode2d5c = 0;                 // [0x2D5C]: pets 0
    this.xballz9a1c = 6;             // XBallz+0x9A1C: round(1 / sin(7 * 2pi / 256)) (ctor 0x00429159); UpdateSwing's tilt divisor
    this.log = [];
    this.breedEyes = eyesNormalOf(breed);
    this.neck = L.keyBalls.neck;
    this.belly = L.keyBalls.belly;
    vm.fudge = this;
  }

  // -- fields kept on the VM
  get bs() { return this.vm.nbs; }
  set bs(v) {}
  get heading() { return this.vm.nbs.heading; }
  set heading(v) { if (this.vm) this.vm.nbs.heading = v; }
  get alignKind() { return this.vm.alignArgs[0]; }
  set alignKind(v) { if (this.vm) this.vm.alignArgs[0] = v; }
  get drawRect() { return [...this.pet.s.rect]; }
  set drawRect(v) {}

  // -- geometry
  ballOffsetOf(ball) { return AR.ballOffset(this.vm, this.pet.s.rect, ball); }
  neckOffset() { return this.ballOffsetOf(this.neck); }
  bellyOffset() { return this.ballOffsetOf(this.belly); }
  // g_CursorSprite's GetDrawPoint (vslot 0x34, XSprite 0x0045D180): the centre of the run's cursor
  // sprite rect (sceneanim.js SceneRun.cursorRect)
  cursorPoint() {
    const r = this.pet.run.cursorRect;
    return r ? [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)] : [0, 0];
  }
  rectOf(s) {
    if (s === CURSOR) { const r = this.pet.run.cursorRect; return r ? [...r] : [0, 0, 0, 0]; }   // vslot 0x28
    if (s && s.rect) return s.rect;
    if (s && s.s) return s.s.rect;           // a PetSprite object
    return [0, 0, 0, 0];
  }
  // vslot 0x34 GetDrawPoint (XSprite::GetDrawPoint 0x0045D180: the rect centre)
  spritePoint(s) {
    if (s === CURSOR) return this.cursorPoint();
    const r = this.rectOf(s);
    return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
  }
  // GetIsBehind (vslot 0x58) -> 1, then GetIsBefore (vslot 0x54) -> -1 (0x0045FDB7)
  spriteSide(s) {
    const mine = this.pet.s.rect[3], theirs = this.rectOf(s)[3];
    let side = mine < theirs ? 1 : 0;
    if (mine > theirs) side = -1;
    return side;
  }

  // -- the VM's events
  vmEvent(a) {
    if (VM_SKIP.has(a[0])) return;
    // 0x0045FBAA: SetTargetLocation(GetDrawPoint(target)) (vslot 0xC0): the rotation fudger aims at it
    if (a[0] === 'targetSprite.track') { this.setTargetLocation(this.spritePoint(a[1])); return; }
    FG.applyVerb(this.fudgers, a[0], a.slice(1), this);
  }
  // ScriptSprite::UpdateFudgers 0x00460A60 on the next BallState (mode 0, a pet)
  update() {
    const xb = this.pet.xb, L = xb.L;
    const fields = { mode: 0, linez118fc: L.defaultScales[0], linez11900: L.defaultScales[1],
      morph: Array.from({ length: 15 }, (_, k) => xb.morph[1 + k]) };
    for (const [group, v, force] of FG.updateFudgers(fields, this.fudgers, this.vm.nbs)) {
      xb.morphAddedBallz(group, v, !!force);
    }
  }
  // ScriptSprite::ProcessAlignRequest 0x0045C270 on PopScript's local rect
  processAlign(rect) { AR.processAlignRequest(this.vm, rect || [0, 0, 0, 0]); }
  // 0x00460346: YTrans then XTrans fed 0; the rect moves by (dx, dy)
  offsets(rect) {
    const [dx, dy] = FG.moveRectOffsets(this.fudgers);
    if (rect) {
      rect[1] = (rect[1] + dy) | 0; rect[3] = (rect[3] + dy) | 0;
      rect[0] = (rect[0] + dx) | 0; rect[2] = (rect[2] + dx) | 0;
    }
  }
  align() { return AR.initializeAlignRequest(this.vm, this.fudgers); }
  throwMe() {
    let hist = this.pet.run.mouseHist;
    if (!hist || !hist.length) { const p = this.cursorPoint(); hist = [p, p, p]; }
    return AR.initializeThrowRequest(this.vm, this.fudgers, hist);
  }

  // The breed DLL's EyesNormal (vslot 0x3BC): Calico / Mutt's 4 rand2 draws, else
  // Fudger::SetAimTarget of four fixed targets in the DLL's order (lEyelid height, rEyelid height,
  // lEyelid tilt, rEyelid tilt; e.g. Bunny 0x10001780: 32, 32, -8, -8), no draws; Alley Cat
  // 0x10001450 then SetPetBiorhythm3(this, 2, 0) (vslot 0x71C).
  eyesNormalOverride() {
    const ov = this.breedEyes;
    if (ov === 'rand2') { this.eyesNormalBreed(); return; }
    const F = this.fudgers;
    for (const [off, v] of ov.aim) F[FG.fidx(off)].setAimTarget(v);
    if (ov.bio) {
      const b = this.pet.brain ?? null;
      if (b !== null) b.setPetBiorhythm3(ov.bio[0], ov.bio[1]);   // PORT: a brainless pet has no biorhythms
    }
  }

  // -- the brain's calls
  brainEvent(a) {
    const verb = a[0], F = this.fudgers;
    if (verb === 'setHeadTracking') {                    // ScriptSprite::SetHeadTracking 0x0045C5C0
      const sp = a[1] ? a[2] ?? EMPTY_STAND_IN : a[2];   // g_EmptySprite: the pet looks at (0, 0) (no caller turns it on for NULL)
      this.setHeadTracking(a[1], sp, a[3], a[4], a[5]);
    } else if (verb === 'setHeadTarget') {               // vslot 0xC4
      this.setHeadTarget([a[1], a[2]], a[3]);
    } else if (verb === 'eyes') {
      const p = a[1];
      if (p === 'resetEyelids') this.resetEyelids();     // vslot 0x3B8
      else if (p === 'normal' && this.breedEyes) this.eyesNormalOverride();   // vslot 0x3BC override
      else this.eyes(p);
    } else if (verb.startsWith('fudger.')) {
      const f = F[FG.fidx(a[1])];
      if (verb === 'fudger.setAimTarget') f.setAimTarget(a[2]);
      else if (verb === 'fudger.setDriftTarget') f.setDriftTarget(a[2]);
      else if (verb === 'fudger.setAimRate') f.setAimRate(a[2]);
      else if (verb === 'fudger.reset') f.reset();
      else if (verb === 'fudger.setNow') f.setFudgerNow(a[2]);
      else if (verb === 'fudger.setDefaultAimRate') f.setDefaultAimRate(a[2], a[3], a[4], a[5]);   // 0x00444050
      else if (verb === 'fudger.alignOverSteps') { f.setupAlign(a[2]); f.alignOverStepsGo(a[3]); }   // 0x00444130, 0x00444140
      else if (verb === 'fudger.setState') f.state = a[2];            // the dword Fudger+8
      else if (verb === 'fudger.setAimOff') f.aimOff = a[2];          // the byte Fudger+0x34
      else if (verb === 'fudger.setLowerLim') {          // or PetzInfo+0x49CC, the LNZ's [Head Tilt Limits] low end
        f.setLowerLim(a[2] === 'PetzInfo+0x49CC' ? this.pet.xb.L.headTiltLimits[0] : a[2]);
      }
    }
  }
}

for (const [k, vk] of Object.entries(PROXY)) {
  Object.defineProperty(PetFudge.prototype, k, {
    get() { return this.vm[vk]; },
    set(v) { if (this.vm) this.vm[vk] = v; },
    configurable: true,
  });
}
