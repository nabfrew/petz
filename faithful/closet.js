// The Toy Closet and the Clothes Closet: Sprite_TClo / Sprite_CClo (the same exe code over two lists).
import { toyEvent } from './banner.js';
import { setDirty, setDirtyRect } from './xstage.js';
import { setGrabbing, userGrab, GrabToy, grabCursor } from './toybeh/_grab.js';
import { Toy } from './toybeh/_toy.js';
import { userStopSprite } from './petcase.js';
import { getDrawPoint, alpoRunAlways } from './scenebeh/_engine.js';
import { getHostList, areaHost, ToyzMatch, ClotMatch, isClot, F_AREAS, getAdj, CURSOR } from './spritesearch.js';
import * as CS from './caseshelf.js';
import { xcursor, WAIT } from './cursorsprite.js';
import { Registry, Downloads } from './shell.js';

export const KINDS = {
  Toy_Closet: { name: 'Toy Closet', clothing: false, inset: [7, 8, 10, 10, 10] },          // 0x005A2C18
  Clothes_Closet: { name: 'Clothes Closet', clothing: true, inset: [10, 10, 10, 11, 12] },  // 0x005A1A80
};
const COLS = 8, ROWS = 5;            // ctor +0x3CF8 / +0x3CFC
const TAKEN = 14;                    // the cell's countdown after a take (0x00565A54)
const SID_START = 1000;              // the DLL's InitTClo(GetNewSessionID(1000), ..)
const BUTTS = ['ButtA', 'ButtB'];    // Sprite_TClo_ButtonNames 0x0063096C

const cdiv = (a, b) => Math.trunc(a / b);
const inRect = (pt, r) => pt != null && r[0] <= pt[0] && pt[0] < r[2] && r[1] <= pt[1] && pt[1] < r[3];

// LoadInfo::IsClothingSpec 0x00545760: the short id >= 15000
export const isClothingSpec = (e) => e.id >= 15000;

// LoadInfo+0x202, the DLL's path (PORT: relative)
export function loadInfoPath(e) {
  const folder = e.module.split('/')[0];
  return `\\Resource\\${folder}\\${e.name}.${folder === 'Clothes' ? 'clo' : 'toy'}`;
}

// the closet's list filter (LoadToyzData 0x005662E0 / LoadClotData 0x005609B0)
export const closetEntries = (downloads, clothing) => downloads.toyz.filter((e) => (e.flags & 2) && isClothingSpec(e) === clothing);

// the kits the closet's code makes synchronously (DLLNew(3) the _Away strips, DLLNew(2) the items):
// loaded with the area (sceneanim.js SceneRun.create -> the scene module's preload)
export async function preloadCloset(io, run, scene) {
  const dl = run.session ? run.session.downloads : await Downloads.load(io, run.st.product ?? 2);
  run.closetDownloads = dl;
  for (const e of closetEntries(dl, KINDS[scene].clothing)) await run.loadToy(io, e.name);
}

// PORT: the item taken out gets AlpoSprite::RunClicks and the grab
// defaults it lacks (GrabToy's); a toy without a ported class through caseshelf grabbable
const GRAB_METHODS = ['click', 'runUpdateGrabbed', 'runClicksClicked', 'runClicksGrabbed', 'runClicksDropped'];
export function makeGrabbable(run, t) {
  const b = run.beh[t.id];
  if (b.constructor === Toy) { CS.grabbable(run, t); return; }
  if (b instanceof GrabToy) return;
  for (const k of GRAB_METHODS) if (typeof b[k] !== 'function') b[k] = GrabToy.prototype[k];
}

// Sprite_TClo / Sprite_CClo for the scene's 'closet' sprite s
export class Closet {
  constructor(run, s, scene) {
    const k = KINDS[scene];
    this.run = run;
    this.s = s;
    this.name = k.name;
    this.clothing = k.clothing;
    this.inset = k.inset;
    this.strip = s.strip;
    this.cols = COLS; this.rows = ROWS;
    this.entries = []; this.badges = []; this.aways = [];       // +0x3CAC / +0x3CB8 / +0x3CC4
    this.reload = true;                                         // +0x3CD0
    this.scroll = 0;                                            // +0x3CD4
    this.area = [0, 0, 0, 0];                                   // +0x3CD8
    this.dirtyRect = [0, 0, 0, 0];                              // +0x3CE8
    this.cw = 0; this.ch = 0;                                   // +0x3D00 / +0x3D04
    this.cells = Array.from({ length: COLS * ROWS }, () => [0, 0, 0, 0]);   // +0x3D08
    this.countdown = new Array(COLS * ROWS).fill(0);            // +0x3D14
    this.putBack = [];                                          // +0x3D20
    this.buttons = [[0, 0, 0, 0], [0, 0, 0, 0]];                // +0x3C68 / +0x3C78
    this.bstate = [0, 0]; this.press = [0, 0]; this.out = [0, 0];   // +0x3C88 / +0x3C90 / +0x3C98
    this.tick = 0;                                              // +0x3C9C
    this.initCloset();
  }

  // InitTClo 0x00565550 / InitCClo 0x0055FC20
  initCloset() {
    const s = this.s, ob = this.run.session ?? null;
    this.sid = s.sid ?? SID_START;                              // GetNewSessionID(1000): SceneRun.prep
    s.sid = this.sid;                                           // +0x3698
    const v = s.vars;
    v.clipable = false; v.f3667 = false; v.physical = false; v.saveable = false;   // ctor
    v.hosted = []; v.eopen = 0;                                 // InitHost(0, false, 0)
    v.moved = true;
    s.caseDraw = () => this.drawOps();                          // Draw 0x005669E0 ('clipframe' ops)
    s.dropTest = (run, t) => this.getDropTest(run, t);
    s.moveInside = (run, t, by) => this.moveAlpoInside(run, t, by);
    this.run.closet = this;
    // InitHost's InitFillOnce (Host 0x0053CDE0): "Host <name> <sid>'s OnceOnly"; RealFillOnce is empty
    if (ob) CS.initFillOnce(ob.reg, ob.shl, `${this.name} ${this.sid}`, () => {});
    this.fixRects(false);
  }

  // FixRects 0x00565E30
  fixRects(force) {
    const v = this.s.vars;
    if (!(v.moved || force)) return;
    v.moved = false;
    const st = this.strip, b = st.bounds(this.s.frame);
    const dx = this.s.rect[0] - b[0], dy = this.s.rect[1] - b[1];
    const a = st.bounds(st.commentIndex('ToysA'));
    this.area = [a[0] + dx, a[1] + dy, a[2] + dx, a[3] + dy];
    this.dirtyRect = [this.area[0], this.area[1], this.area[2], this.area[3] + 20];
    this.cw = cdiv(this.area[2] - this.area[0], this.cols - 1) + 1;
    this.ch = cdiv(this.area[3] - this.area[1], this.rows) + 1;
    const { cw, ch } = this;
    for (let i = 0; i < this.cells.length; i++) {
      const col = cdiv(i, this.rows), row = i % this.rows;
      this.cells[i] = [cw * col - cdiv(cw, 2) - 2 + this.area[0], row * ch + this.area[1],
        (col + 1) * cw - cdiv(cw, 2) - 2 + this.area[0], (row + 1) * ch + this.area[1]];
    }
    BUTTS.forEach((n, i) => {
      const r = st.bounds(st.commentIndex(n));
      this.buttons[i] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    });
  }

  shl() {
    if (this.run.shl) return this.run.shl;
    return (this.stubShl ??= {});              // the workbench without a session or case
  }

  reg() {
    if (this.run.session) return this.run.session.reg;
    return (this.run.registry ??= new Registry());
  }

  setDirty() { setDirty(this.s); }
  setDirtyRect(r) { setDirtyRect(this.s, r); }
  playSound(idx) { this.run.sound(this.s, idx, 0, 100, 0, 0); }   // PlaySoundIndex (vslot 0x2A8)

  // RunAlways 0x00565730
  runAlways(run, s) {
    alpoRunAlways(s);                                           // AlpoSprite::RunAlways 0x00521680
    if (this.reload) {
      this.reload = false;
      this.countdown.fill(0);
      this.entries = []; this.badges = []; this.aways = [];
      this.loadData(run);
      this.setDirty();
    }
    for (let i = 0; i < this.countdown.length; i++) {
      if (this.countdown[i] === 1) { this.playSound(1); this.setDirty(); }
      this.countdown[i] = Math.max(this.countdown[i] - 1, 0);
    }
  }

  // LoadToyzData 0x005662E0 / LoadClotData 0x005609B0
  loadData(run) {
    run.event(this.s, 'cursor', 'JumpCutToCursor', -99);
    xcursor(run).jumpCutToCursor(WAIT, false);            // the hourglass, until cursorReload
    const reg = this.reg();
    const keyN = `${this.name}'s ListSize`, keyNames = `${this.name}'s NameInfo`;
    const n = reg.get(keyN, 0);
    const names = n > 0 ? [...reg.get(keyNames, [])].slice(0, n) : [];
    const known = [], fresh = [];
    const dl = run.session ? run.session.downloads : run.closetDownloads;
    for (const e of closetEntries(dl, this.clothing)) (names.includes(loadInfoPath(e)) ? known : fresh).push(e);
    const half = cdiv(known.length + 1, 2);
    for (const e of known.slice(0, half)) { this.entries.push(e); this.badges.push(0); }
    for (const e of fresh) { names.push(loadInfoPath(e)); this.entries.push(e); this.badges.push((e.flags & 1) ? 0 : 1); }
    for (const e of known.slice(half)) { this.entries.push(e); this.badges.push(0); }
    if (names.length) { reg.set(keyN, names.length); reg.set(keyNames, names); } else { reg.delete(keyN); reg.delete(keyNames); }
    for (const e of this.entries) this.aways.push(run.toyKit.get(e.name)?.away ?? null);   // DLLNew(3, path, index)
    this.scroll = cdiv(cdiv(this.entries.length, this.rows), 2) - cdiv(this.cols, 2);
    this.shl().f2C4 = 1;
  }

  // RunUpdate 0x00565E10
  update(run, s) { this.fixRects(false); }

  // RunClicks 0x00565840
  click(run, s) {
    const v = s.vars;
    v.f3C50 = v.s3C40 ?? null;
    const stop = userStopSprite(run);
    if (userGrab(run) !== null || (stop !== null && stop !== s)) {
      for (let b = 0; b < 2; b++) {
        if (this.bstate[b] === 1) {
          this.bstate[b] = 0;
          if (this.out[b]) this.out[b] = 0; else this.press[b] -= 1;
          this.setDirtyRect(this.buttons[b]);
        }
      }
      return;
    }
    const c = run.cursor, down = !!run.button, prev = !!run.buttonPrev;
    if (down && !prev) {
      if (inRect(c, this.area)) {
        for (let i = 0; i < this.cells.length; i++) {
          if (!inRect(c, this.cells[i]) || this.countdown[i] !== 0) continue;
          const e = this.scroll * this.rows + i;
          if (e < 0 || e >= this.entries.length) continue;
          if (this.take(run, i, e) !== null) break;
        }
      }
      for (let b = 0; b < 2; b++) {
        if (inRect(c, this.buttons[b])) {
          this.shl().f49C = 10;
          this.bstate[b] += 1; this.press[b] += 1; this.tick = 0;
          this.setDirtyRect(this.buttons[b]);
        } else if (this.bstate[b] === 1) {
          this.bstate[b] = 0;
          if (this.out[b]) this.out[b] = 0;
          else { this.press[b] -= 1; this.setDirtyRect(this.buttons[b]); }
        }
      }
    } else if (!down && prev) {
      for (let b = 0; b < 2; b++) {
        if (this.bstate[b] === 1) {
          this.bstate[b] = inRect(c, this.buttons[b]) ? 2 : 0;
          if (this.out[b]) this.out[b] = 0;
          else { this.press[b] -= 1; this.setDirtyRect(this.buttons[b]); }
        }
      }
    }
    for (let b = 0; b < 2; b++) {
      if (this.bstate[b] !== 1) continue;
      if (inRect(c, this.buttons[b])) {
        if (this.out[b]) { this.out[b] = 0; this.press[b] += 1; this.setDirtyRect(this.buttons[b]); }
      } else if (!this.out[b]) { this.out[b] = 1; this.press[b] -= 1; this.setDirtyRect(this.buttons[b]); }
    }
    for (const [b, step] of [[0, -1], [1, 1]]) {
      if (this.bstate[b] === 1) {
        if (this.tick % 4 === 0) {
          const old = this.scroll;
          this.scroll += step;
          if (step < 0 && this.scroll < 2 - this.cols) this.scroll = 2 - this.cols;
          const hi = cdiv(this.entries.length, this.rows) - 1;
          if (step > 0 && this.scroll > hi) this.scroll = hi;
          if (old !== this.scroll) { this.playSound(0); this.setDirtyRect(this.dirtyRect); }
          this.countdown.fill(0);
        }
        this.tick += 1;
      }
      if (this.bstate[b] === 2) this.bstate[b] = 0;
    }
  }

  // 0x0056593F..0x00565A75: an item out of cell i (entry e) -> the toy
  take(run, i, e) {
    const ent = this.entries[e];
    const t = run.dllNew(ent.name, ent.extra || 0);             // DLLNew(2, path, index)
    run.initToy(t, true);                                       // vslot 0x2DC InitToy(1, NULL)
    makeGrabbable(run, t);                                      // PORT (makeGrabbable)
    const b = run.beh[t.id];
    toyEvent(run, t);                                           // its first BEvent -> s_BEvent
    setGrabbing(run, t, CURSOR, null);                          // vslot 0x224
    b.foley(run, t, 0, -1);                                     // vslot 0x2AC
    grabCursor(run, b, t);                                      // XCursor (GetGrabCurs vslot 0x180)
    this.moveAlpoToHost(run, t);                                // Oberon::MoveAlpoToHost(t, closet, -1)
    this.moveAlpoToHere(run, t);                                // Oberon::MoveAlpoToHere(t, -1)
    this.shl().f49C = 10;
    this.countdown[i] = TAKEN;
    this.badges[e] = 0;
    this.setDirty();
    run.event(this.s, 'closetTake', ent.name);
    return t;
  }

  moveAlpoToHost(run, t) {
    const k = run.crib.indexOf(t);
    if (k >= 0) { run.crib.splice(k, 1); run.remInHost(t); }
    this.s.vars.hosted.push(t);
    t.vars.add_host = 'closet';                // the host AddInHostExtraCode is passed
    run.beh[t.id].addInHostExtra(run, t, 0);
    delete t.vars.add_host;
    run.renumber();
  }

  moveAlpoToHere(run, t) {
    const h = this.s.vars.hosted, k = h.indexOf(t);
    if (k >= 0) h.splice(k, 1);
    t.vars.rem_host = 'closet';                // the host RemInHostExtraCode is passed
    run.beh[t.id].remInHostExtra(run, t, null, null);
    delete t.vars.rem_host;
    run.area.push(t);
    run.addInHost(t);
    run.renumber();
  }

  // GetDropTest 0x00566080
  getDropTest(run, t) {
    const p = getDrawPoint(t);
    if (!inRect(p, this.area) && !inRect(run.cursor, this.area)) return 0;
    const v = t.vars;
    if (((v.caseable ?? true) || !(v.saveable ?? true)) && !CS.containsPet(t)) return 2;
    return run.inArea(this.s) ? 1 : 0;
  }

  // MoveAlpoInside(t, by) 0x00566180
  // 0x00566180; the Clothes Closet's 0x00560850 takes clothes only (GetIsClot, vslot 0x24)
  moveAlpoInside(run, t, by) {
    if (!(this.clothing ? isClot(t) : 'toy' in t)) return false;
    const sid = t.sid ?? 0;
    if (!this.putBack.includes(sid)) this.putBack.push(sid);
    const b = run.beh[t.id];
    b.setShouldIBeDeleted(run, t);
    if (by !== null) b.foley(run, t, 1, -1);
    return true;
  }

  // NukeToyz 0x00566890 / NukeClot 0x00560F60 (every clothing item, 0x00561027)
  nuke(run) {
    const lst = [];
    getHostList(areaHost(run), lst, this.clothing ? new ClotMatch() : new ToyzMatch(), F_AREAS, run);
    for (const t of lst) if (this.clothing || (getAdj(t, 4) === -1 && !CS.containsPet(t))) this.moveAlpoInside(run, t, null);
  }

  // Draw 0x005669E0: ['clipframe', strip, frame, where, clip]
  drawOps() {
    const ops = [], rows = this.rows, n = this.entries.length;
    for (let i = 0; i < this.cells.length; i++) {
      const e = this.scroll * rows + i;
      if (e < 0 || e >= n || !this.aways[e] || this.countdown[i] !== 0) continue;
      const st = this.aways[e], f = st.commentIndex('AwayA') + i % rows;
      let b = st.bounds(f);
      const c = this.cells[i];
      const dx = cdiv(c[0] + c[2], 2) - cdiv(b[0] + b[2], 2), dy = cdiv(c[1] + c[3], 2) - cdiv(b[1] + b[3], 2);
      b = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
      const d = c[3] - this.inset[i % rows] - b[3];
      b[1] += d; b[3] += d;
      ops.push(['clipframe', st, f, b, [...this.dirtyRect]]);
    }
    const st = this.strip, news = st.commentIndex('NewsA');
    for (let i = rows; i < this.cells.length - rows; i++) {
      const e = this.scroll * rows + i;
      if (e < 0 || e >= n || !this.badges[e]) continue;
      const f = news + i % rows;
      let b = st.bounds(f);
      const c = this.cells[i];
      const dx = cdiv(c[0] + c[2], 2) - cdiv(b[0] + b[2], 2), dy = cdiv(c[1] + c[3], 2) - cdiv(b[1] + b[3], 2);
      b = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
      const d = c[3] - this.inset[i % rows] - b[1];
      b[1] += d; b[3] += d;
      ops.push(['clipframe', st, f, b, [...this.dirtyRect]]);
    }
    BUTTS.forEach((name, i) => {
      const r = this.buttons[i];
      ops.push(['clipframe', st, st.commentIndex(name) + this.press[i], [...r], [...r]]);
    });
    return ops;
  }
}

// g_TClo / g_CClo: the closet of the session's area (null when not built)
export function closetOf(ob, scene) {
  const a = ob.find(KINDS[scene].name);
  return a && a.run ? a.run.closet ?? null : null;
}

// WM_COMMAND 20045 (Toy Closet) / 20046 (Clothes Closet): NukeToyz / NukeClot (0x004744CE / 0x004744E3)
export function nuke(ob, scene) {
  const c = closetOf(ob, scene);
  if (c) c.nuke(ob.run);
}
