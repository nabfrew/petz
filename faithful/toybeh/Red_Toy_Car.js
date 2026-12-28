// Red Toy Car (Toyz/Red Toy Car.toy, AUTO_R1).
import { EMPTY_SPRITE } from '../goalmanager.js';
import { intoList as cursorIntoList } from '../cursorsprite.js';
import * as SS from '../spritesearch.js';
import { brainOf } from '../petsensors.js';
import { cdiv, cmod, getDrawPoint } from '../scenebeh/_engine.js';
import { setDirty } from '../xstage.js';
import { addVelocity } from './Auto-Rolling_Ball.js';
import { horizonAt, playFoleySound, playSoundIndex, playSurfaceContactSound, setDrawRect, smoothHorizonAt,
  worldBoundary } from './_foley.js';
import { GrabToy, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const VK_LEFT = 0x25, VK_UP = 0x26, VK_RIGHT = 0x27, VK_DOWN = 0x28;

const ADJ = [[2, 0], [6, 2], [7, 8], [8, 35, 11], [9, 35, 11], [0xA, 30, 5], [0x1A, 25, 11], [0x20, 75, 11],
  [0x19, 0x3C], [0x23, 0x64], [0x24, 0x3C]];
const names = (g) => ['SE', 'SW', 'NW', 'NE'].map((d) => g + d);
const GRABBED = names('Grabbed'), DROPPED = names('Dropped'), RESTING = names('Resting');
const DRIVING = names('Driving'), BEEPING = names('Beeping');
const TURNING = [[1, 'TurningSESW', 'TurningSENE'], [2, 'TurningSWNW', 'TurningSWSE'],
  [3, 'TurningNWNE', 'TurningNWSW'], [0, 'TurningNESE', 'TurningNENW']];
const STEP = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const REST = 0, FORWARD = 1, BACK = 2, FAST = 3, TURN = 4, BEEP = 5;
const TARGET = [0.0, 10.0, -10.0, 20.0, 10.0, 0.0];
const K_ACCEL = 0.5, HIT_ANGLE = [0.25, 0.75, -0.75, -0.25], K_HIT = 0.01, MANUAL = 0x14;
const PLANS = [[1, 4, 1, 4, 1, 4], [2, 4, 2, 4, 2, 4], [1, 1, 4], [3, 3, 4]];

const sid = (t) => t.sid ?? 0;
const beepKey = (t) => `${t.vars.name || t.toy} ${sid(t)}'s Beep`;
const drives = (a) => a === FORWARD || a === BACK || a === FAST;

export class T extends GrabToy {
  constructor(run, t) {
    super(run, t);
    const beep = cmod(run.rand() >> 2, 12);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s3663: false,
      s3C70: 1, s3C74: -1, s3C78: -1, s3C7C: beep, s3C80: [], s3C8C: true, s3C90: 0.0, s3C98: 0, s3C9C: false,
      s3CA0: 0, s3CA4: false, s3CAE: false, s3CB0: 0, s3CB4: cmod(run.rand() >> 2, 100) < 0x19, s3CB5: false });
  }

  // InitToyExtraCode 0x100014E0.  [ORIG-BUG OB-171]
  initExtra(run, t, first) {
    const v = t.vars;
    if (first) initAdj(this, run, t, ADJ);
    else {
      const reg = run.session?.reg;
      if (reg) v.s3C7C = reg.get(`${sid(t)}'s Beep`, v.s3C7C);
    }
    v.s3CA6 = BEEPING.map((g) => t.strip.commentIndex(g) + 1);
  }

  // the dtor 0x10001310 at shutdown (caseshelf.js destroyToys)  [ORIG-BUG OB-171]
  destroy(ob, run, t) {
    const v = t.vars;
    if (!(ob.shl.f2C && ob.shl.f30) || !(v.saveable ?? true)) return;
    if (ob.shl.f2D) ob.reg.set(beepKey(t), v.s3C7C);
    else ob.reg.delete(beepKey(t));
  }

  freed(ob, run, t) { this.destroy(ob, run, t); }          // freed in play (SceneRun.fixShouldIBeDeleted)

  getSpeed() { return 10.0; }                              // 0x100012B0

  // 0x10003250 (vslot 0x300)
  keys(run) {
    const k = run.keysDown;
    return k.has(VK_UP) || k.has(VK_DOWN) || k.has(VK_LEFT) || k.has(VK_RIGHT);
  }

  // 0x100012C0 (vslot 0x2F8)
  turned(t) {
    if (t.vars.s3CA4) { t.vars.s3CA4 = false; t.player.reset(false); }
  }

  ease(t, k) {
    const v = t.vars, s = v.s3C90;
    if (s === k) return false;
    v.s3C90 = s > k ? s - Math.min(s - k, K_ACCEL) : s + Math.min(k - s, K_ACCEL);
    return true;
  }

  push(t, group, n) { for (let i = 0; i < n; i++) t.player.pushGroup(group); }

  // 0x10002930 (vslot 0x2F4)
  plan(run, t) {
    const v = t.vars, k = run.keysDown, lst = v.s3C80;
    if (k.has(VK_UP)) { v.s3C98 = MANUAL; lst.push(FORWARD); }
    else if (k.has(VK_DOWN)) { v.s3C98 = MANUAL; lst.push(BACK); }
    else if (k.has(VK_LEFT) || k.has(VK_RIGHT)) { v.s3C98 = MANUAL; v.s3C9C = k.has(VK_LEFT); lst.push(TURN); }
    else if (v.s3C98 !== 0) { v.s3C98 -= 1; lst.push(REST); }
    else {
      const n = cmod(run.rand() >> 2, 5);
      if (n <= 3) { lst.push(...PLANS[n]); return; }
      for (let i = 0; i < 5; i++) {
        const a = cmod(run.rand() >> 2, 6);
        const b = (run.rand() >> 2) & 1;
        lst.push(a);
        if (b && a !== TURN) lst.push(a);
      }
    }
  }

  // 0x1000240D / 0x100030DC
  hit(t) {
    const v = t.vars;
    t.player.reset(false);
    v.s3C80 = [BEEP, v.s3C90 > 0.0 ? BACK : FORWARD, TURN];
    v.s3C90 = 0.0;
    v.s3C78 = -1;
    v.s3C8C = true;
    v.s3CB0 = 0;
    v.s3CAE = false;
  }

  b2b(run) { return !!run.shl?.b2B; }

  // 0x10002D50 (vslot 0x2FC)
  bump(run, t) {
    const v = t.vars;
    if (v.s3CA0 !== 0) { v.s3CA0 -= 1; return; }
    const dr = t.rect;
    const r = [dr[0] + 0x14, dr[1] + 0x28, dr[2] - 0x14, dr[3] - 0x14];
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), SS.F_AREAS, run);
    cursorIntoList(run, lst);                             // the cursor's rect is a point: it bumps into the hand too
    const q = lst.find((s) => {
      const c = s === SS.CURSOR ? run.cursorRect : s.rect;
      return s !== t && r[0] < c[2] && r[1] < c[3] && r[2] > c[0] && r[3] > c[1];
    });
    if (!q) return;
    if (SS.isPet(q) && run.tick % 14 === 0) {
      const br = brainOf(q);
      const other = br?.getOtherSuitablePet() ?? null;
      if (other !== null) {
        if ((v.s3CB4 || br.areWeAsleep()) && !this.b2b(run)) {
          playSoundIndex(run, t, 0x1E);
          run.event(t, 'petEvent', 9);
        } else if (run.percentChance(0x28) && !this.b2b(run)) br.pushEvent(0x26, EMPTY_SPRITE, other);
      }
    } else if (SS.isToy(q) && SS.getAdj(q, 8) < 100 && !this.held(run, q)) {
      let a = Math.PI * HIT_ANGLE[v.s3C70];
      a = (cmod(run.rand() >> 2, 101) - 50) * K_HIT + a;
      const qb = run.beh[q.id];
      if (qb) {
        if (!(typeof qb.getRooted === 'function' && qb.getRooted(run, q))) addVelocity(q, v.s3C90 + v.s3C90, a);
        qb.setUsed(run, q, t);
      }
      if (v.s3C98 === 0) { this.hit(t); v.s3CA0 = 0x14; }
    }
    playSoundIndex(run, t, cmod(run.rand() >> 2, 3) + 10);
  }

  // GetSpriteHoldingThis 0x005267C0 != NULL
  held(run, q) {
    if ((q.vars.s3C40 ?? null) === SS.CURSOR) return true;
    const pets = [];
    SS.getHostList(SS.areaHost(run), pets, new SS.PetzMatch(SS.M_ALL), 0, run);
    return pets.some((p) => SS.controlSprite(p) === q);
  }

  // Host RunUpdate 0x10001740
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if ((v.s3C40 ?? null) === null) this.act(run, t);
    if (v.s3CA6.includes(t.player.cur)) {
      playSoundIndex(run, t, v.s3C7C + 0x13);
      run.event(t, 'petEvent', v.s3C7C === 0xB && !this.b2b(run) ? 9 : 6);
    }
    this.engine(run, t);
    if (v.s3C90 !== 0.0 && !(v.s3C78 === TURN && v.s3C8C)) this.move(run, t);
    run.updateFilmstripAndRect(t);
  }

  // 0x10001777..0x1000205E
  act(run, t) {
    const v = t.vars, p = t.player;
    if (this.keys(run) && v.s3C98 === 0 && !v.s3C8C) v.s3C8C = true;
    if (!p.empty() && v.s3C78 >= 0) {
      const a = v.s3C78;
      if (drives(a)) this.bump(run, t);
      this.ease(t, TARGET[a]);                             // also after a hit: 0.0 -> 0.5
    }
    if (p.empty() && !v.s3C8C && v.s3C78 >= 0) {
      const a = v.s3C78, d = v.s3C70;
      if (drives(a)) v.s3C8C = true;
      else {
        this.turned(t);
        if (this.ease(t, TARGET[a])) p.pushGroup(DRIVING[d]);
        else {
          if (a === REST) this.push(t, RESTING[d], v.s3C98 !== 0 ? 1 : cmod(run.rand() >> 2, 5) + 1);
          else if (a === TURN) {
            const [k, g1, g2] = TURNING[d];
            p.pushGroup(v.s3C74 === k ? g1 : g2);
            v.s3C70 = v.s3C74;
            v.s3CA4 = true;
          } else this.push(t, BEEPING[d], cmod(run.rand() >> 2, 3) + 1);
          v.s3C8C = true;
        }
      }
    }
    if (!p.empty() || !v.s3C8C) return;
    v.s3C8C = false;
    if (this.keys(run)) v.s3C80 = [];
    if (!v.s3C80.length) this.plan(run, t);
    const a = v.s3C78 = v.s3C80.shift();
    if (a === TURN) {
      let d = v.s3C70;
      if (v.s3C98 !== 0) d += v.s3C9C ? -1 : 1;
      else d += (run.rand() >> 2) & 1 ? 1 : -1;
      v.s3C74 = (d + 4) % 4;
      run.event(t, 'petEvent', 6);
    } else if (drives(a)) {
      this.turned(t);
      this.push(t, DRIVING[v.s3C70], v.s3C98 !== 0 ? 1 : cmod(run.rand() >> 2, 5) + 1);
    }
  }

  // 0x100020DF
  engine(run, t) {
    const v = t.vars;
    if (v.s3CB0 !== 0) v.s3CB0 -= 1;
    else if (v.s3C90 === 0.0) {
      if (v.s3CAE) {
        playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 0x11);
        v.s3CAE = false;
        v.s3CB0 = 0x10;
      }
    } else if (v.s3CAE) {
      playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 0xF);
      v.s3CB0 = 0x12;
    } else {
      playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 0xD);
      v.s3CB0 = 0x10;
      v.s3CAE = true;
    }
  }

  // 0x100021F4
  move(run, t) {
    const v = t.vars;
    let [x, y] = getDrawPoint(t);
    const n = Math.trunc(v.s3C90), [sx, sy] = STEP[v.s3C70];
    x += sx * n;
    y += sy * n;
    let r = t.rect;
    const dx = x - cdiv(r[0] + r[2], 2), dy = y - cdiv(r[1] + r[3], 2);
    r = t.rect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    setDirty(t, true);
    let [L, T_, R, B] = worldBoundary(run);
    if (!v.s3BA2) T_ = horizonAt(run, x, y) - cdiv(r[3] - r[1], 2);
    let [l, top, right, b] = r, out = false;
    if (right > R) { l += R - right; right = R; out = true; }
    if (b > B) { top += B - b; b = B; out = true; }
    if (l < L) { right += L - l; l = L; out = true; }
    if (top < T_) { b += T_ - top; top = T_; out = true; }
    if (!out) return;
    setDrawRect(run, t, [l, top, right, b]);
    if (v.s3C98 === 0) {
      this.hit(t);
      playSoundIndex(run, t, cmod(run.rand() >> 2, 3) + 10);
    }
  }

  // DoPhysics 0x10001660
  doPhysics(run, t) {
    const v = t.vars;
    const [L, , R, B] = run.playpen;
    const H = smoothHorizonAt(run);
    if (run.toyServices(this).dropped(t)) {
      const [x, y] = getDrawPoint(t);
      v.s3CB5 = !(L <= x && x < R && H <= y && y < B && !(v.s3BD8 > 0.0));
    }
    if (v.s3CB5) {
      if (v.s3BD8 === 0.0 && t.rect[3] > H) v.s3CB5 = false;
      else Toy.prototype.doPhysics.call(this, run, t);
    }
  }

  // RunClicksGrabbed 0x10002740
  runClicksGrabbed(run, t, group) {
    const v = t.vars;
    toyRunClicksGrabbed(run, this, t, GRABBED[v.s3C70]);
    Object.assign(v, { s3C80: [], s3C90: 0.0, s3C78: -1, s3C8C: true });
  }

  // RunClicksDropped 0x10002790
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars;
    toyRunClicksDropped(run, this, t, DROPPED[v.s3C70], RESTING[v.s3C70]);
    Object.assign(v, { s3C80: [BEEP], s3C90: 0.0, s3C78: -1, s3C8C: true, s3CB0: 0, s3CAE: false });
  }

  // RemInHostExtraCode 0x10002D30
  remInHostExtra(run, t, grabbed, resting) {
    const g = GRABBED[t.vars.s3C70];
    Toy.prototype.remInHostExtra.call(this, run, t, g, g);
  }

  // PlayFoleySound 0x10002C50
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, cmod(run.rand() >> 2, 5));
    else if (kind === 1) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, cmod(run.rand() >> 2, 5) + 5);
    } else if (kind === 4) playSoundIndex(run, t, cmod(run.rand() >> 2, 3) + 10);
    else playFoleySound(run, t, kind, flavor);
  }
}
