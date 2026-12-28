// Sprite_Bask, the exe's basket class (the Wicker Basket).
import { behOf } from '../caseshelf.js';
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { Toy } from './_toy.js';
import { ToyHost, initHost, takeOut, hostName, registry } from './_toy_host.js';
import { cursorIn } from './_grab.js';
import { setDrawRect } from './_foley.js';
import * as CS from '../caseshelf.js';

const IN_BASKET_DY = 0x32;      // GetInBasketPoint 0x0056FFD0
const CENTER_LIP_DY = 0x23;     // GetCenterLipPoint 0x00570000
const INSIDE_TOP = 0x37;        // FixRects 0x005705F1
const INSIDE_H = 0x28;          // FixRects 0x005705FA
const MARGIN = 0x14;            // SetRects 0x00570752
const BELOW = 0x0A;             // SetRects 0x005707C0

function setGrabRect(q, r) { q.vars.s3BB4 = [...r]; }            // vslot 0x230 0x00520A90
// +0x3B68 dynamic_cast to Area (the current area or the Crib) / to AlpoSprite (anything else)
const hostIsArea = (run, t) => run.inArea(t) || run.crib.includes(t);
const hostIsAlpo = (run, t) => !hostIsArea(run, t);

// FixRects' start (Sprite_Bask, Sprite_Pres, the vase): moved and the draw rect log (+0x3BA4) not empty ->
// the kids go where t went since its last RunAlways.  [ORIG-BUG OB-253] a second move in the same frame
// moves them by the whole way again
export function followLog(t, kids) {
  const log = t.vars.s3BA4;
  if (!(t.vars.moved && log && log.length && kids.length)) return;
  const lr = log[0];
  const cx = cdiv(lr[0] + lr[2], 2), cy = cdiv(lr[1] + lr[3], 2);
  const [dx, dy] = getDrawPoint(t);
  for (const q of kids) {
    const [qx, qy] = getDrawPoint(q);
    setDrawPoint(q, qx + dx - cx, qy + dy - cy);
  }
}

export class SpriteBask extends ToyHost {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { caseable: true, inside: [0, 0, 0, 0], hosted: [], eopen: 3, basket: true });
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
    t.moveInside = (r, d, by) => this.moveAlpoInside(r, t, d, by);
  }

  // InitToyHostStuff 0x005700E0: Host::InitHost(3, false, 0)
  initHostStuff(run, t) { initHost(run, t, 3, (m, r) => this.realFillOnce(run, t, m, r)); }
  loadToyz(run, t) {                     // Host::LoadToyz 0x0053DB60: the toys in it at the last quit
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) this.moveAlpoInside(run, t, CS.loadOne(run, rec), null);
  }
  destroy(ob, run, t) { this.saveHosted(ob, run, t); }

  // Sprite_Bask::RunUpdate 0x00570100
  update(run, t) {
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) {             // Host::RunUpdate 0x0053D1B0 (EOpen 3)
      const q = kids[i];
      if (q === null || !this.hosted(t).includes(q)) continue;
      const b = behOf(run, q);
      if (b) b.update(run, q);
    }
    Toy.prototype.alpoRunUpdate.call(this, run, t);
    const p = t.player;
    if ((t.vars.s3C40 ?? null) !== null && p && p.empty()) p.pushGroup('GrabbedA');
    run.updateFilmstripAndRect(t);
  }

  // RemInHostExtraCode 0x005703E0
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars, p = t.player;
    if ((v.s3C40 ?? null) !== null && (v.rem_host === 'case' || v.rem_host === 'closet') && p) {
      p.reset(false);
      p.pushGroup('TakeOutA');
      p.pushGroup('GrabbedA');
      v.f3666 = false;
    }
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, resting);
  }

  // +0x138 (XSprite's xsAlways byte, read as a dword) += / -= the child's (a pet's 1)
  addAlpoExtra(run, t, q) { t.xsAlways = Number(t.xsAlways || 0) + Number(q.xsAlways || 0); }   // 0x00570380
  remAlpoExtra(run, t, q) { t.xsAlways = Number(t.xsAlways || 0) - Number(q.xsAlways || 0); }   // 0x005703B0

  // GetDropTest 0x00570150
  getDropTest(run, t, d) {
    const r = t.vars.inside;
    const [x, y] = getDrawPoint(d);
    if (!(r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) && !cursorIn(run, r)) return 0;
    if (!run.inArea(t)) return 0;
    if ((d.vars ?? {}).f365C && this.getMoreRoom(run, t)) return 2;
    return 1;
  }

  getMoreRoom(run, t) { return true; }                       // 0x0056FF80

  // Host vslot 0x14 MoveAlpoInside 0x00570230.  A pet: its brain's host is the basket from then on
  // (petcase.js leaveHost takes it out)
  moveAlpoInside(run, t, sp, by) {
    this.setRects(run, t, sp, true);
    this.hostAdd(run, t, sp);
    if (sp.pet && sp.pet.brain) sp.pet.brain.host = t;
    run.numberSprites();
    return true;
  }

  // PutStuffInShelf 0x00570260 (vslot 0x1D0)
  putStuffInShelf(run, t, c) {
    for (const q of this.hosted(t).filter((x) => x !== null)) {
      if (!((q.vars.caseable ?? true) && CS.moveAlpoInside(c, run, q, t))) takeOut(run, q);
    }
  }

  // FixRects 0x00570470 (vslot 0x1B0)
  fixRects(run, t, flag) {
    const v = t.vars;
    const kids = this.hosted(t).filter((q) => q !== null);
    followLog(t, kids);
    if (v.moved || flag) {
      flag = true;                 // 0x0057058B: its own argument, so SetRects moves the toys
      v.moved = false;
      const r = [...t.rect];
      if (hostIsAlpo(run, t)) r[3] = r[1];
      else { r[1] += INSIDE_TOP; r[3] = r[1] + INSIDE_H; }
      v.inside = r;
    }
    for (const q of kids) if (q.toy) this.setRects(run, t, q, flag);
    if (hostIsArea(run, t)) {
      const g = [...t.rect];
      g[3] = v.inside[1];
      setGrabRect(t, g);
    } else setGrabRect(t, [0, 0, 0, 0]);
  }

  // SetRects 0x00570710 (vslot 0x2F4)
  setRects(run, t, sp, flag) {
    const ins = t.vars.inside;
    const r = [...sp.rect];
    const shift = (dx, dy) => { r[0] += dx; r[2] += dx; r[1] += dy; r[3] += dy; };
    if (flag) {
      if (r[0] < ins[0] + MARGIN) shift(ins[0] - r[0] + MARGIN, 0);
      if (r[2] > ins[2] - MARGIN) shift(ins[2] - r[2] - MARGIN, 0);
      if (r[1] > ins[3] - MARGIN) shift(0, ins[3] - r[1] - MARGIN);
      if (r[1] < ins[1]) shift(0, ins[1] - r[1]);
      if (r[3] > ins[3] + BELOW) shift(0, ins[3] - r[3] + BELOW);
      setDrawRect(run, sp, [...r]);
    }
    r[3] = ins[3];
    setGrabRect(sp, r);
  }

  getInBasketPoint(t) { const [x, y] = getDrawPoint(t); return [x, y + IN_BASKET_DY]; }       // vslot 0x24C
  getCenterLipPoint(t) { const [x, y] = getDrawPoint(t); return [x, y + CENTER_LIP_DY]; }     // vslot 0x250

  // Draw 0x00570810
  drawItems(run, t) {
    const st = t.strip, cur = t.frame;
    const out = [[st, cur, t.rect[0], t.rect[1]]];
    for (const q of this.hosted(t)) {
      if (q === null) continue;
      out.push(...this.drawStacked(run, q));                 // (a pet or a ToySprite3D: its own Draw)
    }
    const p = t.player;
    const gi = st.commentIndex(p ? p.comment : '');
    if (gi > st.commentIndex('TakeOutA')) {
      const f = cur + st.commentCount(gi);
      const ob = st.bounds(cur), nb = st.bounds(f);
      out.push([st, f, t.rect[0] + nb[0] - ob[0], t.rect[1] + nb[1] - ob[1], true]);
    }
    return out;
  }
}
SpriteBask.EOPEN = 3;
