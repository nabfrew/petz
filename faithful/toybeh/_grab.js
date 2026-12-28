// The cursor picking a toy up and letting it go: AlpoSprite::RunClicks 0x00521210, SetGrabbing
// 0x00522860, RunUpdateGrabbed 0x00521910, SetHoldPoint 0x00522440, the RunClicksGrabbed /
// RunClicksDropped defaults.
import { toyEvent } from '../banner.js';
import { CURSOR, M_ALL, F_OPEN, Match, getHostList, areaHost, isPet } from '../spritesearch.js';
import { areaAdjXRegion } from '../xregion.js';
import { grabRect } from '../toyphys.js';
import { cdiv, getDrawPoint, setUserStop } from '../scenebeh/_engine.js';
import { clipToPlaypen } from './_foley.js';
import { holdPoint } from './Flowers.js';
import { Toy } from './_toy.js';
import { hostedSetDirty, moveAlpoToHere, setDirtyRegion } from '../hold.js';
import * as CS from '../caseshelf.js';
import { xcursor } from '../cursorsprite.js';

export const Z_GRABBED = 10000;            // SetGrabbing: +0x3B70 = 0x2710
const K_STILL = 0.5, K_MAX = 200.0, K_DROP = 30.0;   // 0x0059C4E0, 0x0059C4D8, 0x0059C4D0

// -- the mouse (g_ShlGlobals as SceneRun.prepareDrawFrame samples it; petcase.js has the same)
export const buttonDown = (run) => !!run.button;
export const pressFrame = (run) => !!run.button && !run.buttonPrev;
const rightPress = (run) => !!run.rhist[0] && !run.rhist[1];
export const cursorIn = (run, r) => {
  const c = run.cursor;
  return c != null && r[0] <= c[0] && c[0] < r[2] && r[1] <= c[1] && c[1] < r[3];
};
export const userStopped = (run) => run.vars.sUserStop === run.tick;
export { setUserStop };
export const userGrab = (run) => run.vars.sUserGrab ?? null;

// -- the fields
// AlpoSprite::WasClicked 0x00526580: not grabbed, s_UserGrab / s_UserStop empty, a left press and
// the cursor in GetDrawRect -> s_UserStop = this, g_ShlGlobals+0x49C = 10, true
export function wasClicked(run, t) {
  if (getGrabbing(t) !== null || userGrab(run) !== null || userStopped(run)) return false;
  if (!pressFrame(run) || !cursorIn(run, t.rect)) return false;
  setUserStop(run, t);
  set49C(run);
  return true;
}

export const getGrabbing = (t) => t.vars.s3C40 ?? null;                                    // vslot 0x220
export const getGrabbed = (t) => (t.vars.s3C40 ?? null) !== null && (t.vars.f3C50 ?? null) === null;   // 0x1D4
export const getDropped = (t) => (t.vars.s3C40 ?? null) === null && (t.vars.f3C50 ?? null) !== null;   // 0x1D8

// AlpoSprite::SetGrabbing(grabber, who) 0x00522860 (vslot 0x224) on a toy
export function setGrabbing(run, t, grabber, who = null) {
  const v = t.vars;
  if (v.s3C40 === CURSOR && (run.vars.sUserGrab ?? null) !== null) run.vars.sUserGrab = null;
  if (grabber === CURSOR) {
    if (run.vars.sUserGrab !== t) run.vars.sUserGrab = t;
    v.f3BC4 = 0;
    v.f3B74 = t.z;
    t.z = Z_GRABBED;
    t.flag = true;
    v.f3B80 = null;
    v.f3B90 = -1;
    if ((t.zfix ?? null) !== null) {          // the z sort's view of +0x3B80 (a stool's z-fix: toybeh/_sprite_stol.js)
      v.s3B8C = null;
      v.s3B90 = -1;
      t.zfix = t.zmode = null;
    }
  }
  if (grabber == null) t.z = v.f3B74 ?? 0;
  else { v.s3BA2 = false; v.s3C18 = 1; }
  v.s3C40 = grabber;
  v.f3C60 = who;
}

// AlpoSprite::RunClicks 0x00521210 (the Host RunClicks slot of every ToySprite)
export function runClicks(run, beh, t) {
  const v = t.vars;
  v.f3C50 = v.s3C40 ?? null;
  if ((v.f3C60 ?? null) !== null) { v.f3C50 = v.f3C60; v.f3C60 = null; }
  if (v.f3667 === false) return;
  if ((v.s3C40 ?? null) === null && userGrab(run) === null && !userStopped(run)) {
    if (cursorIn(run, hitRect(beh, t))) {
      if (run.inArea(t)) setUserStop(run, t);
      if (rightPress(run)) beh.runClicksClicked(run, t);
    }
    if (cursorIn(run, hitRect(beh, t, grabRect(t))) && pressFrame(run)) {
      setGrabbing(run, t, CURSOR, null);
      grabCursor(run, beh, t);
      // its host not g_CurrentArea (the case's shelf) and adj[4] == -1: Oberon::MoveAlpoToHere 0x0052142B
      if (v.in_case && beh.getAdj(t, 4) === -1) CS.moveAlpoToHere(run.session, run, t);
      else if ((v.host_toy ?? null) !== null && beh.getAdj(t, 4) === -1) takeOut(run, t);   // a toy hosting it
      else if ((v.hostPet ?? null) !== null && beh.getAdj(t, 4) === -1) moveAlpoToHere(run, t);   // out of a pet's mouth (it still counts as holding it)
      set49C(run);
    }
  }
  if (v.s3C40 === CURSOR && !buttonDown(run)) {
    setGrabbing(run, t, null, null);
    xcursor(run).pushTransitionToNeutral(0);                  // 0x00521477
    const [[x0, y0], [x1, y1]] = run.chist;
    beh.setVelocity(t, x0 - x1, y0 - y1);
    const s = v.s3BD8;
    if (s < K_STILL && -K_STILL < s) v.s3BD8 = 0.0;
    if (v.s3BD8 > K_MAX) v.s3BD8 = K_MAX;
    if (v.s3BD8 < K_DROP) dropTest(run, t);
  }
  if (getGrabbed(t) && hostEopen3(run, t)) beh.runClicksGrabbed(run, t, null);
  if (getDropped(t) && hostEopen3(run, t)) beh.runClicksDropped(run, t, null, null);
}

// AlpoSprite::RunClicks's `host +0x10C == 3` tests (0x00521609, 0x00521635): an Area (the
// Crib too: a toy a box deleted in its drop test), a pet's Host, or a toy host with EOpen 3 (Sprite_Bask).
export function hostEopen3(run, t) {
  if (run.inArea(t) || run.crib.includes(t) || (t.vars.hostPet ?? null) !== null) return true;
  const h = t.vars.host_toy;
  return h != null && h.vars.eopen === 3;
}

// XCursor JumpCutToCursor(0, 0) 0x005213CD, PushTransitionToNeutral(GetGrabCurs) 0x005213E3
export function grabCursor(run, beh, t) {
  const xc = xcursor(run);
  xc.jumpCutToCursor(0, false);
  xc.pushTransitionToNeutral(beh.getGrabCurs(t));
}

// g_ShlGlobals+0x49C = 10 (0x00521436), the shl as cursorsprite.js finds it
export function set49C(run) {
  let shl = run.shl ?? null;
  if (shl === null) {
    for (const b of Object.values(run.beh || {})) if (b && b.brain) { shl = b.brain.shl; break; }
  }
  if (shl !== null && shl !== undefined) shl.f49C = 10;
}

// the let-go drop test of AlpoSprite::RunClicks (0x00521523..0x005215EE)
function dropTest(run, t) {
  const lst = [];
  getHostList(areaHost(run), lst, new Match(M_ALL), F_OPEN, run);
  for (let i = lst.length - 1; i >= 0; i--) {
    const sp = lst[i];
    if (sp === t) continue;
    const r = getDropTest(run, sp, t);
    if (r === 1) return;
    if (r === 2) {
      const c = run.case ?? null;
      if (c !== null && sp === c.s && c.shelf) CS.moveAlpoInside(c, run, t, CURSOR);   // the case host's vslot 0x14
      else if (sp.moveInside) sp.moveInside(run, t, CURSOR);                         // the closets (closet.js), the toy hosts ...
      else run.event(t, 'dropTestTBD', sp.id ?? null);
      return;
    }
  }
}

// GetDropTest(dropped) (vslot 0x1A8), AlpoSprite 0x00521A20; the overrides: sp.dropTest
function getDropTest(run, sp, t) {
  const c = run.case ?? null;
  if (c !== null && sp === c.s && c.shelf) return CS.getDropTest(c, run, t);   // Sprite_Case 0x0055D3B0
  if (sp.dropTest) return sp.dropTest(run, t);                                  // Sprite_TClo / CClo 0x00566080
  const r = sp.rect;
  if (!r) return 0;
  const [x, y] = getDrawPoint(t);
  const hit = (r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) || cursorIn(run, r);
  if (!hit || !run.inArea(sp)) return 0;
  if (run.case && sp === run.case.s) return 2;
  return 1;
}

// AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4): SetHoldPoint(the cursor)
export function runUpdateGrabbed(run, beh, t) {
  const [x, y] = run.chist[0];
  setHoldPoint(run, beh, t, x, y);
}

// AlpoSprite::SetHoldPoint(pt) 0x00522440 (vslot 0x40)
export function setHoldPoint(run, beh, t, x, y) {
  const v = t.vars;
  v.moved = true;
  v.s3BB4 = [0, 0, 0, 0];
  const [hx, hy] = holdPoint(run, t), [dx, dy] = getDrawPoint(t);
  const nx = dx - hx + x, ny = dy - hy + y, r = t.rect;
  const mx = nx - cdiv(r[0] + r[2], 2), my = ny - cdiv(r[1] + r[3], 2);
  t.rect = [r[0] + mx, r[1] + my, r[2] + mx, r[3] + my];
  if ((v.hostPet ?? null) !== null) hostedSetDirty(run, t, true);   // held by a pet: SetDirty goes to the pet
  else if ((v.host_toy ?? null) !== null) setDirtyRegion(run, v.host_toy, t, true);   // in a toy (the Dancer's pom-pom)
  clipToPlaypen(run, t);
}

// AlpoSprite::RunClicksGrabbed 0x00521880 (the pet event logged as 'petEventFrom')
function alpoRunClicksGrabbed(run, beh, t) {
  beh.foley(run, t, 0, -1);
  run.event(t, 'petEventFrom', 2, t.vars.s3C40 ?? null);
}

// ToySprite::RunClicksGrabbed(group) 0x00567E00
export function toyRunClicksGrabbed(run, beh, t, group) {
  alpoRunClicksGrabbed(run, beh, t);
  toyEvent(run, t);                          // (0x00567E5F, at the end: nothing here reads it)
  const p = t.player;
  if (t.vars.f3666 === false || !p || beh.getAdj(t, 5) !== -1) return;
  p.reset(true);
  p.pushGroup(group || 'GrabbedA');
  run.updateFilmstripAndRect(t);
}

// AlpoSprite::RunClicksDropped 0x005218B0
export function alpoRunClicksDropped(run, beh, t) {
  const v = t.vars;
  if (v.s3BD8 < K_DROP) {
    beh.foley(run, t, 1, -1);
    run.event(t, 'petEventFrom', 3, v.f3C50 ?? null);
  } else run.event(t, 'petEventFrom', 5, v.f3C50 ?? null);
}

// ToySprite::RunClicksDropped(a, b) 0x00567E80
export function toyRunClicksDropped(run, beh, t, dropped, resting) {
  alpoRunClicksDropped(run, beh, t);
  const p = t.player;
  if (t.vars.f3666 === false || !p || beh.getAdj(t, 5) !== -1) { clipToPlaypen(run, t); return; }
  p.reset(false);
  p.pushGroup(dropped || 'DroppedA');
  p.pushGroup(resting || 'RestingA');
}

// The draw rect (GetDrawRect vslot 0x28) RunClicks tests the cursor against (a ToySprite3D's comes
// from its ballz: RunUpdate -> PopScriptOnHoldPoint 0x00459D60 -> PopScriptLight -> SetDrawRect)
export function hitRect(beh, t, r = t.rect) { return r; }

// Filmstrip::MoveFrameRect(rect, idx, cur) 0x0043FE50 on the draw rect
export function moveFrameRect(t, idx) {
  const s = t.strip, r = t.rect, b0 = s.bounds(t.player.cur), b1 = s.bounds(idx);
  const dx = r[0] - b0[0], dy = r[1] - b0[1];
  return [b1[0] + dx, b1[1] + dy, b1[2] + dx, b1[3] + dy];
}

// g_CursorSprite vslot 0x2E0 CursorSprite::PlayCursorAnimation 0x00533770 (PORT: the sound an event)
export function playCursorAnimation(run, t, seq) {
  if (seq === 0xA) run.event(t, 'cursor.playSoundIndex', 0xA + ((run.rand() >> 2) % 4));
  else if (seq === 0xB || seq === 0xE) run.event(t, 'cursor.playSoundIndex', 0xE + ((run.rand() >> 2) % 4));
  xcursor(run).pushStoredAction(seq, 1);
}

// GetGrabable (vslot 0x218) AlpoSprite 0x00520A30: +0x3667 (toys, pets: ctor 1; PORT: other scene
// sprites 0, as Sprite_Prop's ctor 0x00563BB6 clears it)
export function getGrabable(sp) {
  if (!sp || typeof sp !== 'object') return false;
  const v = sp.vars || {};
  if ('toy' in sp || isPet(sp)) return v.f3667 ?? true;
  return v.f3667 ?? false;
}

// Area::GetAdjRegion(3) of the area (built once per run)
function wallRegion(run) {
  if (!run._wallRegion || run._wallRegion[0] !== run.sc) run._wallRegion = [run.sc, areaAdjXRegion(run.sc, 3)];
  return run._wallRegion[1];
}

// The wall test of Sprite_Cloc::RunClicksDropped 0x00572E20 / Sprite_Pict::RunClicksDropped
// 0x0057C650
export function wallMountTest(run, t, r, grabable = true) {
  const lst = [];
  getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
  for (const q of lst) {
    if (q === t || q === CURSOR || (grabable && !getGrabable(q))) continue;
    const o = q.rect;
    if (o[0] < r[2] && o[1] < r[3] && o[2] > r[0] && o[3] > r[1]) return false;
  }
  if (t.vars.s3BD8 > 1.0) return false;
  if (!run.inArea(t)) return false;                  // PORT: the cast is NULL (a crash in the original)
  const reg = wallRegion(run), b = reg.bound;
  if (!(b[0] <= r[0] && r[0] <= b[2] && b[1] <= r[1] && r[1] <= b[3] && b[0] <= r[2] && r[2] <= b[2] && b[1] <= r[3] && r[3] <= b[3])) return false;
  if (reg.count <= 0) return false;
  const whole = (r[3] - r[1]) * (r[2] - r[0]);
  let acc = 0;
  for (const q of reg.rectList()) {
    const i = r[0] < q[2] && r[1] < q[3] && r[2] > q[0] && r[3] > q[1]
      ? [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])] : [0, 0, 0, 0];
    acc += (i[3] - i[1]) * (i[2] - i[0]);
    if (acc >= whole) return true;
  }
  return false;
}

// The two RunClicksDropped's tail: mounted (physical 0, z -50000, foley 5, MountedA / HangingA) or not
export function wallMountDropped(run, beh, t, r, dropped, resting) {
  const v = t.vars;
  if (wallMountTest(run, t, r)) {
    v.physical = false;
    t.z = -50000;
    t.flag = true;
    beh.foley(run, t, 5, -1);
    toyRunClicksDropped(run, beh, t, 'MountedA', 'HangingA');
  } else {
    v.physical = true;
    t.z = 0;
    toyRunClicksDropped(run, beh, t, dropped, resting);
  }
}

export const speedOf = (q) => (q.vars && q.vars.s3BD8) || 0.0;    // GetSpeed (vslot 0x280) 0x00520CC0
export const angleOf = (q) => (q.vars && q.vars.s3BE0) || 0.0;    // GetAngle (vslot 0x288) 0x00520CE0

// how far the cursor moved this frame: sqrt((+0x300 - +0x2F8)^2 + (+0x304 - +0x2FC)^2)
export function distance(run) {
  const [[x0, y0], [x1, y1]] = run.chist;
  const dx = x1 - x0, dy = y1 - y0;
  return Math.sqrt(dy * dy + dx * dx);
}

// A ToySprite whose AlpoSprite::RunClicks runs (the cursor can pick it up).
// The AlpoSprite / ToySprite click slots (installed on Toy below: every ToySprite has them).
export class GrabToy extends Toy {
  click(run, t) { runClicks(run, this, t); }                     // Host RunClicks 0x00521210
  runUpdateGrabbed(run, t) { runUpdateGrabbed(run, this, t); }   // vslot 0x1A4 0x00521910
  runClicksClicked(run, t) {}                                    // vslot 0x198 0x00521870: empty
  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, group); }        // 0x19C 0x00567E00
  runClicksDropped(run, t, dropped, resting) { toyRunClicksDropped(run, this, t, dropped, resting); }   // 0x1A0 0x00567E80
}

// Oberon::MoveAlpoToHere(q, -1) 0x0054A5D0 for a toy hosted by a toy (toybeh/_toy_host.js): Host::RemAlpo from the toy, appended to the current area.
// (Here, not in _toy_host.js: that module's class extends GrabToy.)
export function takeOut(run, q) {
  const t = q.vars.host_toy ?? null;
  if (t === null) return;
  const ob = run.session ?? null;
  let home = run;
  if (ob) home = CS.ownerRun(ob, t) ?? run;     // the port's per-area dicts: the box may be the Crib run's
  home.beh[t.id].hostRemove(home, t, q, run);
  if (!run.inArea(q)) {
    run.area.push(q);
    run.addInHost(q);
  }
  run.renumber();                              // 0x0054A5F8
}

// Every ToySprite's Host RunClicks slot is AlpoSprite::RunClicks 0x00521210 and its vslots 0x198 /
// 0x19C / 0x1A0 / 0x1A4 the AlpoSprite / ToySprite defaults (vtable 0x005A3388): Toy has them
// (sceneanim.js imports this module).
export const GRAB_METHODS = ['click', 'runUpdateGrabbed', 'runClicksClicked', 'runClicksGrabbed', 'runClicksDropped'];
for (const k of GRAB_METHODS) Toy.prototype[k] = GrabToy.prototype[k];
Toy.prototype.setGrabbing = setGrabbing;
