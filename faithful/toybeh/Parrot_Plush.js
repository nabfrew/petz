// Parrot Plush (Toyz/Parrot Plush.toy).
import { Toy } from './_toy.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { intersects } from '../scenebeh/_engine.js';
import * as PP from './_plush_pet.js';
import { getAdj as adjOf } from '../spritesearch.js';

const COOLDOWN = [50, 50, 55, 25, 25, 50];                 // 0x100044C8
const GROUPS = ['DroppedA', 'BlinkLeft', 'BlinkStraight', 'TurnLeft', 'TurnRight', 'TurnRight',
  'LeanLeft', 'DroppedA', 'LeanRight', 'LeanRight', 'SquawkLeft'];   // 0x10006144

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Chew ctor 0x005728A5

  static async preload(io) { await PP.preload(PP.PARROT, io); }   // the downloaded scripts

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true });   // Sprite_Chew 0x0057288D..
    t.vars.s3C74 = 0;
    t.vars.s3C78 = 0;
    t.vars.s3C7C = -1;
  }

  // InitToyExtraCode 0x100012C0: 8 rand() draws when `first`; the Plan / Goal registered (toybeh/_plush_pet.js)
  initExtra(run, t, first) {
    if (first) {
      const r = (n) => (run.rand() >> 2) % n;
      this.setAdj(t, 2, 0x47);
      this.setAdj(t, 6, 5);
      this.setAdj(t, 7, 10);
      this.setAdj(t, 8, r(11) + 0x41);
      this.setAdj(t, 9, r(11) + 0x41);
      this.setAdj(t, 10, r(5) + 0x1C);
      this.setAdj(t, 11, r(11) + 0x41);
      this.setAdj(t, 0x13, r(11) + 0x5A);
      this.setAdj(t, 0x17, r(11) + 0x37);
      this.setAdj(t, 0x18, r(11) + 0x37);
      this.setAdj(t, 0x1A, r(11) + 0x19);
    }
    PP.initDl(PP.PARROT, t);
    PP.register(PP.PARROT, run, t);
  }

  // PatchDownloadedScripts 0x10001970 (vslot 0x1F0)
  patchDownloadedScripts(run, t, b, name, loadFrames) { return PP.patchDownloadedScripts(PP.PARROT, run, t, b, name, loadFrames); }

  // Host RunUpdate 0x10001610
  update(run, t) {
    super.update(run, t);                                    // ToySprite::RunUpdate
    const v = t.vars;
    if (v.s3C78 !== 0) { v.s3C78 -= 1; return; }
    let anyway = false;
    const lst = [...run.area];
    for (let i = lst.length - 1; i >= 0; i--) {
      const q = lst[i];
      if (!intersects(q.rect, t.rect)) continue;
      const e = adjOf(q, 0);
      if (e === 0) { if (run.percentChance(10)) anyway = true; } else if (e !== 6) continue;
      const k = adjOf(q, 2);
      if (!((k >= 5 && k <= 6) || k === 0x3F || anyway)) continue;
      if (v.s3C74 < 14) { v.s3C74 += 1; return; }
      const s = (run.rand() >> 2) % 6;
      v.s3C78 = COOLDOWN[s];
      t.player.pushGroup(GROUPS[(run.rand() >> 2) % 11]);
      playSoundIndex(run, t, s);
      run.event(t, 'petEvent', 0xD);                         // PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
      return;
    }
  }

  // SetUsed 0x10001830 (vslot 0x278)
  setUsed(run, t, who = null) {
    const p = t.player;
    if (p && p.empty()) p.pushGroup(GROUPS[(run.rand() >> 2) % 11]);
    if (run.percentChance(40)) playSoundIndex(run, t, (run.rand() >> 2) % 6, false, 100, 0, 0);
    else this.foley(run, t, 1, -1);
  }

  // PlayFoleySound 0x100018D0
  foley(run, t, kind, flavor) {
    const v = t.vars;
    if ((kind >= 0 && kind <= 1) || kind === 5) {
      if (run.percentChance(20) && v.s3C78 <= 0) {
        const s = (run.rand() >> 2) % 6;
        playSoundIndex(run, t, s);
        v.s3C78 = COOLDOWN[s];
        run.event(t, 'petEvent', 0xD);
      }
    }
    playFoleySound(run, t, kind, flavor);
  }
}
