// Sprite_Seed and the seed packets (Sprite_SBox):
import { cdiv, getDrawPoint, alpoRunAlways } from '../scenebeh/_engine.js';
import { GrabToy, toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { SpriteBox, boxFoley, itemVars } from './_sprite_box.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';
import { loadFilmstrip } from '../filmstrip.js';
import { areaAdjRegions } from '../xregion.js';

const L = ['A', 'B', 'C', 'D', 'E', 'F'];
const USED = ['A', 'B', 'C'].flatMap((v) => L.map((l) => `Used${v}${l}`));                        // 0x006329A4
const BLOOM = ['A', 'B', 'C'].flatMap((v) => L.map((l) => `${l === 'A' ? 'Bloom' : 'Used'}${v}${l}`));   // 0x006329EC
export const PLANTED = ['A', 'B', 'C'].flatMap((v) => L.map((l) => `Planted${v}${l}`));                  // 0x00632A34
PLANTED[4] = 'PlantedDE'; PLANTED[5] = 'PlantedDF';                                             // sic

export const SEED_ADJ = [[2, 31], [6, 3], [7, 27], [8, 10, 11], [9, 10, 11], [10, 28, 11], [11, 25, 11], [12, 1],
  [26, 15, 11], [28, 100]];
const BOX_ADJ = [[2, 30], [6, 9], [7, 27], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 10, 11], [19, 15, 11],
  [26, 5, 11]];
const Z_PLANTED = -10000;

const timer = (run) => ((run.rand() >> 2) % 0x70) + 0x380;
const strips = new Map();      // the seeds' strips, loaded by preload

// Area::GetAdjRegion(n) 0x00526EB0 of the current area
export function adjRegion(run, n) {
  if (!run._adjRegions || run._adjRegions[0] !== run.sc) run._adjRegions = [run.sc, areaAdjRegions(run.sc)];
  return run._adjRegions[1][n] ?? [];
}

export class SpriteSeed extends GrabToy {
  static nameOf() { return 'Seed'; }

  static async preload(io, run, name) {
    for (const b of [this.BASE, `${this.BASE}_AWAY`]) {
      const key = `${name}/${b}`;
      if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, b));
    }
  }

  // Sprite_Seed::Sprite_Seed 0x0057ED30
  constructor(run, t) {
    super(run, t);
    itemVars(t);
    const v = t.vars;
    v.seed = true;
    v.variant = (run.rand() >> 2) % 3;
    v.live = false;
    v.rooted = false;      // GetRooted (vslot 0x264) = live, for spritesearch / goalfilters
    v.stages = 5;
    v.level = 5;
    v.left = 1;
    v.quick = 0;
    v.timer = ((run.rand() >> 2) % 0x380) + 0x70;
    v.bite = 10;
  }

  // the DLL's InitToyResources 0x10001120
  initResources(run, t) {
    t.strip = strips.get(`${t.toy}/${this.constructor.BASE}`);
    t.away = strips.get(`${t.toy}/${this.constructor.BASE}_AWAY`);
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  // the DLL's InitToyExtraCode 0x10001250, then Sprite_Seed::InitToyExtraCode 0x0057EF60
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    this.seedInitExtra(run, t, first);
  }

  // Sprite_Seed::InitToyExtraCode 0x0057EF60 (`first`: nothing)
  seedInitExtra(run, t, first) {
    if (first) return;
    const v = t.vars;
    this.setLive(run, t);
    v.level = 1;
    v.quick = 0;
    v.left = cdiv(v.stages * 100 - 100, v.stages);
    v.timer = timer(run);
    t.player.pushGroup(BLOOM[v.level + v.variant * 6]);
  }

  // SetLive 0x0057F520 / SetDead 0x0057F580
  setLive(run, t) {
    Object.assign(t.vars, { sboxable: false, tboxable: false, holeable: true, saveable: true, clipable: false,
      f365C: true, caseable: true, f3660: true, f3667: false, seed: false, live: true, rooted: true, grab_curs: 5 });   // +0x366C = 5 (0x0057F55A)
  }
  setDead(run, t) { Object.assign(t.vars, { clipable: true, saveable: false, live: false, rooted: false }); }

  // Sprite_Seed::RunAlways 0x0057EFF0
  runAlways(run, t) {
    alpoRunAlways(t);
    const v = t.vars;
    if (v.seed && run.inArea(t) && (v.s3C40 ?? null) === null) {
      v.timer = Math.max(v.timer - 1, 0);
      if (v.timer === 0) {
        const [x, y] = getDrawPoint(t);
        if (adjRegion(run, 2).some((r) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3])) {
          this.setLive(run, t);
          v.level = v.stages;
          v.left = cdiv((v.stages - v.level) * 100, v.stages);
          v.quick = 0;
          v.timer = timer(run);
          t.player.pushGroup(BLOOM[v.level + v.variant * 6]);
        }
      }
    }
    if (v.live) {
      v.timer = Math.max(v.timer - 1, 0);
      if (v.level !== 0 && v.timer === 0) {
        v.level = Math.max(v.level - 1, 0);
        v.left = cdiv((v.stages - v.level) * 100, v.stages);
        v.timer = v.quick ? ((run.rand() >> 2) % 0x38) + 0xE0 : timer(run);
        v.quick = Math.max(v.quick - 1, 0);
        t.player.pushGroup(BLOOM[v.level + v.variant * 6]);
      }
      v.f3667 = v.level === 0;
    }
    if ((v.s3C40 ?? null) === null) t.z = v.live ? Z_PLANTED : 0;
  }

  // RunClicksGrabbed 0x0057F320 / RunClicksDropped 0x0057F360
  runClicksGrabbed(run, t, group) {
    if (t.vars.seed) { toyRunClicksGrabbed(run, this, t, 'GrabbedA'); return; }
    this.setDead(run, t);
    toyRunClicksGrabbed(run, this, t, 'GrabbedB');
  }
  runClicksDropped(run, t, dropped, resting) {
    if (t.vars.seed) {
      t.vars.timer = timer(run);
      toyRunClicksDropped(run, this, t, 'DroppedA', 'RestingA');
    } else toyRunClicksDropped(run, this, t, 'DroppedB', 'RestingB');
  }

  // RemInHostExtraCode 0x0057F700
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars;
    let g = 'GrabbedB', r = 'RestingB';
    if (v.seed) { g = 'GrabbedA'; r = 'RestingA'; } else if (v.live) r = PLANTED[v.level + v.variant * 6];
    Toy.prototype.remInHostExtra.call(this, run, t, g, r);
  }

  // SetUsed 0x0057F3C0
  setUsed(run, t, who = null) {
    const v = t.vars;
    if (v.live && t.player.empty()) {
      const i = v.level + v.variant * 6;
      t.player.pushGroup(USED[i]);
      t.player.pushGroup(PLANTED[i]);
      return;
    }
    this.foley(run, t, 1, -1);
  }

  // Sprite_Seed::SetRush(n) 0x0057F450 (vslot 0x2FC; a spray bottle's mist calls it with 3): ONE rand()
  setRush(run, t, n) {
    const v = t.vars;
    if (v.live && t.player.empty()) t.player.pushGroup(USED[v.level + v.variant * 6]);
    v.quick = Math.min(v.level, n);
    const tm = v.quick ? ((run.rand() >> 2) % 0x38) + 0xE0 : timer(run);
    v.timer = Math.min(v.timer, tm);
    return v.quick;
  }

  getEatenSize(run, t) { return t.vars.left; }        // 0x0057EE80
  getFullyEatenSize(run, t) { return t.vars.bite; }   // 0x0057EE90
  getRooted(run, t) { return t.vars.live; }           // 0x0057F6F0

  // Eat 0x0057F5A0
  eat(run, t) {
    const v = t.vars;
    let st = v.stages, done = false;
    if (st) {
      const left = Math.max(v.left - v.bite, 0);
      v.left = left;
      if (left) st = st - cdiv(left, cdiv(100, st)) - 1;
      v.level = st;
      done = left === 0;
    }
    v.timer = v.quick ? ((run.rand() >> 2) % 0x38) + 0xE0 : timer(run);
    if (t.player.empty()) t.player.pushGroup(USED[v.level + v.variant * 6]);
    return done;
  }

  // GetEatOffset 0x0057F690
  getEatOffset(a) {
    a = Math.min(a, 0x32);
    a = Math.max(a, -0x32);
    return [0 - cdiv(a, 4), -5];
  }
}
SpriteSeed.ADJ = SEED_ADJ;

export class SpriteSBox extends SpriteBox {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001360
  foley(run, t, kind, flavor) { boxFoley(run, t, kind, flavor); }                         // 0x10001460
}
SpriteSBox.ITEM_CODE = 0x1F;
SpriteSBox.CASE = 15;
SpriteSBox.FLOOR = 20;
SpriteSBox.ABLE = 'sboxable';
SpriteSBox.ADJ = BOX_ADJ;
