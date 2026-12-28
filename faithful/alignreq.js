// ScriptSprite align and throw requests: The rect side of the SCP verbs alignBallToPtSetup /
// alignBallToPtGo / alignBallToPtStop / alignFudgeBallToPtSetup and throwMe, which scriptvm.js
// only records as events.
//
// x87 with control word 0x027F (53-bit precision, as fudger.js): + - * / are JS doubles, a
// `fst` / `fstp dword` is f32() (Math.fround).
//
// The ScriptSprite fields (VM attribute -> offset). scriptvm.js already has:
//   alignPending  [0x2D60]  alignScripts 0x03 (a different mechanism: MoveFrameRect on the next frame)
//   alignRequest  [0x2DC4]  byte: ProcessAlignRequest runs at every frame end while set
//   alignSetup    [0x2DC5]  byte: set by alignBallToPtSetup 0x04 / alignFudgeBallToPtSetup 0x07,
//                           cleared by alignBallToPtGo 0x05
//   alignArgs     [0x2DC8]  ball (>= 0), -11 rect centre, -12 fudgers only (0x07), else (0, 0)
//                 [0x2DCC] / [0x2DD0]  target x / y (screen)
//   swing         [0x3364]  the swing sprite (a throw unlinks it)
// this module adds (ensureFields):
//   alignStep     [0x2DD4] / [0x2DD8]  float32 dx / n, dy / n
//   alignAcc      [0x2DDC] / [0x2DE0]  float32 accumulators
//   alignI        [0x2DE4]  frames done
//   alignN        [0x2DE8]  frames of the request
//   heft          [0x3038]  ScriptSprite::SetHeft 0x0045D490 (vslot 0xD4): ctor 6, pets 8
//                           (InitPetSprite 0x0054D31A), mice 3 (InitMouseSprite): the throw decel
// and uses vm.env.envSaved for [0x32EC] (the clone pointer: non-zero while a dry run is going on).
//
// Where the exe calls them (ScriptSprite::PopScript 0x0045D830, frame end):
//   0x00460330  after MoveFrameRectBall / MoveFrameRect on the local rect [esp+0x50]:
//               if [0x2DC4]: ProcessAlignRequest(&rect)        -> processAlignRequest(vm, rect)
//   0x00460346  then the offset fudgers YTrans / XTrans (fudger.js moveRectOffsets),
//               DoLocationClipping (unless [0x32EC]), cues, SetDrawRect(rect), alignScripts push
//   0x0046042F  if the "align go" local: InitializeAlignRequest(&rect) -> initializeAlignRequest(vm, fudgers)
//   0x00460443  if the throwMe local:    InitializeThrowRequest(&rect) -> initializeThrowRequest(vm, fudgers, mouse)
//   (both rect arguments are unused by the callees.)
import * as FG from './fudger.js';
import { VERBS } from './scriptvm.js';

const { tdiv, ftol } = FG;

export const VB = 0x40000000;
export const ACTION_DONE = 0x40000001;
export const ACTION_START = 0x40000002;
export const ALIGN_STOP = 0x40000006;      // alignBallToPtStop: a no-op verb, only a terminator for the count
export const RAND = 0x4000002F;
export const FUDGE_ONLY = -12;             // [0x2DC8] after alignFudgeBallToPtSetup 0x0045F801
export const RECT_CENTRE = -11;            // [0x2DC8] = -11: the draw rect's centre is the aligned point
export const HEFT_SCRIPT = 6, HEFT_PET = 8, HEFT_MOUSE = 3;
export const THROW_K1 = 0.4;               // k_d0_4 0x00599728
export const THROW_K2 = 0.1;               // k_d0_1 0x00599720
export const THROW_MAX = 125;
export const THROW_Y_DRIFT = 20;           // YTrans SetDriftTarget(0x14) 0x0045C231

export const NARGS = VERBS.map((v) => v[0]);   // theVerbInfo 0x0061E630 (stride 0x30) nargs

// fst / fstp dword: round a double to float32 (nearest even)
export const f32 = (x) => Math.fround(x);

// The ScriptSprite fields scriptvm.js does not have yet (see the header). The ctor 0x004566F0
// does not initialise [0x2DD4..0x2DE8] (InitializeAlignRequest writes them before
// ProcessAlignRequest can read them); [0x3038] = 6 there.
export function ensureFields(vm, heft = null) {
  if (!('alignStep' in vm)) vm.alignStep = [0.0, 0.0];   // [0x2DD4] / [0x2DD8] float32
  if (!('alignAcc' in vm)) vm.alignAcc = [0.0, 0.0];     // [0x2DDC] / [0x2DE0] float32
  if (!('alignI' in vm)) vm.alignI = 0;                  // [0x2DE4]
  if (!('alignN' in vm)) vm.alignN = 0;                  // [0x2DE8]
  if (heft !== null) vm.heft = heft;                     // [0x3038] SetHeft
  else if (!('heft' in vm)) vm.heft = HEFT_SCRIPT;
  if (!('alignDryEvents' in vm)) vm.alignDryEvents = []; // PORT: the events the last dry run raised (dropped)
}

// ------------------------------------------------------------------------------- frame counts

// The look-ahead loop shared by InitializeAlignRequest (0x0045C32B..0x0045C3E6) and
// InitializeThrowRequest (0x0045C05D..0x0045C0FE): push the current stack's cursor
// (saves[++sdepth] = cursor), then do { v = next element (a rand2 token is resolved: rand() draws,
// in order); stop on `stops`; v < 0x40000000 (signed) -> a frame, n++; else Stack::Skip(nargs)
// (a rand2 argument is 3 longs, no draw) } while count > cursor; pop the cursor. The first element
// is read even when the stack is empty (do-while; the stale word).
function countFrames(vm, stops) {
  const st = vm.cur;
  st.pushCursor();
  let n = 0;
  for (;;) {
    const v = st.read(vm.rng);
    if (stops.includes(v)) break;
    if ((v | 0) < VB) n += 1;
    else {
      const na = NARGS[v - VB];
      // PORT: a verb past theVerbInfo reads garbage nargs in the exe; an error here
      if (na === undefined) throw new RangeError(`countFrames: no verb 0x${(v >>> 0).toString(16)}`);
      st.skip(na);
    }
    if (!(st.count > st.cursor)) break;
  }
  st.popCursor();
  return n;
}

// InitializeAlignRequest's n 0x0045C32B: the frames from the cursor (the frame that ended this
// PopScript is already read) to the next alignBallToPtStop / actionDone / actionStart or the end of
// the current stack.
export const countAlignFrames = (vm) => countFrames(vm, [ALIGN_STOP, ACTION_DONE, ACTION_START]);

// InitializeThrowRequest's n 0x0045C05D: the frames to the next actionDone (only) or the end of the
// stack, minus one (0x0045C0F4).
export const countThrowFrames = (vm) => countFrames(vm, [ACTION_DONE]) - 1;

// ------------------------------------------------------------------------------- ProcessAlignRequest

// ScriptSprite::ProcessAlignRequest 0x0045C270(XTRect *rect), called at frame end 0x00460341 while
// [0x2DC4]: a0 = ftol(acc) (x then y, before the add); acc += step (the float32 sum is stored, the
// unrounded double stays on the x87 stack); d = ftol(sum - a0) (y first, then x); rect left / right
// += dx, top / bottom += dy; ++i >= n -> [0x2DC4] = 0. The ftol of the float32 sum makes the total
// ftol(n * step) - a float32 step that rounds down loses a pixel (faithful). Returns [dx, dy].
export function processAlignRequest(vm, rect) {
  ensureFields(vm);
  const a0x = ftol(vm.alignAcc[0]);
  const a0y = ftol(vm.alignAcc[1]);
  const sx = vm.alignStep[0] + vm.alignAcc[0];
  vm.alignAcc[0] = f32(sx);
  const sy = vm.alignStep[1] + vm.alignAcc[1];
  vm.alignAcc[1] = f32(sy);
  const dy = ftol(sy - a0y);
  const dx = ftol(sx - a0x);
  rect[0] = (rect[0] + dx) | 0;
  rect[1] = (rect[1] + dy) | 0;
  rect[2] = (rect[2] + dx) | 0;
  rect[3] = (rect[3] + dy) | 0;
  vm.alignI = (vm.alignI + 1) | 0;
  if (vm.alignI >= vm.alignN) vm.alignRequest = 0;
  return [dx, dy];
}

// ------------------------------------------------------------------------------- Clone / RestoreFromClone

// VM attributes that are NOT part of the clone: objects the clone shares (the Stack objects:
// CloneCopy copies only the 6 + 5 stack pointers [0x3400..0x342C] and [0x3418]), state outside
// ScriptSprite+0x1CC..0x3070 / the BallStates / the smart pointers (PetSprite [0x3E1C], [0x33F4]
// ScriptRand table, [0x33FC] last-script vector), the game around the sprite, and this module's own
// bookkeeping.
export const NOT_CLONED = new Set([
  'stacks', 'layers', 'cur', 'events', 'rng', 'env', 'fd', 'sprite', 'actions', 'pool', 'matrix',
  'scriptRand', 'lastScript', 'lastTick', 'alignDryEvents', 'ev', 'popScript',
  '_alignreq', '_glueDummy']);
// The smart pointers [0x3300..0x3384] (swing / target / tracked): CloneCopy copies the pointers, so
// the clone holds (and RestoreFromClone puts back) the same sprite, never a copy of it.
const BY_REF = new Set(['tracked', 'target', 'swing']);

const isPlain = (v) => v !== null && typeof v === 'object' &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

// copy.deepcopy: everything inside is
// copied, objects of any class included (same prototype, own properties), with a memo so shared
// references stay shared within one value; functions and primitives are kept
function deepCopy(v, memo = new Map()) {
  if (v === null || typeof v !== 'object') return v;
  if (memo.has(v)) return memo.get(v);
  let o;
  if (Array.isArray(v)) {
    o = [];
    memo.set(v, o);
    for (const x of v) o.push(deepCopy(x, memo));
  } else if (ArrayBuffer.isView(v)) {
    o = v.slice();
    memo.set(v, o);
  } else if (v instanceof Map) {
    o = new Map();
    memo.set(v, o);
    for (const [k, x] of v) o.set(k, deepCopy(x, memo));
  } else if (v instanceof Set) {
    o = new Set();
    memo.set(v, o);
    for (const x of v) o.add(deepCopy(x, memo));
  } else {
    o = Object.create(Object.getPrototypeOf(v));
    memo.set(v, o);
    for (const k of Object.keys(v)) o[k] = deepCopy(v[k], memo);
  }
  return o;
}

const isListLike = (v) => Array.isArray(v) || ArrayBuffer.isView(v);
const isDictLike = (v) => isPlain(v) || v instanceof Map;

// ScriptSprite::Clone(true) 0x004570F0: a new ScriptSprite (ctor(1), [0x134] = 1 "is a clone",
// [0x135] = the bool) + CloneCopy 0x00457180: XSprite::CloneCopy 0x00468280 (the draw rect +0x140
// and the XSprite fields), the 0xBA9 dwords +0x1CC..+0x3070 (XSound, the 59 fudgers +0x1E0, every
// VM field below 0x3070), XBallz [0x3080], the BallStates [0x3084] / [0x31B8] (operator=), the smart
// pointers [0x3300..0x3384] (swing / target / tracked), the stack pointers; for a clone with
// [0x135]: the SOURCE's current stack pushes its cursor.
// The stacks themselves are shared: whatever the dry run pushes / compresses / swaps inside them
// stays (only the current stack's cursor comes back), and the 5 layer stacks are not rewound at all
// (BUG, faithful: a dry run advances the layered animations by n frames). [ORIG-BUG OB-06]
export class Clone {
  constructor(vm, fudgers = null) {
    this.attrs = new Map();
    for (const k of Object.keys(vm)) {
      const v = vm[k];
      if (NOT_CLONED.has(k) || (fudgers !== null && v === fudgers)) continue;
      this.attrs.set(k, (isListLike(v) || isDictLike(v)) && !BY_REF.has(k) ? deepCopy(v) : v);
    }
    this.stacks = [...vm.stacks];            // [0x3400 + 4i]
    this.layers = [...vm.layers];            // [0x341C + 4L]
    this.cur = vm.cur;                       // [0x3418]
    this.fudgers = fudgers !== null ? fudgers.map((f) => ({ ...f })) : null;
    const sp = vm.sprite;
    this.rect = sp !== null && sp !== undefined ? [...sp.getDrawRect()] : null;   // XSprite +0x140
    vm.cur.pushCursor();                     // 0x00457450 (Clone with [0x135] = 1)
  }
}

// ScriptSprite::RestoreFromClone 0x00457170 -> CloneCopy(this <- clone) with this[0x134] = 0:
// everything Clone saved comes back (arrays / objects in place, so references stay valid), then
// because the clone's [0x135] is set (0x004574AC): the current stack pops its cursor.
export function restoreFromClone(vm, clone, fudgers = null) {
  for (const [k, v] of clone.attrs) {
    const cur = vm[k];
    if (BY_REF.has(k)) {
      vm[k] = v;
    } else if (Array.isArray(cur) && Array.isArray(v)) {
      cur.length = 0;
      for (const x of v) cur.push(x);
    } else if (ArrayBuffer.isView(cur) && ArrayBuffer.isView(v) && cur.length === v.length) {
      cur.set(v);
    } else if (cur instanceof Map && v instanceof Map) {
      cur.clear();
      for (const [a, b] of v) cur.set(a, b);
    } else if (isPlain(cur) && isPlain(v)) {
      for (const a of Object.keys(cur)) delete cur[a];
      Object.assign(cur, v);
    } else {
      vm[k] = v;
    }
  }
  vm.stacks.length = 0;
  for (const s of clone.stacks) vm.stacks.push(s);
  vm.layers.length = 0;
  for (const s of clone.layers) vm.layers.push(s);
  vm.cur = clone.cur;
  if (fudgers !== null && clone.fudgers !== null) {
    const n = Math.min(fudgers.length, clone.fudgers.length);
    for (let i = 0; i < n; i++) {
      const f = fudgers[i];
      for (const a of Object.keys(f)) delete f[a];
      Object.assign(f, clone.fudgers[i]);
    }
  }
  const sp = vm.sprite;
  if (sp !== null && sp !== undefined && clone.rect !== null) putDrawRect(sp, clone.rect);
  vm.cur.popCursor();                        // 0x004574BC
}

// XSprite::CloneCopy's +0x140 copy (no SetDrawRect side effects)
function putDrawRect(sp, r) {
  if (typeof sp.restoreDrawRect === 'function') sp.restoreDrawRect([...r]);
  else if ('s' in sp) sp.s.rect = [...r];    // petsprite.js PetSprite
  else sp.drawRect = [...r];
}

// XBallz::GetBallOffset 0x0042A880(&pt, BallState, rect, ball): GetCartesianCoordinates of the next
// BallState [0x31B8]; pt = ball.xy - bbox.min + rect.left/top (s16 reads; the ball index is not
// checked).
export function ballOffset(vm, rect, ball) {
  const fx = vm.fd.xb.getCartesian(vm.nbs);
  return [(fx.balls[ball][0] - fx.bbox[0] + rect[0]) | 0, (fx.balls[ball][1] - fx.bbox[1] + rect[1]) | 0];
}

// ------------------------------------------------------------------------------- InitializeAlignRequest

// ScriptSprite::InitializeAlignRequest 0x0045C320, at frame end 0x00460436 when the frame just ended
// had alignBallToPtGo after a Setup. Returns n.
//   n = countAlignFrames (rand() for rand2 frames)                       0x0045C32B
//   n <= 0: nothing else                                                 0x0045C3E6
//   AlignOverStepsGo(n) on all 59 fudgers (only the armed ones act)      0x0045C3F7
//   [0x2DC8] == -12 (alignFudgeBallToPtSetup): done                      0x0045C408
//   [0x32EC] == 0 -> [0x32EC] = Clone(true) (vslot 0x7C)                 0x0045C415
//   the dry run: ScriptSprite::PopScript (direct call, not PetSprite's) n times: the sprite plays
//     the next n frames for real (rect moved, SetDrawRect, rand() draws, fudger verbs ...);
//     [0x32EC] != 0 skips DoLocationClipping, the cues, soundPlay, removeDownloadedScripts
//   rect = GetDrawRect (vslot 0x28, +0x140 after the dry run); pt =      0x0045C43E
//     ball >= 0: XBallz::GetBallOffset(next BallState, rect, ball)
//     -11: ((left + right) / 2, (top + bottom) / 2) (C division)
//     else (0, 0)
//   [0x32EC] != 0: RestoreFromClone (vslot 0x80), delete it (vslot 0), [0x32EC] = 0
//   dx = [0x2DCC] - pt.x, dy = [0x2DD0] - pt.y; [0x2DC4] = 1; acc = 0, i = 0, [0x2DE8] = n;
//   step = float32(dx / n), float32(dy / n)                              0x0045C4E1
// A nested request inside the dry run finds [0x32EC] set, uses the outer clone, restores from it
// and deletes it; the outer one then restores nothing (faithful). [ORIG-BUG OB-07]
// PORT: the events the VM raises during the dry run are dropped from vm.events (kept in
// vm.alignDryEvents): what they would change in the exe is restored by the clone, except effects
// on other sprites (doneTalking, the other pet's dialog...).
// PORT: no sprite attached (vm.sprite null, the port's first-placement stand-in): rect (0,0,0,0).
export function initializeAlignRequest(vm, fudgers = null, getBallOffset = ballOffset) {
  ensureFields(vm);
  const n = countAlignFrames(vm);
  if (n <= 0) return n;
  if (fudgers !== null) for (const f of fudgers) f.alignOverStepsGo(n);
  if (vm.alignArgs[0] === FUDGE_ONLY) return n;
  const env = vm.env;
  if (!env.envSaved) env.envSaved = new Clone(vm, fudgers);
  const mark = vm.events.length;
  for (let k = 0; k < n; k++) vm.popScript();
  const sp = vm.sprite;
  const rect = sp !== null && sp !== undefined ? [...sp.getDrawRect()] : [0, 0, 0, 0];
  const ball = vm.alignArgs[0];
  let pt;
  if (ball >= 0) pt = getBallOffset(vm, rect, ball);
  else if (ball === RECT_CENTRE) pt = [tdiv((rect[0] + rect[2]) | 0, 2), tdiv((rect[1] + rect[3]) | 0, 2)];
  else pt = [0, 0];
  if (env.envSaved) {
    restoreFromClone(vm, env.envSaved, fudgers);
    env.envSaved = 0;
  }
  vm.alignDryEvents = vm.events.slice(mark);
  vm.events.length = mark;
  const dx = (vm.alignArgs[1] - pt[0]) | 0;
  const dy = (vm.alignArgs[2] - pt[1]) | 0;
  vm.alignRequest = 1;
  vm.alignAcc = [0.0, 0.0];
  vm.alignI = 0;
  vm.alignN = n;
  vm.alignStep = [f32(dx / n), f32(dy / n)];
  return n;
}

// ------------------------------------------------------------------------------- InitializeThrowRequest

// InitializeThrowRequest 0x0045C154..0x0045C21C. mouse = the cursor history g_ShlGlobals+0x2F8
// (this frame), +0x300 (last frame), +0x308 (the one before), each [x, y], shifted by
// PetzApp::PrepareDrawFrame 0x00472BC0 (10 entries up to +0x340; +0x2F8 = GetCursorPos - client
// origin - g_ShlGlobals+0x2BC/+0x2C0).
// v = ftol((p0 - p1) * 0.4) + ftol((p1 - p2) * 0.1), clamped to [-125, 125].
export function throwVelocity(mouse) {
  const [[x0, y0], [x1, y1], [x2, y2]] = mouse;
  let vx = (ftol(((x0 - x1) | 0) * THROW_K1) + ftol(((x1 - x2) | 0) * THROW_K2)) | 0;
  let vy = (ftol(((y0 - y1) | 0) * THROW_K1) + ftol(((y1 - y2) | 0) * THROW_K2)) | 0;
  vx = Math.max(-THROW_MAX, Math.min(THROW_MAX, vx));
  vy = Math.max(-THROW_MAX, Math.min(THROW_MAX, vy));
  return [vx, vy];
}

// ScriptSprite::InitializeThrowRequest 0x0045C030, at frame end 0x0046044A after a throwMe.
//   [0x3364] (swing sprite) -> unlinked, null                            0x0045C03A
//   n = countThrowFrames (frames to actionDone, minus 1)                 0x0045C05D
//   n < 1: Reset tilt (0x350) then roll (0x298); return (no offsets!)    0x0045C106
//   tilt SetupAlign(0), roll SetupAlign(0), tilt / roll AlignOverStepsGo(n)
//   [vx, vy] = throwVelocity(mouse)
//   XTrans 0xA80 SetDriftTarget(0), YTrans 0xB38 SetDriftTarget(20),
//   XTrans DecayToTarget(0, vx, [0x3038]), YTrans DecayToTarget(0, vy, [0x3038])
// The offsets act at every frame end (fudger.js moveRectOffsets). Returns [n, [vx, vy] | null].
export function initializeThrowRequest(vm, fudgers, mouse, heft = null) {
  ensureFields(vm);
  if (heft === null) heft = vm.heft;
  if (vm.swing !== undefined && vm.swing !== null) vm.swing = null;
  const n = countThrowFrames(vm);
  const F = fudgers;
  if (n < 1) {
    if (F !== null) {
      F[FG.F_TILT].reset();
      F[FG.F_ROLL].reset();
    }
    return [n, null];
  }
  if (F !== null) {
    F[FG.F_TILT].setupAlign(0);
    F[FG.F_ROLL].setupAlign(0);
    F[FG.F_TILT].alignOverStepsGo(n);
    F[FG.F_ROLL].alignOverStepsGo(n);
  }
  const [vx, vy] = throwVelocity(mouse);
  if (F !== null) {
    F[FG.F_XTRANS].setDriftTarget(0);
    F[FG.F_YTRANS].setDriftTarget(THROW_Y_DRIFT);
    F[FG.F_XTRANS].decayToTarget(0, vx, heft);
    F[FG.F_YTRANS].decayToTarget(0, vy, heft);
  }
  return [n, [vx, vy]];
}

// The fudger half of alignFudgeBallToPtSetup 0x0045F801(f, t) (the VM already sets [0x2DC8] = -12,
// [0x2DC5] = 1): UpdateRequestedFudgerList(f), SetupAlign(t) on each listed fudger, inline in the
// verb (before this frame's InitializeAlignRequest).
export function alignFudgeSetup(vm, fudgers, ftype, t) {
  for (const i of FG.updateRequestedFudgerList(ftype)) fudgers[i].setupAlign(t);
}

// ------------------------------------------------------------------------------- runtime patch

// Patch a scriptvm.js ScriptSprite INSTANCE so its frame end does the requests (for self-tests
// and experiments; the real wiring goes into popScript):
//   - vm.popScript is wrapped to keep, per (nested) call, the local rect PopScript took from
//     sprite.getDrawRect() (that array is what MoveFrameRect*, DoLocationClipping and SetDrawRect get);
//   - vm.ev: 'processAlignRequest' -> processAlignRequest(vm, that rect) (the VM raises it at
//     0x00460330, after the MoveFrameRect step, before clipping / SetDrawRect);
//     'initializeAlignRequest' -> initializeAlignRequest(vm, fudgers);
//     'initializeThrowRequest' -> initializeThrowRequest(vm, fudgers, mouse());
//     'alignFudgeBallToPtSetup' -> alignFudgeSetup when fudgers are given.
// mouse: a function returning the 3-entry cursor history (default: no motion).
export function install(vm, fudgers = null, mouse = null, heft = null) {
  ensureFields(vm, heft);
  if (vm._alignreq !== undefined && vm._alignreq !== null) return vm._alignreq;
  const state = { rects: [], log: [] };
  vm._alignreq = state;
  const origPop = vm.popScript.bind(vm);
  const origEv = vm.ev.bind(vm);

  const wrapSprite = (sp) => {
    if (sp === null || sp === undefined || sp._alignreqWrapped) return;
    const g = sp.getDrawRect.bind(sp);
    sp.getDrawRect = () => {
      const r = g();
      if (state.rects.length) state.rects[state.rects.length - 1] = r;
      return r;
    };
    sp._alignreqWrapped = true;
  };

  vm.popScript = () => {
    wrapSprite(vm.sprite);
    state.rects.push(null);
    try {
      return origPop();
    } finally {
      state.rects.pop();
    }
  };

  vm.ev = (...a) => {
    origEv(...a);
    const k = a[0];
    if (k === 'processAlignRequest') {
      const r = state.rects.length ? state.rects[state.rects.length - 1] : null;
      if (r !== null) {
        const d = processAlignRequest(vm, r);
        state.log.push(['process', vm.alignI, vm.alignN, d, [...r]]);
      }
    } else if (k === 'initializeAlignRequest') {
      const n = initializeAlignRequest(vm, fudgers);
      state.log.push(['initialize', n, [...vm.alignArgs], [...vm.alignStep]]);
    } else if (k === 'initializeThrowRequest') {
      const m = mouse !== null ? mouse() : [[0, 0], [0, 0], [0, 0]];
      state.log.push(['throw', ...initializeThrowRequest(vm, fudgers, m)]);
    } else if (k === 'alignFudgeBallToPtSetup' && fudgers !== null) {
      alignFudgeSetup(vm, fudgers, a[1], a[2]);
    }
  };
  return state;
}
