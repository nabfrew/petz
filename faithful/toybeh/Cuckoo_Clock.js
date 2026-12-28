// Cuckoo Clock.toy (Cloc_C1): the exe's Sprite_Cloc + the DLL's pendulum and cuckoo.
import { Toy } from './_toy.js';
import { wallMountDropped } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { fixSessionId } from './_toy_host.js';
import { loadPhysical, saveValues } from '../sprite_pict.js';
import { cdiv, cmod, roundHalfAway } from '../toyphys.js';
import { W, H } from '../scene.js';
import { setDirtyRect } from '../xstage.js';
import * as X87 from '../x87.js';

const ADJ = [[2, 8], [6, 9], [7, 12], [8, 100], [9, 90, 11], [10, 28, 5], [26, 15, 11]];
export const Z_WALL = -50000;          // 0xFFFF3CB0
const HAND = 0xf4;                     // DrawFace's XDrawLine colour
const PI = 3.141592653589793, HALF_PI = 1.5707963267948966;
const K_60 = 0.016666666666666666, K_12 = 0.08333333333333333, K_3 = 3.0;

// time(0) + localtime -> [tm_hour, tm_min].  PORT: run.clock (a function returning [hour, minute])
// if set, else 12:00 (fixtures).
export function localTime(run) { return run.clock ? run.clock() : [12, 0]; }

export const offset = (b, dx, dy) => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];

// XDrawPort::XDrawLine 0x0043CF90's Bresenham.
export function linePoints(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, ax = Math.abs(dx) * 2, ay = Math.abs(dy) * 2;
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1, pts = [];
  let x = x0, y = y0;
  if (ax > ay) {
    let e = ay - (ax >> 1);
    for (;;) {
      pts.push([x, y]);
      if (x === x1) return pts;
      if (e >= 0) { y += sy; e -= ax; }
      x += sx; e += ay;
    }
  }
  let e = ax - (ay >> 1);
  for (;;) {
    pts.push([x, y]);
    if (y === y1) return pts;
    if (e >= 0) { x += sx; e -= ay; }
    y += sy; e += ax;
  }
}

// A draw item for one XDrawLine (draw() like a strip; position given by the item).
class Line {
  constructor(pts, color) {
    this.pts = pts; this.color = color;
    this.x0 = Math.min(...pts.map((p) => p[0]));
    this.y0 = Math.min(...pts.map((p) => p[1]));
  }

  draw(port, i, left, top) {
    for (const [x, y] of this.pts) {
      const px = x - this.x0 + left, py = y - this.y0 + top;
      if (px >= 0 && px < port.W && py >= 0 && py < port.H) port.img[py * port.W + px] = this.color;
    }
  }
}

// XDrawLine(p0, p1, colour): nothing unless both ends are inside the port.  PORT: the 1024x768 stage.
function drawLine(p0, p1, color) {
  for (const [x, y] of [p0, p1]) if (!(x >= 0 && x < W && y >= 0 && y < H)) return [];
  const ln = new Line(linePoints(p0[0], p0[1], p1[0], p1[1]), color);
  return [[ln, 0, ln.x0, ln.y0]];
}

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Cloc ctor 0x00572B88
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { physical: false, moved: true, f365E: true, face: [0, 0, 0, 0], hang: 0, time: 0, phase: 0,
      count: 0, pend: [0, 0, 0, 0], armed: true, cuckoo: 0 });
  }

  // InitToyExtraCode 0x10001240 + Sprite_Cloc::InitToyExtraCode 0x00572D70.
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, ADJ);
    const st = t.strip, v = t.vars;
    v.hang = st.commentIndex('HangingA');
    v.time = st.commentIndex('TimeA');
    v.count = st.commentCount(v.time);
    fixSessionId(run, t);
    loadPhysical(run.session ?? null, t);
    if (!v.physical) {
      t.player.pushGroup('HangingA');
      t.z = Z_WALL;
      t.flag = true;
    }
  }

  destroy(ob, run, t) { saveValues(ob, t, false); }    // ~Sprite_Cloc 0x00572BF0 at shutdown
  freed(ob, run, t) { saveValues(ob, t, false); }      // and in play

  // Sprite_Cloc::FixRects 0x005730A0: the face rect = bounds(min(frame, HangingA) + 14) moved.
  fixRects(run, t, flag) {
    const v = t.vars;
    if (!(v.moved || flag)) return;
    v.moved = false;
    const st = t.strip, f = Math.min(t.player.cur, v.hang), b = st.bounds(f);
    v.face = offset(st.bounds(f + 14), t.rect[0] - b[0], t.rect[1] - b[1]);
  }

  // RunUpdate 0x10001350 (Sprite_Cloc::RunUpdate 0x00572DF0 first; nothing more while grabbed)
  update(run, t) {
    this.alpoRunUpdate(run, t);
    setDirtyRect(t, t.vars.face);                     // Sprite_Cloc 0x00572E10
    run.updateFilmstripAndRect(t);
    const v = t.vars, st = t.strip, fp = t.player;
    if ((v.s3C40 ?? null) !== null) return;           // GetGrabbing (vslot 0x220, 0x1000136D)
    if (v.cuckoo > 0) {
      if (v.cuckoo % 13 === 0) this.foley(run, t, 7, -1);
      v.cuckoo -= 1;
    }
    if (fp.cur < v.hang) return;
    v.phase = cmod(v.phase + 1, v.count);
    if (v.phase === 0) run.sound(t, 4, 0, 100, 0, 0);
    const b = st.bounds(fp.cur);
    v.pend = offset(st.bounds(v.time + v.phase), t.rect[0] - b[0], t.rect[1] - b[1]);
    setDirtyRect(t, v.pend);                          // vslot 0x48 (0x10001486)
    const [hour, minute] = localTime(run);
    if (minute % 15) { v.armed = true; return; }
    if (!v.armed) return;
    v.armed = false;
    v.cuckoo = 13;
    fp.pushGroup('BirdA');
    if (minute % 60 === 0) {
      let h = hour % 12;
      h = h ? h - 1 : 11;
      for (let i = 0; i < h; i++) { v.cuckoo += 13; fp.pushGroup('BirdA'); }
    }
    fp.pushGroup('HangingA');
  }

  // RunClicksDropped 0x10001560: Sprite_Cloc::RunClicksDropped 0x00572E20 (the wall test), phase 0
  runClicksDropped(run, t, dropped, resting) {
    wallMountDropped(run, this, t, [...t.rect], dropped, resting);
    t.vars.phase = 0;
  }

  // RemInHostExtraCode Sprite_Cloc 0x005731A0: the group names by GetPhysical
  remInHostExtra(run, t, grabbed, resting) {
    const ph = this.getPhysical(run, t);
    super.remInHostExtra(run, t, ph ? 'GrabbedA' : 'MountedA', ph ? 'RestingA' : 'HangingA');
  }

  // PlayFoleySound 0x10001590: 5 -> sound (rand()>>2) % 3 + 1; 7 -> sound 0.
  foley(run, t, kind, flavor) {
    if (kind === 5) run.sound(t, ((run.rand() >> 2) % 3) + 1, 0, 100, 0, 0);
    else if (kind === 7) run.sound(t, 0, 0, 100, 0, 0);
    else super.foley(run, t, kind, flavor);
  }

  // Sprite_Cloc::DrawFace 0x005731F0: the minute and hour hands.
  hands(run, t) {
    const [hour, minute] = localTime(run), f = t.vars.face;
    const L = cdiv(f[2] - f[0], 8) + 1;
    const cx = cdiv(f[0] + f[2], 2), cy = cdiv(f[1] + f[3], 2);
    let a = HALF_PI - (minute * PI + minute * PI) * K_60;
    const m = [cx + roundHalfAway(X87.cosMul(a, L) * K_3), cy - roundHalfAway(X87.sinMul(a, L) * K_3)];
    const x = (minute * K_60 + hour) * PI;
    a = HALF_PI - (x + x) * K_12;
    const c = X87.cosMul(a, L), s = X87.sinMul(a, L);
    const h = [cx + roundHalfAway(c + c), cy - roundHalfAway(s + s)];
    return [...drawLine([cx, cy], m, HAND), ...drawLine([cx, cy], h, HAND)];
  }

  // Draw 0x10001610: frame, hands, then (frame >= HangingA) the pendulum TimeA + phase. The stage's
  // clip cuts only the frame: the hands are XDrawLine, the pendulum is clipped to its own rect (own = true).
  drawItems(run, t) {
    const v = t.vars, fp = t.player;
    const items = [[t.strip, t.frame, t.rect[0], t.rect[1]], ...this.hands(run, t).map((it) => [...it, true])];
    if (fp.cur >= v.hang) items.push([t.strip, v.time + v.phase, v.pend[0], v.pend[1], true]);
    return items;
  }
}
