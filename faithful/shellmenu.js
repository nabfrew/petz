// The main window's menu bar and the commands it sends, the photo dialog:
import * as PM from './petmodule.js';
import * as VO from './voice.js';                  // VOICE
import * as SS from './spritesearch.js';
import * as CS from './caseshelf.js';
import * as RC from './restorecolors.js';
import * as PD from './petdialogs.js';
import * as PI from './petimport.js';
import * as TDY from './diary.js';
import { validateNewPetName, stripUserName, strcpy, ERR_NAME_EMPTY } from './adoption.js';
import * as XA from './exeareas.js';
import { stricmpKey } from './shell.js';
import { W, H } from './scene.js';
import { loadTextureBmp } from './render.js';

export const MENU_MAIN = 120;
export const POP_FILE = 0, POP_OPTIONS = 1, POP_PETZ = 2, POP_WEB = 3, POP_HELP = 4, POP_VOICE = 5;
const PET_SUBMENUS = [28000, 22000, 23500, 25000, 29500, 26500];
const MF_GRAYED = 1, MF_DISABLED = 2, MF_CHECKED = 8, MF_POPUP = 0x10, MF_MENUBARBREAK = 0x20, MF_END = 0x80;
const MENU_ROWS = Math.trunc(768 / (19 + 1 - 3));     // PORT
const VERSION = 0x44000007;                             // shl+0x34
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZ';      // 0x0059A620
const ALPHA_BEFORE = [0, 71, 0, 0, 0, 0xc0, 0, 0, 0, 0xaa, 1, 0, 0, 0x1d, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 58, 2, 0, 0,
  0xc4, 1, 0, 0];
export const GENERAL_CHECKS = [[1028, 'f386'], [1019, 'f383'], [1017, 'f384'], [1021, 'f385'], [1016, 'f380'],
  [1025, 'f381'], [1027, 'f382'], [1018, 'f378'], [1026, 'f379'], [1023, null], [1024, 'f387']];
const GENERAL_REG = { f386: 'Want Door Locked', f383: 'Cover Mouse Hole', f384: 'No Hosts in Scene',
  f385: 'Want Banner Help', f380: 'Play Sound Effects', f381: 'Play Area Sounds', f382: 'Only Sound in Front',
  f378: 'Auto Save Photos', f379: 'Photo Has Background', f387: 'Start in Fullscreen' };
const RESET_FLAGS = ['f166', 'f167', 'f16B', 'f16C', 'f16D', 'f16E', 'f16F', 'f170'];
export const PHOTO_DLG = 135;
const PHOTO_MAX_EXTRA = 0x32;
export const INTRO_NEXT = 10001, INTRO_PREV = 10000, INTRO_EXIT = 10002;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

const fmt = (f, ...a) => { let i = 0; return f.replace(/%[sd]/g, () => String(a[i++])); };
const S = (ob, sid) => ob.petzString(sid).replace(/\\r/g, '\r');
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xFF);

// the session's shell data: MENU 120, the Intro
// Retail.dll strings, the wallpapers' [bpp, planes]
export async function loadShellData(ob, io) {
  ob.menuBin = new Uint8Array(await io.fetchBuf(`Petz_4/MENU/${MENU_MAIN}.bin`));
  ob.diaryMenu = new Uint8Array(await io.fetchBuf(`Petz_4/MENU/${TDY.MENU_POPUP}.bin`));
  ob.introStrings = new Map();
  for (const f of ob.manifest['Intro_Retail/STRING'] ?? []) {
    const txt = new TextDecoder('utf-8').decode(await io.fetchBuf(`Intro_Retail/STRING/${f}`));
    for (const ln of txt.split(/\r?\n/)) {
      const t = ln.indexOf('\t');
      if (t > 0 && /^\d+$/.test(ln.slice(0, t).trim())) ob.introStrings.set(+ln.slice(0, t), ln.slice(t + 1));
    }
  }
  ob.wallpaperInfo = await io.fetchJson('shell/wallpaper.json');
}

// ----------------------------------------------------------------------------- MENU 120
export function parseMenu(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const items = (o) => {
    const out = [];
    for (;;) {
      const fl = dv.getUint16(o, true); o += 2;
      let id = null;
      if (!(fl & MF_POPUP)) { id = dv.getUint16(o, true); o += 2; }
      let s = '';
      for (;;) { const w = dv.getUint16(o, true); o += 2; if (!w) break; s += String.fromCharCode(w); }
      const it = { id, text: s, flags: fl & ~MF_END, sub: null };
      if (fl & MF_POPUP) [it.sub, o] = items(o);
      out.push(it);
      if (fl & MF_END) return [out, o];
    }
  };
  return items(4 + dv.getUint16(2, true))[0];
}

// PetzApp::InitMenus 0x00476090
export function initMenus(ob) {
  const bar = parseMenu(ob.menuBin);
  if (ob.shl.f278 !== 2) {
    const it = findItem(bar, 20038);
    if (it) it.text = fmt(S(ob, 0x1C01), ob.shl.f278 === 1 ? 'Dogz' : 'Catz');
  }
  const voice = bar[POP_VOICE].sub;
  bar[POP_VOICE].sub = voice.filter((it) => it.id !== 20040 && it.id !== 20041);
  ob.menubar = bar;
  return bar;
}

export function findItem(items, id) {
  for (const it of items) {
    if (it.id === id) return it;
    if (it.sub) { const r = findItem(it.sub, id); if (r) return r; }
  }
  return null;
}

// Area vslot 0x8C GetPetzMenuEnabled
export const getPetzMenuEnabled = (ob) => (ob.run?.user ? ob.run.user.menu : !(ob.current.trn || ob.current.name === 'Adoption Center'));

function enable(items, id, grayed) {
  const it = findItem(items, id);
  if (it) it.flags = (it.flags & ~(MF_GRAYED | MF_DISABLED)) | (grayed ? MF_GRAYED : 0);
}

// PetzApp's WM_INITMENUPOPUP 0x00473E70
export function initMenuPopup(ob, pos) {
  const flag = !getPetzMenuEnabled(ob);
  const items = ob.menubar[pos].sub;
  const cur = ob.current.name;
  if (pos === POP_OPTIONS) {
    enable(items, 20014, flag);
    enable(items, 20045, cur !== 'Toy Closet');
    enable(items, 20046, cur !== 'Clothes Closet');
    enable(items, 20013, cur !== 'Toy Closet');
  } else if (pos === POP_PETZ) {
    items[5].flags = (items[5].flags & ~MF_GRAYED) | (flag ? MF_GRAYED : 0);
    enable(items, 20035, cur !== 'Adoption Center');
    enable(items, 20037, flag || ob.shl.f278 === 1);
    enable(items, 20036, flag || ob.shl.f278 === 0);
    enable(items, 20038, flag);
    PET_SUBMENUS.forEach((base, k) => {
      items[k].sub = base === 26500 ? RC.preparePopupMenuOnStage(ob, base, items[k].sub)   // restorecolors.js
        : preparePopupMenu(ob, base, base === 28000);
    });
  }
  return items;
}

// PreparePopupMenu 0x0048A010
export function preparePopupMenu(ob, base, all) {
  const f = S(ob, 7001);
  const out = new Set(ob.allPets().filter((b) => !b.freed).map((b) => b.petId));
  return ob.adopted.map((e, k) => {
    let enabled = true;
    if (!all) {
      if (PM.isDependent(e)) enabled = false;
      else if (out.has(e.id)) enabled = false;
    }
    let fl = enabled ? 0 : MF_GRAYED | MF_DISABLED;
    if (k && k % MENU_ROWS === 0) fl |= MF_MENUBARBREAK;
    return { id: base + k, text: fmt(f, e.name, PM.getBreedText(ob, e)), flags: fl, sub: null };
  });
}

// the popup as dialogs.js's menu() takes it
export function uiItems(items) {
  return items.map((it) => (it.id === 0 && !it.sub && !it.text ? { sep: true }
    : { id: it.id, text: it.text.split('\t')[0], disabled: !!(it.flags & MF_GRAYED), checked: !!(it.flags & MF_CHECKED),
      sub: it.sub !== null ? uiItems(it.sub) : null }));
}

// PetzApp::DoIDM_WEB_FUNPACK 0x00474D10: the page the installer named under "App Paths\\Petz 4 Fun Pack", opened by
// ShellExecute.  PORT: ob.funPack: the pages were exported; the page of the game opens it [ORIG-BUG OB-625]
export const FUN_PACK = 'Web Fun Pack\\intro.htm';
function* doWebFunPack(ob) {
  if (!ob.funPack) { yield* ob.warnErrMessageBox(0x3E, 0x15AF, 0x15B0); return; }
  ob.event(null, 'shellExecute', FUN_PACK);
}

// PetzApp::DoIDM_WEB_PUBLISHER 0x00474B50: a running Publisher (its window's title, STRING 7801) comes to the front,
// else "<exe>\\publisher.exe" is started; not found: WarnErr 6 with that name.  PORT: ob.publisher: its files were
// exported; the page of the game opens publisher.html
export const PUBLISHER = 'publisher.exe';
function* doWebPublisher(ob) {
  if (!ob.publisher) { yield* ob.warnErrMessageBox(6, 0x15A9, 0x15AA, [`\\${PUBLISHER}`]); return; }
  ob.event(null, 'shellExecute', PUBLISHER);
}

// ----------------------------------------------------------------------------- WM_COMMAND
export function* doCommand(ob, id) {
  if (RC.RESTORE_BASE <= id && id < RC.RESTORE_END) { RC.doRestorePetColor(ob, id - RC.RESTORE_BASE); return true; }   // DoWMCommand 0x004740A7
  if (yield* VO.doCommand(ob, id)) return true;      // VOICE: the Voice Rec menu (voice.js)
  if (id >= 28000 && id < 29000) { yield* PD.doPetProfileDialog(ob, id - 28000); return true; }
  if (id >= PD.SPAY_BASE && id < PD.SPAY_END) { yield* PD.doSpayPetDialog(ob, id - PD.SPAY_BASE); return true; }   // 0x0047417D
  if (id >= 22000 && id < 23000) { yield* doRenamePetDialog(ob, id - 22000); return true; }
  if (id >= 23500 && id < 24500) {
    const k = id - 23500;
    if (k < ob.adopted.length && !ob.shl.f4D8) yield* PM.returnPet(ob, k);
    return true;
  }
  if (yield* PI.doCommand(ob, id)) return true;      // Copy 25000.., Import 20036..20039
  if (id === 20034) { yield* TDY.doTravelDiary(ob); return true; }
  if (id === 20047) { yield* doWebFunPack(ob); return true; }
  if (id === 20044 || id === 11022) { yield* doWebPublisher(ob); return true; }   // the Web menu's, the Go To menu's
  if (id === 20010) { yield* doGeneralDialog(ob); return true; }
  if (id === 20013) { CS.destroyAllToys(ob); return true; }           // Clear Supply Case
  if (id === 20014) { cleanUpPlaypen(ob, true); return true; }
  if (id === 20021) { yield* doIntroExitDialogs(ob, 3); return true; }
  if (id === 20022) { yield* doIntroExitDialogs(ob, 2); return true; }
  if (id === 20024) { yield* doAboutDialog(ob); return true; }
  if (id === 20001) { XA.activateSsv(ob); return true; }              // Activate Screen Saver Now
  if (id === 20012) { yield* XA.doSsvOptions(ob); return true; }      // Screen Saver ..
  return false;
}

// ----------------------------------------------------------------------------- General Options
export function wallpapers(ob) {
  const names = Object.keys(ob.wallpaperInfo);
  const key = names.map((n) => [stricmpKey(n), n]);
  key.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return [...key.map(([, n]) => [n, ob.wallpaperInfo[n]]), [S(ob, 7002), null]];
}

// Area vslot 0x40 UsesBackground of the current area (exeareas.js), LoadBackground 0x005273F0's picture
export const usesBackground = (ob) => !!ob.run.user?.usesBackground(ob);

// bmp: the BMP's bytes (the chosen file's, or BITMAP resource 508's when there is none) -> {w, h, img}
export function wallpaperTile(bmp, pal, itable) {
  const b = loadTextureBmp(bmp, pal, itable);
  const w = b.w * (Math.trunc(0x100 / b.w) + 1), h = b.h * (Math.trunc(0x100 / b.h) + 1);
  return { w, h, img: tileWindow(b, w, h) };
}

export function tileWindow(tile, width, height) {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const s = (y % tile.h) * tile.w;
    for (let x = 0; x < width; x++) out[y * width + x] = tile.img[s + x % tile.w];
  }
  return out;
}

// PORT: the file is fetched: ahead of time (at the start and at General Options' OK), so that loadWallpaper finds it
export async function fetchWallpaper(ob) {
  if (ob.stage === null) return;
  const name = ob.shl.f388;
  if (ob.wallpaper?.name === name) return;
  const bmp = await ob.io.fetchBuf(name in ob.wallpaperInfo ? `Wallpaper/${encodeURIComponent(name)}` : 'Petz_4/BITMAP/508.bmp');
  ob.wallpaper = { name, tile: wallpaperTile(bmp, ob.pal, ob.itable) };
}

// -> run.bg is the wallpaper.  PORT: false when it is still on its way: then it comes when it is there
export function loadWallpaper(ob, run) {
  if (ob.stage === null) return false;
  const name = ob.shl.f388;
  if (ob.wallpaper?.name !== name) {
    fetchWallpaper(ob).then(() => { if (ob.run === run && usesBackground(ob) && ob.shl.f388 === name) run.user.loadBackground(run); });
    return false;
  }
  if (!(name in ob.wallpaperInfo)) ob.shl.f388 = ob.wallpaper.name = S(ob, 7002);
  run.bg = tileWindow(ob.wallpaper.tile, W, H);
  return true;
}

export function* doGeneralDialog(ob) {
  const { shl, dlg } = ob;
  if (shl.f4D8) return;
  shl.f4D8 = 1;
  dlg.f34 += 1;
  const walls = wallpapers(ob);
  const names = walls.map((w) => w[0]);
  const count = names.length;
  let index = names.indexOf(shl.f388);
  if (index < 0) index = count - 1;
  const orig = index;
  const disabled = [];
  if (!shl.f30) disabled.push(1020);
  if (shl.f278 === 1) disabled.push(1030, 1019);
  if (!shl.f380) disabled.push(1027, 1025);
  const checks = GENERAL_CHECKS.map(([, f]) => (f ? !!shl[f] : false));
  const ans = yield { kind: 'dialog', id: 128, checks, disabled, wallpapers: names, index };
  if (ans && ans.reset) {
    ob.ssv.f11 = 1;
    for (const f of RESET_FLAGS) dlg[f] = 1;
  }
  if (ans && ans.id === 1) {
    GENERAL_CHECKS.forEach(([, f], i) => {
      const v = ans.checks[i];
      if (f !== null) shl[f] = v ? 1 : 0;
      else if (!!v !== checks[i]) ob.event(null, 'unported', 'StartupShortcut', v ? 1 : 2);
    });
    index = Math.max(0, Math.min(count - 1, Math.trunc(ans.index ?? index)));
    shl.f388 = names[index];
    if (index !== orig && index !== count - 1) {
      const bpp = walls[index][1];
      if (bpp !== null && !(bpp[0] === 8 && bpp[1] === 1)) {
        yield* ob.warnErrMessageBox(0x1B, 0x158A, 0x1589, [names[index]]);
        shl.f388 = names[orig];
      }
    }
    saveGlobals(ob);
    if (index !== orig) {
      if (usesBackground(ob)) ob.run.user.loadBackground(ob.run);
      else fetchWallpaper(ob);
    }
  }
  shl.f4D8 -= 1;
}

// CShlGlobals::SaveGlobals 0x004549E0 at the quit
export function saveGlobals(ob) {
  const shl = ob.shl;
  ob.reg.set('Number Conceptions', shl.f20);
  ob.reg.set('Time First Launched', shl.f24);
  ob.reg.set('Number Times Run', shl.f350);
  if (shl.f30 && shl.f2C) {
    saveShlOptions(ob);
    PM.savePetsLeftOut(ob);
  }
}

// its second part
export function saveShlOptions(ob) {
  ob.reg.set('Camera Movie Mode', ob.shl.f37A);
  ob.reg.set('Max Number Movies', ob.shl.f37C);
  for (const [f, name] of Object.entries(GENERAL_REG)) ob.reg.set(name, ob.shl[f]);
  ob.reg.set('Playpen Wallpaper', ob.shl.f388);
  ob.reg.set('Last User Name Entered', ob.shl.f240);
  ob.reg.set('Last Run Mode', ob.shl.f278);
}

// ----------------------------------------------------------------------------- Cleanup Area
// Sprite_Case::CleanUpPlaypen(bool) 0x0055E0B0.  [ORIG-BUG OB-254] a basket's / the Surprise's order (2, its lid
// 3) is a slot of its own (not const), not 0x1C8: they go in as any toy
export function cleanUpPlaypen(ob, deleteUnsaveable) {
  const run = ob.run;
  const c = ob.case;
  const inArea = new Set(run.area);
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.PetzMatch(), SS.F_ALL, run);
  const brains = new Map(ob.allPets().map((b) => [b.pet.s, b]));
  for (let i = lst.length - 1; i >= 0; i--) {
    const s = lst[i];
    const b = brains.get(s);
    if (!b) continue;
    if ((!inArea.has(s) || (b.f330C ?? null) !== null) && !b.f3E10) ob.resetPet(b);   // PetSprite::ResetPet (oberon.js resetPet)
  }
  SS.getHostList(SS.areaHost(run), lst, new SS.ToyzMatch(), SS.F_CLEAR | SS.F_AREAS, run);
  const shelf = c.s.vars.hosted ?? [];
  for (let order = 0; order < 4; order++) {
    for (let i = lst.length - 1; i >= 0; i--) {
      const t = lst[i];
      const v = t.vars ?? {};
      if ((v.caseable ?? true) && (v.cleanup_order ?? 1) === order && !shelf.includes(t)) CS.moveAlpoInside(c, run, t, null);
      if (SS.getAdj(t, 2) === 0x10) CS.deleteToy(ob, run, t);
    }
  }
  if (deleteUnsaveable) {
    for (let i = lst.length - 1; i >= 0; i--) {
      const t = lst[i];
      if (!((t.vars ?? {}).saveable ?? true)) CS.deleteToy(ob, run, t);
    }
  }
  const st = c.size ? 2 : 0;
  if (ob.dlg.f24 && c.hostState !== st) photoPetsChanged(ob);
  c.hostState = st;
  c.s.vars.eopen = st;
  c.s.player.pushGroup(c.sizeGroup(c.travel));
  c.updateFilmstripAndRect();
}

// ----------------------------------------------------------------------------- Rename, Profile
export function liveOf(ob, e) {
  let b = PM.live(e);
  if (b === null && (e.petzinfo ?? null) === null) b = ob.allPets().find((q) => q.petId === e.id && !q.freed) ?? null;
  return b;
}
export const pinfo = (ob, e) => { const b = liveOf(ob, e); return b !== null ? PM.petzinfoOf(ob, b) : e.petzinfo; };
const cstr = (b) => { let s = ''; for (const c of b ?? []) { if (!c) break; s += String.fromCharCode(c); } return s; };

// DoRenamePetDialog 0x0047EFE0
export function* doRenamePetDialog(ob, k) {
  const { shl, dlg } = ob;
  if (shl.f4D8 || k >= ob.adopted.length) return;
  const e = ob.adopted[k];
  shl.f4D8 += 1;
  const b = liveOf(ob, e);
  const p = pinfo(ob, e);
  let user = cstr(p.text) || shl.f240;
  const female = !!p.female;
  let name = e.name;
  dlg.f34 += 1;
  ob.cursorFoley(0x14);
  ob.pushEventToAllPetz(0x33);
  for (;;) {
    const ans = yield { kind: 'dialog', id: 160, name, user, breed: PM.getBreedText(ob, e), female };
    if (ans === null || ans === undefined) { shl.f4D8 -= 1; return; }
    name = ans[0].slice(0, 0xFF); user = ans[1].slice(0, 0xFF);
    const [ok, nm, err] = validateNewPetName(ob, name, k);
    name = nm;
    if (!ok) { yield* ob.warnErrMessageBox(err, 0x158B, 0x1589); continue; }
    user = stripUserName(user);
    if (!user) { yield* ob.warnErrMessageBox(ERR_NAME_EMPTY, 0x158B, 0x1589); continue; }
    break;
  }
  const old = `${e.name}.pet`;
  e.name = name;
  // only the list's LoadInfo (0x0047F18C): a pet that is out keeps the old name in its own (+0x369A), which the case's name
  // tag shows (Sprite_Case::Draw 0x0055F348) until it is loaded again [ORIG-BUG OB-520]
  e.loadinfo = { ...e.loadinfo, name: strcpy(e.loadinfo.name, name) };
  if ((e.petzinfo ?? null) !== null) {
    const q = e.petzinfo;
    q.ancestry = { ...q.ancestry, name: enc(name), adopter: enc(user) };
    q.text = enc(user);
  }
  if (b !== null) {
    if ((b.ancestryName ?? null) === null) b.ancestryTime = p.ancestry.i18;
    b.adoptText = user;
    b.ancestryName = name;
    b.ancestryAdopter = user;
  }
  shl.f240 = user;
  ob.store.delete(old);
  PM.saveAnAdoptedPet(ob, e, true);
  shl.f4D8 -= 1;
}

// 0x00482FB0: the profile's "MatchStatus" code (four draws)
export function matchStatus(rng, seed) {
  seed |= 0;
  const d = new Array(10).fill(0);
  let v = seed;
  for (let i = 9; i >= 0; i--) { d[i] = v % 10; v = Math.trunc(v / 10); }
  const r = [0, 1, 2, 3].map(() => (rng.rand() >> 2) % 33);
  if (d[1] > 0) d[3] += 2;
  if (d[0] > 0) d[2] += 2;
  d[2] = (r[3] + r[0] + d[2]) % 33;
  d[3] = (r[2] + r[1] + d[3]) % 33;
  d[6] = (d[6] + r[2] + r[0]) % 33;
  d[8] = (d[8] + r[1] + r[3]) % 33;
  const ch = (x) => (x >= 0 ? ALPHA[x] : String.fromCharCode(ALPHA_BEFORE[33 + x]));
  let c = r[3] % 8 + 2, j = 0, out = '';
  for (let k = 0; k < 8; k++) {
    out += ch(d[c]);
    c += 1;
    if (c >= 10) c = 2;
    if (k === 2) out += '-';
    if (k % 2 === 0) out += ch(r[j++]);
    if (k === 4) out += '-';
  }
  return out;
}

// PetzText::GetText 0x00552DC0 and the profile's sscanf "%s %s %s %s"
function ageWords(ob, e) {
  const f = e.loadinfo?.flags ?? 0;
  const own = f & 8 || (f & 0x11) === 0x11 ? ob.downloads.petz.find((d) => d.breed === cstr(e.loadinfo.breed))?.ages : null;
  return (own || S(ob, e.species ? 7157 : 7158)).split(/\s+/).filter(Boolean).slice(0, 4);
}

// ProfileDlgProc 0x00483110's WM_INITDIALOG -> [title, info]
export function profileInfo(ob, k) {
  const e = ob.adopted[k];
  const p = pinfo(ob, e);
  const female = !!p.female, spayed = !!p.neutered;
  const owner = cstr(p.text);
  const anc = p.ancestry;
  const title = fmt(S(ob, 7001), e.name, PM.getBreedText(ob, e));
  const words = ageWords(ob, e);
  const age = p.pod.biorhythms[PM.BIO_AGE];
  const stage = age >= 0 && age <= 5 ? 0 : age >= 6 && age <= 11 ? 1 : age >= 12 && age <= 29 ? 2 : 3;
  const breed = anc.flags & 1 ? e.display : S(ob, 7139);
  const gender = S(ob, female ? 7140 : 7141);
  const adopted = anc.parent0 === null || anc.parent0 === undefined;
  const t = anc.i14 || anc.i18;
  const dt = ob.localtime(t);
  const date = `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
  const match = matchStatus(ob.rng, p.i5bbf0 ?? 0);
  let pregL = '', preg = '';
  if (female && !(((e.loadinfo?.flags ?? 0) >> 3) & 1)) { pregL = S(ob, 7144); preg = S(ob, p.pregnancy ? 7142 : 7143); }
  let info = fmt(S(ob, 7133), owner, breed, gender, S(ob, adopted ? 7135 : 7136), date,
    stage < words.length ? words[stage] : '', S(ob, female ? 7137 : 7138), S(ob, spayed ? 7142 : 7143), match, pregL, preg);
  const too = S(ob, 7145);
  for (const cm of p.comments ?? []) {
    const ct = cstr(cm.text);
    info += ct.length + too.length + info.length < 0x7FFF ? ct : too;
  }
  return [title, info];
}

// ----------------------------------------------------------------------------- About, intro pages
export function credits(ob) {
  const out = [];
  for (let k = 0; ; k++) {
    const sid = 1400 + k;
    if (!ob.strings.has(sid)) { if (sid % 10 === 0) return out; } else out.push(ob.strings.get(sid).replace(/\\r/g, '\r'));
  }
}

export function versionString() {
  const v = VERSION & 0x0FFFFFFF;
  const two = (x) => String(x).padStart(2, '0');
  return `${(v >>> 24) & 0xF}.${two((v >>> 16) & 0xFF)}.${two((v >>> 8) & 0xFF)}`;
}

export function* doAboutDialog(ob) {
  if (ob.shl.f4D8) return;
  ob.shl.f4D8 = 1;
  ob.dlg.f34 += 1;
  yield { kind: 'dialog', id: 129, credits: credits(ob), version: versionString() };
  ob.shl.f4D8 -= 1;
}

const introString = (ob, sid) => ob.introStrings.get(sid) ?? null;

export function introPages(ob, mode) {
  const prod = ob.shl.f278;
  const sid = mode === 3 ? 1004 : { 1: 1005, 0: 1006, 2: 1007 }[prod] + (mode === 2 ? 6 : 0);
  return (introString(ob, sid) ?? '').split(/\s+/).filter(Boolean).map(Number);
}

// DoIntroExitDialogs 0x004891F0
export function* doIntroExitDialogs(ob, mode, done = true, noExit = false) {
  if (introString(ob, 1000) !== '(c) 1999 The Learning Company Inc') return 0x2711;
  const pages = introPages(ob, mode);
  ob.shl.f4D8 += 1;
  let i = 0;
  while (i >= 0 && i < pages.length) {
    const pid = pages[i];
    const fl = (i === 0 ? 2 : 0) | (i === pages.length - 1 ? 1 : 0) | (pid === 2000 ? 8 : 0);
    const r = yield { kind: 'dialog', id: pid, module: 'Intro_Retail', flags: fl, exit: introString(ob, done ? 1002 : 1001), noExit: !!noExit };
    if (r === INTRO_NEXT) i += 1;
    else if (r === INTRO_PREV) i -= 1;
    else break;
  }
  ob.shl.f4D8 -= 1;
  return 1;
}

// PetzApp::Init step 29
export function startupIntro(ob) {
  const shl = ob.shl;
  return shl.f1C || shl.f278 !== shl.f27C ? doIntroExitDialogs(ob, 1) : null;
}

// ----------------------------------------------------------------------------- the photo dialog
// AlpoSprite::GetPhotable (vslot 0x168) 0x005206B0: +0x3668, the AlpoSprite ctor's 1 (0x005202E5).  0 in the ctors of the case, its
// door, the boards, closets, cabinets, lairs, tips bar, cursor, heart, feet, Sprite_Prop and the areas' own sprites (every one of the
// scenery), of the garments (0x00573AF7, their AlpoSprite at +0x20) and of the Surprise box's bubbles (Surprise.toy 0x100011CF)
export function photable(p) {
  if (p.pet) return true;
  return p.toy !== undefined && !(p.vars && 'clot' in p.vars) && (p.vars?.f3668 ?? true);
}

const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

// The rect DoPhotoDialog captures and what is in it: the subject's (vslot 0x28), with kind 2 the union of every pet's (0x00488632);
// Photo_AdjustRect 0x00487E60: united with the sprite the subject holds (vslot 0x100); every photable sprite of the area
// (Area_CollectHosts, flags 0: in the list's order) whose bounds (the rect with the new region's, +0x17C) overlap the rect as it
// came in (0x00487FDF..0x0048800D) is listed and united too; right rounded up to a multiple of 4 -> [rect, sprites]
export function photoRect(ob, kind, subject, pets) {
  let r = [...subject.rect];
  if (kind === 2) for (const s of pets) r = union(r, s.rect);
  const first = [...r];
  const held = ob.allPets().find((b) => b.pet.s === subject)?.f32FC;
  if (held?.rect) r = union(r, held.rect);
  const lst = [], found = [];
  SS.getHostList(SS.areaHost(ob.run), lst, new SS.Match(SS.M_ALL), 0, ob.run);
  for (const p of lst) {
    if (!photable(p)) continue;
    let q = [...p.rect];
    const nb = p.xs ? p.xs.newreg.bound : [0, 0, 0, 0];
    if (nb.some((v) => v)) q = q[0] < q[2] && q[1] < q[3] ? union(q, nb) : [...nb];
    if (first[0] < q[2] && first[1] < q[3] && first[2] > q[0] && first[3] > q[1]) {
      found.push(p);
      r = union(r, q);
    }
  }
  if (r[2] % 4) r[2] = Math.trunc(r[2] / 4) * 4 + 4;
  return [r, found];
}

// GlobalSize of the packed DIB (MakePictureFromBuffer 0x004157D0: BITMAPINFOHEADER + 256 RGBQUAD + rows + 4000)
export function dibSize(r) {
  const w = Math.max(0, r[2] - r[0]), h = Math.max(0, r[3] - r[1]);
  return 40 + 1024 + ((w + 3) & ~3) * h + 4000;
}

// XStage_CapturePhoto 0x00469F90 -> [rect, w * h pixels].  "Photo Has Background" (shl+0x379) off: into the stage's draw port,
// its origin at the rect's corner: colour 0xF5 (0x0046A0F4; by GDI: the first index with that colour), then every sprite's own
// Draw with its rect as clip (0x0046A121; a cat's whiskers draw rand()).  It is drawn over the stage's top left corner,
// which stays so until something there is drawn again.  PORT: a sprite's part outside the window stays empty; without
// the 'dirty' stage the screen's pixels.
// On: MakePictureFromRect 0x004154C0, the real screen where the window is, clipped to the window.  PORT: the port's own screen, as
// 8-bit; never seen in the original (it would copy other programs' windows in front of it).
export function capturePhoto(ob, r, sprites) {
  const st = ob.xstage ?? null;
  const own = !ob.shl.f379 && st !== null;
  let src, blank = 0;
  if (own) {
    const c = ob.pal[0xF5];
    blank = ob.pal.findIndex((q) => q[0] === c[0] && q[1] === c[1] && q[2] === c[2]);
    src = new Uint8Array(W * H).fill(blank);
    for (const p of sprites) st.drawClipped(src, p, [...p.rect], ob.run.st);
  } else {
    const cx = (v) => Math.max(0, Math.min(W, v)), cy = (v) => Math.max(0, Math.min(H, v));
    r = [cx(r[0]), cy(r[1]), cx(r[2]), cy(r[3])];
    src = ob.screen ?? new Uint8Array(W * H);
  }
  const w = Math.max(0, r[2] - r[0]), h = Math.max(0, r[3] - r[1]);
  const img = new Uint8Array(w * h).fill(blank);
  const a = Math.max(r[0], 0), b = Math.min(r[2], W);
  for (let y = 0; y < h; y++) {
    const Y = r[1] + y;
    if (Y >= 0 && Y < H && a < b) img.set(src.subarray(Y * W + a, Y * W + b), y * w + a - r[0]);
  }
  if (own) {                                                   // the draw port is 128 pixels larger than the window on every side
    const n = Math.min(w, W + 128) - 128;
    if (n > 0) for (let y = 128; y < Math.min(h, H + 128); y++) st.port.set(img.subarray(y * w + 128, y * w + 128 + n), (y - 128) * W);
  }
  return [r, img];
}

// The .bmp WritePhoto 0x00487190 -> WriteDIB 0x004117D0 writes: BITMAPFILEHEADER, then the whole DIB (dibSize), so 4000 zeros after
// the picture; biClrUsed 0
export function photoBmp(ob, r, img) {
  const w = Math.max(0, r[2] - r[0]), h = Math.max(0, r[3] - r[1]);
  const stride = (w + 3) & ~3;
  const off = 14 + 40 + 1024;
  const out = new Uint8Array(14 + dibSize(r));
  const dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4D;
  dv.setUint32(2, out.length, true); dv.setUint32(10, off, true);
  dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true); dv.setUint16(28, 8, true); dv.setUint32(34, stride * h, true);
  const pal = ob.pal ?? [];
  for (let i = 0; i < 256; i++) {
    const c = pal[i] ?? [0, 0, 0];
    out[54 + 4 * i] = c[2]; out[55 + 4 * i] = c[1]; out[56 + 4 * i] = c[0];
  }
  for (let y = 0; y < h; y++) out.set(img.subarray(y * w, y * w + w), off + (h - 1 - y) * stride);
  return out;
}

function petsInArea(ob) {
  const lst = [];
  SS.getHostList(SS.areaHost(ob.run), lst, new SS.PetzMatch(), SS.F_AREAS, ob.run);
  return lst;
}
function subjectIndex(g, pets) {
  for (let i = 0; i < pets.length; i++) if (g === pets[i] || (g && g.sprite === pets[i])) return i;
  return null;
}
const petIdOf = (ob, s) => (ob.allPets().find((b) => b.pet.s === s) ?? { petId: null }).petId;

// DoPhotoDialog(kind) 0x004880F0
export function* doPhotoDialog(ob, kind) {
  const { shl, dlg } = ob;
  const pets = petsInArea(ob);
  dlg.f34 += 1;
  let cur = subjectIndex(shl.f2C8, pets);
  if (cur === null) {
    if (!pets.length) {
      const n = [];
      SS.getHostList(SS.areaHost(ob.run), n, new SS.PetzMatch(), SS.F_ALL, ob.run);
      if (!shl.f4D8) yield* ob.warnErrMessageBox(n.length ? 0x47 : 0x20, 0x158C, 0x1589);
      return;
    }
    shl.f2C8 = pets[0];
    cur = 0;
  }
  if (ob.current.name === 'Adoption Center') {
    if (!shl.f4D8) yield* ob.warnErrMessageBox(0x26, 0x158C, 0x1589);
    return;
  }
  dlg.f34 = -1;
  if (kind === 1 && pets.length > 1) {
    const order = [];
    for (const e of ob.adopted) {
      const j = pets.findIndex((sp) => petIdOf(ob, sp) === e.id);
      if (j >= 0) order.push(j);
    }
    for (let j = 0; j < pets.length; j++) if (!order.includes(j)) order.push(j);
    let i = order.indexOf(cur);
    i = (i < 0 ? pets.length : i) + 1;
    if (i >= pets.length) i = 0;
    cur = order[i];
    shl.f2C8 = pets[cur];
  }
  ob.cursorFoley(0xF);
  const [r0, sprites] = photoRect(ob, kind, pets[cur], pets);
  const [r, img] = capturePhoto(ob, r0, sprites);
  dlg.f34 = 0;
  ob.pushEventToAllPetz(0x30);
  const size = dibSize(r);
  const bmp = photoBmp(ob, r, img);
  ob.photoDib = { rect: r, size, bmp };
  if (shl.f378 && shl.f30) {
    const n = firstFreePhoto(ob);
    if (n < dlg.f2C) {
      const name = `petz${n}.bmp`;
      ob.storePix.set(name, bmp);
      ob.event(null, 'photoSaved', name, size);
      ob.photoDib = null;
      return;
    }
    const keep = dlg.f28;
    dlg.f28 = 1;
    yield* ob.warnErrMessageBox(0x21, 0x158C, 0x1589, [String(dlg.f2C + 1)]);
    dlg.f28 = keep;
  }
  if (dlg.f28) {
    ob.photo.rect = r;
    ob.photo.text = fmt(S(ob, 7006), Math.trunc(size / 1000));
    ob.event(null, 'photoDialog', 'repaint', r, size);
  } else openPhotoDialog(ob, pets.length);
}

export function firstFreePhoto(ob) {
  let n = 0;
  while (ob.storePix.has(`petz${n}.bmp`)) {
    if (n === ob.dlg.f2C + PHOTO_MAX_EXTRA) break;
    n += 1;
  }
  return n;
}

// PhotoDlgProc 0x00487690 WM_INITDIALOG
export function openPhotoDialog(ob, count) {
  ob.dlg.f28 = 1;
  ob.dlg.f24 = 1;
  ob.dlg.photoDef = 1052;                       // the template's BS_DEFPUSHBUTTON
  ob.dlg.photoBg = !!ob.shl.f379;
  const r = ob.photoDib.rect;
  ob.photo = { kind: 'photo', id: PHOTO_DLG, auto: !!ob.shl.f378, bg: !!ob.shl.f379,
    text: fmt(S(ob, 7006), Math.trunc(ob.photoDib.size / 1000)), rect: r, enabled: [count > 0, count > 1, count > 1] };
  ob.event(null, 'photoDialog', 'open', { ...ob.photo });
}

// PhotoDlgProc's message 0x85D
export function photoPetsChanged(ob) {
  if (!ob.photo) return;
  const pets = petsInArea(ob);
  if (subjectIndex(ob.shl.f2C8, pets) === null) ob.shl.f2C8 = pets.length ? pets[0] : null;
  ob.photo.enabled = [true, pets.length > 1, pets.length > 1];
  ob.event(null, 'photoDialog', 'pets', [...ob.photo.enabled]);
}

// PhotoDlgProc's WM_COMMAND -> true when taken
export function photoCommand(ob, cid, auto = null, bg = null) {
  const { shl, dlg } = ob;
  if (!ob.photo || ob.tasks.length) return false;
  // IDCANCEL and 9 (Help) do not read the check boxes
  if (bg !== null && bg !== undefined && [1, 1052, 1053, 1054].includes(cid)) { shl.f379 = bg ? 1 : 0; ob.reg.set('Photo Has Background', shl.f379); }
  if (cid === 1) {
    if (auto !== null && auto !== undefined) { shl.f378 = auto ? 1 : 0; ob.reg.set('Auto Save Photos', shl.f378); }
    const name = `petz${firstFreePhoto(ob)}.bmp`;
    ob.storePix.set(name, ob.photoDib.bmp);
    ob.event(null, 'photoSaved', name, ob.photoDib.size);
    closePhotoDialog(ob);
  } else if (cid === 2) closePhotoDialog(ob);
  else if (cid === 9) ob.event(null, 'unported', 'DoHelpThing', 0);
  else if (cid === 1052 || cid === 1053 || cid === 1054) {
    dlg.f38 = cid === 1054 ? 2 : 0;
    dlg.photoDef = cid;                          // DM_SETDEFID (0x00487C6C, 0x00487D0D, 0x00487DD1)
    if (bg !== null && bg !== undefined) dlg.photoBg = !!bg;
    ob.startTask(doPhotoDialog(ob, { 1052: 0, 1053: 1, 1054: 2 }[cid]));
  }
  return true;
}

export function closePhotoDialog(ob) {
  ob.dlg.f28 = 0;
  ob.dlg.f24 = 0;
  ob.photo = null;
  ob.photoDib = null;
  ob.event(null, 'photoDialog', 'close');
}
