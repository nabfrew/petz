// Sprite_Bowl, the exe's food / water bowl class.
import { Toy } from './_toy.js';
import { toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound, surfaceAdjAt } from './_foley.js';
import { cdiv, getDrawPoint, alpoRunAlways } from '../scenebeh/_engine.js';

export const GRABBED = ['GrabbedA', 'GrabbedB', 'GrabbedC', 'GrabbedD', 'GrabbedE', 'GrabbedF'];   // 0x006315C0
export const DROPPED = ['DroppedA', 'DroppedB', 'DroppedC', 'DroppedD', 'DroppedE', 'DroppedF'];   // 0x006315D8
export const RESTING = ['RestingA', 'RestingB', 'RestingC', 'RestingD', 'RestingE', 'RestingF'];   // 0x006315F0
export const USED = ['UsedA', 'UsedB', 'UsedC', 'UsedD', 'UsedE', 'UsedF'];                        // 0x00631608

// GetGrabbing (vslot 0x220) +0x3C40 (the cursor, or a pet: AttachSprite's SetGrabbing).
export const grabbing = (t) => t.vars.s3C40 ?? null;
// The host's +0x10C: the EOpen Host::InitHost 0x0053CC90 stores; every Area is InitHost(3, ..).
const host10C = () => 3;
// RunAlways 0x00571966 / Eat: the refill timer pick.
const refillTimer = (run, v) => (v.s3C80 ? ((run.rand() >> 2) % 0x38) + 0xE0 : ((run.rand() >> 2) % 0x70) + 0x380);

export class SpriteBowl extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Bowl ctor 0x005716F2
  // Sprite_Bowl::Sprite_Bowl 0x00571640: one rand() for the timer.
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.f365E = true;           // +0x365E holeable (0x005716E4)
    v.s3C70 = 0;              // capacity
    v.s3C74 = 100;            // amount left, percent
    v.s3C78 = 0;              // level (0 = full)
    v.b3C7C = false;          // filled
    v.s3C80 = 0;              // quick refills left
    v.s3C88 = 3;              // bite
    v.b3C8C = false;
    v.s3C84 = ((run.rand() >> 2) % 0x70) + 0x380;   // timer, 0x0057171E
  }

  // The DLL's InitToyExtraCode 0x10001120.
  initExtra(run, t, first) {
    if (first) {
      for (const [i, base, mod] of this.constructor.ADJ) this.setAdj(t, i, mod == null ? base : ((run.rand() >> 2) % mod) + base);
    }
    if (this.constructor.CAPACITY != null) t.vars.s3C70 = this.constructor.CAPACITY;
  }

  // Sprite_Bowl::RunAlways 0x005718A0 (Host +4).
  runAlways(run, t) {
    alpoRunAlways(t);
    if (grabbing(t)) return;
    const v = t.vars;
    v.s3C84 = Math.max(v.s3C84 - 1, 0);
    if (!(v.s3C70 && v.s3C78 && v.b3C7C && v.s3C84 === 0)) return;
    v.s3C78 = Math.max(v.s3C78 - 1, 0);
    v.s3C74 = cdiv((v.s3C70 - v.s3C78) * 100, v.s3C70);
    v.s3C84 = refillTimer(run, v);
    v.s3C80 = Math.max(v.s3C80 - 1, 0);
    if (host10C(run, t) === 3) t.player.pushGroup(USED[v.s3C78]);
  }

  // Sprite_Bowl::RunUpdate 0x00571A00 (Host +8).
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const g = grabbing(t);
    if (t.player.empty() && g !== null && (g === 'cursor' || (t.vars.s3320 ?? null) !== null)) {
      t.player.pushGroup(GRABBED[t.vars.s3C78]);
    }
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Bowl::SetUsed 0x00571AD0 (vslot 0x278): stack empty -> Used[level], Resting[level]; foley(1, -1)
  setUsed(run, t, who = null) {
    const p = t.player;
    if (p.empty()) {
      const lv = t.vars.s3C78;
      p.pushGroup(USED[lv]);
      p.pushGroup(RESTING[lv]);
    }
    this.foley(run, t, 1, -1);
  }

  // Sprite_Bowl::RemInHostExtraCode 0x00571DE0 (vslot 0x204): ToySprite's with Grabbed / Resting[level]
  // Sprite_Bowl::AddInHostExtraCode 0x00571D40: the case / a closet (adj[0] 4 or 5; the port's
  // t.vars.add_host) -> refilled unless filled; catnip (adj[7] 6) -> adj[17] = 0
  // Sprite_Bowl::SetRush(n) 0x00571B30 (vslot 0x2F4; a spray bottle's mist calls it with 3): ONE rand()
  setRush(run, t, n) {
    const v = t.vars;
    if (!v.b3C7C) return 0;
    if (t.player.empty()) t.player.pushGroup(USED[v.s3C78]);
    v.s3C80 = Math.min(v.s3C78, n);
    v.s3C84 = Math.min(v.s3C84, refillTimer(run, v));
    return v.s3C80;
  }

  addInHostExtra(run, t, hostOpen) {
    if (t.vars.add_host === 'case' || t.vars.add_host === 'closet') {
      const v = t.vars;
      if (!v.b3C7C) { v.s3C74 = 100; v.s3C78 = 0; }
      if (this.getAdj(t, 7) === 6) this.setAdj(t, 17, 0);
    }
    Toy.prototype.addInHostExtra.call(this, run, t, hostOpen);
  }

  // Sprite_Bowl::RunClicksGrabbed 0x00571A90 / RunClicksDropped 0x00571AB0
  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, GRABBED[t.vars.s3C78]); }
  runClicksDropped(run, t, dropped, resting) {
    const lv = t.vars.s3C78;
    toyRunClicksDropped(run, this, t, DROPPED[lv], RESTING[lv]);
  }

  remInHostExtra(run, t, grabbed, resting) {
    const lv = t.vars.s3C78;
    Toy.prototype.remInHostExtra.call(this, run, t, GRABBED[lv], RESTING[lv]);
  }

  // -- the eating pet (vslots 0x254..0x260, 0x2F8 / 0x2FC; goalsolo.js) ------------------------
  // Sprite_Bowl::GetEatenSize 0x00571760 (vslot 0x254): the amount left +0x3C74.
  getEatenSize(run, t) { return t.vars.s3C74; }

  // Sprite_Bowl::GetFullyEatenSize 0x005717B0 (vslot 0x260): the bite +0x3C88 (3).
  getFullyEatenSize(run, t) { return t.vars.s3C88; }

  // Sprite_Bowl::Eat 0x00571C00 (vslot 0x258) -> bool. A capacity (+0x3C70, the food bowls' 5):
  // left = max(left - bite, 0); left != 0 -> level = capacity - left / (100 / capacity) - 1 (C
  // divisions), left == 0 -> level = capacity; returns left == 0. No capacity (the water bowls):
  // nothing changes, returns false. Then, either way, the timer +0x3C84 = refillTimer (ONE rand():
  // +0x3C80 is read, not decremented) and, the frame stack empty, PushGroup(Used[level]).
  eat(run, t) {
    const v = t.vars;
    let cap = v.s3C70;
    let done = false;
    if (cap) {
      let left = v.s3C74 - v.s3C88;
      left = left > 0 ? left : 0;
      v.s3C74 = left;
      if (left) cap = cap - cdiv(left, cdiv(100, cap)) - 1;
      v.s3C78 = cap;
      done = left === 0;
    }
    v.s3C84 = refillTimer(run, v);
    if (t.player.empty()) t.player.pushGroup(USED[v.s3C78]);
    return done;
  }

  // Sprite_Bowl::GetEatOffset(int) 0x00571CE0 (vslot 0x25C) -> [x, y]: a clamped to [-50, 50] (min
  // first, then max), x = -(a / 4) (C division), y = -5.
  getEatOffset(a) {
    a = a < 0x32 ? a : 0x32;
    a = a > -0x32 ? a : -0x32;
    return [0 - cdiv(a, 4), -5];                       // 0 - : no -0
  }

  // Sprite_Bowl::GetMedicated 0x005717C0 (vslot 0x2F8): byte +0x3C8C (ctor 0).
  getMedicated(run, t) { return t.vars.b3C8C; }

  // Sprite_Bowl::SetMedicated(bool) 0x005717D0 (vslot 0x2FC): byte +0x3C8C.
  setMedicated(run, t, on) { t.vars.b3C8C = !!on; }

  // The DLL's PlayFoleySound (0x10001250 water / 0x10001270 food).
  foley(run, t, kind, flavor) {
    if (kind !== 1 && kind !== 4) { playFoleySound(run, t, kind, flavor); return; }
    playSurfaceContactSound(run, t);
    const [x, y] = getDrawPoint(t);
    if (surfaceAdjAt(run, x, y) === 3 || t.vars.s3BD8 > 10.0) {
      playSoundIndex(run, t, this.constructor.WATER ? (run.rand() >> 2) % 2 : 0, false, 100, 0, 0);
    }
  }

  // Sprite_Bowl::Draw 0x00571E10, EStackDraw 0/1: AlpoSprite::Draw.
  drawItems(run, t) { return [[t.strip, t.frame, t.rect[0], t.rect[1]]]; }

  // EStackDraw 2 (only while a pet is drawn): FrontA on MoveFrameRect(rect, FrontA, cur).
  drawFrontItems(run, t) {
    const st = t.strip, cur = t.frame, front = st.commentIndex('FrontA');
    if (cur < st.commentIndex('RestingA') || front === -1) return [];
    const ob = st.bounds(cur), nb = st.bounds(front);
    return [[st, front, t.rect[0] + nb[0] - ob[0], t.rect[1] + nb[1] - ob[1]]];
  }
}
SpriteBowl.ADJ = [];
SpriteBowl.CAPACITY = null;
SpriteBowl.WATER = false;
