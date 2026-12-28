// Red Butterfly (Toyz/Red Butterfly.toy).
import { Toy } from './_toy.js';
import { playFoleySound, setDrawRect, horizonAt } from './_foley.js';
import { cdiv, intersects } from '../scenebeh/_engine.js';

const R = (run, n) => (run.rand() >> 2) % n;

// Sprite_FBug (exe)
export class FBug extends Toy {
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.physical = false;                                       // ctor 0x00577400: +0x3669 = 0
    v.f3667 = false;                                          // not grabable: the cursor's click does nothing
    for (const k of ['s3C70', 's3C74', 's3C78', 's3C7C', 's3C80', 's3C84', 's3C88']) v[k] = 0;
    v.s3C8C = false;
    v.s3C8D = false;                                          // calloc
  }

  setUsed(run, t, who = null) { t.vars.s3C8C = true; }      // Sprite_FBug::SetUsed 0x00578260 (vslot 0x278)

  slot2f0(run, t, arg) {}                                     // vslot 0x2F0 (pure in Sprite_FBug)

  reroll(run, t) {
    const v = t.vars;
    v.s3C74 = R(run, 30) + 5;
    v.s3C7C = R(run, 8) + 3;
    v.s3C78 = 0;
    v.s3C80 = R(run, 7) - 3;
  }

  // Sprite_FBug::RunUpdate 0x005780E0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars, pl = t.player;
    if (v.s3C70 === 0) {
      const pp = run.playpen, r = t.rect;
      if (r[2] < cdiv(pp[0] + pp[2], 2)) { v.s3C70 = 2; pl.pushGroup('FlyRight'); } else { v.s3C70 = 1; pl.pushGroup('FlyLeft'); }
      v.s3C8D = intersects(pp, r);
      this.slot2f0(run, t, 0);
      this.reroll(run, t);
    } else if (pl.empty()) this.stackEmpty(run, t);
    this.move(run, t);
    run.updateFilmstripAndRect(t);
  }

  // 0x00577FB0
  stackEmpty(run, t) {
    const v = t.vars, pp = run.playpen, r = t.rect;
    const inside = intersects(pp, r);
    const left = v.s3C8D && !inside;
    v.s3C8D = inside;
    if (!left) { this.nextGroup(run, t); return; }
    if (r[3] < pp[1] || r[1] > pp[3] || R(run, 100) < 3) { this.del(run, t); return; }
    const s = v.s3C70;
    if (s === 1 || s === 6 || s === 4) { v.s3C70 = 2; t.player.pushGroup('FlyRight'); } else if (s === 2 || s === 5 || s === 3) { v.s3C70 = 1; t.player.pushGroup('FlyLeft'); }
    this.slot2f0(run, t, 2);
  }

  // SetShouldIBeDeleted(1) 0x00522760: to the Crib
  del(run, t) {
    t.vars.delete = true;
    run.event(t, 'delete');
    run.moveToCrib(t);
  }

  group(run, t, name, state) {
    const v = t.vars, pl = t.player;
    v.s3C84 = pl.strip.commentCount(pl.strip.commentIndex(name));
    v.s3C88 = 0;
    pl.pushGroup(name);
    v.s3C70 = state;
  }

  // 0x00577BC0
  nextGroup(run, t) {
    const v = t.vars;
    const n = R(run, 100);
    const s = v.s3C70;
    if (s === 1 || s === 6) {
      if (n < 70) this.group(run, t, 'FlyLeft', 1); else this.group(run, t, 'LeftToFront', 4);
    } else if (s === 2 || s === 5) {
      if (n < 70) this.group(run, t, 'FlyRight', 2); else this.group(run, t, 'RightToFront', 3);
    } else if (s === 3 || s === 4 || s === 7 || s === 10) {
      if (n < 20) {
        if (n < 10) this.slot2f0(run, t, 1);
        this.group(run, t, 'FrontToRight', 5);
      } else if (n < 40) {
        if (n < 35) this.slot2f0(run, t, 1);
        this.group(run, t, 'FrontToLeft', 6);
      } else {
        const r = t.rect;
        const h = horizonAt(run, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
        if (r[1] > h && n < 70) this.group(run, t, 'Land', 8); else this.group(run, t, 'FlyFront', 7);
      }
    } else if (s === 8 || s === 9) {
      if (!v.s3C8C && n >= 3) v.s3C70 = 9;
      else { this.slot2f0(run, t, 0); this.group(run, t, 'Takeoff', 10); }
    }
    v.s3C8C = false;
  }

  // 0x00577770
  move(run, t) {
    const v = t.vars, s = v.s3C70;
    const c7c = v.s3C7C, c80 = v.s3C80, c84 = v.s3C84, c88 = v.s3C88;
    let dx = 0, dy = 0, q;
    switch (s) {
      case 1: dy = R(run, 5) + c80 - 2; dx = R(run, 3) - c7c - 1; break;
      case 2: dx = R(run, 3) + c7c - 1; dy = R(run, 5) + c80 - 2; break;
      case 3: q = cdiv((c84 - c88) * c7c, c84); dx = q + R(run, 3) - 1; dy = R(run, 5) + c80 - 2; break;
      case 4: q = cdiv((c84 - c88) * c7c, c84); dx = 1 - q - R(run, 3); dy = R(run, 5) + c80 - 2; break;
      case 5: q = cdiv(c88 * c7c, c84); dx = q + R(run, 3) - 1; dy = R(run, 5) + c80 - 2; break;
      case 6: q = cdiv(c88 * c7c, c84); dx = 1 - q - R(run, 3); dy = R(run, 5) + c80 - 2; break;
      case 7: dx = R(run, 5) - 2; dy = R(run, 5) + c80 - 2; break;
      case 8: dy = R(run, 3); dx = R(run, 5) - 2; break;
      case 10: dx = R(run, 5) - 2; dy = -R(run, 3); break;
      default:
    }
    v.s3C78 += 1;
    v.s3C88 += 1;
    if (v.s3C78 >= v.s3C74) this.reroll(run, t);
    const r = t.rect;
    setDrawRect(run, t, [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  }

  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }
}

export class T extends FBug {
  // InitToyExtraCode 0x10001120: 1 rand() draw when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 0x40);
    this.setAdj(t, 6, 1);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 0x22, R(run, 11) + 0x5A);
  }
}
