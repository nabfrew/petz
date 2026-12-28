// Pet files in and out of the game: Petz > Copy, the watch on "\Adopted Petz\", the imports, DIALOG 167.
// The user's own files are in `ob.disk`; the requests 'savefile' / 'openfile' and filesChanged go with them.
import * as PF from './petfile.js';
import * as PM from './petmodule.js';
import * as OP from './oldpets.js';
import * as SS from './spritesearch.js';
import { identHash } from './petinit.js';
import { xcursor } from './cursorsprite.js';
import { pad, stripUserName, ERR_NAME_EMPTY } from './adoption.js';

export const COPY_BASE = 25000, COPY_END = 26000;
export const IMPORTS = new Map([[20036, 0], [20037, 1], [20038, 2], [20039, 3]]);
export const FOLDER = 'Adopted Petz';
const IDYES = 6;
export const IDNO = 7;
const RADIO_FEMALE = 1207, RADIO_UNKNOWN = 1208;
const STR_PUT_AWAY = [7114, 7115, 7163, 7163], STR_PATTERN = [7159, 7160, 7164, 7164];
const STR_FILTER = [7161, 7162, 7165, 7177], STR_NOTHING = [7111, 7112, 7166, 7178];
export const NO_FILE = '2 = The system cannot find the file specified.\r\n';   // PORT

const S = (ob, sid) => ob.petzString(sid).replace(/\\r/g, '\r');
export const kindOf = (dog) => (dog ? 'Dogz' : 'Catz');
export const has = (store, name) => [...store.keys()].find((k) => k.toLowerCase() === name.toLowerCase()) ?? null;
export const base = (name) => name.slice(name.lastIndexOf('\\') + 1);
export const woExt = (name) => { const b = base(name), k = b.lastIndexOf('.'); return k >= 0 ? b.slice(0, k) : b; };
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xFF);
const cstr = (b) => { let s = ''; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s; };
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const sorted = (m) => PM.fileOrder(m);

// ----------------------------------------------------------------------------- message boxes
// WarnErr::WarningMessageWithShutoff 0x00471460 inside a task
export function* warningBox(ob, err, caption, prologue, flag, args = [], yesno = false) {
  ob.lastClearedError = err;
  if (!(ob.dlg[flag] ?? 1)) return -1;
  const [cap, text] = ob.warnErrText(err, caption, prologue, args);
  ob.shl.f4D8 += 1;
  ob.dlg.f34 += 1;
  const ans = (yield { kind: 'message', caption: cap, text, err, shutoff: true, yesno }) ?? null;
  ob.shl.f4D8 -= 1;
  ob.lastClearedError = err;
  if (ans === null) return yesno ? IDNO : 2;
  if (ans.off) ob.dlg[flag] = 0;
  return ans.id;
}

// WarnErr::SmartMessageBox 0x004716F0
export function* smartBox(ob, text, caption, args = [], yesno = false) {
  let k = 0;
  const t = args.length ? S(ob, text).replace(/%[sd]/g, () => String(args[k++])) : S(ob, text);
  ob.dlg.f34 += 1;
  const ans = yield { kind: 'message', caption: S(ob, caption), text: t, str: text, yesno };
  const obj = ans !== null && typeof ans === 'object';
  return yesno && !obj ? IDNO : obj ? ans.id : 1;
}

// ----------------------------------------------------------------------------- Petz > Copy
// DoCopyPetDialog 0x0047C850(index)
export function* doCopyPetDialog(ob, k) {
  const { shl, dlg } = ob;
  if (k >= ob.adopted.length) return;
  const e = ob.adopted[k];
  const name = e.name;
  shl.f4D8 += 1;
  dlg.f34 += 1;
  let dest = yield { kind: 'savefile', title: 'Select Petz Destination', filter: 'Petz File', file: `${name}.pet`, ext: 'pet', folder: FOLDER };
  if (!dest) { shl.f4D8 -= 1; return; }
  if (!base(dest).includes('.')) dest += '.pet';                     // lpstrDefExt
  if (`${FOLDER}\\${name}.pet`.toLowerCase() === dest.toLowerCase()) {
    yield* ob.warnErrMessageBox(0xD, 0x15A1, 0x15A2, [name]);
    shl.f4D8 -= 1;
    return;
  }
  const inside = dest.includes('\\') && dest.slice(0, dest.lastIndexOf('\\')).toLowerCase() === FOLDER.toLowerCase();
  if (inside && (yield* warningBox(ob, 0x34, 0x15A3, 0x15A4, 'f170', [woExt(dest), name], true)) === IDNO) { shl.f4D8 -= 1; return; }
  const key = has(ob.store, `${name}.pet`);
  if (key === null) yield* ob.warnErrMessageBox(0x12, 0x15A1, 0x15A2, [NO_FILE, name]);
  else if (inside) {
    const file = base(dest);
    ob.store.set(has(ob.store, file) ?? file, ob.store.get(key));
  } else {
    ob.disk.set(has(ob.disk, dest) ?? dest, ob.store.get(key));
    ob.event(null, 'fileSaved', dest, ob.store.get(key).length);
    yield* ob.warnErrMessageBox(0x37, 0x15A5, 0x15A6, [e.loadinfo.load_type === 1 ? 'Dogz 4' : 'Catz 4']);
  }
  shl.f4D8 -= 1;
  if (inside && key !== null) yield* dirChange(ob);
}

// ----------------------------------------------------------------------------- the folder's watch
export function filesChanged(ob) { ob.startTask(dirChange(ob)); }

// DirSpyTask::Handle_WM_USER_DIRCHANGE 0x0048BC80 for "\Adopted Petz\", then the message 0x862
export function* dirChange(ob) {
  yield* updateAdoptedPets(ob);
  if (!ob.shl.f28) return;                            // not in front: warnHeld when it is
  if (ob.dlg.f168) {                                  // 0x862, 1
    ob.dlg.f168 = 0;
    if (ob.lastClearedError === 0x34) ob.lastClearedError = 0;       // just asked for by Petz > Copy
    else yield* warningBox(ob, 0x2F, 0x159C, 0x159D, 'f16B');
  }
  yield* heldWarnings(ob);                            // 0x862, 2 and 3: 0x00473802, 0x004737C8
}

// The game activated: the warnings held back meanwhile (PetzApp_DoWM_ACTIVATEAPP 0x00473DAB)
export function warnHeld(ob) {
  const d = ob.dlg;
  if (d.f168 || d.f169 || d.f16A) ob.startTask(heldWarnings(ob));
}
function* heldWarnings(ob) {
  for (const [held, ...box] of [['f168', 0x2F, 0x159C, 0x159D, 'f16B'], ['f169', 0x45, 0x1588, 0x15B2, 'f174'],
    ['f16A', 0x44, 0x1588, 0x15B2, 'f173']]) {
    if (!ob.dlg[held]) continue;
    ob.dlg[held] = 0;
    yield* warningBox(ob, ...box);
  }
}

// PetzInfo::LoadAnAdoptedPet 0x005548C0 of an "\Adopted Petz\" file -> the LoadInfo (header), the entry, or null
function* load(ob, fname, header) {
  const [e, why] = PM.loadPetFile(ob, fname, header);
  if (e !== null) return e;
  const box = PM.loadFault(ob, fname, why);
  if (box !== null) yield* box;
  return null;
}

// DirSpyTask::UpdateAdoptedPets 0x0048C180
export function* updateAdoptedPets(ob) {
  const found = [];
  ob.liType = new Uint8Array(4).fill(0xFF);              // (OB-590: petmodule.js loadPetFile)
  for (const fname of sorted(ob.store)) {
    if (!fname.toLowerCase().endsWith('.pet')) continue;
    const li = yield* load(ob, fname, true);
    if (li === null) continue;
    if (li.version === PF.VERSION2) {
      const t = OP.checkForValidV2Pet(ob, ob.store.get(fname));
      if (t === -1 || t === 5) {
        ob.dlg[t === -1 ? 'f169' : 'f16A'] = 1;
        PM.moveBadPetzFile(ob, fname, t === -1 ? 'storeInvalid' : 'storeMissing');
        continue;
      }
    }
    li.guid ??= new Uint8Array(16);
    found.push([fname, fname.slice(0, -4), li]);
  }
  const before = ob.adopted.length;
  const dependents = ob.adopted.filter((e) => PM.isDependent(e)).length;
  let failed = 0, changed = false;
  const newGuid = (tag) => identHash(`${tag}:${ob.qpc()}:${ob.adopted.length}`);   // PORT: XGUID_Create
  const add = (e, ownBreed) => {
    const li = e.loadinfo;
    ob.adopted.push(e);
    const d = e.petzinfo.dependent_pet ?? null;
    if (d !== null) {
      const de = PM.dependentLoadEntry(ob, e, e.thumbs[1] ?? null);
      if (!ownBreed) {                                               // [ORIG-BUG OB-291] the mother's breed
        for (const f of ['species', 'module', 'lnz', 'display']) de[f] = e[f];
        for (const f of ['breed', 'path']) de.loadinfo[f] = li[f];
      }
      de.id = de.loadinfo.session_id = ob.newSessionId(3000);
      if ((d.ancestry.parent0 ?? null) !== null) d.ancestry.parent0.guid = li.guid;
      if (ob.adopted.some((x) => same(x.loadinfo?.guid, de.loadinfo.guid))) {
        de.loadinfo.guid = d.ancestry.guid = newGuid(`baby:${de.name}`);
      }
      ob.adopted.push(de);
    }
    ob.dlg.f168 = 1;
  };
  for (const [fname, name, li] of found) {
    let match = -1, i = 0;
    const n = ob.adopted.length;
    for (; i < n; i++) {
      const x = ob.adopted[i];
      if (x.name.toLowerCase() === name.toLowerCase()) match = i;
      if (x.id === li.session_id || same(x.loadinfo?.guid, li.guid)) break;
    }
    if (i < n) {
      if (match === i) continue;
      const e = yield* load(ob, fname, false);                       // a copy under another name [ORIG-BUG OB-290]
      if (e === null) { failed += 1; continue; }
      e.loadinfo.guid = e.petzinfo.ancestry.guid = newGuid(`copy:${name}`);
      e.id = e.loadinfo.session_id = ob.newSessionId(3000);
      e.petzinfo.pod.u9bc = ob.qpc();
      add(e, true);
      changed = true;
      continue;
    }
    const e = yield* load(ob, fname, false);
    if (e === null) { failed += 1; continue; }
    if (match >= 0) {
      let k = 2;
      while (has(ob.store, `${name}${k}.pet`) !== null || ob.adopted.some((x) => x.name.toLowerCase() === `${name}${k}`.toLowerCase())) k += 1;
      e.name = `${name}${k}`;
      e.loadinfo.name = pad(e.name, 256);
      e.petzinfo.ancestry.name = enc(e.name);
    }
    add(e, false);
    changed = true;
  }
  OP.fixUpV2(ob, true);
  const even = before === ob.adopted.length && found.length - failed === ob.adopted.length - dependents;
  if (even && !changed) return;
  if (!even) ob.dlg.f168 = 1;
  PM.saveAdoptedPets(ob);
  ob.event(null, 'voiceRebuildPetNames');
}

// ----------------------------------------------------------------------------- imports
// PetzInfo::CheckForValidV3Pet 0x00555FB0 -> the type (1 dog, 0 cat), -1, or 5: the breed is not installed
export function checkForValidV3Pet(ob, data) {
  let li, r = -1;
  try { li = PF.readLoadinfo(data); } catch { return 5; }            // PORT: shorter than a LoadInfo
  if (li.version === PF.VERSION3 && PF.loadinfoChecksum(li) === li.loadinfo_checksum) {
    try { if (PF.petzinfoChecksum(PF.readPet(data).petzinfo) === li.petzinfo_checksum) r = li.load_type; } catch { r = -1; }
  }
  const breed = cstr(li.breed).toLowerCase();
  return ob.downloads.petz.some((d) => d.breed.toLowerCase() === breed && d.dog === li.load_type) ? r : 5;
}

// ImportAPetz3 0x00541210
export function* importAPetz3(ob, path, dog, tell, check, count) {
  const data = ob.disk.get(path);
  if (check) {
    const t = checkForValidV3Pet(ob, data);
    if (t === -1) {
      if (tell) { yield* smartBox(ob, 7179, 7103, [path]); return; }
    } else if (t === 5) { yield* smartBox(ob, 7174, 7103, [path]); return; }
    else if (ob.shl.f278 !== 2 && ob.shl.f278 !== t) { yield* smartBox(ob, 7168, 7103, [kindOf(t), kindOf(ob.shl.f278 === 1)]); return; }
    dog = t === 1;
  }
  let title = base(path);
  const name = woExt(title);
  ob.dlg.f34 += 1;
  if (!(yield { kind: 'dialog', id: 192, name, what: kindOf(dog) })) return;
  for (let k = 1; has(ob.store, title) !== null; k++) title = `${name}${k}.pet`;
  ob.store.set(title, data);
  count[0] += 1;
}

// The importer of a kind, of one file
export function* importFile(ob, kind, path, dog, tell, check, count) {
  if (kind === 0) yield* OP.importADog(ob, path.slice(0, path.lastIndexOf('\\') + 1), tell, count);
  else if (kind === 1) yield* OP.importACat(ob, path, tell, count);
  else yield* (kind === 2 ? OP.importAPetz2 : importAPetz3)(ob, path, dog, tell, check, count);
}

// DoGetUserNameIfNeededDialog 0x00480770
export function* userNameDialog(ob) {
  const shl = ob.shl;
  if ((shl.f240 && shl.f240 !== S(ob, 7170)) || shl.f4D8) return;
  shl.f4D8 = 1;
  let user = shl.f240;
  ob.dlg.f34 += 1;
  for (;;) {
    const ans = yield { kind: 'dialog', id: 189, user };
    if (ans === null || ans === undefined) break;
    user = stripUserName(ans.slice(0, 0xFF));
    if (user) { shl.f240 = user; break; }
    yield* ob.warnErrMessageBox(ERR_NAME_EMPTY, 0x158B, 0x1589);
  }
  shl.f4D8 -= 1;
}

const fits = (name, pat) => (pat.startsWith('*') ? name.endsWith(pat.slice(1)) : name === pat);

// ImportAnyPetz 0x00541540(type, manual)
export function* importAnyPetz(ob, kind, manual = false) {
  const shl = ob.shl;
  const n = [];
  SS.getHostList(SS.areaHost(ob.run), n, new SS.PetzMatch(), SS.F_ALL, ob.run);
  if (n.length) { yield* smartBox(ob, STR_PUT_AWAY[kind], 7116); return 0; }
  yield* userNameDialog(ob);
  shl.f4D8 += 1;
  const count = [0];
  let pick = 1137;
  if (!manual) {
    ob.dlg.f34 += 1;
    const ans = yield { kind: 'dialog', id: 168, type: kind };
    pick = ans ? ans.id : 2;
  }
  if (pick === 2) { shl.f4D8 -= 1; return 0; }
  if (pick === 1137) {
    const path = (yield { kind: 'openfile', title: '', filter: S(ob, STR_FILTER[kind]).split('@')[0], file: S(ob, STR_PATTERN[kind]), to: 'disk' }) ?? null;
    if (path !== null) {
      yield* importFile(ob, kind, path, false, true, kind >= 2, count);
    }
    shl.f4D8 -= 1;
    return count[0];
  }
  for (const path of sorted(ob.disk)) {
    if (!fits(base(path).toLowerCase(), S(ob, STR_PATTERN[kind]).toLowerCase())) continue;
    let t = 0;
    if (kind >= 2) {
      t = (kind === 3 ? checkForValidV3Pet : OP.checkForValidV2Pet)(ob, ob.disk.get(path));
      if ((t !== 0 && t !== 1) || (shl.f278 !== 2 && shl.f278 !== t)) continue;
    }
    yield* importFile(ob, kind, path, t === 1, false, false, count);
  }
  shl.f4D8 -= 1;
  if (count[0] === 0 && (yield* smartBox(ob, STR_NOTHING[kind], 7110, [], true)) === IDYES) return yield* importAnyPetz(ob, kind, true);
  return count[0];
}

// DoWMCommand's 20036 .. 20039 (0x0047452E .. 0x004746DB)
export function* doImport(ob, id) {
  const kind = IMPORTS.get(id);
  if ((yield* importAnyPetz(ob, kind)) <= 0) return;
  if (kind >= 2) {
    yield* updateAdoptedPets(ob);
    ob.dlg.f168 = 0;
    xcursor(ob.run).jumpCutToCursor(0, true);            // 0x004746A8
    yield* heldWarnings(ob);                             // (0x862, 2 and 3 are still there: moved files)
  } else ob.event(null, 'voiceRebuildPetNames');
}

// ----------------------------------------------------------------------------- DIALOG 167
export const needsConfirm = (e) => !!e.loadinfo && !!(e.loadinfo.flags & 0xC00);

// ImportConfirmDlgProc 0x00541E00 on DIALOG 167 or 171 -> 6 male, 7 female, 2 Cancel / Esc
export function* sexDialog(ob, id, name, dog) {
  ob.dlg.f34 += 1;
  for (;;) {
    const r = (yield { kind: 'dialog', id, name, what: kindOf(dog) }) ?? null;
    if (r === null) return 2;
    if (r === 0) { yield* ob.warnErrMessageBox(0x3D, 0x1588, 0x1589); continue; }
    if (r === RADIO_UNKNOWN) return (ob.rng.rand() >> 2) % 100 > 0x31 ? IDNO : IDYES;
    return r === RADIO_FEMALE ? IDNO : IDYES;
  }
}

// ImportConfirmDlgProc 0x00541E00 before a pet comes out or shows its Profile
export function* importConfirm(ob, e) {
  const female = (yield* sexDialog(ob, 167, e.name, e.loadinfo.load_type === 1)) === IDNO;
  e.loadinfo.flags = (e.loadinfo.flags & ~0xC00) >>> 0;
  e.f314 = e.loadinfo.flags;
  const p = e.petzinfo;
  p.female = female ? 1 : 0;
  p.ancestry = { ...p.ancestry, flags: (p.ancestry.flags & ~2) | (female ? 2 : 0) };
}

// petcase.js loadPetz with needsConfirm(e): the dialog, then DLLNew and the rest
export function* confirmAndLoad(ob, e, loadIt) {
  yield* importConfirm(ob, e);
  loadIt();
}

// ----------------------------------------------------------------------------- WM_COMMAND
export function* doCommand(ob, id) {
  if (id >= COPY_BASE && id < COPY_END) { yield* doCopyPetDialog(ob, id - COPY_BASE); return true; }
  if (IMPORTS.has(id)) { yield* doImport(ob, id); return true; }
  return false;
}
