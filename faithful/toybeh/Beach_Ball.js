// Beach Ball (Toyz/Beach Ball.toy).
import { Toy } from './_toy.js';
import { toyRunClicksDropped } from './_grab.js';
import { playFoleySound, playSurfaceContactSound, playSoundIndex } from './_foley.js';

const PI = Math.PI;   // 0x10005648 (static init from 0x10003420)
// 0x10005140: by level + 2 * direction class (class >= 3; 9 and 10 are the pointers after the table)
const GROUPS = ['Aggressive', 'UsedA', 'UsedB', 'UsedE', 'UsedF', 'UsedC', 'UsedD', 'UsedG', 'UsedH',
  'Sprite_Ball_B2', 'XDownload'];

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Ball ctor 0x0056FA75
  constructor(run, t) {
    super(run, t);
    t.vars.s3C70 = true;      // Sprite_Ball ctor
    t.vars.s3C78 = 0;         // DLL ctor
    t.vars.s3C7C = 0;
  }

  // InitToyExtraCode 0x100012C0: 8 rand() draws when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    const r = (n) => (run.rand() >> 2) % n;
    this.setAdj(t, 2, 1);
    this.setAdj(t, 6, 0);
    this.setAdj(t, 7, 8);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, r(11) + 15);
    this.setAdj(t, 10, 10);
    this.setAdj(t, 0x13, r(11) + 45);
    this.setAdj(t, 0x17, r(11) + 45);
    this.setAdj(t, 0x19, r(11) + 90);
    this.setAdj(t, 0x1A, r(11) + 90);
    this.setAdj(t, 0x1B, r(11) + 90);
    this.setAdj(t, 0x23, r(11) + 90);
    this.setAdj(t, 0x15, 30);
  }

  // Host RunUpdate 0x10001400.  PORT: never grabbed (GetGrabbing vslot 0x220).
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if ((v.s3C40 ?? null) !== null) { run.updateFilmstripAndRect(t); return; }   // GetGrabbing -> 0x10001609
    const speed = v.s3BD8;
    this.setAdj(t, 10, speed < 20.0 ? 10 : 20);
    const pl = t.player;
    if (!pl.empty()) {
      if (speed === 0.0 && !v.s3C70) pl.reset(false);
      else v.s3C70 = false;
      run.updateFilmstripAndRect(t);
      return;
    }
    if (!(speed > 0.0) || !run.inArea(t)) { run.updateFilmstripAndRect(t); return; }   // PORT: dynamic_cast<Area*>
    const level = speed <= 1.0 ? 0 : (speed <= 10.0 ? 1 : 2);
    const a = PI + v.s3BE0;
    const n = Math.trunc((a + a) / PI);
    const cls = n > 3 ? n : 3;                 // original: max, not min
    if (cls !== v.s3C7C) {
      const c = v.s3C78 - 1;
      v.s3C78 = c;
      if (c <= 0) { v.s3C78 = 0; v.s3C7C = cls; }
    } else {
      if (v.s3C78 < level) v.s3C78++;
      if (v.s3C78 > level) v.s3C78--;
    }
    if (v.s3C78 !== 0) pl.pushGroup(GROUPS[v.s3C78 + v.s3C7C * 2]);
    else for (let i = 0; i < 5; i++) pl.pushGroup('RestingA');
    run.updateFilmstripAndRect(t);
  }

  // RunClicksDropped 0x10001620 (vslot 0x1A0): adj[10], the roll level +0x3C78 and direction
  // class +0x3C7C from the let-go speed / heading, then ToySprite::RunClicksDropped.
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars, speed = v.s3BD8;
    this.setAdj(t, 10, speed < 20.0 ? 10 : 20);
    v.s3C78 = !(speed > 1.0) ? 0 : (!(speed > 10.0) ? 1 : 2);
    const a = PI + v.s3BE0;
    const n = Math.trunc((a + a) / PI);        // _ftol 0x100019DE
    v.s3C7C = n > 3 ? n : 3;
    toyRunClicksDropped(run, this, t, dropped, resting);
  }

  // PlayFoleySound 0x100016E0
  foley(run, t, kind, flavor) {
    if (kind === 0 || kind === 2) playSoundIndex(run, t, (run.rand() >> 2) % 2);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 2);
    } else playFoleySound(run, t, kind, flavor);
  }
}
