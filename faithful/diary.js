// The Travel Diary (Petz menu, WM_COMMAND 20034): DIALOG 191 and "<exe>\Travel Diary.dat".
import { parseMenu, findItem, uiItems } from './shellmenu.js';

export const DIARY_FILE = 'Travel Diary.dat';
export const MENU_POPUP = 20081;
export const CHANGE = 20082, INSERT = 20083, DELETE = 20084, INSERT_PAIR = 20085, DELETE_PAIR = 20086, ADD_PAIR = 20087;
export const IDOK = 1, IDCANCEL = 2, IDHELP = 9, PREV = 10000, NEXT = 10001;
const ASK_SAVE = 7175, ASK_CAPTION = 5560;         // (the exe has no 5560: no title [ORIG-BUG OB-624])
export const PAGE_OF = 7008;
const MAX_PAIRS = 100000;
const MAX_TEXT = 0x7FFF - 1;
export const NO_PICTURE = 514, NOT_FOUND = 513;
export const ITEM_W = 225, ITEM_H = 195;

// code page 1252's 0x80..0x9F; the five bytes without a character stay control characters
const HIGH = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';
const CP1252 = Array.from({ length: 256 }, (_, i) => (i >= 0x80 && i < 0xA0 ? HIGH[i - 0x80] : String.fromCharCode(i)));
const BYTE = new Map(CP1252.map((c, i) => [c, i]));
export const toText = (b) => Array.from(b, (c) => CP1252[c]).join('');
export const toBytes = (s) => Uint8Array.from([...s], (c) => BYTE.get(c) ?? 0x3F);

// ----------------------------------------------------------------------------- the file
export const newPage = (picture = '', comment = '') => ({ picture, comment, f20: 0, f21: 0 });
const newDiary = (pairs, pages) => ({ pairs, cur: 0, dirty: 0, pages });
export const emptyDiary = () => newDiary(1, [newPage(), newPage()]);

// (no pairs: the original reads NULL [ORIG-BUG OB-620])
export function parseDiary(data) {
  if (!data || data.length < 4) return emptyDiary();
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), n = v.getInt32(0, true);
  if (n < 1 || n > MAX_PAIRS) return emptyDiary();
  let at = 4;
  const string = () => {
    if (at + 4 > data.length) { at = data.length; return ''; }
    const k = v.getInt32(at, true);
    at += 4;
    if (k <= 0) return '';
    const s = data.subarray(at, at + k), z = s.indexOf(0);
    at += k;
    return toText(z < 0 ? s : s.subarray(0, z));
  };
  const pages = [];
  for (let i = 0; i < 2 * n; i++) { const pic = string(); pages.push(newPage(pic, string())); }
  return newDiary(n, pages);
}

export function diaryBytes(d) {
  const parts = [];
  let size = 4;
  for (let k = 0; k < 2 * d.pairs; k++) {
    const p = d.pages[k] ?? newPage();
    for (const s of [p.picture, p.comment]) { const b = toBytes(s); parts.push(b); size += 4 + b.length; }
  }
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  v.setInt32(0, d.pairs, true);
  let at = 4;
  for (const b of parts) { v.setInt32(at, b.length, true); out.set(b, at + 4); at += 4 + b.length; }
  return out;
}

// ----------------------------------------------------------------------------- the dialog
export class DiaryDlg {
  constructor(diary) { this.d = diary; this.left = null; this.right = null; this.leftPicked = false; }

  init() {
    const d = this.d, k = 2 * d.cur;
    this.left = d.pages[k];
    if (k + 1 >= d.pages.length) d.pages.push(newPage());     // only DELETE_PAIR gets here (the original reads NULL+4)
    this.right = d.pages[k + 1];
  }

  view() {
    const d = this.d;
    return { page: [2 * d.cur + 1, 2 * d.cur + 2, 2 * d.pairs], texts: [this.left.comment, this.right.comment],
      pictures: [this.left.picture, this.right.picture], prev: d.cur > 0, next: d.cur + 1 < d.pairs };
  }

  commit(texts, dirty = false) {
    [this.left, this.right].forEach((p, i) => {
      if (!p.f21) return;
      p.comment = texts[i].slice(0, MAX_TEXT);
      if (dirty) this.d.dirty = 1;
    });
  }

  turn(texts, step) {
    this.commit(texts, true);
    if (this.left.f20 || this.right.f20) this.d.dirty = 1;
    this.d.cur += step;
    if (step > 0 && this.d.pages.length < 2 * this.d.cur + 2) this.d.pages.push(newPage());
  }

  recount() { this.d.pairs = Math.trunc((this.d.pages.length - 1) / 2) + 1; }

  insertPage(texts) {
    const d = this.d;
    this.commit(texts);
    d.pages.splice(2 * d.cur + (this.leftPicked ? 0 : 1), 0, newPage());
    this.recount();
  }

  deletePage(texts) {
    const d = this.d, k = 2 * d.cur + (this.leftPicked ? 0 : 1);
    this.commit(texts);
    if (k + 1 >= d.pages.length) d.pages[k].comment = d.pages[k].picture = '';
    else {
      d.pages.splice(k, 1);
      if (this.leftPicked && k + 1 >= d.pages.length) d.pages.push(newPage());
    }
    this.recount();
  }

  insertPair(texts) {
    this.commit(texts);
    this.d.pages.splice(2 * this.d.cur, 0, newPage(), newPage());
    this.d.pairs += 1;
  }

  // (the first of two pairs, three pages in all: the original reads NULL [ORIG-BUG OB-621])
  deletePair() {
    const d = this.d;
    if (d.pairs === 1) {
      for (const p of [this.left, this.right]) p.comment = p.picture = '';
      return;
    }
    if (d.cur && d.cur + 1 === d.pairs) {
      d.pages.length = 2 * d.cur;
      d.cur -= 1;
    } else d.pages.splice(2 * d.cur, 2);
    d.pairs -= 1;
  }

  // 3 pages when their number is even, 2 when it is odd: the wrong way round [ORIG-BUG OB-622]
  addPair(texts) {
    const d = this.d;
    this.commit(texts);
    for (let n = (d.pages.length - 1) & 1 | 2; n > 0; n--) d.pages.push(newPage());
    d.pairs += 1;
  }

  command(cid, texts) {
    if (cid === PREV) this.turn(texts, -1);
    else if (cid === NEXT) this.turn(texts, 1);
    else {
      if (cid === INSERT) this.insertPage(texts);
      else if (cid === DELETE) this.deletePage(texts);
      else if (cid === INSERT_PAIR) this.insertPair(texts);
      else if (cid === DELETE_PAIR) this.deletePair();
      else if (cid === ADD_PAIR) this.addPair(texts);
      else return false;
      this.d.dirty = 1;
    }
    this.init();
    return true;
  }
}

// bin: MENU 20081
export function popupMenu(bin, onPicture) {
  const items = parseMenu(bin)[0].sub;
  if (onPicture) for (const i of [CHANGE, INSERT, DELETE]) findItem(items, i).flags &= ~3;
  return uiItems(items);
}

// ----------------------------------------------------------------------------- the session
// DoTravelDiary 0x00485910, a generator.  Opened again in the same run it shows the diary of the first opening, but OK
// writes the one just read [ORIG-BUG OB-623]
export function* doTravelDiary(ob) {
  if (ob.shl.f4D8) return;
  ob.shl.f4D8 += 1;
  const self = parseDiary(ob.diaryFile);
  ob.diaryDlg ??= new DiaryDlg(self);
  const dlg = ob.diaryDlg;
  ob.dlg.f34 += 1;
  ob.diarySeq += 1;
  dlg.init();
  let init = true, save = false;
  for (;;) {
    const ans = (yield { kind: 'dialog', id: 191, seq: ob.diarySeq, init, ...dlg.view(),
      menus: [popupMenu(ob.diaryMenu, false), popupMenu(ob.diaryMenu, true)], asks: !!dlg.d.dirty }) ?? { id: IDCANCEL };
    const cid = ans.id, texts = ans.texts ?? ['', ''];
    [dlg.left, dlg.right].forEach((p, i) => { if (ans.changed?.[i]) p.f21 = 1; });
    if ('left' in ans) dlg.leftPicked = !!ans.left;
    init = false;
    if (cid === IDOK) { dlg.commit(texts); save = true; break; }
    if (cid === IDCANCEL) {
      if (dlg.d.dirty) {
        const text = (sid) => ob.petzString(sid).replace(/\\r/g, '\r');
        const r = yield { kind: 'message', caption: text(ASK_CAPTION), text: text(ASK_SAVE).replace(/\\n/g, '\n'), yesno: true, over: 191 };
        if (r?.id === 6) { dlg.commit(texts); save = true; }
      }
      break;
    }
    if (cid === IDHELP) ob.event(null, 'unported', 'DoHelpThing', 0);
    else if (cid === CHANGE) yield* pickPicture(ob, dlg.leftPicked ? dlg.left : dlg.right);
    else init = dlg.command(cid, texts);
  }
  if (save) {
    ob.diaryFile = diaryBytes(self);
    ob.event(null, 'diarySaved', DIARY_FILE, ob.diaryFile.length);
  }
  ob.shl.f4D8 -= 1;
}

function* pickPicture(ob, page) {
  ob.dlg.f34 += 1;
  const path = yield { kind: 'openfile', title: 'Select a Picture', filter: 'Picture files (*.BMP)', file: page.picture, photos: true };
  if (path) { page.picture = path; page.f20 = 1; }
}

export function pictureFile(ob, path) {
  const cut = path.lastIndexOf('\\'), folder = path.slice(0, Math.max(cut, 0)).toLowerCase(), name = path.slice(cut + 1);
  return (folder === 'petzpix' || folder.endsWith('\\petzpix') ? ob.storePix : ob.pictures).get(name) ?? null;
}

// ----------------------------------------------------------------------------- the pictures
// -> {w, h, px: Uint32Array of 0xBBGGRR, top row first}, 'none' (BITMAP 513 is shown) or null (nothing is painted)
export function readDib(data) {
  if (!data || data.length < 14) return 'none';
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), bm = data[0] === 0x42 && data[1] === 0x4D;
  const base = bm ? 14 : 0, bits = bm ? v.getUint32(10, true) : 0;
  if (data.length < base + 40) return 'none';
  const size = v.getUint32(base, true);
  let w, h, bpp, comp = 0, used = 0;
  if (size === 12) [w, h, bpp] = [4, 6, 10].map((o) => v.getUint16(base + o, true));
  else if (size === 40) {
    w = v.getInt32(base + 4, true); h = v.getInt32(base + 8, true); bpp = v.getUint16(base + 14, true);
    comp = v.getUint32(base + 16, true); used = v.getUint32(base + 32, true);
  } else return 'none';
  const ent = size === 12 ? 3 : 4, n = used || ({ 1: 2, 4: 16, 8: 256 }[bpp] ?? 0), at = bits || base + size + n * ent;
  const top = h < 0;
  h = Math.abs(h);
  if (w <= 0 || h === 0 || comp || ![1, 4, 8, 16, 24, 32].includes(bpp) || w > 0x7FFF || h > 0x7FFF) return null;
  const rgb = (o) => (o + 3 <= data.length ? data[o] << 16 | data[o + 1] << 8 | data[o + 2] : 0);   // B, G, R in the file
  const pal = Array.from({ length: bpp <= 8 ? 1 << bpp : 0 }, (_, i) => (i < n ? rgb(base + size + i * ent) : 0));
  const stride = (w * bpp + 31 >>> 5) * 4, px = new Uint32Array(w * h), byte = (o) => data[o] ?? 0;
  for (let y = 0; y < h; y++) {
    const o = at + (top ? y : h - 1 - y) * stride;
    for (let x = 0; x < w; x++) {
      let c;
      if (bpp === 8) c = pal[byte(o + x)];
      else if (bpp === 4) c = pal[byte(o + (x >> 1)) >> (x & 1 ? 0 : 4) & 15];
      else if (bpp === 1) c = pal[byte(o + (x >> 3)) >> 7 - (x & 7) & 1];
      else if (bpp === 16) {
        const q = byte(o + 2 * x) | byte(o + 2 * x + 1) << 8, f = (s) => (q >> s & 31) << 3 | (q >> s & 31) >> 2;
        c = f(0) << 16 | f(5) << 8 | f(10);
      } else { const p = o + (bpp >> 3) * x; c = byte(p) << 16 | byte(p + 1) << 8 | byte(p + 2); }
      px[y * w + x] = c;
    }
  }
  return { w, h, px };
}

// -> [dst, src]: [left, top, width, height] in the item and in the picture
export function picturePlan(w, h, iw = ITEM_W, ih = ITEM_H) {
  const T = Math.trunc, rw = iw - 4, rh = ih - 4, cw = Math.min(w, rw), ch = Math.min(h, rh);
  if (w <= iw && h <= ih) {
    return [[2 + T(Math.max(rw - w, 0) / 2), 2 + T(Math.max(rh - h, 0) / 2), cw, ch],
      [T(Math.max(w - rw, 0) / 2), T(Math.max(h - rh, 0) / 2), cw, ch]];
  }
  if (T(rw * 1000 / w) < T(rh * 1000 / h)) {
    const t = T((T(rw * h / w) - rh + 1) / 2);
    return [[2, 2 - t, rw, rh + 2 * t], [0, 0, w, h]];
  }
  const t = T((T(w * rh / h) - rw + 1) / 2);
  return [[2 - t, 2, rw + 2 * t, rh], [0, 0, w, h]];
}

function stretchGroups(n, m) {
  const out = [];
  for (let d = 0, start = 0; d < m; d++) {
    const end = Math.floor((2 * d + 1) * n / (2 * m));
    out.push([Math.min(start, end), end]);
    start = end + 1;
  }
  return out;
}

// StretchBlt's default mode, BLACKONWHITE: what falls together is ANDed -> iw x ih RGBA pixels (alpha 0: not painted)
export function drawPicture(dib, iw = ITEM_W, ih = ITEM_H) {
  const img = new Uint32Array(iw * ih);
  if (!dib) return img;
  const { w, h, px } = dib, [dst, src] = picturePlan(w, h, iw, ih), same = dst[2] === src[2] && dst[3] === src[3];
  const cols = same ? null : stretchGroups(w, dst[2]), rows = same ? null : stretchGroups(h, dst[3]);
  for (let y = 0; y < dst[3]; y++) {
    for (let x = 0; x < dst[2]; x++) {
      let c = 0xFFFFFF;
      if (same) c = px[(src[1] + y) * w + src[0] + x];
      else for (let b = rows[y][0]; b <= rows[y][1]; b++) for (let a = cols[x][0]; a <= cols[x][1]; a++) c &= px[b * w + a];
      img[(dst[1] + y) * iw + dst[0] + x] = c | 0xFF000000;
    }
  }
  return img;
}
