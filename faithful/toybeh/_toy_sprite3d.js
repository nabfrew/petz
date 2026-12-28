// ToySprite3D, the exe's ballz ("3D") toy class.  the body is toyballz.js's (t.ballz).
import { toyEvent } from '../banner.js';
import { Toy } from './_toy.js';
import { clipToPlaypen } from './_foley.js';
import { holdPoint } from './Flowers.js';
import { CURSOR, M_ALL, PetzMatch, getHostList, areaHost } from '../spritesearch.js';
import { cdiv, getDrawPoint } from '../scenebeh/_engine.js';
import { hostedSetDirty, setDirtyRect, setDirtyRegion } from '../hold.js';
import { COS, xround } from '../petmath.js';
import { roundHalfAway } from '../toyphys.js';
import { copyBallState } from '../scriptvm.js';
import { toyDir } from '../scene.js';

const SCRIPT_RAND_N = 150;
const K_SLOW = 30.0;                       // 0x005A3328
const TWO_PI = 6.283185307179586;          // 0x00644080 (from 0x005A3320)
const F_ROLL = 1, F_TILT = 2;              // +0x298, +0x350
const F_PREROT = 39, F_PREROLL = 40, F_PRETILT = 41;   // +0x1DE8, +0x1EA0, +0x1F58
const NO_AIM = -0x81;                      // AlignToyPoints: "keep the default"

// GetGrabbing (vslot 0x220) +0x3C40 (the cursor, or a pet: AttachSprite's SetGrabbing).
export const grabbing = (t) => t.vars.s3C40 ?? null;

// (rand() >> 2) % 17 - 8 (GetRestingZ 0x00568420 and its copies)
export const r17 = (run) => ((run.rand() >> 2) % 17) - 8;

// NormalizeAngleFunc 0x0046BC80
export function normalizeAngle(a) {
  if (a < -0x80) a += (((0x7f - a) >>> 0) >>> 8) << 8;
  if (a > 0x80) a -= (((a + 0x7f) >>> 0) >>> 8) << 8;
  return a;
}

// Sprite_Bone::GetRestingX 0x005713BF.. (false): 2 draws
export function boneAngle(run) {
  if ((run.rand() >> 2) & 1) return r17(run);
  return normalizeAngle(((run.rand() >> 2) % 17) + 0x78);
}

// fpatan(y, x) * 256.0 / 2pi, rounded half away
const angle256 = (y, x) => xround(Math.atan2(y, x) * 256.0 / TWO_PI);
// _ftol(fsqrt(fild n))
const ftolSqrt = (n) => Math.trunc(Math.sqrt(n));
// theCosTable[a] / 5 (C division)
const cos5 = (a) => Math.trunc(COS[a + 128] / 5);
// g_ShlGlobals+0x2F8 / +0x2FC
const cursorPoint = (run) => [run.chist[0][0], run.chist[0][1]];
// C integer division
const cdivT = (a, b) => Math.trunc(a / b);

// XBallz::GetBallOffset 0x0042A880 (petsprite.js getBallPoint, not imported here: its import graph)
function ballPoint(xb, nbs, rect, ball) {
  const fx = xb.getCartesian(nbs);
  return [fx.balls[ball][0] - fx.bbox[0] + rect[0], fx.balls[ball][1] - fx.bbox[1] + rect[1]];
}

// the pet's ball MapFromUBall(uball) (its XBallz::GetBallOffset)
export function petBallPoint(pet, uball) {
  const p = pet.pet;
  return ballPoint(p.xb, p.vm.nbs, p.s.rect, p.mapFromUBall(uball));
}

// the on-stack AlignToyPoints
export function alignStruct(a0, a1, a12, a13, ballA = -1, ballB = -1, aims = [NO_AIM, NO_AIM, NO_AIM], max = -1) {
  return { a0, a1, ballA, ballB, a12, a13, aims, max };
}

// AlpoSprite::SetHoldPoint(pt) 0x00522440 (toybeh/_grab.js setHoldPoint, not imported here:
// caseshelf.js -> digsprites.js imports this module)
function setHoldPoint(run, t, x, y) {
  const v = t.vars;
  v.moved = true;
  v.s3BB4 = [0, 0, 0, 0];
  const [hx, hy] = holdPoint(run, t), [dx, dy] = getDrawPoint(t);
  const nx = dx - hx + x, ny = dy - hy + y, r = t.rect;
  const mx = nx - cdiv(r[0] + r[2], 2), my = ny - cdiv(r[1] + r[3], 2);
  t.rect = [r[0] + mx, r[1] + my, r[2] + mx, r[3] + my];
  if ((v.hostPet ?? null) !== null) hostedSetDirty(run, t, true);
  clipToPlaypen(run, t);
}

// AlpoSprite::RunClicksGrabbed 0x00521880 / RunClicksDropped 0x005218B0 (as toybeh/_grab.js; kept
// here so this module does not import _grab.js: caseshelf.js -> digsprites.js imports this one)
function alpoRunClicksGrabbed(run, beh, t) {
  beh.foley(run, t, 0, -1);
  run.event(t, 'petEventFrom', 2, t.vars.s3C40 ?? null);
}
function alpoRunClicksDropped(run, beh, t) {
  const v = t.vars;
  if (v.s3BD8 < K_SLOW) {
    beh.foley(run, t, 1, -1);
    run.event(t, 'petEventFrom', 3, v.f3C50 ?? null);
  } else run.event(t, 'petEventFrom', 5, v.f3C50 ?? null);
}

export class ToySprite3D extends Toy {
  static LNZ = null;                       // the name the DLL passes to InitToyLnzAndScp
  static MOUTH_BALL = -1;                  // +0x3C70
  static HAND_BALL = -1;                   // +0x3C74
  static STRETCH = 0;                      // +0x3C78
  static MAX_STRETCH = 1000;               // +0x3C7C
  static AIMS_1F58 = [12, 0, 0];           // +0x3C80 / +0x3C84 / +0x3C88 (PreTilt)
  static AIMS_1DE8 = [0, 0, -0x40];        // +0x3C8C / +0x3C90 / +0x3C94 (PreRotation)
  static AIMS_1EA0 = [0x40, 0, 0];         // +0x3C98 / +0x3C9C / +0x3CA0 (PreRoll)
  static FREE_BALL = null;                 // GetFreeBallToAttachTo: AlpoSprite's (nothing written)

  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.s3CA8 = null;
    v.s3CAC = 1;
    if (!('s3310' in v)) v.s3310 = -1;     // ScriptSprite ctor 0x00456972
    t.strip = null;                        // InitToyResources: no main filmstrip
    t.player = null;
  }

  body(t) { return t.ballz; }

  // GetGrabbed* / GetResting* (vslots 0x320..0x334): ToySprite3D's
  getGrabbedX(run, t) { return 0; }
  getGrabbedY(run, t) { return 0; }
  getGrabbedZ(run, t) { return 0; }
  getRestingX(run, t, b) { return 0; }
  getRestingY(run, t, b) { return 0; }
  getRestingZ(run, t, b) { return r17(run); }        // 0x00568420: 1 draw

  // GetRestingX/Y/Z(b) as SetXYZRotation's arguments: Z, Y, X in that order
  resting(run, t, b) {
    const z = this.getRestingZ(run, t, b), y = this.getRestingY(run, t, b), x = this.getRestingX(run, t, b);
    return [x, y, z];
  }

  // SetXYZRotation(GetRestingX/Y/Z(b), now) (vslot 0x110)
  setResting(run, t, b, now) {
    const [x, y, z] = this.resting(run, t, b);
    this.body(t).setXyzRotation(x, y, z, now);
  }

  // Fudger::SetAimTarget on +0x1F58 (PreTilt) / +0x1DE8 (PreRotation) / +0x1EA0 (PreRoll)
  aim(t, f1F58 = null, f1DE8 = null, f1EA0 = null) {
    const b = this.body(t);
    for (const [i, a] of [[F_PRETILT, f1F58], [F_PREROT, f1DE8], [F_PREROLL, f1EA0]]) if (a !== null) b.aim(i, a);
  }

  // the roll fudger +0x298 SetDriftTarget(((r2>>2) % 16 + 16) * (r1>>2 odd ? 1 : -1)) (2 draws)
  driftRoll(run, t) {
    const r1 = run.rand() >> 2, r2 = run.rand() >> 2;
    this.body(t).drift(F_ROLL, ((r2 % 16) + 16) * (r1 % 2 ? 1 : -1));
  }

  // ToySprite3D::InitToyLnzAndScp 0x005686A0 (toyballz.js)
  initLnzAndScp(run, t) { this.buildBody(run, t, this.constructor.LNZ, toyDir(t.toy)); }

  // InitToyLnzAndScp's work for the LNZ `name` (Sprite_Dirt's varies with the ground).  toyballz.js
  // attach, reached through run.toyBallz (importing toyballz.js here closes an import cycle:
  // toyballz -> petsprite -> .. -> digsprites -> this module)
  buildBody(run, t, name, dir = null) {
    this.setAdj(t, 5, 100);
    run.toyBallz.attach(run, t, name, dir).init(() => this.resting(run, t, true));   // 0x00568891
  }

  // ScriptSprite::PopScriptOnHoldPoint 0x00459D60
  popScriptOnHoldPoint(run, t) {
    const hp = holdPoint(run, t);
    this.body(t).popScriptLight();
    const hp2 = holdPoint(run, t);
    if (hp2[0] !== hp[0] || hp2[1] !== hp[1]) setHoldPoint(run, t, hp[0], hp[1]);
  }

  // ToySprite3D::RunUpdate 0x005688F0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (!(v.s3BD8 > K_SLOW)) {
      if (this.getAdj(t, 10) === 3) {
        this.setAdj(t, 10, 40);
        this.setResting(run, t, false, false);
        this.aim(t, 0, 0, 0);
      }
    } else if (v.s3BA0) {
      this.setAdj(t, 10, 3);
      this.driftRoll(run, t);
    }
    this.body(t).clearAimOffs();
    this.popScriptOnHoldPoint(run, t);
    this.fixRects(run, t, false);
  }

  // ToySprite3D::RemInHostExtraCode 0x00569F40 (vslot 0x204)
  remInHostExtra(run, t, grabbed, resting) {
    if (t.vars.rem_host === 'case' || t.vars.rem_host === 'closet') {
      const x = this.getGrabbedX(run, t), y = this.getGrabbedY(run, t), z = this.getGrabbedZ(run, t);
      this.body(t).setXyzRotation(x, y, z, true);
      this.popScriptOnHoldPoint(run, t);
      this.fixRects(run, t, false);
    }
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, resting);
  }

  // ToySprite3D::RunClicksGrabbed 0x00568A30
  runClicksGrabbed(run, t, group) {
    alpoRunClicksGrabbed(run, this, t);
    toyEvent(run, t);
    t.vars.s3364 = grabbing(t) === CURSOR ? CURSOR : null;
  }

  // ToySprite3D::RunClicksDropped 0x00568B20
  runClicksDropped(run, t, dropped, resting) {
    alpoRunClicksDropped(run, this, t);
    this.clip(run, t);
    const v = t.vars;
    v.s3364 = null;
    v.s3CA8 = null;
    if (v.s3BD8 > K_SLOW) {
      this.setAdj(t, 10, 3);
      this.driftRoll(run, t);
    } else {
      this.setAdj(t, 10, 40);
      this.setResting(run, t, true, false);
      this.aim(t, 0, 0, 0);
    }
  }

  clip(run, t) { clipToPlaypen(run, t); }            // vslot 0x20C AlpoSprite 0x00522540

  // GetFreeBallToAttachTo(attach3d, other, &ball, &angle) (vslot 0x2B4) -> [ball, angle] or null
  getFreeBallToAttachTo(run, t, attach3d, other) {
    const fb = this.constructor.FREE_BALL;
    if (fb === null) return null;
    if (attach3d === 1) {
      const [o, hit, miss] = fb[0];
      return other === o ? hit : miss;
    }
    return fb[1];
  }

  // GetSnapToUBall 0x00569F20 (vslot 0x318)
  snapUBall(t) { return this.getAdj(t, 2) === 0x12 ? 0x13 : 3; }
  petSnapPoint(t, pet) { return petBallPoint(pet, this.snapUBall(t)); }

  // GetToyDistFromPetMouth 0x005698D0 (vslot 0x308)
  toyDistFromPetMouth(run, t, pet) {
    const [x, y] = this.body(t).ballOffset(this.constructor.MOUTH_BALL);
    const [mx, my] = this.petSnapPoint(t, pet);
    return ftolSqrt((x - mx) ** 2 + (y - my) ** 2);
  }

  // GetHandDistFromPetMouth 0x00569980 (vslot 0x30C)
  handDistFromPetMouth(run, t, pet) {
    const [x, y] = cursorPoint(run), [mx, my] = this.petSnapPoint(t, pet);
    return ftolSqrt((x - mx) ** 2 + (y - my) ** 2);
  }

  // GetHandDistFromHandBall 0x00569A20 (vslot 0x310)
  handDistFromHandBall(run, t) {
    const [x, y] = this.body(t).ballOffset(this.constructor.HAND_BALL), [cx, cy] = cursorPoint(run);
    return ftolSqrt((x - cx) ** 2 + (y - cy) ** 2);
  }

  // ToySprite3D::FindClosestPet 0x00569400 (vslot 0x2F8)
  findClosestPet(run, t) {
    const pets = [];
    getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
    let best = null, bd = 0x7fffffff;
    for (const q of pets) {
      if (!q.pet || !q.pet.xb) continue;     // PORT: a stand-in pet without ballz
      const d = this.toyDistFromPetMouth(run, t, q);
      if (d < bd) { best = q; bd = d; }
    }
    return best;
  }

  // PutToyInMouth 0x00569540 (vslot 0x2FC)
  putToyInMouth(run, t, pet) {
    const b = this.body(t);
    const [tx, ty] = b.ballOffset(this.constructor.MOUTH_BALL), [px, py] = this.petSnapPoint(t, pet);
    const r = t.rect, dx = px - tx, dy = py - ty;
    b.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  }

  // PutToyInHand 0x00569610 (vslot 0x300)
  putToyInHand(run, t) {
    const b = this.body(t);
    const [tx, ty] = b.ballOffset(this.constructor.HAND_BALL), [cx, cy] = cursorPoint(run);
    const r = t.rect, dx = cx - tx, dy = cy - ty;
    b.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  }

  // AlignHeldToyToPet / AlignToPet (+0x3CAC 3): the roll / tilt aims
  aimRollTilt(t, dx, dy) {
    const b = this.body(t);
    const c5 = cos5(b.vm.nbs.rot);
    const ln = ftolSqrt(c5 * c5 + dy * dy);
    if ((ln === 0 && dx === 0) || (c5 === 0 && dy === 0)) return;
    const a1 = (dx || ln) ? angle256(ln, dx) : 0;
    const a2 = (dy || c5) ? angle256(c5, dy) : 0;
    b.aim(F_ROLL, a1 - 0x40);
    b.aim(F_TILT, a2);
  }

  // AlignHeldToyToPet 0x005696B0 (vslot 0x304)
  alignHeldToyToPet(run, t, pet) {
    const [px, py] = this.petSnapPoint(t, pet), [mx, my] = cursorPoint(run);
    this.aimRollTilt(t, px - mx, my - py);
    this.putToyInHand(run, t);
  }

  // ToySprite3D::AlignToPoints(bs, p1, p2, AlignToyPoints *) 0x00569AA0 (vslot 0x314)
  alignToPoints(run, t, p1, p2, st = null) {
    st = st ?? alignStruct(0, 0, 1, 0);
    const C = this.constructor, b = this.body(t), vm = b.vm, xb = b.xb, nbs = vm.nbs;
    const ballA = st.ballA >= 0 ? st.ballA : C.MOUTH_BALL;
    const ballB = st.ballB >= 0 ? st.ballB : C.HAND_BALL;
    let aRot = C.AIMS_1DE8[0], aRoll = C.AIMS_1EA0[0], aTilt = C.AIMS_1F58[0];
    if (st.aims[0] !== NO_AIM) aRot = st.aims[0];
    if (st.aims[1] !== NO_AIM) aRoll = st.aims[1];
    if (st.aims[2] !== NO_AIM) aTilt = st.aims[2];
    const mx = st.max >= 0 ? st.max : C.MAX_STRETCH;
    const { a0, a1, a12, a13 } = st;
    if (p1[0] === p2[0] && p1[1] === p2[1]) return;
    for (const i of [F_PREROT, F_PREROLL, F_PRETILT]) vm.fudgers[i].aimOff = 0;
    b.aim(F_PREROT, aRot);
    b.aim(F_PREROLL, aRoll);
    b.aim(F_PRETILT, aTilt);
    nbs.scale_xyz[2] = 0;
    const dy = p2[1] - p1[1], dx = p2[0] - p1[0];
    nbs.roll = (dy || dx) ? roundHalfAway(Math.atan2(dx, dy) * 256.0 / TWO_PI) : 0;
    const points = () => {
      xb.getCartesian(nbs);
      const R = nbs.bounds.slice(0, 4);
      return [R, ballPoint(xb, nbs, R, ballA), ballPoint(xb, nbs, R, ballB)];
    };
    for (let k = 0; k < 2; k++) {
      const [, pa, pb] = points();
      if (a0 || a1) {
        const d = xround(Math.sqrt((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2));
        const ln = Math.min(roundHalfAway(Math.sqrt((p1[0] - p2[0]) ** 2 + (p1[1] - p2[1]) ** 2)), mx);
        if (d !== 0) {
          const ps = nbs.pet_scale;
          const s = cdivT((ps + nbs.scale_xyz[2]) * ln, d) - ps;
          nbs.scale_xyz[2] = s;
          if (!a0 && s > 0) nbs.scale_xyz[2] = 0;
          if (!a1 && nbs.scale_xyz[2] < 0) nbs.scale_xyz[2] = 0;
        }
      }
    }
    const [R, pa, pb] = points();
    let mvx, mvy;
    if (!a12) {
      if (!a13) {
        mvx = cdivT((p2[0] - pb[0]) + (p1[0] - pa[0]), 2);
        mvy = cdivT((p1[1] - pa[1]) + (p2[1] - pb[1]), 2);
      } else { mvx = p2[0] - pb[0]; mvy = p2[1] - pb[1]; }
    } else if (!a13) { mvx = p1[0] - pa[0]; mvy = p1[1] - pa[1]; }
    else { mvx = 0; mvy = 0; }
    b.setDrawRect([R[0] + mvx, R[1] + mvy, R[2] + mvx, R[3] + mvy]);
    vm.cbs = copyBallState(nbs);
  }

  // ToySprite3D::RunUpdateTugging 0x00568CB0 (vslot 0x2F0)
  runUpdateTugging(run, t) {
    const g = grabbing(t);
    if (g === null) return;
    const v = t.vars, C = this.constructor;
    if (g === CURSOR) {
      let pet = v.s3CA8 || null;             // (0 / false: NULL, as goalinfant writes it)
      const cur = cursorPoint(run);
      if (pet !== null) {
        this.aim(t, C.AIMS_1F58[0], C.AIMS_1DE8[0], C.AIMS_1EA0[0]);
        if (C.STRETCH) this.alignToPoints(run, t, this.petSnapPoint(t, pet), cur, alignStruct(1, 1, 1, 0));
        else {
          this.alignHeldToyToPet(run, t, pet);
          this.putToyInMouth(run, t, pet);
        }
      } else {
        pet = this.findClosestPet(run, t);
        if (pet !== null) {
          this.alignToPoints(run, t, this.petSnapPoint(t, pet), cur, alignStruct(0, 1, 1, 0));
          this.putToyInHand(run, t);
        } else {
          v.s3364 = CURSOR;
          this.aim(t, 0);
        }
      }
    } else if (!v.s3CA8) {
      this.setAdj(t, 10, 0x28);
      this.setResting(run, t, true, false);
      this.aim(t, 0, 0, 0);
    }
    this.clip(run, t);
  }

  // ToySprite3D::AlignToPet(pet, b2, b3, b4) 0x00568FB0 (vslot 0x2F4)
  alignToPet(run, t, pet, now, head, keepRot) {
    const v = t.vars, m = v.s3CAC ?? 1, C = this.constructor;
    if (m === 2) {
      this.alignToPoints(run, t, petBallPoint(pet, 0x15), petBallPoint(pet, 0x14), alignStruct(0, 0, 0, 0));
    } else if (m === 3) {
      this.aim(t, 12, null, 0x40);
      const p1 = petBallPoint(pet, 0x14), p2 = this.petSnapPoint(t, pet);
      this.aimRollTilt(t, p2[0] - p1[0], p1[1] - p2[1]);
      this.putToyInMouth(run, t, pet);
    } else {
      const pn = pet.pet.vm.nbs, hd = head ? pn.head : [0, 0, 0];
      const x = normalizeAngle(pn.tilt + hd[1]);
      const y = keepRot ? 0x29A : normalizeAngle(pn.rot + hd[0]);
      const z = normalizeAngle(pn.roll + hd[2]);
      this.body(t).setXyzRotation(x, y, z, now);
      this.aim(t, C.AIMS_1F58[m + 1], C.AIMS_1DE8[m + 1], C.AIMS_1EA0[m + 1]);
    }
    setDirtyRect(run, pet, t.rect, false);
    setDirtyRegion(run, pet, t, false);
  }
}

// Sprite_Bone (ctor 0x005712D0; Bone, Fish Bone)
export class SpriteBone extends ToySprite3D {
  static MOUTH_BALL = 2;
  static HAND_BALL = 4;
  static FREE_BALL = [[4, [2, 0x40], [4, -0x40]], [3, 0]];   // 0x005714D0
  getRestingX(run, t, b) { return b ? 0 : boneAngle(run); }       // 0x005713B0
  getRestingY(run, t, b) { return b ? 0 : boneAngle(run); }       // 0x00571410
}

// Sprite_Stic (ctor 0x00580D20; Stick, Driftwood)
export class SpriteStic extends ToySprite3D {
  static MOUTH_BALL = 0;
  static HAND_BALL = 6;
  static FREE_BALL = [[6, [0, 0x40], [6, -0x40]], [3, 0]];   // 0x00580FF0
  getGrabbedZ(run, t) { return -0x60; }                            // 0x00580E20
  getRestingX(run, t, b) { return b ? r17(run) : boneAngle(run); } // 0x00580E30
  getRestingY(run, t, b) { return b ? r17(run) : boneAngle(run); } // 0x00580EA0
}

// Sprite_Tugs (ctor 0x00582C30): RunUpdate 0x00582D60; GetRestingZ 0x00582DD0 (1 draw)
export class SpriteTugs extends ToySprite3D {
  static MOUTH_BALL = 0xd;
  static HAND_BALL = 0x10;
  static STRETCH = 1;
  static MAX_STRETCH = 100;
  static AIMS_1F58 = [-0x40, 0, 0];
  static AIMS_1DE8 = [0, 0, 0x40];
  static AIMS_1EA0 = [0, 0, 0];
  static FREE_BALL = [[0, [4, 0x80], [0, 0]], [3, 0x40]];   // 0x00582EB0
  update(run, t) {
    ToySprite3D.prototype.update.call(this, run, t);
    this.runUpdateTugging(run, t);
  }
}

// Sprite_Milk (ctor 0x0057A5A0, grab cursor 5): RunUpdate 0x0057A690; GetRestingZ = GetGrabbedZ 0x40;
// the exe's own GetHoldPoint 0x0057A710 (the teat) is not in the DLL's vtable: AlpoSprite's there
export class SpriteMilk extends ToySprite3D {
  static MOUTH_BALL = 3;
  static HAND_BALL = 1;
  static STRETCH = 1;
  static GRAB_CURS = 5;
  static FREE_BALL = [[2, [1, 0x40], [2, -0x40]], [0, 0]];   // 0x0057A780
  getGrabbedZ(run, t) { return 0x40; }
  getRestingZ(run, t, b) { return this.getGrabbedZ(run, t); }
  update(run, t) {
    ToySprite3D.prototype.update.call(this, run, t);
    this.runUpdateTugging(run, t);
  }
}
