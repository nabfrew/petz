// The Beach's Catz Plush and Dogz Plush (Sprite_Chew DLL subclasses).
import { Toy } from './_toy.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { intersects } from '../scenebeh/_engine.js';
import { M_ALL, Match, getHostList, areaHost, getAdj, isMouse } from '../spritesearch.js';
import * as PP from './_plush_pet.js';

const CHEW = ['ChewA', 'ChewB', 'ChewC'];

export class Plush extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Chew ctor 0x005728A5
  static COOLDOWN = [];
  static BUMP = 's3C74';
  static CD = 's3C78';
  static LAST = 's3C7C';
  static CFG = null;                      // the pets' side (toybeh/_plush_pet.js)

  static async preload(io) { await PP.preload(this.CFG, io); }   // the downloaded scripts

  constructor(run, t) {
    super(run, t);
    const v = t.vars, C = this.constructor;
    Object.assign(v, { f365C: true, f365D: true, f365E: true, f3660: true });   // Sprite_Chew 0x0057288D..
    v[C.BUMP] = 0;
    v[C.CD] = 0;
    v[C.LAST] = -1;
  }

  // InitToyExtraCode 0x100012C0 (its SBehaviorRegistry calls: toybeh/_plush_pet.js register)
  initExtra(run, t, first) {
    const C = this.constructor;
    if (first) {
      const r = (n) => (run.rand() >> 2) % n;
      this.setAdj(t, 2, C.ADJ2);
      this.setAdj(t, 6, C.ADJ6);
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
    PP.initDl(C.CFG, t);
    PP.register(C.CFG, run, t);
  }

  // PatchDownloadedScripts (vslot 0x1F0; Dogz 0x10001950, Catz 0x10001A80)
  patchDownloadedScripts(run, t, b, name, loadFrames) {
    return PP.patchDownloadedScripts(this.constructor.CFG, run, t, b, name, loadFrames);
  }

  static adj7Sound(q) {
    const a = getAdj(q, 7);
    if (a < 0) return null;
    if (a <= 3) return 2;
    return a === 0xE ? 3 : null;
  }

  // Host RunUpdate (Dogz 0x10001610, Catz 0x10001710)
  update(run, t) {
    super.update(run, t);                                    // ToySprite::RunUpdate 0x00567DE0
    const v = t.vars, C = this.constructor;
    if (v[C.CD] !== 0) { v[C.CD] -= 1; return; }
    const lst = [];
    getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
    for (let i = lst.length - 1; i >= 0; i--) {
      const q = lst[i];
      if (!intersects(q.rect, t.rect)) continue;
      const s = C.soundFor(q);
      if (s === null) continue;
      if (v[C.BUMP] < 14) { v[C.BUMP] += 1; return; }
      v[C.LAST] = s;
      v[C.CD] = C.COOLDOWN[s];
      playSoundIndex(run, t, s, false, 100, 0, 0);
      run.event(t, 'petEvent', 0xD);                         // PushEventToAllPetz(0xD, this, g_EmptySprite, 0)
      return;
    }
    v[C.BUMP] = 0;
    const last = v[C.LAST];
    if (last < 0) return;
    if (last === 0) playSoundIndex(run, t, 1, false, 100, 0, 0);
    else if (last >= 2 && last <= 3) playSoundIndex(run, t, 4, false, 100, 0, 0);
    v[C.LAST] = -1;
  }

  // SetUsed (vslot 0x278; Dogz 0x10001850, Catz 0x10001980)
  setUsed(run, t, who = null) {
    const p = t.player;
    if (p && p.empty()) p.pushGroup(CHEW[(run.rand() >> 2) % 3]);
    this.foley(run, t, 1, -1);
  }

  // PlayFoleySound (vslot 0x2AC; Dogz 0x100018B0, Catz 0x100019E0)
  foley(run, t, kind, flavor) {
    const v = t.vars, C = this.constructor;
    if ((kind >= 0 && kind <= 1) || kind === 5) {
      if (run.percentChance(20) && v[C.CD] <= 0) {
        const s = (run.rand() >> 2) % 6;
        playSoundIndex(run, t, s, false, 100, 0, 0);
        v[C.CD] = C.COOLDOWN[s];
        run.event(t, 'petEvent', 0xD);
      }
    }
    playFoleySound(run, t, kind, flavor);
  }
}

export class DogzPlush extends Plush {
  static ADJ2 = 0x27;
  static ADJ6 = 9;
  static COOLDOWN = [65, 20, 35, 45, 15, 45];                // 0x100044C8
  static CFG = PP.DOGZ;

  // 0x10001705: adj 2 alone
  static soundFor(q) {
    const k = getAdj(q, 2);
    if (k === 4) return 0;
    if (k === 5) return Plush.adj7Sound(q);
    return k === 6 ? 5 : null;
  }
}

export class CatzPlush extends Plush {
  static ADJ2 = 0x26;
  static ADJ6 = 8;
  static COOLDOWN = [50, 30, 35, 35, 20, 20];                // 0x100054E8
  static BUMP = 's3C78';
  static CD = 's3C7C';
  static LAST = 's3C80';
  static CFG = PP.CATZ;

  // 0x10001809: EType 0 and a mouse -> 0; EType 6 -> adj 2 (5, 6)
  static soundFor(q) {
    const e = getAdj(q, 0);
    if (e === 0) return isMouse(q) ? 0 : null;
    if (e !== 6) return null;
    const k = getAdj(q, 2);
    if (k === 5) return Plush.adj7Sound(q);
    return k === 6 ? 5 : null;
  }
}
