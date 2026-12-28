// Sprite_Hole and Sprite_Dirt, the two sprites a digging dog makes, and the area's MakeHoleHere /
// MakeDirtHere / GetHoleTypeName.
import { loadFilmstrip } from './filmstrip.js';
import { moveAlpoToHere, remAlpo } from './hold.js';
import { getDrawPoint, setDrawPoint, alpoRunAlways } from './scenebeh/_engine.js';
import { cursorIn } from './toybeh/_grab.js';
import { clipToPlaypen, setDrawRect, surfaceAt } from './toybeh/_foley.js';
import { newToyVars, Toy } from './toybeh/_toy.js';
import { ToyHost } from './toybeh/_toy_host.js';
import { ToySprite3D } from './toybeh/_toy_sprite3d.js';
import { F_ROTATION } from './fudger.js';

const REZ = 'Petz_4_Rez';
export const ID_DIG = 0x7D0;                        // GetNewSessionID(0x7D0) / InitDirt's LoadInfo id
const HOLE_TYPES = { 1: 'D1', 2: 'G1', 11: 'S1' };  // GetHoleTypeName 0x00529390
const DIRT_NAMES = { 2: 'Grass', 11: 'Sand' };      // MakeDirtHere 0x005294D0, else "Dirt"
const E_TYPE_HOLE = 4, E_TYPE_DIRT = 6;
const Z_DIG = -40000;                               // +0x3B70
const HOLE_ADJ = [[2, 0x10], [6, 1], [7, -1], [9, 0], [0x19, 0x3C]];
const DIRT_ADJ = [[2, 0xD], [6, 9], [7, 0xF], [8, 0x3C], [9, 0x3C], [0xA, 100]];
const cdiv = (a, b) => Math.trunc(a / b);

// The three Hole_<type>.flm strips, loaded ahead (SceneRun.create): run.holeStrips.
export async function loadHoleStrips(io) {
  const out = {};
  for (const k of Object.values(HOLE_TYPES)) out[k] = await loadFilmstrip(io, REZ, `HOLE_${k}`).catch(() => null);
  return out;
}

// DownloadArea::GetHoleTypeName 0x00529390 (area vslot 0x124) -> "D1" / "G1" / "S1" or null
export const getHoleTypeName = (run, x, y) => (run.user ? run.user.holeType(x, y) : HOLE_TYPES[surfaceAt(run, x, y)] ?? null);   // (Area_Editor's 0x1000E3C0)

function newSprite(run, kind, strip, Cls) {
  // PORT (ids only): the number made so far in this run (a freed one leaves run.beh: its id is not reused)
  run.digMade ??= {};
  const n = run.digMade[kind] ?? 0;
  run.digMade[kind] = n + 1;
  const t = run.prep({ id: `${kind.toLowerCase()}:${n}`, toy: kind, strip, away: null, frame: 0, rect: [0, 0, 0, 0],
    z: 0, flag: true, draw: null, zfix: null, zmode: null, stacked: false });
  if (t.player) t.player.cur = -1;                  // new Filmstrip: +0x1A = -1
  t.vars = newToyVars();
  Object.assign(t.vars, { f365C: false, caseable: false, f365E: false });   // the AlpoSprite ctor's
  t.sid = ID_DIG;
  const b = new Cls(run, t);
  run.beh[t.id] = b;
  t.generic = false;
  t.clip = () => clipToPlaypen(run, t);
  t.toyDraw = () => b.drawItems(run, t);
  return [t, b];
}

// Sprite_Hole
export class Hole extends Toy {
  // Sprite_Hole::InitHole 0x00578E60
  initHole(run, t, x, y, kind) {
    const v = t.vars;
    v.adj[0] = E_TYPE_HOLE;                         // InitAlpoSprite(LoadInfo(id, "Hole"), 4)
    v.name = 'Hole';
    v.physical = false;                             // ctor: +0x3669 = 0
    v.f3667 = false;                                // ... and +0x3667 = 0 (GetGrabable)
    t.z = Z_DIG;
    t.flag = true;
    const st = t.strip;
    const i = st.commentIndex('HoleA');
    v.f3C80 = st.commentCount(i) - 6;
    const p = t.player;
    p.cur = 0;                                      // the strip's +0x1A = 0
    p.pushFrame(cdiv(this.getAdj(t, 8) * v.f3C80, 100));
    setDrawRect(run, t, st.bounds(i));              // vslot 0x2C
    setDrawPoint(t, x, y);                          // vslot 0x38
    for (const [k, a] of HOLE_ADJ) this.setAdj(t, k, a);
    run.crib.push(t);                               // Oberon::AddAlpo: the Crib host
    this.addInHostExtra(run, t, 3);
    v.hosted = [];                                  // Host::InitHost(1, 0, 0): EOpen 1
    v.eopen = 1;
    v.slotted = false;
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
    t.moveInside = (r, d, by) => this.moveAlpoInside(r, t, d, by);
  }

  // Sprite_Hole::RunAlways 0x00579080
  runAlways(run, t) {
    const kids = t.vars.hosted;
    for (let i = kids.length - 1; i >= 0; i--) if (kids[i] !== null) run.runAlwaysOne(kids[i]);
    alpoRunAlways(t);
    t.vars.eopen = this.getAdj(t, 8) >= 0x50 ? 1 : 0;
  }

  // AlpoSprite::RunClicks 0x00521210: Host::RunClicks on the children; +0x3667 = 0: no more
  click(run, t) { this.hostRunClicks(run, t); }

  // its Host part, as every toy host's (toybeh/_toy_host.js; borrowed at the call: the modules import each other)
  hosted(t) { return t.vars.hosted; }
  hostRunClicks(run, t) { ToyHost.prototype.hostRunClicks.call(this, run, t); }
  hostRemove(run, t, q) { ToyHost.prototype.hostRemove.call(this, run, t, q); }
  addAlpoExtra(run, t, q) { this.alpoExtraDirty(run, t); }
  remAlpoExtra(run, t, q) { this.alpoExtraDirty(run, t); }
  alpoExtraDirty(run, t) { ToyHost.prototype.alpoExtraDirty.call(this, run, t); }
  childSetDirty(run, t, q, b = true) { ToyHost.prototype.childSetDirty.call(this, run, t, q, b); }
  freed(ob, run, t) { ToyHost.prototype.freed.call(this, ob, run, t); }
  freeOwn(run, t) { ToyHost.prototype.freeOwn.call(this, run, t); }

  // ToySprite::RunUpdate 0x00567DE0: no child's (Host::RunUpdate 0x0053D1B0 wants EOpen 3; it is 0 or 1),
  // no physics, UpdateFilmstripAndRect
  update(run, t) {
    this.alpoRunUpdate(run, t);
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Hole::FixRects 0x00579230
  fixRects(run, t, flag) {
    const v = t.vars;
    v.f3C70 = [...t.rect];
    if (v.moved || flag) {
      v.moved = false;                              // SetMoved(0)
      const r = v.f3C70;
      for (const c of [...(v.hosted ?? [])]) if (c !== null) setDrawPoint(c, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    }
  }

  // Sprite_Hole::Dig(bool) 0x005794D0
  dig(run, t, deeper) {
    let a = this.getAdj(t, 8);
    a = deeper ? Math.min(a + 3, 100) : Math.max(a - 6, 0);
    this.setAdj(t, 8, a);
    t.player.pushFrame(cdiv(a * t.vars.f3C80, 100));
    return deeper ? a >= 100 : a <= 0;
  }

  getMoreRoom(t) { return this.getAdj(t, 8) >= 0x50; }   // 0x00578D80

  // Sprite_Hole::GetDropTest 0x005790E0 (vslot 0x1A8): GetHoleable = vars f365E / holeable
  getDropTest(run, t, d) {
    const r = t.vars.f3C70 ?? [0, 0, 0, 0], [x, y] = getDrawPoint(d);
    if (!(r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) && !cursorIn(run, r)) return 0;
    const dv = d.vars ?? {};
    if ((dv.f365E || dv.holeable) && this.getMoreRoom(t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }

  // Sprite_Hole::MoveAlpoInside 0x005791C0 (Host vslot 0x14)
  moveAlpoInside(run, t, sp, arg) {
    const r = t.vars.f3C70 ?? [0, 0, 0, 0];
    setDrawPoint(sp, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    sp.vars.s3BB4 = [...r];                         // SetGrabRect (vslot 0x230)
    remAlpo(run, sp);                               // Oberon::MoveAlpoToHost(sp, hole, -1)
    const kids = t.vars.hosted;
    sp.vars.s3B78 = kids.length;
    kids.push(sp);
    sp.vars.host_toy = t;                           // +0x3B68
    this.addAlpoExtra(run, t, sp);
    const b = run.beh[sp.id];
    if (b && 'toy' in sp) b.addInHostExtra(run, sp, t.vars.eopen);
    run.numberSprites();
    return true;
  }

  // Sprite_Hole::Draw 0x00579580: AlpoSprite::Draw only when adj 8 >= 3
  drawItems(run, t) { return this.getAdj(t, 8) < 3 ? [] : [[t.strip, t.frame, t.rect[0], t.rect[1]]]; }
}

// Sprite_Dirt: a ballz body (toyballz.js)
Hole.EOPEN = 1;

export class Dirt extends ToySprite3D {
  // Sprite_Dirt::InitDirt 0x00577150
  initDirt(run, t, x, y, name) {
    const v = t.vars;
    v.adj[0] = E_TYPE_DIRT;                         // InitAlpoSprite(LoadInfo(0x7D0, "Dirt"), 6)
    v.name = 'Dirt';
    v.clipable = false;                             // ctor: +0x3665 = 0
    v.f3667 = v.saveable = false;                   // ... +0x3667 (GetGrabable) = +0x366A = 0
    v.lnz = name;
    t.z = Z_DIG;
    t.flag = true;
    setDrawPoint(t, x, y);
    this.buildBody(run, t, name);                   // vslot 0x31C: the LNZ seed, the clock reseed, 151 draws
    for (const [k, a] of DIRT_ADJ) this.setAdj(t, k, a);
    run.crib.push(t);                               // Oberon::AddAlpo
    this.addInHostExtra(run, t, 3);
  }

  // Sprite_Dirt::RunUpdate 0x00577230: the rotation fudgers' aimOff = 0, ScriptSprite::PopScript
  update(run, t) { t.ballz.clearAimOffs(); t.ballz.popScript(); }

  animate(run, t, x, y, angle, action) {
    setDrawPoint(t, x, y);
    t.ballz.setFudgerNow(F_ROTATION, angle);        // +0x1E0 Fudger::SetFudgerNow 0x00443F50
    t.ballz.pushStoredAction(action);               // PushStoredAction(action, -1, 0) (vslot 0xAC)
  }

  // Sprite_Dirt::DoDirtDigsAnimation 0x00577250
  doDigsAnimation(run, t, x, y, angle) { if (t.ballz.getNumFramesRemaining() === 0) this.animate(run, t, x, y, angle, 0); }

  // Sprite_Dirt::DoDirtFillAnimation 0x005772A0: ResetStack(2, 5) first (vslot 0x84)
  doFillAnimation(run, t, x, y, angle) { t.ballz.resetStack(2, 5); this.animate(run, t, x, y, angle, 1); }

  drawItems() { return []; }                        // the ballz (petDraw, toyballz.js), no filmstrip
}

// DownloadArea::MakeHoleHere 0x00529400 (area vslot 0x84) -> the hole or null
export function makeHoleHere(run, x, y) {
  const kind = getHoleTypeName(run, x, y);
  if (kind === null) return null;
  const [t, b] = newSprite(run, 'Hole', run.holeStrips[kind], Hole);
  b.initHole(run, t, x, y, kind);
  moveAlpoToHere(run, t, -1);                       // Oberon::MoveAlpoToHost(hole, area, -1)
  return t;
}

// DownloadArea::MakeDirtHere 0x005294D0 (area vslot 0x88) -> the dirt
export function makeDirtHere(run, x, y) {
  const name = DIRT_NAMES[surfaceAt(run, x, y)] ?? 'Dirt';
  const [t, b] = newSprite(run, 'Dirt', null, Dirt);
  b.initDirt(run, t, x, y, name);
  moveAlpoToHere(run, t, -1);
  return t;
}
