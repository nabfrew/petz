// Jack O'Lantern (Toyz/Jack O'Lantern.toy, Sprite_Jack_X1).
// (addresses and notes there).
import { GoalToken, EMPTY_SPRITE } from '../goalmanager.js';
import { brainOf, EmotionToken } from '../petsensors.js';
import { getHostList, areaHost, PetzMatch, M_ALL } from '../spritesearch.js';
import { cmod } from '../scenebeh/_engine.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { GrabToy, getGrabbing } from './_grab.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 1], [6, 8], [7, 0x1B], [8, 40, 11], [9, 40, 11], [10, 30, 11], [11, 45, 11], [0x13, 55, 11],
  [0x17, 10, 11], [0x19, 90, 11], [0x1A, 25, 11], [0x1B, 15, 11], [0x23, 50, 11]];

export const pickFrom2 = (run, a, b) => (cmod(run.rand() >> 2, 2) ? b : a);   // 0x0046BF20

// RealGetAlpoList 0x10002590: the current area's pets
export function petsHere(run) {
  const lst = [];
  getHostList(areaHost(run), lst, new PetzMatch(M_ALL), 0, run);
  return lst;
}

export class T extends GrabToy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s3C70: 0, s3C74: false });
  }

  // InitToyExtraCode 0x100012E0
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }

  // PlaySoundIndex(crand(n), 0, 100, PickFrom2(-90, 90), 0)
  line(run, t, n) {
    const i = cmod(run.rand() >> 2, n);
    playSoundIndex(run, t, i, false, 100, pickFrom2(run, -90, 90), 0);
  }

  // Host RunUpdate 0x10001450
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (t.player.empty()) t.player.pushGroup(getGrabbing(t) != null ? 'GrabbedA' : 'RestingA');
    if (run.tick === v.s3C70 + 0xE && run.percentChance(50)) this.line(run, t, 9);
    if (run.tick === v.s3C70 + 0x1C && run.percentChance(50)) this.line(run, t, 10);
    if (run.tick % 0x1A4 === 0 && run.percentChance(50)) {
      for (const q of petsHere(run)) {
        const b = brainOf(q);
        if (b != null && b.getDistanceToSprite1(t) < 200) this.foley(run, t, 1, -1);
      }
    }
    run.updateFilmstripAndRect(t);
  }

  // PlayFoleySound 0x100016F0 (vslot 0x2AC)
  foley(run, t, kind, flavor) {
    const v = t.vars;
    if (kind === 1) {
      if (run.tick > v.s3C70 + 0x46 && run.percentChance(50)) {
        v.s3C70 = run.tick;
        v.s3C74 = run.percentChance(10);
        if (v.s3C74) playSoundIndex(run, t, cmod(run.rand() >> 2, 2) + 10, false, 100, 0, 0);
        else this.line(run, t, 9);
        this.makePetzReact(run, t);
      }
    } else if (kind === 0) {
      if (run.percentChance(25)) {
        this.line(run, t, 9);
        v.s3C74 = false;
        this.makePetzReact(run, t);
      }
    }
    playFoleySound(run, t, kind, flavor);
  }

  // MakePetzReact 0x10001890 (vslot 0x2F0)
  makePetzReact(run, t) {
    const v = t.vars;
    for (const q of petsHere(run)) {
      const b = brainOf(q);
      if (b == null || b.f3E10 || !b.gm.processing || b.gm.activeGoalToken().priority >= 0x63
          || b.getIsNewborn() || b.f4904 !== -1) continue;
      let k;
      if (b.getTraitValue2(b.sprite, 3) >= 0x4B && run.percentChance(b.mapTraitToRange(3, 0, 0x32))) k = 9;
      else if (v.s3C74) k = 0x5D;
      else if (run.percentChance(b.mapTraitToRange(3, 0x32, 0x5A))) k = [0x6B, 0x1D, 0x30, 0x30][cmod(run.rand() >> 2, 4)];
      else k = 0x5D;
      const add = (gid, prio, a = -1, b2 = -1, c = -1) => b.gm.addGoal(new GoalToken(gid, prio, t, EMPTY_SPRITE, a, b2, c));
      if (k === 9) {
        b.emotions.addEmotion(new EmotionToken(4, t, t, 0, 100));
        if (run.percentChance(25) && b.getAdjValue(1) === 1) add(9, 0x62);
      } else if (k === 0x1D) add(0x1D, 0x62, 0x96, 1, 0);
      else if (k === 0x5D) {
        add(0x5D, 0x64, v.s3C74 ? 0x1D9 : 0x1FE, 0, -1);
        b.detachSprites(-1, 0x29A);
        b.emotions.addEmotion(new EmotionToken(6, t, t, 0, v.s3C74 ? 0x64 : 0x63));
      } else add(k, 0x62);
    }
  }
}
