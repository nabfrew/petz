// Painted pets: the XBallz colour-group code the Paint Can's brush calls.  No rand().
import { HEAD_AREAS } from './pose.js';
import { rotateBallPoint } from './render.js';
import { clothesHooks } from './clotheshooks.js';

export const N_GROUPS = 15;
export const N_BALLS = 0x200;
const SHADE_IN = 2;              // SetGroupColor: a base colour outside 10..149 takes shade 2

// XBallz +0x78E9 / +0x7AEC as the ctor 0x00429033 leaves them (0 / -1)
export function paintState(xb) {
  if (!xb.recolored) {
    xb.recolored = new Array(N_BALLS).fill(0);
    xb.groupColor = new Array(N_GROUPS).fill(-1);
  }
  return xb;
}

function texFlag(L, i) {
  if (i < 0 || i >= L.textureList.length || !L.textureList[i]) return null;
  return L.textureList[i].flag | 0;
}

// The texture index a recoloured ball draws with (SetIndivBallIndex 0x0042C98B..0x0042C9F7)
export function recoloredTexture(L, b) {
  const i = L.ballTexture[b];
  const t = texFlag(L, i);
  if (t === null) return -1;
  if (t === 1) return i;
  const t0 = L.textureList.length > 0 ? texFlag(L, 0) : null;
  return t0 !== null && t0 > 0 ? 0 : -1;
}

// A clothing ball to LoadTextures' second pass / SetIndivBallIndex: area 0x13 / 0x14 or clothed by a Flat item
export function isClothingBall(L, b) {
  if (L.bodyArea[b] === 0x13 || L.bodyArea[b] === 0x14) return true;
  const cl = L.clothing ?? null;
  return !!(cl && cl.flags[b]);
}

// The texture index ball b draws with (XBallz +0x10DC[b]): XBallz::LoadTextures(1) 0x00429820 swaps it
// for each ball flagged at +0x78E9 that is not a clothing ball
export function ballTexture(L, xb, b) {
  const rc = xb.recolored;
  return rc && b < rc.length && rc[b] && !isClothingBall(L, b) ? recoloredTexture(L, b) : L.ballTexture[b];
}

// XBallz::SetIndivBallIndex 0x0042C8C0
export function setIndivBallIndex(pd, b, idx, screensaver = false) {
  const L = pd.L, xb = paintState(pd.xb);
  if (L.bodyArea[b] === 0x13 || L.bodyArea[b] === 0x14) return;
  const cl = L.clothing ?? null;
  if (cl && cl.flags[b]) return;
  if (screensaver) return;
  if (idx < 0) { xb.recolored[b] = 0; L.color[b] = L.baseColor[b]; } else { xb.recolored[b] = 1; L.color[b] = idx; }
}

// XBallz::SetGroupColor 0x0042CB10
export function setGroupColor(pd, g, c, screensaver = false) {
  if (g === -1) return;
  const L = pd.L, xb = paintState(pd.xb);
  const v = c < 0 ? -1 : 10 * c + 12;
  xb.groupColor[g] = v;
  for (let b = 0; b < L.numBallz + L.numAddBallz; b++) {
    if (L.group[b] !== g) continue;
    let idx = -1;
    if (c >= 0) {
      const base = L.baseColor[b];
      const s = base >= 10 && base < 150 ? (base - 10) % 10 : SHADE_IN;
      idx = 10 * c + 10 + s;
    }
    setIndivBallIndex(pd, b, idx, screensaver);
  }
  if (g === L.eyelidColor[2]) L.eyelidColor[0] = v >= 0 ? v : L.eyelidColor[1];
}

// XBallz::SetGroupBallColor 0x0042CCB0
export function setGroupBallColor(pd, b, c, screensaver = false) {
  const g = pd.L.group[b];
  if (g >= 0) setGroupColor(pd, g, c, screensaver);
}

// XBallz::HitColorGroupTest(rect, BallState +0x31B8, pt) 0x0042D790 (brain: the pet's Brain)
export function hitColorGroupTest(brain, rect, pt) {
  const b = brain.hitTest(rect, pt);
  if (b < 0) return -1;
  const pd = brain.pet.drawer;
  const xb = pd.xb, L = pd.L;
  const paints = (b < pd.scene.balls.length ? pd.scene.balls[b].paints : null) || [];
  const n = Math.min(L.paintBallz[b].length, paints.length);
  if (n > 0) {
    const st = brain.vm.nbs;
    const fx = xb.getCartesian(st);
    const ox = rect[0] - fx.bbox[0], oy = rect[1] - fx.bbox[1];
    const rec = fx.balls[b];
    const r = fx.radii[b];
    const cx = rec[0] + ox, cy = rec[1] + oy;
    const prect = [cx - r, cy - r, cx + r, cy + r];
    const active = b < xb.nb || xb.addActive[b - xb.nb] > 0;
    const ball = { rot: [rec[3], rec[4], rec[5]], head: active && HEAD_AREAS.has(xb.area(b)) };
    const state = { rot: [st.rot, st.tilt, st.roll, st.after_tilt], head: [...st.head] };
    for (let j = n - 1; j >= 0; j--) {
      const pb = paints[j];
      const [crb, v] = pb.update(prect[2] - prect[0] - 1);
      rotateBallPoint(v, ball, state);
      if (pb.calcBounds(v, prect)) {
        const q = crb.rect;
        if (q[0] <= pt[0] && pt[0] < q[2] && q[1] <= pt[1] && pt[1] < q[3]) return pb.group;
      }
    }
  }
  return L.group[b];
}

// PORT: the drawer's render scene updated in place from the XBallz / Linez state
export function applyToScene(pd) {
  const sc = pd.scene;
  const L = pd.L, xb = paintState(pd.xb);
  const texs = sc._textures || [];
  sc.balls.forEach((ball, b) => {
    ball.color = L.color[b];
    ball.recoloured = !!xb.recolored[b];
    const t = ballTexture(L, xb, b);
    ball.texture = t;
    ball.tex = t >= 0 && t < texs.length ? texs[t] : null;
  });
  sc.group_color = [...xb.groupColor];
  sc.eyelid_color = L.eyelidColor[0];
}

function clothesOff(pd) {
  const cl = pd.L.clothing ?? null;
  return cl && clothesHooks.takeOffAll ? clothesHooks.takeOffAll(cl) : null;
}

function clothesOn(pd, was) {
  if (was) clothesHooks.putOnAll(pd.L.clothing, pd, false);
}

function reset(pd) {
  const L = pd.L, xb = paintState(pd.xb);
  xb.recolored.fill(0);
  xb.groupColor.fill(-1);
  for (let b = 0; b < Math.min(N_BALLS, L.color.length); b++) L.color[b] = L.baseColor[b];
  L.eyelidColor[0] = L.eyelidColor[1];
}

// XBallz::RestoreBallzColor 0x0042CCE0
export function restoreBallzColor(pd) {
  const was = clothesOff(pd);
  reset(pd);
  clothesOn(pd, was);
  applyToScene(pd);
}

const s32 = (v) => v | 0;

// XBallz::SaveChangedColors 0x0042CE70 -> the PetSavedColorInfo (petfile.js)
export function saveChangedColors(pd) {
  const was = clothesOff(pd);
  const L = pd.L, xb = paintState(pd.xb);
  const info = { b0: 1, b1: 0, u4: L.eyelidColor[0] >>> 0, bytes_008: Uint8Array.from(xb.recolored.slice(0, N_BALLS)),
    words_208: xb.groupColor.map((v) => v >>> 0),
    words_244: Array.from({ length: N_BALLS }, (_, b) => L.color[b] >>> 0) };
  clothesOn(pd, was);
  if (was) applyToScene(pd);
  pd.savedColors = info;                  // PetzInfo+0x9C0: what the next UpdateLinezFileStuff loads
  return info;
}

// XBallz::LoadChangedColors 0x0042CF40
export function loadChangedColors(pd, info) {
  pd.savedColors = info;
  const was = clothesOff(pd);
  reset(pd);
  const L = pd.L, xb = pd.xb;
  if (info && (info.b1 ?? 0) === 0 && (info.b0 ?? 0) !== 0) {
    const u4 = s32(info.u4);
    L.eyelidColor[0] = u4 >= 0 ? u4 : L.eyelidColor[1];
    const flags = info.bytes_008;
    for (let b = 0; b < Math.min(N_BALLS, flags.length); b++) xb.recolored[b] = flags[b];
    info.words_208.slice(0, N_GROUPS).forEach((v, g) => { xb.groupColor[g] = s32(v); });
    const cols = info.words_244;
    for (let b = 0; b < Math.min(N_BALLS, flags.length, cols.length); b++) if (flags[b]) L.color[b] = s32(cols[b]);
  }
  clothesOn(pd, was);
  applyToScene(pd);
}
