// Green Flying Disk (Dogz CD only).
import { Toy } from './_toy.js';
import { playFoleySound, playSurfaceContactSound, playSoundIndex, surfaceAdjAt, horizonAt } from './_foley.js';
import { cdiv, getDrawPoint, setDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';
import { distance, toyRunClicksDropped } from './_grab.js';
import { CURSOR } from '../spritesearch.js';

const PI = Math.PI, HALF_PI = Math.PI / 2, TWO_PI = 2.0 * Math.PI;   // 0x006449F8 / E8 / 0x00644A08
const K_FLY = 20.0, K_MOVE = 30.0, K_THROW = K_FLY + 10.0;            // 0x005ACBE8, 0x005ACBE0, + 0x00599198
const cmod = (a, b) => a - b * cdiv(a, b);

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    for (const k of ['s3C70', 's3C74', 's3C78', 's3C7C', 's3C80']) t.vars[k] = 0;   // Sprite_Toss ctor
    t.vars.s3C84 = false;
    t.vars.s3C85 = '';                     // strcpy of "" (0x00639F68)
    t.vars.f365E = true;                   // +0x365E holeable (Sprite_Toss ctor 0x00582357)
  }

  // InitToyExtraCode 0x10001120: 7 rand() draws when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    const r = (n) => (run.rand() >> 2) % n;
    this.setAdj(t, 2, 0x22);
    this.setAdj(t, 6, 3);
    this.setAdj(t, 7, 8);
    this.setAdj(t, 8, r(11) + 40);
    this.setAdj(t, 9, r(11) + 75);
    this.setAdj(t, 10, r(5) + 18);
    this.setAdj(t, 0x13, r(11) + 55);
    this.setAdj(t, 0x19, r(11) + 90);
    this.setAdj(t, 0x1A, r(11) + 35);
    this.setAdj(t, 0x22, r(11) + 90);
  }

  // Sprite_Toss::RunUpdate 0x00582480
  update(run, t) {
    this.alpoRunUpdate(run, t);
    if (!this.getPhysical(run, t)) this.fly(run, t);
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Toss::SetFlyingLoop(b) 0x00582AB0 (vslot 0x2F0)
  setFlyingLoop(run, t, b) {
    if (b) t.vars.s3C85 = 'UsedB';
    else t.vars.s3C85 = cmod(run.rand() >> 2, 4) === 0 ? 'UsedA' : 'UsedB';
  }

  // Sprite_Toss::RunUpdate 0x005824B0..0x00582945: the flight after a throw
  fly(run, t) {
    const v = t.vars;
    if (v.s3C78 !== 0) { v.s3C78 -= 1; return; }
    const c = v.s3C84 ? v.s3C7C - 1 : v.s3C7C + 1;
    v.s3C7C = c > 0 ? c : 0;
    const speed = v.s3C74 * 2 + K_FLY;
    v.s3BD8 = speed;
    smoothPolarOffset(t, speed, v.s3BE0);
    const lo = v.s3C84 ? 0 : -5;
    let b = cmod(run.rand() >> 2, 3) + v.s3C70 - 1;
    b = b < 5 ? b : 5;
    b = b > lo ? b : lo;
    v.s3C70 = b;
    let [x, y] = getDrawPoint(t);
    y += b;
    setDrawPoint(t, x, y);
    const pl = t.player;
    if (pl.empty()) {
      if (v.s3C84 && v.s3C7C === 0) {
        pl.pushGroup('DroppedA');
        pl.pushGroup('RestingA');
        v.clipable = true;
        v.physical = true;
        v.s3BD8 = K_THROW;
        this.foley(run, t, 1, -1);
      } else pl.pushGroup(v.s3C85);
    }
    const n = v.s3C80;
    v.s3C80 = n + 1;
    if (n === 0) {
      this.foley(run, t, 6, -1);
      run.event(t, 'petEventFrom', 5, CURSOR);      // PushEventToAllPetz(5, this, g_CursorSprite, 0)
    }
    if (v.s3C84) return;
    const r = t.rect, [L, T_, R, B] = run.playpen;
    if (r[0] < R && r[1] < B && r[2] > L && r[3] > T_) return;
    this.setFlyingLoop(run, t, false);
    const q = cdiv(B - T_, 4);
    let ny = cmod(run.rand() >> 2, 2 * q) - q + y;
    ny = ny < 3 * q ? ny : 3 * q;
    ny = ny > q ? ny : q;
    let a = v.s3BE0, nx;
    if (-HALF_PI < a && a < HALF_PI) { nx = cdiv(r[2] - r[0], 2) + R + 2; a = PI; }
    else { nx = L - cdiv(r[2] - r[0], 2) - 2; a = 0.0; }
    if (a > PI) { a -= TWO_PI; while (a > PI) a -= TWO_PI; }
    if (-PI > a) { a += TWO_PI; while (-PI > a) a += TWO_PI; }
    v.s3BE0 = a;
    v.s3C70 = -v.s3C70;
    v.s3C74 -= 1;
    if (v.s3C74 !== 0) v.s3C7C = 0;
    else {
      const k = v.s3C7C;
      v.s3C7C = k > 10 ? cmod(run.rand() >> 2, cdiv(k, 2)) + cdiv(k, 4) : 10;
      v.s3C84 = true;
      const h = horizonAt(run, nx, ny);
      if (ny < h) ny = cmod(run.rand() >> 2, 100) + h + 100;
    }
    v.s3C78 = 14;
    v.s3C80 = 0;
    setDrawPoint(t, nx, ny);
  }

  // Sprite_Toss::RunClicksDropped 0x00582950 (vslot 0x1A0): a let-go, or the throw (speed >= 30)
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars;
    if (!(v.s3BD8 >= K_THROW)) {
      toyRunClicksDropped(run, this, t, dropped, resting);
      v.clipable = true;
      v.physical = true;
      return;
    }
    v.clipable = false;
    v.physical = false;
    v.s3C70 = 0;
    const k = cdiv(Math.trunc(distance(run) - K_MOVE), 25);
    v.s3C74 = (k < 7 ? k : 7) + 1;
    v.s3C78 = v.s3C7C = v.s3C80 = 0;
    v.s3C84 = false;
    v.s3BD8 = v.s3C74 * 2 + K_FLY;
    this.setFlyingLoop(run, t, true);
    t.player.reset(false);
    t.player.pushGroup(v.s3C85);
    run.event(t, 'petEventFrom', 5, v.f3C50 ?? null);
  }

  // PlayFoleySound 0x10001230
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, 3);
    else if (kind === 1) {
      playSurfaceContactSound(run, t);
      const [x, y] = getDrawPoint(t);
      if (surfaceAdjAt(run, x, y) === 3) playSoundIndex(run, t, (run.rand() >> 2) % 3);
    } else if (kind === 6) playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 4);
    else playFoleySound(run, t, kind, flavor);
  }
}
