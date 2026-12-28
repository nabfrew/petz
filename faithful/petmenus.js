// The page's side of petdialogs.js: the pet menus WinMenu draws itself (ids 3000..3999) and the
// Family Tree window, painted on canvases from the op lists.
// PORT: the colours, the fonts and the window frame are the browser's stand-ins for the Windows 98
// scheme; a menu taller than the page scrolls with the wheel (the original: 12 pixels at its ends).
import { menuItemSize, menuItemOps, TreeView, treeOps, PINK, BLUE, SM_CXMENUCHECK, SM_CYMENUCHECK, SYSTEM_FONT_H } from './petdialogs.js';
import { dibPixels } from './headshot.js';

const css = ([r, g, b]) => `rgb(${r},${g},${b})`;
const COLORS = { menu: '#c0c0c0', highlight: '#000080', pink: css(PINK), blue: css(BLUE) };
const MENU_FONT = '11px "MS Sans Serif",Tahoma,sans-serif';           // DEFAULT_GUI_FONT
const TREE_FONT = `bold ${SYSTEM_FONT_H - 2}px System,"MS Sans Serif",Tahoma,sans-serif`;   // the DC's own font
const FRAME = 4, TITLE = 19, BAR = 16;                 // SM_CXFRAME, SM_CYCAPTION, SM_CXVSCROLL

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// a portrait's canvas (XDib::GetBitmap: headshot.js dibPixels, in the DIB's own palette) or null
export function portraitCanvas(p) {
  const dib = p?.dib ?? null;
  if (dib === null) return null;
  const { w, h, px } = dibPixels(dib);
  const cv = canvasOf(w, h), g = cv.getContext('2d'), im = g.createImageData(w, h);
  for (let i = 0; i < px.length; i++) {
    const c = 40 + 4 * px[i];
    im.data.set([dib[c + 2], dib[c + 1], dib[c], 255], 4 * i);
  }
  g.putImageData(im, 0, 0);
  return cv;
}

// a BMP of assets on a canvas (once), or null; w, h: stretched to; back: an 8-bit one's
// pixels 0xFD in 0xF3's colour (XRemapDibColor(.., 0xFD, 0xF3), XBitmapFromDib with the game's palette:
// COLOR_HIGHLIGHT's slot)
const bmps = new Map();
function bmpCanvas(io, path, w = 0, h = 0, back = false) {
  const key = `${path}|${w}|${h}|${back}`;
  if (!bmps.has(key)) bmps.set(key, loadBmp(io, path, w, h, back).catch(() => null));
  return bmps.get(key);
}
async function loadBmp(io, path, w, h, back) {
  let buf = await io.fetchBuf(path.split('/').map(encodeURIComponent).join('/'));
  if (back) {
    buf = buf.slice(0);
    const dv = new DataView(buf), b = new Uint8Array(buf), pal = 14 + dv.getUint32(14, true);
    if (dv.getUint16(28, true) === 8) b.set([0x80, 0, 0, 0], pal + 4 * 0xFD);   // BGR of COLORS.highlight
  }
  const im = await createImageBitmap(new Blob([buf], { type: 'image/bmp' }));
  const cv = canvasOf(w || im.width, h || im.height), g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;                     // StretchBlt
  g.drawImage(im, 0, 0, cv.width, cv.height);
  return cv;
}

// BitBlt(.., SRCAND)
function blitAnd(g, cv, x, y) {
  const s = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), d = g.getImageData(x, y, cv.width, cv.height);
  for (let i = 0; i < s.data.length; i++) if (i % 4 !== 3) d.data[i] &= s.data[i];
  g.putImageData(d, x, y);
}

// DrawState(DST_BITMAP | DSS_DISABLED): the dark pixels in grey over their white shadow
function blitDisabled(g, cv, x, y) {
  const s = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  for (const [off, c] of [[1, '#fff'], [0, '#808080']]) {
    g.fillStyle = c;
    for (let i = 0; i < cv.width * cv.height; i++) {
      if (s[4 * i] + s[4 * i + 1] + s[4 * i + 2] < 384) g.fillRect(x + off + i % cv.width, y + off + Math.floor(i / cv.width), 1, 1);
    }
  }
}

// PFTrackPopupMenu 0x00477CD0 with items of the ids 3000..3999: the popup on `back` at the screen point
// (x, y); done(id) for a pick. A grey item beeps in the original, and the menu stays
export async function petMenu(io, back, items, x, y, done) {
  const art = await Promise.all(items.map(async (it) => ({
    icon: await bmpCanvas(io, it.bmp, SM_CXMENUCHECK, SM_CYMENUCHECK),
    pic: portraitCanvas(it.portrait) ?? (it.picture ? await bmpCanvas(io, it.picture, 0, 0, true) : null),
  })));
  const mask = await bmpCanvas(io, 'Petz_4/BITMAP/507.bmp');
  const box = document.createElement('div'), cv = canvasOf(1, 1), g = cv.getContext('2d', { willReadFrequently: true });
  box.className = 'pz-petmenu';
  box.style.cssText = 'position:fixed;z-index:101;border:2px outset #fff;background:#c0c0c0;outline:none;overflow:auto;max-height:calc(100vh - 4px);';
  cv.style.display = 'block';
  box.append(cv);
  let sel = -1, width = 0, rects = [];                 // WinMenu +0x40, +0x30 (never narrower again), +0x1C
  g.font = MENU_FONT;
  const textW = items.map((it) => Math.ceil(g.measureText(it.text).width));
  const picSize = (i) => (art[i].pic ? [art[i].pic.width, art[i].pic.height] : null);
  const draw = () => {
    let top = 0;
    rects = items.map((it, i) => {                     // MeasureMenu 0x00477FE0
      const [w, h] = menuItemSize(textW[i], i === sel, picSize(i));
      width = Math.max(width, w);
      top += h;
      return [0, top - h, 0, top];
    });
    for (const r of rects) r[2] = width;
    cv.width = width; cv.height = top;
    g.font = MENU_FONT;
    g.textBaseline = 'middle';
    items.forEach((it, i) => {
      for (const op of menuItemOps(rects[i], it.icon, i === sel, it.disabled, picSize(i))) {
        const [kind, a, b, c, d, e] = op;
        if (kind === 'fill') { g.fillStyle = COLORS[e]; g.fillRect(a, b, c - a, d - b); }
        if (kind === 'picture') g.drawImage(art[i].pic, a, b);
        if (kind === 'icon' && art[i].icon) (c ? blitDisabled : blitAnd)(g, art[i].icon, a, b);
        if (kind === 'text') {
          const y0 = (b + c) / 2 + 1;
          if (d) { g.fillStyle = '#fff'; g.fillText(it.text, a + 1, y0 + 1); }
          g.fillStyle = d ? '#808080' : e ? '#fff' : '#000';
          g.fillText(it.text, a, y0);
        }
        if (kind === 'dither') {
          g.fillStyle = '#000';
          for (let q = b; q < d; q++) for (let p = a + ((q - b) & 1); p < c; p += 2) g.fillRect(p, q, 1, 1);
        }
        if (kind === 'runaway' && mask) {
          const s = mask.getContext('2d').getImageData(0, 0, mask.width, mask.height).data;
          g.fillStyle = '#f00';
          for (let q = 0; q < Math.min(mask.height, d - b); q++) {
            for (let p = 0; p < Math.min(mask.width, c - a); p++) if (s[4 * (q * mask.width + p)] > 127) g.fillRect(a + p, b + q, 1, 1);
          }
        }
      }
    });
    box.style.left = `${Math.max(0, Math.min(x, innerWidth - width - 4))}px`;
    box.style.top = `${Math.max(0, Math.min(y, innerHeight - top - 4))}px`;
  };
  const pick = () => { if (sel >= 0 && !items[sel].disabled) done(items[sel].id); };
  const select = (i) => { if (i !== sel) { sel = i; draw(); } };
  cv.onmousemove = (ev) => {
    const q = ev.clientY - cv.getBoundingClientRect().top;
    select(rects.findIndex((r) => q >= r[1] && q < r[3]));
  };
  cv.onpointerdown = cv.onmousemove;                    // PORT: a finger has not moved there first
  box.onclick = (ev) => { ev.stopPropagation(); pick(); };
  box.tabIndex = -1;
  box.onkeydown = (ev) => {
    if (ev.key === 'ArrowUp') select(sel <= 0 ? items.length - 1 : sel - 1);
    else if (ev.key === 'ArrowDown') select(sel + 1 >= items.length ? 0 : sel + 1);
    else if (ev.key === 'Enter') pick();
    else if (ev.key === 'Escape') done(null);
    else return;
    ev.preventDefault();
  };
  draw();
  back.append(box);
  box.focus();
}

// The Family Tree window (DoFamilyTree 0x00482C80, TreeWndProc 0x00482670) of a request's `tree` on
// `back`: {rect() (the window's), front(), remove()}; onclose: its close box
export async function treeWindow(io, back, tree, onclose) {
  const nobody = await bmpCanvas(io, 'Petz_4/BITMAP/509.bmp');
  const view = new TreeView(tree.gens), rect = [...tree.rect], pics = new Map();
  const el = (style, parent, text = '') => {
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;box-sizing:border-box;user-select:none;${style}`;
    d.textContent = text;
    parent?.append(d);
    return d;
  };
  const win = el('position:fixed;z-index:102;background:#c0c0c0;border:2px outset #fff;', back);
  win.className = 'pz-tree';
  const title = el(`left:2px;right:2px;top:2px;height:${TITLE - 1}px;background:#000080;color:#fff;font:bold 12px "MS Sans Serif",Tahoma,sans-serif;padding:1px 4px;`, win, 'Family Tree');
  const close = el('right:2px;top:2px;width:16px;height:14px;background:#c0c0c0;color:#000;border:1px outset #fff;font:bold 10px/11px sans-serif;text-align:center;', title, '×');
  const cv = canvasOf(1, 1), g = cv.getContext('2d');
  cv.style.cssText = `position:absolute;left:${FRAME - 2}px;top:${FRAME - 2 + TITLE}px;`;
  win.append(cv);
  const grip = el('right:-2px;bottom:-2px;width:14px;height:14px;cursor:nwse-resize;', win);
  const paint = () => {
    [cv.width, cv.height] = view.page;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.font = TREE_FONT;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const op of treeOps(view, tree.root)) {
      const [kind, x, y] = op;
      if (kind === 'picture') {
        if (op[3] >= 0 && !pics.has(op[3])) pics.set(op[3], portraitCanvas(op.portrait));
        const p = op[3] >= 0 ? pics.get(op[3]) : nobody;
        if (p) g.drawImage(p, x, y);
      } else if (kind === 'box') {
        g.lineWidth = 2;
        g.strokeStyle = COLORS[op[3]];
        g.strokeRect(x, y, 118, 90);
      } else if (kind === 'text') {
        g.fillStyle = '#000';
        op[3].split('\n').forEach((s, i) => g.fillText(s, x, y + i * SYSTEM_FONT_H));
      } else {
        g.lineWidth = 3;
        g.strokeStyle = '#000';
        g.beginPath();
        g.moveTo(x, y);
        for (let i = 3; i < op.length; i += 2) g.lineTo(op[i], op[i + 1]);
        g.stroke();
      }
    }
    bars.forEach((b) => b.show());
  };
  // a scroll bar: 0 horizontal, 1 vertical
  const bars = [0, 1].map((axis) => {
    const box = el('background:#e0e0e0;', win), btn = 'background:#c0c0c0;border:1px outset #fff;font:9px/14px sans-serif;text-align:center;';
    const a = el(btn, box, axis ? '▲' : '◀'), z = el(btn, box, axis ? '▼' : '▶'), thumb = el(btn, box);
    const go = (code, pos) => { view.scroll(axis, code, pos); paint(); };
    let len = 0, tl = 0;
    const show = () => {
      const [on, pos] = view.bar(axis), n = view.page[axis];
      box.style.display = on ? '' : 'none';
      if (!on) return;
      const L = FRAME - 2, T = FRAME - 2 + TITLE, [w, h] = view.page;
      box.style.cssText += axis ? `left:${L + w}px;top:${T}px;width:${BAR}px;height:${h}px;` : `left:${L}px;top:${T + h}px;width:${w}px;height:${BAR}px;`;
      len = Math.max(0, n - 2 * BAR);
      tl = Math.min(len, Math.max(8, Math.trunc(len * n / view.total[axis])));
      const at = BAR + Math.round((len - tl) * pos / Math.max(1, view.total[axis] - n)), put = (e, o, s) => {
        e.style.cssText += axis ? `left:0;top:${o}px;width:${BAR}px;height:${s}px;` : `left:${o}px;top:0;width:${s}px;height:${BAR}px;`;
      };
      put(a, 0, BAR); put(z, n - BAR, BAR); put(thumb, Math.min(at, n - BAR - tl), tl);
    };
    a.onclick = () => go(0);
    z.onclick = () => go(1);
    box.onclick = (ev) => {
      if (ev.target !== box) return;
      const t = thumb.getBoundingClientRect();
      go((axis ? ev.clientY < t.top : ev.clientX < t.left) ? 2 : 3);
    };
    thumb.onpointerdown = (ev) => {
      const from = axis ? ev.clientY : ev.clientX, p0 = view.bar(axis)[1];
      drag(ev, (m) => go(5, Math.max(0, Math.round(p0 + ((axis ? m.clientY : m.clientX) - from) * (view.total[axis] - view.page[axis]) / Math.max(1, len - tl)))));
    };
    return { box, show };
  });
  function drag(ev, move) {
    ev.preventDefault();
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
  // WM_SIZE: with both bars first, again when one is not needed
  const place = (sized) => {
    win.style.left = `${rect[0]}px`; win.style.top = `${rect[1]}px`;
    win.style.width = `${rect[2] - rect[0]}px`; win.style.height = `${rect[3] - rect[1]}px`;
    if (!sized) return;
    const w = Math.max(1, rect[2] - rect[0] - 2 * FRAME), h = Math.max(1, rect[3] - rect[1] - 2 * FRAME - TITLE);
    let on = [true, true];
    for (let i = 0; i < 3; i++) {
      view.size(Math.max(1, w - (on[1] ? BAR : 0)), Math.max(1, h - (on[0] ? BAR : 0)));
      const now = [view.bar(0)[0], view.bar(1)[0]];
      if (now[0] === on[0] && now[1] === on[1]) break;
      on = now;
    }
    paint();
  };
  title.onpointerdown = (ev) => {
    if (ev.target === close) return;
    const [x, y] = [ev.clientX, ev.clientY], r = [...rect];
    drag(ev, (m) => { const dx = m.clientX - x, dy = Math.max(m.clientY - y, -r[1]); rect.splice(0, 4, r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy); place(false); });
  };
  grip.onpointerdown = (ev) => {
    const [x, y] = [ev.clientX, ev.clientY], r = [...rect];
    drag(ev, (m) => { rect[2] = Math.max(r[0] + 112, r[2] + m.clientX - x); rect[3] = Math.max(r[1] + 80, r[3] + m.clientY - y); place(true); });
  };
  close.onclick = onclose;
  place(true);
  return { rect: () => [...rect], front: () => back.append(win), remove: () => win.remove(), view };
}
