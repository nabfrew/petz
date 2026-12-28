// Pirate Flag (Toyz/Pirate Flag.toy).  Needs the extra strip <base>_FLAPLARGE: loaded by the static preload (SceneRun.loadToy awaits it).
import { Toy } from './_toy.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { loadFilmstrip } from '../filmstrip.js';
import { toyBase } from '../scene.js';

const DELAY = [5, 5, 15, 15];          // 0x10003468
const ADJ = [[2, 72], [6, 1], [7, 12], [8, 100], [9, 35, 11], [10, 30, 5]];
const FLAP = new Map();                // toy name -> the _FlapLarge filmstrip

export class T extends Toy {
  static async preload(io, run, name) {
    if (FLAP.has(name)) return;
    const base = (await toyBase(io, name)).toUpperCase();
    FLAP.set(name, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, `${base}_FLAPLARGE`));
  }

  constructor(run, t) {
    super(run, t);
    t.vars.s3663 = false;              // ctor: never lands on ledges
    t.vars.s3C70 = 0;
    t.vars.s3C74 = 0;
  }

  // InitToyResources 0x10001470
  initResources(run, t) {
    this.base = t.player;
    this.base.cur = 0;
    this.flap = new t.player.constructor(FLAP.get(t.toy));
    this.flap.cur = 0;
    this.current(t).reset(false);
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // InitToyExtraCode 0x100013E0 (2 draws)

  current(t) {                         // +0x3C2C = state 4 ? FlapLarge : base
    const p = t.vars.s3C70 === 4 ? this.flap : this.base;
    t.player = p; t.strip = p.strip; t.frame = p.cur;
    return p;
  }

  // 0x10001710 (stack empty)
  pick(run, t) {
    const pl = this.current(t);
    pl.reset(false);
    const v = t.vars, pc = (n) => run.percentChance(n);
    const go = (g, s) => { pl.pushGroup(g); v.s3C70 = s; };
    switch (v.s3C70) {
      case 0:
        if (pc(20)) go('FlappingSmaller', 1);
        else if (pc(10)) go('FlappingSmall', 2);
        else pl.pushGroup('RestingA');
        break;
      case 1:
        if (pc(50)) go('RestingA', 0);
        else if (pc(20)) go('FlappingSmall', 2);
        else if (pc(5)) go('FlappingMedium', 3);
        else pl.pushGroup('FlappingSmaller');
        break;
      case 2:
        if (pc(40)) go('Resting', 0);
        else if (pc(20)) go('FlappingSmaller', 1);
        else if (pc(10)) go('FlappingMedium', 3);
        else if (pc(2)) go('FlappingLarge', 4);
        else pl.pushGroup('FlappingSmall');
        break;
      case 3:
        if (pc(40)) go('Resting', 0);
        else if (pc(20)) go('FlappingSmaller', 1);
        else if (pc(10)) pl.pushGroup('FlappingMedium');
        else if (pc(15)) go('FlappingLarge', 4);
        else go('FlappingSmall', 2);
        break;
      case 4:
        if (pc(40)) go('FlappingMedium', 3);
        else if (pc(20)) go('FlappingSmall', 2);
        else if (pc(5)) pl.pushGroup('FlappingLarge');
        else go('FlappingSmaller', 1);
        break;
      default:
    }
  }

  // Host RunUpdate 0x10001990.  PORT: never grabbed.
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if ((v.s3C40 ?? null) === null && t.player.empty()) this.pick(run, t);   // GetGrabbing (vslot 0x220)
    v.s3C74 -= 1;
    if (v.s3C74 <= 0 && v.s3C70 >= 3 && run.percentChance(1)) {
      const s = (run.rand() >> 2) % 4;
      playSoundIndex(run, t, s);
      v.s3C74 = DELAY[s];
      run.updateFilmstripAndRect(t);
      return;
    }
    if (v.s3C74 <= 0 && v.s3C70 >= 1 && run.percentChance(1)) {
      const s = (run.rand() >> 2) % 2;
      playSoundIndex(run, t, s);
      v.s3C74 = DELAY[s];
    }
    run.updateFilmstripAndRect(t);
  }

  // PlayFoleySound 0x10001AD0
  // RunClicksDropped 0x100016A0 (vslot 0x1A0): DroppedA on the current strip, state 0 (no
  // AlpoSprite::RunClicksDropped: no foley, no pet event)
  runClicksDropped(run, t, dropped, resting) {
    t.player.pushGroup('DroppedA');
    t.vars.s3C70 = 0;
  }

  foley(run, t, kind, flavor) {
    if (kind >= 0 && kind <= 1) playSoundIndex(run, t, (run.rand() >> 2) % 2);
    else playFoleySound(run, t, kind, flavor);
  }
}
