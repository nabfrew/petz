// Sprite_PCan and Sprite_PBru: the exe's paint can and its brush.
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { GrabToy, cursorIn, toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { setGrabRect } from './_sprite_box.js';
import { getIsBehind } from './_sprite_spra.js';
import { Toy } from './_toy.js';
import { ToyHost, initHost, fixSessionId, hostName } from './_toy_host.js';
import { hostedSetDirty, setDirtyRect, setDirtyRegion } from '../hold.js';
import { loadFilmstrip } from '../filmstrip.js';
import * as SS from '../spritesearch.js';
import * as PA from '../paint.js';
import { createHeadShot } from '../headshot.js';
import { brainOf } from '../petsensors.js';
import * as CS from '../caseshelf.js';

export const NATIVE = 7;             // the colour the strips are drawn in (index 0x50)
const SRC = 0x50;                    // RemapColor's source range start
export const N_COLORS = 14;          // the popup's items (ids 100..113)
export const MENU_ID = 100;
const BRUSH_OFF = [-18, -10];        // dwords 0x005A93E0 / 0x005A93E4
const WIGGLE_MAX = 0x16F8;           // g_CursorSprite+0x3CC4 above this: no paint
const CAN_PAINT_WAIT = 0xE;          // Sprite_PCan::Paint's +0x3C80
const HEAD_SHOT = 0xF3;
const EV_PAINTED = 0xE;
const ADJ_BRUSH = 0x13;
const ADJ_CAN = 0x14;
const colorKey = (t) => `${t.vars.name || t.toy} ${t.sid ?? 0}'s Paint Color`;
const registry = (run) => (run.session ? (run.session.reg ?? null) : null);

// Filmstrip::RemapColor(src, dst, n) 0x00442D50 on this sprite's copy of orig
export function remapColor(orig, src, dst, n) {
  if (!orig) return null;
  const data = new Uint8Array(orig.flm);
  for (let k = 0; k < n; k++) {
    const a = src + k, b = dst + k;
    if (a === b) continue;
    for (let i = 0; i < data.length; i++) if (data[i] === a) data[i] = b;
  }
  const s = Object.assign(Object.create(Object.getPrototypeOf(orig)), orig);
  s.flm = data;
  return s;
}

function screenSaver(run) {          // g_ShlGlobals+0x2B (PORT: 0)
  const shl = run.session ? run.session.shl : null;
  return !!(shl && shl.f2B);
}

// GetInstData("%s %d's Paint Color", &c, 4, 3, 0): the stored value, else c
function instColor(run, t, c) {
  const reg = registry(run);
  return reg === null ? c : reg.get(colorKey(t), c);
}

// the dtors' tail (~Sprite_PBru 0x0057AA20 / ~Sprite_PCan 0x0057B340) at shutdown
export function saveColor(ob, t) {
  if (!(ob.shl.f2C && ob.shl.f30) || !(t.vars.saveable ?? true)) return;
  if (ob.shl.f2D) ob.reg.set(colorKey(t), t.vars.color);
  else ob.reg.delete(colorKey(t));
}

const inRect = (r, x, y) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];

// Sprite_PBru::Paint 0x0057ACF0 / Sprite_PCan::Paint 0x0057BAB0 up to the painted branch
function paint(run, beh, t, off, color) {
  if ((run.vars.cursorWiggles ?? 0) > WIGGLE_MAX && !screenSaver(run)) return false;
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.ChrzMatch(), 0, run);
  let [x, y] = getDrawPoint(t);
  x += off[0]; y += off[1];
  const cs = run.case ? run.case.s : null;
  for (let i = lst.length - 1; i >= 0; i--) {
    const q = lst[i];
    if (!inRect(q.rect, x, y)) continue;
    if (cs && getIsBehind(run, q, cs) && inRect(cs.rect, x, y)) return false;
    let painted = false;
    if (SS.isPet(q)) {
      const br = brainOf(q);
      if (br) {                       // PORT: a pet without a brain has no BallState here
        const g = PA.hitColorGroupTest(br, q.rect, [x, y]);
        const ss = screenSaver(run);
        if (g >= 0 && !(ss && !q.vars.f39AC_200)) {
          const pd = q.pet.drawer;
          PA.setGroupColor(pd, g, color, ss);
          PA.applyToScene(pd);
          run.event(q, 'painted', g, color);
          const who = t.vars.s3C40 ?? null;
          br.pushEvent(EV_PAINTED, t, who !== null ? who : SS.CURSOR);
          if (!ss) { run.event(q, 'createHeadShot', HEAD_SHOT); createHeadShot(q.pet); }
          painted = true;
        }
      }
    }
    if (SS.isMouse(q)) {
      const mo = q.mouseObj ?? null;
      if (mo !== null) {                         // XBallz::SetGroupBallColor 0x0042CCB0 (mice.js)
        PA.setGroupBallColor(mo.drawer, 9, color, screenSaver(run));
        PA.applyToScene(mo.drawer);
      }
      run.event(q, 'painted', 9, color);
      return true;
    }
    return painted;
  }
  return false;
}

function paintTail(run, beh, t) {
  const p = t.player;
  if ((t.vars.s3C40 ?? null) !== null && p && p.empty()) p.pushGroup('UsedA');
  beh.foley(run, t, 8, -1);
}

function setStrips(t, c) {
  t.strip = remapColor(t.vars.strip0, SRC, 10 * c + 10, 10);
  t.away = remapColor(t.vars.away0, SRC, 10 * c + 10, 10);
}

export function menuItems(c) {
  return Array.from({ length: N_COLORS }, (_, i) => ({ id: MENU_ID + i, text: '',
    swatch: Array.from({ length: 10 }, (__, k) => 10 * i + 10 + k), current: i === c }));
}

// PetzApp_DoWMCommand 0x004741B3: ids 100..113 -> shl+0x498 vslot 0x2F4 SetColor(id - 100), shl+0x498 = NULL
export function menuPick(ob, c) {
  const t = ob.shl.f498 ?? null;
  if (t !== null) {
    const r = CS.ownerRun(ob, t);
    const b = r ? r.beh[t.id] : null;
    if (b) b.setColor(r, t, c);
  }
  ob.shl.f498 = null;
}

export class SpritePCan extends ToyHost {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_PCan ctor 0x0057B286
  // Sprite_PCan::Sprite_PCan 0x0057B1D0
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s366C: 5, s3674: 0x13,
      mouth: [0, 0, 0, 0], s3C80: 0, color: NATIVE, hosted: [], eopen: 2, strip0: t.strip, away0: t.away });
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
    t.moveInside = (r, d, by) => this.moveAlpoInside(r, t, d, by);
  }

  // Sprite_PCan::InitToyExtraCode 0x0057B4C0 (PORT: the session id fixed here)
  exeInitExtra(run, t, first) {
    fixSessionId(run, t);
    this.setColor(run, t, instColor(run, t, t.vars.color));
  }

  initHostStuff(run, t) { initHost(run, t, 2, (m, r) => this.realFillOnce(run, t, m, r)); }   // 0x0057B520

  // RealFillOnce 0x0057B540
  realFillOnce(run, t, mode, refill) {
    if (refill) return;
    const q = this.newChild(run, t, 1);
    this.moveAlpoInside(run, t, q, null);
  }

  // Host::LoadToyz 0x0053DB60 of the can (Host vslot 0xC)
  loadToyz(run, t) {
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) {
      const q = CS.loadOne(run, rec);
      this.moveAlpoInside(run, t, q, null);
    }
  }

  // at shutdown: ~Sprite_PCan's colour, Host::~Host's SaveToyz(true), the brush's destructor
  destroy(ob, run, t) {
    saveColor(ob, t);
    const kids = this.hosted(t).filter((q) => q !== null);
    CS.saveToyz(ob, hostName(t), kids);
    for (const q of kids) {
      const b = CS.behOf(run, q);
      if (b && b.destroy) b.destroy(ob, run, q);
    }
  }

  freed(ob, run, t) {                                // freed in play
    saveColor(ob, t);
    super.freed(ob, run, t);
  }

  getColor(run, t) { return t.vars.color; }          // 0x0057B300 (vslot 0x2F0)

  // SetColor 0x0057B940 (vslot 0x2F4)
  setColor(run, t, c) {
    t.vars.color = c;
    setStrips(t, c);
    for (const q of this.hosted(t)) {
      if (q !== null && q.vars.adj[2] === ADJ_BRUSH) {
        const b = CS.behOf(run, q);
        if (b) b.setColor(run, q, c);
      }
    }
    hostedSetDirty(run, t, true);
    return c;
  }

  getMoreRoom(run, t) { return !this.hosting(t); }   // 0x0057B2E0

  hosting(t) { return this.hosted(t).some((q) => q !== null); }

  // GetDropTest(d) 0x0057B7B0
  getDropTest(run, t, d) {
    const r = t.vars.mouth;
    const [x, y] = getDrawPoint(d);
    if (!(inRect(r, x, y) || cursorIn(run, r))) return 0;
    if ((d.vars.pcanable ?? false) && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }

  // MoveAlpoInside(q, by) 0x0057B890
  moveAlpoInside(run, t, q, by) {
    const r = t.vars.mouth;
    setDrawPoint(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    setGrabRect(q, r);
    if (by !== null) this.foley(run, t, 5, -1);
    this.hostAdd(run, t, q);
    return true;
  }

  // AddAlpoExtraCode 0x0057BDF0
  addAlpoExtra(run, t, q) {
    if (t.player) t.player.pushGroup('RestingB');
    run.updateFilmstripAndRect(t);
  }

  // RemAlpoExtraCode 0x0057BE30
  remAlpoExtra(run, t, q) {
    if (t.player) t.player.pushGroup('RestingA');
    run.updateFilmstripAndRect(t);
    this.foley(run, t, 3, -1);
  }

  // RemInHostExtraCode 0x0057BE80
  remInHostExtra(run, t, grabbed, resting) {
    const h = this.hosting(t);
    super.remInHostExtra(run, t, h ? 'GrabbedB' : 'GrabbedA', h ? 'RestingB' : 'RestingA');
  }

  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, this.hosting(t) ? 'GrabbedB' : 'GrabbedA'); }   // 0x0057B730

  // RunClicksDropped 0x0057B760
  runClicksDropped(run, t, dropped, resting) {
    const h = this.hosting(t);
    toyRunClicksDropped(run, this, t, h ? 'DroppedB' : 'DroppedA', h ? 'RestingB' : 'RestingA');
  }

  // RunClicksClicked 0x0057B5E0: the colour popup (ShellRequest 9)
  runClicksClicked(run, t) {
    const ob = run.session ?? null;
    const r = t.rect;
    const pt = [r[2] - 3, cdiv(r[1] + r[3], 2)];       // PORT: ClientToScreen: the client point
    if (ob === null) { run.event(t, 'popupMenu', 'paint', pt); return; }
    const shl = ob.shl;
    [shl.f48C, shl.f490] = pt;
    shl.f494 = 0;
    shl.f498 = t;
    ob.pushRequest(9, { items: menuItems(t.vars.color), at: pt, menu: 'paint' });
  }

  // MoveAwayFrameTo 0x0057BDA0
  awayIndex(run, t) { return t.away.commentIndex(this.hosting(t) ? 'AwayA' : 'AwayB'); }

  inCase(run, t) { return !!t.vars.in_case; }

  // FixRects 0x0057BED0
  fixRects(run, t, flag) {
    const v = t.vars;
    const r = [...t.rect];
    r[3] = r[1] + (this.inCase(run, t) ? 0xF : 0x1E);
    v.mouth = r;
    const kids = this.hosted(t).filter((q) => q !== null);
    if (v.moved || flag) {
      v.moved = false;
      for (const q of kids) {
        setDrawPoint(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
        this.childSetDirty(run, t, q);                 // SetDrawPoint's SetDirty(true)
      }
    }
    for (const q of kids) {
      setGrabRect(q, r);
      setDirtyRect(run, t, q.rect, false);             // 0x0057C063
      setDirtyRegion(run, t, q, false);                // 0x0057C07A
    }
  }

  // RunUpdate 0x0057B590
  update(run, t) {
    this.alpoRunUpdate(run, t);
    t.vars.s3C80 = Math.max(t.vars.s3C80 - 1, 0);
    run.updateFilmstripAndRect(t);
  }

  // SetUsed 0x0057B910
  setUsed(run, t, who = null) {
    if (t.vars.s3C80 === 0) this.paint(run, t);
    super.setUsed(run, t, who);
  }

  // Paint 0x0057BAB0
  paint(run, t) {
    if (paint(run, this, t, [0, 0], t.vars.color)) {
      t.vars.s3C80 = CAN_PAINT_WAIT;
      paintTail(run, this, t);
    }
  }
}
SpritePCan.EOPEN = 2;
SpritePCan.ADJ = [];

const strips = new Map();      // the brushes' strips, loaded by preload

export class SpritePBru extends GrabToy {
  static nameOf() { return 'Paint Brush'; }

  static async preload(io, run, name) {
    for (const base of [this.BASE, this.BASE + '_AWAY']) {
      const key = `${name}/${base}`;
      if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, base));
    }
  }

  // Sprite_PBru::Sprite_PBru 0x0057A8F0
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, pcanable: true, f3660: true, s3670: 0x14,
      name: 'Paint Brush', s3C70: 0, color: NATIVE });
  }

  // the DLL's InitToyResources: PBru_X1.flm (+0x3C2C, frame 0) and PBru_X1_Away.flm (+0x3C68)
  initResources(run, t) {
    const B = this.constructor.BASE;
    t.strip = strips.get(`${t.toy}/${B}`);
    t.away = strips.get(`${t.toy}/${B}_AWAY`);
    t.vars.strip0 = t.strip;
    t.vars.away0 = t.away;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  // Sprite_PBru::InitToyExtraCode 0x0057ABA0
  exeInitExtra(run, t, first) {
    fixSessionId(run, t);
    this.setColor(run, t, instColor(run, t, t.vars.color));
  }

  destroy(ob, run, t) { saveColor(ob, t); }          // ~Sprite_PBru 0x0057AA20

  freed(ob, run, t) { this.destroy(ob, run, t); }    // freed in play

  getColor(run, t) { return t.vars.color; }          // 0x0057A9E0 (vslot 0x2F4)

  // SetColor 0x0057ACA0 (vslot 0x2F0)
  setColor(run, t, c) {
    t.vars.color = c;
    setStrips(t, c);
    hostedSetDirty(run, t, true);
    return c;
  }

  // AddInHostExtraCode 0x0057B010
  addInHostExtra(run, t, hostOpen) {
    super.addInHostExtra(run, t, hostOpen);
    const h = t.vars.host_toy ?? null;
    if (h !== null && h.vars.adj[2] === ADJ_CAN) {
      const b = CS.behOf(run, h);
      if (b && b.getColor) this.setColor(run, t, b.getColor(run, h));
    }
  }

  // RunUpdate 0x0057AC00
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    v.s3C70 = Math.max(v.s3C70 - 1, 0);
    if ((v.s3C40 ?? null) !== null && v.s3C70 === 0) this.paint(run, t);
    run.updateFilmstripAndRect(t);
  }

  // SetUsed 0x0057AC70
  setUsed(run, t, who = null) {
    if (t.vars.s3C70 === 0) this.paint(run, t);
    Toy.prototype.setUsed.call(this, run, t, who);
  }

  // Paint 0x0057ACF0
  paint(run, t) {
    if (paint(run, this, t, BRUSH_OFF, t.vars.color)) {
      const st = t.strip;
      t.vars.s3C70 = st.commentCount(st.commentIndex('UsedA'));
      paintTail(run, this, t);
    }
  }
}
SpritePBru.BASE = 'PBRU_X1';
SpritePBru.ADJ = [];
