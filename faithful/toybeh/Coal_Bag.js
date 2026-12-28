// Coal Bag (Toyz/Coal Bag.toy): the bag (Sprite_BagC_X1, a treat box: _sprite_box.js) and its coal
// (Sprite_Coal_X1), which sticks to the Snow Scene's snowman.
import * as SS from '../spritesearch.js';
import { getDrawPoint } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';
import { GrabToy, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';
import { SpriteBox, itemVars } from './_sprite_box.js';
import { adjRegion } from './_sprite_seed.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const BAG_ADJ = [[2, 0x2D], [6, 9], [7, 10], [8, 55, 11], [9, 55, 11], [10, 28, 5], [19, 15, 11], [26, 5, 11]];
const GRABBED = ['GrabbedA', 'GrabbedB', 'GrabbedC'];      // 0x10006144
const DROPPED = ['DroppedA', 'DroppedB', 'DroppedC'];      // 0x10006150
const RESTING = ['RestingA', 'RestingB', 'RestingC'];      // 0x1000615C
const SPEED_MAX = 1.5;           // 0x100048A0
const Z_STUCK = -50000;          // +0x3B70 = 0xFFFF3CB0
const TOTAL_KEY = 'Coal IDTotal Key', CURRENT_KEY = 'Coal IDCurrent Key';
const physicalKey = (nm, i) => `${nm} ${i}'s Physical`;
const sizeKey = (nm, i) => `${nm} ${i}'s Size`;

export class T extends SpriteBox {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, BAG_ADJ); }   // 0x100020D0
}
T.ITEM_CODE = 0x2E;

// r inside q, every side inclusive
const within = (r, q) => q[0] <= r[0] && r[0] <= q[2] && q[1] <= r[1] && r[1] <= q[3]
  && q[0] <= r[2] && r[2] <= q[2] && q[1] <= r[3] && r[3] <= q[3];

let strip = null;                // COAL_X1, loaded by preload

export class Coal extends GrabToy {
  static nameOf() { return 'Coal'; }

  static async preload(io, run, name) {
    strip ??= await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, 'COAL_X1');
  }

  // the ctor inlined at 0x10002282
  constructor(run, t) {
    super(run, t);
    itemVars(t);
    Object.assign(t.vars, { name: 'Coal', physical: true, size: 0 });
  }

  // InitToyResources 0x100014C0: the size +0x3C70 first
  initResources(run, t) {
    t.vars.size = (run.rand() >> 2) % 3;
    t.strip = strip;
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  // InitToyExtraCode 0x100015A0
  initExtra(run, t, first) {
    const [x, y] = getDrawPoint(t);
    if (x !== 0 || y !== 0) this.restore(run, t);
    if (first) {
      initAdj(this, run, t, [[2, 0x2E], [6, 1], [7, 0x18], [8, t.vars.size * 10, 6], [9, 5, 11], [10, 28, 5],
        [12, 10], [26, 10, 6]]);
    }
  }

  // 0x100015C9..0x100016FB: the record of the last shutdown
  restore(run, t) {
    const v = t.vars, reg = run.session?.reg ?? null;
    if (reg !== null) {
      const i = reg.get(CURRENT_KEY, 0);
      let n = reg.get(TOTAL_KEY, 0);
      if (i === n - 1) n = -1;
      v.physical = !!reg.get(physicalKey(v.name, i), v.physical);
      v.size = reg.get(sizeKey(v.name, i), v.size);
      reg.set(CURRENT_KEY, i + 1);
      reg.set(TOTAL_KEY, n);
    }
    v.saveable = true;
    t.z = Z_STUCK;
    t.flag = true;
  }

  // RemInHostExtraCode 0x100017E0: `grabbed` passed through (NULL: GrabbedA).  [ORIG-BUG OB-170]
  remInHostExtra(run, t, grabbed, resting) {
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, RESTING[t.vars.size]);
  }

  // RunClicksGrabbed 0x10001810
  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, GRABBED[t.vars.size]); }

  // RunClicksDropped 0x10001830
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars, r = t.rect, lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), 0, run);
    const covered = lst.some((q) => q !== t && q !== SS.CURSOR && within(r, q.rect));
    const rest = RESTING[v.size];
    if (covered || v.s3BD8 > SPEED_MAX || !adjRegion(run, 11).some((q) => within(r, q))) {
      v.physical = true;
      v.saveable = false;
      t.z = 0;
      toyRunClicksDropped(run, this, t, DROPPED[v.size], rest);
      return;
    }
    v.physical = false;
    v.saveable = true;
    t.z = Z_STUCK;
    t.flag = true;
    run.event(t, 'petEvent', 0xD);             // PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
    this.foley(run, t, 5, -1);
    toyRunClicksDropped(run, this, t, rest, rest);
  }

  // the dtor 0x10001230 at shutdown (caseshelf.js destroyToys)
  destroy(ob, run, t) {
    const v = t.vars;
    if (!(ob.shl.f2C && ob.shl.f30) || !v.saveable) return;
    const n = Math.max(ob.reg.get(TOTAL_KEY, -1), 0);
    if (ob.shl.f2D && !v.physical) {
      ob.reg.set(physicalKey(v.name, n), false);
      ob.reg.set(sizeKey(v.name, n), v.size);
      ob.reg.set(CURRENT_KEY, 0);
      ob.reg.set(TOTAL_KEY, n + 1);
    } else {
      ob.reg.delete(physicalKey(v.name, n));
      ob.reg.delete(sizeKey(v.name, n));
    }
  }

  freed(ob, run, t) { this.destroy(ob, run, t); }          // freed in play
}

export const CLASSES = { 1: Coal };
