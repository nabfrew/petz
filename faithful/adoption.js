// The Adoption Center's UI: Sprite_Adpt (g_Adpt 0x00643D88) and adopting.
import { alpoRunAlways } from './scenebeh/_engine.js';
import { loadFilmstrip } from './filmstrip.js';
import { Door, hostDirty, crand, offset, soundBank, userStopSprite, userGrab, buttonDown, buttonPrev, cursorIn, runShl, loadBreedIcons, petIconStrip } from './petcase.js';
import * as SS from './spritesearch.js';
import { BREED_INIT } from './breedinit.js';
import { buttonText } from './textdraw.js';
import * as PM from './petmodule.js';
import { createHeadShot, portraitsOf, Portrait } from './headshot.js';
import { pickArea } from './gotomenu.js';
import { initAlpo } from './sceneanim.js';
import { identHash } from './petinit.js';
import { getIcon } from './petdialogs.js';
import * as CS from './caseshelf.js';

const REZ = 'Petz_4_Rez';
export const BUTTS = ['ButtA', 'ButtB', 'ButtC', 'ButtD'];          // 0x0062FF40
export const ICONS = ['IconA', 'IconB'];                            // 0x0062FF50
export const ICON_STRIPS = ['ADPTICON_CATF', 'ADPTICON_CATM', 'ADPTICON_DOGF', 'ADPTICON_DOGM'];
const ADPT_ADJ = [[6, 9], [7, 0xC], [8, 100], [9, 100], [10, 100]];
export const MENU_BASE = 3000;
const SOUND_BUTTON = 0;
export const ERR_NAME_EMPTY = 0x1C, ERR_NAME_DUP = 0x1D, ERR_TAG_IN_USE = 0x13, ERR_NO_PETZ = 0x14;

// the strips InitAdpt loads besides the scene's ADPT (loaded ahead: the area is built synchronously);
// breedIcons: the GetAdptIcon strips [F, M] of the breed DLLs that override it (Bunny, Pig: their
// InitPet loads them into the pet, breedinit.js icons), by module, for the ones assets has
export async function loadAdptStrips(io, manifest = io.manifest) {
  const [door, ...icons] = await Promise.all(['ADPTDOOR', ...ICON_STRIPS].map((n) => loadFilmstrip(io, REZ, n)));
  const breedIcons = await loadBreedIcons(io, 'adpt', manifest);
  return { door, icons, breedIcons };
}

// the breed's adult LNZ (the first non-RAW_ .lnz of <module>/LNZ, sorted; manifest = assets')
export function breedLnz(manifest, module) {
  const fs = (manifest[`${module}/LNZ`] ?? []).filter((f) => /\.lnz$/i.test(f) && !/^RAW_/i.test(f)).sort();
  return `${module}/LNZ/${fs[0]}`;
}
export const femalePct = (module) => BREED_INIT[module].initPet.female;

const enc = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF; return b; };
// s and its NUL written over old: what was behind them stays (a saved Calico named Rex: "Rex\0er" of Jester)
export function strcpy(old, s) {
  const out = Uint8Array.from(old);
  out.set(enc(s));
  out[s.length] = 0;
  return out;
}
export function pad(s, n) {
  const b = typeof s === 'string' ? enc(s) : s;
  const out = new Uint8Array(n);
  out.set(b.subarray(0, n));
  return out;
}
export function cstr(b) {
  let s = '';
  for (const c of b) { if (c === 0) break; s += String.fromCharCode(c); }
  return s;
}

// the LoadInfo LoadPetz copies from s_DownloadedPetz[i]
export function makeLoadinfo(dl, sid) {
  const ext = dl.dog ? '.dog' : '.cat';
  const folder = dl.module.split('/')[0];
  return { session_id: sid, name: pad(dl.name, 256), breed: pad(dl.breed, 256),
    path: pad(`\\Resource\\${folder}\\${dl.breed}${ext}`, 260), pad306: new Uint8Array(2),
    dll_index: 0, id_30c: -1, load_type: dl.dog, flags: dl.flags, version: 0x0ACB0002,
    loadinfo_checksum: 0, petzinfo_checksum: 0, guid: new Uint8Array(16) };
}

// =========================================================================== Sprite_Adpt
export class Adpt {
  constructor(run, s, strips) {
    this.run = run;
    this.s = s;
    this.strip = s.strip;
    this.buttons = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    this.bstate = [0, 0, 0, 0];
    this.press = [0, 0, 0, 0];
    this.out = [0, 0, 0, 0];
    this.icons = [[0, 0, 0, 0], [0, 0, 0, 0]];
    this.slots = [null, null];
    this.pick = -1;                                    // ctor: +0x3D0C = -1
    this.iconStrips = strips.icons;
    this.strips = strips;
    this.doorStrip = strips.door;
    this.door = null;
    this.initAdpt();
  }

  // InitAdpt 0x00558E60
  initAdpt() {
    const s = this.s;
    s.z = -40000;
    s.flag = true;
    s.vars = s.vars ?? {};
    initAlpo(s, { name: 'Adpt', etype: 4, adj: ADPT_ADJ });   // InitAlpoSprite(LoadInfo "Adpt", 4) 0x00558E9D + SetAdjValue
    s.sounds = soundBank('SOUNDS_ADPT');
    this.door = new Door(this.run, this, this.doorStrip);
    this.door.initDoor('adpt:door');
    s.vars.hosted = [this.door.s];                     // MoveAlpoToHost(door, adpt host, 0)
    s.vars.eopen = 2;                                  // InitHost(2, true, 1), whose InitFillOnce writes "Host Adpt <id>'s OnceOnly"
    const ob = this.run.session ?? null;
    if (ob) {
      s.sid = ob.newSessionId(1000);
      this.door.s.sid = ob.newSessionId(1000);         // 0x00559141
      ob.moreSids.add(this.door.s.sid);
      CS.initFillOnce(ob.reg, ob.shl, `Adpt ${s.sid}`, () => {});
    }                                                  // (RealFillOnce: Host's empty one)
    s.vars.slotted = true;
    s.vars.moved = true;
    s.caseDraw = () => this.drawOps();
    s.ownDirty = () => '';                           // its SetDirty calls are all here (xstage.js)
    this.fixRects(false);
  }

  // FixRects 0x005595F0
  fixRects(force) {
    const v = this.s.vars;
    if (!(v.moved || force)) return;
    v.moved = false;
    const st = this.strip;
    const b = st.bounds(this.s.frame);
    const dx = this.s.rect[0] - b[0], dy = this.s.rect[1] - b[1];
    BUTTS.forEach((n, i) => { this.buttons[i] = offset(st.bounds(st.commentIndex(n) + this.press[i]), dx, dy); });
    ICONS.forEach((n, i) => { this.icons[i] = offset(st.bounds(st.commentIndex(n)), dx, dy); });
    const d = this.door;
    d.setDrawRect(offset(d.strip.bounds(d.s.player.cur), dx, dy));
    d.fixRects(false);
  }

  // AreaGoToCode 0x005597B0
  areaGoToCode() {
    this.door.setDone();
    this.fixRects(true);
  }

  runAlways(run, s) {
    this.door.runAlways();
    alpoRunAlways(s);
  }

  // RunUpdate 0x005595B0
  update(run, s) {
    this.door.runUpdate(run);
    this.fixRects(false);
  }

  // RunClicks 0x005591A0
  click(run, s) {
    this.door.runClicks(run);
    const stop = userStopSprite(run);
    if (userGrab(run) || (stop !== null && stop !== this.s)) {
      for (let i = 0; i < 4; i++) {
        if (this.bstate[i] === 1) {
          this.bstate[i] = 0;
          if (this.out[i]) this.out[i] = 0; else this.pressBy(i, -1);
        }
      }
      return;
    }
    if (buttonDown(run)) {
      if (!buttonPrev(run)) {
        for (let i = 0; i < 4; i++) {
          if (cursorIn(run, this.buttons[i])) {
            runShl(run).f49C = 10;
            this.bstate[i]++;
            this.pressBy(i, 1);
          } else if (this.bstate[i] === 1) {
            this.bstate[i] = 0;
            if (this.out[i]) this.out[i] = 0; else this.pressBy(i, -1);
          }
        }
      }
    } else if (buttonPrev(run)) {
      for (let i = 0; i < 4; i++) {
        if (this.bstate[i] === 1) {
          this.bstate[i] = cursorIn(run, this.buttons[i]) ? 2 : 0;
          if (this.out[i]) this.out[i] = 0; else this.pressBy(i, -1);
        }
      }
    }
    for (let i = 0; i < 4; i++) {
      if (this.bstate[i] !== 1) continue;
      if (cursorIn(run, this.buttons[i])) {
        if (this.out[i]) { this.out[i] = 0; this.pressBy(i, 1); }
      } else if (!this.out[i]) { this.out[i] = 1; this.pressBy(i, -1); }
    }
    const ob = run.session;
    if (ob && ob.dlg.f60) { ob.dlg.f60 = 0; this.bstate[2] = 2; }
    for (let i = 0; i < 4; i++) {
      if (this.bstate[i] === 2) { this.bstate[i] = 0; this.buttonAction(run, i); }
    }
  }

  // A button's drawn frame (+0x3CB8), SetDirty(its rect, true) (vslot 0x48: 0x0055924D, 0x00559283, 0x0055931B,
  // 0x0055938A, 0x005593B2, 0x0055957A)
  pressBy(i, d) {
    this.press[i] += d;
    hostDirty(this.run, this.s, this.buttons[i]);
  }

  buttonAction(run, i) {
    const ob = run.session;
    if (i < 2) {
      if (this.slots[i] !== null) ob.warningWithShutoff(ERR_TAG_IN_USE, 0x1586, 0x1589, 'f167');
      else this.pickPetz(run, i);
      this.playSound(run, SOUND_BUTTON);
    } else if (i === 2) {
      if (!this.slots.some((b) => b !== null && b.f3E10 === 0)) {
        this.playSound(run, SOUND_BUTTON);
        ob.warnErrMessage(ERR_NO_PETZ, 0x1587, 0x1589);
      } else ob.pushRequest(4);
    } else {
      const b = this.buttons[3];
      pickArea(ob, [b[2], b[1]]);                // Oberon::PickArea 0x0054B050 (0x00559501)
      this.playSound(run, SOUND_BUTTON);
    }
  }

  playSound(run, idx) { run.sound(this.s, idx, 0, 100, 0, 0); }

  // PickLoadPetz 0x005597D0
  pickLoadPetz() {
    for (let i = 0; i < 2; i++) if (this.slots[i] === null) { this.pick = i; return true; }
    return false;
  }

  // PickPetz 0x00559800
  pickPetz(run, i) {
    this.pick = i;
    const ob = run.session;
    const items = ob.downloads.petz.map((e, k) => ({ id: MENU_BASE + k, text: e.display, module: e.module, icon: 0,
      bmp: getIcon(ob, e), picture: `${e.module}/BMP/${e.name.toUpperCase()}.bmp` }));
    const b = this.buttons[i];
    ob.pushRequest(9, { items, at: [b[0], b[1]] });
  }

  // LoadPetz 0x005599C0
  loadPetz(menuId, user, errors) {
    const run = this.run, ob = run.session, shl = ob.shl;
    hostDirty(run, this.s);                            // 0x005599DE
    shl.f368 = (crand(run.rng, 30) + 15) * 14;
    shl.f364 = shl.f360;
    const dl = ob.downloads.petz[menuId - MENU_BASE];
    const sid = ob.newSessionId(MENU_BASE);
    const li = makeLoadinfo(dl, sid);
    li.guid = identHash(`adopt:${ob.timeNow()}:${ob.tick}:${sid}`);      // PORT: XGUID_Create 0x00559A8E, no draw
    const slot = this.pick;
    const b = ob.newPet(run, dl.module, li, null);
    if (slot >= 0) this.slots[slot] = b;
    ob.startPet(b, user);
    b.noSave = true;                                   // +0x39AC |= 0x200
    if (user) b.pushLayeredUAction(0x265, 1, 2);
    this.pick = -1;
    return b;
  }

  // KillPetz 0x00559C80
  killPetz() {
    for (let i = 0; i < 2; i++) {
      const b = this.slots[i];
      if (b !== null) b.setShouldIBeDeleted();
      this.slots[i] = null;
    }
  }

  // GetIconList 0x00559CE0
  getIconList(run) {
    const out = [];
    SS.getHostList(SS.areaHost(run), out, new SS.PetzMatch(), SS.F_ALL, run);
    const lst = [null, null];
    out.forEach((sp, k) => {
      const b = sp.pet.brain;
      const v = (!b || b.deleted) ? null : b;
      if (k < 2) lst[k] = v; else lst.push(v);
    });
    return lst;
  }

  // Draw 0x0055A550
  drawOps() {
    const st = this.strip;
    const ops = [['frame', st, this.s.frame, this.s.rect.slice(0, 2)]];
    BUTTS.forEach((n, i) => {
      ops.push(['frame', st, st.commentIndex(n) + this.press[i], this.buttons[i].slice(0, 2)]);
      if (i < 2) {
        const b = this.slots[i];
        if (b !== null) ops.push(['frame', petIconStrip(this.strips, b), this.press[i], this.icons[i].slice(0, 2)]);   // GetAdptIcon
        const name = b === null ? null : b.loadinfo ? cstr(b.loadinfo.breed) : '';
        ops.push(['text', buttonText(name, this.buttons[i], this.icons[i], this.press[i])]);
      }
    });
    ops.push(...this.door.drawOps());
    return ops;
  }
}

// =========================================================================== adopting
// ValidateNewPetName 0x0047DD80 -> [ok, the stripped name, error id]
export function validateNewPetName(ob, name, exclude = -1) {
  name = name.replace(/ +$/, '');
  if (!name) return [false, name, ERR_NAME_EMPTY];
  for (const [k, e] of ob.adopted.entries()) {
    const n = e.name;
    if (n.length === name.length && n.toLowerCase() === name.toLowerCase() && k !== exclude) return [false, name, ERR_NAME_DUP];
  }
  return [true, name, 0];
}

// XSystem::StripTrailingBlanksAndNonLegalChars 0x004165A0 (PORT)
export const stripUserName = (s) => s.replace(/[\\/:*?"<>|]/g, '').replace(/ +$/, '');

// DoNameAndAdoptPetDialog 0x0047F2A0, a generator -> true when adopted
export function* doNameAndAdoptPetDialog(ob, li, b, cursorFlag) {
  const shl = ob.shl, dlg = ob.dlg;
  if (b === null || shl.f4D8) return false;
  shl.f4D8 = 1;
  ob.events.push([ob.tick, null, 'adoptFonts', []]);
  if (ob.adopted.length > 2) {
    dlg.f34 += 2;
    ob.cursorFoley(0x13);                               // CareAlertDlgProc 0x0047E630 WM_INITDIALOG
    const ok = yield { kind: 'dialog', id: 177, count: ob.adopted.length, pets: ob.adopted.map((e) => e.name),
      portraits: portraitsOf(ob.adopted) };
    if (!ok) { shl.f4D8 -= 1; return false; }
  }
  const female = b.petzinfo.f5BBA0;
  const breedText = b.display;
  let user = shl.f240;
  let name = cstr(li.name);
  dlg.f34 += 1;
  ob.cursorFoley(0x14);
  ob.pushEventToAllPetz(0x33);
  for (;;) {
    const ans = yield { kind: 'dialog', id: 163, name, user, breed: breedText, female };
    if (ans === null || ans === undefined) { shl.f4D8 -= 1; return false; }
    name = ans[0].slice(0, 0xFF);
    user = ans[1].slice(0, 0xFF);
    let ok, err;
    [ok, name, err] = validateNewPetName(ob, name, -1);
    if (!ok) { yield* ob.warnErrMessageBox(err, 0x158B, 0x1589); continue; }
    user = stripUserName(user);
    if (!user) { yield* ob.warnErrMessageBox(ERR_NAME_EMPTY, 0x158B, 0x1589); continue; }
    break;
  }
  li.name = strcpy(li.name, name);                   // only the caller's copy: the pet's own once it is adopted
  b.adoptText = user;
  b.ancestryName = name;
  b.ancestryAdopter = user;
  shl.f240 = user;
  headShot(ob, b);
  if (!cursorFlag[0]) { cursorFlag[0] = true; ob.cursorFoley(0x10); }
  dlg.f34 += 1;
  ob.cursorFoley(0x15);
  const ok = yield { kind: 'dialog', id: 164, name, user, breed: breedText, female, date: ob.localDate(),
    portrait: new Portrait(b.pet?.headShot ?? null) };
  shl.f4D8 -= 1;
  return !!ok;
}

function headShot(ob, b) { ob.events.push([ob.tick, b.pet.s.id, 'createHeadShot', [0xF3]]); createHeadShot(b.pet); }

// RunAdoptCertificate 0x0055A140, a generator
export function* runAdoptCertificate(ob, adpt) {
  let anyAdopted = false;
  const notAdopted = [true, true];
  const cursorFlag = [false];
  for (let i = 0; i < 2; i++) {
    const b = adpt.slots[i];
    if (b === null || b.f3E10 !== 0) continue;
    const li = { ...b.loadinfo };
    const ok = yield* doNameAndAdoptPetDialog(ob, li, b, cursorFlag);
    if (!ok) continue;
    b.loadinfo.name = strcpy(b.loadinfo.name, cstr(li.name));    // 0x0055A208
    b.name = cstr(li.name);
    headShot(ob, b);
    const pi = b.petzinfo;
    pi.f5BBA2 = 0;
    pi.f9BC = ob.qpc();
    b.ancestryTime = ob.timeNow();
    b.bio[8].setVal(PM.getJuvenileAge(b));
    if (b.loadinfo.flags & 8) pi.f5BBA1 = 1;
    b.noSave = false;
    anyAdopted = true;
    notAdopted[i] = false;
    const e = PM.adoptedEntry(ob, b);
    ob.adopted.push(e);
    PM.saveAnAdoptedPet(ob, e, true);
  }
  if (anyAdopted) {
    for (let i = 0; i < 2; i++) {
      const b = adpt.slots[i];
      if (b !== null && notAdopted[i]) b.setShouldIBeDeleted();
      adpt.slots[i] = null;
    }
    ob.goToAreaByName('Family Room');
    PM.setNumAdoptedPetz(ob);
    ob.events.push([ob.tick, null, 'SetNumAdoptedPetz', [ob.adopted.length]]);
    ob.events.push([ob.tick, null, 'voiceRebuildPetNames', []]);
  }
}
