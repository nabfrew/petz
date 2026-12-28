// Carrot Seeds (Toyz/Carrot Seeds.toy): a seed DLL whose carrot, pulled up and dropped on the Snow
// Scene's snowman, sticks there as its nose.
import { getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import * as SS from '../spritesearch.js';
import { toyRunClicksDropped } from './_grab.js';
import { itemVars } from './_sprite_box.js';
import { PLANTED, SpriteSBox, SpriteSeed, adjRegion } from './_sprite_seed.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ORIENT = ['A', 'B', 'C', 'D', 'E', 'F'].map((c) => `UsedB${c}`);        // 0x1000518C
const CARROT_ADJ = [[2, 31], [6, 3], [7, 27], [8, 20], [9, 10, 11], [10, 28, 11], [11, 25, 11], [12, 1],
  [26, 15, 11], [28, 100]];
const NOSE_ADJ = [[2, 47], [0x1C, 1], [0xC, 1], [0xB, 1], [8, 100]];          // 0x10001D87..
const LOOSE_ADJ = [[2, 31], [0x1C, 100], [0xC, 50], [0xB, 50], [8, 20]];       // 0x10001CFA..
const RESTORE_ADJ = [[0x1C, 1], [0xC, 1], [0xB, 1], [8, 100]];                // 0x1000183C..
const SPEED_MAX = 1.5;           // 0x10003908
const Z_NOSE = -50000;           // +0x3B70 = 0xFFFF3CB0
const TOTAL_KEY = 'Carrot IDTotal Key';
const CURRENT_KEY = 'Carrot IDCurrent Key';
const physicalKey = (nm, i) => `${nm} ${i}'s Physical`;
const orientKey = (nm, i) => `${nm} ${i}'s Orientation`;
const locationKey = (nm, i) => `${nm} ${i}'s Location`;

const inRect = (r, x, y) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];

export class T extends SpriteSBox {}

export class Carrot extends SpriteSeed {
  // ctor 0x10001120 (after Sprite_Seed's)
  constructor(run, t) {
    super(run, t);
    itemVars(t);
    Object.assign(t.vars, { physical: true, orient: -1, f3C9C: true });   // +0x3669, +0x3C98, +0x3C9C
  }

  nameOf(t) { return t.vars.name || Carrot.NAME; }

  // InitToyExtraCode 0x100016A0
  initExtra(run, t, first) {
    const v = t.vars;
    const [x, y] = getDrawPoint(t);
    let found = -1, loc = [0, 0];
    const reg = run.session ? (run.session.reg ?? null) : null;
    if ((x !== 0 || y !== 0) && reg !== null) {
      const n = reg.get(TOTAL_KEY, 0);
      for (let i = 0; i < n && found === -1; i++) {
        loc = [...reg.get(locationKey(this.nameOf(t), i), [0, 0])];
        if (loc[0] === x && loc[1] === y) found = i;
      }
      if (found >= 0) {
        this.setStuck(run, t);
        v.physical = !!reg.get(physicalKey(this.nameOf(t), found), v.physical);
        v.orient = reg.get(orientKey(this.nameOf(t), found), v.orient);
        t.player.pushGroup(v.orient ? ORIENT[v.orient] : ORIENT[4]);   // [ORIG-BUG OB-66]
        for (const [i, val] of RESTORE_ADJ) this.setAdj(t, i, val);
        setDrawPoint(t, loc[0], loc[1]);
        t.z = Z_NOSE;
        t.flag = true;
      }
    }
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    v.variant = 0;
    if (v.orient === -1) v.orient = (run.rand() >> 2) % 6;
    if (v.physical) this.seedInitExtra(run, t, first);
  }

  // vslot 0x300 0x10001640
  setStuck(run, t) {
    Object.assign(t.vars, { sboxable: false, tboxable: false, f365C: false, caseable: false, holeable: false,
      f3660: false, saveable: true, physical: false, f3667: true, grab_curs: 5, seed: false, clipable: true,
      live: false, rooted: false });
  }

  // RunClicksDropped 0x10001A60
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars;
    if (v.seed) { toyRunClicksDropped(run, this, t, dropped, resting); return; }
    const [x, y] = getDrawPoint(t);
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), 0, run);
    const over = lst.some((q) => q !== t && q !== SS.CURSOR && inRect(q.rect, x, y));
    const r11 = adjRegion(run, 11), r12 = adjRegion(run, 12);
    let nose = false, n = 0;
    if (!over && !((v.s3BD8 ?? 0.0) > SPEED_MAX)) {
      for (const r of r11) {
        if (inRect(r, x, y)) {
          n = r12.findIndex((r2) => inRect(r2, x, y)) + 1;
          nose = true;
          break;
        }
      }
    }
    if (!nose) {
      Object.assign(v, { physical: true, saveable: false, caseable: true });
      t.z = 0;
      for (const [i, val] of LOOSE_ADJ) this.setAdj(t, i, val);
      toyRunClicksDropped(run, this, t, 'GrabbedB', 'RestingB');   // [ORIG-BUG OB-68]
      return;
    }
    Object.assign(v, { physical: false, saveable: true, caseable: false });
    for (const [i, val] of NOSE_ADJ) this.setAdj(t, i, val);
    t.z = Z_NOSE;
    t.flag = true;
    run.event(t, 'petEvent', 0xD);           // PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
    this.foley(run, t, 5, -1);
    let o = v.orient;
    if (n > 0 && n < 4) {
      if (!(o >= 3 && o < 6)) o = ((run.rand() >> 2) % 3) + 3;
    } else if (n > 3 && n < 7) {
      if (!(o >= 0 && o < 3)) o = (run.rand() >> 2) % 3;
    }
    v.orient = o;
    toyRunClicksDropped(run, this, t, ORIENT[o], ORIENT[o]);
  }

  // RemInHostExtraCode 0x100019D0
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars;
    let r;
    if (v.seed) r = 'RestingA';
    else if (v.live) r = PLANTED[v.level + v.variant * 6];
    else if (this.getPhysical(run, t)) r = 'RestingB';
    else r = ORIENT[v.orient];
    Toy.prototype.remInHostExtra.call(this, run, t, v.seed ? 'GrabbedA' : 'GrabbedB', r);
  }

  // [ORIG-BUG OB-67] the dtor 0x10001240 at shutdown (PORT: no screen saver; +0x39AC not modelled)
  destroy(ob, run, t) {
    const v = t.vars;
    if (!(ob.shl.f2C && ob.shl.f30) || !(v.saveable ?? true) || !ob.shl.f2D) return;
    if (v.physical || v.seed) return;
    const n = Math.max(ob.reg.get(TOTAL_KEY, 0), 0);
    const nm = this.nameOf(t);
    ob.reg.set(physicalKey(nm, n), !!v.physical);
    ob.reg.set(orientKey(nm, n), v.orient);
    ob.reg.set(locationKey(nm, n), [...getDrawPoint(t)]);
    ob.reg.set(CURRENT_KEY, 0);
    ob.reg.set(TOTAL_KEY, n + 1);
  }
}
Carrot.BASE = 'SEED_C1';
Carrot.ADJ = CARROT_ADJ;
Carrot.NAME = 'Carrot';      // +0x369A: the RCDATA 1003 entry's name

export const CLASSES = { 1: Carrot };
