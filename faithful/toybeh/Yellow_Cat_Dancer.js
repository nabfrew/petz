// Yellow Cat Dancer (Toyz/Yellow Cat Dancer.toy): the stick (Sprite_Danc) and the pom-pom on its string
// (Sprite_PPom).
import { cdiv, cmod, getDrawPoint } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';
import { hostedSetDirty, setDirtyRect } from '../hold.js';
import { addVelocity } from './Auto-Rolling_Ball.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { GrabToy, getDropped, getGrabbing, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';
import { Toy } from './_toy.js';
import { ToyHost, deleteChild, initHost } from './_toy_host.js';
import { behOf } from '../caseshelf.js';
import { setDrawPoint } from './Red_Boomerang.js';
import { initAdj } from './White_Pillow.js';
import * as X87 from '../x87.js';

const { sqrt, trunc, fround, PI } = Math;
const UP = 90, K_PHASE = 0.21, K_PULL_X = 60.0, K_PULL_Y = 10.0, K_FAR_X = 120.0, K_FAR_Y = 40.0;
const K_STOP = 0.75, K_THIRD = fround(1 / 3), K_STILL = 0.25, K_THROW = 30.0, STRING = 0xF4;

const ADJ = [[2, 0xB], [6, 4], [7, 8], [8, 0x37, 11], [9, 0x2D, 11], [10, 0x1B, 5], [0x13, 0x23, 11], [0x1A, 0xF, 11],
  [0x1B, 0x5A, 11]];
const POM_ADJ = [[2, 0xC], [4, 0x64], [6, 5], [7, 0xA], [8, 5, 11], [9, 5, 11], [10, 0x1D, 5], [0x13, 0x23, 11],
  [0x17, 0x37, 11], [0x1A, 0x4B, 11], [0x1B, 0x5A, 11]];

// fpatan(y, x), 0.0 for (0, 0)
const polar = (x, y) => (x === 0 && y === 0 ? 0.0 : X87.atan2(y, x));

let pomStrip = null;             // PPOM_Y1, loaded by preload

export class PomPom extends GrabToy {
  static nameOf() { return 'Pom-Pom'; }

  static async preload(io, run, name) {
    pomStrip ??= await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, 'PPOM_Y1');
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { name: 'Pom-Pom', clipable: false, used: true });
  }

  // InitToyResources 0x10001120
  initResources(run, t) {
    t.strip = pomStrip;
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, POM_ADJ); }        // 0x10001200

  // PlayFoleySound 0x10001330
  foley(run, t, kind, flavor) {
    if (kind === 1) playSoundIndex(run, t, cmod(run.rand() >> 2, 3));
    else playFoleySound(run, t, kind, flavor);
  }

  setUsed(run, t, who = null) { t.vars.used = true; }                            // 0x00576240

  // Sprite_PPom::RunUpdate 0x005761A0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (t.player.empty() && v.used) {
      t.player.pushGroup('UsedA');
      if (cmod(run.rand() >> 2, 5) === 0) this.foley(run, t, 1, -1);
      v.used = false;
    }
    v.f3666 = false;
    run.updateFilmstripAndRect(t);
  }
}

export class T extends ToyHost {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, grab_curs: 5, s3C70: null,
      s3C78: 0.0, s3C80: 0.0, s3C88: PI * -0.5, s3C90: 0.0, s3C98: 0.9, s3CA0: 0.0, s3CA8: 0.0,
      s3CB0: cmod(run.rand() >> 2, 20), s3CB8: [-1, -15] });
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }            // 0x10001390

  // InitToyHostStuff 0x005764C0
  initHostStuff(run, t) {
    initHost(run, t, 3, (mode, refill) => this.realFillOnce(run, t, mode, refill));
    const q = t.vars.s3C70 = this.newChild(run, t, 1);
    this.hostAdd(run, t, q);
  }

  // PlayFoleySound 0x100014B0
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, cmod(run.rand() >> 2, 3) + 3);
    } else playFoleySound(run, t, kind, flavor);
  }

  // 0x00576B70
  runClicksGrabbed(run, t, group) {
    toyRunClicksGrabbed(run, this, t, group);
    run.event(t.vars.s3C70, 'petEventFrom', 2, t.vars.s3C40 ?? null);
  }

  // 0x00576BA0
  runClicksDropped(run, t, dropped, resting) {
    toyRunClicksDropped(run, this, t, dropped, resting);
    const v = t.vars;
    run.event(v.s3C70, 'petEventFrom', v.s3BD8 < K_THROW ? 3 : 5, v.f3C50 ?? null);
  }

  // AddInHostExtraCode 0x00576C10
  addInHostExtra(run, t, hostOpen) {
    Toy.prototype.addInHostExtra.call(this, run, t, hostOpen);
    const v = t.vars;
    if ((v.f3C50 ?? null) !== null && v.add_host === 'case') run.event(v.s3C70, 'petEventFrom', 1, v.f3C50);
    if ('eopen' in v) v.eopen = hostOpen === 3 ? 3 : 0;      // Host +8: initHost was called
  }

  // RemInHostExtraCode 0x00576CC0
  remInHostExtra(run, t, grabbed, resting) {
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, resting);
    const v = t.vars, h = v.rem_host ?? null, q = v.s3C70;
    if (h === 'case' && (v.s3C40 ?? null) !== null) run.event(q, 'petEventFrom', 0, v.s3C40);
    if ((h === 'case' || h === 'closet' || (v.rem_eopen ?? 3) !== 3) && q !== null) {      // EOpen 2 and 0
      const [x, y] = getDrawPoint(t);
      v.s3C78 = x;
      v.s3C80 = y - UP;
      this.movePom(run, t);
    }
    if ('eopen' in v) v.eopen = 3;
  }

  // 0x00576DF0
  setShouldIBeDeleted(run, t) {
    const q = t.vars.s3C70;
    if (q !== null) deleteChild(run, q);
    super.setShouldIBeDeleted(run, t);
  }

  movePom(run, t) {
    const v = t.vars, q = v.s3C70;
    setDrawPoint(run, q, trunc(v.s3C78), trunc(v.s3C80));
    if (q.vars.host_toy === t) this.childSetDirty(run, t, q);
  }

  // 0x005768C2
  letGo(run, t) {
    const h = t.vars.s3320 ?? null;
    if (h === null || typeof h !== 'object') return;
    if (h.mouseObj) h.mouseObj.detachSprites();
    else if (h.pet?.brain) h.pet.brain.detachSprites(-1, 0x29A);
  }

  // Sprite_Danc::RunUpdate 0x00576510
  update(run, t) {
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) {             // Host::RunUpdate 0x0053D1B0
      if (kids[i] !== null && t.vars.eopen === 3) run.beh[kids[i].id].update(run, kids[i]);
    }
    this.alpoRunUpdate(run, t);
    if (t.vars.s3C70 !== null) this.swing(run, t);
    run.updateFilmstripAndRect(t);
  }

  swing(run, t) {
    const v = t.vars, q = v.s3C70;
    if (getGrabbing(q) !== null) {                           // the stick moving: never seen.  [ORIG-BUG OB-173]
      v.s3CB0 += K_PHASE;
      while (v.s3CB0 > PI) v.s3CB0 -= 2 * PI;
    }
    let [x, y] = getDrawPoint(t);
    let cx = x, cy = y - UP;
    v.s3CA0 = X87.cosMul(v.s3CB0, K_PULL_X) + cx;
    v.s3CA8 = X87.sinMul(v.s3CB0, K_PULL_Y) + cy;
    if (getGrabbing(q) !== null) {
      [x, y] = getDrawPoint(q);
      v.s3C78 = x; v.s3C80 = y;
      v.s3C90 = v.s3C88 = 0.0;
    }
    if (getDropped(q)) { v.s3C90 = q.vars.s3BD8; v.s3C88 = q.vars.s3BE0; }
    v.s3C78 += X87.cosMul(v.s3C88, v.s3C90);
    v.s3C80 += X87.sinMul(v.s3C88, v.s3C90);
    let dx = v.s3C78 - cx, dy = v.s3C80 - cy;
    const a80 = dx === 0 && dy === 0 ? 0.0 : X87.fpatan(dy, dx);
    let a = X87.toDouble(a80);
    const ca80 = X87.fcos(a80), sa80 = X87.fsin(a);      // 0x005767AA: the cosine of the unrounded angle
    const ex = X87.mul(ca80, K_FAR_X), ey = X87.mul(sa80, K_FAR_Y), ca = X87.toDouble(ca80), sa = X87.toDouble(sa80);
    const far = sqrt(ey * ey + ex * ex), dist = sqrt(dy * dy + dx * dx);
    if (dist > far) {
      if (getGrabbing(q) !== null) {
        addVelocity(t, dist - far, a);
        cx += ca * (dist - far);
        cy += sa * (dist - far);
        setDrawPoint(run, t, trunc(cx), trunc(cy) + UP);
        if ((v.hostPet ?? null) !== null) hostedSetDirty(run, t, true);
        this.letGo(run, t);
      }
      v.s3C90 *= K_STOP;
      cx += ca * far;
      cy += sa * far;
      v.s3C78 = cx; v.s3C80 = cy;
    }
    const vx = X87.cosMul(v.s3C88, v.s3C90), vy = X87.sinMul(v.s3C88, v.s3C90);
    dx = v.s3CA0 - v.s3C78; dy = v.s3CA8 - v.s3C80;
    a = polar(dx, dy);
    const k = sqrt(fround(dy * dy + dx * dx)) * K_THIRD;
    const nx = X87.cosMul(a, k) + vx, ny = X87.sinMul(a, k) + vy;
    v.s3C90 = sqrt(ny * ny + nx * nx) * v.s3C98;
    v.s3C88 = nx === 0 && ny === 0 ? 0.0 : polar(fround(nx), fround(ny));
    if (v.s3C90 < K_STILL) v.s3C90 = 0.0;
    else {
      this.movePom(run, t);
      behOf(run, q).setUsed(run, q, null);
      hostedSetDirty(run, t, true);                          // its own host's when a pet holds it
    }
    const r = t.rect, p = q.rect;
    setDirtyRect(run, v.hostPet ?? t, [Math.min(r[0], p[0]), Math.min(r[1], p[1]), Math.max(r[2], p[2]),
      Math.max(r[3], p[3])], false);
  }

  // Sprite_Danc::Draw 0x00576E20
  drawItems(run, t) {
    const v = t.vars, r = t.rect, q = v.s3C70;
    const out = [[t.strip, t.frame, r[0], r[1]]];
    if (q === null) return out;
    const a = [cdiv(r[0] + r[2], 2) + v.s3CB8[0], cdiv(r[1] + r[3], 2) + v.s3CB8[1]];
    const b = [trunc(v.s3C78), trunc(v.s3C80)];
    if (a[1] === b[1]) a[1] += 1;
    out.push(a[1] >= b[1] ? ['curve', a, b, STRING] : ['curve', b, a, STRING]);
    return out.concat(this.drawStacked(run, q));
  }
}

export const CLASSES = { 1: PomPom };
