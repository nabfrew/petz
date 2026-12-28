// Genie Lamp (Toyz/Genie Lamp.toy, Sprite_GLmp_X1).
import { Toy } from './_toy.js';
import { GrabToy, wasClicked, cursorIn, buttonDown, moveFrameRect, playCursorAnimation, getGrabable } from './_grab.js';
import { xcursor } from '../cursorsprite.js';
import { getDrawPoint } from '../scenebeh/_engine.js';
import * as SS from '../spritesearch.js';
import * as X87 from '../x87.js';

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: the DLL ctor 0x10001203
  constructor(run, t) {
    super(run, t);
    t.vars.wish = -1;        // +0x3C70 (0x1000119A)
    t.vars.rub = false;      // +0x3C74 (0x100011A4)
  }

  // InitToyExtraCode 0x100012F0
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 6, 4);
    this.setAdj(t, 7, 13);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 50);
    this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 50);
  }

  // Host RunUpdate 0x10001770: the wish countdown (set only by RunClicks)
  // Host RunClicks 0x10001830: the handle picks it up; elsewhere a click starts the rub (and its wish)
  click(run, t) {
    const v = t.vars;
    if (wasClicked(run, t)) {
      if (cursorIn(run, moveFrameRect(t, t.strip.commentIndex('HandleLoc')))) {
        run.vars.sUserStop = null;                    // XDLink::Detach, +0xC = NULL
        GrabToy.prototype.click.call(this, run, t);
        return;
      }
      v.rub = true;
      playCursorAnimation(run, t, 0xB);
      v.wish = ((run.rand() >> 2) % 10) + 5;
      return;
    }
    if (v.rub) {
      const xc = xcursor(run);
      if (cursorIn(run, t.rect) && buttonDown(run)) {
        if (v.wish >= 0) { if (xc.isCursorStackEmpty()) playCursorAnimation(run, t, 0xB); }
        else v.rub = !xc.isCursorStackEmpty();
      } else {
        xc.jumpCutToCursor(0, false);
        v.wish = -1;
      }
    }
    GrabToy.prototype.click.call(this, run, t);
  }

  // vslot 0x2F0 0x100014A0: the area's toys near the lamp (itself too) are pushed away and used
  wishToyz(run, t) {
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.ToyzMatch(), 0x10, run);
    for (const q of lst) {
      const [lx, ly] = getDrawPoint(t), [x, y] = getDrawPoint(q);
      const dx = x - lx, dy = y - ly;
      if (!(Math.sqrt(dx * dx + dy * dy) < 200.0) || !run.inArea(q) || !getGrabable(q)) continue;
      q.vars.s3BE0 = dx === 0 && dy === 0 ? 0.0 : X87.atan2(dy, dx);
      q.vars.s3BD8 = 5.0;
      run.beh[q.id].setUsed(run, q, t);
    }
  }

  // 0x10001370: every CFloatCarpet of the area
  wishCarpets(run, t) {
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const q of lst) run.beh[q.id]?.doFloatCarpet?.(run, q);
  }

  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (v.wish >= 0) {
      v.wish -= 1;
      if (v.wish === 0) {
        const k = (run.rand() >> 2) % 5;
        if (k >= 2) {
          run.sound(t, 0, 0, 100, 0, 0);                         // PlaySoundIndex (vslot 0x2A8)
          if (k === 2) this.wishToyz(run, t);
          else if (k === 3) this.wishCarpets(run, t);
          else run.event(t, 'pet event', 9);                      // PushEventToAllPetz(9, ...)
        }
        v.wish = -1;
      }
    }
    run.updateFilmstripAndRect(t);
  }
}
