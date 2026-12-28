// Art Deco Clock (Toyz/Art Deco Clock.toy): the exe's Sprite_Cloc + a chime at every new minute.
import { Toy } from './_toy.js';
import { wallMountDropped } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { T as Cuckoo, Z_WALL, offset } from './Cuckoo_Clock.js';
import { setDirtyRect } from '../xstage.js';
import { fixSessionId } from './_toy_host.js';
import { loadPhysical, saveValues } from '../sprite_pict.js';

// time(0) + localtime -> [tm_hour, tm_min, tm_sec].  PORT: run.clock; seconds 0 unless it gives them.
export function localTm(run) {
  const v = run.clock ? run.clock() : [12, 0];
  return [v[0], v[1], v.length > 2 ? v[2] : 0];
}

// The exe's Sprite_Cloc (no DLL fields).
export class SpriteCloc extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Cloc ctor 0x00572B88
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { physical: false, moved: true, f365E: true, face: [0, 0, 0, 0] });
  }

  // Sprite_Cloc::InitToyExtraCode 0x00572D70.  PORT: the registry "Physical" value is never saved
  destroy(ob, run, t) { saveValues(ob, t, false); }             // ~Sprite_Cloc 0x00572BF0
  freed(ob, run, t) { saveValues(ob, t, false); }

  clocInitExtra(run, t) {
    fixSessionId(run, t);
    loadPhysical(run.session ?? null, t);
    if (!t.vars.physical) {
      t.player.pushGroup('HangingA');
      t.z = Z_WALL;
      t.flag = true;
    }
  }

  // Sprite_Cloc::FixRects 0x005730A0
  fixRects(run, t, flag) {
    const v = t.vars;
    if (!(v.moved || flag)) return;
    v.moved = false;
    const st = t.strip, f = Math.min(t.player.cur, st.commentIndex('HangingA')), b = st.bounds(f);
    v.face = offset(st.bounds(f + 14), t.rect[0] - b[0], t.rect[1] - b[1]);
  }

  // Sprite_Cloc::RunUpdate 0x00572DF0
  clocRunUpdate(run, t) {
    this.alpoRunUpdate(run, t);
    setDirtyRect(t, t.vars.face);
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Cloc::RunClicksDropped 0x00572E20 (vslot 0x1A0): the wall test on the draw rect
  runClicksDropped(run, t, dropped, resting) { wallMountDropped(run, this, t, [...t.rect], dropped, resting); }

  // RemInHostExtraCode 0x005731A0 (vslot 0x204)
  remInHostExtra(run, t, grabbed, resting) { Cuckoo.prototype.remInHostExtra.call(this, run, t, grabbed, resting); }

  // Sprite_Cloc::Draw 0x00573530: the frame + DrawFace's hands (own items)
  drawItems(run, t) {
    return [[t.strip, t.frame, t.rect[0], t.rect[1]], ...Cuckoo.prototype.hands.call(this, run, t).map((it) => [...it, true])];
  }
}

export class T extends SpriteCloc {
  static ADJ = [[2, 8], [6, 9], [7, 12], [8, 100], [9, 90, 11], [10, 28, 5], [26, 15, 11]];
  constructor(run, t) { super(run, t); t.vars.minute = -1; }   // +0x3C80 (GetSprite 0x100014A7)

  initExtra(run, t, first) {                                    // 0x10001220
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    this.clocInitExtra(run, t);
  }

  // Host RunUpdate 0x100012E0
  update(run, t) {
    this.clocRunUpdate(run, t);
    const v = t.vars;
    if ((v.s3C40 ?? null) !== null) return;                    // GetGrabbing (vslot 0x220)
    const [, minute, sec] = localTm(run);
    if (sec === 0 && minute !== v.minute) {
      v.minute = minute;
      run.sound(t, 3, 0, 100, 0, 0);
    }
  }

  // PlayFoleySound 0x10001370
  foley(run, t, kind, flavor) {
    if (kind === 5) run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0);
    else super.foley(run, t, kind, flavor);
  }
}
