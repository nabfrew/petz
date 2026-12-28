// Spay/Neuter, the Profile dialog with its Pick A Pet menu, the Family Tree window, and WinMenu's owner
// drawing of the pet menus:
import * as PM from './petmodule.js';
import { profileInfo, liveOf, pinfo } from './shellmenu.js';
import { defaultSaved } from './petinit.js';
import { portraitOf } from './headshot.js';
import { needsConfirm, importConfirm } from './petimport.js';

export const SPAY_BASE = 29500, SPAY_END = 30500;
export const MAX_TREE_GEN_SHOWN = 8;                   // _c_MaxTreeGenShown 0x0059A470
export const GEN_BASE = 22000;
export const PINK = [0xF0, 0x9E, 0xB7], BLUE = [0x82, 0xCA, 0xFF];
export const SM_CYMENU = 19, SM_CXMENUCHECK = 13, SM_CYMENUCHECK = 13;      // PORT: GetSystemMetrics
export const SYSTEM_FONT_H = 16;                       // PORT
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

const S = (ob, sid) => ob.petzString(sid).replace(/\\r/g, '\r');
const fmt = (f, ...a) => { let i = 0; return f.replace(/%[sd]/g, () => String(a[i++])); };
const cstr = (b) => { let s = ''; for (const c of b ?? []) { if (!c) break; s += String.fromCharCode(c); } return s; };
const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const has = (x) => x !== null && x !== undefined;

// ----------------------------------------------------------------------------- the menus' pets
// PetzIcons::GetIcon 0x00552CE0 -> a path under assets
export function getIcon(ob, e) {
  const li = e.loadinfo ?? null;
  const flags = li !== null ? li.flags : e.f314 ?? e.flags ?? 1;
  const dog = li !== null ? li.load_type : e.species ?? e.dog ?? 0;
  if ((flags & 0x18 || !(flags & 1)) && (ob.manifest[`${e.module}/BITMAP`] ?? []).includes('1050.bmp')) return `${e.module}/BITMAP/1050.bmp`;
  return `Petz_4/BITMAP/${dog ? 504 : 505}.bmp`;
}

// dwItemData: 4 + GetIsRunaway (its side effect) + 2 when female
export function itemData(e) {
  const b = PM.live(e);
  const fem = b !== null ? b.petzinfo.f5BBA0 : e.petzinfo.female;
  return 4 + (PM.getIsRunaway(e) ? 1 : 0) + (fem ? 2 : 0);
}

// WinMenu::DoWMMeasureItem 0x00476B10, ids 3000..3999 -> [w, h] (the selected one without the margin of
// 10 [ORIG-BUG OB-243])
export function menuItemSize(textW, selected, picture = null) {
  if (!selected || picture === null) return [textW + 10 + SM_CXMENUCHECK, SM_CYMENU];
  return [Math.max(textW, picture[0]) + SM_CXMENUCHECK, SM_CYMENU + picture[1]];
}

// WinMenu::DoWMDrawItem 0x00476DE0, ids 3000..3999 -> the ops
export function menuItemOps([l, t, r, b], data, selected, grayed, picture = null) {
  const ops = [['fill', l, t, r, b, selected ? 'highlight' : 'menu']];
  if (selected && picture !== null) ops.push(['picture', l + Math.max(Math.floor((r - l - picture[0]) / 2), 0), t + SM_CYMENU]);
  const rowB = selected ? t + SM_CYMENU : b, dy = Math.floor((SM_CYMENU - SM_CYMENUCHECK) / 2);
  if (data & 4) ops.push(['fill', l, t + dy - 1, l + SM_CYMENUCHECK + 1, t + dy - 1 + SM_CXMENUCHECK + 2, data & 2 ? 'pink' : 'blue']);
  const gray = !!(grayed && !selected);
  ops.push(['icon', l, t + dy, gray]);
  ops.push(['text', l + SM_CXMENUCHECK + 3, t, rowB, gray, !!selected]);
  if (grayed && selected) ops.push(['dither', l, t, r, b]);
  if (selected && data & 1) ops.push(['runaway', l, t, r, b]);
  return ops;
}

// ----------------------------------------------------------------------------- Spay / Neuter
// DoSpayPetDialog 0x0047D0C0
export function* doSpayPetDialog(ob, k) {
  if (k >= ob.adopted.length) return;
  const e = ob.adopted[k], p = pinfo(ob, e), female = !!p.female;
  if (has(p.pregnancy)) { yield* ob.warnErrMessageBox(0x3B, 0x15AB, 0x15AC); return; }
  if (p.neutered) {
    const s = S(ob, female ? 7148 : 7149);
    yield* ob.warnErrMessageBox(0x3C, 0x15AB, 0x15AC, [s, s]);
    return;
  }
  if (ob.shl.f4D8) return;
  for (const id of [184, 185]) {
    ob.shl.f4D8 += 1;
    ob.dlg.f34 += 1;
    const yes = yield { kind: 'dialog', id, name: e.name, female, ...(id === 184 ? { portrait: portraitOf(e) } : {}) };
    ob.shl.f4D8 -= 1;
    if (!yes) return;
  }
  if (has(e.petzinfo)) e.petzinfo.neutered = 1;
  const b = liveOf(ob, e);
  if (b !== null) b.petzinfo.f5BBA1 = 1;
}

// ----------------------------------------------------------------------------- the Family Tree
const ancestry = (ob, e) => pinfo(ob, e).ancestry;
export const treeGenerations = (anc) => Math.min(anc.i2c, MAX_TREE_GEN_SHOWN);

// ProfilePickGenerations' popup
export function generationItems(ob, anc) {
  const items = [];
  for (let i = 0; i < treeGenerations(anc); i++) {
    items.push({ id: GEN_BASE + i, text: i === 0 ? S(ob, 7004) : fmt(S(ob, 7005), i + 1), checked: false, disabled: i === 0, sub: null });
  }
  return items.length > 1 ? items.slice(1) : items;
}

// DownloadInfo_GetBreedDisplayName 0x00537470(name, -1)
const breedDisplay = (ob, breed) => ob.downloads.petz.find((d) => d.breed === breed)?.display ?? breed;
const nul = (s) => s || '(null)';

// DrawNextNode 0x00482470's data (a mixed ancestor's breed is its primary one [ORIG-BUG OB-242])
export function treeNode(ob, anc, gens) {
  const d = ob.localtime(anc.i14 || anc.i18);
  const date = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  const k = ob.adopted.findIndex((e) => has(e.loadinfo) && sameBytes(e.loadinfo.guid, anc.guid));
  let s;
  if (k >= 0) {
    const e = ob.adopted[k];
    s = [e.name, PM.getBreedText(ob, e), date, cstr(pinfo(ob, e).text)];
  } else s = [nul(cstr(anc.name)), nul(breedDisplay(ob, cstr(anc.breed))), date, nul(cstr(anc.adopter))];
  const node = { text: s.join('\n'), pet: k, female: !!(anc.flags & 2), parents: null };
  if (k >= 0) node.portrait = portraitOf(ob.adopted[k]);
  if (has(anc.parent0) && gens > 0) {
    node.parents = [anc.parent0, anc.parent1].map((q) => (has(q) ? treeNode(ob, q, gens - 1) : null));   // PORT: a missing father
  }
  return node;
}

// DoFamilyTree 0x00482C80 up to its message loop
export function familyTree(ob, e, requested) {
  const anc = ancestry(ob, e), gens = Math.min(anc.i2c, requested);
  return { gens, rect: [...ob.dlg.f14], root: treeNode(ob, anc, gens - 1) };
}

// TreeWndProc 0x00482670's statics and scrolling
export class TreeView {
  constructor(gens, textH = 4 * SYSTEM_FONT_H) {
    this.half = Math.floor((textH + 20 + 90) / 2);
    this.gens = gens;
    this.total = [gens * 209 - 21, (1 << (gens - 1)) * this.half * 2 + 120];
    this.cur = [-1, 0];
    this.page = [0, 0];
    this.max = [0, 0];
  }

  // WM_SIZE: a later one leaves the positions where they are [ORIG-BUG OB-241]
  size(w, h) {
    this.page = [w, h];
    this.max = [this.total[0] - w, this.total[1] - h];
    if (this.cur[0] === -1) this.cur = [0, Math.trunc(this.max[1] / 2) + 0];
  }

  // WM_HSCROLL (0) / WM_VSCROLL (1), SB_*
  scroll(axis, code, pos = 0) {
    let c = this.cur[axis];
    if (code <= 1) c += code ? 3 : -3;
    else if (code <= 3) c += code === 3 ? this.page[axis] : -this.page[axis];
    else if (code <= 5) c = pos & 0xFFFF;
    else if (code === 6) c = 0;
    else if (code === 7) c = this.max[axis];
    this.cur[axis] = Math.max(Math.min(c, this.max[axis]), 0);
  }

  // SetScrollInfo -> [shown, the thumb's position]
  bar(axis) {
    const top = this.total[axis] - this.page[axis] + 1;
    return [top > 0, Math.max(0, Math.min(this.cur[axis], top))];
  }
}

// WM_PAINT over the whole client area, in client coordinates
export function treeOps(view, root) {
  const [ox, oy] = view.cur, [w, h] = view.page, ops = [];
  const node = (n, x, y, gens) => {
    const l = x - 59, t = y - 45;                      // DrawPetzInfo 0x00482120
    if (l < w && t < h && l + 118 > 0 && t + 2 * view.half > 0) {
      ops.push(['picture', x - 54, y - 40, n.pet], ['box', l, t, n.female ? 'pink' : 'blue'], ['text', x, y + 50, n.text]);
      if (n.portrait) Object.defineProperty(ops[ops.length - 3], 'portrait', { value: n.portrait });
    }
    if (n.parents === null) return;
    const d = view.half * (1 << (gens - 1)), x0 = x + 59;        // DrawPetzGrid 0x004822F0
    if (x0 < w && y - d < h && x0 + 90 > 0 && y + d > 0) {
      ops.push(['line', x0, y, x0 + 45, y, x0 + 45, y - d, x0 + 90, y - d], ['line', x0 + 45, y, x0 + 45, y + d, x0 + 90, y + d]);
    }
    n.parents.forEach((q, i) => { if (q !== null) node(q, x + 209, i ? y + d : y - d, gens - 1); });
  };
  node(root, 0x5E - ox, Math.floor(view.total[1] / 2) - 40 - oy, view.gens - 1);
  return ops;
}

// ----------------------------------------------------------------------------- the Profile
// ProfilePickPet 0x00481D30
export function profilePickItems(ob) {
  return ob.adopted.map((e) => ({ id: e.id, text: fmt(S(ob, 7001), e.name, PM.getBreedText(ob, e)), disabled: false,
    icon: itemData(e), bmp: getIcon(ob, e), module: e.module, portrait: portraitOf(e) }));
}

function setComment(ob, e, text) {
  const c = { ...pinfo(ob, e).comment, text: Uint8Array.from(text, (ch) => { const x = ch.charCodeAt(0); return x < 256 ? x : 63; }) };
  if (has(e.petzinfo)) e.petzinfo.comment = c;
  const b = liveOf(ob, e);
  if (b !== null) {
    if (!has(b.petzinfo.saved)) b.petzinfo.saved = defaultSaved(b);
    b.petzinfo.saved.comment = c;
  }
}

const closeTree = (ob) => ob.reg.set('Family Tree Position', [...ob.dlg.f14]);

// DoPetProfileDialog 0x004840B0
export function* doPetProfileDialog(ob, k) {
  const { shl, dlg } = ob;
  if (k >= ob.adopted.length || shl.f4D8) return;
  shl.f4D8 = 1;
  if (needsConfirm(ob.adopted[k])) yield* importConfirm(ob, ob.adopted[k]);
  dlg.f34 += 1;
  const comments = new Map();                          // AllCommentInfo
  let seq = 0, tree = null, ans;
  for (;;) {                                           // WM_INITDIALOG
    const e = ob.adopted[k];
    const [title, info] = profileInfo(ob, k);
    let shown = comments.get(k) ?? cstr(pinfo(ob, e).comment.text);
    seq += 1;
    let picked = null;
    while (picked === null) {
      ans = (yield { kind: 'dialog', id: 183, title, comment: shown, info, seq, tree, portrait: portraitOf(e) }) ?? null;
      const obj = ans !== null && typeof ans === 'object';
      const cmd = obj ? ans.cmd ?? null : null, text = obj ? ans.comment ?? null : ans;
      if (tree !== null && obj && ans.rect) dlg.f14 = [...ans.rect];
      if (text !== null && text !== shown) { shown = String(text); comments.set(k, shown); }
      if (tree !== null && cmd !== 1187) { closeTree(ob); tree = null; }
      if (cmd === null) break;
      if (cmd === 1186) {
        const sid = (yield { kind: 'menu', items: profilePickItems(ob), anchor: [183, 1186] }) ?? null;
        if (sid !== null) picked = PM.adoptedIndex(ob, sid);
      } else if (cmd === 1187 && tree === null) {
        const mid = (yield { kind: 'menu', items: generationItems(ob, ancestry(ob, e)), anchor: [183, 1187] }) ?? null;
        if (mid !== null) tree = familyTree(ob, e, mid - GEN_BASE + 1);
      }
    }
    if (picked === null) break;
    k = picked;
    if (needsConfirm(ob.adopted[k])) yield* importConfirm(ob, ob.adopted[k]);
  }
  if (ans !== null && !(typeof ans === 'object' && ans.id === 2)) {
    for (const j of [...comments.keys()].sort((a, b) => a - b)) setComment(ob, ob.adopted[j], comments.get(j));
  }
  shl.f4D8 -= 1;
}
