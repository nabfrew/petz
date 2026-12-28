// A prop that hosts real toys in slots: the Kitchen's cabinets (the exe's Sprite_Cabn, vtable 0x005A138C)
// and the Gypsy Circus' wagon shelves (Sprite_WagonShelves 0x10006650): the carrying case's code again
// (caseshelf.js, whose attributes these are).
import * as CS from '../caseshelf.js';
import { alpoRunAlways } from './_engine.js';

export class ShelfProp {
  constructor(run, p, cols, rows, inside, eopen) {
    this.run = run;
    this.s = p;
    this.cols = cols;
    this.rows = rows;
    const n = this.nslots = cols * rows;
    this.size = 1;
    this.name = null;
    const [l, t, r, b] = this.toyz = [...inside];
    const cw = Math.trunc((r - l) / cols), ch = Math.trunc((b - t) / rows);
    this.slotPoints = Array.from({ length: n }, () => [CS.crand6(run), -5]);
    this.slotRects = Array.from({ length: n }, (_, i) => {
      const x = i % cols, y = Math.trunc(i / cols);
      return [l + cw * x, t + ch * y, l + cw * (x + 1), t + ch * (y + 1)];
    });
    Object.assign(p.vars, { hosted: new Array(n).fill(null), eopen, slotted: true, moved: true, f3667: false,
      saveable: false, physical: false, clipable: false });
    p.caseDraw = () => this.drawOps();
    p.dropTest = (r2, d) => CS.getDropTest(this, r2, d, (p.vars.h10C ?? 2) === 2);
    p.moveInside = (r2, d, by) => CS.moveAlpoInside(this, r2, d, by);
  }

  // Host::InitHost(eopen, true, slots) 0x0053CC90 (InitFillOnce), LoadToyz
  initHost(name) {
    const run = this.run, ob = run.session ?? null;
    if (ob === null) { this.fill(run.st.product ?? 2, false); return; }
    this.name = name;
    CS.initFillOnce(ob.reg, ob.shl, name, (m, f) => this.fill(m, f));
    for (const rec of CS.saved(ob.reg, name)) {
      const q = CS.loadOne(run, rec);
      CS.grabbable(run, q);
      CS.moveAlpoInside(this, run, q, null);
    }
  }

  fillToy(name, slot) {                                    // Host::InitFillToyz(name, 0, slot) 0x0053CEC0
    if (this.s.vars.hosted[slot] !== null) return;
    const t = this.run.dllNew(name);
    this.run.initToy(t, true);
    CS.grabbable(this.run, t);
    CS.moveAlpoToHost(this, this.run, t, slot);
  }

  drawOps() { return CS.drawOps(this); }

  setDirty() { this.s.xsDirty = this.s.xsWhole = true; }

  added(run, t) {                                          // Host::AddAlpo, AddAlpoExtraCode
    t.vars.host_toy = this.s;
    CS.putAway(t);
    this.setDirty();
  }

  hostRemove(run, s, t) {                                  // Host::RemAlpo 0x0053E760
    const h = s.vars.hosted;
    h.forEach((q, i) => { if (q === t) h[i] = null; });
    delete t.vars.host_toy;
    this.setDirty();
    const b = run.beh[t.id];
    if (b) {
      t.vars.rem_eopen = s.vars.eopen;
      b.remInHostExtra(run, t, null, null);
      delete t.vars.rem_eopen;
    }
  }

  toys() { return this.s.vars.hosted.filter((q) => q !== null); }

  click(run, s) {                                          // Host::RunClicks 0x0053D0E0: not when shut
    if (s.vars.eopen <= 0) return;
    for (const t of this.toys().reverse()) {
      const b = run.beh[t.id];
      if (t.vars.host_toy === s && b && b.click) b.click(run, t);
    }
  }

  runAlways(run, s) {
    for (const t of this.toys().reverse()) run.runAlwaysOne(t);
    alpoRunAlways(s);
  }

  update(run, s) { this.fixRects(run, s, false); }                       // RunUpdate: FixRects(0)

  fixRects(run, s, force) {                                        // FixRects 0x0055B8B0 / 0x10001E40
    const v = this.s.vars;
    if (!v.moved && !force) return;
    v.moved = false;
    v.hosted.forEach((t, i) => {
      if (t !== null) {
        CS.moveAwayFrameTo(t, Math.trunc(i / this.cols) - this.rows + 5, this.slotRects[i], this.slotPoints[i], this.run, this.run);
      }
    });
  }

  kill(run, s) {                                           // Host::~Host 0x0053CB20 in play  [ORIG-BUG OB-179]
    if (run.session.shl.f2D) { this.saveShelf(run.session); return; }   // the last ExitArea
    const toys = this.toys();
    CS.saveToyz(run.session, this.name, toys);
    for (const t of toys) run.beh[t.id].setShouldIBeDeleted(run, t);
  }

  saveShelf(ob) {                                          // ... at the shutdown
    CS.saveToyz(ob, this.name, this.toys());
    CS.destroyToys(ob, this.run, this.toys());
  }
}
