// Playscene composition on entry: background + the Area DLL's prop sprites.  Scene layouts are
// the JSONs transcribed from each DLL's code.
import { loadFilmstrip } from './filmstrip.js';
import { loadTextureBmp, StagePort } from './render.js';
import { fillRect, drawCall } from './textdraw.js';
import { preloadPicture, pictureRect, canvasOf, drawItem } from './sprite_pict.js';

export let W = 1024, H = 768;           // the window's client size (setStageSize: other modules see the change)

// XDrawPort::XDrawCurveHack(a, b, colour) 0x0043E2F0, a below b: the points
// [x, memory row] of its 2 x 2 dots, a quarter of an ellipse from b down to a's height
export function curvePoints(a, b, height) {
  const left = a[0] < b[0], dx = Math.abs(a[0] - b[0]), h = a[1] - b[1];
  const mul = Math.imul, A = mul(dx, dx), N = mul(h, h);
  let d = (cdiv(A, 4) - mul(A, h) + N) | 0;
  let x = 0, y = h, n = 0;
  const out = [];
  const plot = (px) => out.push([px, y - a[1] + height]);
  if ((h - 0.5) * A > N) {                                  // the flat part: a step in x each time
    let inc = mul(3, N), e = mul(2 - 2 * h, A), acc = N;
    do {
      if (d < 0) d += inc;
      else { y -= 1; d += (e + inc) | 0; e = (e + 2 * A) | 0; }
      x += 1;
      acc = (acc + N) | 0;
      inc = (inc + 2 * N) | 0;
      n += 1;
      if (n % 4 === 0) plot(left ? b[0] - n : b[0] + n);
    } while (acc < (y - 0.5) * A);
  }
  d = (x + 0.5) * N * (x + 0.5) + mul(mul(y - 1, y - 1), A) - mul(N, A);
  let xr = b[0] + x, xl = b[0] - x, g = mul(2, mul(x + 1, N)), e = mul(3 - 2 * y, A);
  while (y > 0) {                                           // the steep part: a step in y
    if (d < 0) { d += (e + g) | 0; g = (g + 2 * N) | 0; xl -= 1; xr += 1; }
    else d += e;
    y -= 1;
    e = (e + 2 * A) | 0;
    n += 1;
    if (n % 4 === 0) plot(left ? xl : xr);
  }
  return out;
}

// The stage's draw port (render.js StagePort): 128 more pixels on every side of the window
// (PORT: the desktop, whose size the stage has: the smallest usual one with room for the window)
export let DESKTOP = [1280, 1024];
const MARGIN = 128;
let PW = DESKTOP[0] + 2 * MARGIN, PH = DESKTOP[1] + 2 * MARGIN;

// The window's client size, of a session in the areas inside the exe (exeareas.js setShlRect); desktop: the screen's,
// null = as it is
export function setStageSize(w = 1024, h = 768, desktop = null) {
  W = w; H = h;
  if (!desktop) return;
  DESKTOP = [...desktop];
  PW = DESKTOP[0] + 2 * MARGIN; PH = DESKTOP[1] + 2 * MARGIN;
}

// a sprite's StagePort (kept in `o.port`) of today's size
export function stagePort(o) {
  const k = `${W} ${H} ${DESKTOP}`;
  if (o.portKey !== k) { o.port = new StagePort(W, H, DESKTOP); o.portKey = k; }
  return o.port;
}
// byte q of its (bottom-up) bits, when the window ({ W, H, img } top-down) shows it
function putStage(port, q, c) {
  const x = (q % PW) - MARGIN, y = PH - 1 - Math.floor(q / PW) - MARGIN;
  if (x >= 0 && x < W && y >= 0 && y < H) port.img[y * W + x] = c;
}

// the dots; the original's only clip is the draw port's memory
export function drawCurve(port, a, b, colour) {
  for (const [x, row] of curvePoints(a, b, DESKTOP[1])) {
    const o = (row + MARGIN) * PW + x + MARGIN;
    if (o < 0 || o >= (PH - 1) * PW - 1) continue;
    for (const q of [o, o + 1, o + PW, o + PW + 1]) putStage(port, q, colour);
  }
}

// The Yarn Ball's thread (its Draw 0x100017A0).  The clip is tested
// against (0, 0) .. the draw port's size, not moved by its origin: none over the left or top edge, but one
// over the right or bottom edge [ORIG-BUG OB-310]
export function drawThread(port, th, clip) {
  if (!(clip[0] >= 0 && clip[0] <= PW && clip[1] >= 0 && clip[1] <= PH && clip[2] >= 0 && clip[2] <= PW && clip[3] >= 0 && clip[3] <= PH)) return;
  const r = th.rect, div = (a, b) => Math.trunc(a / b);
  let x = div(r[2] - r[0], 2), y = div(r[3] - r[1], 2), s = 0, total = 0;
  const base = (PH - MARGIN - r[1]) * PW + MARGIN + r[0];
  for (let i = 0; i < th.pts.length; i++) {
    const [dx, dy] = th.pts[i];
    total += Math.abs(dx) + Math.abs(dy);
    if (total >= th.cap) break;
    const end = [x + dx, y + dy];
    const side = (th.phase + i) & 1 ? 1 : -1;
    const knee = [div(dx, 2) + x + side * div(dy, 4), div(dy, 2) + y - side * div(dx, 4)];
    for (const [tx, ty] of [knee, end]) {
      const sx = x >= tx ? -1 : 1, sy = y >= ty ? -1 : 1;
      while (x !== tx || y !== ty) {
        s = (s * 32154 + 1) % 12345;
        const rx = (tx - x) * sx;
        if (s % ((ty - y) * sy + rx) < rx) x += sx; else y += sy;
        const o = base + x - y * PW;
        if (o < 0 || o >= PW * PH - 4) continue;
        for (let q = o; q < o + 4; q++) {
          s = (s * 32154 + 1) % 12345;
          putStage(port, q, th.colours[s & 1]);
        }
      }
    }
  }
}

// g_ShlGlobals+0x278: 0 Catz, 1 Dogz, 2 both installed.
export function defaultState(sc, product = 2) {
  const flags = {}, choices = {};
  for (const [k, v] of Object.entries(sc.flags || {})) flags[k] = v.default ?? false;
  for (const [k, v] of Object.entries(sc.choices || {})) choices[k] = v.default;
  return { product, flags, choices };
}

export function holds(cond, st) {
  if (cond == null) return true;
  if ('not' in cond) return !holds(cond.not, st);
  if ('product' in cond) return cond.product.includes(st.product);
  if ('flag' in cond) return !!st.flags[cond.flag];
  if ('choice' in cond) return st.choices[cond.choice] === cond.is;
  if ('refill' in cond) return cond.refill === (st.refill ?? false);   // RealFillOnce(mode, refill)
  throw new Error(`unknown condition ${JSON.stringify(cond)}`);
}

function frameIndex(strip, spec, st) {
  if ('index' in spec) return spec.index;
  if ('byProduct' in spec) return spec.byProduct[st.product];
  const group = 'byFlag' in spec ? spec.groups[st.flags[spec.byFlag]] : spec.group;
  let i = strip.commentIndex(group);
  if (i < 0) throw new Error(`${strip.name}: no group ${group}`);
  if (spec.plus && holds(spec.plus, st)) i += 1;
  return i;
}

// A toy DLL's asset folder: Toyz/<name>, or Clothes/<name> for a clothing item (\\Resource\\Clothes\\
// <name>.clo, the same ToySprite layout), as toyBase found it.
const toyDirs = new Map();
export function toyDir(name) {
  return toyDirs.get(name) ?? `Toyz/${name.replace(/ /g, '_')}`;
}

// PORT: whether the player's CD has this toy or garment (Catz 4 and Dogz 4 share most of them)
export const isInGame = (manifest, name) => ['Toyz', 'Clothes'].some((d) => `${d}/${name.replace(/ /g, '_')}/STRING` in manifest);

// String 1002 (0x3EA) of a toy DLL: the base name ToySprite::InitToyResources 0x00567C10 uses.
export async function toyBase(io, name) {
  let buf;
  const u0 = name.replace(/ /g, '_');
  if (!toyDirs.has(name) && io.manifest && !io.manifest[`Toyz/${u0}/STRING`] && io.manifest[`Clothes/${u0}/STRING`]) {
    toyDirs.set(name, `Clothes/${u0}`);             // known from the manifest: no failed fetch
  }
  if (toyDirs.has(name)) buf = await io.fetchBuf(`${toyDirs.get(name)}/STRING/63.txt`);
  else {
    const u = name.replace(/ /g, '_');
    try { buf = await io.fetchBuf(`Toyz/${u}/STRING/63.txt`); toyDirs.set(name, `Toyz/${u}`); } catch (e) {
      buf = await io.fetchBuf(`Clothes/${u}/STRING/63.txt`).catch(() => { throw e; });
      toyDirs.set(name, `Clothes/${u}`);
    }
  }
  const txt = new TextDecoder('latin1').decode(buf);
  for (const line of txt.split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    if (line.slice(0, tab) === '1002') return line.slice(tab + 1);
  }
  throw new Error(`${name}: no string 1002`);
}

const cdiv = (a, b) => Math.trunc(a / b);

// ToySprite::MoreAwayFrameTo 0x00567F50.
export function awayFrameRect(strip, frame, cell, pt) {
  const b = strip.bounds(frame);
  const dx = cdiv(cell[0] + cell[2], 2) - cdiv(b[0] + b[2], 2), dy = cdiv(cell[1] + cell[3], 2) - cdiv(b[1] + b[3], 2);
  let l = b[0] + dx, t = b[1] + dy, r = b[2] + dx, bt = b[3] + dy;
  let d = pt[1] - bt + cell[3];
  t += d; bt += d;
  l += pt[0]; r += pt[0];
  if (cell[2] < r) { d = cell[2] - r; l += d; r += d; }
  if (l < cell[0]) { d = cell[0] - l; l += d; r += d; }
  return [l, t, r, bt];
}

// A shelf host's Draw (Circus Sprite_WagonShelves 0x10002050).
function drawShelf(port, s, st) {
  const { cols, rows, toys, jitter: jk } = s.shelf, [l, t, r, b] = s.rect;
  const cw = cdiv(r - l, cols), ch = cdiv(b - t, rows);
  const jitter = (jk && st.choices[jk]) || new Array(cols * rows).fill(0);
  for (let i = 0; i < cols * rows; i++) {
    const strip = toys.get(i);
    if (!strip) continue;
    const row = cdiv(i, cols), col = i % cols;
    const cell = [l + cw * col, t + ch * row, l + cw * (col + 1), t + ch * (row + 1)];
    const frame = strip.commentIndex('AwayA') + (row - rows + 5);
    const [x0, y0] = awayFrameRect(strip, frame, cell, [jitter[i], -5]);
    strip.draw(port, frame, x0, y0);
  }
}

// The sprites that exist in the area on entry, in creation order.
export async function buildSprites(sc, io, dir, st, strips = new Map()) {
  await preloadSpriteStrips(sc, io, dir, st, strips);
  return buildSpritesSync(sc, st, strips);
}

// The filmstrips buildSprites needs, loaded into `strips` (all: whatever the sprites' `when`)
export async function preloadSpriteStrips(sc, io, dir, st, strips, all = false) {
  for (const sp of sc.sprites || []) {
    if (!all && !holds(sp.when, st)) continue;
    if (sp.rect == null || sp.z == null) continue;
    if (sp.filmstrip && !strips.has(sp.filmstrip)) strips.set(sp.filmstrip, await loadFilmstrip(io, sp.filmstripDir || dir, sp.filmstrip));
    for (const [, name] of sp.shelf?.toys ?? []) {
      const key = 'Toyz/' + name;
      if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, toyDir(name), (await toyBase(io, name)).toUpperCase() + '_AWAY'));
    }
  }
}

// buildSprites with every filmstrip already in `strips` (preloadSpriteStrips)
export function buildSpritesSync(sc, st, strips) {
  const out = [];
  for (const sp of sc.sprites || []) {
    if (!holds(sp.when, st)) continue;                          // never created
    const rs = sp.rect;
    if (rs == null || sp.z == null) continue;                   // not moved into the area
    let strip = null;
    if (sp.filmstrip) {
      if (!strips.has(sp.filmstrip)) throw new Error(`${sp.filmstrip}: filmstrip not preloaded`);
      strip = strips.get(sp.filmstrip);
    }
    const fi = strip && sp.frame ? frameIndex(strip, sp.frame, st) : -1;
    let rect;
    if (rs === 'bounds') rect = strip.bounds(fi);
    else if (rs.topLeft) {
      const b = strip.bounds(fi), [x, y] = rs.topLeft;
      rect = [x, y, x + b[2] - b[0], y + b[3] - b[1]];
    } else if (rs.centre) {
      rect = centred(strip.bounds(fi), rs.centre);
      if (rs.computed && rect.join() !== rs.computed.join()) throw new Error(`${sp.id}: centred rect ${rect} != JSON ${rs.computed}`);
    } else if (rs.origin) {
      const [ox, oy] = st.choices[rs.origin];
      rect = centred(strip.bounds(fi), [ox + rs.centreOffset[0], oy + rs.centreOffset[1]]);
    } else rect = [...rs.rect];
    let shelf = null;
    if (sp.shelf) {
      const toys = new Map();
      for (const [slot, name] of sp.shelf.toys) toys.set(slot, strips.get('Toyz/' + name));
      shelf = { cols: sp.shelf.cols, rows: sp.shelf.rows, jitter: sp.shelf.jitter ?? null, toys };
    }
    out.push({ id: sp.id, strip, frame: fi, rect, z: sp.z, flag: !!sp.sortFlag, draw: sp.draw ?? null,
      zfix: sp.zFix?.target ?? null, zmode: sp.zFix?.mode ?? null, stacked: !!sp.stacked, shelf });
  }
  return out;
}

// SetDrawPoint 0x00522220 on the zero rect + the first Filmstrip::Update: bounds centred on pt (C division).
function centred(b, pt) {
  const dx = pt[0] - Math.trunc((b[0] + b[2]) / 2), dy = pt[1] - Math.trunc((b[1] + b[3]) / 2);
  return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
}

// Host::FixZFixes 0x0053E870: L[i] relative to its z-fix target t by the mode (jump table
// 0x0053E99C, unsigned: -1 and > 3 do nothing): 0 before it (only when i > t), 1 directly before,
// 2 directly after (the scenes' own), 3 after it (only when i < t; HandleCaseZSort uses 0 / 3).
function fixZFixes(L, i) {
  const s = L[i], t = L.findIndex((o) => o.id === s.zfix);
  if (t === i || t === -1) return;
  let k = null;
  switch (s.zmode) {
    case 0: k = i > t ? t : null; break;
    case 1: k = i > t ? t : (i === t - 1 ? null : t - 1); break;
    case 2: k = i < t ? t : (i === t + 1 ? null : t + 1); break;
    case 3: k = i < t ? t : null; break;
    default: k = null;
  }
  if (k === null) return;
  L.splice(i, 1);
  L.splice(k, 0, s);
}

const overlap = (a, b) => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];

// Host::FixZOrder 0x0053E260: n bubble passes; a pair is compared when either is flagged
// (+0x3B7C) or their rects don't overlap; swapped when key(next) < key(prev),
// key = rect.bottom + GetAddH (0 for props) + z bias (+0x3B70).
// addH: AlpoSprite::GetAddH 0x00523B60 (0 but for what flies: SceneRun.addH)
export function fixZOrder(sprites, force = false, addH = () => 0) {
  const L = [...sprites], n = L.length;
  for (let pass = 0; pass < n; pass++) {
    for (let j = 1; j < n; j++) {
      const p = L[j - 1], q = L[j];
      if (force || p.flag || q.flag || !overlap(p.rect, q.rect)) {
        if (q.rect[3] + addH(q) + q.z < p.rect[3] + addH(p) + p.z) { L[j - 1] = q; L[j] = p; }
      }
    }
  }
  // z-fixes: marked = target in this host; restart at index 1 after each, at most count + 1 times
  const ids = new Set(L.map((o) => o.id));
  const marked = new Set(L.filter((o) => o.zfix != null && ids.has(o.zfix)).map((o) => o.id));
  const count = marked.size;
  for (let i = 0, done = 0; i < n; i++) {
    if (count < done) break;
    if (marked.has(L[i].id)) { marked.delete(L[i].id); fixZFixes(L, i); i = 0; done++; }
  }
  for (const s of L) s.flag = false;
  return L;
}

// DrawFilmstripImage(frame i, port, where at (left, top), clip, 0xFD): only the pixels inside `clip`
// (and the port) written.
export function drawClip(port, strip, i, left, top, clip) {
  const { w, h, px } = strip.pixels(i), key = strip.key?.(i) ?? 0xFD;   // (a custom scene's picture: userscene.js)
  const x0 = Math.max(clip[0], 0, left), x1 = Math.min(clip[2], port.W, left + w);
  for (let y = Math.max(clip[1], 0, top), y1 = Math.min(clip[3], port.H, top + h); y < y1; y++) {
    const o = y * port.W, r = (y - top) * w - left;
    for (let x = x0; x < x1; x++) {
      const c = px[r + x];
      if (c !== key) port.img[o + x] = c;
    }
  }
}

export function drawSprite(port, s, st) {
  if (s.petDraw) {                                              // PetSprite::Draw (petsprite.js)
    if (s.rect[2] > s.rect[0] && s.rect[3] > s.rect[1]) s.petDraw(port);   // empty rect: no dirty region
    return;
  }
  if (s.caseDraw) {                                             // Sprite_Case::Draw / Sprite_Door::Draw (petcase.js)
    for (const op of s.caseDraw()) {
      if (op[0] === 'frame') op[1].draw(port, op[2], op[3][0], op[3][1]);
      else if (op[0] === 'clipframe') drawClip(port, op[1], op[2], op[3][0], op[3][1], op[4]);   // Sprite_TClo / CClo::Draw (closet.js)
      else if (op[0] === 'pet') drawSprite(port, op[1], st);
      else if (op[0] === 'text') drawCall(port, op[1]);         // XDrawPort::XDrawText (textdraw.js)
      else if (op[0] === 'fill') fillRect(port, op[1], op[2]);  // XDrawPort::XFillRect (banner.js)
    }
    return;
  }
  if (s.shelf && (s.draw || []).some((d) => 'hostedToys' in d)) return drawShelf(port, s, st);
  for (const [strip, fi, x, y] of spriteItems(s, st)) {
    if (strip === 'pet') drawSprite(port, fi, st);              // a pet a toy hosts (the Wicker Basket): its own Draw
    else if (strip === 'curve') drawCurve(port, fi, x, y);      // the Yellow Cat Dancer's string
    else if (strip === 'thread') drawThread(port, fi, fi.clip); // the Yarn Ball's
    else if (strip === 'text') drawCall(port, fi);              // the heart's lines (textdraw.js)
    else strip.draw(port, fi, x, y);
  }
}

// The images a filmstrip sprite's Draw draws, in order: [strip, frame, left, top, own]. own: drawn with its own rect as the clip (the fire's / sink's knobs, the cuckoo
// clock's pendulum and hands), so the stage's clip rect (XStage::Draw 0x0046ABA0) does not cut it.
// A toy Draw's ['pet', sprite] item (the Wicker Basket's pet) comes padded: strip 'pet', frame the sprite.
// ['curve', a, b, colour]: XDrawCurveHack from a up to b (the Yellow Cat Dancer's string), no clip.
// ['thread', object]: the Yarn Ball's (drawThread).
// ['text', call]: textdraw.js.
export function spriteItems(s, st) {
  if (!s.strip || s.frame < 0) return [];
  if (s.rect[2] <= s.rect[0] || s.rect[3] <= s.rect[1]) return [];   // XStage::DrawSprites: drawn only inside the rect's dirty region
  if (s.toyDraw) return s.toyDraw().map((it) => [it[0], it[1], it[2], it[3], it[4] ?? false]);   // a toy DLL's Draw override
  const out = [];
  const items = s.draw ?? [{ main: true }];
  const mb = s.strip.bounds(s.frame);
  for (const d of items) {
    if (!holds(d.when, st)) continue;
    if (d.main) out.push([s.strip, s.frame, s.rect[0], s.rect[1], false]);   // AlpoSprite::Draw
    else if ('picture' in d) out.push([...pictureItem(s), false]);   // Sprite_Pict::Draw's picture (the stage clip)
    else if ('hostedToys' in d) throw new Error(`${s.id}: hostedToys without a shelf`);   // drawShelf's; the closets: closet.js drawOps
    else {
      if (d.at !== 'bounds') throw new Error(`unknown draw position ${d.at}`);
      // FixRects' rect, passed as the clip too (Family Room 0x10001A4D, Kitchen 0x10002331)
      const fi = frameIndex(s.strip, d.frame, st), b = s.strip.bounds(fi);
      out.push([s.strip, fi, b[0] + s.rect[0] - mb[0], b[1] + s.rect[1] - mb[1], true]);
    }
  }
  return out;
}

// A scene sprite's Sprite_Pict picture (the Wild West's wanted poster):
// vars.face (its FixRects), else the poster's FixRects 0x10002D50 at the composed frame.  Needs
// preloadPicture (composeScene / scenebeh/Wild_West.js preload).
function pictureItem(s) {
  const face = (s.vars && s.vars.face) || pictureRect(s.strip, s.frame, s.rect, 1);
  return drawItem(face, canvasOf(face[2] - face[0], face[3] - face[1], (s.vars && s.vars.pict) || null));
}

// XStage::DrawSprites 0x00469830: stacked sprites (XSprite +0x136) first, then the rest, each in list order.
export function drawSprites(port, order, st) {
  for (const s of order) if (s.stacked) drawSprite(port, s, st);
  for (const s of order) if (!s.stacked) drawSprite(port, s, st);
}

// io: {fetchBuf, fetchJson}; pal/itable: game palette (render.js loadGamePalette/buildITable).
export async function composeScene(io, name, st, pal, itable) {
  const sc = await io.fetchJson(`scenes/${name}.json`);
  st = st || defaultState(sc);
  const dir = `Area/${name}`;
  const bg = loadTextureBmp(await io.fetchBuf(`${dir}/BMP/${sc.background.toUpperCase()}.bmp`), pal, itable);
  const port = { W, H, img: new Uint8Array(W * H) };
  for (let y = 0; y < Math.min(bg.h, H); y++) port.img.set(bg.img.subarray(y * bg.w, y * bg.w + Math.min(bg.w, W)), y * W);
  const order = fixZOrder(await buildSprites(sc, io, dir, st));
  if ((sc.sprites || []).some((sp) => (sp.draw || []).some((d) => 'picture' in d))) await preloadPicture(io);
  drawSprites(port, order, st);
  return { port, order, st, sc };
}
