// Exe functions the Area DLLs call, shared by the scene modules.
import * as X87 from '../x87.js';

export const PLAYPEN = [0, 0, 1024, 768];   // PORT: g_ShlGlobals+0x2AC = the window's client rect

export const cdiv = (a, b) => Math.trunc(a / b);
export const cmod = (a, b) => a % b;                      // JS % = C % (sign of the dividend)
export const r4 = (run) => run.rand() >> 2;
export const pct = (run) => (run.rand() >> 2) % 100;
export const intersects = (r, q) => r[0] < q[2] && r[1] < q[3] && r[2] > q[0] && r[3] > q[1];
export const hit = (run, r) => run.mouse != null && r[0] <= run.mouse[0] && run.mouse[0] < r[2] && r[1] <= run.mouse[1] && run.mouse[1] < r[3];

// the scene props' RunClicks test: s_UserGrab and s_UserStop empty, a fresh press
export const armed = (run) => run.mouse != null && (run.vars.sUserGrab ?? null) === null && run.vars.sUserStop !== run.tick;
export const clicked = (run, r) => armed(run) && hit(run, r);
export function setUserStop(run, t) { run.vars.sUserStop = run.tick; run.vars.sUserStopSprite = t; }   // s_UserStop = t

// a scene choice whose rand() draw was just made: a session takes the draw, a run on its own (PORT) the state
export function choice(run, key, drawn) {
  if (!run.session) return run.st.choices[key];
  run.st.choices[key] = drawn;
  return drawn;
}

// CDataFile Get / SetInstData of a prop, "<name> <id>'s <what>" (id GetNewSessionID(1000) unless p.sid is set)
export function instLoad(run, p, what, value) {
  if (!run.session) return value;
  p.sid ??= run.session.newSessionId(1000);
  return run.session.reg.get(`${p.vars.name} ${p.sid}'s ${what}`, value);
}
export function instSave(ob, p, what, value) { ob?.reg.set(`${p.vars.name} ${p.sid}'s ${what}`, value); }

// DownloadArea::PlaySoundIndexMaybe 0x00529A30 (area vslot +0x12C)
export function areaSound(run, idx, loop, vol, pan, x) { run.sound(null, idx, loop, vol, pan, x); }

// XSprite::GetDrawPoint 0x0045D180
export function getDrawPoint(p) {
  const r = p.rect;
  return [Math.trunc((r[0] + r[2]) / 2), Math.trunc((r[1] + r[3]) / 2)];
}

// AlpoSprite::SetDrawPoint 0x00522220 (ClipToPlaypen a no-op for the scene props)
export function setDrawPoint(p, x, y) {
  const [cx, cy] = getDrawPoint(p), dx = x - cx, dy = y - cy, r = p.rect;
  p.rect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
  p.xsDirty = p.xsWhole = true;        // SetDirty(true) (vslot 0x4C, 0x005222AE; xstage.js)
  if (p.toy) {                         // +0x3BD0 (toys' FixRects read it), ClipToPlaypen
    p.vars.moved = true;
    p.vars.s3BB4 = [0, 0, 0, 0];
    p.clip?.();
  }
}

// AlpoSprite::SmoothPolarOffset 0x005263C0
export function smoothPolarOffset(p, dist, angle) {
  const v = p.vars, [x, y] = getDrawPoint(p);
  const fx = x + X87.cosMul(angle, dist), fy = X87.sinMul(angle, dist) + y;
  let ix = Math.trunc(fx), iy = Math.trunc(fy);
  const ax = (fx - ix) + (v.s3BE8 ?? 0), ay = (fy - iy) + (v.s3BF0 ?? 0);
  ix += Math.trunc(ax);
  iy += Math.trunc(ay);
  v.s3BE8 = ax - Math.trunc(ax);
  v.s3BF0 = ay - Math.trunc(ay);
  setDrawPoint(p, ix, iy);
  const g = v.s3BB4;                                   // 0x005264C3: the grab rect ClipToPlaypen set, once more
  if (g && g.some((c) => c)) {
    const [nx, ny] = getDrawPoint(p);
    v.s3BB4 = [g[0] + nx - x, g[1] + ny - y, g[2] + nx - x, g[3] + ny - y];
  }
}

// -- Sprite_Prop
// ctor 0x00563AA0 + InitProp 0x00563E10
export function propInit(p, groups, timed, holdMin, holdRange) {
  Object.assign(p.vars, { h838: groups, h83C: timed, h840: holdMin, h844: holdRange, h848: 0, h84C: 0, h850: true });
  p.xsErase = false;    // InitProp 0x00563E56: XSprite +0x13D = 0 (no erase; xstage.js)
}

export function jumpPushBounds(p, name) {
  const st = p.strip, fp = p.player, i = st.commentIndex(name);
  if (i >= 0) fp.jumpCut(i);
  fp.pushGroup(name);
  p.rect = st.bounds(i);
}

const letter = (k) => 'Prop' + String.fromCharCode(65 + k);

// Sprite_Prop::Start(n) 0x00564030
export function propStart(run, p, n) {
  if (run.inArea(p)) return;
  const v = p.vars, fp = p.player;
  p.flag = true;
  if (v.h83C) {
    v.h848 = ((run.rand() >> 2) % Math.trunc(v.h838 / 2)) * 2;
    v.h84C = v.h840 + (run.rand() >> 2) % v.h844;
    jumpPushBounds(p, letter(v.h848));
  } else {
    jumpPushBounds(p, letter((run.rand() >> 2) % v.h838));
    for (let k = 0; k < n - 1; k++) fp.pushGroup(letter((run.rand() >> 2) % v.h838));
  }
  v.h850 = false;
  p.frame = fp.cur;
  run.moveToArea(p);
}

// Sprite_Prop::RunUpdate 0x00563F30
export function propRunUpdate(run, p) {
  const v = p.vars, fp = p.player;
  if (fp.empty() && !v.h850) {
    if (v.h83C) {
      if (v.h84C !== 0) v.h84C = Math.max(v.h84C - 1, 0);
      else { v.h850 = true; fp.pushGroup(letter(1 + v.h848)); }
    } else v.h850 = true;
  }
  if (fp.empty() && v.h850) run.moveToCrib(p);
  run.updateFilmstripAndRect(p);
}

// AlpoSprite::RunAlways 0x00521680 after its Host::RunAlways: +0x3666 = 1, +0x3694 = 1, +0x3BA0 (bounced
// this frame) = 0, the draw rect in front of the log +0x3BA4 (at most 8, newest first)
export function alpoRunAlways(p) {
  const v = p.vars ??= {};
  v.f3666 = true;
  p.armed = true;
  v.s3BA0 = false;
  logRect(v, p.rect);
}

export function logRect(v, r) { v.s3BA4 = [[...r], ...(v.s3BA4 ?? []).slice(0, 7)]; }
