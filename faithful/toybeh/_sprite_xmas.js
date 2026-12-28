// The Xmas Light Box and Ornament Box, their items, and what the Xmas Tree shares with them.
import { getDrawPoint } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';
import * as SS from '../spritesearch.js';
import {
  GrabToy, cursorIn, getGrabbing, pressFrame, set49C, toyRunClicksDropped, userGrab, userStopped, wallMountTest,
} from './_grab.js';
import { SpriteBox } from './_sprite_box.js';
import { ToyHost, fixSessionId, initHost, registry } from './_toy_host.js';
import { initAdj } from './White_Pillow.js';

export const LIGHT = 0x2B, ORNAMENT = 0x2A, TREE = 0x2C;       // adj 2

export const rand2 = (run, lo, hi) => lo + (run.rand() >> 2) % (hi - lo + 1);   // 0x0046C0E0
export const pickFrom2 = (run, a, b) => ((run.rand() >> 2) % 2 ? b : a);        // 0x0046BF20

// GetAdjValue(2) of a sprite of the area (only toys carry the three codes)
export const codeOf = (q) => (q !== null && typeof q === 'object' && 'toy' in q ? q.vars.adj[2] : null);

// GetHostList(the current area, AdjMatch(any of adj 2 == codes), 0)
export function withCodes(run, codes) {
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), 0, run);
  return lst.filter((q) => codes.includes(codeOf(q)));
}

export const overlap = (a, b) => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];

export class XmasBox extends SpriteBox {
  static GRAB_CURS = 4;                   // +0x366C: a ToySprite of the DLL's own, no Sprite_TBox: AlpoSprite's 0x00520308
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }
  initHostStuff(run, t) { initHost(run, t, 1, (m, r) => this.realFillOnce(run, t, m, r)); }   // empty
  remAlpoExtra(run, t, q) { ToyHost.prototype.remAlpoExtra.call(this, run, t, q); }           // AlpoSprite's

  getDropTest(run, t, d) {
    const r = t.vars.inside;
    const [x, y] = getDrawPoint(d);
    if (!(r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) && !cursorIn(run, r)) return 0;
    if (codeOf(d) === this.constructor.ITEM_CODE && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }

  fixRects(run, t, flag) {
    super.fixRects(run, t, flag);
    t.vars.cells = this.compartments(t.rect);
  }

  clickAllowed(run, t) { return true; }

  // Host RunClicks: not grabbed, s_UserGrab and s_UserStop empty, in an Area, a left press
  click(run, t) {
    if (getGrabbing(t) === null && userGrab(run) === null && !userStopped(run) && run.inArea(t)
        && pressFrame(run) && this.clickAllowed(run, t)) {
      const kind = t.vars.cells.findIndex((r) => cursorIn(run, r));
      if (kind >= 0) this.getNewKind(run, t, kind);
      set49C(run);
      run.event(t, 'petEvent', 0xD);             // PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
    }
    super.click(run, t);
  }

  // vslot 0x2F0: DLLNew (vslot 0x2F4), +0x3C70, InitToy(1, NULL), MoveAlpoInside(it, NULL)
  getNewKind(run, t, kind) {
    const q = run.dllNew(t.toy, 1);
    q.vars.s3C70 = kind;
    run.initToy(q, true);
    this.moveAlpoInside(run, t, q, null);
    return q;
  }
}
XmasBox.CASE = 20;
XmasBox.FLOOR = 25;

const strips = new Map();          // the items' strips, loaded by preload

// The item (class 1); statics KEY ("Light" / "Ornament"), NAME (LoadInfo), BASES, KIND_ADJ (adj 6 by
// the kind), ADJ, LIGHTS
export class XmasItem extends GrabToy {
  static GRAB_CURS = 5;                   // +0x366C: L 0x100011DC, O 0x100011DB
  static nameOf() { return this.NAME; }

  static async preload(io, run, name) {
    for (const b of this.BASES) {
      if (!strips.has(b)) strips.set(b, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, b));
    }
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { name: this.constructor.NAME, f365E: true, saveable: false, s3C70: 0, s3C74: false });
    t.dropTest = (r, d) => this.itemDropTest(r, t, d);
  }

  keys(t) { return ['HungKey', 'ColorKey', 'PhysicalKey'].map((k) => `${this.constructor.KEY} ${t.sid}'s ${k}`); }

  // InitToyResources: the three keys, then the strip of the kind
  initResources(run, t) {
    const v = t.vars, C = this.constructor;
    fixSessionId(run, t);                        // InitAlpoSprite's (vslot 0x1F8), just before
    const reg = registry(run);
    if (reg !== null) {                          // [ORIG-BUG OB-175]
      const [hung, kind, phys] = this.keys(t);
      v.s3C74 = !!reg.get(hung, v.s3C74);
      v.s3C70 = reg.get(kind, v.s3C70);
      v.physical = !!reg.get(phys, v.physical ?? true);
    }
    if (v.s3C74 || !this.getPhysical(run, t)) {
      this.setAdj(t, 4, 100);
      v.saveable = true;
      if (C.LIGHTS) v.s3C78 = run.percentChance(50) ? 0 : -1;
      this.setAdj(t, 0x1C, 0);
    }
    t.strip = strips.get(C.BASES[v.s3C70]);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  initExtra(run, t, first) {                     // InitToyExtraCode
    if (!first) return;
    const C = this.constructor;
    this.setAdj(t, 2, C.ADJ[0][1]);
    this.setAdj(t, 6, C.KIND_ADJ[t.vars.s3C70]);
    initAdj(this, run, t, C.ADJ.slice(1));
  }

  remInHostExtra(run, t, grabbed, resting) {     // RemInHostExtraCode: hung -> HangingA for both
    const hung = t.vars.s3C74;
    super.remInHostExtra(run, t, hung ? 'HangingA' : 'GrabbedA', hung ? 'HangingA' : 'RestingA');
  }

  // the dtor's own part: the keys written at a shutdown, else deleted.  [ORIG-BUG OB-175]
  destroy(ob, run, t) {
    const v = t.vars;
    if (!(ob.shl.f2C && ob.shl.f30) || !(v.saveable ?? true)) return;
    const vals = [!!v.s3C74, v.s3C70, !!(v.physical ?? true)];
    this.keys(t).forEach((k, i) => {
      if (ob.shl.f2D) ob.reg.set(k, vals[i]);
      else ob.reg.delete(k);
    });
  }

  freed(ob, run, t) { this.destroy(ob, run, t); }   // SceneRun.fixShouldIBeDeleted

  // GetDropTest: a tree -> 0, else AlpoSprite's 0x00521A20
  itemDropTest(run, t, d) {
    if (codeOf(d) === TREE) return 0;
    const [x, y] = getDrawPoint(d), r = t.rect;
    const hit = (r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) || cursorIn(run, r);
    return hit && run.inArea(t) ? 1 : 0;
  }

  // RunClicksDropped's first part: hung on a tree of the area
  hangOnTree(run, t) {
    const lights = !!this.constructor.LIGHTS;
    let done = false, blocked = false;
    for (const tree of withCodes(run, [TREE])) {
      tree.dropTest(run, t);
      if (this.getPhysical(run, t) || !overlap(tree.rect, t.rect)) continue;
      for (const q of withCodes(run, [LIGHT, ORNAMENT])) {
        if (blocked) break;
        if (q !== t && overlap(t.rect, q.rect)) blocked = true;
      }
      if (blocked) continue;
      t.vars.s3C74 = done = true;
      if (lights) t.vars.s3C78 = 0;
      this.foley(run, t, lights ? 5 : 1, -1);
      toyRunClicksDropped(run, this, t, 'HungA', 'HangingA');
    }
    return done;
  }
}

// L 0x10001C1E..: a light not on a tree: on the wall region, or let go
export function hangOnWall(run, beh, t, dropped, resting) {
  const v = t.vars;
  const r = [...t.rect];
  r[3] += 7;
  const on = wallMountTest(run, t, r, false);
  v.physical = !on;
  v.saveable = on;
  v.s3C74 = false;
  v.s3C78 = 0;
  t.z = on ? -50000 : 0;
  if (on) {
    t.flag = true;
    beh.foley(run, t, 5, -1);
    [dropped, resting] = ['HungA', 'HangingA'];
  }
  toyRunClicksDropped(run, beh, t, dropped, resting);
}
