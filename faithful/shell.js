// The shell's globals; - Registry: CDataFile g_DataFile 0x0063D878 (HKLM\Software\PF.Magic\Petz 4\4.00.00): a name ->
//   value store over localStorage (key prefix REG_PREFIX), or an in-memory one.
// - ShlGlobals: g_ShlGlobals (CShlGlobals, ctor 0x004536A0); loadGlobals = CShlGlobals::LoadGlobals
//   0x00454110's registry values with their defaults.
// - DlgGlobals: CDlgGlobals (LoadGlobals 0x00455260), with the "Warn About No Breed" BUG.
// - Downloads: DownloadInfo::LoadAll 0x005375E0: the installed areas, breeds and toys in the
//   original's qsort orders (from assets/: the manifest and each DLL's RCDATA 1003 / STRINGs).
// - getNewSessionID: GetNewSessionID 0x00526690.
// rand(): the CShlGlobals ctor's +0x368 = ((rand() >> 2) % 10 + 15) * 14 (0x00453A43) is the process's
// first rand() (CRT seed 1, before InitMath's srand): always 210 (CTOR_368).

export const REG_KEY = 'HKLM\\Software\\PF.Magic\\Petz 4\\4.00.00';
export const REG_PREFIX = 'petz4:';
export const CTOR_368 = 210;

// CDataFile: values by name; a value not stored reads as the caller's default. `storage`: a Web
// Storage (localStorage) or null for an in-memory store
// g_DlgGlobals+0x24 (the photo dialog's window) -> PostMessage(it, 0x85D, 0x84A50000, 0): the pets on stage are
// counted again (shellmenu.js photoPetsChanged), between frames (Oberon.photoMessage)
export function postPhoto(run) {
  const o = run.session ?? null;
  if (o !== null && o.dlg && o.dlg.f24) o.photoPost = true;
}

export class Registry {
  constructor(values = null, storage = null) {
    this.storage = storage;
    this.values = new Map(Object.entries(values ?? {}));
  }

  get(name, dflt) {
    if (this.storage) {
      const s = this.storage.getItem(REG_PREFIX + name);
      return s === null ? dflt : JSON.parse(s);
    }
    const v = this.values.get(name);
    return v === undefined || v === null ? dflt : v;
  }

  set(name, value) {
    if (this.storage) this.storage.setItem(REG_PREFIX + name, JSON.stringify(value));
    else this.values.set(name, value);
  }

  // CDataFile's value removal (SaveToyz's empty list)
  delete(name) {
    if (this.storage) this.storage.removeItem(REG_PREFIX + name);
    else this.values.delete(name);
  }
}

// CShlGlobals::LoadGlobals 0x00454110, in order: [value name, field, default] (null: computed)
export const SHL_VALUES = [
  ['Playpen Wallpaper', 'f388', 'Logo'],           // GetPetzString(7002)
  ['First Time Run', 'f1C', 1],
  ['Number Conceptions', 'f20', 0],
  ['Time First Launched', 'f24', null],
  ['Number Times Run', 'f350', 0],
];
// loaded only if shl+0x30 (the retail flag, always set)
export const SHL_RETAIL_VALUES = [
  ['Auto Save Photos', 'f378', 0], ['Photo Has Background', 'f379', 0], ['Camera Movie Mode', 'f37A', 0],
  ['Max Number Movies', 'f37C', 210], ['Play Sound Effects', 'f380', 1], ['Play Area Sounds', 'f381', 1],
  ['Only Sound in Front', 'f382', 0], ['Cover Mouse Hole', 'f383', 0], ['No Hosts in Scene', 'f384', 0],
  ['Want Banner Help', 'f385', 1], ['Want Door Locked', 'f386', 0], ['Start in Fullscreen', 'f387', 0],
  ['Pets in Playpen', 'f348', [0, 0]], ['Last User Name Entered', 'f240', null], ['Last Run Mode', 'f27C', -1],
];
export const SHL_DEBUG_VALUES = [
  ['Debug To Mono', 'f1', 1], ['Fast Render', 'f2', 0], ['Very Fast Render', 'f3', 0],
  ['Keypress Debug Stuff', 'f4', 0], ['VRec Test Data', 'f5', 0], ['Profile Info', 'f6', 0],
  ['Debug Screen Saver', 'f7', 0], ['Test Exceptions', 'f8', 0], ['Hyper Mode', 'f9', 0],
  ['Show Slider Brain', 'fA', 0], ['Show Goals', 'fB', 0], ['Show Emotions', 'fC', 0],
  ['Show Palette Ramp', 'fD', 0], ['Longevity', 'fE', 0], ['No Pets in SSV', 'fF', 0],
  ['No XCursor', 'f11', 0], ['Search Files First', 'f19', 0], ['Search Resources First', 'f1A', 0],
  ['Search Default', 'f1B', 1], ['Cprintf Channels', 'f14', -1],
];
const OWNER_DEFAULT = '';       // GetPetzString(0x1C02): PORT, not looked up

export class ShlGlobals {
  constructor() {
    this.f1C = 1;          // First Time Run
    this.f2B = 0;          // screen saver
    this.f30 = 1;          // the retail flag (ctor 1, never cleared)
    this.f274 = 2;         // GetShlMode (Area 0x00527090: 2; Adoption Center 0)
    this.f278 = 2;         // products installed (0 Catz, 1 Dogz, 2 both)
    this.f2C8 = null;      // the pet that last came out (StateExitPetDoor)
    this.f348 = [0, 0];    // "Pets in Playpen" ids at the last exit
    this.f360 = 0;         // the frame counter (run.tick)
    this.f364 = 0;         // the frame of the last Case::LoadPetz
    this.f368 = 14;        // CheckForPetToComeOut countdown (LoadGlobals: 14 on a first run)
    this.f386 = 0;         // "Want Door Locked"
    this.f4D8 = 0;
    this.f4DC = 0;
    this.f28 = 1;          // the application is active (WM_ACTIVATEAPP 0x00473D30: SceneRun.activate)
    this.b2EE = 0;         // the left double click this frame (its second press; CursorSprite::RunUpdate)
    this.b2E4 = 0;         // the right one (no reader)
    this.f49C = 0;         // set to 10 by a click on a sprite (meaning TBD)
    this.b2DA = 0;         // the left button this frame (SceneRun.prepareDrawFrame)
    this.b2DB = 0;         // ... and the last frame
  }

  get b2B() { return this.f2B; }   // petbrain / goalmanager's name for the screen-saver byte

  // CShlGlobals::LoadGlobals 0x00454110 (the registry part); now: time(NULL) (PORT: the caller's clock)
  loadGlobals(reg, product = 2, now = 0) {
    this.f28 = 1;
    this.f274 = 2;
    this.f278 = product;
    for (const [name, field, d] of SHL_VALUES) this[field] = reg.get(name, d === null ? now : d);
    if (this.f30) {
      for (const [name, field, d] of SHL_RETAIL_VALUES) {
        const v = reg.get(name, d === null ? OWNER_DEFAULT : d);
        this[field] = Array.isArray(v) ? [...v] : v;
      }
    }
    for (const [name, field, d] of SHL_DEBUG_VALUES) this[field] = reg.get(name, d);
    this.f368 = this.f1C ? 14 : CTOR_368;
    return this;
  }
}

// CDlgGlobals::LoadGlobals 0x00455260: [value name, fields, default]
export const DLG_VALUES = [
  ['Max Auto Save Photos', ['f2C'], 256], ['Photo Dialog Position', ['f3C'], null],
  ['Make Starter Position', ['f4C'], null], ['Family Tree Position', ['f14'], [100, 100, 600, 600]],
  ['Confirm Web Launch', ['f166'], 1], ['Warn Used Nametag', ['f167'], 1], ['Warn About Monitor', ['f16B'], 1],
  ['Warn About Sound Init', ['f16C'], 1], ['Warn About No ACM', ['f16D'], 1], ['Warn About Bad ACM', ['f16E'], 1],
  ['Warn About 8Bit Sound', ['f16F'], 1], ['Warn About Making Pet', ['f170'], 1],
  ['Warn About Performance', ['f171'], 1], ['Warn About Workspace', ['f172'], 1],
  ['Warn About No Breed', ['f173', 'f174'], 1],     // BUG (kept): one value name for two fields [ORIG-BUG OB-08]
  ['Warn About No Voice Rec', ['f175'], 1], ['Warn About No Family Model', ['f176'], 1],
];

export class DlgGlobals {
  loadGlobals(reg) {
    for (const [name, fields, d] of DLG_VALUES) { const v = reg.get(name, d); for (const f of fields) this[f] = v; }
    this.f168 = this.f169 = this.f16A = 0;
    return this;
  }

  saveGlobals(reg) {
    for (const [name, fields] of DLG_VALUES) for (const f of fields) reg.set(name, this[f]);   // +0x174 wins
  }
}

// CSSvGlobals::LoadGlobals 0x00454F90: [value name, field, default]
export const SSV_VALUES = [['SSV Mode', 'f0', 0], ['SSV Slide Delay', 'f4', 20], ['SSV Play Sound', 'f8', 1],
  ['SSV Use Wallpaper', 'f9', 0], ['SSV Showcase Msg', 'f11', 1]];

// g_SSvGlobals 0x00640A44: the screen saver's options
export class SSvGlobals {
  constructor() { this.fA = this.f10 = this.f12 = this.f14 = 0; }

  loadGlobals(reg) {
    for (const [name, field, d] of SSV_VALUES) this[field] = reg.get(name, d);
    return this;
  }

  saveGlobals(reg) {                                // CSSvGlobals::SaveGlobals 0x004550A0, at the quit
    reg.set('SSV Num Adopted', this.f14);
    reg.set('SSV Showcase Msg', this.f11);
  }

  saveOptions(reg) {                                // Petz 4.scr 0x00405699, its options dialog's OK
    for (const [name, field] of SSV_VALUES.slice(0, 4)) reg.set(name, this[field]);
  }
}

// ------------------------------------------------------------------------------- DownloadInfo
// MSVCRT _stricmp (C locale): A-Z folded to a-z, then bytes
export const stricmpKey = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// DownloadedPetz_Compare 0x005377E0: no flags bit 3 (value 8) first, then dogs first (+0x310
// descending, only when neither has bit 3), then _stricmp of the display text +0x330
export function cmpPetz(a, b) {
  if ((a.flags ^ b.flags) & 8) return a.flags & 8 ? 1 : -1;
  if (!(a.flags & 8) && a.dog !== b.dog) return b.dog - a.dog;
  return cmpStr(stricmpKey(a.display), stricmpKey(b.display));
}

// RCDATA 1003: u32 count, count x 72 bytes: char[32] class, char[32] name, s32 id, s32 kind
function records(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const str = (o) => { let e = o; while (e < o + 32 && u8[e]) e++; return String.fromCharCode(...u8.subarray(o, e)); };
  const out = [];
  for (let i = 0, n = dv.getUint32(0, true); i < n; i++) {
    const o = 4 + 72 * i;
    out.push([str(o), str(o + 32), dv.getInt32(o + 64, true), dv.getInt32(o + 68, true)]);
  }
  return out;
}

async function strings(io, manifest, module) {
  const out = new Map();
  for (const f of manifest[`${module}/STRING`] ?? []) {
    const text = new TextDecoder('utf-8').decode(await io.fetchBuf(`${module}/STRING/${f}`));
    for (const ln of text.split('\n')) {
      const t = ln.indexOf('\t');
      if (t >= 0) out.set(Number(ln.slice(0, t)), ln.slice(t + 1).replace(/\r$/, ''));
    }
  }
  return out;
}

// XDownload::GetDefaultLoadInfoFromDLL 0x004392F0's LoadInfo: +0 id, +2 name = STRING 1000, +0x102 =
// STRING 1001, +0x330 display = STRING 1004 or else 1001, +0x310 dog, +0x314 flags = record 0's kind
export function loadInfo(module, recs, strs, dog = 0) {
  const s1001 = strs.get(1001) ?? '';
  const e = { id: recs[0][2], name: strs.get(1000) ?? '', breed: s1001, display: strs.get(1004) || s1001, dog,
    flags: recs[0][3], module };
  if (strs.get(1100) && /^(Cat|Dog)z\//.test(module)) e.ages = strs.get(1100);   // PetzExtraDownloadInfo::Find 0x005525A0
  return e;
}

// UserAreaFindFiles: files: Map(file name -> bytes)
export const EDITOR_COPYRIGHT = 'Playscene Editor (c) 1999 PF. Magic / Mindscape / TLC / Mattel';   // 0x0062E2A8
export const PETZ_VERSION = 0x44000007;            // g_ShlGlobals+0x34
// PORT: a deliberate difference.  The 4.00 exe takes only its own number; scenes made with Ubi Soft's 4.2 are the same
// but for it, and taken too
export const SCENE_VERSIONS = [PETZ_VERSION, 0x44000004];
export function isValidUserArea(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 8 || !SCENE_VERSIONS.includes(v.getUint32(0, true))) return false;
  return String.fromCharCode(...data.subarray(8, 8 + Math.min(v.getUint32(4, true), 256))).split('\0')[0] === EDITOR_COPYRIGHT;
}
export function findUserAreas(files) {
  return [...files.keys()].sort((a, b) => cmpStr(stricmpKey(a), stricmpKey(b)))
    .filter((f) => f.toLowerCase().endsWith('.env') && isValidUserArea(files.get(f))).map((f) => f.slice(0, f.lastIndexOf('.')));
}

// PORT: which game the extracted files are from: 0 Catz 4, 1 Dogz 4, 2 both (each was sold on a CD of its own)
export function installedProduct(manifest) {
  const has = (kind) => Object.keys(manifest).some((k) => k.startsWith(`${kind}/`) && k.endsWith('/RCDATA'));
  return has('Catz') ? (has('Dogz') ? 2 : 0) : 1;
}

// DownloadInfo::LoadAll 0x005375E0. io: {fetchJson, fetchBuf}
export class Downloads {
  static async load(io, product = 2, f30 = 1, userEnv = null) {
    const d = new Downloads();
    const manifest = await io.fetchJson('manifest.json');
    const mods = (kind) => Object.keys(manifest).filter((k) => k.startsWith(`${kind}/`) && k.endsWith('/RCDATA')
      && manifest[k].includes('1003.bin')).map((k) => k.slice(0, -'/RCDATA'.length));
    const info = async (m) => [records(await io.fetchBuf(`${m}/RCDATA/1003.bin`)), await strings(io, manifest, m)];
    const byName = (a, b) => cmpStr(stricmpKey(a.split('/')[1]), stricmpKey(b.split('/')[1]));
    d.toyz = [];
    for (const kind of ['Toyz', 'Clothes']) {
      for (const m of mods(kind).sort(byName)) {
        const [recs, strs] = await info(m);
        const e = loadInfo(m, recs, strs);
        if (d.toyz.some((q) => q.id === e.id) || !((e.flags & 1) || f30)) continue;
        d.toyz.push(e);
        for (const [cls, disp, rid, flags] of recs.slice(1)) {        // LoadInfo::ExtraToyDllItem
          d.toyz.push({ id: rid, name: disp, breed: disp, display: disp, dog: 0, flags, module: m, extra: cls });
        }
      }
    }
    d.petz = [];
    for (const [kind, dog, skip] of [['Dogz', 1, 0], ['Catz', 0, 1]]) {
      if (product === skip) continue;
      for (const m of mods(kind).sort()) {
        const [recs, strs] = await info(m);
        const e = loadInfo(m, recs, strs, dog);
        if (((e.flags & 1) || f30) && !d.petz.some((q) => q.id === e.id)) d.petz.push(e);
      }
    }
    d.areas = [];
    for (const m of mods('Area').sort()) {
      const [recs, strs] = await info(m);
      const e = loadInfo(m, recs, strs);
      if (((e.flags & 1) || f30) && !d.areas.some((q) => q.id === e.id)) d.areas.push(e);
    }
    d.areas.sort((a, b) => cmpStr(stricmpKey(a.name), stricmpKey(b.name)));
    d.petz.sort(cmpPetz);
    d.toyz.sort((a, b) => b.id - a.id);
    d.userAreas = findUserAreas(userEnv ?? new Map());
    d.userEnv = new Map([...(userEnv ?? new Map())].map(([f, v]) => [f.slice(0, f.lastIndexOf('.')), v]));
    return d;
  }

  areaNames() { return this.areas.map((e) => e.name); }
}

// ------------------------------------------------------------------------------- session ids
// GetNewSessionID 0x00526690 (no rand()): from start, one pass over the pets' +0x3698 and one over
// the adopted LoadInfo ids, +1 on each match met, repeated until a pass matches nothing
export function getNewSessionID(start, petIds = [], adoptedIds = []) {
  let i = start;
  for (;;) {
    let hit = false;
    for (const p of petIds) if (p === i) { i++; hit = true; }
    for (const a of adoptedIds) if (a === i) { i++; hit = true; }
    if (!hit) return i;
  }
}

const SID_MIN = 100;           // FixSessionID's floor (0x0059C4C8)

// AlpoSprite::FixSessionID 0x00521190: an id below 100, or one another sprite has -> the first free one
// from max(id, 100) on (here for the import order)
export function fixSessionId(run, t) {
  const ob = run.session ?? null;
  const used = new Set(ob ? ob.spriteIds(true, t) : [...run.toys, ...run.crib].filter((q) => q !== t && run.beh[q.id]).map((q) => q.sid ?? -1));
  let sid = t.sid ?? -1;
  if (sid < SID_MIN || used.has(sid)) {
    sid = Math.max(sid, SID_MIN);
    t.sid = null;                                // (not on the list yet: it does not count itself)
    if (ob) sid = ob.newSessionId(sid);          // (a toy about to be deleted does not count here, only above)
    else while (used.has(sid)) sid += 1;
  }
  t.sid = sid;
  return sid;
}
