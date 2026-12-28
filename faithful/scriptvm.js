// ScriptSprite VM: SCP behaviour scripts driving a pet's BallState.
//
// The VM writes the "next" BallState (ScriptSprite+0x31B8), which ScriptSprite::Draw 0x0045C730 hands
// to XBallz::DisplayBallzFrame: frame, blend frame/pct/offset, diff layers (diff_a = base, diff_b =
// layer frame, diff_norot = suspended layer rotation), rot (CheckAlignment), +4 tick (whisker tick),
// +0xA0 pivot and +0x124 heading.  Verbs that need the rest of the game are recorded as events.
// PORT: stand-ins are named at each use.

import { MsvcRand, normAngle, tdiv, s16, cosT, sinT } from './petmath.js';
import { ballState } from './pose.js';
import { checkBdt } from './ballz_data.js';

export const VB = 0x40000000;          // verb base
export const RAND = 0x4000002f;        // rand2 token
export const END = 0x40000063;         // endPos
export const DL_BASE = 100000;         // downloaded actions' ids (0x186A0: [0x33ac][a - 100000])
const STACK_CAP = 5000;                // InitScriptSprite mode 0
const MAIN_STACKS = 6, LAYER_STACKS = 5;
export const SCRIPT_RAND_N = 150;             // [0x33f4]
export const LIBRARY = { 1: ['Catz_4_Rez', 'CAT'], 2: ['Dogz_4_Rez', 'DOG'] };

// theVerbInfo 0x0061E630: [nargs, name] per verb
export const VERBS = [
  [0, 'startPos'], [0, 'actionDone'], [1, 'actionStart'], [0, 'alignScripts'], [3, 'alignBallToPtSetup'],
  [0, 'alignBallToPtGo'], [0, 'alignBallToPtStop'], [2, 'alignFudgeBallToPtSetup'], [3, 'blendToFrame'],
  [1, 'cueCode'], [1, 'debugCode'], [1, 'disableFudgeAim'], [0, 'disableSwing'], [0, 'doneTalking'],
  [1, 'doneTalking'], [1, 'enableFudgeAim'], [1, 'enableSwing'], [0, 'endBlock'], [0, 'endBlockAlign'],
  [0, 'glueScripts'], [1, 'glueScriptsBall'], [0, 'interruptionsDisable'], [0, 'interruptionsEnable'],
  [2, 'lookAtLocation'], [2, 'lookAtLocationEyes'], [0, 'lookAtRandomPt'], [0, 'lookAtRandomPtEyes'],
  [1, 'lookAtSprite'], [1, 'lookAtSpriteEyes'], [0, 'lookAtUser'], [0, 'lookFoward'], [0, 'lookFowardEyes'],
  [0, 'null0'], [1, 'null1'], [2, 'null2'], [3, 'null3'], [4, 'null4'], [5, 'null5'], [6, 'null6'],
  [2, 'playAction'], [2, 'playActionRecall'], [2, 'playActionStore'], [3, 'playLayeredAction'],
  [4, 'playLayeredAction'], [5, 'playLayeredActionCallback'], [6, 'playLayeredActionCallback'],
  [1, 'playTransitionToAction'], [2, 'rand2'], [1, 'resetFudger'], [1, 'resumeFudging'],
  [1, 'resumeLayerRotation'], [2, 'sequence'], [1, 'sequenceToEnd'], [1, 'sequenceToStart'],
  [3, 'setBlendOffset'], [5, 'setFudgeAimDefaults'], [2, 'setFudgerDrift'], [2, 'setFudgerRate'],
  [2, 'setFudgerTarget'], [2, 'setFudgerNow'], [1, 'setHeadTrackAcuteness'], [1, 'setHeadTrackMode'],
  [2, 'setLayeredBaseFrame'], [1, 'setMotionScale'], [2, 'setMotionScale'], [1, 'setReverseHeadTrack'],
  [1, 'setRotationPivotBall'], [0, 'soundEmptyQueue'], [1, 'soundLoop'], [1, 'soundSetPan'],
  [1, 'soundPlay'], [2, 'soundPlay'], [3, 'soundPlay'], [4, 'soundPlay'], [5, 'soundPlay'],
  [1, 'soundQueue'], [2, 'soundQueue'], [3, 'soundQueue'], [4, 'soundQueue'], [5, 'soundQueue'],
  [1, 'soundSetDefltVocPitch'], [1, 'soundSetPitch'], [1, 'soundSetVolume'], [0, 'soundStop'],
  [0, 'startListening'], [1, 'startBlockLoop'], [2, 'startBlockCallback'], [1, 'startBlockChance'],
  [0, 'startBlockDialogSynch'], [0, 'startBlockElse'], [0, 'startBlockListen'], [1, 'stopFudging'],
  [1, 'suspendFudging'], [1, 'suspendLayerRotation'], [1, 'tailSetNeutral'], [1, 'tailSetRestoreNeutral'],
  [1, 'tailSetWag'], [4, 'targetSprite'], [0, 'throwMe'], [0, 'endPos'],
];
const NARGS = VERBS.map((v) => v[0]);

// Verbs executed as events
export const EVENT_VERBS = {
  0x04: 'alignBallToPtSetup', 0x05: 'alignBallToPtGo', 0x07: 'alignFudgeBallToPtSetup',
  0x0A: 'debugCode', 0x0B: 'disableFudgeAim', 0x0C: 'disableSwing', 0x0D: 'doneTalking',
  0x0E: 'doneTalking', 0x0F: 'enableFudgeAim', 0x10: 'enableSwing', 0x17: 'lookAtLocation',
  0x18: 'lookAtLocationEyes', 0x19: 'lookAtRandomPt', 0x1A: 'lookAtRandomPtEyes', 0x1B: 'lookAtSprite',
  0x1C: 'lookAtSpriteEyes', 0x1D: 'lookAtUser', 0x1E: 'lookFoward', 0x1F: 'lookFowardEyes',
  0x30: 'resetFudger', 0x31: 'resumeFudging', 0x37: 'setFudgeAimDefaults', 0x38: 'setFudgerDrift',
  0x39: 'setFudgerRate', 0x3A: 'setFudgerTarget', 0x3B: 'setFudgerNow', 0x43: 'soundEmptyQueue',
  0x44: 'soundLoop', 0x45: 'soundSetPan', 0x46: 'soundPlay', 0x4B: 'soundQueue',
  0x50: 'soundSetPitch', 0x51: 'soundSetPitch', 0x52: 'soundSetVolume', 0x54: 'startListening',
  0x5B: 'stopFudging', 0x5C: 'suspendFudging', 0x61: 'targetSprite', 0x62: 'throwMe',
};

const u32 = (v) => v >>> 0;

// ------------------------------------------------------------------------------------ SCP files
// ScpFile / merge / transitions (ScriptSprite::LoadScripts 0x004584C0).
const MAGIC = 'PFM_[V2.001] (c) 1997 PF. Magic, Inc. Lets not talk about me.';

export function parseScp(buf, name = '?') {
  const v = new DataView(buf);
  const magic = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, MAGIC.length));
  if (magic !== MAGIC || v.getUint8(MAGIC.length) !== 0) throw new Error(`${name}: bad magic`);
  let off = MAGIC.length + 1;
  const header = [0, 1, 2, 3].map((i) => v.getInt32(off + 4 * i, true));
  off += 16;
  const n = v.getInt32(off, true);
  off += 4;
  const actions = [];
  for (let i = 0; i < n; i++, off += 32) {
    actions.push({
      index: i, id: v.getInt32(off, true), nScripts: v.getInt32(off + 4, true), fromPose: v.getInt32(off + 8, true),
      toPose: v.getInt32(off + 12, true), glue: v.getInt16(off + 16, true), w12: v.getInt16(off + 18, true),
      isTransition: v.getInt16(off + 20, true), dialog: v.getInt16(off + 22, true), nDialog: v.getInt16(off + 24, true),
      downloaded: v.getInt16(off + 26, true), poolOff: v.getInt32(off + 28, true), source: name,
    });
  }
  const plen = v.getInt32(off, true);
  off += 4;
  const pool = new Array(plen);
  for (let i = 0; i < plen; i++) pool[i] = v.getInt32(off + 4 * i, true);
  return { name, header, actions, pool };
}

// LoadScripts child merge 0x004587D6..0x00458ADE
export function mergeScp(parent, child) {
  const acts = parent.actions.map((a) => ({ ...a }));
  const base = parent.pool.length;
  for (const c0 of child.actions) {
    const c = { ...c0, poolOff: c0.poolOff + base };
    if (c.id < parent.actions.length) { c.index = c.id; acts[c.id] = c; } else { c.index = acts.length; acts.push(c); }
  }
  return { name: `${parent.name}+${child.name}`, header: [...child.header], actions: acts, pool: parent.pool.concat(child.pool) };
}

// The transition matrix: first action in table order wins; duplicates logged.
export function scpTransitions(f) {
  const mat = new Map(), dups = [];
  for (const a of f.actions) {
    if (a.fromPose !== a.toPose && a.isTransition !== 0) {
      const k = `${a.fromPose},${a.toPose}`;
      if (mat.has(k)) dups.push([a.index, k, mat.get(k)]); else mat.set(k, a.index);
    }
  }
  return { mat, dups };
}

// ------------------------------------------------------------------------------------ Stack
// class Stack 0x00468960; data keeps stale words past count like the original's fixed buffer.
export class Stack {
  constructor(cap) {
    this.data = new Int32Array(cap);   // +0x9c
    this.count = 0;                    // +0x90
    this.cursor = 0;                   // +0x98
    this.saves = new Array(11).fill(0); // +0x5c + 4*depth
    this.sdepth = 0;                   // +0x84
    this.pose = -1;                    // +0x88
    this.action = -1;                  // +0x8c
  }

  empty() { return this.count <= this.cursor; }

  read(rng) {
    const v = this.data[this.cursor];
    if (v === RAND) return this.resolveRand(rng);
    this.cursor++;
    return v;
  }

  // Stack::ResolveRand 0x00468B50
  resolveRand(rng) {
    const c = this.cursor;
    const lo = this.data[c + 1], hi = this.data[c + 2];
    this.cursor = c + 3;
    let r = hi - lo + 1;
    if (r < 0) return hi + ((rng.rand() >> 2) % r);
    if (r < 1) r = 1;
    return lo + ((rng.rand() >> 2) % r);
  }

  // Stack::Skip 0x00468B10
  skip(n) {
    while (n > 0) {
      const c = this.cursor;
      const v = this.data[c];
      this.cursor = c + 1;
      if (v === RAND) this.cursor = c + 3;
      n--;
    }
  }

  // Stack::Compress 0x00468BC0
  compress() {
    const c = this.cursor;
    if (c !== 0) {
      const n = this.count - c;
      for (let i = 0; i < n; i++) this.data[i] = this.data[c + i];
      this.cursor = 0;
      this.count -= c;
    }
  }

  append(v) { this.data[this.count++] = v; }

  // Stack::InsertElement 0x00468D00
  insertElement(val, pos) {
    this.data.copyWithin(pos + 1, pos, this.count);
    this.data[pos] = val;
    this.count++;
  }

  pushCursor() { this.sdepth++; this.saves[this.sdepth] = this.cursor; }

  popCursor() { this.cursor = this.saves[this.sdepth]; this.sdepth--; }
}

// ------------------------------------------------------------------------------------ environment
export class Env {
  constructor(rng) {
    this.rng = rng;                    // the global MSVCRT rand() stream
    this.screen = () => [0, 0, 640, 480];    // PORT: g_ShlGlobals+0x2ac..0x2b8
    this.canSoundAdult = null;         // PetSprite::CanISoundAdult 0x0051B2A0: null asks adultFn, a pet's
    this.adultFn = null;               // brain (petbrain.js canISoundAdult); PORT: neither: false
    this.shl30 = 1;                    // g_ShlGlobals+0x30 (CShlGlobals ctor 0x00453735; 0 = screen saver)
    this.sprites = { 1: 'cursor' };    // PORT: only the cursor sprite exists
    // token 3: GetSpritePtrFromGenericType -> CharacterSprite::GetOtherSuitablePet 0x00531EA0
    // (vslot 0x428), asked again at every use; the brain installs it (otherFn), else alone
    this.otherFn = null;
    this.envSaved = 0;                 // [0x32ec]
    // g_Oberon+0x4C (0x00643B0C, labelled g_PetSpriteList): Oberon::AddAlpo 0x0054A3D0 appends every
    // AlpoSprite to it (toys, the cursor, the pets' Sprite_Util point targets, pets).
    // PORT: only the sprites the brain hands to the VM by session id are in it (sessionId()).
    this.alpo = new Map();             // session id (AlpoSprite +0x3698) -> sprite
    this.alpoIds = new Map();          // sprite -> session id
    this.nextSessionId = 0x7000;       // PORT: made-up ids (the exe's GetNewSessionID: >= 100)
  }

  // The session id (word AlpoSprite +0x3698) of `sp` as GetSpritePtrFromGenericType finds it; `sid`:
  // the sprite's own id when the port knows it, otherwise one is made up on first use.
  sessionId(sp, sid = null) {
    if (this.alpoIds.has(sp)) return this.alpoIds.get(sp);
    if (sid === null || sid === undefined || sid < 100 || this.alpo.has(sid)) {
      while (this.alpo.has(this.nextSessionId)) this.nextSessionId++;
      sid = this.nextSessionId++;
    }
    this.alpo.set(sid, sp); this.alpoIds.set(sp, sid);
    return sid;
  }

  // CharacterSprite::GetSpritePtrFromGenericType 0x0052FBA0: >= 100 the sprite of g_Oberon+0x4C whose
  // session id (+0x3698) is `token`; 1 cursor, 2 case, 3 other pet
  // Token 3: GetOtherSuitablePet (vslot 0x428) through otherFn; null when alone
  get otherPet() { return this.otherFn !== null ? this.otherFn() : null; }

  sprite(token) {
    if (token >= 100) return this.alpo.get(token) ?? this.sprites[token] ?? null;
    if (token === 3) return this.otherPet;
    return token > 0 && token < 100 ? (this.sprites[token] ?? null) : null;
  }
}

// ------------------------------------------------------------------------------------ frame data
// The XBallz queries of the VM, on pose.js XBallz; groups are loaded synchronously from
// getBdt(g) -> ArrayBuffer (mirror of XBallz.ensureFrame).
export class FrameData {
  constructor(xb, getBdt) {
    this.xb = xb;
    this.getBdt = getBdt;
    this.nb = xb.nb;                             // XBallzData+0x150
    this.lnzNumBallz = xb.L.numBallz;            // Linez+0x08
    this.defaultGlue = xb.L.defaultGlueBall;     // Linez+0x322C
    xb.loadGroupSync = (g) => this.ensureGroup(g);
  }

  ensure(f) { this.ensureGroup(this.xb.groupOfFrame(f)); }

  ensureGroup(g) {
    const xb = this.xb;
    if (xb._groups.has(g)) return;
    const buf = this.getBdt(g);
    checkBdt(buf);
    const frames = xb._readGroup(g, buf);
    xb._modifyRaw(frames);
    xb._groups.set(g, frames);
  }

  raw(f) { this.ensure(f); return this.xb.rawFrame(f); }

  // GetRawFramePtr(f)+0xC
  flags(f) { return this.raw(f).hdr[6] & 0xffff; }

  // XBallzData::CheckAlignment 0x00427F60
  checkAlignment(f1, f2) { this.ensure(f1); this.ensure(f2); return this.xb.checkAlignment(f1, f2); }

  // XBallzData::GetAlignment 0x00427DE0: 9999 (none) -> 0; a mouse's or a toy's frames keep the
  // table's 9998 (not computed: ModifyRawBallzData fills it for cats and dogs only).
  getAlignment(f) {
    this.ensure(f);
    const a = this.xb.align.has(f) ? this.xb.align.get(f) : 9998;
    return a === 9999 ? 0 : a;
  }

  // XBallz::GetRawOffset 0x0042A9F0
  rawOffset(f1, f2, ball) {
    const A = this.raw(f1).balls[ball], B = this.raw(f2).balls[ball];
    const ang = normAngle(this.checkAlignment(f1, f2));
    let bx = B[0], bz = B[2];
    const by = B[1];
    if (ang) {
      const c = cosT(ang), s = sinT(ang);
      bz = s16((c * B[2] - s * B[0]) >> 8);
      bx = s16((B[2] * s + c * B[0]) >> 8);
    }
    return [A[0] - bx, A[1] - by, A[2] - bz];
  }
}

const freshBallState = () => ballState({ pivot: -2, tick: 0, heading: 0 });

export function copyBallState(st) {
  const out = {};
  for (const [k, v] of Object.entries(st)) out[k] = Array.isArray(v) ? [...v] : v;
  return out;
}

// ------------------------------------------------------------------------------------ the VM
// The ScriptSprite of the pet sprite `sp` (a scene sprite of a petsprite.js PetSprite), or null
export function otherVm(sp) {
  const p = sp !== null && typeof sp === 'object' ? sp.pet : null;
  return p && p.vm ? p.vm : null;
}

export class ScriptSprite {
  // [0x214] is byte +0x34 (aim off) of the rotation fudger +0x1E0: actionDone (0x0045DB6C) and the
  // brain's states write it; with the fudgers wired (petfudge) it is that fudger's field.
  get f214() { return this.fudge ? this.fudge.fudgers[0].aimOff : this._f214; }
  set f214(v) { if (this.fudge) this.fudge.fudgers[0].aimOff = v; else this._f214 = v; }
  // [0x3240]: the next BallState's +0x88
  get lookMode() { return this.nbs.look_mode; }
  set lookMode(v) { this.nbs.look_mode = v; }
  constructor(frames, env) {
    this.fd = frames;
    // the sprite's screen rect (petsprite.js): null = not modelled
    this.sprite = null;
    this.env = env;
    this.rng = env.rng;
    this.events = [];
    // ScriptSprite::ScriptSprite 0x004566F0
    this.hdr = [0, -12, -11, 0];          // [0x3016..0x3022]
    this.pose = -12;                      // [0x3028]
    this.startPose = -12;                 // [0x302c]
    this.action = -1;                     // [0x3030]
    this.layerBase = new Array(LAYER_STACKS).fill(-1);    // [0x2d68+4L]
    this.layerAction = new Array(LAYER_STACKS).fill(-1);  // [0x2d7c+4L]
    this.layerRepeat = new Array(LAYER_STACKS).fill(0);   // [0x2d90+4L]
    this.layerCond = new Array(LAYER_STACKS).fill(-1);    // [0x2da4+4L]
    this.layerRot = new Array(LAYER_STACKS).fill(0);      // [0x2db8+L]
    this.headTrackAcuteness = 0x18;       // [0x303c]
    this.headTrackDefault = 0x18;         // [0x3040]
    this.headTrackMode = 0;               // [0x3044]
    this.reverseHeadTrack = 0;            // [0x3048]
    this.trackEyesOnly = 0;               // [0x3034]
    this.tracked = null;                  // [0x3384]
    this.target = null;                   // [0x3374]
    this.targetArgs = [0, 0, 4];          // [0x305c/60/64]
    this.swing = null;                    // [0x3364]
    this.alignPending = 0;                // [0x2d60]
    this.alignRequest = 0;                // [0x2dc4]
    this.alignSetup = 0;                  // [0x2dc5]
    this.alignArgs = [0, 0, 0];           // [0x2dc8/cc/d0]
    this.dlRemove = 0;                    // [0x3389]
    this.dlSafe = 1;                      // [0x3388] the last action done was safe (ctor 0x00456B36: 1)
    this.dlCount = 0;                     // [0x338c] downloaded actions appended (100000 + i)
    this.dlPool = [];                     // [0x3390] the downloaded file's pool
    this.dlActions = [];                  // [0x33ac] downloaded records, those of an unloaded file too
    this.dlSize = 0;                      // [0x33b0] their number: 0 once unloaded
    this.dlMatrix = new Map();            // [0x33d4] / [0x33e0] the ext transition matrices
    this.actionsBackup = [];              // [0x33b8] LoadScripts' copy of the base records
    this.loopDepth = 0;                   // [0x2fc0]
    this.loopCount = new Array(12).fill(0);   // [0x2f98+4d]
    this.loopStart = new Array(12).fill(0);   // [0x2fc4+4d]
    this.loopCond = new Array(12).fill(-1);   // [0x2fec+4d]
    this.depth = 0;                       // [0x2d64]
    this.suppress = 0;                    // [0x3015]
    this.f3014 = 0;                       // [0x3014]
    this._f214 = 0;                       // [0x214] without fudgers (see the f214 accessors)
    this.dialog = 0;                      // [0x1d8]
    this.framesPlayed = 0;                // [0x2f94]
    this.glue2f88 = -1;                   // [0x2f88]
    this.motionFrame = -1;                // [0x2f8c]
    this.motionScale = 0;                 // [0x2f90]
    this.pivot = -2;                      // [0x304c]
    this.rbN = 0;                         // [0x2df0]
    this.rbI = 0;                         // [0x2df4]
    this.rbList = new Array(100).fill(0); // [0x2df8]
    this.cueMain = 0;                     // [0x3068]
    this.cueLayer = 0;                    // [0x306c]
    this.advanced = 0;                    // [0x2d49]
    this.changed = 0;                     // [0x2d48]
    this.waitSave = [0, 0, 0];            // [0x3050/54/58]
    this.lastTick = -1;                   // PetSprite [0x3e1c]  PORT: initial value not traced
    this.scriptRand = [];                 // [0x33f4]
    this.scriptRandIdx = 0;               // [0x2dc0]
    this.lastScript = [];                 // [0x33fc]
    this.stacks = Array.from({ length: MAIN_STACKS }, () => new Stack(STACK_CAP));   // [0x3400+4i]
    this.layers = Array.from({ length: LAYER_STACKS }, () => new Stack(STACK_CAP));  // [0x341c+4L]
    this.cur = this.stacks[0];            // [0x3418]
    this.cbs = freshBallState();          // [0x3084]
    this.nbs = freshBallState();          // [0x31b8]
    this.actions = [];
    this.pool = [];
    this.matrix = new Map();
    this.fudge = null;                   // petfudge.js PetFudge: the 59 fudgers (+0x1E0)
    this.sounded = null;                 // called when a script plays a sound (petsprite.js): XSoundPlay at 0x004608F2, at once
  }

  // ---------------------------------------------------------------- helpers
  ev(...a) {
    this.events.push(a);
    if (this.fudge) this.fudge.vmEvent(a);       // applied where the verb runs (petfudge.js)
  }

  // a < the base count -> [0x33a0][a], else [0x33ac][a - 100000] (no bounds check in the original: an action still
  // running when its file is unloaded finds its record as it was)
  rec(a) {
    if (a >= 0 && a < this.actions.length) return this.actions[a];
    const k = a - DL_BASE;
    if (k >= 0 && k < this.dlActions.length && this.dlActions[k]) return this.dlActions[k];
    throw new Error(`action ${a} not in the table (downloaded actions are not loaded)`);
  }

  // PushStoredAction / PushLayeredAction's pool: the record's +0x1A (downloaded) -> [0x3390], else [0x33c4]
  poolOf(r) { return r.downloaded ? this.dlPool : this.pool; }

  read() { return this.cur.read(this.rng); }

  // ScriptRand 0x00457E70
  scriptRandNext() {
    if (this.scriptRandIdx > SCRIPT_RAND_N - 1) this.scriptRandIdx = 0;
    return this.scriptRand[this.scriptRandIdx++];
  }

  // GetGlueBall 0x00459280
  getGlueBall(b) {
    if (b < 0 || b >= this.fd.lnzNumBallz) b = this.fd.defaultGlue;
    return b;
  }

  // BallState::Clear 0x004267D0
  static clearBallState(st) {
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, freshBallState());
  }

  // AdvanceToNextBallState 0x00459210 (vslot 0x120)
  advanceToNextBallState(inc) {
    this.changed = Object.keys(this.nbs).some((k) => k !== 'heading' && k !== 'bounds' &&          // (bytes 0..0xE3)
      JSON.stringify(this.cbs[k]) !== JSON.stringify(this.nbs[k])) ? 1 : 0;
    this.cbs = copyBallState(this.nbs);
    this.advanced = 1;
    if (inc) this.nbs.tick += 1;
  }

  // ---------------------------------------------------------------- init / load
  // InitScriptSprite 0x00457710 (mode 0)
  initScriptSprite() {
    this.framesPlayed = 0;
    ScriptSprite.clearBallState(this.cbs);
    ScriptSprite.clearBallState(this.nbs);
    this.advanced = 1;
    this.scriptRand = [];
    for (let i = 0; i < SCRIPT_RAND_N; i++) this.scriptRand.push(this.rng.rand() >> 2);   // 0x004577AB
  }

  // LoadScripts 0x004584C0 on a merged SCP
  loadScripts(scp) {
    this.scriptRandIdx = (this.rng.rand() >> 2) % SCRIPT_RAND_N;
    this.loopCond = new Array(12).fill(-1);
    this.layerCond = new Array(LAYER_STACKS).fill(-1);
    this.hdr = [...scp.header];
    this.actions = scp.actions;
    this.pool = scp.pool;
    const { mat, dups } = scpTransitions(scp);
    this.matrix = mat;
    for (const [ai] of dups) this.ev('log', `action ${ai} is the duplicate`);
    this.resetStack(2, 5);
    this.action = -1;
    this.pose = this.startPose = this.hdr[1];
    this.swing = null;
    this.headTrackMode = 0;
    this.lastScript = new Array(this.actions.length).fill(-1);
    this.resetParams();
    this.actionsBackup = [...this.actions];              // [0x33b8] (restored by UnloadDownloadedScripts)
  }

  // ---------------------------------------------------------------- downloaded scripts
  // ScriptSprite::LoadDownloadedScripts 0x00457EA0:
  // `scp` the parsed file (null: not found, thrown), `loadFrames` LoadDownloadedFrames (throws).
  loadDownloadedScripts(scp, loadFrames = null) {
    this.unloadDownloadedScripts();
    try {
      if (loadFrames) loadFrames();
      if (!scp) throw new Error('downloaded scripts');
      const nBase = this.actionsBackup.length;
      this.hdr[3] = scp.header[3];
      // Resize 0x0045CE60 from 0: its records zeroed; those past them stay unless the block had to grow
      const n = scp.actions.length;
      this.dlActions = [...new Array(n).fill(null), ...this.dlActions.slice(n)];
      this.dlSize = n;
      this.dlMatrix = new Map();
      for (const r0 of scp.actions) {
        const r = { ...r0, downloaded: 1 };
        if (r.fromPose !== r.toPose && r.isTransition) {
          const v = DL_BASE + this.dlCount;
          if (r.fromPose < this.hdr[0] && r.toPose < this.hdr[0]) {
            this.matrix = new Map(this.matrix);               // (the SCP's own is shared)
            this.matrix.set(`${r.fromPose},${r.toPose}`, v);  // not restored by the unload
          } else {
            this.dlMatrix.set(`${r.fromPose},${r.toPose}`, v);
          }
        }
        if (r.id < nBase) this.actions[r.id] = r;             // (the unload above made it a copy)
        else this.dlActions[this.dlCount++] = r;
      }
      this.dlPool = scp.pool;
    } catch (e) {
      this.ev('log', `LoadDownloadedScripts failed: ${e.message}`);
      this.unloadDownloadedScripts();
    }
    return this.dlCount > 0;
  }

  // ScriptSprite::UnloadDownloadedScripts 0x004583B0: of the records and the pool only the counts become 0 (SetNull
  // 0x0045CF30; [0x3394] at 0x004583CD), the memory stays: rec, poolOf
  unloadDownloadedScripts() {
    this.dlRemove = 0;
    this.dlCount = 0;
    this.dlMatrix = new Map();
    this.hdr[3] = 0;
    if (this.actionsBackup.length) { this.actions = [...this.actionsBackup]; this.dlSize = 0; }
    const xb = this.fd?.xb;
    if (xb && xb.realData) {
      if (xb.dlLib) xb.unloadDownloadedFrames();
      if (xb.realData(this.cbs.frame ?? 0) === null) this.cbs.frame = 0;
      if (xb.realData(this.nbs.frame ?? 0) === null) this.nbs.frame = this.cbs.frame;
    }
  }

  // _GetRealData(f, 0) == XBallzData+0x17c (false without one)
  dlFrame(f) {
    const xb = this.fd?.xb, lib = xb?.dlLib;
    return !!lib && xb.realData(f) === lib;
  }

  // ResetParams 0x00459900 (vslot 0x88)
  resetParams() {
    this.loopDepth = 0;
    this.target = null;
    this.tracked = null;
    this.suppress = 0;
    this.depth = 0;
    this.cur = this.stacks[0];
    this.cur.cursor = this.cur.count = 0;
    this.headTrackAcuteness = this.headTrackDefault;
    this.lookMode = 1;
    this.trackEyesOnly = 0;
    this.ev('setEyesTarget', null);
    this.alignRequest = this.alignSetup = 0;
    this.ev('fudgers.resetAll');
    this.targetArgs[2] = 4;
    this.f3014 = 1;
    this.nbs.blend_frame = -1;
    this.nbs.blend_pct = 0;
    this.rbN = this.rbI = 0;
    this.glue2f88 = -1;
    this.motionFrame = -1;
    this.motionScale = 0;
    this.dialog = 0;
    this.pivot = -2;
  }

  // ---------------------------------------------------------------- transitions
  // TransitionCell 0x0045CD20
  cell(a, b) {
    if ((a >= this.hdr[0] || b >= this.hdr[0]) && this.dlMatrix.size) {
      const v = this.dlMatrix.get(`${a},${b}`);
      if (v !== undefined) return v;
    }
    return this.matrix.get(`${a},${b}`) ?? 0;
  }

  * poseIter() {
    const n = this.hdr[0], e = this.hdr[3];
    const lim = e >= 1 ? 20000 + e : n;
    let p = 0;
    while (p < lim) {
      yield p;
      p++;
      if (p === n) p = 20000;
    }
  }

  chain(a, b) { return this.rec(a).toPose === this.rec(b).fromPose; }

  // BuildTransition 0x0045A3C0
  buildTransition(frm, to) {
    const c = (a, b) => this.cell(a, b);
    if (c(frm, to)) return [c(frm, to)];
    for (const p of this.poseIter()) {
      if (c(frm, p) && c(p, to) && this.chain(c(frm, p), c(p, to))) return [c(frm, p), c(p, to)];
    }
    for (const p1 of this.poseIter()) {
      if (!c(frm, p1)) continue;
      for (const p2 of this.poseIter()) {
        if (c(p2, to) && this.chain(c(frm, p1), c(p1, p2)) && this.chain(c(p1, p2), c(p2, to))) {
          return [c(frm, p1), c(p1, p2), c(p2, to)];
        }
      }
    }
    for (const p1 of this.poseIter()) {
      if (!c(frm, p1)) continue;
      for (const p3 of this.poseIter()) {
        if (!c(p3, to)) continue;
        for (const p2 of this.poseIter()) {
          if (c(p1, p2) && this.chain(c(frm, p1), c(p1, p2)) && this.chain(c(p1, p2), c(p2, p3)) &&
              this.chain(c(p2, p3), c(p3, to))) {
            this.ev('log', 'OPTIMIZATION: Just did a 3-deep search');
            return [c(frm, p1), c(p1, p2), c(p2, p3), c(p3, to)];
          }
        }
      }
    }
    for (const p1 of this.poseIter()) {
      if (!c(frm, p1)) continue;
      for (const p4 of this.poseIter()) {
        if (!c(p4, to)) continue;
        for (const p2 of this.poseIter()) {
          if (!c(p1, p2)) continue;
          for (const p3 of this.poseIter()) {
            if (c(p2, p3) && this.chain(c(frm, p1), c(p1, p2)) && this.chain(c(p1, p2), c(p2, p3)) &&
                this.chain(c(p2, p3), c(p3, p4)) && this.chain(c(p3, p4), c(p4, to))) {
              this.ev('log', 'OPTIMIZATION: Just did a 4-deep search');
              return [c(frm, p1), c(p1, p2), c(p2, p3), c(p3, p4), c(p4, to)];
            }
          }
        }
      }
    }
    this.ev('log', 'OPTIMIZATION: Failed to find transition');
    return null;
  }

  // PushTransitionToNeutralPos 0x0045AEE0
  pushTransitionToNeutralPos(target) {
    const cur = this.pose, anyPose = this.hdr[2], start = this.hdr[1];
    if (target === cur || this.suppress || target === anyPose || cur === anyPose) return false;
    if (target === start || cur === start) { this.pose = start; return false; }
    let out = this.buildTransition(cur, target);
    if (out === null) { this.ev('log', `WARNING: no transition for ${this.pose} to ${target}`); out = []; }
    for (const a of out) {
      if (a < 0) break;
      this.pushStoredAction(a, -1);
    }
    return true;
  }

  // PushTransitionToAction 0x0045AFE0
  pushTransitionToAction(a) { return this.pushTransitionToNeutralPos(this.rec(a).fromPose); }

  // ---------------------------------------------------------------- pushing
  // PushScript 0x0045BBC0 (vslot 0xA4)
  pushScript(arr, pos, count, stack) {
    stack.compress();
    for (;;) {
      const v = arr[pos++];
      if (v === END) return;
      if (v === 0x40000033) {                     // sequence a b
        let a, b;
        [a, pos] = this.seqArg(arr, pos);
        [b, pos] = this.seqArg(arr, pos);
        if (b < a) { do { stack.append(a); a--; } while (b <= a); } else { do { stack.append(a); a++; } while (a <= b); }
      } else if (v === 0x40000034) {              // sequenceToEnd a
        let a;
        [a, pos] = this.seqArg(arr, pos);
        a--;
        do { a++; stack.append(a); } while (!(this.fd.flags(a) & 2));
      } else if (v === 0x40000035) {              // sequenceToStart a
        let a;
        [a, pos] = this.seqArg(arr, pos);
        a++;
        do { a--; stack.append(a); } while (!(this.fd.flags(a) & 1));
      } else {
        stack.append(v);
      }
      count--;
      if (count === 0) return;
    }
  }

  seqArg(arr, pos) {
    const v = arr[pos];
    if (v === RAND) {
      const lo = arr[pos + 1], hi = arr[pos + 2];
      let r = hi - lo + 1;
      if (r < 1) r = 1;
      return [(this.scriptRandNext() % r) + lo, pos + 3];
    }
    return [v, pos + 1];
  }

  // PushScriptElements 0x0045BEE0 (vslot 0x90)
  pushScriptElements(...elems) {
    if (elems[elems.length - 1] !== END) elems.push(END);
    this.pushScript(elems, 0, elems.length, this.cur);
  }

  // PushStoredAction 0x0045B400 (vslot 0xAC)
  pushStoredAction(a, idx) {
    if (!this.pool.length) return -1;
    const r = this.rec(a);
    if (idx === -1) idx = this.scriptRandNext();
    const k = idx % r.nScripts;
    const pool = this.poolOf(r);
    let p = r.poolOff;
    for (let i = 0; i < k; i++) p += pool[p];
    this.pushTransitionToNeutralPos(r.fromPose);
    this.pushScriptElements(0x40000002, a, END);
    this.pushScript(pool, p + 1, 0, this.cur);
    this.pushScriptElements(0x40000003, 0x40000001, END);
    if (r.toPose !== this.hdr[2]) { this.suppress = 0; this.pose = r.toPose; }
    return k;
  }

  // PushLayeredAction 0x0045B230 (vslot 0xB8)
  pushLayeredAction(a, idx, repeat, layer, base) {
    if (!this.pool.length || repeat === 0) return;
    this.layerRepeat[layer] = repeat;
    this.layerAction[layer] = a;
    const r = this.rec(a);
    if (idx === -1) idx = this.scriptRandNext();
    const k = idx % r.nScripts;
    const pool = this.poolOf(r);
    let p = r.poolOff;
    for (let i = 0; i < k; i++) p += pool[p];
    const saved = this.cur;
    this.cur = this.layers[layer];
    this.pushScriptElements(0x4000003e, base, layer, END);
    this.cur = saved;
    this.pushScript(pool, p + 1, 0, this.layers[layer]);
    if (this.layerBase[layer] < 0) this.layerBase[layer] = 0;
  }

  // PushStackList 0x0045A360 (vslot 0x130)
  pushStackList() {
    this.cur.pose = this.pose;
    this.cur.action = this.action;
    this.depth++;
    if (this.depth >= MAIN_STACKS) throw new Error('stack list overflow');
    this.cur = this.stacks[this.depth];
    this.cur.cursor = 0;
    this.cur.count = 0;
    this.pose = this.startPose;
  }

  // PopStackList 0x0045A320 (vslot 0x12C)
  popStackList() {
    this.depth--;
    this.cur = this.stacks[this.depth];
    this.pose = this.cur.pose;
    this.action = this.cur.action;
  }

  // SetLastScriptIndex 0x004591F0
  setLastScriptIndex(a, k) { if (a < this.actions.length) this.lastScript[a] = k; }

  // ScriptSprite::StopWaitingForOtherPet 0x00459A40 (vslot 0xA0)(the pet that stops it; not read):
  // dialog 2 / 3 -> 1, 4 -> 2, else nothing; an action playing: the reset-blend list refilled from
  // the current stack up to actionDone / interruptionsEnable (capped at 5); then the wait loop of
  // [0x3050/54] is cut
  stopWaitingForOtherPet(other) {
    const d0 = this.dialog;
    if (d0 < 2) return;
    if (d0 <= 3) this.dialog = 1;
    else if (d0 === 4) this.dialog = 2;
    else return;
    if (this.action >= 0) {
      const st = this.cur;
      st.pushCursor();
      this.rbN = 0;
      this.rbI = 0;
      while (st.count > st.cursor) {
        const w = st.read(this.rng);
        if (w === 0x40000001 || w === 0x40000016) break;
        if (w >= VB) st.skip(NARGS[w - VB]);
        else if (this.rbN < 100) this.rbList[this.rbN++] = w;
      }
      st.popCursor();
      if (this.rbN > 5) this.rbN = 5;
    }
    const d = this.waitSave[0] + 1;
    this.depth = d;
    this.cur = this.stacks[d];
    this.cur.cursor = 0;
    this.cur.count = 0;
    this.action = this.cur.action;
    this.pushScriptElements(0x40000001, END);
    this.pushScriptElements(0x40000013, END);
    this.stacks[d - 1].cursor = this.waitSave[1];
  }

  // ---------------------------------------------------------------- stack scans
  // SkipToEndOfLoop 0x0045C8B0 (startBlockListen not counted: quirk) [ORIG-BUG OB-44]
  skipToEndOfLoop(st) {
    let nest = 0;
    for (;;) {
      const v = st.read(this.rng);
      if (v === 0x40000011 || v === 0x40000012) {
        if (nest === 0) return;
        nest--;
      }
      if (v === 0x40000055 || v === 0x40000057 || v === 0x40000056 || v === 0x40000059 || v === 0x40000058) nest++;
      if (v >= VB) st.skip(NARGS[v - VB]);
      if (st.count <= st.cursor) return;
    }
  }

  // WalkFramesBackwards 0x0045C7A0
  walkFramesBackwards(st, k) {
    const buf = new Array(k).fill(0);
    st.pushCursor();
    st.cursor = 0;
    while (st.count > st.cursor) {
      const v = st.read(this.rng);
      if (v >= VB) st.skip(NARGS[v - VB]); else { buf.pop(); buf.unshift(st.cursor); }
    }
    st.popCursor();
    return buf[k - 1];
  }

  // GetLayeredFramesRemaining 0x0045B0F0 (vslot 0x94): 1 if a frame is ahead on the layer
  layeredFramesRemaining(layer) {
    const st = this.layers[layer];
    if (!(st.count > st.cursor)) return 0;
    let res = 0;
    st.pushCursor();
    for (;;) {
      const v = st.read(this.rng);
      if (v < VB) { res = 1; break; }
      st.skip(NARGS[v - VB]);
      if (!(st.count > st.cursor)) break;
    }
    st.popCursor();
    return res;
  }

  // ResetLayeredAction 0x0045B1F0 (vslot 0xB4)
  resetLayeredAction(layer) {
    const st = this.layers[layer];
    st.cursor = 0; st.count = 0;
    this.layerBase[layer] = -1;
    this.nbs.diff_a[layer] = -1;          // +0x326C: the next BallState's, the layer's last pose goes at once
    this.layerRepeat[layer] = 0;
    this.layerRot[layer] = 0;
  }

  // GetNumFramesRemainingInCurAction 0x0045B030 (vslot 0x98)
  getNumFramesRemaining() {
    let n = 0;
    const st = this.cur;
    st.pushCursor();
    while (st.cursor < st.count) {
      const v = st.read(this.rng);
      if (v === 0x40000001) break;
      if (v < VB) n++; else st.skip(NARGS[v - VB]);
    }
    st.popCursor();
    return n;
  }

  // ---------------------------------------------------------------- ResetStack
  // PetSprite::ResetStack 0x0051C900 -> ScriptSprite::ResetStack 0x00459310
  resetStack(kind, keep) {
    this.ev('fudger.reset', 0x1828);
    this.loopDepth = 0;
    this.dialog = 0;
    if (kind === 0) {
      const st = this.cur;
      st.pushCursor();
      for (;;) {
        const v = st.read(this.rng);
        if (v === 0x40000001 || v === 0x40000016) break;
        if (v >= VB) st.skip(NARGS[v - VB]);
        if (!(st.cursor < st.count)) break;
      }
      const end = st.cursor;
      st.popCursor();
      st.count = end;
      st.compress();
      if (this.depth !== 0) {
        [this.stacks[this.depth], this.stacks[0]] = [this.stacks[0], this.stacks[this.depth]];
        this.depth = 0;
        this.cur = this.stacks[0];
      }
      const a = this.action;
      this.pose = a < 0 ? this.startPose : this.rec(a).toPose;
      this.pushScriptElements(0x4000000b, 0, 0x40000032, -1, 0x40000003, END);
      return;
    }
    if (kind === 1) {
      const a = this.action;
      const gracefulOk = (a >= 0 && this.rec(a).isTransition !== 0) || !this.f3014;
      if (gracefulOk && this.framesPlayed > 1) { this.resetStack(0, 5); return; }
    } else if (kind !== 2) return;
    this.nbs.blend_frame = -1;
    this.nbs.blend_pct = 0;
    if (this.action < 0) {
      this.pose = this.startPose;
    } else {
      const st = this.cur;
      st.pushCursor();
      this.rbN = this.rbI = 0;
      let pending = 0;
      while (st.cursor < st.count) {
        const v = st.read(this.rng);
        if (v === 0x40000001 || v === 0x40000016) break;
        if (v < VB) {
          if (this.rbN < 100) this.rbList[this.rbN++] = v;
          pending++;
        } else st.skip(NARGS[v - VB]);
      }
      st.popCursor();
      const r = this.rec(this.action);
      const p = this.framesPlayed < pending ? r.fromPose : r.toPose;
      this.startPose = this.pose = p;
      if (keep < this.rbN) this.rbN = keep;
      let g = r.glue;
      if (g < 0 || g >= this.fd.lnzNumBallz) g = this.fd.defaultGlue;
      this.glue2f88 = g;
      if (kind === 2) this.rbI = this.rbN = 0;
    }
    this.loopDepth = 0;
    this.suppress = 0;
    this.depth = 0;
    this.cur = this.stacks[0];
    this.cur.cursor = this.cur.count = 0;
    this.alignRequest = this.alignSetup = 0;
    let g;
    if (this.action < 0) g = this.fd.defaultGlue;
    else {
      this.pushScriptElements(0x40000001, END);
      g = this.rec(this.action).glue;
      if (!(g >= 0 && g < this.fd.lnzNumBallz)) g = this.fd.defaultGlue;
    }
    if (g < 0 || g >= this.fd.nb) g = this.fd.defaultGlue;
    this.pushScriptElements(0x4000000b, 0, 0x40000014, g, END);
    this.layerRot = new Array(LAYER_STACKS).fill(0);
  }

  // ---------------------------------------------------------------- callbacks / sound
  // PetSprite::HandleCallbacks 0x0051B250 (vslot 0x11C)
  handleCallbacks(code, arg) {
    if (code === 0) return ((this.rng.rand() >> 2) % 100) < arg ? 1 : 0;   // AlpoSprite::percentChance 0x00520D10
    if (code === 1) { this.ev('callback', 'CanISoundAdult'); return (this.env.canSoundAdult ?? this.env.adultFn?.()) ? 1 : 0; }
    if (code === 2) return this.env.shl30 === 0 ? 1 : 0;                   // PORT
    return 0;
  }

  // HandleSoundVerb 0x00460650
  handleSoundVerb(v, st) {
    const c = v - VB;
    if (c === 0x43) { this.ev('soundEmptyQueue'); return true; }
    if (c === 0x44 || c === 0x45 || c === 0x50 || c === 0x51 || c === 0x52) {
      const x = st.read(this.rng);
      this.ev(EVENT_VERBS[c], x);
      return true;
    }
    if (c === 0x53) return true;                     // soundStop: no-op
    if (c >= 0x46 && c <= 0x4f) {
      const n = ((c - 0x46) % 5) + 1;
      const ids = [];
      for (let i = 0; i < n; i++) { const x = st.read(this.rng); if (x >= 0) ids.push(x); }
      if (!ids.length || this.env.envSaved) return true;
      const pick = ids[(this.rng.rand() >> 2) % ids.length];
      this.ev(c < 0x4b ? 'soundPlay' : 'soundQueue', pick);
      this.sounded?.();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- PetSprite::PopScript 0x0054F090
  petPopScript(tick) {
    if (this.lastTick === tick) return null;
    const r = this.popScript();
    if (!(r & 1)) this.lastTick = tick;
    return r;
  }

  // ---------------------------------------------------------------- ScriptSprite::PopScript 0x0045D830
  popScript() {
    let flags = 0, glue = -1, lookUser = false, alignGo = false, throwMe = false;
    const nbs = this.nbs;
    const sp = this.sprite;
    const rect = sp ? sp.getDrawRect() : null;            // local copy of +0x140 (vslot 0x28)
    if (!this.advanced) this.advanceToNextBallState(true);
    this.advanced = 0;
    this.cueMain = 0;
    this.cueLayer = 0;
    for (;;) {
      if (this.cur.empty()) {
        let stop = false;
        for (;;) {
          if (this.depth === 0) { stop = true; break; }
          this.popStackList();
          if (!this.cur.empty()) break;
        }
        if (stop) break;
      }
      const v = this.read();
      if (v < VB) {                                        // a frame (0x0045FA10)
        if (!this.alignPending) { nbs.frame = v; break; }
        this.alignPending = 0;
        this.ev('moveFrameRect');
        if (sp) sp.moveFrameRect(rect, nbs, this.cbs);     // 0x0045FA3E: before the frame is set
        nbs.frame = v;
        const d = this.fd.checkAlignment(v, this.cbs.frame);
        if (d > 6 || d < -6) {
          nbs.rot = normAngle(nbs.rot + d);
          if (lookUser) this.ev('fudger.setAimTarget', 0x408, (-nbs.rot | 0));
        }
        this.ev('moveFrameRectBall', this.getGlueBall(-1));
        if (sp) sp.moveFrameRectBall(rect, nbs, this.cbs, this.getGlueBall(-1));
        this.advanceToNextBallState(false);
        continue;
      }
      const r = this.verb(v);
      if (r === 'frame') break;
      if (r === 'glue') glue = this._glue;
      else if (r === 'lookUser') lookUser = true;
      else if (r === 'alignGo') alignGo = true;
      else if (r === 'alignSetup') alignGo = false;
      else if (r === 'throw') throwMe = true;
    }
    // ------------------------------------------------------------ frame end 0x0045FB67
    this.framesPlayed++;
    nbs.pivot = this.pivot;                                // [0x3258] = [0x304c]
    if (this.cur.empty()) { flags = 1; this.pose = this.startPose; }
    if (this.target !== null) this.ev('targetSprite.track', this.target, ...this.targetArgs);   // PORT: bit 1 never set
    if (this.motionScale !== 0) { nbs.blend_frame = this.motionFrame; nbs.blend_pct = this.motionScale; }
    if (this.rbI !== 0 && this.rbI === this.rbN) {
      glue = this.getGlueBall(this.glue2f88);
      this.rbI++;
      nbs.blend_frame = -1;
      nbs.blend_pct = 0;
    }
    if (this.rbI < this.rbN) {
      const i = this.rbI++;
      nbs.blend_frame = this.rbList[i];
      if (this.rbI === 1) {
        const g = this.getGlueBall(this.glue2f88);
        nbs.blend_off = this.fd.rawOffset(nbs.frame, nbs.blend_frame, g);
        const rem = this.getNumFramesRemaining();
        if (rem <= this.rbN) this.rbN = rem;
      }
      nbs.blend_pct = tdiv(this.rbI * 100, this.rbN + 1);
    }
    if (this.tracked !== null) this.ev('trackSprite', this.tracked, this.trackEyesOnly ? 'eyes' : 'head');
    if (this.swing !== null) this.ev('updateSwing', this.swing);
    this.updateLayers();
    for (let L = 0; L < LAYER_STACKS; L++) nbs.diff_norot[L] = !!this.layerRot[L];
    if (this.fudge) this.fudge.update();                        // UpdateFudgers 0x00460A60 (vslot 0x124)
    nbs.heading = normAngle(nbs.rot - this.fd.getAlignment(nbs.frame) + 0x40);   // [0x32dc]
    if (glue >= 0 && glue < this.fd.nb) {
      const d = this.fd.checkAlignment(nbs.frame, this.cbs.frame);
      if (d > 6 || d < -6) {
        nbs.rot = normAngle(nbs.rot + d);
        if (lookUser) this.ev('fudger.setAimTarget', 0x408, (-nbs.rot | 0));
      }
      this.ev('moveFrameRectBall', glue);
      if (sp) sp.moveFrameRectBall(rect, nbs, this.cbs, glue);   // 0x00460311
    } else if (sp) {
      sp.moveFrameRect(rect, nbs, this.cbs);                    // 0x0046032B
    }
    if (this.alignRequest) {
      this.ev('processAlignRequest');
      if (this.fudge) this.fudge.processAlign(rect);            // ProcessAlignRequest 0x0045C270
    }
    if (this.fudge) this.fudge.offsets(rect);                   // YTrans / XTrans 0x00460346
    if (sp && !this.env.envSaved) sp.locationClipping(rect);    // DoLocationClipping (vslot 0xE4)
    if (!this.env.envSaved && (this.cueMain || this.cueLayer)) {
      this.ev('cues', u32(this.cueMain), u32(this.cueLayer));
      sp?.footstepCues?.(u32(this.cueMain));                    // CheckForFootstepCues (vslot 0xF0; footstep.js)
    }
    if (sp) sp.setDrawRect(rect);                               // SetDrawRect (vslot 0x2C)
    if (flags & 1) this.pushScriptElements(0x40000003, END);
    if (alignGo) {
      this.ev('initializeAlignRequest', ...this.alignArgs);
      if (this.fudge) this.fudge.align();                       // InitializeAlignRequest 0x0045C320
    }
    if (throwMe) {
      this.ev('initializeThrowRequest');
      if (this.fudge) this.fudge.throwMe();                     // InitializeThrowRequest 0x0045C030
    }
    return flags;
  }

  // Frame-end layer pass 0x0045FE27..0x0046025E
  updateLayers() {
    const nbs = this.nbs;
    for (let L = 0; L < LAYER_STACKS; L++) {
      if (this.layerBase[L] < 0) continue;
      const st = this.layers[L];
      if (!st.empty()) {
        let got = false;
        for (;;) {
          const v = st.read(this.rng);
          if (v < VB) { nbs.diff_a[L] = this.layerBase[L]; nbs.diff_b[L] = v; got = true; break; }
          if (v === 0x40000009) {
            const c = st.read(this.rng);
            this.cueLayer = u32(this.cueLayer | (1 << (c & 31)));
          } else if (v === 0x40000032 || v === 0x4000005d) {
            let x = this.cur.read(this.rng);          // quirk: the argument is read from the MAIN stack [ORIG-BUG OB-45]
            if (x === -1) x = L;
            this.layerRot[x] = v === 0x4000005d ? 1 : 0;
          } else if (v === 0x4000003e) {
            const f = st.read(this.rng);
            let tl = st.read(this.rng);
            if (tl === -1) tl = L;
            let val = f;
            if (f === -1) {
              const ts = this.layers[tl];
              ts.pushCursor();
              let n = ts.count - ts.cursor;
              while (n !== 0) {
                if (ts.count <= ts.cursor) { n = 0; break; }
                const w = ts.read(this.rng);
                val = w;
                if (w < VB) break;
                ts.skip(NARGS[w - VB]);
                n += -1 - NARGS[w - VB];
              }
              ts.popCursor();
              if (n === 0) val = 0;
            }
            this.layerBase[tl] = val;
          } else if (v === 0x40000056) {
            const code = st.read(this.rng);
            const arg = st.read(this.rng);
            this.layerCond[L] = this.handleCallbacks(code, arg);
            if (this.layerCond[L] === 0) this.skipToEndOfLoop(st);
          } else if (v === 0x40000059) {
            if (this.layerCond[L] !== 0) this.skipToEndOfLoop(st);
          } else if (!this.handleSoundVerb(v, st)) st.skip(NARGS[v - VB]);
          if (st.empty()) break;
        }
        if (got) continue;
        this.layerRepeat[L]--;
        if (this.layerRepeat[L] < 1) {
          nbs.diff_b[L] = nbs.diff_a[L] = -1;
          this.layerBase[L] = this.layerAction[L] = -1;
        } else {
          if (this.layerRepeat[L] === 998) this.layerRepeat[L] = 999;
          this.pushLayeredAction(this.layerAction[L], -1, this.layerRepeat[L], L, -1);
        }
      } else {
        this.layerRepeat[L]--;
        if (this.layerRepeat[L] < 1) {
          nbs.diff_b[L] = nbs.diff_a[L] = -1;
          this.layerBase[L] = this.layerAction[L] = -1;
          this.layerRot[L] = 0;
        } else {
          if (this.layerRepeat[L] === 998) this.layerRepeat[L] = 999;
          this.pushLayeredAction(this.layerAction[L], -1, this.layerRepeat[L], L, -1);
        }
      }
    }
  }

  // ---------------------------------------------------------------- verbs (the PopScript switch)
  verb(v) {
    const c = v - VB;
    const R = () => this.read();
    if (c === 0x00 || c === 0x06 || c === 0x20 || c === 0x63) return null;
    if (c === 0x01) {                                      // actionDone 0x0045DAC5
      const a = this.action;
      if (a >= 0) {
        const r = this.rec(a);
        if (r.toPose !== this.hdr[2]) this.startPose = r.toPose;
        if (this.depth === 0) {
          this.dialog = 0;
          const o = otherVm(this.env.otherPet);               // GetOtherPetPtr_CanReturnNull
          if (o !== null && o.dialog === 2) {
            this.ev('otherPet.stopWaiting');
            o.stopWaitingForOtherPet(this);                   // its vslot 0xA0
          }
        }
      }
      this.f3014 = 1;
      this.f214 = 1;
      this.pivot = -2;
      if (this.dlRemove && !this.env.envSaved) {
        // 0x0045DB7D: a "safe" action (base, not downloaded, neither ball state's frame in +0x17c)
        // twice in a row with depth 0 and the current stack empty -> UnloadDownloadedScripts
        const a = this.action;
        const safe = a >= 0 && a < this.actionsBackup.length && !this.rec(a).downloaded &&
          !this.dlFrame(this.cbs.frame ?? 0) && !this.dlFrame(this.nbs.frame ?? 0);
        if (!safe) this.dlSafe = 0;
        else if (!this.dlSafe) this.dlSafe = 1;
        else if (this.depth === 0 && this.cur.empty()) {
          this.ev('log', '#NOTE: calling UnloadDownloadedScripts because of m_HasRemoveDownloadActionReqest');
          this.unloadDownloadedScripts();
        } else this.ev('log', '#NOTE: safe actions, but stack was not empty');
      }
      this.action = -1;
      return null;
    }
    if (c === 0x02) {                                      // actionStart 0x0045D944
      const a = R();
      this.action = a;
      this.framesPlayed = 0;
      const r = this.rec(a);
      this.f3014 = r.glue === -2 ? 1 : 0;
      if (r.fromPose !== this.hdr[2]) this.startPose = r.fromPose;
      if (this.dialog === 0) {
        if (r.dialog === 1) this.dialog = 4;
        else if (r.dialog === 2) {
          const o = otherVm(this.env.otherPet);
          const s = o !== null ? o.dialog : 0;           // (alone: the original reads NULL)
          if (s === 3) this.dialog = 4;
          else if (s === 4) this.dialog = 3;
          else if (s === 5) this.dialog = ((this.rng.rand() >> 2) & 1) + 3;
        } else if (r.dialog === 0) this.dialog = 3;
        else if (r.dialog === 3) this.dialog = 0;
      }
      return null;
    }
    if (c === 0x03) { this.alignPending = 1; return null; }          // alignScripts
    if (c === 0x04) {                                      // alignBallToPtSetup 0x0045F741
      const a0 = R(), a1 = R(), a2 = R();
      this.alignArgs = [a0, a1, a2];
      this.alignSetup = 1;
      this.ev('alignBallToPtSetup', ...this.alignArgs);
      return 'alignSetup';
    }
    if (c === 0x05) {                                      // alignBallToPtGo 0x0045F7E2
      if (this.alignSetup) { this.alignSetup = 0; return 'alignGo'; }
      return null;
    }
    if (c === 0x07) {                                      // alignFudgeBallToPtSetup 0x0045F801
      this.alignArgs[0] = -12;
      this.alignSetup = 1;
      const f = R(), n = R();
      this.ev('alignFudgeBallToPtSetup', f, n);
      return null;
    }
    if (c === 0x08) {                                      // blendToFrame 0x0045FAC5
      const a = R(), b = R(), p = R();
      this.nbs.frame = a;
      this.nbs.blend_frame = b;
      this.nbs.blend_pct = p;
      return 'frame';
    }
    if (c === 0x09) {                                      // cueCode 0x0045F8D8
      const x = R();
      this.cueMain = u32(this.cueMain | (1 << (x & 31)));
      return null;
    }
    if (c === 0x0a) { this.ev('debugCode', R()); return null; }
    if (c === 0x0b || c === 0x0f || c === 0x30 || c === 0x31 || c === 0x5b || c === 0x5c) {
      this.ev(EVENT_VERBS[c], R());
      return null;
    }
    if (c === 0x0c) { this.swing = null; this.ev('disableSwing'); return null; }
    if (c === 0x0d || c === 0x0e) {                        // doneTalking(#)
      if (c === 0x0e) R();
      const o = this.env.sprite(3);
      this.dialog = 0;
      this.ev('doneTalking', o);
      const ov = otherVm(o);
      if (ov !== null) ov.stopWaitingForOtherPet(this);  // its vslot 0xA0 (alone: NULL call)
      return null;
    }
    if (c === 0x10) {                                      // enableSwing 0x0045EFC1
      const s = this.env.sprite(R());
      this.swing = s;
      this.ev('enableSwing', s);
      return null;
    }
    if (c === 0x11 || c === 0x12) {                        // endBlock(Align) 0x0045EA10
      const d = this.loopDepth;
      if (d !== 0) {
        if (this.loopCount[d] !== 999) this.loopCount[d]--;
        if (this.loopCount[d] < 1) this.loopDepth = d - 1;
        else {
          this.cur.cursor = this.loopStart[d];
          if (c === 0x12) { this._glue = this.getGlueBall(-1); return 'glue'; }
        }
      }
      return null;
    }
    if (c === 0x13 || c === 0x14) {                        // glueScripts(Ball) 0x0045E9BA
      this._glue = this.getGlueBall(c === 0x14 ? R() : -1);
      return 'glue';
    }
    if (c === 0x17 || c === 0x18) {                        // lookAtLocation(Eyes)
      this.ev(c === 0x17 ? 'resetHeadEyes' : 'resetEyes');
      const x = R(), y = R();
      this.ev(EVENT_VERBS[c], x, y);
      this.tracked = null;
      return null;
    }
    if (c === 0x19 || c === 0x1a) {                        // lookAtRandomPt(Eyes)
      this.ev(c === 0x19 ? 'resetHeadEyes' : 'resetEyes');
      const [left, top, right, bottom] = this.env.screen();
      const x = ((this.rng.rand() >> 2) % (right - left)) + left;
      const y = ((this.rng.rand() >> 2) % (bottom - top)) + top;
      this.tracked = null;
      this.ev(EVENT_VERBS[c], x, y);
      return null;
    }
    if (c === 0x1b || c === 0x1c) {                        // lookAtSprite(Eyes)
      this.ev('resetHeadEyes');
      let s = this.env.sprite(R());
      if (s !== this.tracked) this.tracked = s;
      if (this.tracked === null) { s = this.env.sprite(1); if (s !== this.tracked) this.tracked = s; }
      this.trackEyesOnly = c === 0x1c ? 1 : 0;
      this.ev(EVENT_VERBS[c], this.tracked);
      return null;
    }
    if (c === 0x1d) {                                      // lookAtUser 0x0045F2C6
      this.ev('resetHeadEyes');
      this.ev('lookAtUser');
      this.tracked = null;
      this.lookMode = 2;
      return 'lookUser';
    }
    if (c === 0x1e || c === 0x1f) {                        // lookFoward(Eyes)
      this.ev(c === 0x1e ? 'resetHeadEyes' : 'resetEyes');
      this.ev(EVENT_VERBS[c]);
      this.tracked = null;
      return null;
    }
    if (c === 0x21 || c === 0x5e || c === 0x5f || c === 0x60) { R(); return null; }   // null1 / tail*
    if (c >= 0x22 && c <= 0x26) { for (let i = 0; i < c - 0x20; i++) R(); return null; }   // null2..6
    if (c === 0x27 || c === 0x28 || c === 0x29) { this.playAction(c); return null; }
    if (c === 0x2a) {
      const a = R(), rep = R(), L = R();
      this.pushLayeredAction(a, -1, rep, L, -1);
      return null;
    }
    if (c === 0x2b) {
      const a = R(), rep = R(), L = R(), base = R();
      this.pushLayeredAction(a, -1, rep, L, base);
      return null;
    }
    if (c === 0x2c || c === 0x2d) {                        // playLayeredActionCallback 0x0045E125
      const code = R(), a1 = R(), a2 = R(), rep = R(), L = R();
      const base = c === 0x2d ? R() : -1;
      const hit = this.handleCallbacks(code, 0);
      this.pushLayeredAction(hit ? a1 : a2, -1, rep, L, base);
      return null;
    }
    if (c === 0x2e) {                                      // playTransitionToAction 0x0045E47F
      const a = R();
      this.pushStackList();
      this.pushTransitionToAction(a);
      return null;
    }
    if (c === 0x32) {                                      // resumeLayerRotation 0x0045F982
      const L = R();
      if (L === -1) this.layerRot.fill(0); else this.layerRot[L] = 0;
      return null;
    }
    if (c === 0x36) {                                      // setBlendOffset 0x0045E324
      const a = R(), b = R(), ball = R();
      const g = this.getGlueBall(ball);
      this.nbs.blend_off = this.fd.rawOffset(a, b, g);
      return null;
    }
    if (c === 0x37) {
      const f = R();
      const args = [R(), R(), R(), R()];
      this.ev('setFudgeAimDefaults', f, ...args);
      return null;
    }
    if (c >= 0x38 && c <= 0x3b) {
      const f = R(), x = R();
      this.ev(EVENT_VERBS[c], f, x);
      return null;
    }
    if (c === 0x3c) { const x = R(); this.headTrackAcuteness = x >= 1 ? x : this.headTrackDefault; return null; }
    if (c === 0x3d) { this.headTrackMode = R(); return null; }
    if (c === 0x3e) {                                      // setLayeredBaseFrame (main) 0x0045E3E6
      const f = R(), L = R();
      if (L === -1) this.ev('log', 'WARNING: Ambiguous track number');
      else if (this.layerBase[L] < 0) this.ev('log', 'WARNING: Calling verb setLayeredBaseFrame on an inactive layer');
      else this.layerBase[L] = f;
      return null;
    }
    if (c === 0x3f || c === 0x40) {                        // setMotionScale 0x0045E299
      const f = c === 0x3f ? this.nbs.frame : R();
      const s = R();
      this.motionFrame = f;
      this.motionScale = s;
      this.nbs.blend_off = [0, 0, 0];
      return null;
    }
    if (c === 0x41) { this.reverseHeadTrack = R() !== 0 ? 1 : 0; return null; }
    if (c === 0x42) { this.pivot = R(); return null; }
    if (c === 0x54) { this.env.sprite(3); this.dialog = 2; this.ev('startListening'); return null; }
    if (c >= 0x55 && c <= 0x5a) { this.block(v); return null; }
    if (c === 0x5d) {                                      // suspendLayerRotation 0x0045F91E
      const L = R();
      if (L === -1) this.layerRot.fill(1); else this.layerRot[L] = 1;
      return null;
    }
    if (c === 0x61) {                                      // targetSprite 0x0045F598
      const o = R();
      if (o === 0) { this.target = null; R(); R(); R(); } else {
        this.target = this.env.sprite(o);
        const a0 = R(), a1 = R(), a2 = R();
        this.targetArgs = [a0, a1, a2];
      }
      this.ev('targetSprite', this.target, ...this.targetArgs);
      return null;
    }
    if (c === 0x62) {                                          // throwMe 0x0045F086: tilt, roll idle, so out of the swing
      if (this.fudge) this.fudge.fudgers[2].state = this.fudge.fudgers[1].state = 0;
      this.ev('throwMe');
      return 'throw';
    }
    if (!this.handleSoundVerb(v, this.cur)) this.ev('log', `verb ${v} not recognized`);
    return null;
  }

  // startBlock* 0x0045DCB5 + common code 0x0045DEE2
  block(v) {
    const c = v - VB;
    const R = () => this.read();
    let wait = false, cond;
    if (c === 0x55) cond = R();
    else if (c === 0x56) { const code = R(), arg = R(); cond = this.handleCallbacks(code, arg); }
    else if (c === 0x57) { const p = R(); cond = ((this.rng.rand() >> 2) % 100) < p ? 1 : 0; }
    else if (c === 0x58) {
      const o = otherVm(this.env.sprite(3));             // GetOtherPetPtr_NoNull
      const s = o !== null ? o.dialog : 0;                // (alone: the original reads NULL) -> wait
      if (s === 3 || s === 4) {
        cond = 0;
        this.ev('otherPet.stopWaiting');
        o.stopWaitingForOtherPet(this);
        if (this.dialog === 3) this.dialog = 1; else if (this.dialog === 4) this.dialog = 2;
      } else wait = true;
    } else if (c === 0x59) {
      cond = this.loopCond[this.loopDepth] === 0 ? 1 : 0;
      this.loopCond[this.loopDepth] = cond;
    }
    if (c === 0x5a || wait) {
      cond = 999;
      if (c === 0x5a) { this.env.sprite(3); this.dialog = 2; }
      const st = this.cur;
      st.pushCursor();
      this.skipToEndOfLoop(st);
      this.waitSave = [this.depth, st.cursor, this.startPose];
      st.popCursor();
    }
    this.loopCond[this.loopDepth] = cond;
    if (cond === 0) this.skipToEndOfLoop(this.cur);
    else {
      this.loopDepth++;
      this.loopCount[this.loopDepth] = cond;
      this.loopStart[this.loopDepth] = this.cur.cursor;
      if (this.loopDepth > 9) this.ev('log', 'ERROR loop nesting overflow');
    }
  }

  // playAction / playActionRecall / playActionStore 0x0045E4C5
  playAction(c) {
    const R = () => this.read();
    const a = R(), n = R();
    let st = this.cur;
    st.pushCursor();
    const nxt = R();
    let kBack = 0, newCount = 0;
    if (nxt === 0x4000000e) kBack = R();
    if (nxt !== 0x4000000d && nxt !== 0x4000000e) st.cursor = st.saves[st.sdepth];
    st.sdepth--;
    let last = -1;
    if (n > 0) {
      let idx = -1;
      this.pushStackList();
      newCount = this.cur.count;
      if (c === 0x28) {
        const stored = this.lastScript[a];
        if (stored < 0) this.ev('log', 'WARNING: Recalling script without storing'); else idx = stored;
      }
      for (let i = 0; i < n; i++) last = this.pushStoredAction(a, idx);
      if (c === 0x29) {
        this.setLastScriptIndex(a, last);
        const o = otherVm(this.env.otherPet);
        if (o !== null) { this.ev('otherPet.setLastScriptIndex', a, last); o.setLastScriptIndex(a, last); }
      }
    }
    if (nxt === 0x4000000d) {
      if (n === 0) this.pushStackList();
      this.pushScriptElements(0x4000000d, END);
    } else if (nxt === 0x4000000e) {
      st = this.cur;
      st.pushCursor();
      st.cursor = newCount;
      for (;;) {
        const w = st.read(this.rng);
        if (!(w >= VB)) break;
        st.skip(NARGS[w - VB]);
        if (!(st.cursor < st.count)) break;
      }
      if (st.cursor < st.count) {
        const lim = st.cursor + 1;
        st.popCursor();
        let pos = this.walkFramesBackwards(st, kBack);
        if (pos < lim) { this.ev('log', `WARNING: Starting doneTalking ${lim - pos} frames late`); pos = lim; }
        st.insertElement(0x4000000d, pos);
      } else {
        this.ev('log', 'WARNING: doneTalking1 IGNORED (converted into regular doneTalking)');
        st.popCursor();
        this.pushScriptElements(0x4000000d, END);
      }
    }
    if (n !== 0) this.pushTransitionToNeutralPos(this.pose);   // always a no-op
  }
}

// ------------------------------------------------------------------------------------ driver
export const TRACE_KEYS = ['frame', 'blend_frame', 'blend_pct', 'blend_off', 'diff_a', 'diff_b', 'diff_norot', 'rot',
  'tick', 'pivot', 'heading'];

export function traceRecord(t, r, vm) {
  const st = vm.nbs;
  const rec = { t, flags: r };
  for (const k of TRACE_KEYS) {
    let v = st[k];
    if (k === 'diff_norot') v = v.map((x) => (x ? 1 : 0));
    rec[k] = Array.isArray(v) ? [...v] : v;
  }
  rec.pose = vm.pose;
  rec.action = vm.action;
  rec.ev = vm.events;
  vm.events = [];
  return rec;
}

// run(): optional ResetStack, push the actions, one PetSprite::PopScript per tick.
// sched: [tick, op, arg] before that tick's pop ('reset' -> ResetStack(arg, 5), 'push' -> actions arg).
export function run(vm, actions, ticks, { loop = false, reset = null, sched = [] } = {}) {
  const out = [{ t: 0, flags: null, init: true, ev: vm.events }];
  vm.events = [];
  if (reset !== null) vm.resetStack(reset, 5);
  for (const a of actions) vm.pushStoredAction(a, -1);
  for (let t = 1; t <= ticks; t++) {
    for (const [st, op, arg] of sched) {
      if (st !== t) continue;
      if (op === 'reset') vm.resetStack(arg, 5);
      else if (op === 'push') for (const a of arg) vm.pushStoredAction(a, -1);
    }
    let r = vm.petPopScript(t);
    if (r !== null && (r & 1) && loop) {
      for (const a of actions) vm.pushStoredAction(a, -1);
      r = vm.petPopScript(t);
    }
    out.push(traceRecord(t, r, vm));
  }
  return out;
}

// The breed (child) SCP next to an LNZ: <module>/LNZ/XX.lnz -> <module>/SCP/XX.scp (else the only one).
// PORT: the game takes it from the breed file's resources.
export function breedScpPath(lnzPath, manifest) {
  const mod = lnzPath.split('/').slice(0, -2).join('/');
  const files = (manifest[`${mod}/SCP`] || []).filter((f) => /\.scp$/i.test(f)).sort();
  const stem = lnzPath.split('/').pop().replace(/\.[^.]*$/, '').toUpperCase();
  const hit = files.find((f) => f.replace(/\.[^.]*$/, '').toUpperCase() === stem);
  if (hit) return `${mod}/SCP/${hit}`;
  return files.length === 1 ? `${mod}/SCP/${files[0]}` : null;
}

// Parent + breed SCP for a species, merged as LoadScripts does (own false: the breed's was not found).
export async function loadScpFor(io, lnzPath, species, own = true) {
  const [mod, prefix] = LIBRARY[species];
  let f = parseScp(await io.fetchBuf(`${mod}/SCP/${prefix}.scp`), `${prefix}.scp`);
  const child = own ? breedScpPath(lnzPath, io.manifest) : null;
  if (child) f = mergeScp(f, parseScp(await io.fetchBuf(child), child.split('/').pop()));
  return f;
}

// make_pet on an existing XBallz (e.g. a PetDrawer's pd.xb): InitScriptSprite
// (150 rand()) then LoadScripts (1 rand()) on `rng`.
export function makeVm(xb, getBdt, scp, rng) {
  const env = new Env(rng);
  const vm = new ScriptSprite(new FrameData(xb, getBdt), env);
  vm.initScriptSprite();
  vm.loadScripts(scp);
  return vm;
}

export { MsvcRand };
