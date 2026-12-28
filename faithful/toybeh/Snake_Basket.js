// Snake Basket (Toyz/Snake Basket.toy, Sprite_SnkB_X1).
import { Toy } from './_toy.js';

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: the DLL ctor 0x10001213
  constructor(run, t) {
    super(run, t);
    t.vars.popout = -1;      // +0x3C74 (0x100011A4)
    t.vars.f3667 = true;     // +0x3667 (0x1000120D)
  }

  // InitToyExtraCode 0x10001310
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 6, 9);
    this.setAdj(t, 7, 12);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 50);
    this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 50);
  }

  // Host RunUpdate 0x100013F0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (t.player.empty()) {
      if (v.popout < 0) v.f3667 = true;
      else {
        v.popout -= 1;
        if (v.popout < 0) {
          v.f3667 = false;
          t.player.pushGroup('PopOut');
          run.event(t, 'pet event', 9);                           // PushEventToAllPetz(9, ...)
          v.popout = -1;
        }
      }
    }
    run.updateFilmstripAndRect(t);
  }

  // CSnakeBasket vslot 0 0x10001230 / vslot 4 0x10001390 (the Flute's charm)
  charmable(run, t) { return true; }
  charm(run, t) {
    const v = t.vars;
    if (t.player.empty() && (run.rand() >> 2) % 2 === 0) v.popout = (run.rand() >> 2) % 10 + 0x18;
    return v.popout > 0;
  }

  // SetUsed 0x100014A0 (vslot 0x278): not called by the port yet.
  setUsed(run, t) { t.player.pushGroup(((run.rand() >> 2) & 1) ? 'RustleA' : 'RustleB'); }
}
