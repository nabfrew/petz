// Tumbleweedz (Toyz/Tumbleweedz.toy, Sprite_Ball_T2).
import { Toy } from './_toy.js';
import { smoothPolarOffset } from '../scenebeh/_engine.js';

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    t.vars.s3663 = false;
    t.vars.left = 0;         // +0x3C70
  }

  // InitToyResources 0x100013B0: z -50000
  initResources(run, t) { t.z = -50000; }

  // InitToyExtraCode 0x100012D0
  initExtra(run, t, first) {
    if (first) {
      this.setAdj(t, 2, 0x49);
      this.setAdj(t, 6, 9);
      this.setAdj(t, 7, 12);
      this.setAdj(t, 8, 100);
      this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 15);
      this.setAdj(t, 10, 20);
      this.setAdj(t, 26, ((run.rand() >> 2) % 11) + 15);
      this.setAdj(t, 27, ((run.rand() >> 2) % 11) + 90);
    }
    t.vars.left = (run.rand() >> 2) & 1;
    t.vars.s3C74 = true;
  }

  // Host RunUpdate 0x10001650
  update(run, t) {
    const v = t.vars;
    if ((v.s3C40 ?? null) !== null) v.physical = true;   // GetGrabbing (vslot 0x220)
    this.alpoRunUpdate(run, t);
    const fp = t.player;
    if (this.getPhysical(run, t)) {
      if (fp.empty() && run.percentChance(1) && v.s3BD8 === 0.0) this.startRoll(run, t);
    } else {
      smoothPolarOffset(t, v.s3BD8, v.s3BE0);
      if (fp.empty()) {
        const r = t.rect, [L, T_, R, B] = run.playpen;
        if (r[0] < R && r[1] < B && r[2] > L && r[3] > T_) {
          if (run.percentChance(50)) {
            run.sound(t, (run.rand() >> 2) % 5, 0, 100, 0, 0);
            fp.pushGroup(v.left ? 'RollingLeft' : 'RollingRight');
          } else v.physical = true;
        } else {
          v.physical = true;
          if (run.percentChance(20)) this.setShouldIBeDeleted(run, t);   // vslot 0x6C: AlpoSprite's 0x00522760
        }
      }
    }
    run.updateFilmstripAndRect(t);
  }

  // 0x10001540
  startRoll(run, t) {
    const v = t.vars;
    v.physical = false;
    if (run.percentChance(50)) {
      v.left = 1;
      t.player.pushGroup('RollingLeft');
      v.s3BE0 = Math.PI;
    } else {
      v.left = 0;
      t.player.pushGroup('RollingRight');
      v.s3BE0 = 0.0;
    }
    v.s3BD8 = ((run.rand() >> 2) & 7) + 12;
    run.sound(t, (run.rand() >> 2) % 5, 0, 100, 0, 0);
    if (run.percentChance(20)) run.sound(t, ((run.rand() >> 2) & 1) + 5, 0, 100, 0, 0);
  }

  // PlayFoleySound 0x10001840
  foley(run, t, kind, flavor) {
    if ((kind >= 0 && kind <= 1) || kind === 4) { run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0); return; }
    super.foley(run, t, kind, flavor);
  }
}
