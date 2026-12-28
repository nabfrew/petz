// Confetti Ball (Toyz/Confetti Ball.toy, Sprite_Conf_X1).
import { Toy } from './_toy.js';
import { setGrabbing } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { xcursor } from '../cursorsprite.js';
import { loadFilmstrip } from '../filmstrip.js';
import * as X87 from '../x87.js';

const ADJ = [[2, 0x3D], [6, 0xB], [7, 8], [8, 20, 11], [9, 40, 11], [10, 28, 5], [0x1C, 30, 21], [0x19, 50, 40]];
const SHAKES = ['ShakeB', 'ShakeC', 'ShakeD'];   // 0x10005030
const EXPLODE_BASE = 'CONF_X1_EXPLODE';
const COS_BACK = -0.707;                         // 0x10003830
const SLOW = 3.0, FAST = 7.0;                    // 0x10003458, 0x10003460
const strips = new Map();

export class T extends Toy {
  static GRAB_CURS = 5;
  static HOLD_MAGIC = [0x9A, 0x5A];              // GetHoldMagic 0x100012B0

  static async preload(io, run, name) {
    if (!strips.has(name)) strips.set(name, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, EXPLODE_BASE));
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { count: 0, shakes: 0, speed: 0, state: 0, c3C88: 0.0, c3C90: 0.0, f365D: true,
      f365C: false, f365E: false, f3660: false, f366A: true, f3667: true });
  }

  // InitToyResources 0x100014D0
  initResources(run, t) { t.vars.explode = strips.get(t.toy); }

  // InitToyExtraCode 0x100013F0
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }

  // CCannonFodder slots 0 / 1 / 2 (0x10001250 / 0x10001260 / 0x100018A0)
  fodderMayLoad(run, t, arg) { return true; }
  fodderLoaded(run, t, arg) { run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0); }
  fodderFired(run, t) { t.vars.state = 3; }

  // 0x10001810
  burst(run, t) {
    const v = t.vars;
    v.state = 2;
    v.f3667 = false;
    t.strip = v.explode ?? null;
    delete v.explode;
    run.newPlayer(t);
    t.player.cur = 0;
    run.sound(t, ((run.rand() >> 2) % 2) + 2, 0, 100, 0, 0);
    t.player.pushGroup('ExplodeA');
  }

  // 0x10001590
  track(run, t) {
    const v = t.vars;
    v.count += 1;
    if ((v.s3C40 ?? null) !== null) {
      const [x0, y0] = run.chist[0], [x1, y1] = run.chist[1], [x2, y2] = run.chist[2];
      const dx0 = x0 - x1, dy0 = y0 - y1, dx1 = x1 - x2, dy1 = y1 - y2;
      const a0 = dx0 === 0 && dy0 === 0 ? 0.0 : X87.atan2(dy0, dx0);
      const a1 = dx1 === 0 && dy1 === 0 ? 0.0 : X87.atan2(dy1, dx1);
      if (X87.cos(a0 - a1) < COS_BACK) {
        const d = Math.sqrt(dx0 * dx0 + dy0 * dy0);
        v.speed = d < SLOW ? 0 : d < FAST ? 1 : 2;
        v.count = 0;
      }
    }
    v.c3C88 = v.s3BE0;
    v.c3C90 = v.s3BD8;
  }

  // 0x100016E0
  shake(run, t) {
    const v = t.vars;
    if ((v.shakes >= 1 && v.speed === 2) || (v.shakes >= 3 && v.speed === 1)) {
      setGrabbing(run, t, null, null);
      xcursor(run).pushTransitionToNeutral(0);
      this.burst(run, t);
      return;
    }
    v.shakes += 1;
    if (v.speed === 1) t.player.pushGroup('ShakeA');
    else t.player.pushGroup(SHAKES[(run.rand() >> 2) % 3]);
  }

  // Host RunUpdate 0x100018B0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (v.state === 3) this.burst(run, t);
    this.track(run, t);
    if (t.player.empty()) {
      if (v.state === 2) this.setShouldIBeDeleted(run, t);
      else if ((v.s3C40 ?? null) !== null && v.speed !== 0 && v.count < 6) this.shake(run, t);
      else { v.state = 0; v.shakes = 0; }
    }
    run.updateFilmstripAndRect(t);
  }

  // SetUsed 0x10001B20
  setUsed(run, t, who = null) {
    if (t.player.empty()) t.player.pushGroup('GrabbedA');
    this.foley(run, t, 1, -1);
  }
}
