// Red Boomerang (Dogz CD only).
import { cdiv, getDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';
import { playFoleySound, playSurfaceContactSound, playSoundIndex, surfaceAdjAt, clipToPlaypen } from './_foley.js';
import { GrabToy, distance, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';

export const FIXTURES = [];

const PI = Math.PI, TWO_PI = 2.0 * Math.PI;
const K_BACK = 20.0 + 10.0, K_FLY = 20.0, K_MOVE = 30.0, K_TURN = 0.01, WRAP = 100;

// 0x10001431..0x100014A7
export function wrapPi(a) {
  while (a > PI) a -= TWO_PI;
  while (a < -PI) a += TWO_PI;
  return a;
}

// AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38)
export function setDrawPoint(run, t, x, y) {
  const v = t.vars;
  v.moved = true;
  v.s3BB4 = [0, 0, 0, 0];
  const [cx, cy] = getDrawPoint(t);
  const r = t.rect;
  t.rect = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy];
  t.xsDirty = t.xsWhole = true;
  clipToPlaypen(run, t);
}

export class T extends GrabToy {
  // ctor 0x10001120
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, f366A: true,
      s3C70: 0, s3C78: 0.0, s3C80: 0.0, s3C88: false });
  }

  // InitToyExtraCode 0x100012F0: 7 rand() draws when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    const r = (n) => (run.rand() >> 2) % n;
    this.setAdj(t, 2, 0x22);
    this.setAdj(t, 6, 2);
    this.setAdj(t, 7, 0xC);
    this.setAdj(t, 8, r(11) + 40);
    this.setAdj(t, 9, r(11) + 75);
    this.setAdj(t, 10, r(5) + 18);
    this.setAdj(t, 0x13, r(11) + 55);
    this.setAdj(t, 0x19, r(11) + 20);
    this.setAdj(t, 0x1A, r(11) + 35);
    this.setAdj(t, 0x22, r(11) + 90);
  }

  setClipable(t, on) { t.vars.clipable = !!on; }    // vslot 0x164 0x005206A0: +0x3665
  setPhysical(t, on) { t.vars.physical = !!on; }    // vslot 0x174 0x005206E0: +0x3669

  // Host RunUpdate 0x10001400
  update(run, t) {
    this.alpoRunUpdate(run, t);
    if (!this.getPhysical(run, t)) this.fly(run, t);
    run.updateFilmstripAndRect(t);
  }

  // 0x10001431..0x10001739
  fly(run, t) {
    const v = t.vars;
    v.s3BE0 = wrapPi(v.s3C80 + v.s3BE0);
    smoothPolarOffset(t, v.s3BD8, v.s3BE0);
    const h = v.s3BE0, s = v.s3C78, k = v.s3C80;
    let cross = false;
    if (!(h > s) && k + h > s) cross = true;
    else if (!(h < s) && k + h < s) cross = true;
    if (cross) {
      const n = Math.max(v.s3C70 - 1, 0);
      v.s3C70 = n;
      if (n) { v.s3C88 = false; this.foley(run, t, 5, -1); }
      else v.s3C88 = true;
      run.event(t, 'petEventFrom', 5, 'cursor');
    }
    const p = t.player;
    if (p && p.empty()) {
      if (v.s3C88) {
        p.pushGroup('DroppedA');
        p.pushGroup('RestingA');
        this.setClipable(t, 1);
        this.setPhysical(t, 1);
        v.s3BD8 = K_BACK;
        this.foley(run, t, 1, -1);
      } else {
        p.pushGroup('UsedB');
        this.foley(run, t, 7, -1);
      }
    }
    const r = [...t.rect];
    let [x, y] = getDrawPoint(t);
    if (v.s3C88) return;
    const [L, T_, R, B] = run.playpen;
    if (r[0] < R && r[1] < B && r[2] > L && r[3] > T_) return;
    if (r[0] > R + WRAP) x = L - cdiv(r[2] - r[0], 2);
    if (r[2] < L - WRAP) x = cdiv(r[2] - r[0], 2) + R;
    if (r[1] > B + WRAP) y = T_ - cdiv(r[3] - r[1], 2);
    if (r[3] < T_ - WRAP) y = cdiv(r[3] - r[1], 2) + B;
    setDrawPoint(run, t, x, y);
  }

  // RunClicksGrabbed 0x10001750
  runClicksGrabbed(run, t, group) {
    toyRunClicksGrabbed(run, this, t, group);
    this.setClipable(t, 1);
    this.setPhysical(t, 1);
  }

  // RunClicksDropped 0x10001780
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars;
    if (!(K_BACK <= v.s3BD8)) {
      toyRunClicksDropped(run, this, t, dropped, resting);
      this.setClipable(t, 1);
      this.setPhysical(t, 1);
      return;
    }
    this.setClipable(t, 0);
    this.setPhysical(t, 0);
    const d = distance(run) - K_MOVE;
    const m = Math.min(cdiv(Math.trunc(d), 25), 7) + 1;
    v.s3C78 = v.s3BE0;
    v.s3C70 = Math.min(m, 4);
    const sign = (run.rand() >> 2) % 2 ? 1.0 : -1.0;
    v.s3C88 = false;
    v.s3C80 = (12 - m) * sign * K_TURN;
    v.s3BD8 = m + K_FLY;
    const p = t.player;
    if (p) { p.reset(false); p.pushGroup('UsedB'); }
    this.foley(run, t, 6, -1);
    run.event(t, 'petEventFrom', 5, v.f3C50 ?? null);
  }

  // SetUsed 0x10001940 (vslot 0x278)
  setUsed(run, t, who = null) {
    const p = t.player;
    if (this.getPhysical(run, t)) {
      if (p && p.empty()) { p.pushGroup('DroppedA'); p.pushGroup('RestingA'); }
      this.foley(run, t, 1, -1);
      return;
    }
    if (p) { p.reset(false); p.pushGroup('DroppedA'); p.pushGroup('RestingA'); }
    this.setClipable(t, 1);
    this.setPhysical(t, 1);
    t.vars.s3BD8 = K_BACK;
    this.foley(run, t, 1, -1);
  }

  // PlayFoleySound 0x10001A10
  foley(run, t, kind, flavor) {
    const r = (n) => (run.rand() >> 2) % n;
    if (kind === 0) playSoundIndex(run, t, r(2));
    else if (kind === 1) {
      playSurfaceContactSound(run, t);
      const [x, y] = getDrawPoint(t);
      if (surfaceAdjAt(run, x, y) === 3) playSoundIndex(run, t, r(4) + 2);
    } else if (kind === 5) playSoundIndex(run, t, r(2) + 0xC);
    else if (kind === 6) playSoundIndex(run, t, r(2) + 6);
    else if (kind === 7) playSoundIndex(run, t, r(2) + 8);
    else playFoleySound(run, t, kind, flavor);
  }
}
