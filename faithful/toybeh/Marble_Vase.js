// Marble Vase (Toyz/Marble Vase.toy, Sprite_Vase_M1).
import { behOf } from '../caseshelf.js';
import { getDrawPoint } from '../scenebeh/_engine.js';
import * as CS from '../caseshelf.js';
import { setDirtyRect, setDirtyRegion } from '../hold.js';
import { setDrawRect } from './_foley.js';
import { cursorIn, moveFrameRect } from './_grab.js';
import { Toy } from './_toy.js';
import { followLog } from './_sprite_bask.js';
import { ToyHost, initHost, takeOut, registry, hostName } from './_toy_host.js';
import { SpriteSeed } from './_sprite_seed.js';
import { holdPoint } from './Flowers.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x41], [6, 0xA], [7, 0xD], [8, 0x50], [9, 0x28], [10, 0x1E], [0x13, 5], [0x1A, 5]];

const hostIsAlpo = (run, t) => !(run.inArea(t) || run.crib.includes(t));      // +0x3B68 an AlpoSprite

export class T extends ToyHost {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f3660: true, inside: [0, 0, 0, 0], hosted: [], eopen: 3 });
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
    t.moveInside = (r, q, by) => this.moveAlpoInside(r, t, q, by);
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }                  // 0x10001300
  initHostStuff(run, t) { initHost(run, t, 3, (m, r) => this.realFillOnce(run, t, m, r)); }   // 0x10001380
  loadToyz(run, t) {                     // Host::LoadToyz 0x0053DB60: through its own MoveAlpoInside
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) this.moveAlpoInside(run, t, CS.loadOne(run, rec), null);
  }
  destroy(ob, run, t) { this.saveHosted(ob, run, t); }

  // ToySprite's RunUpdate, Host::RunUpdate 0x0053D1B0 (EOpen 3) over the children first
  update(run, t) {
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) {
      const q = kids[i];
      if (q === null || !this.hosted(t).includes(q)) continue;
      const b = behOf(run, q);
      if (b) b.update(run, q);
    }
    Toy.prototype.update.call(this, run, t);
  }

  getMoreRoom(run, t) { return true; }                                                 // 0x10001210

  // GetDropTest 0x100013A0
  getDropTest(run, t, d) {
    const ins = t.vars.inside;
    const [x, y] = getDrawPoint(d);
    if (!(ins[0] <= x && x < ins[2] && ins[1] <= y && y < ins[3]) && !cursorIn(run, ins)) return 0;
    const b = behOf(run, d);
    if (b?.vaseCanEnter) {                               // VaseBehavior's vslot 0
      if (!b.vaseCanEnter(run, d, t)) return 1;
    } else {
      const r = d.rect, r0 = t.rect;
      if (!(b && b.getAdj(d, 2) === 0x1F && b instanceof SpriteSeed && !d.vars.live && !d.vars.seed
          && r0[2] - r0[0] + 10 > r[2] - r[0])) return 1;
    }
    return !hostIsAlpo(run, t) && this.getMoreRoom(run, t) ? 2 : 1;
  }

  // Host vslot 0x14 MoveAlpoInside 0x10001560
  moveAlpoInside(run, t, q, by) {
    this.hostAdd(run, t, q);
    this.setInside(run, t, q, true);
    q.vars.f3667 = true;
    const b = behOf(run, q);
    if (b?.vaseEnter) b.vaseEnter(run, q, t, t.vars.inside);
    else if (b instanceof SpriteSeed) {
      Toy.prototype.remInHostExtra.call(b, run, q, null, 'GrabbedB');
      b.setDead(run, q);
      q.vars.f3C50 = null;                               // SetGrabbingOldNull 0x00523BA0
      q.vars.saveable = true;
    }
    run.numberSprites();
    return true;
  }

  // PutStuffInShelf 0x10001640
  putStuffInShelf(run, t, c) {
    for (const q of this.hosted(t).filter((x) => x !== null)) {
      if (!((q.vars.caseable ?? true) && CS.moveAlpoInside(c, run, q, t))) takeOut(run, q);
    }
  }

  addAlpoExtra(run, t, q) {                                                            // 0x10001770
    t.xsAlways = Number(t.xsAlways || 0) + Number(q.xsAlways || 0);
    super.addAlpoExtra(run, t, q);
  }

  remAlpoExtra(run, t, q) {                                                            // 0x100017A0
    t.xsAlways = Number(t.xsAlways || 0) - Number(q.xsAlways || 0);
    super.remAlpoExtra(run, t, q);
  }

  // FixRects 0x100017D0
  fixRects(run, t, flag) {
    const v = t.vars;
    followLog(t, this.hosted(t).filter((x) => x !== null));
    if (v.moved || flag) {
      flag = true;
      v.moved = false;
      const r = [...t.rect];
      if (hostIsAlpo(run, t)) r[3] = r[1];
      else { r[3] = r[1] + 0x14; r[0] += 10; r[2] -= 10; }
      v.inside = r;
    }
    for (const q of this.hosted(t).filter((x) => x !== null)) {
      if (q.toy) this.setInside(run, t, q, flag);
      setDirtyRect(run, t, q.rect, false);
      setDirtyRegion(run, t, q, false);
    }
  }

  // vslot 0x2F4 0x10001A20
  setInside(run, t, q, flag) {
    const ins = t.vars.inside;
    let r = [...q.rect];
    if (flag) {
      const [hx, hy] = holdPoint(run, q);
      const dx = Math.min(Math.max(hx, ins[0] + 5), ins[2] - 5) - hx;
      const dy = Math.max(Math.min(hy, ins[3]), ins[1]) - hy;
      r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
      setDrawRect(run, q, [...r]);
    }
    r[3] = ins[3];
    q.vars.s3BB4 = r;                                    // SetGrabRect (vslot 0x230)
  }

  // Draw 0x10001B00
  drawItems(run, t) {
    const st = t.strip, r = t.rect;
    const out = [[st, t.frame, r[0], r[1]]];
    const kids = this.hosted(t).filter((q) => q !== null);
    if (kids.length) {
      for (const q of kids) out.push(...this.drawStacked(run, q));
      const name = t.player.comment;
      const f = st.commentIndex(`${name.slice(0, -1)}B`) + t.player.cur - st.commentIndex(name);
      const fr = moveFrameRect(t, f);
      out.push([st, f, fr[0], fr[1], true]);
    }
    return out;
  }
}
T.GRAB_CURS = 5;
