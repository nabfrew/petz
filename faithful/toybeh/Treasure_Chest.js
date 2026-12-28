// Treasure Chest (Toyz/Treasure Chest.toy, base TCst_X1; a South_Seas_Island beach toy): A host that is
// closed (EOpen 0) or open (EOpen 2): a click on the latch opens / closes it; an open chest takes
// small toys dropped in it and draws them under its front.
import { behOf } from '../caseshelf.js';
import { Toy } from './_toy.js';
import { cursorIn, getGrabbing, moveFrameRect, pressFrame, runClicks, userGrab, userStopped } from './_grab.js';
import { postPhoto } from '../shell.js';
import { ToyHost, initHost } from './_toy_host.js';
import { initAdj } from './White_Pillow.js';
import { holdPoint } from './Flowers.js';
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';

const ADJ = [[2, 0x3F], [6, 9], [7, 0xC], [8, 100], [9, 50, 11], [10, 50, 5]];
const NO_POINT = -10000;           // 0xFFFFD8F0

export class T extends ToyHost {
  static EOPEN = 0;

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, {
      s3C70: -1, s3C74: NO_POINT, s3C78: NO_POINT, s3C7C: 0, s3C80: 0,
      physical: true, f365C: false, f365D: false, f365E: false, f3660: false, f366A: true, f3667: true,
    });
    t.dropTest = (r, d) => this.getDropTest(r, t, d);              // vslot 0x1A8
    t.moveInside = (r, q, by) => this.hostAdd(r, t, q);            // Host +0x14
  }

  // InitToyExtraCode 0x10001320
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }

  // InitToyHostStuff 0x10001540: Host::InitHost(0, false, 0)
  initHostStuff(run, t) { initHost(run, t, 0, (mode, refill) => this.realFillOnce(run, t, mode, refill)); }
  // Host::LoadToyz (vslot 0xC).  Quit with the lid open, the closed chest is centred on the open frame's
  // rect, its toys are where they were: behind the front when it is opened again.  [ORIG-BUG OB-160]
  loadToyz(run, t) { this.loadHosted(run, t); }
  destroy(ob, run, t) { this.saveHosted(ob, run, t); }             // ~ToySprite -> Host::~Host's SaveToyz(true)

  isOpen(t) { return (t.vars.eopen ?? 0) !== 0; }                  // Host +0x10C (EOpen) != 0

  // MoveFrameRect(GetDrawRect, GetCommentIndex(name), +0x1A) (0x10001690)
  loc(t, name) { return moveFrameRect(t, t.strip.commentIndex(name)); }

  // -- clicks: RunClicks 0x10001780
  click(run, t) {
    if (t.player.empty() && getGrabbing(t) === null && userGrab(run) === null
        && !userStopped(run) && pressFrame(run) && cursorIn(run, this.loc(t, 'LatchLoc'))) {
      this.toggle(run, t);
      return;
    }
    const eo = t.vars.eopen ?? 0;
    if (eo >= 1) {                                                 // Host::RunClicks 0x0053D0E0: EOpen >= 1
      for (const q of [...this.hosted(t)].reverse()) {
        if (q === null) continue;
        const b = behOf(run, q);
        if (b !== null && b.click) b.click(run, q);
        if ((t.vars.eopen ?? 0) === 1) break;
      }
    }
    runClicks(run, this, t);
  }

  // 0x100018B0
  toggle(run, t) {
    const v = t.vars, p = t.player;
    if (!this.isOpen(t)) {
      p.pushGroup('OpenA');
      v.f3667 = false;
      v.s3C70 = 3;
      run.sound(t, (run.rand() >> 2) % 2 + 2, 0, 100, 0, 0);
    } else {
      p.pushGroup('CloseA');
      const st = t.strip;
      v.s3C70 = st.commentCount(st.commentIndex('CloseA')) - 2;
      run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0);
    }
  }

  // -- per tick: Host RunUpdate 0x10001560
  update(run, t) {
    const v = t.vars;
    this.alpoRunUpdate(run, t);
    const [x, y] = holdPoint(run, t);                              // vslot 0x3C
    if (v.s3C74 > NO_POINT) { v.s3C7C = x - v.s3C74; v.s3C80 = y - v.s3C78; }
    else { v.s3C7C = 0; v.s3C80 = 0; }
    v.s3C74 = x; v.s3C78 = y;
    if (v.s3C70 > 0) {
      v.s3C70 -= 1;
      if (v.s3C70 === 0) {
        v.s3C70 = -1;
        postPhoto(run);                                           // PostMessage(g_DlgGlobals+0x24, 0x85D, 0x84A50000, 0)
        if (!this.isOpen(t)) v.eopen = 2;
        else { v.eopen = 0; v.f3667 = true; }
      }
    }
    run.updateFilmstripAndRect(t);                                 // vslot 0x1FC
  }

  // FixRects 0x10001C60
  fixRects(run, t, flag) {
    const v = t.vars;
    if (!v.moved) return;                                          // GetMoved (vslot 0x23C)
    for (const q of this.hosted(t).filter((q) => q !== null)) {
      const [x, y] = getDrawPoint(q);
      setDrawPoint(q, x + v.s3C7C, y + v.s3C80);
    }
  }

  // -- what other sprites call: GetDropTest 0x10001990
  getDropTest(run, t, d) {
    const r = d.rect;
    const c = this.loc(t, 'ContainArea');
    if (!this.isOpen(t) || !(r[3] - r[1] < c[3] - c[1])) return 0;
    if (this.hosted(t).filter((q) => q !== null).length >= 4) return 0;   // Host::GetHostSize(0)
    const x = cdiv(r[0] + r[2], 2), y = cdiv(r[1] + r[3], 2);
    if (!(c[0] <= x && x < c[2] && c[1] <= y && y < c[3])) return 0;
    const b = behOf(run, d);
    return b !== null && b.getAdj(d, 8) < 100 ? 2 : 0;              // GetAdjValue (vslot 0x18C)
  }

  // SetUsed 0x10001AA0
  setUsed(run, t, who = null) { if (!this.isOpen(t)) Toy.prototype.setUsed.call(this, run, t, who); }

  // Draw 0x10001AE0
  drawItems(run, t) {
    const st = t.strip, r = t.rect;
    const out = [[st, t.frame, r[0], r[1]]];
    if (!this.isOpen(t)) return out;
    for (const q of this.hosted(t)) if (q !== null) out.push(...this.drawStacked(run, q));
    const f = st.commentIndex('FrontA');
    const fr = this.loc(t, 'FrontA');
    out.push([st, f, fr[0], fr[1], true]);
    return out;
  }
}

