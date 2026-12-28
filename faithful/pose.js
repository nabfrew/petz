// Pose geometry: raw BDT frame -> per-ball screen position, radius and depth.
// JS A ball record is [x, y, z, b6, b7, b8, b9] (XPointRot3_16: s16 x3, s8 x4); x, y, z wrap to s16.

import { s16, tdiv, xround, normAngle, cosT, sinT, TWO_PI } from './petmath.js';
import { BallzHeader, checkBdt } from './ballz_data.js';
import { DEFAULT_AREAS } from './lnz.js';

// body-area table 0x005998A0 isHead (XSpeciesInfo::IsAHeadBall 0x004303C0)
export const HEAD_AREAS = new Set([8, 11, 12, 14, 15, 16, 17, 18, 20]);

// ============================================================ shape
const vlen = (v) => Math.trunc(Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]));  // 0x004342D0 _ftol(fsqrt)
const vsub = (a, b) => [s16(a[0] - b[0]), s16(a[1] - b[1]), s16(a[2] - b[2])];       // 0x00434220
function vaddInto(p, v) { p[0] = s16(p[0] + v[0]); p[1] = s16(p[1] + v[1]); p[2] = s16(p[2] + v[2]); }  // 0x004341C0
const vmid = (a, b) => [s16(tdiv(a[0] + b[0], 2)), s16(tdiv(a[1] + b[1], 2)), s16(tdiv(a[2] + b[2], 2))];  // 0x00434280
const vscale = (v, num, den) => (den ? [s16(tdiv(v[0] * num, den)), s16(tdiv(v[1] * num, den)), s16(tdiv(v[2] * num, den))] : [...v]);  // 0x00434320
function scaleAbout(balls, center, ball, pct) {      // 0x004340E0
  const c = balls[center], b = balls[ball];
  for (let k = 0; k < 3; k++) b[k] = s16(tdiv((b[k] - c[k]) * pct, 100) + c[k]);
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const CAT = {
  body_dir: [6, 3],                                          // CatzExtendBody 0x004332D0
  body_full: [3, 43, 44, 45, 46, 47, 48, 26, 25, 33, 32, 1, 0, 42, 41, 52, 53, 54, 49, 50, 51, 34, 35],
  body_half: 2,
  face_dir: [29, 37],                                        // CatzExtendFace 0x00433610
  face_list: [37, 40, 7, 31, 30, 55, 56, 4, 5, ...range(57, 62), 65, 65],
  head_center: 24,                                           // CatzEnlargeHead 0x004338E0
  ears: [[24, 9], [24, 11]],                                 // CatzExtendEars 0x00433A80
  feet: [[23, 19], [23, 20], [23, 21], [22, 16], [22, 17], [22, 18],
    [42, 52], [42, 53], [42, 54], [41, 49], [41, 50], [41, 51]],   // CatzEnlargeFeet 0x00433C10
  leg_back_mid: [26, 25],                                    // CatzExtendLegLength 0x004324C0 / 0x004316F0
  leg_back_chains: [[42, 1, 33, 26], [41, 0, 32, 25]],
  leg_back_list: [3, 43, 44, 45, 46, 47, 48],
  leg_front_mid: [39, 38],
  leg_front_chains: [[42, 64, 13, 39], [41, 63, 12, 38]],    // QUIRK: rooted at the BACK paws [ORIG-BUG OB-39]
  leg_front_list: [10, 11, 8, 9, 15, 28, 14, 27, 24, 29, 7, 40, 31, 30, 55, 56, 36, 37, 6, 4, 5, ...range(57, 62), 65, 65],
  leg_belly: 2,
  body_area: DEFAULT_AREAS[1],
};
export const DOG = {
  body_dir: [50, 49],                                        // DogzExtendBody 0x00438030
  body_full: [49, 57, 58, 59, 60, 61, 62, 0, 24, 12, 36, 19, 43, 20, 21, 22, 44, 45, 46, 40, 16],
  body_half: 48,
  face_dir: [53, 55],                                        // DogzExtendFace 0x00438360
  face_list: [55, 56, 51, 39, 15, 63, 64, 17, 41, 65, 65],
  head_center: 52,                                           // DogzEnlargeHead 0x004385E0
  ears: [[52, 5], [52, 29], [5, 6], [29, 30]],               // DogzExtendEars 0x00438780
  feet: [[37, 33], [37, 34], [37, 35], [13, 9], [13, 10], [13, 11],
    [36, 44], [36, 45], [36, 46], [12, 20], [12, 21], [12, 22]],   // DogzEnlargeFeet 0x00438A20
  leg_back_mid: [43, 19],                                    // DogzExtendLegLength 0x004371F0 / 0x004363B0
  leg_back_chains: [[36, 24, 40, 43], [12, 0, 16, 19]],
  leg_back_list: [49, 57, 58, 59, 60, 61, 62],
  leg_front_mid: [42, 18],
  leg_front_chains: [[37, 47, 31, 42], [13, 23, 7, 18]],
  leg_front_list: [1, 2, 3, 25, 26, 27, 4, 5, 6, 28, 29, 30, 32, 38, 8, 14, 52, 53, 51, 56, 39, 15, 63, 64, 54, 55, 50, 17, 41, 65, 65],
  leg_belly: 48,
  body_area: DEFAULT_AREAS[2],
};

// Catz/DogzExtendBody, Catz/DogzExtendFace (per frame).  QUIRK: L == 0 adds the raw difference. [ORIG-BUG OB-40]
function extendAlong(balls, sp, keyDir, ext, targets, half = null) {
  const [a, b] = sp[keyDir];
  let d = vsub(balls[a], balls[b]);
  const n = vlen(d);
  if (n) d = d.map((c) => s16(tdiv(c * -ext, n)));
  for (const i of targets) vaddInto(balls[i], d);
  if (half !== null) {
    d = d.map((c) => s16(tdiv(c, 2)));
    vaddInto(balls[half], d);
  }
}

function legChain(balls, chain, h, leg) {
  const [r, j1, j2, j3] = chain;
  let v1 = vsub(balls[j1], balls[r]);
  let v2 = vsub(balls[j2], balls[j1]);
  let v3 = vsub(balls[j3], balls[j2]);
  const l1 = vlen(v1), l2 = vlen(v2), l3 = vlen(v3);
  v1 = vscale(v1, l1 + h, l1);
  v2 = vscale(v2, l2 + leg, l2);
  v3 = vscale(v3, l3 + leg, l3);
  for (let k = 0; k < 3; k++) balls[j1][k] = s16(balls[r][k] + v1[k]);
  for (let k = 0; k < 3; k++) balls[j2][k] = s16(balls[j1][k] + v2[k]);
  for (let k = 0; k < 3; k++) balls[j3][k] = s16(balls[j2][k] + v3[k]);
}

// Catz/DogzExtendLegLength, one frame (raw and BallFrameEx versions).
export function extendLegLength(balls, sp, front, back) {
  const hf = tdiv(front, 5), hb = tdiv(back, 5);
  let [a, b] = sp.leg_back_mid;
  let old = vmid(balls[a], balls[b]);
  for (const ch of sp.leg_back_chains) legChain(balls, ch, hb, back);
  const dback = vsub(vmid(balls[a], balls[b]), old);
  for (const i of sp.leg_back_list) vaddInto(balls[i], dback);
  [a, b] = sp.leg_front_mid;
  old = vmid(balls[a], balls[b]);
  for (const ch of sp.leg_front_chains) legChain(balls, ch, hf, front);
  const dfront = vsub(vmid(balls[a], balls[b]), old);
  for (const i of sp.leg_front_list) vaddInto(balls[i], dfront);
  vaddInto(balls[sp.leg_belly], vmid(dfront, dback));
}

function enlargeHead(balls, sp, pct, balance, bodyArea, numBallz) {
  const k = pct - balance;
  for (let i = 0; i < numBallz; i++) if (HEAD_AREAS.has(bodyArea[i])) scaleAbout(balls, sp.head_center, i, k);
}
function extendEars(balls, sp, pct) { for (const [c, b] of sp.ears) scaleAbout(balls, c, b, pct); }
function enlargeFeet(balls, sp, pct, balance) { const k = pct - balance; for (const [c, b] of sp.feet) scaleAbout(balls, c, b, k); }

// Catz/DogzModifyRawBallzData 0x00431440 / 0x00436100 minus alignment/Move/Project.
export function modifyGroup(frames, lnz, sp) {
  const body = lnz.body_ext ?? 0, face = lnz.face_ext ?? 0, ear = lnz.ear_ext ?? 100;
  const leg = lnz.leg_ext ?? [0, 0], head = lnz.head_enlarge ?? [100, 0], feet = lnz.feet_enlarge ?? [100, 0];
  const area = lnz.body_area ?? sp.body_area;
  if (body !== 0) for (const f of frames) extendAlong(f.balls, sp, 'body_dir', body, sp.body_full, sp.body_half);
  if (leg[0] !== 0 || leg[1] !== 0) for (const f of frames) extendLegLength(f.balls, sp, leg[0], leg[1]);
  if (face !== 0) for (const f of frames) extendAlong(f.balls, sp, 'face_dir', face, sp.face_list);
  if (head[0] !== 100) for (const f of frames) enlargeHead(f.balls, sp, head[0], head[1], area, lnz.num_ballz ?? f.balls.length);
  if (ear !== 100) for (const f of frames) extendEars(f.balls, sp, ear);
  if (feet[0] !== 100) for (const f of frames) enlargeFeet(f.balls, sp, feet[0], feet[1]);
}

// ============================================================ pose
function rotY(v, a) { const c = cosT(a), s = sinT(a), x = v[0], z = v[2]; v[0] = (x * c + z * s) >> 8; v[2] = (z * c - x * s) >> 8; }
function rotZ(v, a) { const c = cosT(a), s = sinT(a), x = v[0], y = v[1]; v[0] = (x * c + y * s) >> 8; v[1] = (y * c - x * s) >> 8; }
function rotX(v, a) { const c = cosT(a), s = sinT(a), y = v[1], z = v[2]; v[1] = (y * c + z * s) >> 8; v[2] = (z * c - y * s) >> 8; }

// XBallz::sRotatePoint 0x0042B7B0: a1 about Y, a2 about Z, a3 and a4 about X; each skipped when 0.
export function rotatePoint(v, a1, a2, a3, a4) {
  if (a1) rotY(v, a1);
  if (a2) rotZ(v, a2);
  if (a3) rotX(v, a3);
  if (a4) rotX(v, a4);
}
// sRotatePoint(v, b7, b8, b6, 0)
export const rotateByBall = (v, ball) => rotatePoint(v, ball[4], ball[5], ball[3], 0);

// XBallz::DoHeadRotation 0x0042B8B0: about center (if given): Z by cock, X by tilt, Y by rot.
export function headRotation(v, hp, center) {
  if (center) { v[0] -= center[0]; v[1] -= center[1]; v[2] -= center[2]; }
  if (hp[2]) rotZ(v, hp[2]);
  if (hp[1]) rotX(v, hp[1]);
  if (hp[0]) rotY(v, hp[0]);
  if (center) { v[0] += center[0]; v[1] += center[1]; v[2] += center[2]; }
}

// XBallz::CalcHalfWidth 0x0042EF50
function calcHalfWidth(scale, size, drawSmall) {
  let r = (scale * size) >> 9;
  if (drawSmall && r <= 0 && size > 0) r = 1;
  return r;
}

// BallState (0x134 bytes); keys as in ballz_pose.ball_state.
export function ballState(kw = {}) {
  return Object.assign({
    frame: 0, scale_xyz: [0, 0, 0], pet_scale: 0, leg: [0, 0], ball_scale: 0,
    rot: 0, tilt: 0, roll: 0, after_tilt: 0, after_tilt_fixed: false, head: [0, 0, 0],
    tick: 0, lid_tilt: [0, 0], eye_target: [0, 0], look_mode: 0, eye_size: [0, 0], lids: [0, 0], eye_grow: 0, blend_frame: 0, blend_pct: 0, blend_off: [0, 0, 0],
    pre: [0, 0, 0, 0], diff_a: [0, 0, 0, 0, 0], diff_b: [0, 0, 0, 0, 0], diff_norot: [false, false, false, false, false],
  }, kw);
}

const CACHE_KEYS = ['frame', 'scale_xyz', 'pet_scale', 'leg', 'ball_scale', 'rot', 'tilt', 'roll', 'after_tilt',
  'after_tilt_fixed', 'head', 'eye_size', 'eye_grow', 'blend_frame', 'blend_pct', 'blend_off', 'pre', 'diff_a',
  'diff_b', 'diff_norot', 'tick', 'lid_tilt', 'lids', 'eye_target', 'look_mode'];

export class XBallz {
  // bhdBuf: <PREFIX>.bhd; fetchBdt(g) -> Promise<ArrayBuffer> of <PREFIX><g>.bdt; L: loaded Linez.
  constructor(bhdBuf, fetchBdt, L) {
    this.bhd = new BallzHeader(bhdBuf);
    this.fetchBdt = fetchBdt;
    // the XBallzData ring: libs[0] the species library, then the
    // ones LoadAdditionalFrames chained; g0 = its first group in the global group numbering (the
    // _groups keys, FrameData's getBdt(g))
    this.libs = [{ bhd: this.bhd, g0: 0, fetchBdt }];
    this.breedLib = null;                                            // XBallzDataBase+0x178
    this.dlLib = null;                                               // XBallzDataBase+0x17C (downloaded frames)
    this.nextG0 = this.bhd.numGroups;
    const nb = this.nb = this.bhd.numBallz;                          // XBallzData+0x150
    this.L = L;
    this.species = L.species;                                        // Linez+0x18
    this.nadd = L.numAddBallz;                                       // Linez+0x0C
    const dv = new DataView(bhdBuf);
    this.bhdSizes = Array.from({ length: nb }, (_, i) => dv.getInt16(0x26 + 2 * i, true));
    // XBallz::XBallz 0x00428F30: the ZOrder state, the add group mask
    this.shade = new Array(512).fill(0);                             // +0xA220
    this.prevDz = new Array(512).fill(9999);                         // +0xAA20
    this.rezorder = true;                                            // +0x78E8
    this.groupMask = -1;                                             // +0x10C4
    this.fatness = null;                                             // +0x9214
    this.fat = new Array(512).fill(0);                               // +0x9218
    this.base = new Array(512).fill(0);                              // XBallz+0x188 (BHD s16 at +0x26)
    this._initBallSize();
    this._firstTimeBallMods();
    this._initAddedBallz();
    this.afterTiltBase = -7;                                         // +0x9A18
    this._groups = new Map();
    this.align = new Map();                                          // XBallzData+0x144
    this.buf = null;                                                 // +0x7B34
    this.cache = [null, null, null, null];                           // +0x10CC
    this.cacheIdx = 0;                                               // +0x7B2C
  }

  area(i) { return i >= 0 && i < 512 ? this.L.bodyArea[i] : 0; }

  // XBallzData::InitBallSize 0x00427CD0
  _initBallSize() { this.bhdSizes.forEach((v, i) => { this.base[i] = v; }); }

  // XBallz::ReloadLinezFile 0x00429BF0 after the Linez's contents changed; the purged groups come back through loadGroupSync / ensureFrame
  reloadLinezFile() {
    this._groups.clear();
    this.align.clear();
    this.nadd = this.L.numAddBallz;
    this._initBallSize();
    this._firstTimeBallMods();
    this._initAddedBallz();
    this.invalidateCache();
  }

  // XBallzDataBase::FirstTimeBallMods 0x00426260 (base balls only)
  _firstTimeBallMods() {
    const L = this.L;
    let k = L.headEnlargement[0] + L.headEnlargement[1];
    if (k !== 100) for (let i = 0; i < this.nb; i++) if (HEAD_AREAS.has(this.area(i))) this.base[i] = tdiv(this.base[i] * k, 100);
    k = L.feetEnlargement[0] + L.feetEnlargement[1];
    if (k !== 100) for (let i = 0; i < this.nb; i++) if ([4, 5, 6, 7].includes(this.area(i))) this.base[i] = tdiv(this.base[i] * k, 100);
  }

  // XBallz::InitAddedBallz 0x00429680 (ends in SetFatness(50, true)); the group mask and +0x78E8 stay:
  // only a changed mask asks for a full z sort (morphAddedBallz)
  _initAddedBallz() {
    this.morph = [100, ...new Array(15).fill(-1)];                   // +0x988
    this.addOff = Array.from({ length: this.nadd }, () => [0, 0, 0]);  // +0x7B38
    this.addActive = new Array(this.nadd).fill(0);                   // +0x9CC
    this.nactive = 0;                                                // +0x10C0
    this.L.addBalls.forEach((ab, k) => {
      if (ab.addGroup === 0) { this.addOff[k] = [ab.x, ab.y, ab.z]; this.base[this.nb + k] = ab.ballSize; } else {
        this.addOff[k] = [0, 0, 0];
        this.base[this.nb + k] = 0;
        this.morph[ab.addGroup] = 0;
      }
    });
    this.order = Array.from({ length: 512 }, (_, i) => i);           // +0x9A20
    this.morphAddedBallz(0, 100, true);
    this.setFatness(50, true);
  }

  // XBallz::MorphAddedBallz 0x00429D20
  morphAddedBallz(group, pct, force) {
    if (this.morph[group] === -1 || (this.morph[group] === pct && !force)) return;
    this.morph[group] = pct;
    const f = pct * 0.01;                                            // 0x00597800
    this.nactive = 0;
    this.L.addBalls.forEach((ab, k) => {
      if (ab.addGroup === group) {
        if (ab.sizeBaseBall < 0) this.base[this.nb + k] = xround(ab.ballSize * f);
        this.addOff[k] = [xround(ab.x * f), xround(ab.y * f), xround(ab.z * f)];
      }
      this.addActive[k] = this.morph[ab.addGroup];
      if (this.addActive[k] > 0 || HEAD_AREAS.has(this.area(this.nb + k))) this.nactive = k + 1;
    });
    let mask = 0;
    for (let g = 0; g < this.L.numAddGroups; g++) if (this.morph[g] > 0) mask |= 1 << g;
    if (mask !== this.groupMask) {
      const total = this.nb + this.nactive, full = this.nb + this.nadd;
      this.rezorder = true;
      for (let j = 0; j < total; j++) {
        const e = this.order[j];
        if (e >= total) {
          for (let m = total; m < full; m++) {
            if (this.order[m] < total) { this.order[j] = this.order[m]; this.order[m] = e; break; }
          }
        }
      }
    }
    this.groupMask = mask;
  }

  // XBallz::SetFatness 0x0042C670
  setFatness(fat, force = false) {
    if (fat === this.fatness && !force) return;
    this.fatness = fat;
    const L = this.L, n = this.nb + this.nadd;
    for (let i = 0; i < n; i++) this.fat[i] = L.sizeDiff[i];
    if (fat === 50) return;
    for (let i = 0; i < n; i++) {
      if (fat < 50) { const t = L.thin[i]; this.fat[i] += t - tdiv(t * fat, 50); } else { const t = L.fat[i]; this.fat[i] += t - tdiv((100 - fat) * t, 50); }
    }
  }

  // -------------------------------------------------- raw frames
  // XBallzDataBase::LoadAdditionalFrames 0x00428710: a new XBallzData on the same base; numBallz
  // must be the base's (else error 9); XDLink::AttachTo(*base->next) 0x004032C0: inserted after
  // the base's next link.  bhdBuf: its <PREFIX>.bhd (found through the pet's library list: pet.js);
  // fetchBdt(g) its <PREFIX><g>.bdt (g local); extra fields (dir, prefix) are kept on the lib.
  // Its catch (0x004288A7): the new XBallzData deleted, "#### WARNING: LoadAdditionalFrames failed:"
  // logged (`log`: an array the messages go to; `name`: the resource path), rethrown.
  loadAdditionalFrames(bhdBuf, fetchBdt, extra = {}, log = null, name = null) {
    let bhd;
    const stem = name ? name.replace(/\//g, '\\').split('\\').pop().replace(/\.[^.]*$/, '') : '?';
    try {
      if (!bhdBuf) throw new Error(name);                              // error 4 (XReallyLoadFromResource)
      bhd = new BallzHeader(bhdBuf, `${stem}.bhd`);
    } catch (e) {
      if (log) {
        const dir = name.replace(/\//g, '\\').split('\\').slice(0, -1).join('\\') + '\\';
        log.push(e.message, `#### WARNING: LoadAdditionalFrames failed:\n#### "${dir}${stem}.bhd"`);
      }
      throw e;
    }
    if (bhd.numBallz !== this.nb) throw new Error(`numBallz ${bhd.numBallz} != ${this.nb} (error 9)`);
    const lib = Object.assign({ bhd, g0: this.nextG0, fetchBdt }, extra);
    this.nextG0 += bhd.numGroups;
    this.libs.splice((1 % this.libs.length) + 1, 0, lib);
    return lib;
  }

  // XBallzDataBase::LoadBreedFrames 0x00428B80 (the breed DLL's InitPet: Bunny "\PtzFiles\cat\bn\BN.bhd"):
  // the previous +0x178 deleted, then LoadAdditionalFrames -> +0x178.
  loadBreedFrames(bhdBuf, fetchBdt, extra = {}) {
    if (this.breedLib) { this.libs.splice(this.libs.indexOf(this.breedLib), 1); this.breedLib = null; }
    this.breedLib = this.loadAdditionalFrames(bhdBuf, fetchBdt, extra);
    return this.breedLib;
  }

  // XBallzDataBase::LoadDownloadedFrames 0x00428B40 (LoadDownloadedScripts with loadFrames): as
  // loadBreedFrames for +0x17C.
  loadDownloadedFrames(bhdBuf, fetchBdt, extra = {}, log = null, name = null) {
    this.unloadDownloadedFrames();
    this.dlLib = this.loadAdditionalFrames(bhdBuf, fetchBdt, extra, log, name);
    return this.dlLib;
  }

  // +0x17C deleted (its ring link detached; UnloadDownloadedScripts 0x00458457)
  unloadDownloadedFrames() {
    if (this.dlLib) { this.libs.splice(this.libs.indexOf(this.dlLib), 1); this.dlLib = null; }
  }

  // XBallzData::_GetRealData 0x004275B0 (f, false): the first library in the ring holding frame f, or null
  realData(f) {
    for (const lib of this.libs) if (f >= lib.bhd.firstFrame && f < lib.bhd.firstFrame + lib.bhd.numFrames) return lib;
    return null;
  }

  libOfGroup(g) {
    for (const lib of this.libs) if (g >= lib.g0 && g < lib.g0 + lib.bhd.numGroups) return lib;
    throw new Error(`no ballz group ${g}`);
  }

  get groupCount() { return this.nextG0; }

  // the global group number of frame f (GetRawFramePtr: error 0x24 when no library holds it)
  groupOfFrame(f) {
    const lib = this.realData(f);
    if (!lib) throw new Error(`frame ${f} in no ballz library (error 0x24)`);
    return lib.g0 + lib.bhd.groupOf(f - lib.bhd.firstFrame);
  }

  // Load (and ModifyRawBallzData) the BDT group of frame f; raw_frame() needs it loaded.
  async ensureFrame(f) {
    const g = this.groupOfFrame(f);
    if (this._groups.has(g)) return;
    const lib = this.libOfGroup(g);
    const buf = await lib.fetchBdt(g - lib.g0);
    checkBdt(buf);
    if (this._groups.has(g)) return;
    const frames = this._readGroup(g, buf);
    this._modifyRaw(frames);
    this._groups.set(g, frames);
  }

  // Load every group GetCartesianCoordinates may touch for state st.
  async prepare(st) {
    await this.ensureFrame(st.frame);
    if (st.blend_pct) await this.ensureFrame(st.blend_frame);
    for (let l = 0; l < 5; l++) {
      const fa = st.diff_a[l], fb = st.diff_b[l];
      if (fa >= 0 && fb >= 0 && fa !== fb && this.realData(fa) && this.realData(fb)) { await this.ensureFrame(fa); await this.ensureFrame(fb); }
    }
  }

  _readGroup(g, d) {
    const lib = this.libOfGroup(g), lg = g - lib.g0;
    const b = lib.bhd, v = new DataView(d), nb = this.nb;
    const start = lg ? b.groupEnd[lg - 1] : 0;
    const frames = [];
    for (let fi = start; fi < b.groupEnd[lg]; fi++) {
      const off = b.frameOffset[fi];
      const hdr = [];
      for (let i = 0; i < 7; i++) hdr.push(v.getInt16(off + 2 * i, true));
      const balls = [];
      for (let i = 0; i < nb; i++) {
        const p = off + 14 + 10 * i;
        balls.push([v.getInt16(p, true), v.getInt16(p + 2, true), v.getInt16(p + 4, true),
          v.getInt8(p + 6), v.getInt8(p + 7), v.getInt8(p + 8), v.getInt8(p + 9)]);
      }
      let p = off + 14 + 10 * nb;
      const m = v.getInt16(p, true);
      const mods = [];
      for (let k = 0; k < m; k++) mods.push([v.getInt16(p + 2 + 4 * k, true), v.getInt16(p + 4 + 4 * k, true)]);
      frames.push({ hdr, balls, mods, index: b.firstFrame + fi });
    }
    return frames;
  }

  // XBallzData::GetRawFramePtr 0x00427630 (group loaded by ensureFrame, or by loadGroupSync(g)
  // when the owner set one: scriptvm.js FrameData)
  rawFrame(f) {
    const g = this.groupOfFrame(f);
    let grp = this._groups.get(g);
    if (!grp && this.loadGroupSync) { this.loadGroupSync(g); grp = this._groups.get(g); }
    if (!grp) throw new Error(`BDT group ${g} (frame ${f}) not loaded`);
    const lib = this.libOfGroup(g), lg = g - lib.g0;
    const start = lg ? lib.bhd.groupEnd[lg - 1] : 0;
    return grp[f - lib.bhd.firstFrame - start];
  }

  // XBallzData::ModifyRawBallzData 0x004261E0
  _modifyRaw(frames) {
    const L = this.L;
    if (this.species === 1 || this.species === 2) {
      this._updateAlignment(frames);
      const shape = { body_ext: L.bodyExtension, face_ext: L.faceExtension, ear_ext: L.earExtension,
        leg_ext: [...L.legExtension], head_enlarge: [...L.headEnlargement], feet_enlarge: [...L.feetEnlargement],
        body_area: L.bodyArea.slice(0, this.nb), num_ballz: this.nb };
      modifyGroup(frames, shape, this.species === 1 ? CAT : DOG);
    } else if (this.species !== 0) return;
    if (L.moves.length) this._moveBallz(frames);
    if (L.projectBalls.length) this._projectBallz(frames);
  }

  // Catz/DogzUpdateAlignmentList 0x00431550 / 0x00436210
  _updateAlignment(frames) {
    const [a, c] = this.species === 1 ? [3, 36] : [49, 54];
    for (const fr of frames) {
      const bl = fr.balls;
      const dx = bl[a][0] - bl[c][0], dz = bl[a][2] - bl[c][2];
      let v = (dx === 0 && dz === 0) ? 9999 : xround(Math.atan2(dz, dx) * 256.0 / TWO_PI);
      if (dz * dz + dx * dx < 500) v = 9999;
      this.align.set(fr.index, v);
    }
  }

  // XBallzData::MoveBallz 0x00426520
  _moveBallz(frames) {
    for (const fr of frames) {
      const bl = fr.balls;
      for (const m of this.L.moves) {
        const v = [m.x, m.y, m.z];
        rotateByBall(v, bl[m.key2]);
        const p = bl[m.ball];
        p[0] = s16(p[0] + v[0]); p[1] = s16(p[1] + v[1]); p[2] = s16(p[2] + v[2]);
      }
    }
  }

  _project(bl, a, b, pct) {
    const A = bl[a], B = bl[b];
    for (let c = 0; c < 3; c++) B[c] = s16(A[c] + tdiv((B[c] - A[c]) * pct, 100));
  }

  // XBallzData::ProjectBallz 0x00426370
  _projectBallz(frames) {
    for (const fr of frames) {
      for (const pb of this.L.projectBalls) {
        const a = pb.stationary, b = pb.projected;
        if (a < this.nb && b < this.nb) this._project(fr.balls, a, b, pb.amount);
      }
    }
  }

  // XBallzData::CheckAlignment 0x00427F60
  checkAlignment(f1, f2) {
    this.rawFrame(f1);
    this.rawFrame(f2);
    const a = this.align.has(f1) ? this.align.get(f1) : 9999, b = this.align.has(f2) ? this.align.get(f2) : 9999;
    return a === 9999 || b === 9999 ? 0 : a - b;
  }

  _toBuf(fin) {
    if (fin !== this.buf) this.buf = { hdr: [...fin.hdr], balls: fin.balls.map((x) => [...x]), mods: [], index: fin.index };
    return this.buf;
  }

  // XBallz::GenerateDiffFrame 0x0042B060
  generateDiff(fin, fa, fb, norot) {
    const A = this.rawFrame(fa), B = this.rawFrame(fb);
    const out = this._toBuf(fin);
    const L = this.L, nb = this.nb;
    const S = new Array(512).fill(0), T = new Array(512).fill(0), U = new Array(512).fill(0);
    for (const [bi, dv] of A.mods) S[bi] -= dv;
    for (const [bi, dv] of B.mods) S[bi] += dv;
    const kb = L.keyBalls, t1 = kb.tongue1, t2 = kb.tongue2, jaw = kb.jaw;
    if (L.hasJaw) {
      S[t1] = Math.max(S[t1], 0); S[t2] = Math.max(S[t2], 0);
      U[t1] = S[t1]; U[t2] = S[t2];
      T[t1] = T[t2] = 0;
    }
    for (const [bi, dv] of fin.mods) {
      if (this.area(bi) === 16) { T[bi] = dv >= 0 ? dv : 0; S[bi] = S[bi] > T[bi] ? S[bi] : T[bi]; } else S[bi] += dv;
    }
    for (let i = 0; i < nb; i++) {
      const d = [0, 1, 2].map((c) => B.balls[i][c] - A.balls[i][c]);
      if (d[0] === 0 && d[1] === 0 && d[2] === 0) continue;
      if (!norot) rotateByBall(d, out.balls[i]);
      const p = out.balls[i];
      p[0] = s16(p[0] + d[0]); p[1] = s16(p[1] + d[1]); p[2] = s16(p[2] + d[2]);
    }
    if (L.hasJaw && (S[t1] > 0 || S[t2] > 0)) {
      for (const i of [t1, t2]) {
        const fj = fin.balls[jaw];
        const v1 = [0, 1, 2].map((c) => fin.balls[i][c] - fj[c]);
        let d = [0, 1, 2].map((c) => B.balls[i][c] - A.balls[jaw][c]);
        if (!norot) rotateByBall(d, out.balls[jaw]);
        const w = U[i] + T[i];
        if (w > 0) { const k = tdiv(U[i] * 100, w); d = [0, 1, 2].map((c) => v1[c] + tdiv((d[c] - v1[c]) * k, 100)); }
        const rec = [...fin.balls[jaw]];
        out.balls[i] = [s16(rec[0] + d[0]), s16(rec[1] + d[1]), s16(rec[2] + d[2]), ...rec.slice(3)];
      }
    }
    out.mods = [];
    for (let i = 0; i < nb; i++) if (S[i] !== 0) out.mods.push([i, s16(S[i])]);
    return out;
  }

  // XBallz::GenerateBlendFrame 0x0042AC60
  generateBlend(fin, st) {
    const w = st.blend_pct;
    const A = this.rawFrame(st.frame), B = this.rawFrame(st.blend_frame);
    const out = this._toBuf(fin);
    const off = st.blend_off;
    const ang = normAngle(this.checkAlignment(st.frame, st.blend_frame));
    for (let i = 0; i < this.nb; i++) {
      const b = B.balls[i].slice(0, 3);
      if (ang) {
        const c = cosT(ang), s = sinT(ang), bx = b[0], bz = b[2];
        b[2] = s16((c * bz - s * bx) >> 8);
        b[0] = s16((bz * s + c * bx) >> 8);
      }
      const a = A.balls[i], p = out.balls[i];
      for (let c = 0; c < 3; c++) p[c] = s16(tdiv((b[c] + off[c]) * (100 - w) + a[c] * w, 100));
    }
    out.mods = [];
    return out;
  }

  // XBallz::CalcAfterTilt 0x0042B9E0
  calcAfterTilt(rot, frame) {
    const base = this.afterTiltBase;
    if (base === 0) return 0;
    let a = rot;
    const chest = this.L.keyBalls.chest;
    if (chest >= 0) {
      const v = [0, 0, 100];
      rotateByBall(v, frame.balls[chest]);
      if (v[0] || v[2]) a = rot + xround(Math.atan2(v[0], v[2]) * 256.0 / TWO_PI);
    }
    a = normAngle(a);
    if (a > 0) return base + tdiv(Math.abs(0x40 - a), -10);
    return base + tdiv(Math.abs(a + 0x40), -10);
  }

  _stateKey(st) { return JSON.stringify(CACHE_KEYS.map((k) => st[k])); }
  invalidateCache() { this.cache = [null, null, null, null]; }

  // XBallz::GetCartesianCoordinates 0x0042BBF0 (4-slot cache keyed on BallState bytes 0..0xE3;
  // the key is taken BEFORE CalcAfterTilt writes +0x4C).
  getCartesian(st) {
    const key = this._stateKey(st);
    for (let j = 0; j < 4; j++) {
      const c = this.cache[j];
      if (c && c[0] === key) {
        const fx = c[1];
        st.bounds = st.bounds || [0, 0, 0, 0, 0, 0, 0];
        st.bounds[0] = fx.bbox[0]; st.bounds[1] = fx.bbox[1]; st.bounds[2] = fx.bbox[3]; st.bounds[3] = fx.bbox[4];
        return fx;
      }
    }
    this.cacheIdx = this.cacheIdx < 3 ? (this.cacheIdx + 1) & 3 : 0;
    const fx = this._computeCartesian(st);
    this.cache[this.cacheIdx] = [key, fx];
    return fx;
  }

  _computeCartesian(st) {
    const L = this.L, nb = this.nb, total = nb + this.nactive;
    let fr = this.rawFrame(st.frame);
    for (let l = 0; l < 5; l++) {
      const fa = st.diff_a[l], fb = st.diff_b[l];
      // GetCartesianCoordinates 0x0042BD22: both frames in a library (_GetRealData(f, false))
      if (fa >= 0 && fb >= 0 && fa !== fb && this.realData(fa) && this.realData(fb)) fr = this.generateDiff(fr, fa, fb, st.diff_norot[l]);
    }
    if (st.blend_pct) fr = this.generateBlend(fr, st);
    const balls = [...fr.balls.map((x) => [...x]), ...Array.from({ length: this.nactive }, () => [0, 0, 0, 0, 0, 0, 0])];
    // DoSpeciesSpecificMods 0x00426680
    if (st.leg[0] || st.leg[1]) {
      if (this.species === 1) extendLegLength(balls, CAT, st.leg[0], st.leg[1]);
      else if (this.species === 2) extendLegLength(balls, DOG, st.leg[0], st.leg[1]);
    }
    // add balls
    for (let k = 0; k < this.nactive; k++) {
      const p = balls[nb + k];
      if (this.addActive[k] <= 0) { p[0] = p[1] = p[2] = 0x5000; continue; }
      const base = balls[L.addBalls[k].base];
      for (let c = 0; c < 7; c++) p[c] = base[c];
      const off = this.addOff[k];
      if (off[0] || off[1] || off[2]) {
        const v = [...off];
        rotateByBall(v, base);
        p[0] = s16(p[0] + v[0]); p[1] = s16(p[1] + v[1]); p[2] = s16(p[2] + v[2]);
      }
    }
    if (L.projectUsesAddBalls) {
      for (const pb of L.projectBalls) {
        const a = pb.stationary, b = pb.projected;
        if (b >= nb || a >= nb) this._project(balls, a, b, pb.amount);
      }
    }
    const neck = L.keyBalls.neck;
    for (let i = 0; i < total; i++) {
      if (HEAD_AREAS.has(this.area(i)) && (i < nb || this.addActive[i - nb] > 0)) {
        const v = balls[i].slice(0, 3);
        headRotation(v, st.head, balls[neck].slice(0, 3));
        balls[i][0] = s16(v[0]); balls[i][1] = s16(v[1]); balls[i][2] = s16(v[2]);
      }
    }
    if (!st.after_tilt_fixed) st.after_tilt = this.calcAfterTilt(st.rot, fr);
    const sx = st.scale_xyz[0] + st.pet_scale, sy = st.scale_xyz[1] + st.pet_scale, sz = st.scale_xyz[2] + st.pet_scale;
    const pre = st.pre, hasPre = pre.some((x) => x);
    const drawSmall = L.drawSmallBalls !== 0;
    const radii = new Array(total).fill(0);
    let v = [0, 0, 0];
    for (let i = 0; i < total; i++) {
      let r;
      if (i >= nb && this.addActive[i - nb] <= 0) {
        v[0] = v[1] = 0x5000;                 // z keeps the previous ball's value (stale local)
        r = 0;
      } else {
        const p = balls[i];
        v = [(p[0] * sx) >> 8, (p[1] * sy) >> 8, (p[2] * sz) >> 8];
        if (hasPre) rotatePoint(v, pre[0], pre[2], pre[1], pre[3]);
        rotatePoint(v, st.rot, st.roll, st.tilt, st.after_tilt);
        r = calcHalfWidth(st.ball_scale, this.base[i] + this.fat[i], drawSmall);
      }
      radii[i] = s16(r);
      balls[i][0] = s16(v[0]); balls[i][1] = s16(v[1]); balls[i][2] = s16(v[2]);
    }
    this._dynamicBallSizeMods(st, fr, radii);
    const mn = [9999, 9999, 9999], mx = [-9999, -9999, -9999];
    for (let i = 0; i < total; i++) {
      if (i >= nb && this.addActive[i - nb] <= 0) continue;
      if (L.omit[i]) continue;
      const r = radii[i];
      for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], balls[i][c] - r); mx[c] = Math.max(mx[c], balls[i][c] + r); }
    }
    mn[0] -= 5; mn[1] -= 5; mx[0] += 5; mx[1] += 5;
    const fx = { bbox: [s16(mn[0]), s16(mn[1]), s16(mn[2]), s16(mx[0]), s16(mx[1]), s16(mx[2])],
      rect: [mn[0], mn[1], mx[0], mx[1]], minz: mn[2], maxz: mx[2], depth: mx[2] - mn[2], balls, radii, total };
    st.bounds = [mn[0], mn[1], mx[0], mx[1], mn[2], mx[2], mx[2] - mn[2]];
    return fx;
  }

  // XBallz::DoDynamicBallSizeMods 0x0042C750
  _dynamicBallSizeMods(st, fr, radii) {
    const L = this.L, ds = L.drawSmallBalls !== 0;
    for (const [bi, dv] of fr.mods) radii[bi] = s16(calcHalfWidth(st.ball_scale, this.base[bi] + this.fat[bi] + dv, ds));
    const re = L.eyes.rightEye, le = L.eyes.leftEye;
    if (re >= 0) radii[re] = s16(radii[re] + st.eye_size[0]);
    if (le >= 0) radii[le] = s16(radii[le] + st.eye_size[1]);
    if (L.addBallSizeBaseUsed && this.nactive > 0) {
      for (let k = 0; k < this.nactive; k++) {
        const src = L.addBalls[k].sizeBaseBall;
        if (src >= 0) { const i = this.nb + k; radii[i] = s16(((this.base[i] * st.ball_scale) >> 8) + radii[src]); }
      }
    }
    for (let i = 0; i < radii.length; i++) radii[i] = radii[i] < 0 ? 0 : radii[i] > 0x40 ? 0x40 : radii[i];
  }

  // XBallz::ZOrder 0x0042D9C0: persistent bubble sort (far = larger z first) + z shade.
  zorder(fx, tol) {
    const L = this.L, n = fx.total;
    const z = fx.balls.map((b) => b[2]);
    const chest = L.keyBalls.chest, butt = L.keyBalls.butt;
    const haveMid = chest >= 0 && butt >= 0 && fx.depth !== 0;
    const mid = haveMid ? tdiv(z[butt] + z[chest], 2) : -1;
    const o = this.order;
    let swapped = true;
    while (swapped && n > 1) {
      swapped = false;
      for (let j = 0; j < n - 1; j++) {
        const a = o[j], b = o[j + 1];
        if (z[b] - z[a] > tol) { o[j] = b; o[j + 1] = a; swapped = true; }
      }
    }
    const f = L.zShadeSlope * 0.02 + 2.2;                           // 0x00598310, 0x00598308
    for (let i = 0; i < n; i++) {
      if (i >= this.nb && this.addActive[i - this.nb] <= 0) continue;
      if (!haveMid) continue;
      const dz = z[i] - mid;
      if (Math.abs(dz - this.prevDz[i]) > 10) {
        const s = xround((dz * 6) * f / fx.depth);
        this.shade[i] = Math.max(-6, Math.min(6, s));
        this.prevDz[i] = dz;
      }
    }
    const kb = L.keyBalls, ey = L.eyes, head = kb.head, jaw = kb.jaw;
    if (head >= 0 && ey.rightEye >= 0 && ey.leftEye >= 0 && jaw >= 0) {
      const pos = new Array(512).fill(0);
      for (let j = 0; j < n; j++) pos[o[j]] = j;
      for (const eye of [ey.leftEye, ey.rightEye]) {
        if (z[eye] < z[head] && pos[eye] < pos[head]) {
          o[pos[eye]] = head; o[pos[head]] = eye;
          const t = pos[eye]; pos[eye] = pos[head]; pos[head] = t;
        }
      }
      if (L.hasJaw && L.hasChin) {
        const seq = [jaw, kb.chin, kb.tongue1, kb.tongue2];
        for (let cnt = 1; cnt < 4; cnt++) {
          for (let q = 0; q < cnt; q++) {
            const a = seq[q], b = seq[q + 1];
            if (pos[a] > pos[b]) {
              o[pos[a]] = b; o[pos[b]] = a;
              const t = pos[a]; pos[a] = pos[b]; pos[b] = t;
            }
          }
        }
      }
    }
  }

  // XBallz::DisplayBallzFrame 0x0042E810 up to the circle draw: per-ball records in draw order.
  // origin = sprite rect left/top (screen = origin - bbox.min + ball).
  display(st, origin = [0, 0]) {
    const L = this.L;
    const fx = this.getCartesian(st);
    const ox = origin[0] - fx.bbox[0], oy = origin[1] - fx.bbox[1];
    this.zorder(fx, this.rezorder ? 0 : 4);
    this.rezorder = false;
    const ey = L.eyes, out = [];
    for (let j = 0; j < fx.total; j++) {
      const i = this.order[j];
      if (i >= this.nb && this.addActive[i - this.nb] <= 0) continue;
      const isEye = i === ey.rightEye || i === ey.leftEye;
      if (i === ey.rightIris || i === ey.leftIris) continue;
      if (L.omit[i]) continue;
      const r = fx.radii[i];
      if (r <= 0 || this.area(i) === 14) continue;
      const x = fx.balls[i][0] + ox, y = fx.balls[i][1] + oy;
      let rect = [x - r, y - r, x + r, y + r];
      if (st.eye_grow && isEye) { const g = st.eye_grow; rect = [rect[0] - g, rect[1] - g, rect[2] + g, rect[3] + g]; }
      out.push({ ball: i, x, y, z: fx.balls[i][2], r, rect, shade: this.shade[i], eye: isEye, color: L.color[i], rot: fx.balls[i].slice(3, 6) });
    }
    return [fx, out];
  }
}
