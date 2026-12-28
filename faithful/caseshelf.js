// The carrying case's shelf and the toys kept between runs:
import { SceneRun } from './sceneanim.js';
import { awayFrameRect } from './scene.js';
import { getDrawPoint, alpoRunAlways } from './scenebeh/_engine.js';
import { clipToPlaypen } from './toybeh/_foley.js';
import { GrabToy, cursorIn } from './toybeh/_grab.js';
import { Toy } from './toybeh/_toy.js';
import { makeHoleHere } from './digsprites.js';
import { remAlpo, setShelfRehome, hostedSetDirty } from './hold.js';
import { isBasketLike } from './spritesearch.js';

// Sprite_Case::RealFillOnce 0x0055CCC0: slot -> the toy by mode (Catz 0, Dogz 1, both 2)
export const FIRST = ['Paint Can', 'Music Box', 'Water Spray Bottle'];      // refill false only
export const SHELF = {
  3: ['Tulip Seeds', 'Daisy Seeds', 'Daisy Seeds'],
  4: ['Wood Cat Brush', 'Tug Toy', 'Wood Cat Brush'],
  5: ['Catnip Plant', 'Wool Chew Doll', 'Jingle Ball'],
  6: ['Auto-Rolling Ball', 'Red Boomerang', 'Tug Toy'],
  7: ['Jingle Ball', 'Bone Treat Box', 'Wool Chew Doll'],
  8: [null, null, 'Bone Treat Box'],
};
export const SHELF_TOYS = [...new Set([...FIRST, ...Object.values(SHELF).flat().filter((n) => n)])].sort();
const CASE_SID_START = 1000;    // InitCase(GetNewSessionID(1000)) (Oberon::InitOberon)
const N_ADJ = 37;

const cdiv = (a, b) => Math.trunc(a / b) + 0;

// (rand() >> 2) % 6 - 3 (cdq / idiv: C remainder)
export function crand6(rng) { return ((rng.rand() >> 2) % 6) - 3; }

// ------------------------------------------------------------------------------ the Crib's run
// A SceneRun over the Crib, where the toys made before any area exists are DLLNew'd (PORT: a run
// without a scene). Its toy kits: loadShelfKits.
export function cribRun(ob) {
  const r = new SceneRun('Crib', { sprites: [] }, { product: ob.shl.f278, flags: {}, choices: {} }, 1, 0, ob);
  r.area = [];
  r.crib = ob.crib;
  r.toys = [];
  r.toyKit = new Map();
  r.shl = ob.shl;
  r.playpen = ob.playpen ?? null;
  r.mod = null;
  return r;
}

// the toy kits InitCase's InitFillOnce and LoadToyz will need (dllNew is synchronous)
export async function loadShelfKits(io, ob) {
  const r = ob.cribRun;
  for (const name of SHELF_TOYS) await r.loadToy(io, name);
  for (const name of toysToLoad(ob.reg, `Case ${CASE_SID_START}`)) await r.loadToy(io, name);
}

export function ownerRun(ob, t) {
  for (const r of [ob.cribRun, ...ob.runs()]) if (r.toys.includes(t)) return r;
  return null;
}

// The behaviour of a hosted sprite.  A box on the case shelf is run with the current area's `run`, but what is in it
// may be another run's (the port's per-area dicts, ids per run): then its owner's.
export function behOf(run, q) {
  if (run.props[q.id] !== q && run.session && q.toy !== undefined) {
    const home = ownerRun(run.session, q);
    if (home) return home.beh[q.id] ?? null;
  }
  return run.beh[q.id] ?? null;
}

// The toy's bookkeeping (behaviour, toys list, props, its clip / draw closures) moves to `run`
export function rehome(ob, t, run) {
  const old = ownerRun(ob, t);
  if (old === run) return;
  let b = null;
  if (old !== null) {
    old.toys = old.toys.filter((q) => q !== t);
    b = old.beh[t.id] ?? null;
    delete old.beh[t.id];
    delete old.props[t.id];
  }
  const base = t.id;
  for (let k = 1; t.id in run.beh || t.id in run.props; k++) t.id = `${base}~${k}`;   // ids are per run
  run.toys.push(t);
  run.props[t.id] = t;
  if (b !== null) {
    run.beh[t.id] = b;
    b.run = run;
    if (t.ballz) t.ballz.run = run;              // (its body: the cursor it swings from)
    t.clip = () => clipToPlaypen(run, t);
    if (b.drawItems) t.toyDraw = () => b.drawItems(run, t);
  }
  for (const q of t.vars.hosted ?? []) if (q && q.toy) rehome(ob, q, run);   // a toy hosting toys (toybeh/_toy_host.js)
}

setShelfRehome((ob, t, run) => { if (ownerRun(ob, t) !== null) rehome(ob, t, run); });

// PORT: a toy without a ported class made for the shelf gets GrabToy (the AlpoSprite defaults); a
// ported class lacking them gets GrabToy's for the ones it lacks (closet.js makeGrabbable)
const GRAB_METHODS = ['click', 'runUpdateGrabbed', 'runClicksClicked', 'runClicksGrabbed', 'runClicksDropped'];
export function grabbable(run, t) {
  const b = run.beh[t.id];
  if (b.constructor === Toy) run.beh[t.id] = Object.assign(new GrabToy(run, t), b);
  else if (!(b instanceof GrabToy)) for (const k of GRAB_METHODS) if (typeof b[k] !== 'function') b[k] = GrabToy.prototype[k];
}

// ------------------------------------------------------------------------------ the host keys
export function hostName(c) { return `Case ${c.sid}`; }

// Host::InitFillOnce 0x0053CDE0: the key is in the registry at once, the list of toys only at a quit: after a
// crash in the first session the host is empty for good  [ORIG-BUG OB-300]
export function initFillOnce(reg, shl, name, realFillOnce) {
  const key = `Host ${name}'s OnceOnly`;
  const once = reg.get(key, -1);
  const mode = shl.f278;
  if (once === -1) realFillOnce(mode, false);
  else if (once === 0 && mode !== 0) realFillOnce(1, true);
  else if (once === 1 && mode !== 1) realFillOnce(0, true);
  reg.set(key, mode);
}

// Sprite_Lair::InitLair 0x0057A040's InitHost(3, false, 0)
export function initLairHost(ob, lair) { initFillOnce(ob.reg, ob.shl, `Lair ${lair.sid}`, () => {}); }

// ------------------------------------------------------------------------------ the case
// InitCase's InitHost(2, true, 10) 0x0053CC90 and its InitFillOnce; c.run is the session (Oberon)
export function initCaseHost(c) {
  const ob = c.run;
  c.sid = c.s.sid = ob.newSessionId(CASE_SID_START);
  c.s.vars.hosted = new Array(10).fill(null);
  c.s.vars.eopen = 2;
  c.s.vars.slotted = true;
  initFillOnce(ob.reg, ob.shl, hostName(c), (m, r) => realFillOnce(c, m, r));
}

// Sprite_Case::RealFillOnce(mode, refill) 0x0055CCC0, then FixRects(1)
export function realFillOnce(c, mode, refill) {
  if (!refill) FIRST.forEach((name, slot) => initFillToyz(c, name, 0, slot));
  if (mode === 0 || mode === 1 || mode === 2) {
    for (let slot = 3; slot < 9; slot++) {
      const name = SHELF[slot][mode];
      if (name !== null) initFillToyz(c, name, 0, slot);
    }
  }
  c.fixRects(true);
}

// Host::InitFillToyz(name, index, slot) 0x0053CEC0 into the case
export function initFillToyz(c, name, index, slot) {
  if (c.s.vars.hosted[slot] !== null) return;
  const r = c.run.cribRun;
  const t = r.dllNew(name, index);
  r.initToy(t, true);
  grabbable(r, t);
  moveAlpoToHost(c, r, t, slot);
}

// The start of the shelves' AddAlpoExtraCode (Sprite_Case 0x0055F140, the Circus wagon shelves 0x10002000):
// GetCleanUpOrder (vslot 0x1C8, +0x3B9C) 1 -> 0 and adj 0xE 1 -> 0
export function putAway(t) {
  const v = t.vars;
  if ((v.cleanup_order ?? 1) === 1) v.cleanup_order = 0;
  if (v.adj[0xE] === 1) v.adj[0xE] = 0;
}

// Oberon::MoveAlpoToHost(t, the case's host, slot) 0x0054A610
export function moveAlpoToHost(c, run, t, slot) {
  if (run.inArea(t)) {
    if (run.xstage !== null) run.xstage.fixStage(t);   // Area::RemAlpoExtraCode -> XSprite::FixStage
    run.areaRemove(t);
    run.remInHost(t);
  } else if (run.crib.includes(t)) {
    run.crib.splice(0, run.crib.length, ...run.crib.filter((q) => q !== t));
    run.remInHost(t);
  } else if (t.vars.host_toy != null) {        // out of a toy's Host (Sprite_Bask::PutStuffInShelf)
    const h = t.vars.host_toy;
    const hb = run.beh[h.id];
    if (hb) hb.hostRemove(run, h, t);
  }
  c.s.vars.hosted[slot] = t;
  const b = run.beh[t.id];
  if (c.added) {                               // the wagon shelves (scenebeh/Gypsy_Circus.js)
    c.added(run, t);
    if (b) {
      t.vars.shelf_host = () => c.fixRects(run, c.s, true);              // a frame change's (0x0052219F)
      b.addInHostExtra(run, t, c.s.vars.eopen);
      delete t.vars.shelf_host;
    }
    run.renumber();
    return;
  }
  putAway(t);
  t.vars.in_case = c.s;
  if (b) {
    t.vars.add_host = 'case';                  // the host AddInHostExtraCode is passed
    t.vars.shelf_host = () => c.fixRects(true);
    b.addInHostExtra(run, t, 2);
    delete t.vars.add_host;
    delete t.vars.shelf_host;
  }
  run.renumber();                              // 0x0054A639
}

// Oberon::MoveAlpoToHere(t, -1) 0x0054A5D0 for a toy in the case
export function moveAlpoToHere(ob, run, t) {
  const hosted = ob.case.s.vars.hosted;
  hosted.forEach((q, i) => { if (q === t) hosted[i] = null; });
  delete t.vars.in_case;
  rehome(ob, t, run);
  const b = run.beh[t.id];
  if (b) {
    t.vars.rem_host = 'case';                  // the host RemInHostExtraCode is passed
    b.remInHostExtra(run, t, null, null);
    delete t.vars.rem_host;
  }
  if (!run.inArea(t)) {
    run.area.push(t);
    run.addInHost(t);
  }
  run.renumber();                              // 0x0054A5F8
}

// SetShouldIBeDeleted(1) (vslot 0x6C) on a toy wherever it is: to the Crib, freed at the end of the frame (its
// bookkeeping goes to the current area's run first, which frees it)
export function deleteToy(ob, run, t) {
  rehome(ob, t, run);
  const b = run.beh[t.id];
  if (b) b.setShouldIBeDeleted(run, t);
}

// Sprite_Case::DestroyAllToys 0x0055E380 (Options > Clear Supply Case, 20013; case vslot 0x2F4): only in the Toy
// Closet; the toys the case itself hosts (GetHostList(ToyzMatch, 0)), slot 0 first
export function destroyAllToys(ob) {
  if (ob.current.name !== 'Toy Closet' || !ob.case) return;
  for (const t of shelfToys(ob.case).filter((q) => q !== null && !q.vars.delete)) deleteToy(ob, ob.run, t);
}

// GetHostList(ToyzMatch, 1): the slots 0..8 (null where empty)
// Sprite_Case::SetUsed 0x0055DF20 (vslot 0x278): a sound; opened up, one time in ten a toy out into the area; a push
export function caseSetUsed(c, run) {
  const r = (n) => (run.rand() >> 2) % n;
  c.playCaseSound(run, 5 + r(7));
  if (c.size === 1 && r(10) === 0) {
    const lst = c.s.vars.hosted.filter((q) => q && 'toy' in q);
    if (lst.length) {
      const t = lst[r(lst.length)];
      moveAlpoToHere(run.session, run, t);
      const x = r(11) - 5, y = r(11) - 5;
      run.beh[t.id].setVelocity(t, x, y);
    }
  }
  const x = r(3) - 1, y = r(3) - 1;
  c.setVelocity(x, y);
}

export function shelfToys(c) {
  return c.s.vars.hosted.slice(0, c.nslots).map((q) => (q !== null && q.toy ? q : null));
}

// Sprite_Case::FixRects 0x0055D9F0, the host part
export function fixShelf(c) {
  shelfToys(c).forEach((t, i) => {
    if (t !== null) moveAwayFrameTo(t, cdiv(i, c.cols) - c.rows + 5, c.slotRects[i], c.slotPoints[i], c.run);
  });
}

// MoveAwayFrameTo (vslot 0x2D0), ToySprite 0x00567F10 -> MoreAwayFrameTo 0x00567F50; a class's
// override names its own first frame (awayIndex); then FixRects(0) (vslot 0x1B0).  `run`: the toy's run
// when there is no session
export function moveAwayFrameTo(t, off, cell, pt, ob = null, run = null) {
  const a = t.away;
  if (!a) return;
  if (ob && !ob.cribRun) ob = ob.session ?? null;     // c.run: the session or an area's run
  const r = ob ? ownerRun(ob, t) : run;
  const b = r ? (r.beh[t.id] ?? null) : null;
  const f = (b && b.awayIndex ? b.awayIndex(r, t) : a.commentIndex('AwayA')) + off;
  t.vars.away_frame = f;
  t.rect = awayFrameRect(a, f, cell, pt);
  t.vars.moved = true;
  t.vars.s3BB4 = [0, 0, 0, 0];
  if (t.vars.in_case) hostedSetDirty(r ?? run, t, true);   // SetDrawRect's SetDirty(true): to the case
  if (b?.clipOverride) b.clipOverride(r, t);           // SetDrawRect's vslot 0x20C: only AlpoSprite's own asks for the host
  if (b) b.fixRects(r, t, false);
}

// Draw 0x0055F200's shelf part (size 1): DrawAwayFrameTo 0x00568080 per slot
export function drawOps(c) {
  if (c.size !== 1) return [];
  const out = [];
  for (const t of shelfToys(c)) {
    if (t === null || !t.away || !('away_frame' in t.vars)) continue;
    out.push(['frame', t.away, t.vars.away_frame, t.rect.slice(0, 2)]);
    const o = c.run.session ? ownerRun(c.run.session, t) : null, b = o ? o.beh[t.id] : null;
    if (b && b.awayOps) out.push(...b.awayOps(t));               // Sprite_Pict's override (vslot 0x2D8)
  }
  return out;
}

// Host::RunClicks 0x0053D0E0 over the shelf: slots 8..0
export function runClicks(c, run) {
  for (const t of shelfToys(c).reverse()) {
    if (t === null || !c.s.vars.hosted.includes(t)) continue;
    const o = ownerRun(run.session, t);
    const b = o !== null ? o.beh[t.id] : null;
    if (b && b.click) b.click(run, t);
  }
}

// Host::RunAlways 0x0053D150 over the shelf
export function runAlways(c, run) {
  // each toy's Host vslot 4: the bowls', the seeds' and the vases' own, else AlpoSprite's
  for (const t of shelfToys(c).reverse()) {
    if (t === null) continue;
    const o = run.session ? ownerRun(run.session, t) : run;
    const b = o ? o.beh[t.id] : null;
    if (b && b.runAlways) b.runAlways(run, t);
    else alpoRunAlways(t);
  }
}

// Sprite_Case::GetDropTest(t) 0x0055D3B0; the minimized case answers 2 as well, where its unseen shelf's edge
// reaches under it. isOpen: a cabinet's (Sprite_Cabn 0x0055B210) asks that its host state +0x353C be 2 too
export function getDropTest(c, run, t, isOpen = true) {
  const r = c.s.rect;
  const [x, y] = getDrawPoint(t);
  const inside = (q) => (q[0] <= x && x < q[2] && q[1] <= y && y < q[3]) || cursorIn(run, q);
  if (!inside(r)) return 0;
  if ((t.vars.caseable ?? true) && !containsPet(t) && isOpen) {
    if (inside(c.toyz)) return 2;
  }
  return run.inArea(c.s) ? 1 : 0;
}

// the run whose behaviour table has t (the port's per-area dicts)
const toyRun = (run, t) => (run.session ? ownerRun(run.session, t) : null) ?? run;

// GetMoreRoom (vslot 0x1AC): AlpoSprite's is false
function moreRoom(run, t) {
  const r = toyRun(run, t), b = r.beh[t.id];
  return !!(b && b.getMoreRoom && b.getMoreRoom(r, t));
}

// host's Host vslot 0x14 MoveAlpoInside(q, NULL): the paint brush into the Paint Can, the lid onto the
// present.  q leaves its host first (the port's bookkeeping: both in one run)
function intoContainer(c, run, host, q) {
  const slots = c.s.vars.hosted, old = toyRun(run, q), home = toyRun(run, host);
  if (slots.includes(q)) {
    slots.forEach((x, i) => { if (x === q) slots[i] = null; });
    delete q.vars.in_case;
    delete q.vars.host_toy;
    const b = old.beh[q.id];
    if (b) b.remInHostExtra(old, q, null, null);
  } else remAlpo(old, q);
  if (old !== home) rehome(run.session, q, home);
  return home.beh[host.id].moveAlpoInside(home, host, q, null);
}

// AlpoSprite::SpurtFromShelf 0x00523B30 (vslot 0x1F4)(speed, angle): +0x3BD8, +0x3BE0 (radians; the
// callers pass a pet's 256-step angle), DoDefaultPhysics(1) [ORIG-BUG OB-221]
export function spurtFromShelf(run, t, speed, angle) {
  t.vars.s3BD8 = speed;
  t.vars.s3BE0 = angle;
  run.beh[t.id].doDefaultPhysics(run, t, true);
}

// Sprite_Case::MoveAlpoInside(t, by) 0x0055D510
export function moveAlpoInside(c, run, t, by) {
  const [x, y] = getDrawPoint(t);
  const nearest = (ok) => {
    let best = 32000.0, at = -1;
    c.s.vars.hosted.slice(0, c.nslots).forEach((q, i) => {
      if (!ok(q)) return;
      const s = c.slotRects[i];
      const dx = cdiv(s[0] + s[2], 2) - x, dy = cdiv(s[1] + s[3], 2) - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < best) { best = d; at = i; }
    });
    return at;
  };
  const v = t.vars, slots = c.s.vars.hosted;
  if ((v.s3670 ?? -1) !== -1) {                    // 0x0055D5B0: what goes into a container
    const i = nearest((q) => q !== null && q.vars.adj[2] === v.s3670 && moreRoom(run, q));
    if (i !== -1) return intoContainer(c, run, slots[i], t);
  }
  let slot = -1;
  if ((v.s3674 ?? -1) !== -1 && moreRoom(run, t)) {   // 0x0055D6CE: a container
    slot = nearest((q) => q !== null && q.vars.adj[2] === v.s3674);
    if (slot !== -1) intoContainer(c, run, t, slots[slot]);
  }
  if (slot === -1) slot = nearest((q) => q === null);
  if (slot === -1) {
    run.event(t, 'log', 'ShelfSprite::MoveAlpoInside() - No available spot!');
    if (by !== null && isBasketLike(by)) spurtFromShelf(run, t, 0x1E, ((run.rng.rand() >> 2) & 0xFF) - 0x80);   // 0x0055D9CA
    return false;
  }
  moveAlpoToHost(c, run, t, slot);
  if (by !== null) {
    run.event(t, 'petEventFrom', 1, by);
    if (c.dropSound) run.sound(c.s, 7 + ((run.rng.rand() >> 2) % 2), 0, 100, 0, 0);   // Sprite_Cabn +0x3CAC (the fridge) 0x0055B676
  }
  c.slotPoints[slot] = [crand6(run.rng), c.slotPoints[slot][1]];
  moveAwayFrameTo(t, cdiv(slot, c.cols) - c.rows + 5, c.slotRects[slot], c.slotPoints[slot], c.run, run);
  const b = run.beh[t.id];
  if (b && b.putStuffInShelf) b.putStuffInShelf(run, t, c);   // PutStuffInShelf (vslot 0x1D0) 0x0055D87A
  return true;
}

// ------------------------------------------------------------------------------ Save / LoadToyz
// AlpoInfo::CopyAlpoInfo 0x0053C880
function alpoInfo(t) {
  const adj = [...(t.vars.adj ?? []), ...new Array(N_ADJ).fill(-1)].slice(0, N_ADJ);
  return { toy: t.toy, name: t.vars.name || t.toy, index: t.cls ?? 0, sid: t.sid ?? 0, rect: [...t.rect], adj };
}

// Host::SaveToyz(true) 0x0053DE60
export function saveToyz(ob, name, children) {
  if (!(ob.shl.f2C && ob.shl.f30)) return;
  const infos = children.filter((t) => t !== null && t.toy && t.toy !== 'Dirt' && (t.vars.saveable ?? true)
    && !t.vars.delete).map(alpoInfo);             // GetHostList: Match::ScreenAlpo 0x00545980
  if (infos.length) {
    ob.reg.set(`Host ${name}'s ListSize`, infos.length);
    ob.reg.set(`Host ${name}'s AlpoInfo`, infos);
  } else {
    ob.reg.delete(`Host ${name}'s ListSize`);
    ob.reg.delete(`Host ${name}'s AlpoInfo`);
  }
}

// the areas' destructors at shutdown, the Crib first.  Nothing of the session
// is changed (toyguard.js runs it in play)
export function saveAll(ob) {
  saveToyz(ob, 'Crib', ob.crib);                     // what found no place in the case (nothing reads it back)
  killChildren(ob, null, ob.crib);
  for (const a of ob.areas) {
    if (a.run === null) continue;
    if (!a.trn) saveToyz(ob, a.name, a.run.area);
    killChildren(ob, a.run, a.run.area);
  }
}

// Host::~Host's loop at shutdown: every child's destructor in the list's order; run null: the child's owner run
function killChildren(ob, run, children) {
  for (const q of [...children]) {
    if (q === ob.case.s) {
      ob.case.save(ob.reg);                          // ~Sprite_Case 0x0055C4C0, then its own ~Host
      saveToyz(ob, hostName(ob.case), shelfToys(ob.case));
      destroyToys(ob, null, shelfToys(ob.case).filter((t) => t !== null));
    } else if (q.toy) destroyToys(ob, run, [q]);
    else if (run !== null) {
      const b = run.beh[q.id];
      b?.saveShelf?.(ob);                            // the wagon shelves (scenebeh/Gypsy_Circus.js)
      b?.saveProp?.(ob, q);                          // a prop's dtor: SetInstData (_engine.instSave)
    }
  }
}

// the toys' own destructor tails at shutdown (a class's destroy: the Paint Can's, the Treasure Chest's,
// the Goldfish Bowl's, the picture frames' and the clocks'; PORT: only those)
export function destroyToys(ob, run, toys) {
  for (const t of toys) {
    const r = run ?? ownerRun(ob, t);
    const b = r ? r.beh[t.id] : null;
    if (b && b.destroy) b.destroy(ob, r, t);
  }
}

export function saved(reg, name) {
  const n = reg.get(`Host ${name}'s ListSize`, 0);
  return n > 0 ? [...reg.get(`Host ${name}'s AlpoInfo`, [])].slice(0, n) : [];
}

// PORT: forgets the kept toys that are not installed: a player who had both games may go on with one of them. (Those of
// the other game come back by themselves: InitFillOnce.)
export function forgetMissing(reg, names, isThere) {
  for (const name of names) {
    const left = saved(reg, name).filter((rec) => rec.name === 'Hole' || isThere(rec.toy));
    reg.set(`Host ${name}'s AlpoInfo`, left);
    reg.set(`Host ${name}'s ListSize`, left.length);
  }
}

// one AlpoInfo of Host::LoadToyz 0x0053DB60 (its own LoadToyz: a class's loadToyz)
const OLD_SID = 500;       // PORT: records saved by older port versions have the id 0; out of the way of the boxes' ids
export function loadOne(run, rec) {
  const t = run.dllNew(rec.toy, rec.index);
  t.sid = rec.sid || OLD_SID;
  t.rect = [...rec.rect];                      // SetDrawRect; not clipped: it has no host before InitToy
  t.vars.moved = true;
  t.vars.s3BB4 = [0, 0, 0, 0];
  t.xsDirty = t.xsWhole = true;
  run.beh[t.id]?.clipOverride?.(run, t);       // (the Auto-Rolling Ball's asks for no host)
  t.vars.adj = [...rec.adj];
  run.initToy(t, false);
  const b = run.beh[t.id];
  if (b && b.loadToyz) b.loadToyz(run, t);
  return t;
}

// Host::LoadToyz for an area; what was buried in a hole is not loaded  [ORIG-BUG OB-301]
export function loadToyzArea(run, name) {
  for (const rec of saved(run.session.reg, name)) {
    if (rec.name === 'Hole') {
      const r = rec.rect;
      makeHoleHere(run, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
      continue;
    }
    run.moveToArea(loadOne(run, rec));
  }
}

// InitCase's LoadToyz (vslot 0xC) at its end
export function loadToyzCase(c) {
  const r = c.run.cribRun;
  for (const rec of saved(c.run.reg, hostName(c))) {
    const t = loadOne(r, rec);
    grabbable(r, t);
    moveAlpoInside(c, r, t, null);
  }
}

// the toy DLLs a LoadToyz will make, those inside a toy host (the Treasure Chest) included
export function toysToLoad(reg, name) {
  return saved(reg, name).filter((rec) => rec.name !== 'Hole')
    .flatMap((rec) => [rec.toy, ...toysToLoad(reg, `${rec.name} ${rec.sid}`)]);
}

// AlpoSprite::GetContainsPet 0x005227A0 (vslot 0x214): a pet in its own Host (the Wicker Basket)
export function containsPet(t) { return (t.vars.hosted ?? []).some((q) => q && 'pet' in q); }
