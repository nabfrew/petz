// A Playscene Editor scene as a place to go to.  PORT: GetTickCount = the session's tick x 30.  A file that cannot be read ends the original at the entry; here the
// scene stays unbuilt (oberon.js).  Sounds and pictures the file does not carry are missing; a JPEG background
// is not decoded (plain).  PlayFootstep 0x1000EE60: footstep.js.
import { timeGetTime } from './petmath.js';
import * as X87 from './x87.js';
import { SurfaceMap } from './toyphys.js';
import { AreaHooks } from './areahooks.js';
import { runLedges, newLedge, addLedge } from './ledges.js';
import { armed, cdiv, getDrawPoint, setDrawPoint } from './scenebeh/_engine.js';
import { EDITOR_COPYRIGHT } from './shell.js';
import { parsePicture, preloadPicture, drawScaled } from './sprite_pict.js';
import { loadGamePalette, buildITable, itableIndex, buildTranslateTable } from './render.js';
import { initAlpo, giveSid } from './sceneanim.js';
import { moveIntoLair } from './mice.js';
import { initLairHost } from './caseshelf.js';

const XMEM_MAGIC = 0x15AA7;               // XMemory::StreamIn 0x004175C0
export const SOUND_DIR = '\\resource\\playscene editor\\';   // +0xC58, STRING 8259: before each sound's name in the file
// seconds: the timed sounds' rates (+0xBA8, 0x1000AD53..) and the paths' intervals (+0xBB4, 0x1000AFA4..)
export const RATES = [1, 2, 5, 10, 20, 30, 40, 50, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 900, 1200, 1500, 1800];
export const INTERVALS = [0, ...RATES];
const FILL = 0xF8;                        // the colour around / instead of the picture (0x1000F4CC)
const ADVANCED_KEY = 'Playscene Editor Advanced';
const W = 1024, H = 768;
const lairAlpo = () => ({ name: 'Lair', etype: 3, adj: [[6, 1], [7, -1], [8, 0], [9, 0], [25, 60]] });
const LAIR = { id: 'lair', class: 'Sprite_Lair', created: 'RealInitArea 0x1000BDA0', alpo: lairAlpo(), filmstrip: null, frame: null,
  rect: { rect: [0x44C, 0x113, 0x44D, 0x114] }, z: -50000, sortFlag: true, stacked: true, draw: [] };

export class BadScene extends Error {}    // XApex error 9, "%s" cannot be read.

// ------------------------------------------------------------------------------- the file
class Reader {
  constructor(d) { this.d = d; this.v = new DataView(d.buffer, d.byteOffset, d.byteLength); this.o = 0; }

  raw(n) {
    if (n < 0 || this.o + n > this.d.length) throw new BadScene('short file');   // PORT: istream::read leaves the variable as it was
    this.o += n;
    return this.d.subarray(this.o - n, this.o);
  }

  i32() { this.raw(4); return this.v.getInt32(this.o - 4, true); }
  byte() { return this.raw(1)[0]; }
  string() {                              // mystring::StreamIn 0x0046C8E0
    let s = '';
    for (const c of this.raw(this.i32())) { if (!c) break; s += String.fromCharCode(c); }
    return s;
  }

  list(n, one) { const out = []; for (let i = 0; i < n; i++) out.push(one()); return out; }
  strings() { return this.list(this.i32(), () => this.string()); }
  memory() {
    if (this.i32() !== XMEM_MAGIC) throw new BadScene('XMemory');
    return this.raw(this.i32());
  }

  outline() { const pts = this.list(this.i32(), () => [this.i32(), this.i32()]); return { pts, flag: this.byte() }; }
  outlines(one) {
    const n = this.i32();
    if (n < 0) throw new BadScene('count');
    return this.list(n, one);
  }
}

const surface = (r) => ({ foot: r.i32(), hole: r.i32(), b8: r.byte(), b9: r.byte(), bounce: r.i32(), sounds: r.strings() });

function interaction(r) {                 // Interaction StreamIn 0x10008790, Sprite_BMP's 0x100095B0
  const q = { ...r.outline(), colour: r.i32(), sounds: r.strings(), kind: r.i32(), bmp: null };
  if (r.byte()) {
    const b = { rect: r.list(4, () => r.i32()), speed: r.i32(), names: r.strings() };
    b.frames = r.list(r.i32(), () => r.memory());
    if (b.names.length) q.bmp = b;        // no name: deleted (0x100088C7)
  }
  return q;
}

function path(r) {                        // Path StreamIn 0x10005F60
  const q = { ...r.outline(), speed: r.i32(), interval: r.i32(), mode: r.i32(), names: r.strings(), anim: r.i32(),
    pingpong: r.byte(), colour: r.i32() };
  q.frames = r.list(r.i32(), () => r.memory());
  return q;
}

// StreamIn 0x1000D860 on the whole file; throws BadScene
export function readScene(data) {
  const r = new Reader(data);
  const version = r.i32();                // shell.js isValidUserArea
  if (r.string() !== EDITOR_COPYRIGHT) throw new BadScene('header');
  const h = { b4: r.byte(), s0: r.string(), sC: r.string() };
  h.preview = r.byte() ? r.memory() : null;
  Object.assign(h, { s8: r.string(), s10: r.string(), id: r.i32() });
  const s = { version, header: h, b984: r.byte(), s9E0: r.string(), background: r.string(), surface: surface(r) };
  s.aboveDefault = [r.byte(), r.byte()];
  s.layout = r.i32();
  s.horizon = r.outline();
  s.ledges = r.outlines(() => r.outline());
  s.holes = r.outlines(() => r.outline());
  s.below = r.outlines(() => ({ ...surface(r), ...r.outline() }));
  s.above = r.outlines(() => ({ kind: [r.byte(), r.byte()], ...r.outline() }));
  s.interactions = r.outlines(() => interaction(r));
  s.paths = r.outlines(() => path(r));
  s.timed = r.list(4, () => r.strings());
  s.rates = r.list(4, () => r.i32());
  s.picture = r.byte() ? r.memory() : null;
  s.sounds = new Map();
  for (;;) {
    const w = r.string();
    if (w === 'done') return s;
    if (w !== 'more') throw new BadScene(w);
    const name = r.string();
    if (!name) continue;
    const b = r.memory();
    if (!s.sounds.has(name)) s.sounds.set(name, b);   // the first of a name is found (0x1000EC6B)
  }
}

// ------------------------------------------------------------------------------- the geometry
// Outline bounds 0x10001BF0
export function boundsOf(pts) {
  let ps = pts.filter((p) => p[0] || p[1]);
  if (!ps.length) ps = [[0, 0]];
  const x = ps.map((p) => p[0]), y = ps.map((p) => p[1]);
  return [Math.min(...x) - 9, Math.min(...y) - 9, Math.max(...x) + 9, Math.max(...y) + 9];
}

// A Ledge's (0x10007FD0) and a Mousehole's lair's (0x10005130) rect
export function innerRect(pts) {
  let [l, t, r, b] = boundsOf(pts);
  l += 8; t += 8; r -= 8; b -= 8;
  return [l, t, r > l ? r : l + 1, b > t ? b : t + 1];
}

// Outline::GetIsInside 0x10001A70: no line back from the last point to the first.  [ORIG-BUG OB-292]
export function inside(pts, px, py) {
  let right = 0, left = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    if ((y1 > py) === (y2 > py)) continue;
    const cross = cdiv((x2 - x1) * (py - y1), y2 - y1) + x1;
    if ((x1 > px && x2 > px) || ((x1 > px || x2 > px) && cross > px)) right++;
    if ((x1 < px && x2 < px) || ((x1 < px || x2 < px) && cross < px)) left++;
  }
  return !!(right & 1 || left & 1);
}

// Horizon -> SurfaceMap 0x10003990.  PORT: a column no segment covers is stack garbage in the original, 0 here.
// [ORIG-BUG OB-293]
export function horizonMap(pts) {
  const ys = new Array(1024).fill(0);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    for (let k = Math.max(0, -x1); k < x2 - x1 && x1 + k < 1024; k++) ys[x1 + k] = cdiv((y2 - y1) * k, x2 - x1) + y1;
  }
  return ys.filter((_, i) => i % 8 === 0);
}

// 0x10019800: the nearest integer, halves away from zero
export function ftolRound(v) {
  const n = Math.trunc(v);
  return n + (v - n >= 0.5 ? 1 : n - v >= 0.5 ? -1 : 0);
}

const segLen = (p, q) => ftolRound(Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2));

// ------------------------------------------------------------------------------- the pictures
let pal = null, itable = null, translate = null;
// what the scenes' synchronous code needs of the game (call before new UserScene)
export async function preloadUserScenes(io) {
  await preloadPicture(io);
  if (pal) return;
  pal = loadGamePalette(await io.fetchJson('palette.json'));
  itable = buildITable(pal);
  translate = buildTranslateTable(pal, itable);
}

const picture = (b) => { const p = parsePicture(b); return typeof p === 'number' ? null : p; };

// The one-frame Filmstrips made of BMPs in memory (LoadBMPFilmstrip(XMemory *, -1, false) 0x00441C40), as one strip.
// colour: the transparent argument of DrawFilmstripImage 0x00440020.
export class MemStrip {
  constructor(frames, colour) {
    this.pics = frames.map(picture);
    if (this.pics.includes(null)) throw new BadScene('picture');   // PORT: not an 8-bit BMP
    this.length = frames.length;
    let k = colour;
    if (colour < -2) k = itable[itableIndex(colour & 0xFF, colour >> 8 & 0xFF, colour >> 16 & 0xFF)];   // CXRGBColor_ToIndex 0x0046C400
    else if (colour >= 0) k = translate[{ 255: 0xF4, 0: 0xF5, 8: 7, 9: 0xF8 }[colour] ?? (colour & 0xFF)];
    this.keys = this.pics.map((p) => (colour === -2 ? p.img[0] : k));
    this.where = null;                    // the size of a rect smaller than the frame it shows
  }

  key(i) { return this.keys[i]; }         // the index not drawn (-1: none), read by scene.js drawClip
  bounds(i) { const p = this.pics[Math.max(i, 0)]; return [0, 0, p.w, p.h]; }
  pixels(i) {
    const { w, h, img } = this.pics[i];
    if (!this.where) return { w, h, px: img };
    const w2 = Math.min(w, this.where[0]), h2 = Math.min(h, this.where[1]);   // DrawFilmstripImage 0x00440081: cut on the right / below
    const px = new Uint8Array(w2 * h2);
    for (let y = 0; y < h2; y++) px.set(img.subarray(y * w, y * w + w2), y * w2);
    return { w: w2, h: h2, px };
  }

  draw(port, i, left, top) {
    const { w, h, px } = this.pixels(i), key = this.keys[i];
    for (let y = Math.max(0, -top); y < h && top + y < port.H; y++) {
      const o = (top + y) * port.W + left;
      for (let x = Math.max(0, -left); x < w && left + x < port.W; x++) if (px[y * w + x] !== key) port.img[o + x] = px[y * w + x];
    }
  }

  commentIndex() { return -1; }
  comment() { return ''; }
  commentCount() { return 1; }
}

// LoadBackground 0x1000F2E0
export function background(sc) {
  const img = new Uint8Array(W * H).fill(FILL);
  const pic = sc.background && sc.picture ? picture(sc.picture) : null;
  if (!pic) return img;                   // no name, or no such file (0x1000F3E3: the name is dropped)
  const { w, h } = pic, k = sc.layout;
  if (k === 0) { drawScaled(img, W, pic, [0, 0, W, H]); return img; }
  const cx = W / 2 - (w >> 1), cy = H / 2 - (h >> 1);
  let at = { 2: [[cx, cy]], 3: [[cx, H - h]], 4: [[cx, 0]], 5: [[0, 0]], 6: [[W - w, 0]], 7: [[0, H - h]], 8: [[W - w, H - h]] }[k] ?? [];
  if (k === 1) for (let y = 0; y < H; y += h) for (let x = 0; x < W; x += w) at.push([x, y]);
  for (const [x0, y0] of at) {
    const a = Math.max(x0, 0), b = Math.min(x0 + w, W);
    for (let y = Math.max(y0, 0); y < Math.min(y0 + h, H); y++) img.set(pic.img.subarray((y - y0) * w + a - x0, (y - y0) * w + b - x0), y * W + a);
  }
  return img;
}

// ------------------------------------------------------------------------------- the area
// The area's SurfaceMap (cells all 0, the horizon the outline's); the bounce is the outlines'
class UserSurface extends SurfaceMap {
  constructor(user, pp) {
    super({ cellSize: 8, cols: 0x80, rows: 0x60, map: new Array(0x80 * 0x60).fill(0), horizon: new Array(0x80).fill(0), wall: new Array(0x80).fill(0) }, pp);
    this.user = user;
  }

  bouncey(x, y, d) { return (this.user.belowAt(x, y).bounce + 1) * 0.0099009900990099 * (d * 0.01); }   // GetBounceyAt 0x1000EBD0
}

function setRect(s, r) { s.rect = [...r]; s.xsDirty = s.xsWhole = true; }

// The shown frame's bounds with their centre on (x, y) (SetDrawRect)
function centreRect(s, x, y) {
  const [l, t, r, b] = s.strip.bounds(s.frame);
  s.strip.where = null;
  const dx = x - cdiv(l + r, 2), dy = y - cdiv(t + b, 2);
  setRect(s, [l + dx, t + dy, r + dx, b + dy]);
}

// An interaction's picture (Sprite_BMP, z -90000): in the area only while it is switched on
class BmpBeh {
  constructor(user, q, sprite) {
    this.q = q; this.s = sprite; this.user = user;
    this.first = [...q.bmp.rect];         // +0x3C68
    this.n = sprite.strip.length;
    this.stepBy = 1;                      // +0x3C8C
    this.count = -1;                      // +0x3CA0
  }

  toggle(run) {                           // 0x1000C09B..
    this.count = 0x65;
    if (run.inArea(this.s)) this.stepBy = -1;
    else {
      this.stepBy = 1;
      this.s.frame = -1;
      this.show(run);
      setRect(this.s, this.first);
    }
    this.animate(run);
  }

  show(run) { run.beh[this.s.id] = this; run.props[this.s.id] = this.s; run.moveToArea(this.s); }

  hide(run) {                             // 0x100091F0: Oberon::RemAlpo
    if (!run.inArea(this.s)) return;
    if (run.xstage) run.xstage.fixStage(this.s);
    run.areaRemove(this.s);
  }

  animate(run) {                          // 0x10009DC0
    if (this.count < 0) return;
    if (++this.count < cdiv(100 - this.q.bmp.speed, 5)) return;
    const s = this.s;
    s.frame += this.stepBy;
    this.count = 0;
    if (s.frame < 0 || s.frame >= this.n) {
      this.count = -1;
      if (s.frame < 0) { s.frame = 0; this.hide(run); }
      if (s.frame >= this.n) { s.frame = this.n - 1; if (this.q.kind === 2) this.hide(run); }
    }
    centreRect(s, ...getDrawPoint(s));
  }

  update(run) { this.animate(run); }
}

// A Path outline: a picture (Sprite_StaticBMP, z -70000) that goes along it now and then
class PathBeh {
  constructor(user, run, q, k) {
    this.q = q; this.user = user; this.k = k;
    this.dir = run.rand() % 2 ? -1 : 1;   // +0x3D24 (ctor 0x10005790)
    user.logDraws(run, [-9, -9, 9, 9]);
    this.s = null;                        // +0x3CF8
    this.seg = 0;                         // +0x3D00
    this.dist = 0;                        // +0x3D18
    this.leaving = false;                 // +0x3D20
    this.count = 0;                       // +0x3D28
    this.stepBy = 1;                      // +0x3D2C
    this.strip = q.frames.length ? new MemStrip(q.frames, q.colour) : null;
    this.next = run.rand() % (1000 * this.interval() + 1) + user.now(run);   // +0x3CFC
  }

  interval() { return INTERVALS[cdiv(INTERVALS.length * this.q.interval, 101)]; }

  // The direction of the next trip (+0x3CD0: there, back, by turns, random)
  turn(run, same) {
    switch (this.q.mode) {
      case 0: return 1;
      case 1: return -1;
      case 2: return -this.dir;
      case 3: return run.rand() % 2 ? -1 : 1;
      default: return same;
    }
  }

  onEdge(run, p) { const [L, T, R, B] = run.playpen; return p[0] === L || p[0] === R || p[1] === T || p[1] === B; }

  at(a, b) {                              // the point dist along the line a -> b
    const t = X87.atan2(b[1] - a[1], b[0] - a[0]);
    return [Math.trunc(X87.cosMul(t, this.dist) + a[0]), Math.trunc(X87.sinMul(t, this.dist) + a[1])];
  }

  // 0x100069E3..0x10006CF7.  PORT: a path with fewer than two points or no picture of its own never starts
  start(run) {
    const pts = this.q.pts;
    this.dir = this.turn(run, this.dir);
    const s = this.s = run.prep({ id: `path:${this.k}`, strip: this.strip, frame: 0, rect: this.strip.bounds(0), z: -70000,
      flag: true, draw: null, zfix: null, zmode: null, stacked: false });
    run.moveToArea(s);
    const fwd = this.dir === 1, p = fwd ? pts[0] : pts.at(-1);
    setDrawPoint(s, p[0], p[1]);
    this.seg = fwd ? 0 : pts.length - 2;
    this.dist = fwd ? 0 : segLen(pts.at(-2), pts.at(-1));
    this.leaving = false;
    if (!this.onEdge(run, p)) return;     // from outside the window until it touches it
    const [l, t, r, b] = s.rect;
    this.dist -= ftolRound(Math.sqrt((l - r) ** 2 + (t - b) ** 2)) * this.dir;
    const a = pts[this.seg], c = pts[this.seg + 1], [L, T, R, B] = run.playpen;
    for (;;) {
      this.dist += this.dir;
      setDrawPoint(s, ...this.at(a, c));
      const q = s.rect;
      if (L - 1 < q[2] && T - 1 < q[3] && R + 1 > q[0] && B + 1 > q[1]) break;
    }
  }

  update(run) {                           // 0x10006940
    const q = this.q, pts = q.pts;
    if (this.s === null) {
      if (this.strip === null || pts.length < 2 || this.next + 1000 * this.interval() >= this.user.now(run)) return;
      this.start(run);
    }
    const s = this.s, a = pts[this.seg], b = pts[this.seg + 1], length = segLen(a, b);
    const v = (q.speed + 1) * 0.02;
    this.dist += v * v * 5.0 * this.dir;
    const [x, y] = this.at(a, b);
    let done = false;
    if (this.dir > 0 && segLen(a, [x, y]) > length) {
      if (this.seg < pts.length - 2) { this.dist -= length; this.seg++; }
      else if (this.onEdge(run, pts.at(-1))) this.leaving = true;
      else done = true;
    }
    if (this.dir < 0 && segLen(pts[this.seg + 1], [x, y]) > length) {
      if (this.seg > 0) { this.dist += segLen(pts[this.seg - 1], pts[this.seg]); this.seg--; }
      else if (this.onEdge(run, pts[0])) this.leaving = true;
      else done = true;
    }
    if (this.count++ >= cdiv(100 - q.anim, 5)) {
      this.count = 0;
      const n = this.strip.length;
      let f = s.frame + this.stepBy;
      if (this.stepBy > 0 && f >= n) {
        if (q.pingpong) { this.stepBy = -this.stepBy; f = n - 2; } else f = 0;
      }
      if (this.stepBy < 0 && f < 0) { this.stepBy = -this.stepBy; f = 1; }
      s.frame = Math.min(Math.max(f, 0), n - 1);
      centreRect(s, x, y);
    }
    const at = getDrawPoint(s);
    if (at[0] !== x || at[1] !== y) setDrawPoint(s, x, y);
    const [L, T, R, B] = run.playpen, [l, t, r, b2] = s.rect;
    const shown = L < r && T < b2 && R > l && B > t;
    if (!(this.leaving && !shown) && !done) return;
    this.leaving = false;
    if (this.interval() === 0 && segLen(pts[0], pts.at(-1)) <= 12) {   // a loop: round again
      const d = this.turn(run, 0);
      if (d !== this.dir) this.dir = d;
      else if (d === 1) { this.dist -= segLen(pts[this.seg], pts[this.seg + 1]); this.seg = 0; }
      else { this.seg = pts.length - 2; this.dist += segLen(pts[this.seg], pts[this.seg + 1]); }
      return;
    }
    this.delete(run);
    this.next = this.user.now(run);
  }

  delete(run) {
    const s = this.s;
    this.s = null;
    if (s === null) return;
    if (run.xstage) run.xstage.fixStage(s);
    run.areaRemove(s);
    delete run.props[s.id];
    run.freeSprite(s);
  }
}

// One Area_Editor in mode 0x16: the SceneRun's behaviour module (run.mod, run.user)
export class UserScene extends AreaHooks {
  get grow() { return [0, -1000, 0]; }    // GetWorldBoundary 0x1000EFF0
  get indoor() { return false; }
  get stopsSound() { return true; }       // a DownloadArea
  constructor(name, data) {
    super();
    this.name = name;                     // +0x322, +0xA5C: the file's name without ".env"
    this.data = data;
    this.sc = { scene: name, background: '', sprites: [LAIR], ledges: [], toys: [], adjRegion: [], flags: {}, random: {} };
    this.file = readScene(data);          // PORT: tried now, so that a bad file is known before the entry
    for (const q of [...this.file.interactions.map((i) => i.bmp ?? { frames: [] }), ...this.file.paths]) new MemStrip(q.frames, -1);
    this.holes = [];                      // +0x9A0: [outline, its Sprite_Lair]
    this.bmps = [];                       // [BmpBeh or null] by interaction
    this.paths = [];
    this.ledges = [];
    this.last = 0;                        // +0xBD0
    this.pressed = null;                  // +0xC18
    this.made = 0;
  }

  now(run) { return timeGetTime(run); }   // GetTickCount

  // The debug line's "random included coordinate" (0x100031E0, 0x100178F0)
  logDraws(run, rect) { for (const v of rect.slice(2)) if (v) run.rand(); }
  ctorDraws(run) { this.logDraws(run, [-9, -9, 9, 9]); }   // the empty outline's rect

  // -- what other modules ask the area --
  lairs(run) { return [run.props.lair, ...this.holes.map((h) => h[1])]; }   // +0x674
  hasMice() { return this.holes.length > 0; }                               // GetHasMice 0x1000B380
  moveMice(ses, run) { for (const m of ses.mice) moveIntoLair(ses, m, run.props.lair); }   // MoveMice 0x1000F010: no draws
  belowAt(x, y) { return this.file.below.find((q) => inside(q.pts, x, y)) ?? this.file.surface; }   // 0x1000E460
  holeType(x, y) { return { 1: 'S1', 2: 'D1', 3: 'G1' }[this.belowAt(x, y).hole] ?? null; }         // GetHoleTypeName 0x1000E3C0

  // -- the hooks of a scenebeh module --
  surface(run) { return new UserSurface(this, run.playpen); }

  initTempAlpo(run) {                     // InitTempAlpo 0x1000C460, mode 0x16
    this.ctorDraws(run);                  // new Horizon
    this.logDraws(run, [-9, 247, 1033, 265]);   // its points (0, 256), (1024, 256) (0x10014EE0)
    const f = this.file = readScene(this.data);
    for (const q of f.ledges) { this.ctorDraws(run); this.addLedge(run, innerRect(q.pts)); }
    for (const q of f.holes) {
      this.ctorDraws(run);
      const s = run.prep({ id: `hole:${++this.made}`, strip: null, frame: -1, rect: innerRect(q.pts), z: -50000, flag: true, draw: [],
        zfix: null, zmode: null, stacked: true });
      initAlpo(s, lairAlpo());
      giveSid(run.session, s);
      run.moveToArea(s);
      initLairHost(run.session, s);             // 0x10004ADB
      this.holes.push([q, s]);
    }
    for (let i = 0; i < f.below.length + f.above.length; i++) this.ctorDraws(run);
    this.bmps = f.interactions.map((q, i) => {
      this.ctorDraws(run);
      if (!q.bmp || !q.bmp.frames.length) return null;
      const strip = new MemStrip(q.bmp.frames, q.colour);
      const s = run.prep({ id: `switch:${i}`, strip, frame: strip.length - 1, rect: [...q.bmp.rect], z: -90000, flag: true, draw: null,
        zfix: null, zmode: null, stacked: false });
      delete run.props[s.id];             // in no host yet
      return new BmpBeh(this, q, s);
    });
    this.paths = f.paths.map((q, k) => new PathBeh(this, run, q, k));
    run.sc = { ...run.sc, background: f.background };
    if (run.session.stage != null) {
      run.bg = background(f);
      run.session.loadTilePort(run);
    }
    for (const [i, b] of this.bmps.entries()) {   // 0x1000C8D0
      if (b === null || !run.session.reg.get(this.stateKey(i), 0)) continue;
      b.s.frame = b.n - 1;                // in the first frame's rect until it is switched again
      b.s.strip.where = [b.first[2] - b.first[0], b.first[3] - b.first[1]];
      b.show(run);
    }
    run.surface.srf.horizon = horizonMap(f.horizon.pts);
  }

  stateKey(i) { return `Playscene State_${this.name}_${this.file.header.id}_${i}`; }   // 0x1000C861

  // 0x100079D0 / 0x10007FD0: the area's first one-pixel-wide Ledge given the rect, else a new one
  addLedge(run, rect) {
    let L = runLedges(run).find((q) => q.rect[2] - q.rect[0] === 1);
    if (L) L.setBounds(rect);
    else addLedge(run, L = newLedge(run, rect, 1, 1));
    this.ledges.push(L);
  }

  killTempAlpo(run) {                     // KillTempAlpo 0x1000C690: 0x1000C7E0, then 0x1000BB80
    const reg = run.session.reg, f = this.file;
    for (const [i, b] of this.bmps.entries()) if (b !== null) reg.set(this.stateKey(i), run.inArea(b.s) ? 1 : 0);
    reg.set(ADVANCED_KEY, reg.get(ADVANCED_KEY, 0));
    this.logDraws(run, boundsOf(f.horizon.pts));
    const [, , R, B] = run.playpen;
    for (const [i, L] of this.ledges.entries()) {    // ~Ledge outline: one pixel in the corner
      L.setBounds([R - 1, B - 1, R, B]);
      this.logDraws(run, boundsOf(f.ledges[i].pts));
    }
    this.ledges = [];
    for (const q of [...f.below, ...f.above]) this.logDraws(run, boundsOf(q.pts));
    for (const p of this.paths) { p.delete(run); this.logDraws(run, boundsOf(p.q.pts)); }
    this.paths = [];
    for (const [i, b] of this.bmps.entries()) {
      if (b !== null) { b.hide(run); delete run.beh[b.s.id]; delete run.props[b.s.id]; }
      this.logDraws(run, boundsOf(f.interactions[i].pts));
    }
    this.bmps = [];
    this.killHoles(run);
    this.pressed = null;
  }

  // ~Mousehole 0x10004D60; a mouse at home in the hole is gone from the game.  [ORIG-BUG OB-294]
  killHoles(run) {
    const ses = run.session, dead = [];
    while (this.holes.length) {
      const [q, lair] = this.holes.shift(), n = this.holes.length + 1;
      for (const m of ses.mice) {
        if (m.f3D68 >= n) m.f3D68 = m.getNewMouseholeIndex();
        run.rand();
      }
      dead.push(...(lair.vars.hosted ?? []));
      lair.vars.hosted = [];
      run.areaRemove(lair);
      if (!ses.shl.f2D) ses.reg.delete(`Host Lair ${lair.sid}'s OnceOnly`);   // ~Host in play
      delete run.beh[lair.id];
      delete run.props[lair.id];
      this.logDraws(run, boundsOf(q.pts));
    }
    for (const s of dead) {               // SetShouldIBeDeleted 0x00522760: into the Crib, freed by FixShouldIBeDeleted
      s.vars.delete = true;
      s.vars.host_toy = null;
      run.crib.push(s);
      ses.mice.splice(ses.mice.findIndex((m) => m.s === s), 1);
    }
  }

  update(run) {                           // RunUpdate 0x1000BF90 after Area::RunUpdate
    const f = this.file;
    if (armed(run)) {
      for (const [i, q] of f.interactions.entries()) {
        if (!inside(q.pts, ...run.mouse)) continue;
        const b = this.bmps[i];
        if (q.sounds.length) this.play(run, q.sounds[run.rand() % q.sounds.length]);
        if (b !== null) b.toggle(run);
        this.pressed = [q, b];
      }
    }
    if (!run.button && run.buttonPrev && this.pressed !== null) {
      const [q, b] = this.pressed;
      if (q.kind === 1 && b !== null) b.toggle(run);   // on while the button is held
      this.pressed = null;
    }
    for (const p of this.paths) p.update(run);
    const ms = this.now(run) - this.last;
    if (ms > 1000) {
      this.last += Math.trunc(ms / 1000) * 1000;
      for (const [i, names] of f.timed.entries()) {
        const n = Math.max(RATES[cdiv((RATES.length - 1) * f.rates[i], 100)], 1);
        if (run.rand() % n === 0 && names.length && run.session.shl.f381) this.play(run, names[run.rand() % names.length]);
      }
    }
  }

  // 0x1000EC00: the file's own copy of the sound (+0xA24); xsound.js plays it
  play(run, name) { run.event(null, 'user_sound', name); }
  sound(name) { return this.file.sounds.get(SOUND_DIR + name); }   // its WAV (strcmp, 0x1000EC31..0x1000ECB6)
}
