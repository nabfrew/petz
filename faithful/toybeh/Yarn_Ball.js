// Yarn Ball (Toyz/Yarn Ball.toy): a Sprite_Ball subclass with a trailing thread.
import { SpriteBall } from './_sprite_ball.js';
import { cdiv, getDrawPoint } from '../scenebeh/_engine.js';
import { setDirty, setDirtyRect } from '../xstage.js';

const ADJ = [[8, 35, 11], [9, 35, 11], [10, 3, 5], [11, 45, 11], [19, 75, 11], [23, 35, 11],
  [24, 90, 11], [25, 90, 11], [26, 75, 11], [27, 35, 11], [35, 50, 11]];

export class T extends SpriteBall {
  constructor(run, t) {     // DLL ctor 0x10001120
    super(run, t);
    const v = t.vars;
    v.s3C7C = Array.from({ length: 10 }, () => [0, 0]);   // trail
    v.s3C78 = 0;              // pixel LCG
    v.s3CD4 = 0;              // phase
    v.b3CCC = [0x50, 0x59];   // thread colours
    v.s3CD0 = 300;            // trail length cap
  }

  // InitToyExtraCode 0x100012E0: 11 rand() when `first`.
  initExtra(run, t, first) {
    t.vars.s138 = 1;          // XSprite +0x138
    if (!first) return;
    this.setAdj(t, 2, 1);
    this.setAdj(t, 6, 2);
    this.setAdj(t, 7, 10);
    for (const [i, base, mod] of ADJ) this.setAdj(t, i, ((run.rand() >> 2) % mod) + base);
  }

  // RunUpdate 0x10001470; s3BA4: the draw rect log of AlpoSprite::RunAlways
  update(run, t) {
    this.ballRunUpdate(run, t);
    const v = t.vars, pts = v.s3C7C;
    for (let i = 9; i > 0; i--) pts[i] = [...pts[i - 1]];
    const holds = v.s3BA4 || [];
    if (holds.length) {
      const r = holds[0], [dx, dy] = getDrawPoint(t);
      pts[0] = [cdiv(r[0] + r[2], 2) - dx, cdiv(r[1] + r[3], 2) - dy];
    } else pts[0] = [0, 0];
    const box = [...t.rect], r = t.rect;
    let px = cdiv(r[0] + r[2], 2), py = cdiv(r[1] + r[3], 2);
    const phase = 1 - v.s3CD4;
    v.s3CD4 = phase;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const [x, y] = pts[i];
      total += Math.abs(x) + Math.abs(y);
      if (total >= v.s3CD0) break;
      const mx = cdiv(x, 2) + px, my = cdiv(y, 2) + py;
      px += x; py += y;
      let kx, ky;
      if ((phase + i) & 1) { kx = cdiv(y, 4) + mx; ky = my - cdiv(x, 4); } else { kx = mx - cdiv(y, 4); ky = my + cdiv(x, 4); }
      box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py);
      box[2] = Math.max(px, box[2]); box[3] = Math.max(py, box[3]);
      box[0] = Math.min(box[0], kx); box[1] = Math.min(box[1], ky);
      box[2] = Math.max(kx, box[2]); box[3] = Math.max(ky, box[3]);
    }
    v.dirty = [box[0] - 14, box[1] - 14, box[2] + 14, box[3] + 14];
    setDirtyRect(t, v.dirty, false);                               // vslot 0x48 (0x1000170E)
    if (px !== cdiv(r[0] + r[2], 2) || py !== cdiv(r[1] + r[3], 2)) setDirty(t, true);   // vslot 0x4C
  }

  remInHostExtra(run, t, grabbed, resting) {     // RemInHostExtraCode 0x10001760
    super.remInHostExtra(run, t, grabbed, resting);
    t.vars.s3C7C = Array.from({ length: 10 }, () => [0, 0]);
  }

  // Draw 0x100017A0: the thread (the host an Area; scene.js drawThread) then the current frame.
  drawItems(run, t) {
    const v = t.vars, out = [];
    if (run.inArea(t)) {
      out.push(['thread', { rect: [...t.rect], pts: v.s3C7C.map((p) => [...p]), phase: v.s3CD4, cap: v.s3CD0,
        colours: [...v.b3CCC], clip: [...(v.dirty ?? t.rect)] }, 0, 0]);
    }
    out.push([t.strip, t.frame, t.rect[0], t.rect[1]]);
    return out;
  }
}
