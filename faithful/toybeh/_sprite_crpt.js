// Sprite_Crpt (the exe's carpet class; Blue / Green Carpet).
import { intoList } from '../cursorsprite.js';
import * as SS from '../spritesearch.js';
import { Toy } from './_toy.js';
import { wasClicked, runClicks, moveFrameRect } from './_grab.js';
import { surfaceAt } from './_foley.js';
import { registry } from './_toy_host.js';
import { initAdj } from './White_Pillow.js';
import { setDirty } from '../xstage.js';

export const ROLLED = 5, DROPPED = 0, UNROLLED = 1, ROLL_UP = 2, FLOAT = 4;

export const rolledKey = (t) => `${t.vars.name || t.toy} ${t.sid ?? 0}'s rolled`;
const overlaps = (a, r) => a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1];

export class SpriteCrpt extends Toy {
  static GRAB_CURS = 4;                   // Sprite_Crpt ctor 0x005752CE
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { crpt: ROLLED, rolled: 0, physical: true, f365D: true, f365C: false, f365E: false,
      f3660: false, f366A: true, f3667: true });
  }

  // Sprite_Crpt::InitToyExtraCode 0x005754E0
  crptInitExtra(run, t, first) {
    const v = t.vars, reg = registry(run);
    if (reg !== null) v.rolled = reg.get(rolledKey(t), v.rolled);
    if (v.rolled === 2) { t.z = -50000; t.flag = true; v.crpt = UNROLLED; } else v.crpt = ROLLED;
  }

  // Sprite_Crpt::AddInHostExtraCode 0x00575570
  addInHostExtra(run, t, hostOpen) {
    if (t.vars.add_host === 'case') { t.vars.f3667 = true; t.vars.crpt = ROLLED; }
    Toy.prototype.addInHostExtra.call(this, run, t, hostOpen);
  }

  // Sprite_Crpt::RemInHostExtraCode 0x005755B0
  remInHostExtra(run, t, grabbed, resting) {
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, t.vars.crpt === UNROLLED ? 'RestingB' : resting);
  }

  // Sprite_Crpt::RunClicks 0x005755E0 (the Host RunClicks slot)
  click(run, t) {
    const v = t.vars;
    if (v.crpt === UNROLLED) {
      if (wasClicked(run, t)) { t.player.pushGroup('Roll'); v.crpt = ROLL_UP; }
      return;
    }
    runClicks(run, this, t);
  }

  // Sprite_Crpt::RunClicksDropped 0x00575620
  runClicksDropped(run, t, dropped, resting) {
    t.player.pushGroup('DroppedA');
    t.vars.crpt = DROPPED;
    t.vars.f3667 = false;
  }

  // 0x005758C0: SetUsed(NULL) on every other toy under r
  useCovered(run, t, r) {
    const lst = [], hit = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const q of lst) {
      if (q === t || !SS.isToy(q)) continue;
      if (overlaps(q.rect, r)) hit.push(q);
    }
    for (const q of hit) {
      const b = run.beh[q.id];
      if (b) b.setUsed(run, q, null);
    }
  }

  // 0x00575A20
  unroll(run, t) {
    const v = t.vars, p = t.player, s = t.strip;
    const i = s.commentIndex('Unroll'), n = s.commentCount(i);
    const r = moveFrameRect(t, i + n - 1);
    const a = surfaceAt(run, r[0], r[1]), b = surfaceAt(run, r[2], r[1]);
    if (a === 0xD || a === 0xE || b === 0xD || b === 0xE) {
      p.pushGroup('RestingA');
      v.crpt = ROLLED;
      v.f3667 = true;
      return;
    }
    p.pushGroup('Unroll');
    v.crpt = UNROLLED;
    this.useCovered(run, t, r);
    this.setAdj(t, 2, 0x44);
    t.z = -50000;
    t.flag = true;
  }

  // Sprite_Crpt::RunUpdate 0x00575C90
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (t.player.empty()) {
      if (v.crpt === DROPPED) this.unroll(run, t);
      else if (v.crpt === ROLL_UP) {
        v.f3667 = true;
        t.z = 0;
        t.flag = true;
        setDirty(t, true);                                           // vslot 0x4C
        v.crpt = ROLLED;
      } else if (v.crpt === FLOAT) { t.player.pushGroup('Float'); v.crpt = UNROLLED; }
    }
    run.updateFilmstripAndRect(t);
  }

  // CFloatCarpet slot 0: Sprite_Crpt::DoFloatCarpet 0x00575D60
  doFloatCarpet(run, t) {
    const v = t.vars;
    if (v.crpt !== UNROLLED) return false;
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    intoList(run, lst);                              // nothing leaves the cursor out (0x00575E59): the hand over it
    for (const q of lst) {                           // keeps the carpet on the ground
      if (q === t) continue;
      if (overlaps(q === SS.CURSOR ? run.cursorRect : q.rect, t.rect)) return false;
    }
    v.crpt = FLOAT;
    return true;
  }

  // ~Sprite_Crpt 0x00575340 (caseshelf destroyToys).  PORT: no screen saver, +0x39AC read as 0
  destroy(ob, run, t) {
    const v = t.vars;
    if (!(ob.shl.f2C && ob.shl.f30) || !(v.f366A ?? true)) return;
    if (ob.shl.f2D) {
      v.rolled = (v.crpt !== ROLLED ? 1 : 0) + 1;
      ob.reg.set(rolledKey(t), v.rolled);
    } else ob.reg.delete(rolledKey(t));
  }

  freed(ob, run, t) { this.destroy(ob, run, t); }          // freed in play
}

// The Blue / Green Carpet DLL class (vtable 0x100024A4)
export class CarpetDLL extends SpriteCrpt {
  static HOLD_MAGIC = [0x97, 0x5D];       // GetHoldMagic 0x10001320
  static ADJ = [[2, 0x44], [6, 5], [0x18, 0x32], [8, 100], [9, 50, 11], [10, 90, 5]];
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    this.crptInitExtra(run, t, first);
    if (first) initAdj(this, run, t, this.constructor.ADJ);
  }
}
