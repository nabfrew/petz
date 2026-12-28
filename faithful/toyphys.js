// Toy/prop physics: AlpoSprite::DoDefaultPhysics(bool) 0x00523C50 (vslot 0x2C4).
//
// Sprite: { rect: [l, t, r, b], vars: { adj, s3BD8 speed, s3BE0 angle, s3BE8/s3BF0 sub-pixel,
//   s3BF8 depth, s3C00 depth velocity, s3C08 ground rect, s3C18 state, s3C1C, s3C20 history,
//   s367C ledge id, s3680 ledge rect, s3BA0/s3BA1/s3BA2, s3663, s3664, s3BB4 grab rect } }.
// Arithmetic: x87 at 53-bit precision = JS doubles; _ftol truncates; C division truncates.
import * as X87 from './x87.js';

const PI = Math.PI;                    // 0x006431E8
const TWO_PI = 2.0 * Math.PI;          // 0x00643218
const K01 = 0.01;
const K6_5 = 6.5;
const K002 = 0.02;
const K_INV27 = 0.37037037037037035;
const K0006 = 0.006;
const KM27 = -2.7;
const K27 = 2.7;
const K04 = 0.4;
const K097 = 0.97;
const K07 = 0.7;
const K005 = 0.05;
const K1_700 = 0.0014285714285714286;

export const s32 = (v) => v | 0;

export function cdiv(a, b) {
  const q = Math.trunc(Math.abs(a) / Math.abs(b));
  return (a >= 0) === (b > 0) ? q : -q;
}

export const cmod = (a, b) => a - b * cdiv(a, b);

// MSVCRT _ftol: truncate, low dword; NaN / outside int64 -> 0x8000000000000000 -> low dword 0.
export function ftol(x) {
  if (x !== x || x >= 9.2233720368547758e18 || x < -9.2233720368547758e18) return 0;
  return Math.trunc(x) | 0;
}

const half = (a, b) => cdiv((a + b) | 0, 2);

export function wrap(a) {
  while (a > PI) a -= TWO_PI;
  while (a < -PI) a += TWO_PI;
  return a;
}

export const intersects = (r, q) => r[0] < q[2] && r[1] < q[3] && r[2] > q[0] && r[3] > q[1];
const isEmpty = (r) => r[0] === 0 && r[1] === 0 && r[2] === 0 && r[3] === 0;
const union = (r, q) => [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[2]), Math.max(r[3], q[3])];
const eq4 = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

// RoundHalfAway 0x00430D00
export function roundHalfAway(x) {
  if (x > 0.0) { const i = ftol(x); return (x - i) < 0.5 ? i : (i + 1) | 0; }
  if (x < 0.0) { const i = ftol(x); return (i - x) < 0.5 ? i : (i - 1) | 0; }
  return 0;
}

// AlpoSprite::AlpoSprite 0x00520110 defaults of the fields used here.
export function initVars(p) {
  const v = p.vars || (p.vars = {});
  const d = (k, x) => { if (v[k] === undefined) v[k] = x; };
  d('adj', [...new Array(21).fill(-1), 50, 0, ...new Array(14).fill(-1)]);   // ctor: adj[21] = 50, adj[22] = 0
  for (const k of ['s3BD8', 's3BE0', 's3BE8', 's3BF0', 's3BF8', 's3C00']) d(k, 0.0);
  d('s3C08', [0, 0, 0, 0]);
  d('s3C18', 1);
  d('s3C1C', true);
  d('s3C20', Array.from({ length: 5 }, () => [0, 0, 0, 0]));
  d('s367C', null);
  d('s3680', [0, 0, 0, 0]);
  d('s3BA0', false); d('s3BA1', false); d('s3BA2', false);
  d('s3663', true); d('s3664', false);
  d('s3BB4', [0, 0, 0, 0]);
  return v;
}

// What DoDefaultPhysics reads outside the sprite.
export class Services {
  constructor(rng = null, playpen = [0, 0, 1024, 768]) {
    this.rng = rng;
    this.playpen = [...playpen];
    this.taskbar = false;
    this.mouse = [0, 0, 0, 0];
    this.mouse2 = [0, 0, 0, 0];
    this.gravity = 100;
    this.case = null;
    this.cursor = null;
    this.userGrab = null;
    this.others = [];
    this.ledgeList = [];           // [[id, [l, t, r, b]], ...]
    this.log = [];
  }
  rand() { return this.rng.rand(); }
  horizon(l, r) { return 0; }                  // area vslot 0x70
  bouncey(x, y, d) { return 0.0; }             // area vslot 0x7C
  ledges() { return this.ledgeList; }          // area vslot 0x50
  ledgeRect(id) { return [0, 0, 0, 0]; }
  isBefore(p, q) { return (p.vars.s3B98 ?? -1) > (q.vars.s3B98 ?? -1); }   // vslot 0x1B8
  dropped(p) { return !!p.vars.dropped; }      // vslot 0x1D8
  levitateRect(q) { return q.rect; }           // vslot 0x30
  speed(q) { return (q.vars && q.vars.s3BD8) || 0.0; }   // vslot 0x280
  adj0(q) { return q.vars && q.vars.adj ? q.vars.adj[0] : -1; }
  foley(p, a, b) { this.log.push(['foley', a, b]); }      // vslot 0x2AC
  setDrawRect(p, r) {                          // vslot 0x2C (PORT: ClipToPlaypen left to the caller)
    p.rect = [...r];
    p.vars.s3BB4 = [0, 0, 0, 0];
    this.log.push(['setDrawRect', [...r]]);
  }
}

// The playscene area queries (DownloadArea -> SurfaceMap +0x8C8); srf =
// (cellSize, cols, map, horizon); pp = the playpen g_ShlGlobals+0x2AC..+0x2B8.
const BOUNCEY = { 1: 0.005, 2: 0.005, 5: 0.005, 3: K01, 8: K01 };   // jump table 0x0056771C

export class SurfaceMap {
  constructor(srf, pp) { this.srf = srf; this.pp = pp; }

  lowestHorizon(l, r) {                         // SurfaceMap::GetLowestHorizonAt 0x00567770
    const [L, , R] = this.pp;
    l = Math.max(l, L); if (l >= R) l = R - 1;
    r = Math.max(r, L); if (r >= R) r = R - 1;
    const c = this.srf.cellSize;
    let best = -1;
    for (let col = cdiv(l, c); col <= cdiv(r, c); col++) best = Math.max(best, this.srf.horizon[col]);
    return best;
  }

  horizonAt(x) {                                // DownloadArea::GetHorizonAt 0x00528A30 (area vslot 0x6C)
    const [L, , R] = this.pp;
    x = Math.min(Math.max(x, L), R);
    if (x === R) x -= 1;
    return this.srf.horizon[cdiv(x, this.srf.cellSize)];
  }

  bouncey(x, y, d) {                            // SurfaceMap::GetBounceyAt 0x00567640
    const [L, T, R, B] = this.pp;
    x = Math.min(Math.max(x, L), R);
    y = Math.min(Math.max(y, T), B);
    if (x === R) x -= 1;
    if (y === B) y -= 1;
    const c = this.srf.cellSize;
    const k = this.srf.map[cdiv(y, c) * this.srf.cols + cdiv(x, c)];
    return k in BOUNCEY ? d * BOUNCEY[k] : 0.0;
  }
}

export class SceneServices extends Services {
  constructor(surface, rng = null, playpen = [0, 0, 1024, 768]) { super(rng, playpen); this.surface = surface; }
  horizon(l, r) { return this.surface.lowestHorizon(l, r); }
  bouncey(x, y, d) { return this.surface.bouncey(x, y, d); }
}

export function grabRect(p) {
  const g = p.vars.s3BB4 || [0, 0, 0, 0];
  return isEmpty(g) ? [...p.rect] : [...g];
}

function ledgeRectOf(svc, lid) {
  for (const [i, r] of svc.ledges()) if (i === lid) return r;
  return svc.ledgeRect(lid);
}

// AlpoSprite::DoDefaultPhysics(bool) 0x00523C50.  Returns the number of passes.
export function doDefaultPhysics(p, svc, param = false) {
  const v = initVars(p);
  const adj = v.adj;
  let passes = 0;
  for (;;) {                                                      // 0x00523CA1
    passes++;
    const rect = [...p.rect];
    let nr = [...rect];
    const r0 = [...rect];
    const pp = [...svc.playpen];
    const horizon = svc.horizon(nr[0], nr[2]);
    const keep = (100 - adj[10]) * K01;
    let floorY = (horizon + adj[0x16]) | 0;
    const led = v.s367C;
    if (led !== null && led !== undefined) {
      const lr = [...ledgeRectOf(svc, led)];
      const sv = v.s3680;
      if (!eq4(lr, sv)) {
        if (lr[2] - lr[0] === sv[2] - sv[0] && lr[3] - lr[1] === sv[3] - sv[1]) {
          const [mx, my, mpx, mpy] = svc.mouse;
          const [qx, qy, qpx, qpy] = svc.mouse2;
          const dx1 = (qx - qpx) | 0, dy1 = (qy - qpy) | 0;
          const mag1 = Math.sqrt(dx1 * dx1 + dy1 * dy1);
          const ang1 = dx1 === 0 && dy1 === 0 ? 0.0 : X87.atan2(dy1, dx1);
          const dx2 = (mx - mpx) | 0, dy2 = (my - mpy) | 0;
          const mag2 = Math.sqrt(dx2 * dx2 + dy2 * dy2);
          const ang2 = dx2 === 0 && dy2 === 0 ? 0.0 : X87.fpatan(dy2, dx2);
          const vx = X87.cosMul(ang2, mag2) - X87.cosMul(ang1, mag1);
          const vy = X87.sinMul(X87.toDouble(ang2), mag2) - X87.sinMul(ang1, mag1);
          if (Math.sqrt(vx * vx + vy * vy) < 20.0) {
            const ox = lr[0] - sv[0], oy = lr[1] - sv[1];
            nr = [nr[0] + ox, nr[1] + oy, nr[2] + ox, nr[3] + oy];
            v.s3680 = [...lr];
          } else {                                                // 0x00523FB1: thrown off
            v.s367C = null;
            v.s3680 = [0, 0, 0, 0];
            v.s3C18 = 0;
            let r = svc.rand();
            v.s3BD8 = (r % 2000) * 0.001 + mag1 * 0.6;
            r = svc.rand();
            v.s3BE0 = wrap((r % 600) * 0.001 + (ang1 - 0.3));
            param = true;
          }
        } else {                                                  // 0x005240A6: resized
          const cx = half(nr[0], nr[2]);
          if (cx < lr[0] || cx > lr[2]) {
            v.s367C = null;
            v.s3680 = [0, 0, 0, 0];
            v.s3BD8 = 0.0;
            v.s3C18 = 0;
            v.s3BE0 = PI * 0.5;
            param = true;
          } else {
            const d = (lr[3] - sv[3]) | 0;
            nr[1] += d;
            nr[3] += d;
            v.s3680 = [...lr];
          }
        }
      }
    }
    // 0x0052414B
    if (floorY > pp[3] - 4) floorY = pp[3] - 4;
    const g0 = svc.gravity * K6_5 * K01;
    const adj21 = adj[0x15];
    const adj21d = adj21;
    const grav = adj21d * g0 * K002;
    let U = [0, 0, 0, 0];
    const a0 = adj[0];
    if (!((a0 === 4 || a0 === 5) && p !== svc.case)) {
      for (const q of svc.others) {
        if (q === p || q === svc.cursor) continue;
        if (!svc.isBefore(p, q)) continue;
        if (!(svc.speed(q) < 1.0)) continue;
        const qa = svc.adj0(q);
        if ((qa === 4 || qa === 5) && q !== svc.case) continue;
        if (q === svc.userGrab) continue;
        if (!intersects(p.rect, svc.levitateRect(q))) continue;
        const lev = [...svc.levitateRect(q)];
        if (isEmpty(lev)) continue;
        U = isEmpty(U) ? lev : union(U, lev);
      }
    }
    // 0x005243B4
    let damp = adj[0x1A];
    if (damp < 0.0) damp = 0.0;
    damp *= K01;
    let bouncey = svc.bouncey(half(nr[0], nr[2]), half(nr[1], nr[3]), 100.0);
    if (bouncey === 0.0) bouncey = 1.0;
    if (svc.taskbar) pp[3] -= 0x23;
    v.s3BA2 = v.s3C18 === 0 || v.s3C18 === 3;
    if (v.s3C1C) {
      v.s3C1C = false;
      v.s3C08 = [...p.rect];
    }
    v.s3BE0 = wrap(v.s3BE0);
    if (v.s3BA1) {
      v.s3BA1 = false;
      svc.foley(p, 4, -1);
    }
    if (svc.dropped(p) || param) {                                // 0x00524562
      v.s3BA1 = false;
      v.s3BE8 = 0.0;
      v.s3BF0 = 0.0;
      v.s3680 = [0, 0, 0, 0];
      v.s3BF8 = 0.0;
      param = false;
      v.s367C = null;
      v.s3C00 = 1.0;
      v.s3C08 = [...p.rect];
      v.s3C20 = v.s3C20.map(() => [...p.rect]);
      if (p === svc.case && v.s3BD8 > 15.0) v.s3BD8 = 15.0;
      if (adj21 < 50) v.s3BD8 = adj21d * v.s3BD8 * K002;
      const own = p.rect;
      const over = intersects(U, own) && U[3] > own[3] + 10;
      if (own[3] < floorY) {
        let done = false;
        if (v.s3BD8 < 15.0 && p !== svc.case && over) {
          v.s3C18 = 3;
          done = true;
        }
        if (!done) {
          v.s3C18 = 0;
          if (v.s3663 && v.s3BD8 < 15.0 && !(p !== svc.case && over)) {
            const w4 = cdiv((nr[2] - nr[0]) | 0, 4);
            for (const [lid, lr] of svc.ledges()) {
              if (nr[0] > lr[0] - w4 && nr[2] < lr[2] + w4 && nr[3] < lr[3] + 15 && nr[3] > lr[1] - 27) {
                v.s367C = lid;
                v.s3680 = [...lr];
                v.s3C18 = 2;
                break;
              }
            }
          }
        }
      } else if (p !== svc.case && over) {                       // 0x005248A6
        v.s3C00 = 1.0;
        v.s3C18 = 3;
        const pr = v.s3C08;
        let bh = ftol(((pr[3] - floorY) | 0) * K_INV27);
        bh = cdiv((U[3] - own[3]) | 0, 3) + bh;
        v.s3BF8 = bh;
        placeGround(v, nr, pp, bh);
        squashX(v);
      } else {
        const a = v.s3BE0;
        if (a >= 0.0 && a <= PI) {
          v.s3C18 = 1;
        } else {                                                  // 0x00524A47
          v.s3C00 = -1.0;
          v.s3C18 = 0;
          const pr = v.s3C08;
          const bh = ftol(((pr[3] - floorY) | 0) * K_INV27);
          v.s3BF8 = bh;
          placeGround(v, nr, pp, bh);
          if (squashX(v) < 2.0) {
            v.s3C18 = 1;
            v.s3C08 = [...p.rect];
          }
        }
      }
    }
    // 0x00524BC1
    const B = [pp[0] - 100, pp[1] - 100, pp[2] + 100, pp[3] + 100];
    const st = v.s3C18;
    if (st === 2) {
      stateLedge(v, nr, keep);
    } else if (st === 0 || st === 3) {
      if (stateThrown(p, v, svc, nr, pp, B, floorY, U, grav, bouncey, damp)) continue;
    } else if (st === 1) {
      if (stateFloor(p, v, svc, nr, r0, B, floorY, U, keep)) { param = true; continue; }
    }
    // 0x005260E9: off-screen rescue
    if (!v.s3664) {
      const g = grabRect(p);
      const onscreen = g[2] > pp[0] && g[0] < pp[2] && g[1] < pp[3];
      if (!onscreen && v.s3BD8 === 0.0) {
        v.s367C = null;
        v.s3680 = [0, 0, 0, 0];
        let loX = pp[0] + 150, hiX = pp[2] - 150;
        let loY = floorY + 150, hiY = pp[3] - 150;
        if (hiX <= loX) { const d = cdiv(loX - hiX + 2, 2); loX -= d; hiX += d; }
        if (hiY <= loY) { const d = cdiv(loY - hiY + 2, 2); loY -= d; hiY += d; }
        const tx = cmod(svc.rand() >> 2, hiX - loX) + loX;
        const ty = cmod(svc.rand() >> 2, hiY - loY) + loY;
        const px = half(p.rect[0], p.rect[2]), py = half(p.rect[1], p.rect[3]);
        v.s3BE0 = -X87.atan2(py - ty, (tx - px) | 0);
        const sp = (1.0 - keep) * 70.0 + 2.0;
        v.s3BD8 = sp < 0.0 ? 0.0 : sp;
        if (nr[2] < pp[0]) { const d = pp[0] - nr[2]; nr[0] += d; nr[2] += d; }
        if (nr[0] > pp[2]) { const d = pp[2] - nr[0]; nr[0] += d; nr[2] += d; }
        if (nr[1] > pp[3]) { const d = pp[3] - nr[1]; nr[1] += d; nr[3] += d; }
        v.s3C18 = 1;
      }
    }
    if (!eq4(nr, r0)) svc.setDrawRect(p, nr);
    return passes;
  }
}

function placeGround(v, nr, pp, bh) {
  const k = bh * K0006;
  const cx = half(nr[0], nr[2]);
  const ppcx = half(pp[2], pp[0]);
  const x = ftol((ppcx * k + cx) / (k + 1.0));
  const dy = ftol(bh * KM27);
  const pr = v.s3C08;
  const dx = (x - cdiv((pr[2] - pr[0]) | 0, 2) - pr[0]) | 0;
  v.s3C08 = [pr[0] + dx, pr[1] + dy, pr[2] + dx, pr[3] + dy];
}

function squashX(v) {
  const a = v.s3BE0, s = v.s3BD8;
  let vx = X87.cosMul(a, s);
  const vy = X87.sinMul(a, s);
  vx = vx * K04;
  const ns = Math.sqrt(vx * vx + vy * vy);
  v.s3BD8 = ns;
  v.s3BE0 = X87.atan2(vy, vx);
  return ns;
}

function stateLedge(v, nr, keep) {                                // 0x00525A27
  let s = v.s3BD8;
  const dy = (v.s3680[3] - nr[3]) | 0;
  const dx = ftol(X87.cosMul(v.s3BE0, s));
  nr[0] += dx; nr[1] += dy; nr[2] += dx; nr[3] += dy;
  s = keep * s * 0.5;
  v.s3BD8 = s;
  if (s < 1.0) { v.s3BD8 = 0.0; v.s3BF0 = 0.0; v.s3BE8 = 0.0; }
}

function reflectRight(v, nr, B) {
  const a = v.s3BE0;
  if (nr[2] > B[2] && a >= PI * -0.5) {
    const h = PI * 0.5;
    if (a < h) v.s3BE0 = (h + a) * -1.0 - PI * 0.5;
  }
}

function reflectLeft(v, nr, B) {
  const a = v.s3BE0;
  if (nr[0] < B[0] && (a <= PI * -0.5 || !(a < PI * 0.5))) v.s3BE0 = (PI * -0.5 - a * 1.0) - PI * 0.5;
}

function stateFloor(p, v, svc, nr, r0, B, floorY, U, keep) {    // 0x00524C24
  nr.splice(0, 4, ...p.rect);
  const [l, t, r, b] = nr;
  let a = v.s3BE0;
  if (b > B[3] && a >= 0.0 && a <= PI) v.s3BE0 = -a;
  reflectRight(v, nr, B);
  a = v.s3BE0;
  if (t < B[1] && a >= -PI && a <= 0.0) v.s3BE0 = a * -1.0;
  reflectLeft(v, nr, B);
  v.s3BE0 = wrap(v.s3BE0);
  a = v.s3BE0;
  if (t < floorY && a >= -PI && a <= 0.0) v.s3BE0 = a * -1.0;
  a = v.s3BE0;
  if (t > floorY && a < -0.15 && a > 0.15 - PI) {
    let k1 = X87.sinMul(a, v.s3BD8);
    if (k1 < 0.0) k1 = -k1;
    k1 = k1 * K1_700;
    const q = 13.0 / (t - floorY + 10.0);
    const d = X87.sinMul(-a, q + k1);
    a = PI * -0.5 <= a ? d + a : a - d;
    v.s3BE0 = a;
  }
  v.s3BE0 = wrap(v.s3BE0);
  // 0x00524F6E
  a = v.s3BE0;
  const s = v.s3BD8;
  let vx = X87.cosMul(a, s);
  let vy = X87.sinMul(a, s);
  const fx = (vx - ftol(vx)) + v.s3BE8;
  v.s3BE8 = fx;
  const fy = (vy - ftol(vy)) + v.s3BF0;
  v.s3BF0 = fy;
  if (fx >= 1.0) { v.s3BE8 = fx - 1.0; vx = vx + 1.0; }
  if (v.s3BE8 <= -1.0) { v.s3BE8 = v.s3BE8 + 1.0; vx = vx - 1.0; }
  if (fy >= 1.0) { v.s3BF0 = fy - 1.0; vy = vy + 1.0; }
  if (v.s3BF0 <= -1.0) { v.s3BF0 = v.s3BF0 + 1.0; vy = vy - 1.0; }
  const dy = ftol(vy);
  const dx = ftol(vx);
  nr.splice(0, 4, l + dx, t + dy, r + dx, b + dy);
  v.s3C08 = [...nr];
  if (v.s3BD8 < 1.0) { v.s3BD8 = 0.0; v.s3BF0 = 0.0; v.s3BE8 = 0.0; }
  const s2 = keep * v.s3BD8;
  v.s3BD8 = s2;
  if (isEmpty(v.s3680) && s2 === 0.0 && eq4(nr, r0)) {
    if (p.rect[3] < floorY) {
      if (p === svc.case) {
        v.s3C18 = 0;
      } else {
        let hit = false;
        for (const [lid, lr] of svc.ledges()) {
          if (lr[3] === nr[3]) {
            v.s367C = lid;
            v.s3680 = [...lr];
            v.s3C18 = 2;
            hit = true;
            break;
          }
        }
        if (!hit) v.s3C18 = 0;
      }
    }
  }
  // 0x00525298
  if (p === svc.case || v.s3BD8 !== 0.0 || !eq4(nr, r0)) return false;
  const own = p.rect;
  if (own[3] <= floorY) return false;
  return intersects(U, own) && U[3] > own[3] + 10;
}

function stateThrown(p, v, svc, nr, pp, B, floorY, U, grav, bouncey, damp) {   // 0x005253B2
  const bh0 = v.s3C00 + v.s3BF8;
  v.s3BF8 = bh0;
  if (bh0 < 0.0) { v.s3C00 = v.s3C00 * -1.0; v.s3BF8 = 0.0; }
  let pr = v.s3C08;
  let dx = half(pr[2], pr[0]) - half(nr[2], nr[0]);
  let dy = (pr[3] - nr[3]) | 0;
  nr.splice(0, 4, nr[0] + dx, nr[1] + dy, nr[2] + dx, nr[3] + dy);
  let bounced = false, found = false, onTop = false;
  let LR = [0, 0, 0, 0];
  let lbot = 0;
  let lid = null;
  if (v.s3663) {
    const w3 = cdiv((nr[2] - nr[0]) | 0, 3);
    for (const [i, lr] of svc.ledges()) {
      if (nr[0] > lr[0] - w3 && nr[2] < lr[2] + w3 && nr[3] <= lr[1]) {
        LR = [lr[0], lr[1], lr[2], 0];
        lbot = lr[3];
        found = true;
        lid = i;
        if (p.rect[3] <= lr[1]) onTop = true;
        break;
      }
    }
  }
  v.s3BE0 = wrap(v.s3BE0);
  let a = v.s3BE0;
  if (a >= 0.0 && a <= PI && nr[3] >= floorY) {                  // 0x0052560D
    const vy = X87.sinMul(a, v.s3BD8);
    v.s3BA1 = true;
    const own = p.rect;
    const over = intersects(U, own) && U[3] > own[3] + 10;
    const hard = vy >= 15.0 || vy <= -15.0 || a < 0.0 || a > PI;
    if (!hard) {
      if (p !== svc.case && over && v.s3C18 === 0) {             // 0x005256E5
        v.s3C18 = 3;
        v.s3C08 = [...p.rect];
        pr = v.s3C08;
        nr.splice(0, 4, ...pr);
        let bh = ftol(((pr[3] - floorY) | 0) * K_INV27);
        bh = cdiv((U[3] - own[1]) | 0, 4) + bh;
        v.s3BF8 = bh;
        placeGround(v, nr, pp, bh);
        return true;
      }
      // 0x00525866
      v.s3C18 = 1;
      v.s3C08 = [...p.rect];
      pr = v.s3C08;
      const hist = v.s3C20;
      let j = 0;
      while (j < 5) {
        const h = hist[j];
        const ddy = (half(pr[1], pr[3]) - half(h[1], h[3])) | 0;
        const ddx = (half(pr[2], pr[0]) - half(h[2], h[0])) | 0;
        const d2 = (Math.imul(ddy, ddy) + Math.imul(ddx, ddx)) | 0;
        if (roundHalfAway(Math.sqrt(d2)) > 25) break;
        j++;
      }
      if (j === 5) j = 4;
      const h = hist[j];
      const ddy = (half(pr[3], pr[1]) - half(h[3], h[1])) | 0;
      const ddx = (half(pr[2], pr[0]) - half(h[2], h[0])) | 0;
      const ang = X87.fpatan(ddy, ddx);
      v.s3BE0 = X87.toDouble(ang);
      let c = X87.cosMul(ang, K07);
      if (c < 0.0) c = -c;
      const s = (c + K005) * v.s3BD8;
      v.s3BD8 = s;
      if (s < 2.0) v.s3BD8 = 2.0;
      return true;
    }
    if (p === svc.case || !over) {                                // 0x00525AC1
      v.s3BE0 = -v.s3BE0;
      bounced = true;
      v.s3BA0 = true;
    }
  }
  // 0x00525B2E
  v.s3BE0 = wrap(v.s3BE0);
  reflectRight(v, nr, B);
  reflectLeft(v, nr, B);
  a = v.s3BE0;
  let s = v.s3BD8;
  const vx = X87.cosMul(a, s);
  let vy = X87.sinMul(a, s) * K097 + grav;
  if (bounced) vy = vy * bouncey * damp;
  v.s3BD8 = Math.sqrt(vy * vy + vx * vx);
  v.s3BE0 = wrap(X87.atan2(vy, vx));
  a = v.s3BE0;
  s = v.s3BD8;
  dy = ftol(X87.sinMul(a, s));
  dx = ftol(X87.cosMul(a, s));
  pr = v.s3C08;
  pr = [pr[0] + dx, pr[1] + dy, pr[2] + dx, pr[3] + dy];
  if (v.s3C18 === 0 && pr[3] >= floorY) {
    const d = (floorY - pr[3] + 1) | 0;
    pr[1] += d;
    pr[3] += d;
  }
  v.s3C08 = pr;
  let off = (half(pr[2], pr[0]) - half(pp[2], pp[0])) | 0;
  off = Math.imul(off, ftol(v.s3BF8));
  off = cdiv(off, 450);
  dx = (half(pr[2], pr[0]) - half(nr[0], nr[2])) | 0;
  dy = (pr[3] - nr[3]) | 0;
  nr.splice(0, 4, nr[0] + dx, nr[1] + dy, nr[2] + dx, nr[3] + dy);
  const ey = ftol(v.s3BF8 * K27);
  const ex = ftol(off * K27);
  nr.splice(0, 4, nr[0] + ex, nr[1] + ey, nr[2] + ex, nr[3] + ey);
  if (bounced) v.s3C20 = [[...nr], ...v.s3C20.slice(0, 4).map((h) => [...h])];
  if (!found) return false;
  if (p !== svc.case) {
    const own = p.rect;
    if (intersects(U, own) && U[3] > own[3] + 10) return false;
  }
  if (!onTop || nr[3] < LR[1]) return false;
  const cx = half(nr[2], nr[0]);
  if (cx <= LR[0] || cx >= LR[2]) return false;
  // 0x00525FD9: land on the ledge
  v.s3BE0 = v.s3BE0 * -1.0;
  v.s3BD8 = v.s3BD8 * K07;
  if (lbot - LR[1] < 4) lbot = LR[1] + 4;
  const r = svc.rand();
  v.s3BA0 = true;
  const h4 = cdiv((lbot - LR[1]) | 0, 4);
  v.s3BA1 = true;
  dy = (lbot - cmod(r >> 2, h4) - nr[3]) | 0;
  nr[1] += dy;
  nr[3] += dy;
  if (v.s3BD8 < 12.0) {
    v.s3C18 = 2;
    v.s3C08 = [...nr];
    v.s3BF8 = 0.0;
    v.s3C00 = 0.0;
    v.s3680 = [LR[0], LR[1], LR[2], lbot];
    v.s367C = lid;
  }
  return false;
}

// AlpoSprite::Do2DPhysics 0x00523600 (vslot 0x2C8): playpen / screensaver / fullscreen areas.
// AlpoSprite::DoPhysics 0x005235E0 -> the current area's vslot 0xAC: the areas of the exe (exeareas.js) call
// Do2DPhysics (vslot 0x2C8), every other DoDefaultPhysics(false) (0x2C4)
export const area2d = (run) => !!run.user?.physics2d;

export function do2DPhysics(p, svc) {
  const v = initVars(p);
  let nr = [...p.rect];
  const r0 = [...p.rect];
  const pp = svc.playpen;
  const keep = (100 - v.adj[10]) * K01;
  if (svc.dropped(p)) { v.s3BE8 = 0.0; v.s3BF0 = 0.0; }
  v.s3BE0 = wrap(v.s3BE0);
  let a = v.s3BE0, s = v.s3BD8;
  let vx = X87.cosMul(a, s);
  let vy = X87.sinMul(a, s);
  if (nr[0] < pp[0] && (a <= PI * -0.5 || !(a < PI * 0.5))) { vx = vx * -1.0; if (v.s3BD8 > 0.0) svc.foley(p, 4, -1); }
  if (nr[2] > pp[2] && !(a < PI * -0.5) && a < PI * 0.5) { vx = vx * -1.0; if (v.s3BD8 > 0.0) svc.foley(p, 4, -1); }
  if (nr[1] < pp[1] && !(a < -PI) && !(a > 0.0)) { vy = vy * -1.0; if (v.s3BD8 > 0.0) svc.foley(p, 4, -1); }
  if (nr[3] > pp[3] && !(a < 0.0) && !(a > PI)) { vy = vy * -1.0; if (v.s3BD8 > 0.0) svc.foley(p, 4, -1); }
  v.s3BE0 = X87.atan2(vy, vx);
  s = Math.sqrt(vy * vy + vx * vx) * keep;
  v.s3BD8 = s;
  if (s < 1.0) v.s3BD8 = 0.0;
  v.s3BE0 = wrap(v.s3BE0);
  a = v.s3BE0; s = v.s3BD8;
  const mx = X87.cosMul(a, s);
  const my = X87.sinMul(a, s);
  const iy = ftol(my), ix = ftol(mx);
  nr = [nr[0] + ix, nr[1] + iy, nr[2] + ix, nr[3] + iy];
  const fx = (mx - ix) + v.s3BE8;
  v.s3BE8 = fx;
  const fy = (my - iy) + v.s3BF0;
  v.s3BF0 = fy;
  if (fx >= 1.0) { v.s3BE8 = fx - 1.0; nr[0]++; nr[2]++; }
  if (v.s3BE8 <= -1.0) { v.s3BE8 = v.s3BE8 + 1.0; nr[0]--; nr[2]--; }
  if (fy >= 1.0) { v.s3BF0 = fy - 1.0; nr[1]++; nr[3]++; }
  if (v.s3BF0 <= -1.0) { v.s3BF0 = v.s3BF0 + 1.0; nr[1]--; nr[3]--; }
  if (!eq4(nr, r0)) svc.setDrawRect(p, nr);
}
