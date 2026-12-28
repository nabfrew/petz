// A toy that is also a Host (the treat boxes, the seed boxes, the paint can, the spray bottle).
import { behOf } from '../caseshelf.js';
import { GrabToy, runClicks, takeOut } from './_grab.js';
import * as CS from '../caseshelf.js';
import { fixSessionId } from '../shell.js';
import { hostedSetDirty } from '../hold.js';
import { spriteItems } from '../scene.js';
import { alpoRunAlways } from '../scenebeh/_engine.js';

export { takeOut };

export { fixSessionId };

// Host +9: sprintf("%s %d", LoadInfo name +0x369A, +0x3698) (InitHost 0x0053CCF8)
export function hostName(t) { return `${t.vars.name || t.toy} ${t.sid ?? 0}`; }

export function registry(run) { return run.session ? (run.session.reg ?? null) : null; }

// Host::InitHost(eopen, false, 0) 0x0053CC90 and its InitFillOnce 0x0053CDE0
export function initHost(run, t, eopen, realFillOnce) {
  fixSessionId(run, t);
  Object.assign(t.vars, { hosted: [], eopen, slotted: false });
  const reg = registry(run);
  if (reg === null) { realFillOnce(run.st.product ?? 2, false); return; }
  CS.initFillOnce(reg, run.shl, hostName(t), realFillOnce);
}


// q's SetShouldIBeDeleted(1) (vslot 0x6C). PORT: its bookkeeping goes to `run` first, which frees it: with its
// toy on the case's shelf it is another run's
export function deleteChild(run, q) {
  if (run.session && CS.ownerRun(run.session, q) !== null) CS.rehome(run.session, q, run);
  run.beh[q.id]?.setShouldIBeDeleted(run, q);
}

export class ToyHost extends GrabToy {
  hosted(t) { return t.vars.hosted ?? (t.vars.hosted = []); }

  // AlpoSprite::RunClicks 0x00521210 starts with Host::RunClicks 0x0053D0E0 over the children
  click(run, t) {
    this.hostRunClicks(run, t);
    runClicks(run, this, t);
  }

  // Host::RunClicks 0x0053D0E0: EOpen 0 (0x0053D0EA): none (the closed hole, the Dancer on the case shelf)
  hostRunClicks(run, t) {
    if ((t.vars.eopen ?? this.constructor.EOPEN) < 1) return;
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) {
      const q = kids[i];
      if (q === null) continue;
      const b = behOf(run, q);
      if (b && b.click) b.click(run, q);
      if ((t.vars.eopen ?? this.constructor.EOPEN) === 1) break;
    }
  }

  // AlpoSprite::RunAlways 0x00521680: Host::RunAlways 0x0053D150, then +0x3694 = 1
  runAlways(run, t) {
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) {
      const q = kids[i];
      if (q === null) continue;
      if (q.pet) { run.runAlwaysOne(q); continue; }     // a pet child (the Wicker Basket's): its own RunAlways
      const b = behOf(run, q);
      if (b && b.runAlways) b.runAlways(run, q);
      else alpoRunAlways(q);
    }
    alpoRunAlways(t);
  }

  realFillOnce(run, t, mode, refill) {}      // Host::RealFillOnce 0x00520580: empty
  remAlpoExtra(run, t, q) { this.alpoExtraDirty(run, t); }   // AlpoSprite 0x00522000: SetDirty(1)
  addAlpoExtra(run, t, q) { this.alpoExtraDirty(run, t); }   // AlpoSprite 0x00521F90: SetDirty(1)
  // its host's FixRects(1) first (0x00521FE7 / 0x00522057): the case's on its shelf (every shelf toy's
  // MoveAwayFrameTo), a toy's (a treat box in a hole)
  alpoExtraDirty(run, t) {
    if (t.vars.in_case) run.session?.case?.fixRects(true);
    const h = t.vars.host_toy ?? null;
    if (h !== null) behOf(run, h)?.fixRects(run, h, true);
    hostedSetDirty(run, t, true);
  }

  // AlpoSprite::SetDirty(bool) 0x00521E90 on a child: its rect to this when its +0x13C is set (MoveAlpoInside's
  // SetDrawPoint comes before it is hosted, so it is), then its region +0x160
  childSetDirty(run, t, q, b = true) { hostedSetDirty(run, q, b); }

  // XSprite::DrawStacked(port, 0) 0x00468690 on a child: its Draw with its own rect as the clip
  drawStacked(run, q) { return q.petDraw ? [['pet', q]] : spriteItems(q, run.st).map((it) => [it[0], it[1], it[2], it[3], true]); }

  // Host::LoadToyz 0x0053DB60 of this toy's own list (Host vslot 0xC)
  loadHosted(run, t) {
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) this.hostAdd(run, t, CS.loadOne(run, rec));
  }

  // at shutdown: Host::~Host 0x0053CB20's SaveToyz(true) of the children, then their destructors
  saveHosted(ob, run, t) {
    const kids = this.hosted(t).filter((q) => q !== null);
    CS.saveToyz(ob, hostName(t), kids);
    for (const q of kids) {
      const b = behOf(run, q);
      if (b && b.destroy) b.destroy(ob, run, q);
    }
  }

  // Host::~Host 0x0053CB20 in play: its list and "OnceOnly" deleted, every child SetShouldIBeDeleted(1)
  // (PORT: toys only); no RemAlpoExtraCode of the class
  freed(ob, run, t) {
    const name = hostName(t);
    if (ob.shl.f2C && ob.shl.f30) {
      ob.reg.delete(`Host ${name}'s ListSize`);
      ob.reg.delete(`Host ${name}'s AlpoInfo`);
    }
    ob.reg.delete(`Host ${name}'s OnceOnly`);
    ToyHost.prototype.freeOwn.call(this, run, t);
  }

  // ~Host's last part: the children to the Crib, flagged for deletion
  freeOwn(run, t) {
    for (const q of this.hosted(t).filter((x) => x !== null && x.toy)) {
      const l = this.hosted(t);
      l.splice(l.indexOf(q), 1);
      delete q.vars.host_toy;
      const b = behOf(run, q);
      if (b) {
        b.remInHostExtra(run, q, null, null);
        b.setShouldIBeDeleted(run, q);
      }
    }
  }

  // the DLL's DLLNew(2, <this toy>.toy, index) + InitToy(1, NULL), made in the Crib
  newChild(run, t, index = 1) {
    // PORT: the kits are per run (loaded asynchronously); a box made in the Crib then taken to an
    // area makes its next item with the Crib run's kit
    const crib = run.session ? run.session.cribRun : null;
    if (!run.toyKit.has(t.toy) && crib && crib.toyKit.has(t.toy)) run.toyKit.set(t.toy, crib.toyKit.get(t.toy));
    const q = run.dllNew(t.toy, index);
    run.initToy(q, true);
    return q;
  }

  // Host::MoveAlpoInside 0x0053E1E0 -> Oberon::MoveAlpoToHost(q, this, -1) 0x0054A610
  hostAdd(run, t, q) {
    if (run.crib.includes(q)) {
      run.crib.splice(run.crib.indexOf(q), 1);
      run.remInHost(q);
    } else if (run.inArea(q)) {
      if (run.xstage) run.xstage.fixStage(q);
      run.areaRemove(q);
      run.remInHost(q);
    }
    this.hosted(t).push(q);
    q.vars.host_toy = t;
    this.addAlpoExtra(run, t, q);
    const b = behOf(run, q);
    if (b?.addInHostExtra) b.addInHostExtra(run, q, t.vars.eopen ?? this.constructor.EOPEN);   // a pet: AlpoSprite's (g_Case only)
    run.renumber();                              // 0x0054A639
  }

  // Host::RemAlpo 0x0053E760
  // PORT: `to`, the run of the area it is going to, when `run` is another (a box on the case's shelf: the Crib's)
  hostRemove(run, t, q, to = null) {
    const h = this.hosted(t);
    const i = h.indexOf(q);
    if (i >= 0) h.splice(i, 1);
    delete q.vars.host_toy;
    this.remAlpoExtra(run, t, q);
    if (to !== null && to !== run) { CS.rehome(run.session, q, to); run = to; }
    const b = behOf(run, q);
    if (b?.remInHostExtra) {
      q.vars.rem_eopen = t.vars.eopen ?? this.constructor.EOPEN;    // the host it is passed
      b.remInHostExtra(run, q, null, null);
      delete q.vars.rem_eopen;
    }
  }
}
ToyHost.EOPEN = 1;
