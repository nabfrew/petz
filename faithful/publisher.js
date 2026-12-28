// The Petz Publisher (Publisher.exe): template files, the pages' controls, the session files, the web page it writes
// and the ".ply" of a live pet.  The dialogs
// are publisherui.js's, the player for today's browsers plyplayer.js's.

import { toBytes, toText } from './diary.js';           // code page 1252

export const APP = 'C:\\Petz 4';                        // PORT: the installed folder's name (s_AppDirectory)
const HEADER = '<!-- #PublisherTemplate V1.0 ->';
const TAGS = ['PAGE', 'INSTRUCTION', 'TEXT', 'PETZ_PICKER', 'CHOICE', 'IMAGE', 'ENABLE_GROUP', 'DEFINE_FILE', 'LINK',
  'SEPARATOR', '/PAGE', '/INSTRUCTION', '/TEXT', '/PETZ_PICKER', '/CHOICE', '/IMAGE', '/ENABLE_GROUP',
  '/DEFINE_FILE', '/LINK'];
const [PAGE, INSTRUCTION, TEXT, PETZ_PICKER, CHOICE, IMAGE, ENABLE_GROUP, DEFINE_FILE, LINK, SEPARATOR, END_PAGE] = TAGS.keys();
const END_ENABLE_GROUP = 16, END_DEFINE_FILE = 17;
export const MY_PET = 'My Pet';
const NO_PET = '__NONE__', BAD_NAME = '/\\:*?"<>|';
const WS = ' \t\n\r\x0b\x0c';                            // (JS's trim() takes more)
const trimLeft = (s) => { let k = 0; while (k < s.length && WS.includes(s[k])) k++; return s.slice(k); };
const trimRight = (s) => { let k = s.length; while (k && WS.includes(s[k - 1])) k--; return s.slice(0, k); };
const trim = (s) => trimLeft(trimRight(s));

// ---- PublisherApp's path helpers
export function getDirectory(p) {
  const k = p.lastIndexOf('\\');
  return k < 0 ? '' : k >= 1 && p[k - 1] === ':' ? p.slice(0, k + 1) : p.slice(0, k);
}
export const getFilename = (p) => p.slice(p.lastIndexOf('\\') + 1);
export function getExtension(p) { const k = p.lastIndexOf('.'); return k < 0 ? '' : p.slice(k + 1); }
export function allButExtension(p) { const k = p.lastIndexOf('.'); return k < 0 ? p : p.slice(0, k); }
export const setExtension = (p, ext) => `${allButExtension(p)}.${ext}`;
export const toUnderscores = (s) => s.replaceAll(' ', '_');
const isAbsolute = (p) => p[0] === '\\' || p.slice(1, 3) === ':\\';
export const validFilename = (p) => p.length < 0x101 && ![...p].some((c) => BAD_NAME.includes(c));
export const jpegName = (p) => (getExtension(p).toLowerCase() === 'bmp' ? `${p.slice(0, -3)}jpg` : p);
const atoi = (s) => { const m = /^[ \t\n\r\x0b\x0c]*([+-]?[0-9]+)/.exec(s); return m ? parseInt(m[1], 10) : 0; };

const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
  let k = 0;
  for (const b of parts) { out.set(b, k); k += b.length; }
  return out;
};
const i32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return b; };
const writeString = (s) => { const b = toBytes(s); return concat([i32(b.length), b]); };

// ---- the pages' controls
class Control {
  constructor(w, separators) {
    this.w = w; this.separators = separators;
    this.name = ''; this.value = ''; this.enabled = true; this.made = false; this.fields = {};
  }

  setParameter(k, v) { if (k === 'name') this.name = v; }
  setEnabled(on) { this.enabled = on; }
  setup() { this.made = true; }
  readControl() {}
  defaultOutput() { return ''; }

  output() {
    this.readControl();
    if (!this.enabled) return '';
    if (!this.value) return this.defaultOutput();
    const s = this.value;
    let out = '';
    for (let k = 0; k < s.length; k++) {
      if (s[k] === '{') {
        const [name, end] = readVariable(s, k);
        if (name) {
          let got = own(this.fields, name);
          if (got === null) {
            if (name === this.name) return out;          // its own name: what follows is lost
            got = this.w.lookup(name);
          }
          if (got !== null) { out += got; k = end; continue; }
        }
      }
      out += s[k];
    }
    return out;
  }

  requirement() { return null; }                         // a message, or null
  previewRequirement() { return null; }
  prepublish() {}
  publishFiles() { return []; }
  write() { return new Uint8Array(0); }
  read() {}
}

const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);

function readVariable(s, k) {                            // -> the name, the '}'
  const end = s.indexOf('}', k + 1);
  return end < 0 ? [s.slice(k + 1), s.length] : [s.slice(k + 1, end), end];
}

class Instruction extends Control {
  constructor(w, sep) { super(w, sep); this.kind = 'instruction'; this.bold = false; this.indent = true; this.text = ''; }

  setParameter(k, v) {
    if (k === 'style') this.bold = v === 'BOLD' ? true : v === 'PLAIN' ? false : this.bold;
    else if (k === 'text') this.text = v;
    else if (k === 'indent') this.indent = v === 'TRUE' ? true : v === 'FALSE' ? false : this.indent;
    else super.setParameter(k, v);
  }
}

class Text extends Control {
  constructor(w, sep) {
    super(w, sep);
    this.kind = 'text'; this.text = ''; this.lines = -1; this.fields = { text: 'Your custom text here' };
    this.edit = null;                                    // the edit window's text ("\r\n" for a new line)
  }

  setParameter(k, v) {
    if (k === 'text') {
      this.text = this.fields.text = v.replaceAll('<br>', '\n');
      if (this.made) this.edit = this.text;
    } else if (k === 'numLines') this.lines = atoi(v);
    else super.setParameter(k, v);
  }

  setup() { super.setup(); this.edit = this.text; }
  getText() { return this.edit.replaceAll('\n', '<br>'); }   // (the "\r" stays)
  readControl() { if (this.made) this.fields.text = this.getText(); }
  defaultOutput() { return (this.made ? this.getText() : this.text) || 'Your custom text here'; }
  requirement() { return this.enabled && !this.edit ? 'You must enter text to continue.' : null; }
  write() { return writeString(this.made ? this.getText() : ''); }
  read(r) { this.setParameter('text', r.string()); }
}

class Link extends Control {
  constructor(w, sep) {
    super(w, sep);
    this.kind = 'link'; this.text = ''; this.address = '';
    this.fields = { address: 'Your custom link address here', text: 'Your custom link text here' };
  }

  setParameter(k, v) {
    if (k === 'text' || k === 'address') this[k] = this.fields[k] = v;
    else super.setParameter(k, v);
  }

  readControl() {
    if (this.made && this.address && !this.address.startsWith('http://')) {
      this.address = `http://${this.address}`;           // "https://", "mailto:" as well [ORIG-BUG OB-627]
    }
    this.fields.text = this.text;
    this.fields.address = this.address;
  }

  defaultOutput() {
    this.readControl();
    return `<a href="${this.address || 'Your custom link address here'}">${this.text || 'Your custom link text here'}</a>`;
  }

  requirement() {
    if (this.enabled && !this.text) return 'You must enter text for your web link to continue.';
    if (this.enabled && !this.address) return 'You must enter an address for your web link to continue.';
    return null;
  }

  write() { this.readControl(); return concat([writeString(this.text), writeString(this.address)]); }
  read(r) { this.setParameter('text', r.string()); this.setParameter('address', r.string()); }
}

class Choice extends Control {
  constructor(w, sep) { super(w, sep); this.kind = 'choice'; this.label = ''; this.index = 0; this.labels = []; this.values = []; }

  setParameter(k, v) {
    if (k === 'label') this.label = this.fields.label = v;
    else if (k === 'choices') this.parse(v);
    else super.setParameter(k, v);
  }

  // "Small|400,Medium|500,Large|600:1", ":n" the default, from 1.  Three entries at least; without the ":n" the
  // last one stays without its value (no template's is)
  parse(s) {
    const labels = ['', '', ''], values = ['', '', ''];
    let n = 0, colon = 0;
    const put = (a, v) => { while (a.length <= n) a.push(''); a[n] = v; };
    for (;;) {
      const bar = s.indexOf('|');
      if (bar < 0) {
        const d = s && colon !== -1 ? atoi(s) : 0;
        this.index = !s || colon === -1 || n < d ? 0 : d - 1;
        break;
      }
      put(labels, s.slice(0, bar));
      s = s.slice(bar + 1);
      let end = s.indexOf(',');
      if (end < 0) end = colon = s.indexOf(':');
      if (end < 0) break;
      put(values, s.slice(0, end));
      s = s.slice(end + 1);
      n++;
    }
    this.labels = labels; this.values = values;
  }

  chosen() { return this.values[this.index] ?? ''; }
  readControl() { this.fields.choice = this.chosen(); }
  defaultOutput() { return this.chosen(); }
  write() { return i32(this.index); }
  read(r) { this.index = r.i32(); }
}

class Image extends Control {
  constructor(w, sep) { super(w, sep); this.kind = 'image'; this.path = ''; this.link = ''; this.shown = ''; }

  setParameter(k, v) {
    if (k === 'source') {
      this.path = isAbsolute(v) ? v : `${this.w.directory}\\${v}`;
      this.fields.source = v;
    } else if (k === 'petzPickerLink') this.link = v;
    else super.setParameter(k, v);
  }

  setup() { super.setup(); this.shown = this.path; }

  readControl() {
    if (this.made) this.path = this.shown;
    this.fields.source = getFilename(jpegName(this.path));
  }

  defaultOutput() { this.readControl(); return this.fields.source; }
  filepath() { return this.made ? this.shown : own(this.fields, 'source') ?? ''; }

  requirement() {
    return this.enabled && getDirectory(this.shown).endsWith('_default_') ? 'You must select an image to continue.' : null;
  }

  prepublish() {
    if (this.link || !this.enabled) return;
    this.readControl();
    if (getExtension(this.path).toLowerCase() !== 'bmp') return;
    const to = `${APP}\\temp\\${getFilename(jpegName(this.path))}`;
    this.w.temp.set(to, ['jpeg', this.path]);            // "cjpeg -quality 95"
    this.path = to;
  }

  publishFiles() {
    if (!this.enabled || this.link) return [];
    this.path = jpegName(this.path);
    return [this.path];
  }

  write() { this.readControl(); return writeString(this.path); }

  read(r) {
    const v = r.string();
    if (this.w.exists(v)) { this.setParameter('source', v); this.shown = this.path; }
  }
}

class PetPicker extends Control {
  constructor(w, sep) {
    super(w, sep);
    this.kind = 'picker'; this.publish = false; this.imageLink = ''; this.saved = ''; this.ply = '';
    this.pet = MY_PET; this.picked = false;
    this.parts = [];                                     // PlayerFileGenerator: never emptied [ORIG-BUG OB-626]
    this.fields = { numPets: '0', petName: MY_PET, filename: 'My_Pet' };
  }

  setParameter(k, v) {
    if (k === 'publish') this.publish ||= v.toUpperCase() === 'TRUE';
    else if (k === 'imageLink') this.imageLink = v;
    else super.setParameter(k, v);
  }

  setup() {
    super.setup();
    this.fields.numPets = String(this.w.pets().length);
    this.select(this.saved);
  }

  select(name) { if (this.w.pets().includes(name)) { this.pet = name; this.picked = true; } }

  readControl() {
    if (this.made) { this.fields.petName = this.pet; this.fields.filename = toUnderscores(this.pet); }
  }

  defaultOutput() { return this.made ? this.pet : this.fields.petName; }
  requirement() { return this.enabled && !this.picked ? 'You must pick a pet to continue.' : null; }

  chosen() {
    const name = this.made ? this.pet : this.saved;
    return name === MY_PET ? '' : name;
  }

  previewRequirement() {
    return this.publish && this.enabled && !this.chosen() ? 'You must pick a featured pet before previewing.' : null;
  }

  prepublish() {
    if (!this.enabled || !this.publish || !this.chosen()) return;
    const name = this.chosen(), img = this.imageLink ? this.w.control(this.imageLink) : null;
    this.ply = `${APP}\\temp\\${toUnderscores(name)}.ply`;
    const wall = img instanceof Image && img.enabled ? img.filepath() : '';
    for (const [kind, path] of [['pet', `${APP}\\Adopted Petz\\${name}.pet`], ['wallpaper', wall]]) {
      if (!path) continue;
      if (!this.w.exists(path)) { this.w.messages.push(0x3A); return; }   // (the .ply of before stays, if there is one)
      this.parts.push([kind, path]);
    }
    this.w.temp.set(this.ply, ['ply', [...this.parts]]);
  }

  publishFiles() { return this.ply ? [this.ply] : []; }   // the last one made, also when switched off since

  write() {
    if (!this.made || !this.picked) return writeString(NO_PET);
    this.readControl();
    return writeString(this.defaultOutput());
  }

  read(r) {
    const name = r.string();
    if (name === NO_PET) return;
    if (this.made) this.select(name);
    else { this.saved = this.fields.petName = name; this.fields.filename = toUnderscores(name); }
  }
}

// ControlEnabler: the check box over the controls up to </ENABLE_GROUP>
class Group extends Control {
  constructor(w, sep) { super(w, sep); this.kind = 'group'; this.on = false; this.text = ''; this.members = []; }

  setParameter(k, v) {
    if (k === 'text') this.text = v;
    else if (k === 'enabled') { if (v === 'TRUE' || v === 'FALSE') this.setEnabled(v === 'TRUE'); } else super.setParameter(k, v);
  }

  setEnabled(on) { this.on = on; for (const c of this.members) c.setEnabled(on); }   // its members only
  add(c) { this.members.push(c); c.setEnabled(this.on); }
  write() { return i32(+this.on); }
  read(r) { this.setEnabled(r.i32() !== 0); }
}

const KINDS = new Map([                                  // tag -> class, its parameters, its closing tag
  [INSTRUCTION, [Instruction, ['style', 'text', 'indent'], 0]],
  [TEXT, [Text, ['name', 'text', 'numLines'], 12]],
  [PETZ_PICKER, [PetPicker, ['name', 'publish', 'imageLink'], 13]],
  [CHOICE, [Choice, ['name', 'label', 'choices'], 14]],
  [IMAGE, [Image, ['name', 'source', 'petzPickerLink'], 15]],
  [LINK, [Link, ['name', 'text', 'address'], 18]],
  [ENABLE_GROUP, [Group, ['text', 'enabled'], 0]],
]);

// ---- the template file: TemplateParser; `s` is the line being read, cut from the left as it goes
class Parser {
  constructor(text) {
    this.rows = text.replaceAll('\r\n', '\n').split('\n');
    if (this.rows.at(-1) === '') this.rows.pop();
    this.at = 0; this.s = '';
  }

  line() {
    if (this.at >= this.rows.length) { this.s = ''; return false; }
    this.s = this.rows[this.at++];
    return true;
  }

  tagType(k) {
    const s = this.s, n = s.length;
    for (const [t, tag] of TAGS.entries()) {
      let j = 0;
      for (; j < tag.length; j++) {
        if (k + 1 + j >= n) return -1;
        if (s[k + 1 + j] !== tag[j]) break;
      }
      if (j === tag.length && k + 1 + j < n && ' \t>'.includes(s[k + 1 + j])) return t;
    }
    return -1;
  }

  anyTag(k = 0) {                                        // -> [type, place]
    for (;; k++) {
      k = this.s.indexOf('<', k);
      if (k < 0) return [-1, -1];
      const t = this.tagType(k);
      if (t !== -1) return [t, k];
    }
  }

  nextTag() {
    for (;;) {
      const r = this.anyTag();
      if (r[0] !== -1 || !this.line()) return r;
    }
  }

  findTag(want) {
    for (let k = 0; ;) {
      const [t, at] = this.anyTag(k);
      if (t === want) return at;
      if (t !== -1) k = at + 1 + TAGS[t].length;
      else if (!this.line()) return -1;
      else k = 0;
    }
  }

  trimToEnd(k) {
    for (;; k = 0) {
      const e = this.s.indexOf('>', Math.max(k, 0));
      if (e >= 0) { this.s = this.s.slice(e + 1); return; }
      if (!this.line()) return;
    }
  }

  quoted(k) {                                            // -> [text, the closing quote, the '>']
    let q = this.s.indexOf('"', k);
    while (q < 0 && this.line()) q = this.s.indexOf('"');
    k = q + 1;
    let gt = this.s.indexOf('>'), out = '';
    if (k === this.s.length) {
      if (!this.line()) return ['', -1, gt];
      gt = this.s.indexOf('>');
      k = 0;
    }
    q = this.s.indexOf('"', k);
    while (q < 0) {
      out = `${trimRight(out + this.s.slice(k))} `;
      if (!this.line()) return [out, q, gt];
      this.s = trimLeft(this.s);
      gt = this.s.indexOf('>'); k = 0; q = this.s.indexOf('"');
      if (gt !== -1 && gt < q) return [out, q, gt];
    }
    while (this.s[k] === ' ' || this.s[k] === '\t') k++;
    return [out + this.s.slice(k, q), q, gt];
  }

  parameters(names) {                                    // -> [[name, value]], or null
    const out = [];
    let gt = this.s.indexOf('>'), k = 0;
    for (;;) {
      let at = -1, name = '';
      for (;;) {
        for (const n of names) {
          const p = this.s.indexOf(n, Math.max(k, 0));
          if (p >= 0 && (at < 0 || p < at)) { at = p; name = n; }
        }
        if (at >= 0) break;
        if (gt !== -1) { this.trimToEnd(k); return out; }
        if (!this.line()) return null;
        gt = this.s.indexOf('>'); k = 0;
      }
      if (gt !== -1 && gt < at) { this.trimToEnd(k); return out; }
      const eq = this.s.indexOf('=', at + name.length);
      if (eq < 0) return null;
      let v;
      [v, k, gt] = this.quoted(eq);
      out.push([name, v]);
    }
  }

  value(end) {                                           // up to the closing tag
    let out = '';
    for (;;) {
      const [t, k] = this.anyTag();
      if (t === end) {
        out = trimRight(out + trim(this.s.slice(0, k)));
        this.trimToEnd(k);
        return out;
      }
      if (t !== -1) throw new Error('Invalid tag found'); // PORT: the original's box comes for ever
      const part = trim(this.s);
      if (part) out += `${part}\n\t\t`;
      if (!this.line()) return null;
    }
  }
}

function readTemplate(w, text) {
  const p = new Parser(text), pages = [], files = [];
  if (!p.line() || trimRight(p.s) !== HEADER || !p.line()) throw new Error('Corrupt Template File');
  for (;;) {
    const [t, k] = p.nextTag();
    if (t === -1) return [pages, files];
    if (t === PAGE) pages.push(readPage(w, p));
    else if (t === DEFINE_FILE) {
      const v = p.parameters(['name']);
      if (v?.length) {
        if (v[0][1] !== 'MAIN') files.push(v[0][1]);
        p.findTag(END_DEFINE_FILE);
        p.trimToEnd(0);
      }
    } else p.trimToEnd(k);                               // PORT: the original finds the same tag for ever
  }
}

function readPage(w, p) {
  const page = [];
  let group = null, sep = 0;
  p.trimToEnd(p.findTag(PAGE));
  for (;;) {
    const [t, k] = p.nextTag();
    if (t === -1) throw new Error('Corrupt Template File');   // PORT: the original never comes back
    if (t === END_PAGE) { p.trimToEnd(k); return page; }
    if (t === SEPARATOR) { sep++; p.trimToEnd(k); continue; }
    if (t === END_ENABLE_GROUP) { group = null; p.trimToEnd(k); } else if (KINDS.has(t) && !(t === ENABLE_GROUP && group)) {
      const [Kind, params, end] = KINDS.get(t), c = new Kind(w, sep);
      for (const [n, v] of p.parameters(params) ?? []) c.setParameter(n, v);
      if (end) c.value = p.value(end) ?? '';
      page.push(c);
      if (t === ENABLE_GROUP) group = c;
      else group?.add(c);
    } else p.trimToEnd(k);                               // PORT: as above
    sep = 0;
  }
}

// ---- the wizard
class SessionReader {
  constructor(d) { this.d = d; this.p = 0; }

  i32() {
    if (this.p + 4 > this.d.length) throw new Error('short session file');
    const v = new DataView(this.d.buffer, this.d.byteOffset).getInt32(this.p, true);
    this.p += 4;
    return v;
  }

  string() {
    const n = this.i32();
    if (n < 0 || this.p + n > this.d.length) throw new Error('short session file');
    this.p += n;
    return toText(this.d.subarray(this.p - n, this.p));
  }
}

export const sessionTemplate = (d) => new SessionReader(d).string();

// WizardController.  host: exists(path), pets() (the names of "Adopted Petz\\*.pet" in the folder's order), text(path)
// (a template's bytes), files(path) (everything under a template's folder, relative to it).  template:
// "templates\\X\\X.html", or null with the session's bytes
export class Wizard {
  constructor(host, sessionPath, template = null, session = null) {
    this.host = host; this.temp = new Map(); this.messages = [];
    const r = session ? new SessionReader(session) : null;
    this.template = r ? r.string() : template;
    this.directory = `${APP}\\${getDirectory(this.template)}`;
    const name = getFilename(allButExtension(sessionPath));
    this.main = `${APP}\\Web\\${name}\\${name}.html`;
    [this.pages, this.defined] = readTemplate(this, toText(host.text(this.template)));
    this.outputPath = this.main; this.index = 0;
    if (r) {
      for (const c of this.controls()) c.read(r);
      this.outputPath = r.string();
    }
    this.show();
  }

  pets() { return this.host.pets(); }
  exists(path) { return this.temp.has(path) || this.host.exists(path); }
  controls() { return this.pages.flat(); }
  control(name) { return this.controls().find((c) => c.name === name) ?? null; }

  lookup(sym) {                                          // null: not found
    const dot = sym.indexOf('.'), c = this.control(dot < 0 ? sym : sym.slice(0, dot)), field = dot < 0 ? '' : sym.slice(dot + 1);
    return !c ? null : field ? own(c.fields, field) : c.output();
  }

  // the sheet: the template's pages and the publish step (DIALOG 256)
  show() { for (const c of this.pages[this.index] ?? []) if (!c.made) c.setup(); }

  next() {                                               // -> a message, or null
    if (this.index >= this.pages.length) return null;
    const m = this.pageRequirement();
    if (m) return m;
    this.index++;
    this.show();
    return null;
  }

  pageRequirement() {
    for (const c of this.pages[this.index] ?? []) { const m = c.requirement(); if (m) return m; }
    return null;
  }

  back() { if (this.index > 0) this.index--; }
  templateName() { return getFilename(allButExtension(this.template)); }
  session() { return concat([writeString(this.template), ...this.controls().map((c) => c.write()), writeString(this.outputPath)]); }

  previewRequirement() {
    for (const c of this.controls()) { const m = c.previewRequirement(); if (m) return m; }
    return null;
  }

  preview() { this.temp = new Map(); return this.writeFiles(getFilename(this.main)); }

  // -> [[message or STRING id, box type]], in order
  checkOutput() {
    const p = this.outputPath, out = [];
    if (!p) return [['You must select an output directory to continue.', 0]];
    if (!['html', 'htm'].includes(getExtension(p))) out.push([0x29, 0x24]);
    if (!validFilename(getFilename(p))) out.push([0x2B, 0x14]);
    else if (this.host.exists(p)) out.push([0x30, 0x124]);
    return out;
  }

  finish() { this.main = this.outputPath; return this.writeFiles(getFilename(this.main)); }

  // -> Map path in the folder -> ['copy', path] | ['jpeg', path] | ['ply', parts] | ['text', bytes], in the order written
  writeFiles(pageName) {
    for (const c of this.controls()) c.prepublish();
    const files = this.mediaFiles().map((n) => `${this.directory}\\${n}`), out = new Map();
    for (const c of this.controls()) files.push(...c.publishFiles());
    for (const f of files) {
      if (!this.exists(f)) break;                        // it ends at one that is not there [ORIG-BUG OB-628]
      const inside = f.startsWith(`${this.directory}\\`) && !f.includes('\\_default_\\');
      put(out, inside ? f.slice(this.directory.length + 1) : getFilename(f), this.temp.get(f) ?? ['copy', f]);
    }
    put(out, pageName, ['text', this.pageText()]);
    return out;
  }

  mediaFiles() {
    return this.host.files(getDirectory(this.template)).filter((n) => !(!n.includes('\\') && n.endsWith('.html'))
      && !['_preview_', '_default_'].includes(n.split('\\')[0]));
  }

  // the lines from the first DEFINE_FILE on, {name} and {name.field} filled in; the template's others are not written
  pageText() {
    const p = new Parser(toText(this.host.text(this.template)));
    let out = '';
    p.line();
    p.findTag(DEFINE_FILE);
    p.parameters(['name']);
    for (;;) {
      let [t, k] = p.anyTag();
      while (t !== -1 && t !== END_DEFINE_FILE) [t, k] = p.anyTag(k + 1 + TAGS[t].length);
      if (t === END_DEFINE_FILE) break;
      out += `${this.fillLine(p.s)}\n`;
      if (!p.line()) break;
    }
    return toBytes(out.replaceAll('\n', '\r\n'));        // (text mode)
  }

  fillLine(s) {
    let out = '';
    for (let k = 0; k < s.length; k++) {
      if (s[k] !== '{') { out += s[k]; continue; }
      const [name, end] = readVariable(s, k);            // (no '}': the rest of the line is the name)
      if (name) { out += this.lookup(name) ?? ''; k = end; }
    }
    return out;
  }
}

function put(out, name, spec) {                          // over a file of the same name (Windows: any case)
  for (const n of out.keys()) if (n.toLowerCase() === name.toLowerCase()) { out.set(n, spec); return; }
  out.set(name, spec);
}

// ---- the player's file: "\0plyHed\0", s32 the file's size, s32 count, then name NUL s32 size each; every file
// followed by "\0plySep\0"; "\0plyEOF\0"
const mark = (s) => toBytes(`\0${s}\0`);
const PLY_HED = mark('plyHed'), PLY_SEP = mark('plySep'), PLY_EOF = mark('plyEOF');

export function plyBytes(files) {
  const names = files.map(([n]) => toBytes(n));
  const size = files.reduce((n, [, b], k) => n + b.length + names[k].length + 13, 0x18);
  return concat([PLY_HED, i32(size), i32(files.length), ...files.flatMap(([, b], k) => [names[k], new Uint8Array(1), i32(b.length)]),
    ...files.flatMap(([, b]) => [b, PLY_SEP]), PLY_EOF]);
}

export function readPly(d) {                             // -> [[name, bytes]]
  const dv = new DataView(d.buffer, d.byteOffset, d.length);
  const at = (p, m) => m.every((v, k) => d[p + k] === v);
  if (d.length < 16 || !at(0, PLY_HED) || dv.getInt32(8, true) <= 0 || dv.getInt32(12, true) <= 0) throw new Error('not a .ply');
  const toc = [];
  let p = 16;
  for (let n = dv.getInt32(12, true); n; n--) {
    const e = d.indexOf(0, p);
    if (e < 0) throw new Error('not a .ply');
    toc.push([toText(d.subarray(p, e)), dv.getInt32(e + 1, true)]);
    p = e + 5;
  }
  const out = toc.map(([name, k]) => {
    if (k < 0 || !at(p + k, PLY_SEP)) throw new Error(`.ply: no separator after ${name}`);
    p += k + 8;
    return [name, d.subarray(p - k - 8, p - 8)];
  });
  if (!at(p, PLY_EOF)) throw new Error('.ply: no end');
  return out;
}

// the parts of a ['ply', parts] -> [[name, bytes]].  load(path) -> bytes; garments(pet bytes) -> the files of the
// worn clothes the player has not got; both may be async
export async function plyFiles(parts, load, garments) {
  const out = [];
  for (const [kind, path] of parts) {
    const b = await load(path);
    if (kind === 'pet') out.push([getFilename(path), b], ...await garments(b));
    else out.push(['wallpaper', b]);
  }
  return out;
}

// ---- the names (TemplateSelector)
// "<template><n>.wiz", the first n free in "Publisher Sessions" (taken: its files), 100 tries
export function defaultSessionName(template, taken = new Set()) {
  const base = allButExtension(getFilename(template));
  let n = 1;
  for (let k = 0; k < 100 && taken.has(`${base}${n}.wiz`); k++) n++;
  return `${base}${n}.wiz`;
}

export const sessionFile = (name) => (validFilename(name) ? setExtension(name, 'wiz') : null);   // null: not a name
