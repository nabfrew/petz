// Auto-Rolling Ball.toy (Ball_A1): a ToySprite3D that rolls by itself.
import { GoalToken, EMPTY_SPRITE } from '../goalmanager.js';
import { ptToPtAngle, NO_ANGLE } from '../locomote.js';
import { CURSOR, M_ALL, Match, PetzMatch, getHostList, areaHost, isPet, isToy, getAdj, controlSprite } from '../spritesearch.js';
import { grabRect } from '../toyphys.js';
import { getDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';
import { setDrawRect, playSoundIndex, smoothHorizonAt } from './_foley.js';
import { ToySprite3D, grabbing, normalizeAngle } from './_toy_sprite3d.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';
import { xround } from '../petmath.js';
import * as X87 from '../x87.js';

export const ADJ = [[2, 1], [6, 3], [7, 9], [8, 40, 11], [9, 40, 11], [10, 28, 5], [0x13, 50, 11],
  [0x17, 20, 11], [0x19, 90, 11], [0x1A, 90, 11], [0x1B, 90, 11], [0x20, 30, 11], [0x23, 90, 11], [0x24, 100]];

const PI = Math.PI, HALF_PI = Math.PI / 2, TWO_PI = 2.0 * Math.PI;
const K_ZERO = 0.0, K_SLOW = 2.0, K_FAST = 5.0, K_BUMP = 10.0, K_HALF = 0.5, K_FLIP = -1.0;
const K_PCT = 0.01, K_100 = 100.0, K_DRIFT = 0.025, K_ACCEL = 0.1, K_MIN_MAX = 8.0, K_DRIFT_MAX = 0.2;
const K_DAMP = 0.7, K_ONE = 1.0, K_NUDGE = 8.0, K_ANGLE0 = 0.0;
const GOAL_NUDGED = 0x42, GOAL_SPRAYED = 0x5D, UA_SPRAYED = 0x1FE;
const K_ROT = 0.05;                        // 0x100048A8 (the rotation per unit of speed)
const K_AXIS_EPS = 0.0001;                 // 0x005992F0 (AxisRotate, Euler)
const ANGLE256 = 256.0 / 6.283185307179586;   // g_Angle256PerRad 0x0063D740
const ORTHO_C = [1.0, -0.5, 0.375, -0.3125, 0.2734375];   // XRotation::Orthogonalize's series

export const identity = () => [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

// AxisRotate::AxisRotate(axis, angle) 0x00450980 + AsRotation 0x00450BF0
export function axisRotate(axis, angle) {
  let [x, y, z] = axis;
  const ln = Math.sqrt(x * x + y * y + z * z);
  if (ln < K_AXIS_EPS || Math.abs(angle) < K_AXIS_EPS) return identity();
  const inv = 1.0 / ln;
  x = inv * x; y = inv * y; z = inv * z;
  const s = X87.sin(angle), c = X87.fcos(angle);       // c stays on the FPU stack, unrounded
  const t = X87.add({ m: -c.m, e: c.e }, 1.0);
  return [[X87.add(c, x * x * t), s * z + y * x * t, z * x * t - s * y],
    [y * x * t - s * z, X87.add(c, y * y * t), s * x + y * z * t],
    [s * y + z * x * t, y * z * t - s * x, X87.add(c, z * z * t)]];
}

// 0x100015CC..: P = A * M, summed as the DLL does
export function mulAM(a, m) {
  return a.map((ai) => [(m[0][0] * ai[0] + m[1][0] * ai[1]) + m[2][0] * ai[2],
    (ai[2] * m[2][1] + ai[0] * m[0][1]) + m[1][1] * ai[1],
    (ai[0] * m[0][2] + m[1][2] * ai[1]) + m[2][2] * ai[2]]);
}

// q[0..2] summed with q[last] added after the other two (the x87 code's order)
const sum3 = (q, last) => (last === 0 ? (q[1] + q[2]) + q[0] : last === 1 ? (q[0] + q[2]) + q[1] : (q[0] + q[1]) + q[2]);
const TT_LAST = [[1, 0, 0], [0, 1, 0], [2, 2, 1]];     // the k added last per element, 0x004510B0
const MUL_LAST = [[1, 1, 0], [0, 1, 0], [1, 0, 1]];    // and 0x00450F90
const I3 = [0, 1, 2];

// XRotation::TransposeTimes(a, out) const 0x004510B0: out = m^T * a
export const transposeTimes = (m, a) => I3.map((i) => I3.map((j) => sum3(I3.map((k) => m[k][i] * a[k][j]), TT_LAST[i][j])));

// XRotation::operator* 0x00450F90 (a * b)
export const matMul = (a, b) => I3.map((i) => I3.map((j) => sum3(I3.map((k) => a[i][k] * b[k][j]), MUL_LAST[i][j])));

// XRotation::Orthogonalize(n) 0x0044FE70: X = m^T m - I; S = sum_{k < min(n, 5)} c_k X^k; m * S
export function orthogonalize(m, n) {
  const x = transposeTimes(m, m);
  for (let i = 0; i < 3; i++) x[i][i] -= 1.0;
  let s = identity(), p = identity();
  for (let k = 1; k < Math.min(n, 5); k++) {
    p = matMul(p, x);
    const c = ORTHO_C[k];
    s = s.map((row, i) => row.map((q, j) => q + p[i][j] * c));
  }
  return matMul(m, s);
}

// XRotation::ConvertTo's rounding (half away from zero), 128 -> -128 (a signed byte)
function roundAngle(v) {
  const i = xround(v * ANGLE256);
  return i > 0x7f ? -0x80 : i;
}

// XRotation::ConvertTo(XPointRot3_16 &) 0x004501C0 (Euler order 0x14) -> [tilt, rot, roll]
export function convertTo(m) {
  const cy = Math.sqrt(m[0][0] * m[0][0] + m[0][2] * m[0][2]);
  let e1, e2, e3;
  if (K_AXIS_EPS < cy) {
    e1 = X87.atan2(m[2][1], m[1][1]);
    e2 = X87.atan2(-m[0][1], cy);
    e3 = X87.atan2(m[0][2], m[0][0]);
  } else {
    e1 = X87.atan2(-m[1][2], m[2][2]);
    e2 = X87.atan2(-m[0][1], cy);
    e3 = 0.0;
  }
  e1 = -e1; e2 = -e2; e3 = -e3;
  [e1, e3] = [e3, e1];
  const r7 = -xround(e1 * ANGLE256);
  return [roundAngle(e3), r7 > 0x7f ? -0x80 : r7, roundAngle(e2)];
}

// the heading into [-PI, PI] (0x10001CB4.. / 0x10001FC7..)
function wrapPi(a) {
  if (a > PI) { do { a -= TWO_PI; } while (a > PI); }
  if (-PI > a) { do { a += TWO_PI; } while (a < -PI); }
  return a;
}

// AlpoSprite::SetVelocity(XTPoint<double>) 0x00522C10 (the y through a float for the atan2)
export function setVelocityD(t, x, y) {
  const v = t.vars;
  v.s3BD8 = Math.sqrt(x * x + y * y);
  v.s3BE0 = x === 0.0 && y === 0.0 ? 0.0 : X87.atan2(Math.fround(y), x);
  v.s3BE8 = 0.0;
  v.s3BF0 = 0.0;
}

// AlpoSprite::AddVelocity(double, double) 0x00522DC0 (vslot 0x2A0)
export function addVelocity(t, mag, ang) {
  const v = t.vars, h = v.s3BE0, s = v.s3BD8;
  let x = X87.cosMul(h, s);
  x = X87.cosMul(ang, mag) + x;
  const y = X87.sinMul(ang, mag) + X87.sinMul(h, s);
  setVelocityD(t, x, y);
}

const brainOf = (sp) => sp?.pet?.brain ?? null;

export class T extends ToySprite3D {
  static LNZ = 'Ball_A1';
  static GRAB_CURS = 5;                  // +0x366C: the DLL ctor 0x100011EA
  static MOUTH_BALL = 0;
  static HAND_BALL = 0;

  // ctor 0x10001120 (after ToySprite3D's): 1 draw
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    Object.assign(v, { f365C: true, f365D: true, f365E: true, f3660: true, saveable: true });
    v.s3BE0 = ((run.rand() >> 2) % 6) - 3;
    v.s3CB0 = 0.0;
    v.s3CB8 = 0.0;
    v.m3CC0 = identity();                  // XRotation +0x3CC0
    v.s3D08 = 0;
    v.s3D0C = 0;
    v.s3D10 = 0;
    v.s3D14 = false;
  }

  // InitToyExtraCode 0x10001370
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);
    if (first) initAdj(this, run, t, ADJ);
  }

  // RunClicksDropped 0x10001900
  runClicksDropped(run, t, dropped, resting) {
    super.runClicksDropped(run, t, dropped, resting);
    const v = t.vars;
    if (v.s3BD8 === K_ZERO) v.s3BE0 = ((run.rand() >> 2) % 6) - 3;
    v.s3CB0 = 0.0;
    v.s3CB8 = 0.0;
    v.s3D10 = 0;
  }

  // GetFreeBallToAttachTo 0x10001AA0 (vslot 0x2B4)
  getFreeBallToAttachTo(run, t, attach3d, other) { return [0, 0]; }

  // ClipToPlaypen 0x10001970 (vslot 0x20C; _foley.clipToPlaypen calls it)
  clipOverride(run, t) {
    if (t.vars.clipable === false) return;
    const [L, T_, R, B] = run.playpen;
    const r = [...t.rect], q = [r[0] + 5, r[1] + 5, r[2] - 5, r[3] - 5];
    let moved = false, d;
    if (q[2] > R) { d = R - q[2]; r[0] += d; r[2] += d; moved = true; }
    if (q[3] > B) { d = B - q[3]; r[1] += d; r[3] += d; moved = true; }
    if (q[0] < L) { d = L - q[0]; r[0] += d; r[2] += d; moved = true; }
    if (q[1] < T_) { d = T_ - q[1]; r[1] += d; r[3] += d; moved = true; }
    if (moved) setDrawRect(run, t, r);
  }

  // Host +8 RunUpdate 0x10001500
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (grabbing(t) === null) {
      this.rollBallz(run, t);
      if (v.s3D10) v.s3D10 -= 1;
      else {
        const s = v.s3BD8;
        let snd = null;
        if (s > K_FAST) { v.s3D10 = 10; snd = 1; }
        else if (s > K_SLOW) { v.s3D10 = 12; snd = 0; }
        else if (s !== K_ZERO) { v.s3D10 = 14; snd = 2; }
        if (snd !== null && !v.s3320) playSoundIndex(run, t, snd, false, 100, 0, 0);
        v.m3CC0 = orthogonalize(v.m3CC0, 2);                // 0x1000184E
      }
    }
    if (v.s3D0C) v.s3D0C -= 1;
    else {
      v.s3D0C = ((run.rand() >> 2) % 10) + 10;
      this.bump(run, t);
      if (v.s3BD8 > K_SLOW && run.percentChance(10)) run.event(t, 'petEventFrom', 0x14, CURSOR);
    }
    t.ballz.clearAimOffs();                                 // 0x100018C8
    this.popScriptOnHoldPoint(run, t);
    this.fixRects(run, t, false);
  }

  // 0x10001538..0x10001776: the roll of the ballz
  rollBallz(run, t) {
    const v = t.vars, h = v.s3BE0;
    const a = axisRotate([-X87.sin(h), 0.0, -X87.cos(h)], v.s3BD8 * K_ROT);
    const m = v.m3CC0 = mulAM(a, v.m3CC0);
    const [tilt, rot, roll] = convertTo(m);
    if (v.s3D08) v.s3D08 -= 1;
    else {
      v.s3D08 = 50;
      v.m3CC0 = orthogonalize(m, 2);
    }
    const b = t.ballz;
    b.setFudgerNow(2, tilt);                   // +0x350
    b.setFudgerNow(0, rot);                    // +0x1E0
    b.setFudgerNow(1, roll);                   // +0x298
  }

  // DoPhysics 0x10001AC0 (vslot 0x2C0)
  doPhysics(run, t) {
    const v = t.vars;
    const [L, , R, B] = run.playpen;
    const H = smoothHorizonAt(run);
    if (run.toyServices(this).dropped(t)) {
      v.s3D14 = false;
      const [x, y] = getDrawPoint(t);
      if (!(L <= x && x < R && H <= y && y < B && !(v.s3BD8 > K_ZERO))) v.s3D14 = true;
    }
    if (v.s3D14) {
      if (v.s3BD8 === K_ZERO && t.rect[3] > H) v.s3D14 = false;
      if (v.s3D14) { Toy.prototype.doPhysics.call(this, run, t); return; }
    }
    v.s3CB0 = v.s3CB0 + K_ACCEL;
    v.s3CB8 = ((run.rand() >> 2) & 1 ? K_DRIFT : -K_DRIFT) + v.s3CB8;
    if (!(v.s3CB0 < K_MIN_MAX)) v.s3CB0 = K_MIN_MAX;
    if (!(v.s3CB8 < K_DRIFT_MAX)) v.s3CB8 = K_DRIFT_MAX;
    if (v.s3CB8 <= -K_DRIFT_MAX) v.s3CB8 = -K_DRIFT_MAX;
    const a = this.getAdj(t, 10);
    const s = (K_100 - a) * v.s3BD8 * K_PCT;
    v.s3BD8 = s;
    if (s < v.s3CB0) { v.s3BE0 = v.s3BE0 + v.s3CB8; v.s3BD8 = v.s3CB0; }
    v.s3BE0 = wrapPi(v.s3BE0);
    smoothPolarOffset(t, v.s3BD8, v.s3BE0);
    const g = grabRect(t);
    const h0 = v.s3BE0;
    const gl = g[0] + 5, gt = g[1] + 5, gR = g[2] - 5, gb = g[3] - 5;
    let dx = 0, dy = 0, h;
    if (gl < L) {
      h = v.s3BE0;
      if (h > HALF_PI || -HALF_PI > h) { v.s3BE0 = PI - h; dx = L - gl; dy = 0; }
    }
    if (gR > R) {
      h = v.s3BE0;
      if (-HALF_PI < h && h < HALF_PI) { v.s3BE0 = PI - h; dx += R - gR; dy = 0; }
    }
    if (gt < H) {
      h = v.s3BE0;
      if (-PI < h && h < K_ZERO) { v.s3BE0 = h * K_FLIP; dy = H - gt; }
    }
    if (gb > B) {
      h = v.s3BE0;
      if (h > K_ZERO && h < PI) { v.s3BE0 = h * K_FLIP; dy += B - gb; }
    }
    const r = t.rect;
    setDrawRect(run, t, [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
    if (h0 !== v.s3BE0) {
      v.s3CB0 = 0.0;
      v.s3CB8 = 0.0;
      v.s3BD8 = this.getAdj(t, 0x1A) * v.s3BD8 * K_PCT;
      v.s3BE0 = ((run.rand() >> 2) % 100) * K_PCT - K_HALF + v.s3BE0;
      v.s3BA0 = true;                                       // SetBounced(1) (vslot 0x1E0)
      if (v.s3BD8 > K_BUMP) run.event(t, 'petEventFrom', 6, CURSOR);
      this.foley(run, t, 4, -1);
    }
    v.s3BE0 = wrapPi(v.s3BE0);
  }

  // 0x10002040 (vslot 0x338): what the ball runs into
  bump(run, t) {
    if (grabbing(t) !== null) return;
    const v = t.vars, dr = t.rect;
    const r = [dr[0] + 20, dr[1] + 20, dr[2] - 20, dr[3] - 20];
    if (r[0] > r[2]) [r[0], r[2]] = [r[2], r[0]];
    if (r[1] > r[3]) [r[1], r[3]] = [r[3], r[1]];
    const lst = [];
    getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
    for (const q of lst) {
      if (q === t) continue;
      const qr = q.rect;
      if (!(r[0] < qr[2] && r[1] < qr[3] && r[2] > qr[0] && r[3] > qr[1])) continue;
      if (isPet(q)) {
        const br = brainOf(q);
        if (br !== null && br.areWeAsleep()) { this.petGoal(run, t, q, GOAL_SPRAYED); continue; }
        if (!run.percentChance(20) || !(v.s3BD8 > K_ZERO)) continue;
        const p = getDrawPoint(t), pq = getDrawPoint(q);
        let a = ptToPtAngle(pq, p);
        if (a === NO_ANGLE) a = 0;
        const rot = br !== null ? br.getSpriteRotation1() : (q.pet.vm.nbs.heading ?? 0);
        if (Math.abs(normalizeAngle(rot - a)) <= 0x4B) continue;
        const shl = run.shl ?? (br !== null ? br.shl ?? null : null);
        if (shl && shl.b2B) continue;
        this.petGoal(run, t, q, v.s3BD8 > K_NUDGE ? GOAL_NUDGED : GOAL_SPRAYED);
      } else if (isToy(q)) {
        if (!(getAdj(q, 8) < 100) || this.held(run, q)) continue;
        const qb = run.beh[q.id];
        if (!qb) continue;
        if (typeof qb.getRooted === 'function' && qb.getRooted(run, q)) qb.setUsed(run, q, t);
        else {
          if (run.percentChance(50)) {
            qb.setUsed(run, q, t);
            run.event(t, 'petEventFrom', 0x14, CURSOR);
          }
          const k = (run.rand() >> 2) & 1 ? K_ONE : K_HALF;
          addVelocity(q, k * v.s3BD8, v.s3BE0);
        }
        const [x, y] = getDrawPoint(t), [qx, qy] = getDrawPoint(q);
        const ddy = y - qy, ddx = x - qx;
        v.s3BE0 = ddy === 0 && ddx === 0 ? K_ANGLE0 : X87.atan2(ddy, ddx);
        v.s3BD8 = v.s3BD8 * K_DAMP;
        v.s3CB0 = v.s3CB0 * K_DAMP;
        this.foley(run, t, 1, -1);
      }
    }
  }

  // GetSpriteHoldingThis 0x005267C0 != NULL
  held(run, q) {
    if ((q.vars.s3C40 ?? null) === CURSOR) return true;
    const pets = [];
    getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
    return pets.some((p) => controlSprite(p) === q);
  }

  // 0x10002560 (vslot 0x33C)(pet, goal).  PORT: a pet without a brain logs 'ballGoal'.
  petGoal(run, t, pet, goal) {
    const br = brainOf(pet);
    if (br === null) { run.event(t, 'ballGoal', pet.id, goal); return; }
    if (br.f3E10 || !br.gm.processing || br.gm.goals[0].priority > 0x62) return;
    if (goal === GOAL_SPRAYED) {
      br.gm.addGoal(new GoalToken(GOAL_SPRAYED, 100, t, EMPTY_SPRITE, UA_SPRAYED, 0, -1));
      br.detachSprites(-1, 0x29A);
    } else if (goal === GOAL_NUDGED) {
      br.gm.addGoal(new GoalToken(GOAL_NUDGED, 100, t, t, -1, -1, -1));
    }
  }
}
