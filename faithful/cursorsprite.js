// The cursor sprite and the cursor's animation stack: CursorSprite (g_CursorSprite 0x00643548)
// RunUpdate / HandleCursorWiggling, XCursor (XCursor::theirCursor 0x0063B138).
import { globalEvent } from './banner.js';
import { crand } from './goalexec.js';
import { pushEventToAllPetz } from './petsensors.js';
import * as SS from './spritesearch.js';
import { playFoleySound } from './toybeh/_foley.js';

// XCursor's 23 sequences (0x0061C830): [from type, frames ..., to type]
export const SEQS = [
  [0, 40, 41, 42, 43, 44, 5],
  [5, 60, 61, 62, 0],
  [0, 80, 81, 82, 4],
  [4, 82, 81, 80, 0],
  [0, 200, 201, 202, 203, 204, 6],
  [6, 204, 203, 202, 201, 200, 0],
  [0, 160, 160, 161, 161, 162, 162, 1],
  [1, 180, 181, 182, 0],
  [0, 120, 121, 122, 123, 2],
  [2, 123, 122, 121, 120, 0],
  [2, 140, 141, 142, 143, 144, 145, 146, 145, 144, 143, 142, 141, 140, 2],
  [2, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 228, 227, 226, 225, 224, 223, 222, 221, 220, 2],
  [2, 240, 241, 242, 243, 3],
  [3, 243, 242, 241, 240, 2],
  [3, 260, 261, 262, 263, 262, 261, 260, 3],
  [0, 20, 21, 22, 22, 23, 23, 24, 24, 25, 25, 24, 24, 23, 22, 21, 0],
  [0, 280, 281, 282, 283, 284, 285, 284, 283, 282, 281, 0],
  [4, 82, 300, 301, 302, 303, 302, 301, 300, 301, 302, 303, 302, 301, 300, 82, 4],
  [4, 320, 321, 322, 323, 324, 325, 324, 323, 322, 321, 322, 323, 324, 325, 324, 323, 322, 321, 320, 82, 4],
  [4, 82, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340,
    82, 4],
  [4, 82, 360, 361, 362, 363, 364, 363, 362, 361, 360, 361, 362, 363, 364, 363, 362, 361, 360, 4],
  [0, 380, 381, 382, 383, 384, 385, 7],
  [7, 385, 384, 383, 382, 381, 380, 0],
];
const N_SEQ = 0x17;
const RAND_FRAME = 0x4000002F;
export const ARROW = -100, WAIT = -99;
// CursorType's Windows cursors: IDC_ARROW, IDC_WAIT, the four size arrows
export const SYSTEM = { '-100': 0x7F00, '-99': 0x7F02, '-98': 0x7F84, '-97': 0x7F85, '-96': 0x7F82, '-95': 0x7F83 };
// the GROUP_CURSORs the exe has, less 1000
export const IMAGES = new Set([[0, 8], [20, 6], [40, 5], [60, 3], [80, 3], [120, 4], [140, 7], [160, 3], [180, 3], [200, 5],
  [220, 10], [240, 4], [260, 4], [280, 6], [300, 4], [320, 6], [340, 6], [360, 5], [380, 6]]
  .flatMap(([b, n]) => Array.from({ length: n }, (_, i) => b + i)));
const N_SAMPLES = 0x14;
const STILL_SHELL = 0x3C;
const STILL_OTHER = 0x12C;
const GESTURE_ACTIONS = { 1: [0x13, 8, 0xD80], 2: [0x11, 9, 0xFC0], 3: [0x12, 6, 0x1200], 4: [0x14, 7, 0x1440] };
const PROP_ACTION = [0x13, 5, 0x1680];
const EV_CURSOR_WIGGLE = 4;
const EV_CLICK_NOTHING = 0x2F;
const EV_CURSOR_STILL = 0x31;
const CURSOR = 'cursor';
const EMPTY = null;                  // g_EmptySprite (as in petbrain)

// XCursor::theirCursor after XCursor::XCursor 0x00434390 + InitCursor 0x00434420.  shl: g_ShlGlobals (null: a
// run without one, taken as active with the mouse in the playpen)
export class XCursor {
  constructor(shl = null) {
    this.shl = shl;
    this.classCursor = ARROW;                           // the window class's: what cursorimage.js shows
    this.frm = SEQS.map((s) => s[0]);
    this.to = SEQS.map((s) => s[s.length - 1]);
    this.stack = [];
    this.read = 0;
    this.f11C = -1;
    this.f120 = -1;
    this.f128 = 0;
    this.f12C = 0;
    this.f130 = -1;
    this.f134 = 1;
    this.f138 = 0;
  }

  // Stack::Compress 0x00468BC0
  compress() {
    if (this.read) { this.stack.splice(0, this.read); this.read = 0; }
  }

  clear() { this.stack = []; this.read = 0; }

  pushSeq(i) { this.compress(); for (const v of SEQS[i].slice(1)) this.stack.push(v); }

  // XCursor::ChangeCursorImage 0x00434D10
  changeCursorImage(t) {
    const shl = this.shl;
    if (shl && shl.f274 !== 5 && (!(shl.f28 ?? 1) || shl.f29)) return;
    if (t === this.f120 || shl?.f2B) return;
    if (!(t in SYSTEM) && !IMAGES.has(t)) return;       // LoadCursorA: NULL
    this.classCursor = t;                               // SetClassLongA
    const r = shl?.r2AC ?? null;
    if (r !== null) {
      const x = shl.f2F8 ?? 0, y = shl.f2FC ?? 0;
      if (!(r[0] <= x && x < r[2] && r[1] <= y && y < r[3])) return;
    }
    this.f120 = t;                                      // SetCursor
  }

  // XCursor::IsCursorStackEmpty 0x00434E80
  isCursorStackEmpty() { return this.stack.length <= this.read; }

  // XCursor::ResetStack 0x00434AD0
  resetStack(t) {
    if (t === 0) {
      this.clear();
      this.f12C = 0;
      this.f130 = -1;
      this.f128 = -1;
    } else {
      this.f12C = 0;
    }
  }

  // XCursor::JumpCutToCursor 0x00434B10
  jumpCutToCursor(t, b = false) {
    this.clear();
    this.f130 = -1;
    this.f12C = 0;
    if (b) this.f120 = -1;
    this.f128 = this.f11C = t;
    this.changeCursorImage(t);
  }

  // XCursor::PushTransitionToNeutral 0x00434540
  pushTransitionToNeutral(t) {
    const cur = this.f128;
    if (cur === -1) {
      this.clear();
      this.f12C = 0;
      this.f130 = -1;
      this.f128 = this.f11C = t;
      this.changeCursorImage(t);
      return;
    }
    if (t === cur) return;
    const { frm, to } = this;
    let path = null;
    for (let i = 0; i < N_SEQ && !path; i++) if (frm[i] === cur && to[i] === t) path = [i];
    for (let a = 0; a < N_SEQ && !path; a++) {
      if (frm[a] !== cur) continue;
      for (let c = 0; c < N_SEQ && !path; c++) if (frm[c] === to[a] && to[c] === t) path = [a, c];
    }
    for (let a = 0; a < N_SEQ && !path; a++) {
      if (frm[a] !== cur) continue;
      for (let b = 0; b < N_SEQ && !path; b++) {
        if (frm[b] !== to[a]) continue;
        for (let c = 0; c < N_SEQ && !path; c++) if (frm[c] === to[b] && to[c] === t) path = [a, b, c];
      }
    }
    for (const i of path || []) this.pushSeq(i);
    this.f128 = t;
    this.f12C = 0;
    this.f138 = this.f134;
  }

  // XCursor::PushStoredAction 0x00434980
  pushStoredAction(seq, n) {
    this.compress();
    this.pushTransitionToNeutral(this.frm[seq]);
    this.f130 = this.stack.length;
    this.pushSeq(seq);
    this.f12C = n;
    this.f128 = this.to[seq];
    this.f138 = this.f134;
  }

  // XCursor::Update 0x00434BB0
  update() {
    if (this.stack.length <= this.read) {
      this.f12C -= 1;
      if (this.f12C > 0 && this.f130 >= 0) this.read = this.f130;
    } else {
      this.f138 += 1;
      if (this.f138 >= this.f134) {
        const v = this.stack[this.read];
        if (v === RAND_FRAME) throw new Error('XCursor: Stack::ResolveRand (no sequence has a random frame)');
        this.read += 1;
        this.f11C = v;
        this.changeCursorImage(v);
        this.f138 = 0;
      }
    }
    if (this.f12C < 0) this.f12C = 0;
  }
}

// g_CursorSprite's own fields after InitCursorSprite 0x005334D0, and the XCursor
export class CursorSprite {
  constructor(shl = null) {
    this.xc = new XCursor(shl);
    this.vars = {};                                     // s3BA4: the draw rect log (AlpoSprite::RunAlways)
    this.xc.resetStack(0);
    this.xc.f120 = 0;                      // (the ctor runs before the mouse is read: +0x2F8 = +0x2FC = 0, in the playpen)
    this.xc.pushTransitionToNeutral(0);
    this.f3C68 = 0;
    this.samples = new Array(N_SAMPLES).fill(0);
    this.f3CBC = 0;
    this.f3CC0 = 0;
    this.f3CC4 = 0;
    this.f3CC8 = -1;
    this.f3CCC = null;
    this.f3CD0 = 0;
    this.clearHistory();
  }

  // CursorSprite::ClearCursorWigglingHistory 0x00533D40 (vslot 0x2E8)
  clearHistory() { this.samples = new Array(N_SAMPLES).fill(0); }
}

// g_CursorSprite->PlayFoleySound(kind, -1) 0x00522EC0 (vslot 0x2AC): GetAdjValue(7) of the cursor is in no
// flavor group, so the default group's sound (a draw only for kind 0x11), from Sounds_Global
export function cursorFoley(run, kind) {
  run.event(null, 'cursorFoley', kind);
  playFoleySound(run, { id: CURSOR, vars: { adj: [0, 0, 0, 0, 0, 0, 0, 0] } }, kind, -1);
}

// the session's (or the lone run's) cursor sprite, made at first use (InitCursorSprite)
export function getCursor(run) {
  const owner = run.session || run;
  if (!owner.cursorSpriteState) owner.cursorSpriteState = new CursorSprite(shlOf(run));
  else if (!owner.cursorSpriteState.xc.shl) owner.cursorSpriteState.xc.shl = shlOf(run);
  return owner.cursorSpriteState;
}

export const xcursor = (run) => getCursor(run).xc;

function shlOf(run) {
  if (run.shl) return run.shl;
  for (const b of Object.values(run.beh || {})) if (b && b.brain) return b.brain.shl;
  return null;
}

// The end of PetModule::DoDrawFrame (0x0056F4CB): g_ShlGlobals+0x2C4 (a closet has loaded its shelf under the
// hourglass) -> 0, JumpCutToCursor(0, 0)
export function cursorReload(run) {
  const shl = run.closet ? run.closet.shl() : shlOf(run);
  if (!g(shl, 'f2C4')) return;
  shl.f2C4 = 0;
  xcursor(run).jumpCutToCursor(0, false);
}

const g = (shl, k) => (shl ? (shl[k] ?? 0) : 0);

// +0x2DA or +0x2D0: a mouse button down this frame (a scene run without a session: its own)
const buttons = (run, shl) => (shl ? g(shl, 'b2DA') || g(shl, 'b2D0') : run.button || run.rhist?.[0]);

const pushAll = (run, e, sp1, sp2) => pushEventToAllPetz(run, e, sp1, sp2, null);

// PORT: puts CURSOR into a list Host::GetHostList made of the area (spritesearch.js leaves it out) at its place
export function intoList(run, lst) {
  const after = run.area.slice(runUpdateSlot(run)), i = lst.findIndex((q) => after.includes(q));
  lst.splice(i < 0 ? lst.length : i, 0, CURSOR);
}

// GetSpeed (vslot 0x280) of g_CursorSprite: AlpoSprite's 0x00520CC0, the double +0x3BD8, 0.0 from the ctor. Written by
// StateMetascript's cue 6 alone (0x004A0775; petbrain.js metascriptPushCue)
export const getSpeed = (run) => getCursor(run).vars.s3BD8 ?? 0.0;

// SetSpeed (vslot 0x284) 0x00520CD0 and SetAngle (0x28C) 0x00520CF0 on g_CursorSprite
export function setSpeed(run, v) { getCursor(run).vars.s3BD8 = v; }
export function setAngle(run, a) { getCursor(run).vars.s3BE0 = a; }

// PORT: the cursor's index in the area's list, of which it is a member in the original (Area::RealGoToArea
// 0x005280FA): after the last of the sprites that were before it at the last FixZOrder (`beforeCursor`, kept by
// SceneRun.fixZOrder; what came since is appended).  No sort yet: by its key
export function runUpdateSlot(run) {
  if (run.session || run.beforeCursor) return run.cursorSlot();
  const cy = run.cursorPoint()[1];
  let pos = 0;
  run.area.forEach((p, i) => { if (p.rect[3] + (p.z ?? 0) <= cy) pos = i + 1; });
  return pos;
}

// CursorSprite::RunUpdate 0x00533570
export function runUpdate(run) {
  const c = getCursor(run);
  const xc = c.xc;
  const shl = shlOf(run);
  if (g(shl, 'b2EE') && !g(shl, 'b2D0')) {
    if (g(shl, 'f49C') === 0) {
      const snd = g(shl, 'f278') ? [2, 3, 4][crand(run.rng, 3)] : [3, 4][crand(run.rng, 2)];
      run.event(null, 'cursor.playSoundIndex', snd, 0, 100, 0, 0);
      xc.resetStack(0);
      xc.pushStoredAction(0xF, 1);
      xc.pushTransitionToNeutral(0);
      pushAll(run, EV_CLICK_NOTHING, EMPTY, CURSOR);
    }
  } else if (!buttons(run, shl)) {
    xc.pushTransitionToNeutral(0);
  }
  if (shl) shl.f49C = Math.max(g(shl, 'f49C') - 1, 0);
  handleCursorWiggling(run);
}

function areaPets(run) {
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.PetzMatch(), 0, run);
  return lst;
}

const brainOfSp = (sp) => (sp && sp.pet && sp.pet.brain) || null;

// CursorSprite::HandleCursorWiggling 0x00533800 (vslot 0x2E4)
export function handleCursorWiggling(run) {
  const c = getCursor(run);
  const xc = c.xc;
  if (c.f3CC8 !== -1 && xc.isCursorStackEmpty()) {
    c.f3CC8 = -1;
    c.f3CCC = null;
  }
  if (c.f3C68 >= N_SAMPLES) {
    const s = c.samples;
    let run_ = 0, changes = 0;
    c.f3CD0 = 1;
    for (let i = 0; i < N_SAMPLES - 1; i++) {
      if (s[i] !== s[i + 1]) {
        if (run_ < 4) changes += 1;
        run_ = 0;
        c.f3CD0 = 0;
      } else {
        run_ += 1;
      }
    }
    if (changes >= 10) {
      const pets = areaPets(run);
      let petting = false;
      for (const q of pets) {
        const b = brainOfSp(q);
        if (b && b.amIPetting()) petting = true;
      }
      const grab = run.vars.sUserGrab ?? null;
      let event = !petting;
      if (pets.length && !petting) {
        const b = brainOfSp(pets[0]);
        const trainable = !!b && b.isThisATrainableTreat(grab);
        if (c.f3CC8 === -1 && trainable) {
          event = false;
          xc.resetStack(1);
          c.f3CCC = b.findBouncyBallishPropNearSprite(grab);
          let act;
          if (c.f3CCC != null) {
            c.f3CC8 = 0;
            act = PROP_ACTION;
          } else {
            c.f3CC8 = b.getCurrentGesture();
            act = GESTURE_ACTIONS[c.f3CC8];
          }
          if (act) {
            xc.pushStoredAction(act[0], 1);
            run.event(null, 'cursor.sound', act[1]);
            run.event(null, 'banner', act[2]);
            globalEvent(run, act[2] / 0x240);
          }
        }
      }
      if (event) {
        const sp1 = grab != null ? grab : CURSOR;
        if (grab != null && grab.mouse) grab.mouseObj.bio[1].setVal(100);   // its fear
        pushAll(run, EV_CURSOR_WIGGLE, sp1, CURSOR);
      }
      c.f3C68 = 0;
      c.clearHistory();
    } else {
      c.samples = s.slice(5).concat([0, 0, 0, 0, 0]);
      c.f3C68 = 15;
    }
  }
  const [x, y] = run.cursorPoint();
  if (x !== c.f3CBC || y !== c.f3CC0) {
    c.f3CC4 = 0;
  } else {
    c.f3CC4 += 1;
    const shl = shlOf(run);
    const m = 14 * (g(shl, 'f274') && g(shl, 'f30') ? STILL_SHELL : STILL_OTHER);
    if (c.f3CC4 >= m && c.f3CC4 % m === 0) pushAll(run, EV_CURSOR_STILL, EMPTY, CURSOR);
  }
  let v;
  if (x < c.f3CBC) v = y < c.f3CC0 ? 1 : 3;
  else v = y < c.f3CC0 ? 2 : 4;
  c.samples[c.f3C68] = v;
  c.f3CBC = x;
  c.f3CC0 = y;
  c.f3C68 += 1;
  run.vars.cursorWiggles = c.f3CC4;
}

// PORT (the freed-sprite walk): +0x3CCC emptied when its sprite is freed
export function spriteFreed(run, sp) {
  const c = getCursor(run);
  if (c.f3CCC === sp) c.f3CCC = null;
}
