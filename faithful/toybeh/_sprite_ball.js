// Sprite_Ball, the exe's rolling-ball class.
import { Toy } from './_toy.js';

const PI = Math.PI;   // 0x006441B8 (static init 0x0056F8E0 from 0x005A3B20)

// GetGrabbing (vslot 0x220) +0x3C40 (the cursor, or a pet: AttachSprite's SetGrabbing).
export const grabbing = (t) => t.vars.s3C40 ?? null;

export class SpriteBall extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Ball ctor 0x0056FA75
  constructor(run, t) {     // Sprite_Ball::Sprite_Ball 0x0056F9C0
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true });   // 0x0056FA5D..: +0x365C baskable
    t.vars.b3C70 = true;
  }

  update(run, t) { this.ballRunUpdate(run, t); }

  // Sprite_Ball::RunUpdate 0x0056FB60
  ballRunUpdate(run, t) {
    this.alpoRunUpdate(run, t);
    if (grabbing(t)) { run.updateFilmstripAndRect(t); return; }
    const v = t.vars, pl = t.player, speed = v.s3BD8;
    if (speed > 3.0 && v.s3BA0) pl.reset(false);
    if (!pl.empty()) {
      if (speed === 0.0 && !v.b3C70) pl.reset(false);
      else v.b3C70 = false;
      run.updateFilmstripAndRect(t);
      return;
    }
    if (!(speed > 0.0) || !run.inArea(t)) { run.updateFilmstripAndRect(t); return; }
    const a = v.s3BE0, fast = speed > 5.0;
    if (PI * 0.5 < a) pl.pushGroup(fast ? 'UsedB' : 'UsedA');
    if (!(PI * 0.5 < a) && a > 0.0) pl.pushGroup(fast ? 'UsedD' : 'UsedC');
    if (!(a > 0.0) && PI * -0.5 < a) pl.pushGroup(fast ? 'UsedF' : 'UsedE');
    if (!(PI * -0.5 < a)) pl.pushGroup(fast ? 'UsedH' : 'UsedG');
    this.foley(run, t, 5, -1);
    run.updateFilmstripAndRect(t);
  }
}
