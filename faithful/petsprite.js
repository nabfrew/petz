// A pet in a playscene: its screen rect, how the script VM moves it, and its drawing.
import { cdiv, setDrawPoint } from './scenebeh/_engine.js';
import { horizonAt, clipToPlaypen } from './toybeh/_foley.js';
import { Env, ScriptSprite, FrameData } from './scriptvm.js';
import { lineStatics, clipBands } from './render.js';
import { stagePort } from './scene.js';
import { brainClass } from './pigbeh.js';
import { HEAD_AREAS } from './pose.js';
import { loadChangedColors } from './paint.js';
import { stackedHook } from './hold.js';
import { checkForFootstepCues } from './footstep.js';
import { PetFudge, breedKey } from './petfudge.js';
import { breedIsCatzDogz, eyesState } from './pet.js';
import { BREED_INIT } from './breedinit.js';
import { registerGoal, registerPlan } from './goalmanager.js';

// PetSprite::MapFromUBall 0x0051A6E0: UBall -> ball; GetAdjValue(1) == 0 -> the first table
export const UBALL = {
  1: [-1, 24, 36, 7, 49, 53, 22, 23, 34, 35, 37, 14, 15, 27, 28, 6, 2, 3, 43, 55, 66, 65, 67, 68, 69,
    70, 71, 72, 73, 1000, 67],                                           // 0x0062C0FC (cat)
  2: [-1, 52, 54, 51, 20, 45, 13, 37, 12, 36, 55, 8, 32, 14, 38, 50, 48, 49, 57, 63, 66, 65, 67, 68, 69,
    70, 71, 72, 73, 1000, 67],                                           // 0x0062C178 (dog)
};
const PAWS = [[0x08, 6], [0x10, 7], [0x20, 8], [0x40, 9]];           // DoLocationClipping (EBFF mask, UBall)
const ROT_KEYS = ['rot', 'tilt', 'roll', 'after_tilt'];               // BallState +0x40..+0x4C
const COMPARE_SKIP = new Set(['heading', 'bounds']);                  // beyond BallState byte 0xE3
const LATE = new Set(['lid_tilt', 'eye_target']);                     // fields the fudger adds to a state (0 until then)
export const Z_BIAS = 50;
// wire petfudge.js (UpdateFudgers, align / throw requests)
export let FUDGE = true;
export function setFudge(on) { FUDGE = !!on; }

const same = (a, b) => (Array.isArray(a) && Array.isArray(b)
  ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b);

// The repe cmpsd over BallState bytes 0..0xE3 in MoveFrameRect / MoveFrameRectBall.
export function statesDiffer(a, b) {
  for (const k of Object.keys(a)) if (!COMPARE_SKIP.has(k) && !same(a[k], b[k] ?? (LATE.has(k) ? [0, 0] : undefined))) return true;
  for (const k of Object.keys(b)) if (!COMPARE_SKIP.has(k) && !(k in a) && !(LATE.has(k) && same(b[k], [0, 0]))) return true;
  return false;
}

// XBallz::MoveFrameRect(rect, next, cur) 0x0042A290
export function moveFrameRect(xb, rect, nbs, cbs, clip = null) {
  if (!statesDiffer(nbs, cbs)) return;
  if (nbs.pivot >= 0) { moveFrameRectBall(xb, rect, nbs, cbs, nbs.pivot, clip); return; }
  xb.getCartesian(nbs);
  const saved = ROT_KEYS.map((k) => cbs[k]);
  for (const k of ROT_KEYS) cbs[k] = nbs[k];
  cbs.after_tilt_fixed = true;
  xb.getCartesian(cbs);
  const n = nbs.bounds, c = cbs.bounds;
  rect[0] += n[0] - c[0]; rect[2] += n[0] - c[0];
  rect[1] += n[1] - c[1]; rect[3] += n[1] - c[1];
  rect[2] = n[2] - n[0] + rect[0];
  rect[3] = n[3] - n[1] + rect[1];
  ROT_KEYS.forEach((k, i) => { cbs[k] = saved[i]; });
  cbs.after_tilt_fixed = false;
}

// XBallz::MoveFrameRectBall(rect, next, cur, ball) 0x0042A3C0; then, the clip on (+0xE8), next +0x100
// (the clip depth, PetSprite +0x32B8) += cur's ball z - next's (0x0042A4DF): clip = the brain holding it
export function moveFrameRectBall(xb, rect, nbs, cbs, ball, clip = null) {
  if (!statesDiffer(nbs, cbs)) return;
  const l0 = rect[0], t0 = rect[1];
  const fc = xb.getCartesian(cbs);
  const ax = fc.balls[ball][0] - fc.bbox[0], ay = fc.balls[ball][1] - fc.bbox[1];
  const cz = fc.balls[ball][2];
  xb.getCartesian(nbs);
  const b = nbs.bounds.slice(0, 4);
  const fn = xb.getCartesian(nbs);
  rect[0] = ax + l0 - (fn.balls[ball][0] - fn.bbox[0]);
  rect[1] = ay + t0 - (fn.balls[ball][1] - fn.bbox[1]);
  rect[2] = rect[0] - b[0] + b[2];
  rect[3] = rect[1] - b[1] + b[3];
  if (clip && clip.clipOn) clip.clipBottom += cz - fn.balls[ball][2];
}

// ScriptSprite::GetBallPoint 0x00459C80 -> XBallz::GetBallOffset 0x0042A880
export function getBallPoint(xb, nbs, rect, ball) {
  const fx = xb.getCartesian(nbs);
  return [fx.balls[ball][0] - fx.bbox[0] + rect[0], fx.balls[ball][1] - fx.bbox[1] + rect[1]];
}

const NO_HORIZON_STATES = new Set([0x10, 0x0D, 0x0A, 0x11, 0x31, 0x2B, 0x2C, 0x2D, 0x2E, 0x2F, 0x30, 0x41, 0x32]);

// The pet's XSound bank '<module>/<BANK>' from the LNZ [Sounds] list
export function soundBank(lnzPath, sounds) {
  if (!sounds || !lnzPath) return null;
  const base = sounds.replace(/\//g, '\\').split('\\').pop();
  const i = base.lastIndexOf('.');
  const stem = i > 0 ? base.slice(0, i) : base;
  const parts = lnzPath.replace(/\\/g, '/').split('/');
  const k = parts.indexOf('LNZ');
  return `${parts[k - 2]}/${parts[k - 1]}/${stem.toUpperCase()}`;
}

export class PetSprite {
  // pd: a PetDrawer (pet.js) whose BDT groups are all loaded (getBdt synchronous); scp: merged SCP.
  // brain: null (replay `actions`) or the Brain's tables {uaCat, uaDog, petSound, breed}.
  // opts.breed: the breed DLL's LNZ when the pet's own is elsewhere (a travel scene's host,
  // hostchar.js): the fudgers and the sound bank are the breed's (scp and brain tables: the
  // caller's); opts.host: +0x3E18 (AmIHostChar) set before the pet is initialised
  // newpet: petinit.js's NewPet: InitPetSprite 0x0054CF90's draws around the steps below
  constructor(run, pd, getBdt, scp, actions, at, id = 'pet:0', brain = null, { breed = null, host = false, newpet = null, start = true } = {}) {
    breed = breed ?? pd.lnzPath;
    if (newpet !== null) pd = pd.withSeed(newpet.coatSeed(run));    // its coat and clothes (PetzInfo+0x4C)
    this.hostChar = host ? 1 : 0;
    this.newpet = newpet;
    this.run = run;
    this.drawer = pd;
    pd.rng = run.rng;                                  // whiskers, line fuzz: the global stream
    pd.dstate.lines = lineStatics(run.statics);        // the line fuzz tables: one set per process (class statics)
    pd.tables = run.statics.circles ?? pd.tables;       // XStage's circle tables, one set per process
    const xb = this.xb = pd.xb;
    this.species = xb.species;
    // vslots 0x14 GetIsCatz / 0x18 GetIsDogz: CatSprite / DogSprite's, unless the breed DLL
    // overrides them (Bunny, Pig: both false; breedinit.js isCatz / isDogz)
    [this.isCatz, this.isDogz] = breedIsCatzDogz(pd.breed ?? null, this.species);
    // the breed DLL's InitPet registers its own goals (Bunny 0x10001519: Goal(0x4E96, "bunnyStuff",
    // 0x4E, 'DEF ') -> SBehaviorRegistry::RegisterGoal; its Filter returns 0), and a plan of that name (0x1000159C)
    for (const g of BREED_INIT[pd.breed]?.goals ?? []) {
      registerGoal(run, g.fourcc, g.cls, g.name, [0, 0, g.flag, 0, 0, 0, 0, 0], null);
      registerPlan(run, 'BUN', g.name, null);
    }
    const env = new Env(run.rng);
    env.screen = () => this.run.playpen;
    const vm = this.vm = new ScriptSprite(new FrameData(xb, getBdt), env);
    if (newpet) newpet.beforeScriptSprite(this);       // the ctor's and InitPetSprite's PetzInternals::Init
    vm.initScriptSprite();
    if (newpet) newpet.afterScriptSprite(this);        // GetHaulToPoint, LoadLinezFileStuff (Randomize)
    vm.loadScripts(scp);
    if (newpet) newpet.afterLoadScripts(this);         // LoadPetzInfo (InitNewPetSprite)
    // LoadPetzInfo's XBallz::LoadChangedColors 0x0042CF40 (PORT: a new pet's zero block: skipped)
    if (newpet && newpet.loaded) loadChangedColors(this.drawer, newpet.loaded.pod.colors);
    // +0x14 / +0x3C = the LNZ [Default Scales]; a brain's pet is then blended for its age
    // (initLinezFileStuff).  PORT: a brainless one has no age: drawn from its adult LNZ
    // The next BallState only: the current one stays cleared until the first PopScript
    vm.nbs.pet_scale = xb.L.defaultScales[0]; vm.nbs.ball_scale = xb.L.defaultScales[1];
    if (FUDGE) new PetFudge(this, breedKey(breed));   // the 59 fudgers (+0x1E0), vm.fudge
    for (let layer = 0; layer < 3; layer++) vm.resetLayeredAction(layer);   // 0x0054D32A..0x0054D342: vslot 0xB4 (0), (1), (2)
    this.actions = [...actions];
    if (!brain) for (const a of this.actions) vm.pushStoredAction(a, -1);
    this.s = { id, pet: this, strip: null, frame: -1, rect: [0, 0, 0, 0], z: Z_BIAS, flag: false, draw: null,
      zfix: null, zmode: null, stacked: false, vars: {}, armed: true, player: null,
      xsAlways: true };   // XSprite +0x138 = 1 (ScriptSprite::LoadScripts 0x004584C0)
    this.s.petDraw = (port) => this.draw(port);
    run.stamp?.(this.s);
    this.at = [...at];                                 // PORT: placed at its first PopScript
    this.port = null;
    this.snd = [100, 0, 0, 0];                       // XSound +8 volume, +0xC pan, +0x10 pitch, +0x14 loop
    this.s.sounds = soundBank(breed, xb.L.sounds);
    vm.sounded = () => this.forwardEvents(this.run, this.s);   // before the footsteps and draws that follow it (recordings r5_*)
    this.brain = null;
    if (brain) {
      this.brain = new (brainClass(pd.breed))(this, brain);   // the Pig's own: pigbeh.js
      this.brain.initLinezFileStuff();                   // UpdateLinezFileStuff: the child / adult blend
      if ((run.case ?? null) !== null) vm.sprite = this;   // the door's first PopScript (InitPetSprite's tail) has a rect
      if (start) this.brain.start();     // start false: Sprite_Case::LoadPetz starts it (petcase.js)
    }
  }

  // -- the VM's sprite interface
  getDrawRect() { return [...this.s.rect]; }
  moveFrameRect(rect, nbs, cbs) { moveFrameRect(this.xb, rect, nbs, cbs, this.brain); }
  moveFrameRectBall(rect, nbs, cbs, ball) { moveFrameRectBall(this.xb, rect, nbs, cbs, ball, this.brain); }
  mapFromUBall(u) { return UBALL[this.species][u]; }
  pawInAir(mask) { return (this.vm.fd.flags(this.vm.nbs.frame) & mask) !== 0; }   // 0x00461240
  // PetSprite::GetShouldIDoHorizon 0x0051AF60 (PORT: without the brain, true)
  shouldDoHorizon() {
    const b = this.brain;
    if (!b) return true;
    if (b.shl.b2B || b.f3E10) return false;
    return !NO_HORIZON_STATES.has(b.sm.cur);
  }
  // PetSprite::GetMustIDoHorizon 0x0051AFD0 (PORT: without the brain, false)
  mustDoHorizon() {
    const b = this.brain;
    if (!b || b.sm.cur !== 4) return false;
    if (b.adjSpecies === 1 && (this.vm.startPose === 0x6F || this.vm.startPose === 0xBE)) return false;
    const r = b.getSpriteRotation1();
    return r > 0x50 || r < -0x50;
  }

  // ScriptSprite::CheckForFootstepCues 0x00461280 with PetSprite::GetShouldIDoFootprints 0x0051B020: not in the
  // screen saver, while +0x3E10, or in brain states 0x28, 0x29, 0x10, 0x0D (PORT: without the brain, true)
  checkForFootstepCues() {
    const b = this.brain;
    const prints = !b || !(b.shl.b2B || b.f3E10 || [0x28, 0x29, 0x10, 0x0D].includes(b.sm.cur));
    checkForFootstepCues(this, this.run, (u) => this.mapFromUBall(u), this.isDogz, prints);
  }

  // ScriptSprite::DoLocationClipping 0x00460F20
  // CheckForFootstepCues 0x00461280 with PetSprite::GetShouldIDoFootprints 0x0051B020 (footstep.js)
  footstepCues(cue) {
    const b = this.brain;
    const prints = !!b && !(b.shl.b2B || b.f3E10 || [0x28, 0x29, 0x10, 0x0D].includes(b.sm.cur));
    checkForFootstepCues(this.run, this, cue, this.isDogz, prints);
  }

  locationClipping(rect) {
    // 0x00460F34: the host is no Area (the Wicker Basket, a pet that carries it or wrestles it down, the pet door)
    if ((this.s.vars?.host_toy ?? null) !== null || (this.s.vars?.hostPet ?? null) !== null || this.brain?.host?.inside) return;
    const run = this.run, [L, T, R, B] = run.playpen;
    if (this.shouldDoHorizon()) {
      const cx = cdiv(rect[0] + rect[2], 2), cy = cdiv(rect[1] + rect[3], 2);
      if (rect[1] < horizonAt(run, cx, cy)) {
        const must = this.mustDoHorizon() || rect[2] - L < 5 || R - rect[0] < 5;
        let push = 0;
        const old = this.s.rect;
        for (const [mask, ub] of PAWS) {
          if (this.pawInAir(mask) && !must) continue;
          const [x, y] = getBallPoint(this.xb, this.vm.nbs, old, this.mapFromUBall(ub));
          const d = horizonAt(run, x, y) - y;
          if (d > push) push = d;
        }
        if (push > 0) { rect[1] += push; rect[3] += push; }
      }
    }
    let d;
    if (rect[2] < L) { d = L - rect[2]; rect[0] += d; rect[2] += d; }
    if (rect[3] < T) { d = T - rect[3]; rect[1] += d; rect[3] += d; }
    if (rect[0] > R) { d = R - rect[0]; rect[0] += d; rect[2] += d; }
    if (rect[1] > B) { d = B - rect[1]; rect[1] += d; rect[3] += d; }
  }

  // AlpoSprite::SetDrawRect 0x005221C0 then ClipToPlaypen 0x00522540
  setDrawRect(rect) {
    this.s.vars.moved = true;
    this.s.vars.s3BB4 = [0, 0, 0, 0];
    this.s.rect = [...rect];
    if (this.brain?.setDirty) this.brain.setDirty();   // AlpoSprite::SetDirty(true) 0x00521E90
    else this.s.xsDirty = this.s.xsWhole = true;       // (xstage.js)
    clipToPlaypen(this.run, this.s);
  }

  // PetSprite::RunClicks 0x0054E510 (pethand.js runClicks): the brain pet only (the replayed
  // actions have no RunClicks of their own here)
  click(run, s) {
    if (this.brain) { this.brain.runClicks(); this.forwardEvents(run, s); }
  }

  // PORT: the brain's State::Execute stand-in
  update(run, s) {
    if (this.brain) this.updateBrain(run, s); else this.updateActions(run, s);
  }

  // The brain's tick; PORT: placed as in updateActions after the first tick's pop (during that
  // tick the rect is empty at `at`, so IfOffscreenThenAnimateOnscreen sees the pet on screen).
  updateBrain(run, s) {
    const vm = this.vm;
    const first = vm.sprite === null;
    const r0 = this.s.rect;
    if (first && r0[0] === 0 && r0[1] === 0 && r0[2] === 0 && r0[3] === 0) {   // PORT: an empty rect at `at`
      this.s.rect = [this.at[0], this.at[1], this.at[0], this.at[1]];         // (onscreen), unless the door placed it
    }
    this.brain.runUpdate();
    if (first) {
      // the draw point the first tick left (`at`, or the pet door's SetDrawPoint)
      const r = this.s.rect;
      const x = cdiv(r[0] + r[2], 2), y = cdiv(r[1] + r[3], 2);
      this.xb.getCartesian(vm.nbs);
      const b = vm.nbs.bounds;
      this.s.rect = [0, 0, b[2] - b[0], b[3] - b[1]];
      setDrawPoint(this.s, x, y);
      vm.sprite = this;
    }
    this.forwardEvents(run, s);
  }

  // PORT: the brain's State::Execute stand-in: replay `actions`
  updateActions(run, s) {
    const vm = this.vm;
    let r;
    if (vm.sprite === null) {
      r = vm.petPopScript(run.tick);
      this.xb.getCartesian(vm.nbs);
      const b = vm.nbs.bounds;
      this.s.rect = [0, 0, b[2] - b[0], b[3] - b[1]];
      setDrawPoint(this.s, this.at[0], this.at[1]);
      vm.sprite = this;
    } else {
      r = vm.petPopScript(run.tick);
    }
    if (r !== null && (r & 1)) {
      for (const a of this.actions) vm.pushStoredAction(a, -1);
      vm.petPopScript(run.tick);
    }
    this.forwardEvents(run, s);
  }

  // The VM's events go to the run as 'pet' events, at each sound and at the end of the tick; its sound verbs drive the pet's XSound parameter
  // block (XSound::XSound 0x00466E80: 100, 0, 0, false; persists across actions) and soundPlay
  // plays on the pet's bank as run.sound. soundQueue: XSoundQueue 0x00467D70 is empty in the exe.
  forwardEvents(run, s) {
    const snd = this.snd;
    for (const e of this.vm.events) {
      run.event(s, 'pet', ...e);
      const w = e[0];
      if (w === 'soundSetVolume') snd[0] = e[1];
      else if (w === 'soundSetPan') snd[1] = e[1];
      else if (w === 'soundSetPitch') snd[2] = e[1];
      else if (w === 'soundLoop') snd[3] = e[1] !== 0 ? 1 : 0;
      else if (w === 'soundPlay') run.sound(s, e[1], snd[3], snd[0], snd[1], snd[2]);
    }
    this.vm.events = [];
  }

  // XSpeciesInfo +0x70 (FixupBodyAreas 0x00466540): the base and added balls whose body area is a head area
  headTotal() {
    const xb = this.xb;
    let n = 0;
    for (let i = 0; i < xb.nb + xb.nadd; i++) if (HEAD_AREAS.has(xb.area(i))) n++;
    return n;
  }

  // PetSprite::Draw 0x0054EEB0: nothing while +0x491C is 0 and the brain state (+0x3D0C) is 0x0E or
  // 0x48; else ScriptSprite::Draw 0x0045C730 (DisplayBallzFrame at the rect +0x140; the stage's clip
  // rect is not used) into the stage port ({W, H, img} top-down)
  draw(port) {
    const b = this.brain;
    if (b && !(b.f491C ?? 1) && (b.sm.cur === 0x0E || b.sm.cur === 0x48)) return;
    const p = stagePort(this);
    p.load(port.img);
    const r = this.s.rect;
    const stk = stackedHook(this.run, this.s, this.headTotal());
    this.drawer.drawInto(p, this.vm.nbs, [r[0], r[1]], eyesState(this.vm), this.vm.nbs.tick, stk,
      this.ballClip(p, r));
    p.store(port.img);
  }

  // The next BallState's clip (PetSprite +0x32A0 on, +0x32A4 / +0x32B8 the depth threshold, +0x32A8..
  // +0x32B4 the clip rect: the brain's clip_on / clip_top / clip_bottom / clip_rect): DisplayBallzFrame
  // saves the port under the draw rect first, XBallz::Clip 0x0042E710 copies it back outside the clip
  // rect (render.js clipBands).  null when off. .
  ballClip(p, r) {
    const b = this.brain;
    if (!b || !b.clipOn) return null;
    const saved = p.mem.slice(), rb = p.rb, ph = p.H, pw = p.W;
    const bands = clipBands([...r], [...b.clipRect]);
    const fn = () => {
      for (let [l, t, rr, bb] of bands) {
        l = Math.max(l + p.ox, 0); t = Math.max(t + p.oy, 0); rr = Math.min(rr + p.ox, pw); bb = Math.min(bb + p.oy, ph);
        for (let y = t; y < bb; y++) {
          const o = (ph - 1 - y) * rb;
          if (l < rr) p.mem.set(saved.subarray(o + l, o + rr), o + l);
        }
      }
    };
    return { threshold: b.clipBottom + b.clipTop, fn };
  }
}
