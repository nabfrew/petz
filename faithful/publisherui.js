// The Petz Publisher's dialogs (Publisher.exe) as HTML: the program's loop, the wizard's sheet and its pages'
// controls, over publisher.js.  The dialogs come from its own DIALOG, STRING and BITMAP resources
// (data/Publisher).  PORT: the finished page is a ZIP to download instead of a folder on the disk: the publish
// step has no Browse, asks for the page's name only and offers two formats (publishweb.js); the previews open
// in a tab; a picture of the player's own is chosen as a file; a pet's or picture's folder is the browser's
// (petdisk.js).  Left out: "Let's Go!" (the GeoCities of 1999), Help (WinHelp).

import { Dialogs, sprintf } from './dialogs.js';
import { portraitCanvas } from './petmenus.js';
import { Portrait } from './headshot.js';
import { readPet } from './petfile.js';
import { fileOrder } from './petmodule.js';
import { PET_DB, openDb, readFolder, writeFile, deleteFile } from './petdisk.js';
import { makeZip } from './zip.js';
import { realise, modernise } from './publishweb.js';
import { plyPet } from './plyplayer.js';
import { toText } from './diary.js';
import * as P from './publisher.js';

const M = 'Publisher', FONT = '11px "MS Sans Serif",Tahoma,sans-serif';
const PIX = `${P.APP}\\PetzPix`, WALL = `${P.APP}\\Resource\\Wallpaper`, FUN = `${P.APP}\\Web Fun Pack`, OWN = 'C:\\My Pictures';
const NOSHOW = 'petz4 publisher: Noshow PetzPix Dialog';   // STRING 45, a value of the registry
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
const el = (tag, css = '', props = {}) => Object.assign(document.createElement(tag), props, css ? { style: css } : {});
const stricmp = (a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);
const urlOf = (bytes, type) => URL.createObjectURL(new Blob([bytes], { type }));
const TYPES = { bmp: 'image/bmp', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', html: 'text/html; charset=windows-1252',
  js: 'text/javascript', ply: 'application/octet-stream' };
const typeOf = (name) => TYPES[P.getExtension(name).toLowerCase()] ?? 'application/octet-stream';

export async function toJpeg(bytes) {                    // "cjpeg -quality 95"
  const im = await createImageBitmap(new Blob([bytes], { type: 'image/bmp' })), c = el('canvas', '', { width: im.width, height: im.height });
  c.getContext('2d').drawImage(im, 0, 0);
  return new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/jpeg', 0.95); })).arrayBuffer());
}

// petzplayer.js for a .ply, made by a worker (plyworker.js); the last one is kept: a preview and Finish are one
// pet's (what is in it depends on the pet and on whether there is a wallpaper, which itself stays in the .ply)
let made = null;
async function player(ply, size) {
  const { bytes: pet, wall: paper } = plyPet(ply), wall = paper !== null;
  if (made && made.wall === wall && `${made.size}` === `${size}` && made.pet.length === pet.length && pet.every((v, k) => v === made.pet[k])) return made.out;
  const w = new Worker(new URL('./plyworker.js', import.meta.url), { type: 'module' });
  try {
    const out = await new Promise((resolve, reject) => {
      w.onerror = (e) => reject(new Error(e.message || 'the worker cannot start'));
      w.onmessage = ({ data }) => { if (data.ready) w.postMessage({ ply, size }); else if (data.error) reject(new Error(data.error)); else resolve(data.out); };
    });
    made = { pet: pet.slice(), size, wall, out };
    return out;
  } finally { w.terminate(); }
}

const download = (blob, name) => {
  const a = el('a', '', { download: name, href: URL.createObjectURL(blob) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};

// a page of several files in a tab: they have blob: addresses, which the page's own links are changed to
export function pageUrl(files, page) {
  const urls = new Map([...files].filter(([n]) => n !== page).map(([n, b]) => [encodeURI(n).toLowerCase(), urlOf(b, typeOf(n))]));
  const html = toText(files.get(page)).replace(/\b(src|background|href)="([^"]*)"/gi,
    (all, attr, v) => { let k = v; try { k = encodeURI(decodeURI(v)); } catch { /* as it is */ } return urls.has(k.toLowerCase()) ? `${attr}="${urls.get(k.toLowerCase())}"` : all; });
  return urlOf(Uint8Array.from(html, (c) => c.charCodeAt(0)), TYPES.html);
}

// The program's disk for publisher.js: what exists, asked without waiting; load() reads
class Disk {
  constructor(io, templates) {
    this.io = io;
    this.assets = new Map();                             // path in small letters -> [the path as it is, assets path]
    const add = (dir, from, files) => { for (const f of files ?? []) { const p = `${dir}\\${f.replaceAll('/', '\\')}`; this.assets.set(p.toLowerCase(), [p, `${from}/${f}`]); } };
    add(`${P.APP}\\templates`, 'Templates', io.manifest.Templates);
    add(WALL, 'Wallpaper', io.manifest.Wallpaper);
    add(FUN, 'Web Fun Pack', io.manifest['Web Fun Pack']);
    this.texts = templates;                              // the templates' own bytes, read at the start
    this.own = new Map();                                // path -> bytes: PetzPix and the player's pictures
    this.store = new Map();                              // Adopted Petz
  }

  full(p) { return p.startsWith(`${P.APP}\\`) || /^[A-Z]:/i.test(p) ? p : `${P.APP}\\${p}`; }
  pets() { return fileOrder(this.store).filter((n) => /\.pet$/i.test(n)).map((n) => n.slice(0, -4)); }
  pet(p) { return p.startsWith(`${P.APP}\\Adopted Petz\\`) ? this.store.get(P.getFilename(p)) ?? null : null; }
  exists(p) { p = this.full(p); return this.assets.has(p.toLowerCase()) || this.own.has(p) || this.pet(p) !== null; }
  text(p) { return this.texts.get(this.full(p).toLowerCase()); }

  files(p) {
    const top = `${this.full(p)}\\`.toLowerCase();
    return [...this.assets].filter(([k]) => k.startsWith(top)).map(([, [q]]) => q.slice(top.length)).sort(stricmp);
  }

  pictures(dir, kinds) {                                 // the files of one folder, the list box's order
    const all = [...this.own.keys(), ...[...this.assets.values()].map(([q]) => q)];
    return all.filter((q) => P.getDirectory(q).toLowerCase() === dir.toLowerCase() && kinds.includes(P.getExtension(q).toLowerCase()))
      .map(P.getFilename).sort(stricmp);
  }

  async load(p) {
    p = this.full(p);
    const here = this.own.get(p) ?? this.pet(p);
    if (here) return here;
    const a = this.assets.get(p.toLowerCase());
    if (!a) throw new Error(`${p}: not found`);
    return new Uint8Array(await this.io.fetchBuf(enc(a[1])));
  }
}

class Publisher {
  constructor(io, root) {
    this.io = io; this.root = root;
    this.dlg = new Dialogs(io, root, () => '');
    this.strings = new Map();
    this.sessions = new Map();                           // "Publisher Sessions": name.wiz -> bytes
    this.published = null;
  }

  async init() {
    const { io } = this, dec = new TextDecoder();
    for (const f of io.manifest['Publisher/STRING']) {
      for (const ln of dec.decode(await io.fetchBuf(`Publisher/STRING/${f}`)).split(/\r?\n/)) {
        const t = ln.indexOf('\t');
        if (t > 0) this.strings.set(+ln.slice(0, t), ln.slice(t + 1).replaceAll('\\n', '\n').replaceAll('\\r', '\r'));
      }
    }
    // TemplateSelector: the first *.html of every folder of "templates", the list sorted
    const htmls = new Map();
    for (const f of [...io.manifest.Templates].sort(stricmp)) {
      const [dir, name, more] = f.split('/');
      if (name && !more && /\.html$/i.test(name) && !htmls.has(dir)) htmls.set(dir, name);
    }
    this.templates = [...htmls].map(([dir, name]) => ({ dir, name: P.allButExtension(name), path: `templates\\${dir}\\${name}` }))
      .sort((a, b) => stricmp(a.name, b.name));
    const texts = new Map(await Promise.all(this.templates.map(async (t) => [`${P.APP}\\${t.path}`.toLowerCase(),
      new Uint8Array(await io.fetchBuf(enc(`Templates/${t.path.slice(10).replaceAll('\\', '/')}`)))])));
    this.disk = new Disk(io, texts);
    this.db = await openDb('petz4 publisher', 1, ['Publisher Sessions', 'My Pictures']);
    this.pets = await openDb(...PET_DB);
    this.sessions = await readFolder(this.db, 'Publisher Sessions');
    await this.refresh();
  }

  // the game's folders as they are now (it may run in the other tab)
  async refresh() {
    const { disk } = this;
    disk.store = await readFolder(this.pets, 'Adopted Petz');
    for (const [folder, dir, db] of [['PetzPix', PIX, this.pets], ['My Pictures', OWN, this.db]]) {
      for (const [name, b] of await readFolder(db, folder)) disk.own.set(`${dir}\\${name}`, b);
    }
  }

  s(id) { return this.strings.get(id) ?? ''; }
  async ask(text, caption = 'Petz Publisher') { return (await this.dlg.message({ text, caption, yesno: true })).id === 6; }
  tell(text, caption = 'Petz Publisher') { return this.dlg.message({ text, caption, yesno: false }); }
  run(id, opts = {}) { return this.dlg.run(id, opts.fill ?? {}, opts.edits ?? {}, null, opts.lists ?? {}, opts.title ?? null, { ...opts, module: M }); }
  bitmap(id) { return `../data/Publisher/BITMAP/${id}.bmp`; }
  names() { return [...this.sessions.keys()].map(P.allButExtension).sort(stricmp); }

  // PublisherApp::InitInstance's loop
  async main() {
    await this.init();
    if (!this.templates.length) { await this.tell(this.s(0x1C)); return; }
    for (;;) {
      const what = await this.welcome();
      if (what === null) return;
      let w;
      try {
        if (what === '') {
          const t = await this.pickTemplate();
          if (t === null) continue;
          w = new P.Wizard(this.disk, `${P.APP}\\Publisher Sessions\\${t.file}`, t.template.path);
          this.file = t.file;
        } else {
          w = new P.Wizard(this.disk, `${P.APP}\\Publisher Sessions\\${what}`, null, this.sessions.get(what));
          this.file = what;
        }
      } catch (e) { console.warn(e); await this.tell(this.s(0x28)); continue; }
      if (await new Sheet(this, w).run()) await this.congratulations();
    }
  }

  // WelcomeDialog 254 -> null (closed), '' (a new page) or a session's file
  async welcome() {
    for (;;) {
      const names = this.names(), none = !names.length;
      const r = await this.run(254, { lists: { 288: none ? ['No Previous Web Projects'] : names }, pictures: { 312: this.bitmap(267), 313: this.bitmap(266) },
        disabled: none ? [287, 288, 4] : [288, 4], init: (ctl) => {
          const [create, open] = [286, 287].map((i) => ctl.el(i).querySelector('input')), list = ctl.box.querySelector('select');
          create.checked = true;
          const set = () => {
            list.disabled = none || !open.checked;
            ctl.enable(4, open.checked);
            list.selectedIndex = open.checked && !none ? Math.max(list.selectedIndex, 0) : -1;
          };
          create.onchange = open.onchange = set;
          set();
          if (this.reopen && !none) { open.checked = true; set(); }
          this.reopen = false;
        } });
      if (r.id === 4) { await this.organize(); this.reopen = true; continue; }
      if (r.id !== 1) {
        if (await this.ask('Are you sure you want to exit the Petz Publisher?')) return null;
        continue;
      }
      if (r.values[286] || none) return '';
      if (r.values[288] >= 0) return `${names[r.values[288]]}.wiz`;
      await this.tell(this.s(0x26));
    }
  }

  // TemplateSelector 231 -> {template, file} or null
  async pickTemplate() {
    const t = await this.dlg.template(231, M), taken = new Set(this.sessions.keys());
    let sel = 0, name = null;
    for (;;) {
      let twice = false;
      const r = await this.run(231, { pictures: { 281: '' }, edits: { 15010: name ?? '' }, free: true, init: (ctl) => {
        const it = t.items.find((i) => i.id === 262), edit = ctl.el(15010), pic = ctl.el(281);
        const list = el('div', `position:absolute;left:${it.x * 1.5}px;top:${it.y * 1.625}px;width:${it.cx * 1.5}px;height:${it.cy * 1.625}px;`
          + 'box-sizing:border-box;background:#fff;border:2px inset #fff;overflow:auto;display:flex;flex-wrap:wrap;align-content:flex-start;');
        list.setAttribute('role', 'listbox');
        const show = (typed) => {
          [...list.children].forEach((c, k) => { c.setAttribute('aria-selected', k === sel); c.lastChild.style.cssText = k === sel ? 'background:#000080;color:#fff;' : ''; });
          const tpl = this.templates[sel], has = this.io.manifest.Templates.includes(`${tpl.dir}/_preview_/preview.bmp`);
          pic.style.background = has ? `url("${enc(`../data/Templates/${tpl.dir}/_preview_/preview.bmp`)}") no-repeat center / contain` : '';
          ctl.el(278).style.display = has ? 'none' : '';
          if (!typed) edit.value = P.allButExtension(P.defaultSessionName(tpl.path, taken));
        };
        this.templates.forEach((tpl, k) => {
          const b = el('button', 'width:88px;padding:4px 2px;border:0;background:none;font:inherit;text-align:center;overflow-wrap:anywhere;'), icon = `${tpl.dir}/_preview_/icon.bmp`;
          b.setAttribute('role', 'option');
          b.append(el('img', 'width:32px;height:32px;display:block;margin:0 auto 2px;', { alt: '',
            src: this.io.manifest.Templates.includes(icon) ? enc(`../data/Templates/${icon}`) : this.bitmap(250) }), el('span', '', { textContent: tpl.name }));
          b.onclick = () => { sel = k; show(false); };
          b.ondblclick = () => { twice = true; sel = k; show(false); ctl.close(1); };
          list.append(b);
        });
        ctl.el(281).parentNode.append(list);
        // PORT: "*Live* templates require the Petz Player Plugin ..": here they do not
        const note = [...ctl.box.querySelectorAll('div')].find((d) => !d.children.length && d.textContent.startsWith('*Live*'));
        if (note) note.textContent = '*Live* templates put a live pet on the page. It plays in any current browser; the last step also offers the original format, for the Petz Player Plugin.';
        show(name !== null);
        list.children[sel].scrollIntoView({ block: 'nearest' });
      }, command: (cid) => {
        if (cid !== 261) return false;
        window.open(enc(`../data/Templates/${this.templates[sel].dir}/_preview_/preview.html`), '_blank');
        return true;
      } });
      if (r.id !== 1) return null;
      const template = this.templates[sel];
      name = r.values[15010];
      if (twice) return { template, file: P.defaultSessionName(template.path, taken) };
      if (!name) { await this.tell('Please enter a name for your new web page.'); continue; }
      const file = P.sessionFile(name);
      if (file === null) { await this.tell(this.s(0x2B)); continue; }
      if (this.has(file) && !await this.ask(this.s(0x35))) continue;
      return { template, file: this.has(file) ?? file };
    }
  }

  has(file) { return [...this.sessions.keys()].find((n) => n.toLowerCase() === file.toLowerCase()); }

  saveSession(bytes) {
    this.sessions.set(this.file, bytes);
    writeFile(this.db, 'Publisher Sessions', this.file, bytes);
  }

  // Organize 271, Rename 272
  async organize() {
    if (!this.sessions.size) { await this.tell(this.s(0x22)); return; }
    let picked = [];
    for (;;) {
      const names = this.names();
      if (!names.length) { await this.tell(this.s(0x20)); return; }
      const r = await this.run(271, { lists: { 288: names }, init: (ctl) => {
        const list = ctl.box.querySelector('select');
        list.multiple = true;
        list.ondblclick = null;
        for (const o of list.options) o.selected = picked.includes(o.value);
        list.onchange = () => { picked = [...list.selectedOptions].map((o) => o.value); ctl.enable(5, picked.length < 2); };
        list.onchange();
      } });
      if (r.id !== 3 && r.id !== 5) return;
      if (!picked.length) { await this.tell(this.s(r.id === 3 ? 0x24 : 0x25)); continue; }
      if (r.id === 3) {
        if (!await this.ask(sprintf(this.s(0x23), picked.join(', ')))) continue;
        for (const n of picked) { this.sessions.delete(`${n}.wiz`); deleteFile(this.db, 'Publisher Sessions', `${n}.wiz`); }
        picked = [];
      } else picked = [await this.rename(picked[0])];
    }
  }

  async rename(old) {
    let name = old;
    for (;;) {
      const r = await this.run(272, { edits: { 308: name }, free: true });
      if (r.id !== 1) return old;
      name = r.values[308];
      const file = name && P.sessionFile(name);
      if (!name) await this.tell(this.s(0x2C));
      else if (file === null) await this.tell(this.s(0x2B));
      else if (this.has(file)) await this.tell(this.s(0x36));
      else {
        const bytes = this.sessions.get(`${old}.wiz`);
        this.sessions.delete(`${old}.wiz`);
        this.sessions.set(file, bytes);
        deleteFile(this.db, 'Publisher Sessions', `${old}.wiz`);
        writeFile(this.db, 'Publisher Sessions', file, bytes);
        return P.allButExtension(file);
      }
    }
  }

  // 238.  PORT: the ZIP is what was published: its button downloads it again
  async congratulations() {
    const { zip, zipName, files, page } = this.published;
    await this.run(238, { fill: { 291: zipName }, pictures: { 314: this.bitmap(239) }, hidden: [261], init: (ctl) => {
      const geo = [...ctl.box.querySelectorAll('div')].find((d) => !d.children.length && d.textContent.includes('GeoCities'));
      if (!geo) return;
      geo.textContent = 'The ZIP file is in your downloads. Unzip it and open the page in it, or put all of its files on a web space of yours.\n\n';
      const b = this.dlg.button('Download again', () => download(zip, zipName));
      b.style.cssText = `font:${FONT};height:23px;padding:0 10px;`;
      geo.append(b);
      geo.style.height = 'auto';
    }, command: (cid) => { if (cid !== 1) return false; window.open(pageUrl(files, page), '_blank'); return true; } });
  }

  // "Pick A Pet" 252: the popup of "Adopted Petz\*.pet" -> a name or null
  async pickPet(at) {
    await this.refresh();
    const names = this.disk.pets();
    if (!names.length) {
      if ((await this.run(278)).id === 3) this.gotoPetz();
      return null;
    }
    const items = names.map((text, k) => {
      let pet = null;
      try { pet = readPet(this.disk.store.get(`${text}.pet`)); } catch { /* E_Publish_Problems 1 */ }
      const li = pet?.loadinfo, bad = !pet?.petzinfo || !(li.flags & 1) || ![0, 1].includes(li.load_type);
      return { id: k, text, icon: 0, bmp: `Publisher/BITMAP/${li?.load_type === 0 ? 505 : 504}.bmp`, disabled: false,
        portrait: new Portrait(pet?.thumbs[0] ?? null), problem: bad ? 1 : pet.thumbs.length > 1 ? 2 : 0 };
    });
    const k = await this.dlg.menu({ items, page: at });
    if (k === null || k === undefined) return null;
    if (items[k].problem === 1) { await this.tell(this.s(0x3E)); return ''; }
    if (items[k].problem === 2) await this.tell(this.s(0x3F));
    return names[k];
  }

  gotoPetz() { const w = window.opener && !window.opener.closed ? window.opener : null; if (w) w.focus(); else window.open('index.html', '_blank'); }

  // ImageSelectionDialog 260 -> a path or null.  wall: a live pet's wallpaper (256-colour BMP only)
  async pickImage(now, first, wall) {
    await this.refresh();
    const kinds = wall ? ['bmp'] : ['bmp', 'jpg', 'gif'], fun = [...new Set([...this.disk.assets.values()].map(([q]) => q)
      .filter((q) => q.startsWith(`${FUN}\\`) && kinds.includes(P.getExtension(q).toLowerCase())).map(P.getDirectory))].sort(stricmp);
    let path = now, dir = P.getDirectory(now);
    if (now === first) { dir = wall ? WALL : PIX; if (!wall) await this.petzPixHelp(); }
    for (;;) {
      let url = null, list, ctl0;
      const show = async (p) => {
        path = p;
        if (url) URL.revokeObjectURL(url);
        url = null;
        const box = ctl0.el(299);
        box.style.background = '';
        try { url = urlOf(await this.disk.load(p), typeOf(p)); } catch { return; }
        if (path === p) box.style.background = `url("${url}") no-repeat center / contain`;
      };
      const fill = (keep) => {
        const files = this.disk.pictures(dir, kinds);
        list.replaceChildren(...(files.length ? files : ['No Image Files']).map((f) => el('option', '', { textContent: f })));
        list.disabled = !files.length;
        list.size = 6;
        ctl0.el(290).textContent = dir.startsWith(`${P.APP}\\`) ? dir.slice(P.APP.length + 1) : dir;
        const k = files.findIndex((f) => `${dir}\\${f}`.toLowerCase() === path.toLowerCase());
        list.selectedIndex = keep ? k : files.length ? 0 : -1;
        ctl0.enable(261, dir !== PIX);
        ctl0.el(291).style.visibility = list.selectedIndex < 0 && path === first ? '' : 'hidden';
        if (list.selectedIndex >= 0) show(`${dir}\\${files[list.selectedIndex]}`); else show(path);
      };
      const r = await this.run(260, { pictures: { 299: '' }, fill: { 290: '', 291: 'Original Image', ...(wall ? { 319: '* Only bmp files are supported.' } : {}) },
        disabled: fun.length ? [] : [253], init: (ctl) => {
          ctl0 = ctl;
          list = ctl.box.querySelector('select');
          list.ondblclick = null;
          list.onchange = () => {
            if (fun.includes(list.value)) { dir = list.value; fill(false); return; }
            ctl.el(291).style.visibility = 'hidden'; show(`${dir}\\${list.value}`);
          };
          fill(now !== first);
        }, command: (cid) => {
          if (cid === 261) { (wall ? Promise.resolve() : this.petzPixHelp()).then(() => { dir = PIX; fill(false); }); return true; }
          if (cid === 253) {                               // PORT: the Fun Pack's folders in the list, to choose one
            list.replaceChildren(...fun.map((f) => el('option', '', { textContent: `[${f.slice(FUN.length + 1)}]`, value: f })));
            list.disabled = false;
            list.selectedIndex = -1;
            ctl0.el(290).textContent = 'Web Fun Pack';
            ctl0.enable(261, true);
            return true;
          }
          if (cid === 252) {
            const inp = el('input', '', { type: 'file', accept: kinds.map((k) => `.${k}`).join() });
            inp.onchange = async () => {
              const [f] = inp.files, name = f.name.replace(/\.jpeg$/i, '.jpg');
              if (!kinds.includes(P.getExtension(name).toLowerCase())) return;
              const b = new Uint8Array(await f.arrayBuffer());
              this.disk.own.set(`${OWN}\\${name}`, b);
              writeFile(this.db, 'My Pictures', name, b);
              dir = OWN; path = `${OWN}\\${name}`;
              fill(true);
            };
            inp.click();
            return true;
          }
          return false;
        } });
      if (url) URL.revokeObjectURL(url);
      if (r.id !== 1) return null;
      now = path;
      if (P.getExtension(path).toLowerCase() !== 'bmp') return path;
      const b = await this.disk.load(path).catch(() => null), dv = b && b.length > 54 ? new DataView(b.buffer, b.byteOffset) : null;
      if (wall) {
        if (!dv || dv.getUint16(0, true) !== 0x4D42) { await this.tell(this.s(0x3D)); continue; }
        const n = dv.getUint32(46, true) || 2 ** dv.getUint16(28, true);
        if (n > 0x100 || n < 0x11) { await this.tell(this.s(0x3C)); continue; }
      } else {
        try { await toJpeg(b); } catch { await this.tell(sprintf(this.s(0x1A), path, P.getFilename(P.jpegName(path)))); continue; }
      }
      return path;
    }
  }

  // DoPetzPixDialog 0x00413670: DIALOG 301, until it is not to be shown again
  async petzPixHelp() {
    if (localStorage.getItem(NOSHOW)) return;
    const r = await this.run(301);
    if (r.values[315]) localStorage.setItem(NOSHOW, '1');
    if (r.id === 3) this.gotoPetz();
  }

  shipped() { return this.s(0x37).split('\n'); }

  // the plan of publisher.js -> Map file -> bytes
  async build(plan, page, modern) {
    const wait = this.dlg.layer();
    wait.style.cursor = 'wait';
    const box = this.dlg.frame(wait, 'Petz Publisher', 260);
    box.append(el('div', 'padding:14px 4px;text-align:center;', { textContent: 'Your webpage is being made...' }));
    await new Promise((r) => { setTimeout(r, 30); });
    try {
      const files = await realise(plan, { io: this.io, shipped: this.shipped(), load: (p) => this.disk.load(p), toJpeg });
      return modern ? await modernise(files, page, player) : files;
    } finally { wait.remove(); }
  }
}

// WizardPropertySheet and WizardController::RunWizard: the template's pages and the publish step
class Sheet {
  constructor(pub, w) { this.pub = pub; this.w = w; this.modern = true; this.urls = []; }
  get live() { return this.w.controls().some((c) => c.kind === 'picker' && c.publish); }

  run() {
    return new Promise((resolve) => {
      const { pub, w } = this, back = pub.dlg.layer();
      this.end = (v) => { back.remove(); this.urls.forEach((u) => URL.revokeObjectURL(u)); resolve(v); };
      const box = pub.dlg.frame(back, 'Petz Publisher Wizard');
      const body = el('div', 'position:relative;width:600px;height:400px;margin:0 -6px -8px;');
      const at = (x, y, wd, h) => `position:absolute;left:${x}px;top:${y}px;width:${wd}px;height:${h}px;box-sizing:border-box;`;
      const dir = P.getDirectory(w.template).split('\\').pop(), pic = `${dir}/_preview_/preview.bmp`;
      body.append(el('div', `${at(5, 5, 210, 304)}background:url("${pub.bitmap(260)}") no-repeat;`));
      if (pub.io.manifest.Templates.includes(pic)) body.append(el('img', `${at(26, 133, 168, 138)}object-fit:contain;`, { alt: '', src: enc(`../data/Templates/${pic}`) }));
      this.page = el('div', `${at(225, 10, 360, 335)}overflow:auto;border:2px groove #fff;padding:0 8px 10px;`);
      body.append(this.page);
      this.step = el('div', at(15, 345, 190, 14));
      const bar = el('div', `${at(15, 361, 190, 14)}border:1px inset #fff;`);
      this.done = el('div', 'height:100%;background:#000080;');
      bar.append(this.done);
      body.append(this.step, bar);
      this.buttons = {};
      let x = 565;
      for (const [name, gap, go] of [['Finish', 5, () => this.finish()], ['Next >', 0, () => this.next()], ['< Back', 10, () => { w.back(); this.show(); }],
        ['Cancel', 10, () => this.cancel()], ['Preview', 10, () => this.preview()]]) {
        const b = pub.dlg.button(name, () => { if (!this.busy) { this.busy = true; Promise.resolve(go()).catch((e) => { console.error(e); return pub.tell(`${e.message}`); }).finally(() => { this.busy = false; }); } });
        x -= 56;
        b.style.cssText = `${at(x, 355, 56, 25)}font:inherit;padding:0;`;
        x -= gap;
        this.buttons[name] = b;
        body.append(b);
      }
      box.append(body);
      this.show();
    });
  }

  show() {
    const { w, buttons } = this, n = w.pages.length + 1, last = w.index === n - 1;
    this.step.textContent = `Step: ${w.index + 1} of ${n}`;
    this.done.style.width = `${(w.index + 1) * 100 / n}%`;
    buttons['< Back'].disabled = w.index === 0;
    buttons['Next >'].disabled = last;
    buttons.Finish.disabled = !last;
    this.page.replaceChildren(el('div', 'background:#000080;color:#fff;font-weight:bold;padding:2px 4px;margin:0 -8px;', { textContent: `${w.templateName()} Template` }));
    this.after = [];
    if (last) this.publishStep();
    else {
      let before = null;
      for (const c of w.pages[w.index]) {
        // the controls one below the other: 10 pixels apart, 5 between two instructions, 20 more for a separator
        const gap = (before === null ? (c.kind === 'group' ? 0 : 10) : before === 'instruction' && c.kind === 'instruction' ? 5 : 10) + 20 * c.separators;
        const d = this[c.kind](c);
        d.style.marginTop = `${gap}px`;
        this.page.append(d);
        before = c.kind;
      }
      this.enable();
    }
    this.page.scrollTop = 0;
    this.page.querySelector('input:not([type=checkbox]):enabled,textarea:enabled')?.focus();
  }

  enable() { for (const [c, d] of this.after) { for (const i of d.matches('div') ? d.querySelectorAll('input,textarea,select,button') : [d]) i.disabled = !c.enabled; d.style.color = c.enabled ? '' : '#808080'; } }
  keep(c, d) { this.after.push([c, d]); return d; }

  // ---- the controls
  instruction(c) { return this.keep(c, el('div', `white-space:pre-wrap;${c.bold ? 'font-weight:bold;' : ''}${c.indent ? 'margin-left:11px;' : ''}`, { textContent: c.text })); }

  text(c) {
    const lines = Math.max(c.lines, 1), d = el('div', 'margin-left:11px;');
    const t = el('textarea', `width:100%;height:${lines * 13 + 9}px;box-sizing:border-box;font:${FONT};resize:none;`, { value: c.edit });
    t.setAttribute('aria-label', c.name);
    t.oninput = () => { c.edit = t.value.replaceAll('\n', '\r\n'); };
    d.append(t);
    return this.keep(c, d);
  }

  link(c) {
    const d = el('div', 'margin-left:11px;'), test = el('a', '', { target: '_blank', rel: 'noopener' });
    const show = () => { test.textContent = c.text; const a = c.address && !c.address.startsWith('http://') ? `http://${c.address}` : c.address; if (/^http:\/\/./.test(a)) test.href = a; else test.removeAttribute('href'); };
    for (const [label, k] of [['Enter link text to appear in your browser (Example: Go to Petz.com)', 'text'], ['Enter the link address (Example: http://www.petz.com)', 'address']]) {
      const l = el('label', 'display:block;margin-bottom:4px;', { textContent: label }), i = el('input', `display:block;width:100%;box-sizing:border-box;font:${FONT};`, { value: c[k] });
      i.oninput = () => { c[k] = i.value; show(); };
      l.append(i);
      d.append(l);
    }
    d.append('Link test: ', test);
    show();
    return this.keep(c, d);
  }

  choice(c) {
    const d = el('label', 'display:block;margin-left:26px;', { textContent: `${c.label} ` }), sel = el('select', `font:${FONT};width:222px;`);
    sel.append(...c.labels.map((s) => el('option', '', { textContent: s })));
    sel.selectedIndex = c.index;
    sel.onchange = () => { c.index = sel.selectedIndex; };
    d.append(sel);
    const box = el('div');
    box.append(d);
    return this.keep(c, box);
  }

  picker(c) {
    const d = el('div', 'margin-left:11px;'), pic = el('span', 'display:inline-block;vertical-align:middle;margin-left:8px;');
    const b = this.pub.dlg.button('', async () => {
      const r = b.getBoundingClientRect(), name = await this.pub.pickPet([r.right, r.top]);
      if (name === null) return;
      if (name === '') c.picked = false; else c.select(name);
      show();
    });
    b.style.cssText = `font:${FONT};min-width:75px;height:23px;`;
    const show = () => {
      b.textContent = c.picked ? c.pet : 'Pick A Pet';
      pic.replaceChildren();
      try { const cv = c.picked && portraitCanvas(new Portrait(readPet(this.pub.disk.store.get(`${c.pet}.pet`)).thumbs[0])); if (cv) { cv.style.height = '40px'; pic.append(cv); } } catch { /* no portrait */ }
    };
    show();
    d.append(b, pic);
    return this.keep(c, d);
  }

  image(c) {
    const d = el('div', 'margin-left:11px;display:flex;gap:6px;align-items:flex-start;'), im = el('img', 'width:120px;height:97px;object-fit:contain;', { alt: '' });
    const show = async () => {
      try { im.src = urlOf(await this.pub.disk.load(c.shown), typeOf(c.shown)); this.urls.push(im.src); } catch { im.removeAttribute('src'); }
    };
    const b = this.pub.dlg.button('Select...', async () => {
      const p = await this.pub.pickImage(c.shown, c.first ??= `${this.w.directory}\\_default_\\`, !!c.link);
      if (p !== null) { c.shown = p; show(); }
    });
    c.first ??= c.shown.includes('\\_default_\\') ? c.shown : '';
    b.style.cssText = `font:${FONT};width:58px;height:24px;`;
    d.append(b, im);
    show();
    return this.keep(c, d);
  }

  group(c) {
    const l = el('label', 'display:block;font-weight:bold;'), cb = el('input', 'margin:0 4px 0 0;vertical-align:middle;', { type: 'checkbox', checked: c.on });
    cb.onchange = () => { c.setEnabled(cb.checked); this.enable(); };
    l.append(cb, c.text);
    return l;
  }

  // AdvancedPublishPage 256.  PORT: the page's file name in the ZIP, and the two formats
  publishStep() {
    const { w } = this, i = el('input', `display:block;width:260px;font:${FONT};margin:4px 0 14px;`, { value: P.getFilename(w.outputPath) });
    i.oninput = () => { w.outputPath = i.value ? `${P.getDirectory(w.main)}\\${i.value}` : ''; };
    const l = el('label', 'display:block;margin-top:20px;', { textContent: 'The file name of your webpage. Click Finish: you get a ZIP file with everything the page needs. Unzip it, open the page in it, or put its files on any web space.' });
    l.append(i);
    this.page.append(l);
    if (!this.live) return;
    const set = el('fieldset', 'border:1px groove #fff;');
    set.append(el('legend', '', { textContent: 'The live pet' }));
    for (const [modern, name, text] of [[true, 'For today\'s browsers', 'The pet plays in the page itself, in any current browser. The ZIP is about 10 MB and holds the sounds, animations and breed files of Petz 4 that the pet needs. They are the game\'s, under its copyright.'],
      [false, 'The original format', 'The page and .ply file of 1999, for the Petz Player Plugin. No current browser can show the pet.']]) {
      const o = el('label', 'display:block;margin:6px 0;'), r = el('input', '', { type: 'radio', name: 'pz-format', checked: this.modern === modern });
      r.onchange = () => { this.modern = modern; };
      o.append(r, el('b', '', { textContent: ` ${name}` }), el('div', 'margin-left:20px;', { textContent: text }));
      set.append(o);
    }
    this.page.append(set);
  }

  // ---- the buttons
  async next() {
    const m = this.w.next();
    if (m) await this.pub.tell(m); else this.show();
  }

  async cancel() { if (await this.pub.ask('Are you sure you want to cancel customization of this template?')) this.end(false); }

  async preview() {
    if (!await this.pub.ask('Preview will launch web browser.  Do you want to continue?')) return;
    const m = this.w.previewRequirement();
    if (m) { await this.pub.tell(m); return; }
    const tab = window.open('', '_blank');                 // (while the click still counts)
    try {
      const page = P.getFilename(this.w.main), files = await this.make(this.w.preview(), page), url = pageUrl(files, page);
      if (tab) tab.location.href = url;
      else await this.pub.tell('The browser stopped the new tab. Allow pop-ups for this page to see the preview.');
    } catch (e) { console.error(e); tab?.close(); await this.pub.tell('Publish error: Unable to preview.'); }
  }

  async make(plan, page) {
    for (const id of this.w.messages.splice(0)) await this.pub.tell(this.pub.s(id));
    return this.pub.build(plan, page, this.modern && this.live);
  }

  // WizardController::Finish 0x0042EEF0
  async finish() {
    const { pub, w } = this;
    pub.saveSession(w.session());
    for (const [what, type] of w.checkOutput()) {
      const text = typeof what === 'number' ? pub.s(what) : what;
      if (type === 0x24 || type === 0x124) { if (!await pub.ask(text)) return; } else { await pub.tell(text); return; }
    }
    const page = P.getFilename(w.outputPath), files = await this.make(w.finish(), page), zipName = `${P.allButExtension(page)}.zip`;
    const folder = P.allButExtension(page), zip = await makeZip([...files].map(([n, b]) => [`${folder}/${n}`, b]));
    pub.published = { zip, zipName, files, page };
    download(zip, zipName);
    this.end(true);
  }
}

export async function runPublisher(io, root) {
  const pub = new Publisher(io, root);
  await pub.main();
}
