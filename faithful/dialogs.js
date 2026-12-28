// The shell's modal dialogs, menus and message boxes as HTML, for the UI requests oberon.js's
// tasks yield ({kind: 'dialog' | 'message' | 'menu', ...}).  The dialogs are built
// from Petz 4.exe's DIALOG templates (data/Petz_4/DIALOG/<id>.bin, parsed) and filled as their DlgProcs fill them, so no dialog text lives in the repo.
// PORT: the layout is the template's in dialog units at MS Sans Serif 8's base units (1.5 x 1.625
// px per unit); the pledge's fancy font (g_AdoptFonts, the centring pad) is not drawn.

import { GENERAL_CHECKS } from './shellmenu.js';
import { WORK_AREA_H } from './gotomenu.js';
import * as TDY from './diary.js';
import { portraitCanvas, petMenu, treeWindow } from './petmenus.js';

const CLASSES = { 0x80: 'button', 0x81: 'edit', 0x82: 'static', 0x83: 'listbox', 0x84: 'scrollbar', 0x85: 'combobox' };

// DLGTEMPLATE / DLGTEMPLATEEX -> {ex, style, x, y, cx, cy, menu, cls, title, font, items: [{id, style,
// x, y, cx, cy, cls, text}]}
export function parseDialog(buf) {
  const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset ?? 0, buf.byteLength);
  const u16 = (o) => dv.getUint16(o, true), i16 = (o) => dv.getInt16(o, true), u32 = (o) => dv.getUint32(o, true);
  const wstr = (o) => { let s = ''; for (;;) { const w = u16(o); o += 2; if (!w) return [s, o]; s += String.fromCharCode(w); } };
  const szOrOrd = (o) => { const w = u16(o); if (w === 0) return ['', o + 2]; if (w === 0xFFFF) return [u16(o + 2), o + 4]; return wstr(o); };
  const ex = u16(0) === 1 && u16(2) === 0xFFFF;
  let o, style, n, x, y, cx, cy;
  if (ex) { style = u32(12); n = u16(16); x = i16(18); y = i16(20); cx = i16(22); cy = i16(24); o = 26; }
  else { style = u32(0); n = u16(8); x = i16(10); y = i16(12); cx = i16(14); cy = i16(16); o = 18; }
  let menu, cls, title, font = null;
  [menu, o] = szOrOrd(o);
  [cls, o] = szOrOrd(o);
  [title, o] = wstr(o);
  if (style & 0x40) {
    let pt, weight = 400, italic = 0, face;
    if (ex) { pt = u16(o); weight = u16(o + 2); italic = dv.getUint8(o + 4); o += 6; } else { pt = u16(o); o += 2; }
    [face, o] = wstr(o);
    font = [pt, weight, italic, face];
  }
  const items = [];
  for (let k = 0; k < n; k++) {
    o = (o + 3) & ~3;
    let st, ix, iy, icx, icy, iid;
    if (ex) { st = u32(o + 8); ix = i16(o + 12); iy = i16(o + 14); icx = i16(o + 16); icy = i16(o + 18); iid = u32(o + 20); o += 24; }
    else { st = u32(o); ix = i16(o + 8); iy = i16(o + 10); icx = i16(o + 12); icy = i16(o + 14); iid = u16(o + 16); o += 18; }
    let icls, text;
    [icls, o] = szOrOrd(o);
    [text, o] = szOrOrd(o);
    o += 2 + u16(o);
    if (typeof icls === 'number') icls = CLASSES[icls] ?? icls;
    items.push({ id: iid === 0xFFFF || iid === 0xFFFFFFFF ? -1 : iid, style: st, x: ix, y: iy, cx: icx, cy: icy,
      cls: typeof icls === 'string' ? icls.toLowerCase() : icls, text });
  }
  return { ex, style, x, y, cx, cy, menu, cls, title, font, items };
}

// sprintf's %s / %d over a template (the DlgProcs' sprintf calls)
export function sprintf(fmt, ...args) {
  let k = 0;
  return fmt.replace(/%[sd]/g, () => String(args[k++] ?? ''));
}

// CareAlertDlgProc 0x0047E630 WM_INITDIALOG with AdjustHaveYouHuggedDialog 0x0047E4A0: how many of
// `count` pets are shown (rows of three; 9, fewer on a low work area) and what follows from it:
// {shown, more: STRING 7117 instead of 1160's own text, hidden: [ids], dy: dialog units the text and
// the buttons (moved) go up and the window gets lower by}. largeFonts: g_AdoptFonts+9 (the GUI
// font's height over 12 pixels; PORT: false)
export function careAlertLayout(count, workH, largeFonts = false) {
  let limit = 9;
  if (workH < 0x2EE) {
    if (largeFonts) limit = 6;
    if (workH < 0x244) limit -= 3;
  }
  const shown = Math.min(count, limit), more = count > limit;
  const hidden = more ? [1161, 1166] : [1162, 1163, 1167];
  const dy = Math.trunc((9 - shown) / 3) * 0x43;
  if (dy) for (let k = shown; k < 9; k++) hidden.push(1140 + k, 1150 + k);
  return { shown, more, hidden, dy, moved: [1163, 1, 2, 1166, 1167, 1161, 1162, 1164, 1165] };
}

const SUFFIX = (d) => (d === 1 || d === 21 || d === 31 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];                     // the table at 0x00622A96

// PaintBitmapToDlgItem 0x004899C0 without a stretch: `el` (a canvas or an image of w x h) centred in
// an item of cw x ch less 2 pixels on each side, its middle when it is larger. -> the clipping element
function paintInItem(el, w, h, cw, ch) {
  const iw = cw - 4, ih = ch - 4;
  const clip = document.createElement('div');
  clip.style.cssText = `position:absolute;left:2px;top:2px;width:${iw}px;height:${ih}px;overflow:hidden;`;
  el.style.cssText = `position:absolute;left:${Math.trunc((iw - w) / 2)}px;top:${Math.trunc((ih - h) / 2)}px;`
    + `width:${w}px;height:${h}px;max-width:none;`;
  clip.append(el);
  return clip;
}

const DU_X = 1.5, DU_Y = 1.625;
// the edit subclass NameEditSubclassProc 0x0047DE50: these WM_CHARs beep and are dropped
const BAD_CHARS = '\\/:*?<>|"&';

// (a download may still be reading its own)
const dropUrls = (urls) => setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 10000);

export class Dialogs {
  constructor(io, root, strings) {
    this.io = io;
    this.root = root;                          // an element the modal layer goes into
    this.strings = strings;                    // GetPetzString (oberon.js ob.petzString)
    this.cache = new Map();
    this.workH = WORK_AREA_H;                   // the work area's height (shl+0x2A8 - +0x2A0)
    this.palette = null;                       // [r, g, b] x 256: the owner-drawn colour swatches
    this.profile = null;                       // DIALOG 183 while it is up (profileDialog)
    this.diary = null;                         // DIALOG 191 while it is up (diaryDialog)
  }

  // module: the resource DLL ('Petz_4' = Petz 4.exe, 'Intro_Retail' = Intro Retail.dll)
  async template(id, module = 'Petz_4') {
    const k = `${module}/${id}`;
    if (!this.cache.has(k)) this.cache.set(k, parseDialog(await this.io.fetchBuf(`${module}/DIALOG/${id}.bin`)));
    return this.cache.get(k);
  }

  // -> a Promise of the answer oberon.js's answer() takes for this request
  async show(ui) {
    if (this.profile && ui.id !== 183 && !ui.anchor) this.closeProfile();
    if (this.diary && ui.id !== 191 && ui.over !== 191 && !ui.photos) this.closeDiary();
    if (ui.kind === 'menu') return this.menu(ui);
    if (ui.kind === 'message') return ui.over === 191 ? this.message(ui).finally(() => this.closeDiary()) : this.message(ui);
    if (ui.kind === 'openfile') return this.openFile(ui);
    if (ui.kind === 'savefile') return this.saveFile(ui);
    return this.dialog(ui);
  }

  layer() {
    const back = document.createElement('div');
    back.className = 'pz-modal';
    back.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.15);z-index:100;';
    this.root.append(back);
    return back;
  }

  // GetOpenFileName (sprite_pict.js loadPictureDialog): the browser's own file dialog, behind a click
  // (it opens only for one) -> the name the file has in ob.pictures (`onPicture(name, bytes)`: the
  // page's, which gives it), or with `to: 'disk'` its path in ob.disk (`onFile`), or null.
  // `ui.photos` (the Travel Diary, diary.js pickPicture): a photo is taken where it is, "PetzPix\\<name>".
  // PORT: the original's box opens in the game's folder (shl+0x38, 0x00486312), where PetzPix is: `photos()` (the
  // page's: Map name -> BMP bytes) are shown above the browser's own button
  openFile(ui) {
    return new Promise((resolve) => {
      const back = this.layer(), box = document.createElement('div'), input = document.createElement('input');
      box.style.cssText = 'position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);background:#c0c0c0;border:2px outset #fff;padding:12px;font:11px "MS Sans Serif",Tahoma,sans-serif;';
      const title = document.createElement('div'), cancel = document.createElement('button');
      title.textContent = `${ui.title}: ${ui.filter}${ui.file ? ` (now ${ui.file})` : ''}`;
      title.style.marginBottom = '8px';
      input.type = 'file';
      // PORT: beside the dogz.exe asked for the original reads dogz.ini, which a page can only be given
      const ini = ui.to === 'disk' && /\.exe$/i.test(ui.file);
      if (ini) title.textContent += ' - its dogz.ini, and saved.lnz and Data\\*.lnz for the coat';
      input.multiple = ini;
      input.accept = ini ? '.ini,.lnz' : ui.to === 'disk' ? ui.file.slice(ui.file.lastIndexOf('.')) : '.bmp';
      cancel.textContent = 'Cancel';
      const end = (v) => { back.remove(); dropUrls(urls); resolve(v); };
      input.onchange = async () => {
        let r = null;
        for (const f of input.files) r = await (ui.to === 'disk' ? this.onFile : this.onPicture)(f.name, new Uint8Array(await f.arrayBuffer()));
        end(r);
      };
      const urls = [];
      cancel.onclick = () => end(null);
      box.append(title);
      if (ui.to !== 'disk') {
        const or = document.createElement('div');
        or.textContent = `Or a picture from this computer (${ui.photos ? '' : '256-colour '}BMP):`;
        or.style.marginBottom = '4px';
        box.append(this.photoList(this.photos?.() ?? [], urls, async (name, bytes) => end(ui.photos ? `PetzPix\\${name}` : await this.onPicture(name, bytes))), or);
      }
      box.append(input, cancel);
      back.append(box);
    });
  }

  // The page's Photos button (PORT: in the original PetzPix is a folder of the disk): the photos, to download
  photoWindow(photos) {
    const back = this.layer(), box = this.frame(back, 'Photos', 446), urls = [], row = document.createElement('div');
    row.style.cssText = 'text-align:center;';
    row.append(this.button('Close', () => { back.remove(); dropUrls(urls); }));
    box.append(this.photoList(photos, urls), row);
  }

  // the PetzPix folder: the photos (Map name -> BMP bytes), the newest number last, each with a download; with `choose`
  // the picture is a button
  photoList(photos, urls, choose = null) {
    const all = [...photos].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
    const part = document.createElement('div'), list = document.createElement('div');
    part.append(all.length ? 'Your photos (PetzPix):' : 'No photos saved yet (PetzPix is empty).', list);
    list.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;width:430px;max-width:80vw;max-height:45vh;overflow:auto;margin:4px 0 8px;';
    for (const [name, bytes] of all) {
      const cell = document.createElement('div'), b = document.createElement(choose ? 'button' : 'div'), img = document.createElement('img'), text = document.createElement('div');
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/bmp' }));
      urls.push(url);
      img.src = url;
      img.alt = '';
      img.style.cssText = 'width:88px;height:66px;object-fit:contain;background:#000;display:block;';
      text.textContent = name;
      b.style.cssText = 'font:inherit;padding:3px;';
      if (choose) b.onclick = () => choose(name, bytes);
      b.append(img, text);
      cell.style.textAlign = 'center';
      cell.append(b, this.button('Download', () => Object.assign(document.createElement('a'), { download: name, href: url }).click()));
      list.append(cell);
    }
    return part;
  }

  // GetSaveFileName (petimport.js doCopyPetDialog) -> a path: "<ui.folder>\\<name>" the game's own folder,
  // else a file of the player's, which the page downloads; null. `fileExists(path)`: the page's, for the
  // question before a file is replaced (OFN_OVERWRITEPROMPT; PORT: confirm())
  saveFile(ui) {
    return new Promise((resolve) => {
      const back = this.layer();
      const box = this.frame(back, ui.title, 360);
      const name = document.createElement('input');
      name.value = ui.file;
      name.style.cssText = 'width:100%;box-sizing:border-box;margin:6px 0;';
      name.onkeypress = (ev) => { if (BAD_CHARS.includes(ev.key)) ev.preventDefault(); };
      const end = (v) => { back.remove(); resolve(v); };
      const save = (dir) => {
        let file = [...name.value].filter((c) => !BAD_CHARS.replace('&', '').includes(c)).join('').trim();
        if (!file) return;
        if (!file.includes('.')) file += `.${ui.ext}`;
        const path = dir ? `${dir}\\${file}` : file;
        if (dir && this.fileExists?.(path) && !confirm(`${path} already exists.\nDo you want to replace it?`)) return;
        end(path);
      };
      const row = document.createElement('div');
      row.style.cssText = 'text-align:center;margin-top:8px;';
      row.append(this.button('Download', () => save('')), ' ', this.button(`${ui.folder} folder`, () => save(ui.folder)), ' ',
        this.button('Cancel', () => end(null)));
      box.append(name, row);
      name.focus();
    });
  }

  // TrackPopupMenu (Sprite_Case::PickPetz / Sprite_Adpt::PickPetz, Oberon::PickArea's Go To menu, the
  // Paint Can's colours): -> the item's id or null. Items: {id, text, checked, disabled, sep, sub: [items]
  // | null, swatch: [palette indices] (owner-drawn colour bars), current}, or the pets' and breeds'
  // (petdialogs.js: bmp, icon ..), which petmenus.js draws. Placed at the stage's `at`, or at the
  // right top corner of a button of the dialog up: `anchor` [dialog, control], or at a point of the window: `page`
  menu(ui) {
    return new Promise((resolve) => {
      const back = this.layer();
      const canvas = ui.at ? this.root.querySelector('canvas') : null;
      const r = canvas?.getBoundingClientRect();
      const sx = r?.width / canvas?.width, sy = r?.height / canvas?.height;
      const done = (v) => { back.remove(); resolve(v); };
      let [px, py] = ui.page ? ui.page : ui.at ? [r.left + ui.at[0] * sx, r.top + ui.at[1] * sy] : [0, 0];
      if (ui.anchor) {
        const b = this.profile.ctl.el(ui.anchor[1]).getBoundingClientRect();
        [px, py] = [b.right, b.top];
      }
      back.onclick = () => done(null);
      if (ui.items.some((it) => it.bmp)) { petMenu(this.io, back, ui.items, px, py, done); return; }
      const box = (items, x, y) => {
        const m = document.createElement('div');
        m.style.cssText = `position:fixed;left:${x}px;top:${y}px;background:#fff;z-index:101;`
          + 'border:1px solid #888;box-shadow:2px 2px 4px rgba(0,0,0,.3);font:12px "MS Sans Serif",Tahoma,sans-serif;padding:2px 0;';
        let open = null;
        for (const it of items) {
          const row = document.createElement('div');
          if (it.sep) {
            row.style.cssText = 'border-top:1px solid #aaa;margin:3px 2px;';
            m.append(row);
            continue;
          }
          if (it.swatch) {
            // the Paint Can's owner-drawn items (WinMenu::DoWMMeasureItem 0x00476B10: 0x4B x 0x12;
            // DoWMDrawItem 0x00476DE0: COLOR_HIGHLIGHT when selected, COLOR_HIGHLIGHTTEXT for the
            // can's colour, else COLOR_MENU; inset 2, ten bars of width / 10 in g_PetzPalette)
            const base = it.current ? '#fff' : '#c0c0c0';
            row.style.cssText = `width:${0x4B}px;height:${0x12}px;box-sizing:border-box;padding:2px;cursor:default;display:flex;background:${base};`;
            const w = Math.trunc((0x4B - 4) / 10);
            for (const c of it.swatch) {
              const bar = document.createElement('div');
              const rgb = this.palette ? this.palette[c] : [c, c, c];
              bar.style.cssText = `width:${w}px;height:100%;background:rgb(${rgb[0]},${rgb[1]},${rgb[2]});`;
              row.append(bar);
            }
            row.onmouseenter = () => { if (open) { open.remove(); open = null; } row.style.background = '#000080'; };
            row.onmouseleave = () => { row.style.background = base; };
            row.onclick = (e) => { e.stopPropagation(); done(it.id); };
            m.append(row);
            continue;
          }
          row.textContent = (it.checked ? '✓ ' : ' ') + it.text + (it.sub ? '  ▸' : '');
          row.style.cssText = 'padding:3px 16px 3px 6px;cursor:default;white-space:nowrap;' + (it.disabled ? 'color:#888;' : '');
          row.onmouseenter = () => {
            if (open) { open.remove(); open = null; }
            if (!it.disabled) { row.style.background = '#000080'; row.style.color = '#fff'; }
            if (it.sub) {
              const rr = row.getBoundingClientRect();
              open = box(it.sub, rr.right, rr.top);
            }
          };
          row.onmouseleave = () => { row.style.background = ''; row.style.color = it.disabled ? '#888' : ''; };
          row.onclick = (e) => { e.stopPropagation(); if (!it.disabled && !it.sub) done(it.id); };
          m.append(row);
        }
        back.append(m);
        return m;
      };
      box(ui.items, px, py);
    });
  }

  // MessageBox (WarnErr_Message 0x00470960); with shutoff: WarningMessageWithShutoff's "don't show
  // again" (PORT: a check box) -> true when ticked; with `yesno` given (petimport.js): {id: 1 | 6 Yes |
  // 7 No, off: ticked}
  message(ui) {
    return new Promise((resolve) => {
      const back = this.layer();
      const box = this.frame(back, ui.caption, 320);
      const p = document.createElement('div');
      p.style.cssText = 'white-space:pre-wrap;margin:8px 4px 12px;';
      p.textContent = ui.text;
      box.append(p);
      let cb = null;
      if (ui.shutoff) {
        const l = document.createElement('label');
        cb = document.createElement('input');
        cb.type = 'checkbox';
        l.append(cb, " Don't show this message again");
        box.append(l);
      }
      const full = ui.yesno !== undefined && ui.yesno !== null;
      const end = (id) => { back.remove(); resolve(full ? { id, off: !!cb?.checked } : cb ? cb.checked : true); };
      const ok = this.button(ui.yesno ? 'Yes' : 'OK', () => end(ui.yesno ? 6 : 1));
      const row = document.createElement('div');
      row.style.cssText = 'text-align:center;margin-top:8px;';
      row.append(ok);
      if (ui.yesno) row.append(' ', this.button('No', () => end(7)));
      box.append(row);
      ok.focus();
    });
  }

  frame(back, title, width = null, height = null) {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);background:#c0c0c0;'
      + 'border:2px outset #fff;font:12px "MS Sans Serif",Tahoma,sans-serif;color:#000;'
      + (width ? `width:${width}px;` : '') + (height ? `height:${height}px;` : '') + (title !== null ? 'padding:0 6px 8px;' : '');
    if (title !== null) {
      const t = document.createElement('div');
      t.textContent = title || ' ';
      t.style.cssText = 'background:#000080;color:#fff;font-weight:bold;padding:2px 4px;margin:0 -6px 6px;';
      box.append(t);
    }
    back.append(box);
    return box;
  }

  button(text, onclick) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = onclick;
    return b;
  }

  // a DIALOG template laid out absolutely; fill: {id: text}; edits: {id: value}; bg: a bitmap URL
  // -> {id: the button pressed (1 IDOK, 2 IDCANCEL), values: {editId: text}}
  // lists: {listboxId: [strings]} (values: the selected index or -1); title: SetWindowText's
  // opts: {module, checks: {id: bool} (values: the check boxes' states), disabled: [ids], hidden:
  // [ids], scroll: {id: {max, val, change(v, ctl)}} (values: the position), pictures: {id: URL}
  // (painted over the item's rect), portraits: {id: Portrait}, texts: {buttonId: text}, defId, free: no character is barred in the edits, command(id, ctl) -> true when
  // the button is handled in place (the dialog stays up), up: {dy, ids} (these items moved up and
  // the window made lower by dy dialog units); ctl: {el(id), check(id), enable(id, on)}}
  async run(id, fill, edits = {}, bg = null, lists = {}, title = null, opts = {}) {
    const t = await this.template(id, opts.module ?? 'Petz_4');
    const disabled = new Set(opts.disabled ?? []), hidden = new Set(opts.hidden ?? []);
    return new Promise((resolve) => {
      const back = this.layer();
      const w = Math.round(t.cx * DU_X), h = Math.round((t.cy - (opts.up?.dy ?? 0)) * DU_Y);
      const box = this.frame(back, (t.style & 0x00C00000) === 0x00C00000 ? (title ?? t.title) : null);
      const body = document.createElement('div');
      body.style.cssText = `position:relative;width:${w}px;height:${h}px;`
        + (bg ? `background:url(${bg}) no-repeat 0 0 / ${w}px ${h}px;` : '');
      box.append(body);
      const inputs = new Map(), els = new Map();
      const finish = (bid) => {
        const values = {};
        for (const [k, el] of inputs) {
          values[k] = el.tagName === 'SELECT' ? el.selectedIndex : el.type === 'checkbox' || el.type === 'radio' ? el.checked
            : el.type === 'range' ? +el.value : el.value;
        }
        back.remove();
        resolve({ id: bid, values });
      };
      const ctl = {
        el: (cid) => els.get(cid) ?? null,
        box,
        check: (cid) => !!inputs.get(cid)?.checked,
        enable: (cid, on) => {
          const el = els.get(cid);
          if (!el) return;
          for (const x of [el, ...el.querySelectorAll('input,button')]) x.disabled = !on;
          el.style.color = on ? '' : '#808080';
        },
        close: finish,
      };
      let first = null;
      const isGroup = (i) => i.cls === 'button' && (i.style & 0xF) === 7;
      const items = [...t.items.filter(isGroup), ...t.items.filter((i) => !isGroup(i))];   // the group boxes under
      for (const it of items) {
        // WS_VISIBLE, or painted by the DlgProc (a picture, a text in g_AdoptFonts)
        if (!(it.style & 0x10000000) && !(opts.pictures ?? {})[it.id] && !(opts.portraits ?? {})[it.id]
          && fill[it.id] === undefined || hidden.has(it.id)) continue;
        const iy = it.y - (opts.up?.ids.includes(it.id) ? opts.up.dy : 0);
        const style = `position:absolute;left:${Math.round(it.x * DU_X)}px;top:${Math.round(iy * DU_Y)}px;`
          + `width:${Math.round(it.cx * DU_X)}px;height:${Math.round(it.cy * DU_Y)}px;box-sizing:border-box;`;
        const bs = it.style & 0xF;
        if (it.cls === 'button' && bs === 7) {                            // BS_GROUPBOX
          const g = document.createElement('fieldset');
          g.style.cssText = style + 'margin:0;padding:0;border:1px groove #fff;pointer-events:none;';
          const lg = document.createElement('legend');
          lg.textContent = it.text.replace(/&(.)/g, '$1');
          lg.style.cssText = 'padding:0 2px;margin-left:6px;font:inherit;';
          g.append(lg);
          body.append(g);
          if (it.id >= 0) els.set(it.id, g);
        } else if (it.cls === 'button' && (bs === 2 || bs === 3)) {         // BS_(AUTO)CHECKBOX
          const l = document.createElement('label');
          l.style.cssText = style + 'display:flex;align-items:center;gap:2px;white-space:nowrap;';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.style.margin = '0';
          cb.checked = !!(opts.checks ?? {})[it.id];
          cb.onchange = () => opts.command?.(it.id, ctl);
          l.append(cb, it.text.replace(/&(.)/g, '$1'));
          inputs.set(it.id, cb);
          els.set(it.id, l);
          body.append(l);
        } else if (it.cls === 'button' && bs === 9) {                     // BS_AUTORADIOBUTTON: one group a dialog
          const l = document.createElement('label');
          l.style.cssText = style + 'display:flex;align-items:center;gap:2px;white-space:nowrap;';
          const rb = document.createElement('input');
          rb.type = 'radio';
          rb.name = `pz-radio-${id}`;
          rb.style.margin = '0';
          l.append(rb, it.text.replace(/&(.)/g, '$1'));
          inputs.set(it.id, rb);
          els.set(it.id, l);
          body.append(l);
        } else if (it.cls === 'button') {
          const b = this.button((opts.texts ?? {})[it.id] ?? it.text.replace(/&(.)/g, '$1'),
            () => { if (!opts.command?.(it.id, ctl)) finish(it.id); });
          b.style.cssText = style + 'font:inherit;padding:0;';
          if (opts.defId !== undefined ? it.id === opts.defId : bs === 1) b.style.fontWeight = 'bold';   // BS_DEFPUSHBUTTON
          els.set(it.id, b);
          body.append(b);
        } else if (it.cls === 'scrollbar') {                             // SBS_HORZ: PORT, a range input
          const sc = (opts.scroll ?? {})[it.id] ?? { max: 0, val: 0 };
          const r = document.createElement('input');
          r.type = 'range';
          r.min = 0; r.max = sc.max; r.value = sc.val;
          r.style.cssText = style + 'margin:0;';
          r.oninput = () => sc.change?.(+r.value, ctl);
          inputs.set(it.id, r);
          els.set(it.id, r);
          body.append(r);
        } else if (it.cls === 'edit' && (it.style & 4)) {               // ES_MULTILINE
          const e = document.createElement('textarea');
          e.style.cssText = style + `font:inherit;resize:none;${it.style & 0x200000 ? 'overflow-y:scroll;' : ''}`;   // WS_VSCROLL
          e.value = edits[it.id] ?? '';
          e.maxLength = 0x7FFF;                                            // an edit's limit until EM_SETLIMITTEXT
          e.readOnly = !!(it.style & 0x800);                               // ES_READONLY
          if (e.readOnly) e.style.background = '#c0c0c0';
          inputs.set(it.id, e);
          els.set(it.id, e);
          body.append(e);
          if (!e.readOnly) first ??= e;
        } else if (it.cls === 'edit') {
          const e = document.createElement('input');
          e.style.cssText = style + 'font:inherit;';
          e.maxLength = 0xFF;
          e.value = edits[it.id] ?? '';
          e.onchange = () => opts.command?.(it.id, ctl);
          if (!opts.free) e.onkeypress = (ev) => { if (BAD_CHARS.includes(ev.key)) ev.preventDefault(); };
          e.onkeydown = (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); finish(1); }
            if (ev.key === 'Escape') { ev.preventDefault(); finish(2); }
          };
          inputs.set(it.id, e);
          els.set(it.id, e);
          body.append(e);
          first ??= e;
        } else if (it.cls === 'combobox') {                              // CBS_DROPDOWNLIST
          const sel = document.createElement('select');
          sel.style.cssText = style + `font:inherit;height:${Math.round(12 * DU_Y)}px;`;
          sel.append(...(lists[it.id] ?? []).map((s) => Object.assign(document.createElement('option'), { textContent: s })));
          sel.selectedIndex = edits[it.id] ?? 0;
          sel.onchange = () => opts.command?.(it.id, ctl);
          inputs.set(it.id, sel);
          els.set(it.id, sel);
          body.append(sel);
        } else if (it.cls === 'listbox') {
          const sel = document.createElement('select');
          sel.size = Math.max(2, (lists[it.id] ?? []).length);
          sel.style.cssText = style + 'font:inherit;';
          for (const s of lists[it.id] ?? []) {
            const o = document.createElement('option');
            o.textContent = s;
            sel.append(o);
          }
          sel.ondblclick = () => { if (sel.selectedIndex >= 0) finish(1); };   // LBN_DBLCLK -> IDOK
          inputs.set(it.id, sel);
          body.append(sel);
        } else if (it.cls === 'static') {
          const ss = it.style & 0x1F;
          const pic = (opts.pictures ?? {})[it.id];
          if (pic !== undefined) {                                      // painted by the DlgProc
            const d = document.createElement('div');
            d.style.cssText = style + (pic ? `background:url("${pic}") no-repeat center / 100% 100%;` : '');
            els.set(it.id, d);
            body.append(d);
            continue;
          }
          const por = (opts.portraits ?? {})[it.id];
          if (por !== undefined) {
            const d = document.createElement('div');                    // SS_BLACKFRAME, when it is visible
            d.style.cssText = style + (it.style & 0x10000000 ? 'border:0;outline:1px solid #000;outline-offset:-1px;' : '');
            const cv = portraitCanvas(por);
            if (cv) d.append(paintInItem(cv, cv.width, cv.height, Math.round(it.cx * DU_X), Math.round(it.cy * DU_Y)));
            els.set(it.id, d);
            body.append(d);
            continue;
          }
          if (typeof it.text !== 'string' && fill[it.id] === undefined) continue;   // a picture by number nobody gave
          if (ss >= 4 && ss <= 9 && fill[it.id] === undefined) {          // a frame: a picture slot
            if (it.cx * DU_X >= w - 2) continue;                         // the background (1205)
            const d = document.createElement('div');
            d.style.cssText = style + 'border:1px solid #444;';
            body.append(d);
            continue;
          }
          const d = document.createElement('div');
          d.textContent = fill[it.id] ?? (it.style & 0x80 ? it.text : it.text.replace(/&(.)/g, '$1'));   // SS_NOPREFIX
          if (it.id >= 0) els.set(it.id, d);
          d.style.cssText = style + `white-space:pre-wrap;overflow:hidden;line-height:1.1;text-align:${ss === 1 || (opts.centre ?? []).includes(it.id) ? 'center' : ss === 2 ? 'right' : 'left'};`;
          if (bg) d.style.height = 'auto';
          body.append(d);
        }
      }
      for (const cid of disabled) ctl.enable(cid, false);
      opts.init?.(ctl);
      (first ?? body.querySelector('button'))?.focus();
      if (first) first.select();
    });
  }

  async dialog(ui) {
    if (ui.module === 'Intro_Retail') return this.intro(ui);
    if (ui.id === 2003) return this.saverOptions(ui);
    const t = await this.template(ui.id);
    const txt = (cid) => (t.items.find((i) => i.id === cid) ?? { text: '' }).text;
    if (ui.id === 163) {
      // NamePetDlgProc 0x0047DEB0 WM_INITDIALOG: 1108 = sprintf(text, STRING female ? 7140 : 7141, breed);
      // 1104 = sprintf(text, breed); the edits g_DlgPetName / g_DlgUserName
      const r = await this.run(163, {
        1108: sprintf(txt(1108), this.strings(ui.female ? 7140 : 7141), ui.breed),
        1104: sprintf(txt(1104), ui.breed),
      }, { 1102: ui.name, 1103: ui.user });
      return r.id === 1 ? [r.values[1102], r.values[1103]] : null;
    }
    if (ui.id === 164) {
      // AdoptPledgeDlgProc 0x0047E8E0: the background BITMAP 511; 1118 = (pad, user); 1119..1122 =
      // (pad, name, breed); 1123 = (name, breed); 1124 = the local date
      const fill = { 1118: sprintf(txt(1118), '', ui.user) };
      for (const k of [1119, 1120, 1121, 1122]) fill[k] = sprintf(txt(k), '', ui.name, ui.breed);
      fill[1123] = sprintf(txt(1123), ui.name, ui.breed);
      const [d, m, y] = ui.date;
      fill[1124] = sprintf(txt(1124), d, SUFFIX(d), MONTHS[m - 1], y);
      fill[1204] = txt(1204);
      const r = await this.run(164, fill, {}, '../data/Petz_4/BITMAP/511.bmp', {}, null, { portraits: { 1125: ui.portrait } });
      return r.id === 1;
    }
    if (ui.id === 177) {
      // CareAlertDlgProc 0x0047E630 (careAlertLayout): 1160 = (count); 1150.. the names, 1140.. the
      // portraits (PORT: DisplayPetNames 0x0047E2C0 cuts a name wider than its item with "...")
      const L = careAlertLayout(ui.count, this.workH);
      const fill = { 1160: sprintf(L.more ? this.strings(7117) : txt(1160), ui.count) };
      const portraits = {};
      ui.pets.slice(0, L.shown).forEach((n, k) => { fill[1150 + k] = n; portraits[1140 + k] = ui.portraits?.[k]; });
      const r = await this.run(177, fill, {}, null, {}, null, { portraits, hidden: L.hidden, up: { dy: L.dy, ids: L.moved } });
      return r.id === 1;
    }
    if (ui.id === 180) {
      const r = await this.run(180, { 1170: sprintf(txt(1170), ui.name, ui.breed, ui.name, ui.name) });
      return r.id === 1;
    }
    if (ui.id === 161 || ui.id === 162) {
      const r = await this.run(ui.id, { 1107: sprintf(txt(1107), ui.name, ui.breed) });
      return r.id === 1;
    }
    if (ui.id === 215) {
      // WinMenu_GotoMoreScenesDlgProc 0x0047FB90: the listbox 1256, the title "More ...". IDOK with no
      // selection does nothing in the original (PORT: the same as Cancel)
      const r = await this.run(215, {}, {}, null, { 1256: ui.list }, ui.title);
      return r.id === 1 && r.values[1256] >= 0 ? r.values[1256] : null;
    }
    if (ui.id === 160) {
      // DoRenamePetDialog 0x0047EFE0 -> NamePetDlgProc 0x0047DEB0 (as 163): 1108 = (gender, breed)
      const r = await this.run(160, { 1108: sprintf(txt(1108), this.strings(ui.female ? 7140 : 7141), ui.breed) },
        { 1102: ui.name, 1103: ui.user });
      return r.id === 1 ? [r.values[1102], r.values[1103]] : null;
    }
    if (ui.id === 128) return this.general(ui);
    if (ui.id === 167 || ui.id === 171) {
      // ImportConfirmDlgProc 0x00541E00: 1131 = (Dogz / Catz, name, name, Dogz / Catz), 1132, 1133 = (name ..);
      // OK gives the radio button chosen (0: none, the box comes up and the dialog again: PORT, closed between)
      const n = ui.name;
      const r = await this.run(ui.id, { 1131: sprintf(txt(1131), ui.what, n, n, ui.what), 1132: sprintf(txt(1132), n, n, n),
        1133: sprintf(txt(1133), n, n, n) });
      return r.id === 1 ? [1206, 1207, 1208].find((c) => r.values[c]) ?? 0 : null;
    }
    if (ui.id === 170) {
      // DupNameProc 0x00541C50: 1127 = (name), the edit 1128 empty
      const r = await this.run(170, { 1127: sprintf(txt(1127), ui.name) }, { 1128: '' }, null, {}, null, { command: (cid) => cid === 9 });
      return r.id === 1 ? r.values[1128] : null;
    }
    if (ui.id === 168) {
      // ImportDlgProc 0x0053FC50: the word of the static 1135 (Dogz), 1136 (Catz), 1138 (Petz II) or 1310
      // (Petz 3) into 1129, 1130, 1169; 1134 "Don't search network drives" checked
      const w = txt([1135, 1136, 1138, 1310][ui.type]);
      const r = await this.run(168, Object.fromEntries([1129, 1130, 1169].map((c) => [c, sprintf(txt(c), w)])), {}, null, {}, null,
        { checks: { 1134: true }, command: (cid) => cid === 9 || cid === 1134 });
      return r.id === 1 || r.id === 1137 ? { id: r.id, local: !!r.values[1134] } : null;
    }
    if (ui.id === 189) {
      // GetUserNameDlgProc 0x00480560
      const r = await this.run(189, {}, { 1211: ui.user });
      return r.id === 1 ? r.values[1211] : null;
    }
    if (ui.id === 192) {
      // ImportConfirmPetz3DlgProc 0x00542030
      const n = ui.name;
      const r = await this.run(192, { 1131: sprintf(txt(1131), ui.what, n, n, ui.what), 1133: sprintf(txt(1133), n, n, n) }, {}, null, {}, null,
        { command: (cid) => cid === 9 });
      return r.id === 1;
    }
    if (ui.id === 129) {
      // AboutDlgProc 0x0047B4C0: the credits into listbox 1079, 165 = sprintf("Version:  %s")
      await this.run(129, { 165: sprintf(txt(165), ui.version) }, {}, null, { 1079: ui.credits });
      return true;
    }
    if (ui.id === 183) {
      return this.profileDialog(ui);
    }
    if (ui.id === 191) return this.diaryDialog(ui);
    if (ui.id === 184) {
      // SpayPetDlgProc 0x0047CCA0: 1190 = (spay / neuter, name, she / he), 1191 = (.., name), the portrait 1189
      const what = this.strings(ui.female ? 7148 : 7149);
      const r = await this.run(184, { 1190: sprintf(txt(1190), what, ui.name, this.strings(ui.female ? 7146 : 7147)),
        1191: sprintf(txt(1191), what, ui.name) }, {}, null, {}, null, { portraits: { 1189: ui.portrait } });
      return r.id !== 2;
    }
    if (ui.id === 185) {
      // SpayConfirmDlgProc 0x0047CEE0: 1192 = (.., name); for a female the buttons 1 and 2 get STRING 7150, 7151
      const r = await this.run(185, { 1192: sprintf(txt(1192), this.strings(ui.female ? 7148 : 7149), ui.name) }, {}, null, {}, null,
        { texts: ui.female ? { 1: this.strings(7150), 2: this.strings(7151) } : {} });
      return r.id !== 2;
    }
    if (ui.id === 188) {
      // BirthDlgProc 0x00480E80: the background BITMAP 510 (0x1FE), the portrait 1199, and painted in
      // g_AdoptFonts: STRING 7152 (the parents, puppy / kitten), 7153 (it, boy / girl), 7154, 7155; the
      // words of STRING 7156; the edits 1197 (empty) and 1198 (g_ShlGlobals+0x240)
      const words = this.strings(7156).split(/\s+/), kind = words[ui.dog];
      const [a, b] = ui.parents?.names ?? ['', ''];
      const r = await this.run(188, { 1200: sprintf(this.strings(7152), a, b, kind), 1210: sprintf(this.strings(7153), kind, words[ui.text]),
        1201: sprintf(this.strings(7154), kind), 1202: this.strings(7155) }, { 1197: '', 1198: ui.user },
      '../data/Petz_4/BITMAP/510.bmp', {}, null, { portraits: { 1199: ui.portrait }, centre: [1200, 1210] });
      return r.id === 1 ? [r.values[1197], r.values[1198]] : null;
    }
    if (ui.id === 186 || ui.id === 187) {
      // GrowingUpDlgProc 0x004808A0: 1194 = (name, name), 1195 = (name, name), the edit 1196 = the
      // name; the portrait 1193
      const r = await this.run(ui.id, { 1194: sprintf(txt(1194), ui.name, ui.name), 1195: sprintf(txt(1195), ui.name, ui.name) },
        { 1196: ui.name }, null, {}, null, { portraits: { 1193: ui.portrait } });
      if (ui.id === 186) return r.id === 1;
      return r.id === 1 ? r.values[1196] : null;
    }
    const r = await this.run(ui.id, {});
    return r.id === 1;
  }

  // ProfileDlgProc 0x00483110: 1183 the title, 1184 the comment, 1185 the info, 1182 the portrait. The
  // dialog stays up over its menus and its Family Tree window: a request with the same `seq` takes the
  // next answer of the one that is there (petdialogs.js doPetProfileDialog)
  async profileDialog(ui) {
    if (this.profile === null || this.profile.seq !== ui.seq) {
      this.closeProfile();
      const p = this.profile = { seq: ui.seq, ctl: null, tree: null, changed: false, resolve: null };
      // the edit's text once the user changed it, the tree window's rectangle
      p.state = () => ({ comment: p.changed ? p.ctl.el(1184).value.replace(/\r?\n/g, '\r\n') : null,
        ...(p.tree ? { rect: p.tree.rect() } : {}) });
      p.say = (o) => { const f = p.resolve; p.resolve = null; if (f) f(o); };
      let ready;
      const shown = new Promise((r) => { ready = r; });
      this.run(183, { 1183: ui.title }, { 1184: ui.comment, 1185: ui.info }, null, {}, null, {
        portraits: { 1182: ui.portrait },
        init: (ctl) => { p.ctl = ctl; ctl.el(1184).oninput = () => { p.changed = true; }; ready(); },
        command: (cid) => {
          if (cid === 1 || cid === 2) { p.last = p.state(); return false; }
          if (cid === 1187 && p.tree) p.tree.front();
          else if (cid === 1186 || cid === 1187) p.say({ cmd: cid, ...p.state() });
          return true;                                   // 9 Help, 1188: PORT, nothing
        },
      }).then(({ id }) => {
        if (this.profile === p) this.profile = null;
        if (id) p.say({ id, ...p.last });
      });
      await shown;
    }
    const p = this.profile;
    if (p.tree && !ui.tree) { p.tree.remove(); p.tree = null; }
    if (ui.tree && !p.tree) {
      p.tree = await treeWindow(this.io, p.ctl.el(1187).closest('.pz-modal'), ui.tree, () => p.say({ cmd: 'treeClose', ...p.state() }));
    }
    return new Promise((resolve) => { p.resolve = resolve; });
  }

  // TravelDiaryDlgProc 0x00484770: 1227 / 1277 "Page %d of %d", the pictures 1223 / 1225 and their comments 1224 /
  // 1226 on BITMAP 512.  It stays up from request to request of one `seq` (diary.js doTravelDiary), as the
  // original's while its menu, its file box or its question is open; `init`: the edits get new texts, OK the focus
  async diaryDialog(ui) {
    const EDITS = [1224, 1226], PICTURES = [1223, 1225];
    if (this.diary?.seq !== ui.seq) {
      this.closeDiary();
      const p = this.diary = { seq: ui.seq, ctl: null, resolve: null, changed: [false, false], ui, shown: [null, null] };
      p.say = (id, more = {}) => {
        const f = p.resolve;
        if (!f) return;
        p.resolve = null;
        f({ id, texts: EDITS.map((c) => p.ctl.el(c).value.replace(/\r?\n/g, '\r\n')), changed: p.changed, ...more });
      };
      const t = await this.template(191), text = (cid) => t.items.find((i) => i.id === cid).text;
      let ready;
      const up = new Promise((r) => { ready = r; });
      this.run(191, { 1223: '', 1225: '', 1227: '', 1277: '', 1228: text(1228), 1229: text(1229) }, {}, '../data/Petz_4/BITMAP/512.bmp', {}, null, {
        pictures: { 1223: '', 1225: '' },
        init: (ctl) => { p.ctl = ctl; ready(); },
        command: (cid) => {
          if (cid !== TDY.IDOK && (cid !== TDY.IDCANCEL || p.ui.asks)) { p.say(cid); return true; }
          p.say(cid);
          return false;
        },
      }).then(() => { if (this.diary === p) this.diary = null; });
      await up;
      EDITS.forEach((c, i) => { p.ctl.el(c).oninput = () => { p.changed[i] = true; }; });
      for (const c of [TDY.PREV, TDY.NEXT]) p.ctl.el(c).style.background = '#e4e4e4';   // (greyed they would be see-through)
      p.ctl.box.onkeydown = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); p.ctl.el(TDY.IDCANCEL).click(); } };
      p.ctl.box.oncontextmenu = async (ev) => {           // WM_RBUTTONDOWN; over an edit it is the edit's
        if (ev.target.tagName === 'TEXTAREA') return;
        ev.preventDefault();
        if (!p.resolve) return;
        const on = PICTURES.findIndex((c) => {
          const r = p.ctl.el(c).getBoundingClientRect();
          return ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom;
        });
        const strip = (l) => l.map((it) => (it.sep ? it : { ...it, text: it.text.replace(/&(.)/g, '$1') }));
        const id = await this.menu({ items: strip(p.ui.menus[on < 0 ? 0 : 1]), page: [ev.clientX, ev.clientY] });
        if (id !== null) p.say(id, { left: on === 0 });
      };
    }
    const p = this.diary;
    p.ui = ui;
    const page = this.strings(TDY.PAGE_OF);
    [1227, 1277].forEach((c, i) => { p.ctl.el(c).textContent = sprintf(page, ui.page[i], ui.page[2]); });
    if (ui.init) {
      p.changed = [false, false];
      EDITS.forEach((c, i) => { p.ctl.el(c).value = ui.texts[i]; });
      p.ctl.enable(TDY.PREV, ui.prev);
      p.ctl.enable(TDY.NEXT, ui.next);
      p.ctl.el(TDY.IDOK).focus();
    }
    await Promise.all(PICTURES.map(async (c, i) => {
      if (p.shown[i] !== null && p.shown[i] === ui.pictures[i]) return;
      p.shown[i] = ui.pictures[i];
      const cv = await this.diaryPicture(ui.pictures[i]);
      if (p.shown[i] === ui.pictures[i]) p.ctl.el(c).replaceChildren(cv);
    }));
    return new Promise((resolve) => { p.resolve = resolve; });
  }

  // DrawDiaryBitmap 0x00484400: a page's picture, BITMAP 514 without one, 513 when its file cannot be read
  async diaryPicture(path) {
    const own = async (n) => TDY.readDib(new Uint8Array(await this.io.fetchBuf(`Petz_4/BITMAP/${n}.bmp`)));
    let dib = path ? TDY.readDib(this.readPicture(path)) : await own(TDY.NO_PICTURE);
    if (dib === 'none') dib = await own(TDY.NOT_FOUND);
    const cv = document.createElement('canvas'), g = Object.assign(cv, { width: TDY.ITEM_W, height: TDY.ITEM_H }).getContext('2d');
    g.putImageData(new ImageData(new Uint8ClampedArray(TDY.drawPicture(dib).buffer), TDY.ITEM_W, TDY.ITEM_H), 0, 0);
    cv.style.cssText = 'display:block;border:0;';
    return cv;
  }

  closeDiary() {
    const p = this.diary;
    this.diary = null;
    p?.ctl?.close(0);
  }

  closeProfile() {
    const p = this.profile;
    this.profile = null;
    p?.ctl?.close(0);
  }

  // Petz 4.scr's options, DlgProc 0x0040275C of DIALOG 2003: the mode 3128; the seconds a picture stays, 3123 with
  // the scroll bar 3122 (1..300), only in the modes with a slide show; the sound 3125, not in Slide Show; the
  // wallpaper 3124 -> {id, mode, seconds, sound, wallpaper}.  9 Help: PORT, nothing
  async saverOptions(ui) {
    const enable = (ctl) => {
      const mode = ctl.el(3128).selectedIndex;
      for (const k of [3122, 3123, 3130, 3131]) ctl.enable(k, mode !== 0);
      ctl.enable(3125, mode !== 1);
    };
    const secs = (ctl) => Math.max(1, Math.min(300, parseInt(ctl.el(3123).value, 10) || 0));
    const r = await this.run(2003, {}, { 3123: ui.seconds, 3128: ui.mode }, null, { 3128: ui.modes }, null, {
      module: 'Petz_4_scr', checks: { 3125: ui.sound, 3124: ui.wallpaper },
      scroll: { 3122: { max: 300, val: ui.seconds, change: (v, ctl) => { ctl.el(3123).value = Math.max(1, v); } } },
      init: enable,
      command: (cid, ctl) => {
        if (cid === 3128) enable(ctl);
        if (cid === 3123) ctl.el(3122).value = ctl.el(3123).value = secs(ctl);
        return cid !== 1 && cid !== 2;
      },
    });
    const v = r.values;
    return { id: r.id, mode: v[3128], seconds: Math.max(1, Math.min(300, parseInt(v[3123], 10) || 0)), sound: v[3125], wallpaper: v[3124] };
  }

  // GeneralDlgProc 0x0047A9E0: the check boxes (GENERAL_CHECKS order), 1016 off disables 1025 / 1027,
  // the wallpaper scroll bar 1020 with its name (1022) and preview (1029:
  // GeneralDlg_PaintWallpaperPreview 0x0047A240), Reset 1139 -> {id, checks, index, reset} or null
  async general(ui) {
    const checks = {};
    GENERAL_CHECKS.forEach(([cid], i) => { checks[cid] = ui.checks[i]; });
    const n = ui.wallpapers.length;
    // the last entry, "Logo": BITMAP 508 of the exe
    const url = (k) => (k < n - 1 ? `../data/Wallpaper/${encodeURIComponent(ui.wallpapers[k])}` : '../data/Petz_4/BITMAP/508.bmp');
    let reset = false;
    const show = (k, ctl) => {
      // cut at the last point, _strlwr, the first letter toupper'ed
      const s = ui.wallpapers[k].replace(/\.[^.]*$/, '').toLowerCase();
      ctl.el(1022).textContent = s.slice(0, 1).toUpperCase() + s.slice(1);
      // PaintDIBToDlgItemHANDLE 0x00489CB0(.., 1, 0): on white, not stretched
      const el = ctl.el(1029), img = new Image();
      img.onload = () => {
        const clip = paintInItem(img, img.naturalWidth, img.naturalHeight, el.offsetWidth, el.offsetHeight);
        clip.style.background = '#fff';
        el.replaceChildren(clip);
      };
      img.src = url(k);
    };
    const r = await this.run(128, {}, {}, null, {}, null, {
      checks, disabled: ui.disabled, pictures: { 1029: '' },
      scroll: { 1020: { max: n - 1, val: ui.index, change: show } },
      init: (ctl) => show(ui.index, ctl),
      command: (cid, ctl) => {
        if (cid === 1016) for (const k of [1025, 1027]) ctl.enable(k, ctl.check(1016));
        if (cid === 1139) { reset = true; return true; }
        return cid !== 1 && cid !== 2 && cid !== 9 ? true : cid === 9;   // 9 Help: PORT, nothing
      },
    });
    if (r.id !== 1 && r.id !== 2) return null;
    return { id: r.id, checks: GENERAL_CHECKS.map(([cid]) => !!r.values[cid]), index: r.values[1020] ?? ui.index, reset };
  }

  // IntroDlgProc 0x00488AC0: the bitmaps named by statics 6000.. (Intro Retail.dll's BITMAP, else Petz
  // 4's), flags 2 first (Previous disabled), 1 last (Next disabled, Exit the default); Exit renamed
  // "Done" (string 1002) when it reads "Exit" (1001); another button opens the Intro Retail.dll
  // dialog of that id (2000 How To Order) over it. 9 Help: PORT, nothing
  async intro(ui) {
    const t = await this.template(ui.id, 'Intro_Retail');
    const have = new Set(this.io.manifest['Intro_Retail/BITMAP'] ?? []);
    const pictures = {};
    for (const it of t.items) {
      if (it.cls !== 'static' || it.id < 6000 || it.id > 6099 || !/^\d+$/.test(it.text)) continue;
      pictures[it.id] = have.has(`${it.text}.bmp`) ? `../data/Intro_Retail/BITMAP/${it.text}.bmp` : `../data/Petz_4/BITMAP/${it.text}.bmp`;
    }
    const disabled = [];
    if (ui.flags & 2) disabled.push(10000);
    if (ui.flags & 1) disabled.push(10001);
    if (ui.noExit) disabled.push(10002);
    const exitText = (t.items.find((i) => i.id === 10002) ?? { text: '' }).text;
    const r = await this.run(ui.id, {}, {}, null, {}, null, {
      module: 'Intro_Retail', pictures, disabled,
      texts: exitText === 'Exit' ? { 10002: ui.exit } : {},
      defId: ui.flags & 1 ? 10002 : 10001,
      command: (cid) => {
        if (cid === 9) return true;
        if (cid > 2 && cid < 10000) { this.run(cid, {}, {}, null, {}, null, { module: 'Intro_Retail' }); return true; }
        return false;
      },
    });
    return r.id;
  }
}
