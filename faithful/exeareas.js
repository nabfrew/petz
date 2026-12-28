// The three areas inside Petz 4.exe: the Playpen, the Desktop ("Fullscreen") and the screen saver, and the screen
// saver's own program Petz 4.scr:
import { AreaHooks } from './areahooks.js';
import * as SS from './spritesearch.js';
import * as SM from './shellmenu.js';
import { SurfaceMap } from './toyphys.js';
import { MsvcRand } from './petmath.js';
import { SSvGlobals } from './shell.js';
import { deleteSprite } from './goalssv.js';
import { xcursor } from './cursorsprite.js';
import { setStageSize, W, H } from './scene.js';

const STAGE = [1024, 768];                           // an ordinary area's window
const ARROW = -100;                                  // CursorType: IDC_ARROW
const NOT_GRABBED = 0x29A;
export const DESKTOP_FILL = 0xF4;                    // PORT: the plain picture of a desktop
export const DEFAULT_PICTURE = [406, 396];           // Petz 4.scr BITMAP 503; one product: the exe's 501 (Dogz) / 502 (Catz)
const BORDER = 10;                                   // 0x0041431C
export const MODES = ['Showcase', 'Slide Show', 'RANDOM'];   // DIALOG 2003's 3129

export class ExeArea extends AreaHooks {
  constructor(name) {
    super();
    this.name = name;
    this.sc = { scene: name, background: '', sprites: [], ledges: [], toys: [], adjRegion: [], flags: {}, random: {} };
  }
  get physics2d() { return true; }
  get footsteps() { return false; }                  // PlayFootstep (vslot 0x80): Area's empty 0x00526F70
  lairs(run) { return []; }
  hasMice() { return false; }
  moveMice(ses, run) {}                              // Area::MoveMice 0x005286D0: without a lair nothing
  holeType(x, y) { return null; }
  windowSize(ob) { return null; }                    // its window's client size, null: as the playscenes'
  // Area's own answers: surface 0, horizon 0, no walls
  surface(run) {
    const cols = (run.playpen[2] + 7) >> 3, rows = (run.playpen[3] + 7) >> 3;
    return new SurfaceMap({ cellSize: 8, cols, rows, map: new Uint8Array(cols * rows),
      horizon: new Array(cols).fill(0), wall: new Array(cols).fill(0) }, run.playpen);
  }
  initArea(run) {}                                   // Area::RealInitArea: nothing of its own

  // Area::LoadBackground 0x005273F0: the wallpaper as the tile port, or XStage::KillTilePort 0x00469560
  loadBackground(run) {
    const ob = run.session;
    if (this.usesBackground(ob)) { if (SM.loadWallpaper(ob, run)) ob.loadTilePort(run); } else if (ob.xstage) ob.xstage.killTilePort();
  }
}

// The screen (CShlGlobals' ctor: GetDeviceCaps -> +0x288) and its work area (SPI_GETWORKAREA -> +0x29C) in pixels.
// PORT: between two frames, and an area that is up keeps its window until it is gone to again
export function setDesktop(ob, w, h, work = [w, h]) {
  ob.desk = [w, h];
  ob.work = [...work];
  setStageSize(W, H, [Math.max(w, STAGE[0]), Math.max(h, STAGE[1])]);
}

function fit(ob, run) {
  if (!(run.user instanceof ExeArea) || run.playpen === ob.playpen) return;
  run.playpen = ob.playpen;
  run.surface = run.user.surface(run);
}

// CShlGlobals::SetShlRect 0x00453CE0: g_ShlGlobals+0x2AC = (0, 0) to `size`, and theirScreenDrawPort's size
export function setShlRect(ob, size) {
  if (ob.playpen[2] === size[0] && ob.playpen[3] === size[1]) return;
  const rect = [0, 0, ...size];
  setStageSize(...size);
  ob.playpen = rect;
  ob.shl.r2AC = [...rect];
  for (const run of ob.runs()) fit(ob, run);
  if (!ob.xstage) return;
  ob.xstage.resize(rect);
  for (const run of ob.runs()) run.screen = ob.xstage.screen;
}

// The window of the area gone to: MoveMyWindow (vslot 0xD4) with its WM_SIZE, or SetUpMyWindow (vslot 0x120)
export function setUpWindow(ob, run) {
  setShlRect(ob, (run.user instanceof ExeArea ? run.user.windowSize(ob) : null) ?? STAGE);
  fit(ob, run);
}

// The user gives the Playpen's window another size: WM_SIZE, PetzApp::DoWM_SIZE 0x004751A0, no larger than the work area
// (GetMaxWindowSize 0x0052B6E0).  Everything outside is moved back in (Oberon::FixSpritesOffscreen).  PORT: the client
// area's size; in the original the frame and the menu bar are inside the limit
export function resizePlaypen(ob, w, h) {
  const run = ob.current.run;
  if (ob.work) { w = Math.min(w, ob.work[0]); h = Math.min(h, ob.work[1]); }
  if (!(run.user instanceof PlaypenArea) || w <= 0 || h <= 0) return;     // (0x00472FBA)
  ob.playpenSize = [w, h];
  setShlRect(ob, [w, h]);
  run.user.loadBackground(run);
  ob.fixSpritesOffscreen(run);
}

export class PlaypenArea extends ExeArea {
  constructor() { super('Playpen'); }
  get climbable() { return true; }
  windowSize(ob) {
    if (!ob.playpenSize) {                           // RealInitArea 0x0052B4C0
      const r = ob.reg.get("Playpen's AreaRect", null);
      ob.playpenSize = r ? [r[2] - r[0], r[3] - r[1]] : null;
    }
    return ob.playpenSize && ob.work ? ob.playpenSize.map((n, i) => Math.min(n, ob.work[i])) : ob.playpenSize;
  }
  usesBackground(ob) { return true; }
}

export class TransitoryArea extends ExeArea {
  constructor(name) { super(name); this.before = null; }     // +0x690
  get menu() { return false; }
  realGoToArea(run) { this.before = run.session.previous; }
}

export class FullscreenArea extends TransitoryArea {
  constructor() { super('Fullscreen'); this.f694 = 0; }      // minimized: another program is in front
  get shlMode() { return 3; }
  windowSize(ob) { return ob.work; }                 // Area_Transitory::SetUpMyWindow 0x0052AE80: the work area

  // XStage::FillStage 0x004693A0(3)
  fillStage(ob) {
    if (!ob.xstage) return;
    const pic = ob.desktopPicture ? ob.desktopPicture() : null;
    ob.xstage.fillStage(3, pic ?? new Uint8Array(ob.xstage.save.length).fill(DESKTOP_FILL));
  }

  realGoToArea(run) {
    const ob = run.session;
    this.f694 = 0;
    ob.photo = null;                                 // DestroyWindow(g_DlgGlobals+0x24)
    ob.dlg.f28 = 0;
    this.fillStage(ob);
    super.realGoToArea(run);
  }

  afterGoToArea(run) { run.session.pushEventToAllPetz(0x32); }

  message(run, kind, x = 0, y = 0) {
    if (kind === 'activate') {
      if (!x) this.f694 = 1;
      else if (this.f694) { this.f694 = 0; this.fillStage(run.session); }
    }
    return false;
  }
}

export class ScreenSaverArea extends TransitoryArea {
  constructor() {
    super('Screen Saver');
    this.at = [0, 0];                                // +0x698 / +0x69C
    this.password = false;                           // +0x6A4
    this.checked = null;                             // DoPasswordCheck's last time
    this.rect = STAGE;                               // +0x6AC: the window before (RealGoToArea 0x0052C6D0)
  }
  // Area_ScreenSaver::SetUpMyWindow 0x0052BCC0: the whole screen
  windowSize(ob) {
    this.rect = ob.playpen.slice(2);
    return ob.desk;
  }
  get shlMode() { return 4; }
  get movesCase() { return false; }
  get hidesPetz() { return false; }
  get banner() { return false; }
  usesBackground(ob) { return !!ob.ssv.f9; }

  // PORT: GetNewSSProp makes any installed toy on the spot: the files of all of them are loaded ahead
  async preload(io, run) {
    for (const e of run.session.downloads.toyz) if (!e.extra && !run.session.kitOf(e.name)) await run.loadToy(io, e.name);
  }

  // RealGoToArea 0x0052C6D0 up to Area_Transitory's
  realGoToArea(run) {
    const ob = run.session;
    if (!ob.shl.f7) ob.cursorHidden = true;          // "Debug Screen Saver"; ShowCursor(0)
    this.at = run.at !== null ? [...run.at] : [0, 0];
    this.password = !!(ob.ssv.fA && ob.verifyPassword);
    ob.shl.f29 = 0;                                  // SetUpMyWindow 0x0052BCC0
    if (ob.xstage) {
      ob.xstage.fillStage(4);
      ob.xstage.fB4 = !ob.ssv.f9;
    }
    xcursor(run).jumpCutToCursor(ARROW, true);
    super.realGoToArea(run);
  }

  afterGoToArea(run) {
    run.shl.f2B = 1;
    run.shl.f368 = 0;                                // CheckForPetToComeOut at once
  }

  // HandleScreenSaverMessage 0x0052C4B0
  message(run, kind, x = 0, y = 0) {
    if (!run.shl.f2B || !['key', 'button', 'move'].includes(kind)) return false;
    if (kind !== 'key') run.at = [x, y];             // (GetCursorPos)
    if (kind === 'move') {
      if (Math.abs(x - this.at[0]) < 2 && Math.abs(y - this.at[1]) < 2) return true;
    }
    this.endScreenSaver(run);
    return true;
  }

  // DoPasswordCheck 0x0052CD40: true without a password; not again within 200 ms
  doPasswordCheck(run) {
    if (!this.password) return true;
    const now = run.tick * 30;
    if (this.checked !== null && now - this.checked < 200) return false;
    const ok = !!run.session.verifyPassword();
    this.checked = now;
    return ok;
  }

  // EndScreenSaver 0x0052CB20
  endScreenSaver(run) {
    const ob = run.session;
    if (!ob.shl.f2B) return;
    if (ob.ssv.fA && !this.doPasswordCheck(run)) {
      this.at = run.at !== null ? [...run.at] : [0, 0];
      return;
    }
    ob.shl.f2B = 0;
    ob.cursorHidden = false;
    xcursor(run).jumpCutToCursor(0, true);
    if (this.before !== null && this.before.run !== run) ob.pending = this.before;
    else ob.goToAreaByName('Family Room');
  }

  // RealExitArea 0x0052C850
  realExitArea(run) {
    const ob = run.session;
    let lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const sp of lst) {
      const b = SS.isPet(sp) ? sp.pet.brain : sp.mouseObj ?? null;
      if (!b) continue;
      b.detachSprites(-1, NOT_GRABBED);
      if (!SS.isPet(sp) || b.noSave) deleteSprite(run, sp);
    }
    lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const sp of lst) if (SS.isToy(sp)) deleteSprite(run, sp);
    if (ob.xstage) ob.xstage.fB4 = false;
    setShlRect(ob, this.rect);
    ob.shl.f2B = 0;
    ob.cursorHidden = false;
  }
}

export const AREAS = { 'Screen Saver': ScreenSaverArea, Fullscreen: FullscreenArea, Playpen: PlaypenArea };

// ------------------------------------------------------------------------------------- Petz 4.scr
// (rand() >> 2) % n as C has it.  PORT: 0 for n = 0 (there a division by zero) [ORIG-BUG OB-462]
export function crand(rng, n) {
  const v = rng.rand() >> 2;
  return n ? v % Math.abs(n) : 0;
}

// DoWM_USER_SSVACTIVATE 0x0052C000
export function doWmUserSsvactivate(ob, password) {
  if (ob.shl.f2B || !ob.shl.f2C) return;
  ob.ssv.fA = password ? 1 : 0;
  ob.goToAreaByName('Screen Saver');
}

// WM_COMMAND 20001, DoIDM_FILE_ACTIVATESSV 0x0052C130, then Petz 4.scr's WM_CREATE 0x004012EF
export function activateSsv(ob) {
  const rng = new MsvcRand(ob.timeNow() >>> 0);      // srand(time(NULL))
  rng.rand();                                        // CShlGlobals' constructor 0x0040528D, in the globals 0x00402BFD
  const ssv = new SSvGlobals().loadGlobals(ob.reg);
  let mode = ssv.f0;
  if (mode === 2) mode = crand(rng, 2);
  const alone = mode === 0 && ob.reg.get('SSV Num Adopted', 0) === 0;
  if (mode === 0 && !alone) { doWmUserSsvactivate(ob, !!ob.verifyPassword); return; }
  ob.slideshow = new SlideShow(ob, rng, ssv, alone);
}

// Petz 4.scr's Slide Show: SSvInit 0x0040186D, the picture 0x00401E59 (every 50 ms), WndProc's messages
export class SlideShow {
  constructor(ob, rng, ssv, nag = false) {
    this.ob = ob; this.rng = rng; this.ssv = ssv;
    this.pictures = [...ob.storePix.keys()].filter((n) => n.toLowerCase().endsWith('.bmp')).sort();
    this.count = this.pictures.length + 1;           // the last one: the default picture
    this.next = 0;                                   // in 17 ms
    this.nag = nag;                                  // DIALOG 10067 is up
    this.nagMs = null;
    this.at = null;                                  // the pointer when it started, 0x004167B0 (or its first move)
    this.near = false;                               // 0x00416855: its last move was next to there
    this.done = false;
  }

  size(name) {
    const d = this.ob.storePix.get(name);
    if (d.length < 26) return null;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    return [dv.getInt32(18, true), dv.getInt32(22, true)];
  }

  // 0x00401E59 at timeGetTime() `ms` in a W x H window -> what to paint, or null.  In a window under 640 x 480 (the
  // Display Properties' preview, 0x004015BA) everything is scale[0] / scale[1] its size, but for the wallpaper's tile,
  // which is drawn whole and only steps that far (0x00401DDE), and there is no border and no text
  draw(ms, W, H) {
    const t = Math.floor(ms / 17);
    if (t <= this.next) return null;
    const k = crand(this.rng, this.count);
    const out = { wallpaper: this.ssv.f9 ? this.ob.reg.get('Playpen Wallpaper', 'Logo') : null, picture: null, rect: null, border: 0, text: null, scale: null };
    const small = W < 640 || H < 480;
    if (small) out.scale = Math.trunc(640 / Math.max(1, W)) > 3 ? [3 * W, 1280] : [W, 640];
    const name = k === this.count - 1 ? 'default' : this.pictures[k], dflt = name === 'default';
    const size = dflt ? DEFAULT_PICTURE : this.size(name);
    if (size !== null) {
      const [w, h] = small ? size.map((n) => Math.floor(n * out.scale[0] / out.scale[1])) : size;
      const border = small ? 0 : BORDER, m = dflt ? 40 : 2 * border;
      // the default picture: 20 from the left, but at the top edge itself (0x004020FB pushes the bare remainder)
      const x = crand(this.rng, W - w - m) + (dflt ? 20 : border);
      const y = crand(this.rng, H - h - m) + (dflt ? 0 : border);
      out.picture = name; out.rect = [x, y, x + w, y + h]; out.border = dflt ? 0 : border;
      if (dflt && this.count === 1 && !small) out.text = [5303, [x - 25, y + h + 7, x + w + 25, y + h + 0x50]];
    }
    this.next = t + this.ssv.f4 * 60;
    return out;
  }

  // DlgProc 0x00402636's timer: every 10 s the dialog (w x h) elsewhere -> [x, y] or null
  nagPlace(ms, W, H, w, h) {
    if (this.nagMs === null) this.nagMs = ms;
    if (ms - this.nagMs < 10000) return null;
    this.nagMs = ms;
    const x = crand(this.rng, W - w - 20) + 10;
    return [x, crand(this.rng, H - h - 20) + 10];
  }

  // A key (x its code), a button, a mouse move, 'nag' (the dialog's answer) -> the show is over.  Space: the next
  // picture at once (0x00401839; the caller draws).  A key and a button post WM_CLOSE, and so does the pointer more than
  // 4 pixels away, |dx| + |dy| (DefScreenSaverProc 0x00405F18).  WndProc drops a WM_CLOSE after a move of less than 2
  // (0x0040106C), so a key or click with the mouse just nudged does nothing the first time [ORIG-BUG OB-570]
  message(kind, x = 0, y = 0) {
    if (this.nag) {
      if (kind !== 'nag') return false;
    } else if (kind === 'key' && x === 0x20) {
      this.next = 0;
      return false;
    } else if (kind === 'move') {
      if (this.at === null) this.at = [x, y];
      const dx = Math.abs(x - this.at[0]), dy = Math.abs(y - this.at[1]);
      this.near = dx < 2 && dy < 2;
      if (dx + dy <= 4) return false;                // 0x004155DC
    }
    if (this.near && kind !== 'nag') { this.near = false; return false; }
    this.done = true;
    this.ob.slideshow = null;
    return true;
  }
}

// WM_COMMAND 20012, DoIDM_OPTIONS_SCREENSAVER 0x0052C2A0, a generator (DIALOG 2003, DlgProc 0x0040275C)
export function* doSsvOptions(ob) {
  const ssv = new SSvGlobals().loadGlobals(ob.reg);
  const ans = yield { kind: 'dialog', id: 2003, modes: [...MODES], mode: ssv.f0, seconds: ssv.f4, sound: !!ssv.f8, wallpaper: !!ssv.f9 };
  if (!ans || ans.id !== 1) return;
  ssv.f0 = Math.max(0, Math.min(2, Math.trunc(ans.mode)));
  ssv.f4 = Math.max(1, Math.min(300, Math.trunc(ans.seconds)));
  ssv.f8 = ans.sound ? 1 : 0;
  ssv.f9 = ans.wallpaper ? 1 : 0;
  ssv.saveOptions(ob.reg);
  ob.ssv.loadGlobals(ob.reg);                        // message 0x85C to the game: LoadGlobals 0x00454F90
}
