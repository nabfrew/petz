// Watering Can.toy (WCan_X1).
import * as SS from '../spritesearch.js';
import { brainOf } from '../petsensors.js';
import { cdiv } from '../scenebeh/_engine.js';
import { getGrabbing } from './_grab.js';
import { SpriteBowl } from './_sprite_bowl.js';
import { SpriteSeed } from './_sprite_seed.js';
import { hiddenByCase, overlaps } from './_sprite_spra.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x25], [6, 10], [7, 13], [8, 100], [9, 90, 11], [10, 28, 5], [26, 15, 11]];

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    t.vars.pouring = false;      // +0x3C70
    t.vars.pour_sound = false;   // +0x3C74 DxSHandle valid
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x10001120

  // PlayFoleySound 0x100011D0 (jump table 0x100012C0).
  foley(run, t, kind, flavor) {
    if (kind === 0) run.sound(t, ((run.rand() >> 2) % 3) + 3, 0, 100, 0, 0);
    else if (kind === 1 || kind === 4 || kind === 5) {
      if (kind !== 5) this.surfaceContactSound(run, t);
      run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0);
    } else if (kind === 6) run.sound(t, 7, 0, 100, 0, 0);
    else if (kind === 7) { run.sound(t, 6, 1, 100, 0, 0); t.vars.pour_sound = true; }
    else super.foley(run, t, kind, flavor);
  }

  // Sprite_WCan::RunUpdate 0x005831C0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const g = getGrabbing(t);
    if (g !== null && (g === SS.CURSOR || (t.vars.s3320 ?? null) !== null)) this.pour(run, t);
    else this.stopPour(run, t);
    run.updateFilmstripAndRect(t);
  }

  // the inlined tail 0x005836CC / 0x00583732 / 0x00583774: the pour sound stopped, foley 6
  stopPour(run, t) {
    const v = t.vars;
    if (v.pouring && v.pour_sound) {
      run.event(t, 'sound_stop', 6);
      this.foley(run, t, 6, -1);
    }
    v.pouring = false;
  }

  // 0x00583246..0x005836FA
  pour(run, t) {
    const v = t.vars, p = t.player;
    const [L, T_, R, B] = t.rect;
    const r = [L, T_ + cdiv(B - T_, 2), L + cdiv(R - L, v.pouring ? 2 : 4), B];
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const q of lst) {
      if (q === t || !(SS.isPet(q) || SS.isMouse(q) || SS.isToy(q)) || !overlaps(q.rect, r)) continue;
      if (!v.pouring) {
        p.pushGroup('PourA');
        v.pouring = true;
        this.foley(run, t, 7, -1);
        break;
      }
      if (p.empty()) p.pushGroup('PourB');
      if (SS.isPet(q)) {
        const br = brainOf(q);
        if (br && !hiddenByCase(run, q)) {
          br.pushEvent(0xE, t, getGrabbing(t));
        }
      } else if (SS.isMouse(q)) {
        const mo = q.mouseObj ?? null;
        if (mo !== null && mo.state !== 1) {
          mo.bio[1].setVal(100);
          mo.detachSprites();                          // vslot 0x3A4 (-1, 0x29A)
        }
      } else {
        const b = run.beh[q.id] ?? null, adj = q.vars.adj;
        if (adj[0xE] === 0) adj[0xE] = 1;
        if (adj[2] === 5 && adj[7] !== 4) {
          if (b instanceof SpriteBowl) b.setRush(run, q, 3);     // vslot 0x2F4
          else run.event(q, 'unported', 'vslot 0x2F4', 3);
        }
        if (adj[2] === 0x1F) {
          if (b instanceof SpriteSeed) b.setRush(run, q, 3);     // vslot 0x2FC
          else run.event(q, 'unported', 'vslot 0x2FC', 3);
        }
      }
    }
    if (p.empty() && v.pouring) {
      p.pushGroup('PourC');
      this.stopPour(run, t);
    }
  }

  // Sprite_WCan::AddInHostExtraCode 0x00583770 (vslot 0x200)
  addInHostExtra(run, t, hostOpen) {
    this.stopPour(run, t);
    super.addInHostExtra(run, t, hostOpen);
  }
}
