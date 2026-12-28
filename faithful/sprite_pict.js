// Sprite_Pict, the exe's picture class: the parts the toy and scene code share.  Users: toybeh/Yellow_Picture_Frame.js, the Wild West's
// wanted poster (scenebeh/Wild_West.js, drawn by scene.js spriteItems' `picture` item).
import { cdiv } from './toyphys.js';
import { loadGamePalette, buildITable, loadTextureBmp } from './render.js';
import { setDirty } from './xstage.js';

export const BG = 0x28, BORDER = 0x60, INSET = 6;
let picture = null;           // \Art\AutoBuild\Picture.bmp -> Filmstrip_LoadBMP8 0x00442640
let pal = null, itable = null;
const canvases = new Map();
const physicalKey = (t) => `${t.vars.name ?? t.toy} ${t.sid ?? -1}'s Physical`;   // 0x005A9B00 (Sprite_Cloc 0x005A5778)
export const pictKey = (t) => `${t.vars.name ?? t.toy} ${t.sid ?? -1}'s PictFile`;       // 0x005A9B14
const ERR_DEPTH = 0x3F, ERR_COMPRESSED = 0x40, ERR_OPEN = 0x41, CAPTION = 0x15AD, PROLOGUE = 0x1589;

// The default picture: PICTURE.bmp of Petz 4 Rez.dll, remapped ({w, h, img} top-down).
export async function preloadPicture(io) {
  if (picture) return;
  pal = loadGamePalette(await io.fetchJson('palette.json'));
  itable = buildITable(pal);
  picture = loadTextureBmp(await io.fetchBuf('Petz_4_Rez/BMP/PICTURE.bmp'), pal, itable);
}
export const defaultPicture = () => picture;

// Filmstrip::GetScaledRect 0x004435D0
export function getScaledRect(r, bw, bh) {
  const W = r[2] - r[0], H = r[3] - r[1];
  if (H * bw > W * bh) {
    const nh = cdiv(W * bh, bw), t = cdiv(r[3] + r[1], 2) - cdiv(nh, 2);
    return [r[0], t, r[2], t + nh];
  }
  const nw = cdiv(H * bw, bh), l = cdiv(r[2] + r[0], 2) - cdiv(nw, 2);
  return [l, r[1], l + nw, r[3]];
}

// Filmstrip::DrawFilmstripImageScaled 0x00440BA0, the 8-bit opaque path: both bitmaps bottom-up.
export function drawScaled(img, w, pic, r) {
  const { img: rows, w: bw, h: bh } = pic;
  const s = getScaledRect(r, bw, bh), dw = s[2] - s[0], dh = s[3] - s[1];
  if (dw <= 0 || dh <= 0) return;
  for (let j = 0; j < dh; j++) {
    const src = (bh - 1 - Math.floor((j * bh) / dh)) * bw, o = (s[3] - 1 - j) * w + s[0];
    for (let k = 0; k < dw; k++) img[o + k] = rows[src + Math.floor((k * bw) / dw)];
  }
}

// CreateScaled 0x0057CE30 + DrawPictureTo 0x0057CC00 into a w x h canvas.
export function drawPictureTo(pic, w, h) {
  const { img: rows, w: pw, h: ph } = pic;
  const dx = cdiv(w, 2) - cdiv(pw, 2), dy = cdiv(h, 2) - cdiv(ph, 2);
  let pr = [dx, dy, pw + dx, ph + dy];
  const fits = pr[0] >= 0 && pr[0] <= w && pr[1] >= 0 && pr[1] <= h && pr[2] >= 0 && pr[2] <= w && pr[3] >= 0 && pr[3] <= h;
  let inset = null;
  if (!fits) {
    inset = [INSET, INSET, w - INSET, h - INSET];
    pr = getScaledRect(inset, pw, ph);
  }
  const img = new Uint8Array(w * h);
  const fill = (r, c) => {
    for (let y = Math.max(r[1], 0); y < Math.min(r[3], h); y++)
      for (let x = Math.max(r[0], 0); x < Math.min(r[2], w); x++) img[y * w + x] = c;
  };
  fill([0, 0, w, h], BG);
  const b = [pr[0] - 3, pr[1] - 3, pr[2] + 3, pr[3] + 3];
  if (b[0] < w && b[1] < h && b[2] > 0 && b[3] > 0) fill([Math.max(b[0], 0), Math.max(b[1], 0), Math.min(b[2], w), Math.min(b[3], h)], BORDER);
  if (inset) drawScaled(img, w, pic, inset);
  else {
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const X = pr[0] + x, Y = pr[1] + y;
        if (X >= 0 && X < w && Y >= 0 && Y < h) img[Y * w + X] = rows[y * pw + x];
      }
    }
  }
  return { w, h, img };
}

// The user's BMP file: {w, h, img} or LoadPicture's error
export function parsePicture(data) {
  if (!data || data.length < 0x36 || data[0] !== 0x42 || data[1] !== 0x4D) return ERR_OPEN;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (v.getUint32(30, true) !== 0) return ERR_COMPRESSED;
  if (v.getUint16(26, true) !== 1 || v.getUint16(28, true) !== 8) return ERR_DEPTH;
  const size = Math.max(14 + 0x28 + 1024, v.getUint32(10, true) + ((v.getInt32(18, true) + 3) & ~3) * Math.abs(v.getInt32(22, true)));
  const d = new Uint8Array(Math.max(size, data.length));      // PORT: a file cut short reads zeros
  d.set(data);
  new DataView(d.buffer).setUint32(14, 0x28, true);           // the loader's colour table is at +0x28 whatever biSize says
  return loadTextureBmp(d.buffer, pal, itable);
}

// LoadPicture 0x0057C9A0 before its tail -> 0 or the error.
// ob.pictures: Map(name -> the BMP's bytes), the user's disk
export function loadPicture(ob, t, name) {
  const v = t.vars;
  v.pict ??= null;                    // +0x3D84 (null: the default picture)
  v.pictName ??= '';                  // +0x3C80
  if (!name) return 0;
  const pic = parsePicture(ob.pictures.get(name));
  if (typeof pic === 'number') return pic;
  v.pict = pic;
  v.pictName = name;
  setDirty(t);
  return 0;
}

export function loadPhysical(ob, t) {
  if (ob) t.vars.physical = !!ob.reg.get(physicalKey(t), t.vars.physical ? 1 : 0);
}
export function loadPictFile(ob, t) { loadPicture(ob, t, ob ? ob.reg.get(pictKey(t), '') : ''); }

// ~Sprite_Pict 0x0057C340 (pict false: ~Sprite_Cloc 0x00572BF0): saved at shutdown, deleted in play.
// An empty picture name is saved too: '/0' for '\0' in the test.  [ORIG-BUG OB-212]
export function saveValues(ob, t, pict = true) {
  const v = t.vars;
  if (!(ob.shl.f2C && ob.shl.f30) || !(v.saveable ?? true) || v.f39AC_200) return;
  if (ob.shl.f2D) {
    ob.reg.set(physicalKey(t), v.physical ? 1 : 0);
    if (pict) ob.reg.set(pictKey(t), v.pictName);
  } else {
    ob.reg.delete(physicalKey(t));
    if (pict) ob.reg.delete(pictKey(t));
  }
}

// DoLoadPictureDialog 0x00486180, a generator: the answer is the
// name under which the page has put the file into ob.pictures, or null.  ownerRun: caseshelf.js's
export function* loadPictureDialog(ob, t, ownerRun) {
  if (ob.shl.f4D8 !== 0) return;
  ob.shl.f4D8 = 1;
  ob.dlg.f34 += 1;
  const name = yield { kind: 'openfile', title: 'Select a Picture', filter: 'Picture files (*.BMP)', file: t.vars.pictName ?? '' };
  ob.shl.f4D8 -= 1;
  if (!name) return;
  const err = loadPicture(ob, t, name);
  if (err) yield* ob.warnErrMessageBox(err, CAPTION, PROLOGUE, [name]);
  const run = ownerRun(ob, t) ?? ob.run;
  run.beh[t.id]?.pictureLoaded(run, t);
}

// One scaled copy of the default picture per size (CreateScaled is a pure function of both), the
// last one of another picture.
let last = null;
export function canvasOf(w, h, pic = null) {
  if (pic) {
    if (!last || last.pic !== pic || last.c.w !== w || last.c.h !== h) last = { pic, c: drawPictureTo(pic, w, h) };
    return last.c;
  }
  const k = `${w}x${h}`;
  if (!canvases.has(k)) canvases.set(k, drawPictureTo(picture, w, h));
  return canvases.get(k);
}

// The FixRects picture rect: bounds(cur + k) moved like the frame (Sprite_Pict 0x0057C8C0: k = 9,
// the wanted poster's 0x10002D50: k = 1).
export function pictureRect(strip, cur, rect, k) {
  const b = strip.bounds(cur), f = strip.bounds(cur + k), dx = rect[0] - b[0], dy = rect[1] - b[1];
  return [f[0] + dx, f[1] + dy, f[2] + dx, f[3] + dy];
}

// The scaled picture Filmstrip +0x3EB0 as a draw item: opaque (DrawFilmstripImage transparent -1).
export class Canvas {
  constructor(c) { this.c = c; }
  draw(port, i, left, top) {
    const { w, h, img } = this.c;
    for (let y = 0; y < h; y++) {
      const py = top + y;
      if (py < 0 || py >= port.H) continue;
      for (let x = 0; x < w; x++) {
        const px = left + x;
        if (px >= 0 && px < port.W) port.img[py * port.W + px] = img[y * w + x];
      }
    }
  }
}

// Sprite_Pict::Draw 0x0057CEC0's second image: the canvas centred on the picture rect.
export function drawItem(face, canvas) {
  const x = cdiv(face[0] + face[2], 2) - cdiv(canvas.w, 2), y = cdiv(face[1] + face[3], 2) - cdiv(canvas.h, 2);
  return [new Canvas(canvas), 0, x, y];
}

// Sprite_Pict::DrawAwayFrameTo 0x0057CFF0 (vslot 0x2D8), after ToySprite's: the picture scaled into
// 33 x 25 pixels of colour 0x28, centred on the draw rect.
const aways = new WeakMap();
export function awayItem(rect, pic = null) {
  const src = pic ?? picture;
  let away = aways.get(src);
  if (!away) {
    const img = new Uint8Array(0x21 * 0x19).fill(BG);
    drawScaled(img, 0x21, src, [0, 0, 0x21, 0x19]);
    away = new Canvas({ w: 0x21, h: 0x19, img });
    aways.set(src, away);
  }
  return [away, 0, cdiv(rect[2] + rect[0], 2) - cdiv(0x21, 2), cdiv(rect[3] + rect[1], 2) - cdiv(0x19, 2)];
}
