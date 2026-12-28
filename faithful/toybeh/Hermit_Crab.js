// Hermit Crab (Toyz/Hermit Crab.toy).
import { Toy } from './_toy.js';
import { playFoleySound, setDrawRect, horizonAt, clipToPlaypen } from './_foley.js';
import { cdiv, intersects, getDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';
import * as X87 from '../x87.js';

const PI = Math.PI;            // 0x00644438
const TWO_PI = 2 * Math.PI;    // 0x00644448
const R = (run, n) => (run.rand() >> 2) % n;

export class T extends Toy {
  nonGrabbableFlying = true;                   // vslot 0x268 GetNonGrabbableFlyingSprite 0x10001360

  // Sprite_Crab ctor 0x00574360: one rand()
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    const n = R(run, 0x578) + 0xD2;
    v.s3C78 = 0.0;
    v.s3C80 = 0.0;
    v.s3C74 = false;
    v.s3C75 = false;
    v.s3C76 = true;
    v.s3664 = true;
    v.s3C70 = n;
    v.f3667 = true;
  }

  // InitToyExtraCode 0x10001120: 4 rand() draws when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 10);
    this.setAdj(t, 6, 0);
    this.setAdj(t, 7, 15);
    this.setAdj(t, 8, R(run, 11) + 15);
    this.setAdj(t, 9, R(run, 11) + 15);
    this.setAdj(t, 10, R(run, 5) + 28);
    this.setAdj(t, 0x1A, R(run, 11) + 15);
    this.setAdj(t, 0x24, 75);
  }

  hide(run, t) {
    const v = t.vars;
    const n = R(run, 0x578) + 0xD2;
    v.s3C78 = 0.0;
    v.s3C74 = false;
    v.s3C75 = true;
    v.s3C76 = true;
    v.s3C70 = n;
    v.s3C80 = R(run, 2) === 0 ? PI : 0.0;
    t.player.reset(false);
    t.player.pushGroup('HideA');
  }

  // Sprite_Crab::SetUsed 0x00574460 (vslot 0x278): walking -> hide; else AlpoSprite::SetUsed
  setUsed(run, t, who = null) {
    if (t.vars.s3C74) this.hide(run, t);
    else super.setUsed(run, t, who);
  }

  // Sprite_Crab::RunUpdate 0x00574730
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars, pl = t.player;
    if (!v.s3C74) { this.hidden(run, t); run.updateFilmstripAndRect(t); return; }
    let petHit = false;
    for (const q of [...run.area]) {
      if (q.pet && intersects(q.rect, t.rect)) { this.hide(run, t); petHit = true; break; }
    }
    if (!petHit) {
      const m = run.chist[0], r = t.rect;  // g_ShlGlobals+0x2F8 / +0x2FC: the cursor, every tick
      if (r[0] <= m[0] && m[0] < r[2] && r[1] <= m[1] && m[1] < r[3]) {
        this.hide(run, t); run.updateFilmstripAndRect(t); return;
      }
    }
    if (v.s3C70 === 0) { this.hide(run, t); run.updateFilmstripAndRect(t); return; }
    v.s3C70 = Math.max(v.s3C70 - 1, 0);
    if (v.s3C75) {
      if (pl.empty()) v.s3C75 = false;
      if (v.s3C75) { run.updateFilmstripAndRect(t); return; }
    }
    if (!v.s3C76) {
      const s = (R(run, 5) - 2) * 0.1 + v.s3C78;
      v.s3C78 = !(0.5 <= s) ? 0.5 : (s <= 6.0 ? s : 6.0);
      v.s3C80 = (R(run, 3) - 1) * 0.1 + v.s3C80;
      if (pl.empty()) {
        const sp = v.s3C78;
        pl.pushGroup(!(1.5 <= sp) ? 'WalkA' : (!(3.0 <= sp) ? 'WalkB' : 'WalkC'));
      }
      if (run.percentChance(2)) v.s3C76 = true;
    } else {
      const s = v.s3C78 - 0.2;
      v.s3C78 = !(0.0 <= s) ? 0.0 : (s <= 4.0 ? s : 4.0);
      v.s3C80 = (R(run, 5) - 2) * 0.1 + v.s3C80;
      if (pl.empty() && run.percentChance(5)) pl.pushGroup('WalkA');
      if (run.percentChance(5)) v.s3C76 = false;
    }
    const pp = run.playpen;
    if (!intersects(t.rect, pp)) {
      const cx = cdiv(pp[2] + pp[0], 2), cy = cdiv(pp[3] + pp[1], 2);
      const [x, y] = getDrawPoint(t);
      const dy = cy - y, dx = cx - x;
      v.s3C80 = dy === 0 && dx === 0 ? 0.0 : X87.atan2(dy, dx);
    }
    while (v.s3C80 > PI) v.s3C80 -= TWO_PI;
    while (v.s3C80 < -PI) v.s3C80 += TWO_PI;
    smoothPolarOffset(t, v.s3C78, v.s3C80);
    v.s3BB4 = [0, 0, 0, 0];
    clipToPlaypen(run, t);
    const r = t.rect;
    const d = horizonAt(run, cdiv(r[2] + r[0], 2), cdiv(r[3] + r[1], 2)) - r[1];
    if (d > 0) setDrawRect(run, t, [r[0], r[1] + d, r[2], r[3] + d]);
    run.updateFilmstripAndRect(t);
  }

  // 0x00574E37 (in the shell)
  hidden(run, t) {
    const v = t.vars;
    if (this.getGrabbing(run, t)) { v.s3C70 = R(run, 0x578) + 0xD2; return; }
    if (v.s3C70 === 0) {
      const n = R(run, 0x8C) + 700;
      v.s3C78 = 0.0;
      v.s3C74 = true;
      v.s3C75 = true;
      v.s3C76 = true;
      v.s3C70 = n;
      v.s3C80 = R(run, 2) === 0 ? PI : 0.0;
      t.player.pushGroup('CrabA');
      v.f3667 = false;
      return;
    }
    v.s3C70 = Math.max(v.s3C70 - 1, 0);
    if (!v.s3C75 || !t.player.empty()) return;
    v.s3C75 = false;
    v.f3667 = true;
  }

  getGrabbing(run, t) { return t.vars.s3C40 ?? null; }   // GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40

  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }   // 0x100011F0
}
