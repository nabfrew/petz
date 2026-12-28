// The session: Oberon (g_Oberon 0x00643AC0) and the frame of PetModule::DoDrawFrame 0x0056F3C0 over
// every area.
import { GeneticsLib, kitName } from './genetics.js';
import { clothesHooks } from './clotheshooks.js';
import { readPet } from './petfile.js';
import * as US from './userscene.js';
import { SceneRun } from './sceneanim.js';
import { cursorFoley } from './cursorsprite.js';
import { defaultState, fixZOrder, setStageSize, W, H } from './scene.js';
import { MsvcRand, timeGetTime } from './petmath.js';
import { XStage } from './xstage.js';
import { CircleTables } from './render.js';
import { PLAYPEN } from './scenebeh/_engine.js';
import { Registry, ShlGlobals, DlgGlobals, SSvGlobals, Downloads, getNewSessionID } from './shell.js';
import * as XA from './exeareas.js';
import { Case, loadCaseStrips, checkForPetToComeOut, loadPetz, initPetSpriteTail } from './petcase.js';
import { loadAdptStrips, femalePct, runAdoptCertificate } from './adoption.js';
import * as PM from './petmodule.js';
import { NewPet, timeNow } from './petinit.js';
import { GoalManager } from './goalmanager.js';
import { makeRegistry } from './petbrain.js';
import { pushEventToAllPetz } from './petsensors.js';
import { EMPTY_SPRITE } from './goalmanager.js';
import { switchToNewEnvironment } from './hostchar.js';
import { clipToPlaypen } from './toybeh/_foley.js';
import * as SS from './spritesearch.js';
import * as GM from './gotomenu.js';
import * as CS from './caseshelf.js';
import * as SM from './shellmenu.js';
import * as VO from './voice.js';                  // VOICE
import * as PI from './petimport.js';
import * as OP from './oldpets.js';
import * as MI from './mice.js';
import { loadPictureDialog } from './sprite_pict.js';
import { initOberonHart, exitAreaHart } from './hart.js';
import { initOberonBanner } from './banner.js';
import { installBornShell, petLnz } from './born.js';       // births and growing up (after the other imports: TDZ)
import { EngineError } from './goalssv.js';

export const FIXED_AREAS = ['Family Room', 'Adoption Center', 'Clothes Closet', 'Toy Closet', 'Editor'];
export const EXE_AREAS = ['Screen Saver', 'Fullscreen', 'Playpen'];   // Area_ScreenSaver / _Fullscreen / _Playpen
const NOT_BUILT = new Set(['Editor']);          // PORT: no playscene to build
const NO_MOVE = new Set(['Adoption Center']);   // GetMoveCase / GetMovePetz false
// GetShlMode (vslot 0xE4): Area 0x00527090 2; Adoption Center 0; Toy Closet 1 (ToyCloset!0x100011E0)
const SHL_MODE = { 'Adoption Center': 0, 'Toy Closet': 1 };

// an area's name (area+0x322, STRING 1000) -> its scenes/ and Area/ folder
export const sceneDir = (name) => name.replace(/ /g, '_');
const removeIn = (arr, x) => { const i = arr.indexOf(x); if (i >= 0) arr.splice(i, 1); };

// One entry of Oberon's area table: the name, its RC1003 kind (bit 6 = GetIsTravelEnv), the SceneRun
export class AreaEntry {
  constructor(name, kind = 0, run = null) { this.name = name; this.kind = kind; this.run = run; }
  get trn() { return this.name.endsWith('Trn') && !this.run?.user; }
}

export const preloadStoredClothes = async (io, store) => clothesHooks.preloadSavedKits?.(io, savedSpecs(store));   // (index.html)
// every stored .pet's ClothingSpec array (clothes.js preloadSavedKits)
function savedSpecs(store) {
  const out = [];
  for (const data of store.values()) {
    try { const p = readPet(data).petzinfo; if (p && p.lnz) out.push(p.lnz.clothing_specs); } catch { /* not a pet */ }
  }
  return out;
}

// The rand() draws between InitMath's srand (0x0046BAB0) and InitOberon: XStage's circle tables (0x0043A390,
// one set for every sprite of the process), the PlanSwitchSprite ctor's 0x00509470.
export function processStart(rng, statics) {
  statics.circles = new CircleTables(rng);
  statics['PlanSwitchSprite+18'] = (rng.rand() >> 2) % 100 >= 50 ? 4 : 0x1D;
}

export class Oberon {
  // Oberon::InitOberon 0x00549150 and PetzApp::Init's steps 31 / 32.
  // makePet(session, run, entry) -> a Brain whose start is deferred (Sprite_Case::LoadPetz starts
  // it); synchronous, so its assets are loaded ahead (makeLnzPet). store: Map(file name -> .pet bytes),
  // the "\Adopted Petz\" folder (petmodule.js); kitFor(lnz) -> a fresh {pd, getBdt, scp, tables}
  // for each pet the session makes (newPet: synchronous, so loaded ahead); PetSprite: its class
  // The user's own files, Map(name -> bytes): pictures, the BMPs chosen for the picture frames (web/
  // sprite_pict.js); tz(t): the seconds local time is ahead of UTC (default: UTC); userEnv, the Playscene Editor's scenes (shell.js findUserAreas)
  static async create(io, { seed = 1, registry = null, adopted = [], stage = 'dirty', product = 2, now = 0,
    makePet = null, reseed = null, states = {}, only = null, pal = null, itable = null, store = null,
    kitFor = null, PetSprite = null, workH = null, intro = false, pictures = null, userEnv = null, tz = null,
    uptime = null, screen = null, desktop = null, exeAreas = XA.AREAS } = {}) {      // exeAreas: plyplayer.js's own; uptime: timeGetTime() at the start: the seed, every clock and Randomize
    const ob = new Oberon();
    ob.statics = {};
    ob.uptime = uptime ?? 0;
    ob.rng = new MsvcRand(uptime === null ? seed : Math.trunc(uptime / 17));
    if (uptime !== null) { processStart(ob.rng, ob.statics); reseed = Math.trunc(uptime / 17); }
    ob.now = now;
    ob.reg = registry ?? new Registry();
    ob.shl = new ShlGlobals().loadGlobals(ob.reg, product, now);
    ob.sidRuns = [];                             // (newSessionId)
    ob.moreSids = new Set();
    ob.shl.f2C = 0;                              // init done: set at the end of PetzApp::Init
    ob.shl.f2D = 0;                              // shutting down
    ob.shl.f240 = ob.shl.f240 || '';
    ob.dlg = new DlgGlobals().loadGlobals(ob.reg);
    ob.dlg.f34 = 0;                              // timer messages to skip
    ob.dlg.f60 = 0;
    ob.dlg.f24 = 0;                              // the photo dialog's HWND (none: PORT)
    ob.dlg.f28 = 0;                              // the photo dialog is up
    ob.dlg.f29 = 0;                              // a photo asked for
    ob.dlg.f30 = 0;                              // in a transition scene (XxxTrn, the journey): no photos (goToArea)
    ob.dlg.photoDef = 1052;                      // the photo dialog's default button (DM_SETDEFID)
    ob.dlg.photoBg = null;                       // its check box 1055
    ob.dlg.photoCmd = null;                     // a WM_COMMAND posted to it
    ob.dlg.f38 = 0;                              // the last photo kind
    ob.shl.f2A0 = 0;                             // the work area: top, bottom (BuildGotoMenu's caps)
    ob.shl.f2A8 = workH ?? GM.WORK_AREA_H;
    ob.winmenu = null;
    ob.downloads = await Downloads.load(io, product, 1, userEnv);
    ob.pictures = pictures ?? new Map();
    ob.manifest = io.manifest ?? await io.fetchJson('manifest.json');
    ob.geneticsLib = await GeneticsLib.create({ ...io, manifest: ob.manifest });   // the Linez LnzInfo::Mate reads (genetics.js)
    ob.store = store ?? new Map();
    if (clothesHooks.preloadSavedKits) await clothesHooks.preloadSavedKits(io, savedSpecs(ob.store));   // the stored pets' clothes (newPet is synchronous)
    ob.storeRunaway = new Map();
    ob.storeReturned = new Map();
    ob.storeMissing = new Map();                 // "\\Petz Missing Breedz\\", "\\Invalid Petz II Petz\\"
    ob.storeInvalid = new Map();
    ob.loadBoxes = [];                           // loadAdoptedPets' boxes (petmodule.js)
    ob.disk = new Map();                         // the user's files elsewhere (petimport.js)
    ob.lastClearedError = 0;                     // XApex::lastClearedError 0x006416CC
    ob.storePix = new Map();                     // "%s\\PetzPix\\" (shellmenu.js)
    ob.diaryFile = null;                         // "<exe>\\Travel Diary.dat" (diary.js), its DlgProc's statics
    ob.diaryDlg = null;
    ob.diarySeq = 0;
    ob.funPack = !!io.manifest?.['Web Fun Pack'];   // the Web Fun Pack is installed (shellmenu.js)
    ob.publisher = !!io.manifest?.Templates;         // and the Petz Publisher
    ob.photo = null;                             // the modeless photo dialog 135 while it is up
    ob.photoDib = null;                          // g_PhotoDIB 0x006424E8
    ob.menubar = null;
    ob.requests = [];                            // PetzApp::CommandList
    ob.posted = [];                              // WM_USER messages in the queue: they come before the next WM_TIMER
    ob.inFrame = false;                          // PetzApp+0x10 (g_NoSaveRetryDialog 0x00641A48): DoDrawFrame runs
    ob.werr = { their: 0, args: [], caption: 0, prologue: 0, index: 0, shut: null };   // WarnErr's statics
    ob.tasks = [];                               // the modal loops: [generator, its UI request]
    ob.petSerial = 0;
    ob.made = [];                                // the LNZ of each pet newPet made
    ob.qpcN = 0;
    ob.kitFor = kitFor;
    ob.PetSprite = PetSprite;
    ob.strings = await loadPetzStrings(io, ob.manifest);
    ob.adptStrips = await loadAdptStrips(io, ob.manifest);
    ob.events = [];
    ob.crib = [];                 // Area_Crib's host list
    ob.area = [];                 // (the Crib as the case's first parent: not an area)
    ob.tick = 0;
    ob.playpen = PLAYPEN;
    screen ??= desktop && desktop[1];            // desktop: [[w, h], [w, h]], the screen and its work area
    ob.startRect = screen ? [0, 0, ...screen] : [...PLAYPEN];   // g_ShlGlobals+0x29C, the playpen until the window is shown
    ob.shl.r2AC = [...PLAYPEN];                  // g_ShlGlobals+0x2AC..+0x2B8: the playpen rect
    ob.adopted = [...adopted];
    ob.makePet = makePet;
    ob.states = states;
    ob.only = only;
    ob.exeAreas = exeAreas;
    ob.petzList = [];             // Area::s_PetzList 0x00643260
    ob.iconList = [];             // Area::s_IconList 0x00643288
    ob.current = ob.pending = ob.previous = null;
    if (stage !== 'dirty' && stage !== null) throw new Error("a session's stage: 'dirty' or null");
    ob.stage = stage;
    setStageSize(1024, 768, [1280, 1024]);
    ob.desk = ob.work = ob.playpenSize = null;   // (exeareas.js setDesktop)
    if (desktop) XA.setDesktop(ob, ...desktop[0], desktop[1]);
    ob.xstage = stage === 'dirty' ? new XStage(new Uint8Array(W * H), PLAYPEN) : null;
    ob.io = io; ob.pal = pal; ob.itable = itable;
    ob.areas = [];
    const last = ob.reg.get('Time Last Launched', now);   // LoadGlobals' tail; none: the CShlGlobals ctor's time(NULL) 0x00453A3D
    ob.shl.f358 = last;
    ob.tz = tz ?? (() => 0);
    ob.hasTz = tz !== null;
    ob.shl.f35C = yday(last + ob.tz(last)) !== yday(now + ob.tz(now)) ? 1 : 0;
    PM.loadAdoptedPets(ob);
    ob.reg.set('Time Last Launched', now);
    ob.ssv = new SSvGlobals().loadGlobals(ob.reg);   // CSSvGlobals::LoadGlobals 0x00454F90
    PM.setNumAdoptedPetz(ob);
    ob.verifyPassword = null;                    // the screen saver's and the Desktop's outside
    ob.desktopPicture = null;                    // (exeareas.js)
    ob.cursorHidden = false;                     // ShowCursor
    ob.ended = false;                            // an error ended the game (step)
    ob.slideshow = null;                         // Petz 4.scr's Slide Show while it is up
    await SM.loadShellData(ob, io);
    await SM.fetchWallpaper(ob);
    await ob.initOberon(io);
    SM.initMenus(ob);                            // PetzApp::InitMenus 0x00476090
    if (intro) {                                 // PetzApp::Init step 29
      const g = SM.startupIntro(ob);
      if (g !== null) ob.startTask(g);
    }
    await VO.initVoice(ob, io, { warn: intro });    // VOICE: PetzApp::Init step 21 (voice.js)
    if (ob.loadBoxes.length) ob.startTask(ob.showLoadBoxes());
    ob.starting = intro || ob.loadBoxes.length > 0;                         // Init has not returned while its boxes are up
    // PetModule::InitPetModule 0x0056E390 after InitOberon: the 5 MouseSprites (mice.js);
    // each Linez load reseeds (Randomize: `reseed`, PORT)
    MI.initPetModule(ob, await MI.loadMiceKits(io), reseed);
    ob.shl.f350 += 1;                            // Number Times Run
    if (ob.shl.f387) ob.goToAreaByName('Fullscreen');       // "Start in Fullscreen": cmdline 2
    else if (!ob.adopted.length) ob.goToAreaByName('Adoption Center');
    ob.shl.f2C = 1;
    OP.fixUpV2(ob, false);                       // PetzApp::Init's last step (0x00472534)
    return ob;
  }
  *showLoadBoxes() { for (const g of this.loadBoxes) yield* g; }

  // -- the shell around the frame ------------------------------------------
  timeNow() { return this.now + Math.trunc(this.tick * 30 / 1000); }
  qpc() {
    this.qpcN++;
    return (Number((BigInt(this.now * 1000 + this.tick * 30) * 3n + BigInt(this.qpcN)) & 0xFFFFFFFFn)) || 1;
  }
  // localtime(t): a Date whose UTC fields are the local ones
  localtime(t) { return new Date((t + this.tz(t)) * 1000); }
  wallClock() { const d = this.localtime(this.timeNow()); return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]; }
  localDate() { const d = this.localtime(this.timeNow()); return [d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear()]; }
  // GetNewSessionID 0x00526690: the first id from there on that no sprite and no adopted pet has.  PORT: moreSids,
  // the sprites without an object of their own here
  // (Match::ScreenAlpo 0x00545980 leaves out what is to be deleted)
  newSessionId(start) { return getNewSessionID(start, this.spriteIds(false), this.adopted.map((e) => e.id)); }
  // the sprites' ids, those about to be deleted too if `going`, without `but`'s
  spriteIds(going, but = null) {
    const used = [...this.moreSids, ...(this.mice ?? []).map((m) => m.sid)];
    for (const r of this.sidRuns) {
      for (const q of Object.values(r.props)) if (q !== but && q.sid != null && (!q.toy || (q.id in r.beh && (going || !q.vars.delete)))) used.push(q.sid);
    }
    return [...this.allPets().filter((b) => going || !b.pet.s.vars?.delete).map((b) => b.petId), ...used];
  }
  pushRequest(kind, data = null) { this.requests.push([kind, data]); }

  // PetzApp_TimerFrame 0x00473B30 -> null (a skipped timer message) or step()'s result
  timerFrame() {
    if (this.starting) {
      // WinMain's SetTimer 0x00471B45 comes after PetzApp::Init 0x00471B23: no frame runs, and none is
      // counted, behind the start-up boxes; Init's end (step 34) clears both dialog counters
      if (this.tasks.length) return null;
      this.starting = false;
      this.shl.f4D8 = 0;
      this.dlg.f34 = 0;
    }
    this.dispatchPosted();
    if (this.dlg.f34 > 0) { this.dlg.f34--; return null; }
    if (this.dlg.f29 && !this.dlg.f28) {         // 0x00473B9B
      this.doPhotoDialog(this.dlg.f38);
      if (!this.shl.f37A) this.dlg.f29 = 0;
    }
    this.photoMessage();
    const ran = this.step();
    this.photoMessage();
    this.handleShlRequests();
    return ran;
  }

  // The message 0x85D posted to the photo dialog (shell.js postPhoto), read by the message loop between frames
  photoMessage() {
    if (!this.photoPost) return;
    this.photoPost = false;
    SM.photoPetsChanged(this);
  }

  // the WM_USER messages posted since the last WM_TIMER (which comes only with nothing else in the queue)
  dispatchPosted() {
    if (this.dlg.photoCmd !== null && !this.tasks.length) {
      const cid = this.dlg.photoCmd;
      this.dlg.photoCmd = null;
      this.photoCommand(cid, null, this.dlg.photoBg);
    }
    while (this.posted.length) {
      const g = this.shlRequest(...this.posted.shift());
      if (g) this.startTask(g);
    }
  }

  // PetzApp::HandleShlRequests 0x00472950: takes the list; the next request when the box of the one before is closed
  handleShlRequests() {
    const todo = this.requests;
    this.requests = [];
    if (todo.length) this.startTask(this.serve(todo));
  }

  *serve(todo) {
    for (const [kind, data] of todo) {
      const g = this.shlRequest(kind, data);
      if (g) yield* g;
    }
  }

  // one request -> its modal loop (a generator) or null
  shlRequest(kind, data) {
    if (kind === 4) {
      const adpt = this.run.adpt ?? null;
      if (adpt !== null) return runAdoptCertificate(this, adpt);
    } else if (kind === 5) this.handleShlRequestPhoto();     // HandleShlRequest_Photo 0x00475A90
    else if (kind === 6) {                                   // WarnErr::EngineErrorMessage 0x00470B10
      if (this.werr.index && !this.werr.their) this.werr.their = this.werr.index;
      return this.errorBox();
    } else if (kind === 7) return this.shutoffBox();         // WarnErr::EngineWarningWithShutoff 0x004713B0
    else if (kind === 9) {                                   // HandleTrackPopupMenu 0x00475B30: WinMenu's is not modal
      this.shl.f4DC = 1;
      this.startTask(this.popup(data));
    } else if (kind === 0xC && data !== null) return loadPictureDialog(this, data, CS.ownerRun);   // 0x00472BA5
    else this.event(null, 'shellRequest', kind);
    return null;
  }

  *popup(data) {
    const pick = yield { ...data, kind: 'menu' };
    this.shl.f4DC = 0;
    this.shl.f48C = this.shl.f490 = this.shl.f494 = 0;
    if (pick !== null && pick !== undefined) yield* this.wmCommand(pick);
  }

  // a WM_COMMAND through PetzApp::DoWndProc 0x00472D90: HandleWindozMessage first, then
  // PetzApp_DoWMCommand 0x004740A0 (gotomenu.js)
  *wmCommand(id) {
    if (yield* this.handleWindozMessage(id)) return;
    yield* GM.doWmCommand(this, id);
  }

  // a menu item picked between frames (the main menu's WM_COMMAND); none inside a modal loop.  PORT: the
  // menu's enable state (PetzApp_OnInitMenuPopup 0x00473E70) is the caller's
  command(id) {
    if (this.tasks.length) return false;
    this.startTask(this.wmCommand(id));
    return true;
  }

  // TranslateAccelerator(ACCELERATOR 125) between frames; none inside a modal loop
  accelerator(code) {
    if (this.tasks.length || !GM.ACCELERATORS.has(code)) return false;
    this.startTask(this.wmCommand(GM.ACCELERATORS.get(code)));
    return true;
  }

  // PetzApp::HandleShlRequest_Photo 0x00475A90
  handleShlRequestPhoto() {
    if (this.shl.f274 === 5 || this.dlg.f30) return;
    if (this.dlg.f28 && this.dlg.f24) {          // to the front, and its default button (DM_GETDEFID) pressed
      this.event(null, 'photoDialog', 'front');
      this.dlg.photoCmd = this.dlg.photoDef;
      return;
    }
    this.dlg.f29 = 1;
  }

  // The space bar in the game's window: PetzApp::DoWndProc's WM_KEYDOWN 0x004732EB (also each repeat while it is
  // held) and WM_KEYUP 0x004733AF, which takes back a photo no frame has taken yet.  In a modal loop the key is the
  // box's: false
  spaceBar(down) {
    if (this.tasks.length) return false;
    if (down) this.handleShlRequestPhoto(); else this.dlg.f29 = 0;
    return true;
  }

  // DoPhotoDialog(kind) 0x004880F0 (shellmenu.js: a task, for its warning boxes)
  doPhotoDialog(kind) { this.startTask(SM.doPhotoDialog(this, kind)); }
  // a button of the modeless photo dialog (PhotoDlgProc 0x00487690)
  photoCommand(cid, auto = null, bg = null) { return SM.photoCommand(this, cid, auto, bg); }
  resetPet(b) { resetPet(b); }                   // PetSprite::ResetPet (for shellmenu.js)

  // Oberon::HandleWindozMessage 0x0054AAB0 for a WM_COMMAND 3000..3999, a generator -> true when taken
  warnHeld() { PI.warnHeld(this); }              // the game activated (SceneRun.activate)
  filesChanged() { PI.filesChanged(this); }      // the page changed ob.store: DirSpyTask (petimport.js)
  *handleWindozMessage(menuId) {
    if (menuId < 3000 || menuId > 3999) return false;
    const adpt = this.run.adpt ?? null;
    if (this.current.name === 'Adoption Center' && adpt !== null) { adpt.loadPetz(menuId, true, true); return true; }
    const still = yield* PM.thisPetIsStillHere(this, menuId);
    if (!still) return true;
    const run = this.run;                        // MoveAlpoToHere 0x0054A5D0: Oberon+0x10, also a Trn, where the case is not
    loadPetz(this.case, this.shl, this.adopted, menuId, true, (e) => this.makeAdoptedPet(run, e), this.allPets(), true);
    return true;
  }

  startTask(gen) { this.tasks.push([gen, null]); this.advance(null, true); }
  advance(value, first = false) {
    const t = this.tasks[this.tasks.length - 1];
    const r = first ? t[0].next() : t[0].next(value);
    if (r.done) this.tasks = this.tasks.filter((x) => x !== t);   // (t may have started one of its own: DIALOG 167)
    else t[1] = r.value;
  }
  get ui() { return this.tasks.length ? this.tasks[this.tasks.length - 1][1] : null; }
  answer(value) {
    if (!this.tasks.length) throw new Error('no dialog or menu is up');
    this.advance(value);
  }

  petzString(sid) { return this.strings.get(sid) ?? ''; }
  warnErrText(err, caption, prologue, args = []) {
    const petzString = (sid) => this.petzString(sid).replace(/\\r/g, '\r');
    let text = petzString(err + 0x15DF);
    let k = 0;
    if (args.length) text = text.replace(/%[sd]/g, (m) => (k < args.length ? String(args[k++]) : m));
    return [petzString(caption), petzString(prologue) + text];
  }
  // WarnErr_Message 0x00470B50 outside a frame -> WarnErr_MessageBox 0x00470960, a generator (inside a task)
  *warnErrMessageBox(err, caption, prologue, args = []) {
    Object.assign(this.werr, { their: err, args: [...args], caption, prologue });
    yield* this.errorBox();
  }
  *errorBox() {
    const w = this.werr, err = w.their;
    const [cap, text] = this.warnErrText(err, w.caption, w.prologue, w.args);
    this.shl.f4D8 += 1;
    this.dlg.f34 += 1;
    yield { kind: 'message', caption: cap, text, err };
    this.shl.f4D8 -= 1;
    this.lastClearedError = err;                 // 0x00470AD6
    w.their = 0;
  }
  // WarnErr_Message* where nothing waits for the box; inside a frame request 6, after it, the text from the statics:
  // two errors of one frame show the later one twice [ORIG-BUG OB-550]
  warnErrMessage(err, caption, prologue, args = []) {
    if (!this.inFrame) { this.startTask(this.warnErrMessageBox(err, caption, prologue, args)); return; }
    Object.assign(this.werr, { their: err, args: [...args], caption, prologue, index: err });
    this.pushRequest(6);
  }
  // WarnErr::WarningMessageWithShutoff 0x00471460; inside a frame request 7
  warningWithShutoff(err, caption, prologue, flag) {
    const w = this.werr;
    Object.assign(w, { their: err, shut: flag });
    if (!(this.dlg[flag] ?? 1)) { this.lastClearedError = err; w.their = 0; return; }
    const [cap, text] = this.warnErrText(err, caption, prologue);
    w.args = [text, cap];                        // (theirErrorParamString1 and 2)
    if (this.inFrame) { w.index = err; this.pushRequest(7); } else this.startTask(this.shutoffBox());
  }
  *shutoffBox() {
    const w = this.werr, [text = '', cap = ''] = w.args;
    this.shl.f4D8 += 1;
    this.dlg.f34 += 1;
    const off = yield { kind: 'message', caption: cap, text, err: w.their, shutoff: true };
    this.shl.f4D8 -= 1;
    if (off) this.dlg[w.shut] = 0;
    this.lastClearedError = w.their;
    w.their = 0;
  }
  cursorFoley(kind) { cursorFoley(this, kind); }
  pushEventToAllPetz(e) { pushEventToAllPetz(this.run, e, EMPTY_SPRITE, 'cursor', null); }
  casePickPetz(c, i) { PM.casePickPetz(this, c, i); }
  // WM_CLOSE in PetzApp::DoWndProc 0x00472D90: refused in a transition scene
  wmClose() {
    if (this.current.trn) return false;
    this.quit();
    return true;
  }
  // PetzApp::Cleanup 0x00472560
  quit() {
    SM.saveGlobals(this);
    PM.quit(this);
    this.dlg.saveGlobals(this.reg);
    this.shl.f2D = 1;
    this.killOberon();
  }
  // Oberon::KillOberon 0x00549AF0: ExitArea, "Oberon's Area", the areas deleted, the Crib first
  killOberon() {
    this.exitArea(this.current);
    if (this.current.name !== 'Screen Saver') this.reg.set("Oberon's Area", this.current.name);
    if (this.playpenSize) this.reg.set("Playpen's AreaRect", [0, 0, ...this.playpenSize]);   // ~Area_Playpen 0x0052B420
    CS.saveAll(this);
  }

  // -- the pets the session makes ----------------------------------
  newPet(run, module, li, saved) {
    const names = petLnz(this.manifest, module, saved?.lnz);   // a mixed pet: its own two Linez
    const lnz = names[0], kit = kitName(names);
    const np = new NewPet(module, femalePct(module), { loaded: saved });
    const dl = this.downloads.petz.find((d) => d.module === module);
    np.li = li; np.cls = dl.id;                    // who it is: the GUID +0x39B8, the class +0x3696
    const ident = `pet:${this.petSerial++}`;
    this.made.push(kit);
    const k = this.kitFor(kit);
    const pet = new this.PetSprite(run, k.pd, k.getBdt, k.scp, [], [0, 0], ident, k.tables, { newpet: np, start: false });
    pet.s.sid = np.unfound() ? this.newSessionId(Math.max(li.session_id, 100)) : li.session_id;   // +0x3698 (FixSessionID: OB-459)
    run.beh[pet.s.id] = pet;
    run.props[pet.s.id] = pet.s;
    const b = pet.brain;
    np.finish(b);
    b.shl = this.shl;
    pet.vm.sprite = pet;
    b.loadinfo = li;
    b.module = module;
    b.lnz = lnz;
    b.display = dl.display;
    b.noSave = false;
    b.freed = false;
    (pet.s.dlinks ??= []).push(() => this.petFreed(b));
    return b;
  }

  petFreed(b) {
    PM.petDestroyed(this, b);
    delete b.pet.run.props[b.pet.s.id];
    this.case.pickSlots = this.case.pickSlots.map((q) => (q === b ? null : q));
    for (const r of this.runs()) if (r.adpt) r.adpt.slots = r.adpt.slots.map((q) => (q === b ? null : q));
    for (const e of this.adopted) if (e.brain === b) e.brain = null;
  }

  startPet(b, wasOut) {
    const run = b.pet.run;
    b.sm.clock = () => Math.trunc(timeGetTime(run) / 17);
    b.gm = new GoalManager(makeRegistry(), () => this.timeNow());
    b.f3ED0 = this.timeNow();                    // PetzInternals::Init 0x0054CD80
    b.gm.initGoalManager(b);
    initPetSpriteTail(b, wasOut);
  }

  makeAdoptedPet(run, e) {
    if ((e.petzinfo ?? null) === null) return this.makePet ? this.makePet(this, run, e) : null;
    const b = this.newPet(run, e.module, e.loadinfo, e.petzinfo);
    e.brain = b;
    b.entry = e;
    return b;
  }

  // CheckForPetToComeOut 0x0056EFD3 in the screen saver: a second sprite of an adopted pet
  makeSaverPet(run, e) {
    let b;
    if ((e.petzinfo ?? null) === null) {
      b = this.makePet ? this.makePet(this, run, e) : null;
      if (b === null) return null;
      b.pet.s.sid = this.newSessionId(4000);
    } else {
      b = this.newPet(run, e.module, { ...e.loadinfo, session_id: this.newSessionId(4000) }, e.petzinfo);
      b.pet.s.dlinks.push(() => PM.syncSaverPet(this, b));
    }
    b.ssvEntry = e;                              // +0x3E1A
    b.start(null, false);                        // (InitPetSprite's second argument is 1: +0x4912)
    b.noSave = true;
    return b;
  }

  async initOberon(io) {
    this.cribRun = CS.cribRun(this);              // (where the case's shelf toys are DLLNew'd)
    this.sidRuns.push(this.cribRun);
    await CS.loadShelfKits(io, this);
    this.case = new Case(this, await loadCaseStrips(io), this.reg.get('Case Size', 1), this.reg.get('Case Spot', null));
    //                                           ctor: 9 draws; InitCase into the Crib (its shelf)
    const c = this.case;
    c.s.caseDraw = () => c.drawOps();
    c.s.ownDirty = () => c.hostedIds();
    this.moreSids.add(c.sid);
    this.moreSids.add(this.newSessionId(1000));  // its door (0x0055CB61)
    await initOberonHart(this, io);              // g_Hart (0x005492A6): InitHart into the Crib
    this.moreSids.add(this.hart.s.vars.sid);
    this.moreSids.add(this.newSessionId(1000));  // g_CursorSprite (0x005492DB..)
    await initOberonBanner(this, io);            // g_BannerSprite (0x00549357), into the Crib (no draws)
    this.moreSids.add(this.banner.s.vars.sid);
    this.moreSids.add(this.newSessionId(1000));  // g_EmptySprite
    const kinds = new Map(this.downloads.areas.map((e) => [e.name, e.flags]));
    for (const name of FIXED_AREAS) this.areas.push(await this.build(io, name, kinds.get(name) ?? 0));
    if (this.only === null) this.moreSids.add(this.newSessionId(1000));   // the Editor's lair (Editor.env 0x1000BF1D)
    for (const name of EXE_AREAS) this.areas.push(await this.buildExe(io, name));
    for (const e of this.downloads.areas) {      // Oberon::LoadArea 0x0054AD90
      if (!this.areas.some((a) => a.name === e.name)) this.areas.push(await this.build(io, e.name, e.flags));
    }
    for (const name of this.downloads.userAreas) {   // -> Area_Editor::CreateSiblingArea (userscene.js)
      if (!this.areas.some((a) => a.name === name)) this.areas.push(await this.buildUser(io, name));
    }
    GM.buildGotoMenu(this);                      // WinMenu::BuildGotoMenu 0x00478DB0 (no draws)
    let a = this.find(this.reg.get("Oberon's Area", 'Family Room'));
    if (a === null || a.run === null) a = this.find('Family Room');
    this.current = this.pending = a;
    if (this.hasTz) for (const r of [...this.runs(), this.cribRun]) r.clock = () => this.wallClock();   // the clocks (toybeh/Cuckoo_Clock.js)
    this.goToArea(a);
  }

  async build(io, name, kind) {
    if (NOT_BUILT.has(name) || (this.only !== null && !this.only.includes(name))) return new AreaEntry(name, kind);
    const dir = sceneDir(name);
    const sc = await io.fetchJson(`scenes/${dir}.json`);
    const st = this.states[name] ?? defaultState(sc, this.shl.f278);
    const run = await SceneRun.create(io, dir, { sc, st, session: this, pal: this.pal, itable: this.itable });
    return new AreaEntry(name, kind, run);
  }

  // Area_Editor::CreateSiblingArea 0x1000BD20.  PORT: a file that cannot be read (it would end the program at the
  // entry) is left without a run: going there is the event 'unported'.
  async buildUser(io, name) {
    if (this.only !== null && !this.only.includes(name)) return new AreaEntry(name);
    await US.preloadUserScenes(io);
    let user;
    try { user = new US.UserScene(name, this.downloads.userEnv.get(name)); }
    catch (e) { if (e instanceof US.BadScene) return new AreaEntry(name); throw e; }
    const st = { product: this.shl.f278, flags: {}, choices: {} };
    return new AreaEntry(name, 0, await SceneRun.create(io, name, { st, session: this, pal: this.pal, itable: this.itable, user }));
  }

  // The areas inside the exe (exeareas.js)
  async buildExe(io, name) {
    if (this.only !== null && !this.only.includes(name)) return new AreaEntry(name);
    const st = { product: this.shl.f278, flags: {}, choices: {} };
    return new AreaEntry(name, 0, await SceneRun.create(io, name, { st, session: this, pal: this.pal, itable: this.itable, user: new this.exeAreas[name]() }));
  }

  find(name) { return this.areas.find((a) => a.name === name) ?? null; }   // strcmp
  // the loaded toy DLL `name` of whichever area has it (sceneanim.js dllNew)
  kitOf(name) { return [this.cribRun, ...this.runs()].map((r) => r.toyKit.get(name)).find((k) => k); }
  runs() { return this.areas.filter((a) => a.run !== null).map((a) => a.run); }

  // Oberon GoToAreaByName 0x0054AF90: pending = the named area, NULL when none
  goToAreaByName(name) {
    let a = this.find(name);
    if (a !== null && a.run === null) { this.event(null, 'unported', 'GoToArea', name); a = null; }
    this.pending = a;
    return a;
  }

  event(p, what, ...args) { this.events.push([this.tick, p ? p.id : null, what, args]); }

  get run() { return this.current.run; }
  get screen() { return this.xstage ? this.xstage.screen : null; }

  // PetModule::DoDrawFrame 0x0056F3C0 (PetzApp::PrepareDrawFrame first); false on a switch frame
  step() {
    this.run.prepareDrawFrame();
    this.inFrame = true;
    try { return this.drawFrame(); } finally { this.inFrame = false; }
  }

  drawFrame() {
    VO.expireFocus(this);
    if (this.runTransitions()) return false;
    this.tick++;                                 // g_ShlGlobals+0x360
    for (const r of this.runs()) r.tick = this.tick;
    this.shl.f360 = this.tick;
    const run = this.run;
    this.checkForPetToComeOut();
    // XCursor::Update 0x00434BB0: runFrame's first call
    const n = this.events.length;
    VO.frameEvents(this);                        // VOICE: DoDrawFrame's events 0x35 / 0x34
    try {
      run.runFrame();                            // Oberon::Run 0x0054A260 ..
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
      this.ended = true;                         // 0x00471C75: PostQuitMessage; the caller's: `quit`
      return false;
    }
    VO.frameEnd(this);                           // VOICE: g_VoiceRec+0xC = -1
    for (const e of this.events.slice(n)) {
      if (e[2] === 'goToArea') this.goToAreaByName(sceneDir(e[3][0]).replace(/_/g, ' '));
    }
    return true;
  }

  // PetModule::GetNonDependentPetsArray 0x0056E600: GetHostList(current, PetzMatch, 2) -> brains, without the babies
  // (vslot 0x138 GetIsDependent): a mother with hers is one pet out
  petsOut(run) {
    const out = [];
    SS.getHostList(SS.areaHost(run), out, new SS.PetzMatch(), SS.F_ALL, run);
    return out.map((sp) => sp.pet.brain).filter((b) => b && !b.petzinfo?.f5BBA2);
  }

  // g_PetSpriteList
  // PORT (test setup, no original): the session's pets have lived with every toy (personality.js knowAllToys)
  letPetsKnowToys() {
    this.petsKnowToys = true;
    for (const b of this.allPets()) b.knowAllToys();
  }
  allPets() {
    const out = [];
    for (const r of this.runs()) {
      for (const b of Object.values(r.beh)) {
        const br = b?.brain ?? null;
        if (br && b.s && 'pet' in b.s && !out.includes(br)) out.push(br);
      }
    }
    return out.sort((a, b) => (a.pet.s.alpoN ?? 0) - (b.pet.s.alpoN ?? 0));   // the list's order (SceneRun.stamp)
  }

  checkForPetToComeOut() {
    const run = this.run;
    PM.refreshEntries(this);
    const mk = (e) => this.makeAdoptedPet(run, e);
    return checkForPetToComeOut(run, this.shl, this.adopted, mk,
      { case: this.case, pets: this.petsOut(run), allPets: this.allPets() });
  }

  // Oberon::RunTransitions 0x0054A090
  runTransitions() {
    const nu = this.pending;
    if (nu === null || nu === this.current) return false;
    const old = this.current;
    this.exitArea(old);
    old.run.fixShouldIBeDeleted();
    this.previous = old;
    this.current = nu;
    Oberon.copyInput(old.run, nu.run);
    this.goToArea(nu);
    nu.run.fixShouldIBeDeleted();
    return true;
  }

  static copyInput(a, b) {
    for (const k of ['mouse', 'cursor', 'button', 'buttonPrev', 'pending', 'down', 'rdown', 'ldbl', 'rdbl', 'at',
      'lhist', 'rhist', 'chist', 'mouseHist', 'cursorRect']) b[k] = a[k];
    b.vars.sUserGrab = a.vars.sUserGrab ?? null;     // AlpoSprite::s_UserGrab: a static, one for all areas
    a.vars.sUserGrab = null;
  }

  // Area::RealExitArea 0x005282D0 and its overrides
  exitArea(a) {
    const run = a.run;
    if (a.trn) { run.realExitArea(); run.killTempAlpo(); exitAreaHart(run); return; }   // TransitionArea 0x0052A3B0 (g_Hart to the Crib)
    run.realExitArea();                          // the DLL's own part (Adoption Center: KillPetz)
    // DownloadArea::RealExitArea 0x005299B0 (the Adoption Center's override calls Area::RealExitArea directly)
    if (a.name !== 'Adoption Center' && (!run.user || run.user.stopsSound)) run.event(null, 'XSoundStopAll');
    run.killTempAlpo();
    const snap = [];
    SS.getHostList(SS.areaHost(run), snap, new SS.Match(), SS.F_ALL, run);
    for (const sp of snap) {
      if (SS.isPet(sp) && sp.pet.brain) resetPet(sp.pet.brain);
      else if (sp.mouseObj) sp.mouseObj.resetMouse();   // vslot 0x46C ResetMouse (mice.js)
      else if (SS.isToy(sp) && run.beh[sp.id]?.fixSound) run.beh[sp.id].fixSound(run, sp);   // a DLL override (toybeh/Music_Box.js)
      else if (SS.isToy(sp) && SS.getAdj(sp, 5) === 100) sp.vars.s3CA8 = 0;
    }
    exitAreaHart(run);                           // g_Hart to the Crib (0x005283DC)
    if (!run.user || run.user.hidesPetz) this.hidePetz(run);   // vslot 0x108
  }

  // Area::HidePetz 0x00528440
  hidePetz(run) {
    const m = new SS.PetzMatch();                // GetHostSize(PetzMatch, 0): direct children;
    const pets = run.area.filter((sp) => m.screenAlpo(sp) !== null);   // ScreenAlpo skips deleted
    if (!pets.length) return;
    for (const b of this.petzList) if (b) b.setShouldIBeDeleted();
    this.petzList = pets.map((sp) => sp.pet.brain);
    const adpt = run.adpt ?? null;
    if (adpt !== null && run.area.includes(adpt.s)) this.iconList = adpt.getIconList(run);   // vslot 0x2DC
    if (this.case.run === run && run.area.includes(this.case.s)) this.iconList = [...this.case.pickSlots];
  }

  // XStage::LoadTilePort: the area's background is the tile, a full redraw next
  loadTilePort(run) {
    if (!this.xstage) return;
    this.xstage.tile = run.bg;
    this.xstage.f10 = true;
    this.xstage.last = [];
    this.xstage.fixed = [];
  }

  // Area::RealGoToArea 0x005280D0 and its overrides
  goToArea(a) {
    const run = a.run;
    run.beforeCursor = null;                     // g_CursorSprite appended (0x00528108): SceneRun.cursorSlot
    XA.setUpWindow(this, run);
    if (a.trn) {                                 // TransitionArea::RealGoToArea 0x0052A2A0
      this.shl.f274 = 2;
      this.dlg.f30 = 1;                          // 0x0052A2F9; the photo dialog hidden (0x0052A32A)
      if (this.dlg.f24 && this.dlg.f28) this.event(null, 'photoDialog', 'hide');
      run.realGoToArea();
      this.loadTilePort(run);
      run.initTempAlpo();
      this.fixSpritesOffscreen(run);
      run.fixZOrder(true);
      return;
    }
    run.realGoToArea();
    const user = run.user;
    this.shl.f274 = user ? user.shlMode : SHL_MODE[a.name] ?? 2;          // vslot 0xE4 GetShlMode
    if (this.xstage) this.xstage.mode = this.shl.f274;
    if (user) user.loadBackground(run);
    else this.loadTilePort(run);
    run.initTempAlpo();
    for (const b of this.petsOut(run)) this.transferPet(b, run);   // one that jumped into a basket here from another area
    if (!NO_MOVE.has(a.name) && (!user || user.movesCase)) {
      this.moveCase(a);
      this.movePetz(run);
    }
    if (this.mice && this.mice.length) MI.moveMice(this, run);   // vslot 0xD8 Area::MoveMice 0x005286D0
    this.fixSpritesOffscreen(run);
    run.fixZOrder(true);
    if (this.dlg.f24 && this.dlg.f28 && this.dlg.f30) {   // 0x005281A0: shown again, in front, 0x85D posted to it
      this.event(null, 'photoDialog', 'show');
      this.photoPost = true;
    }
    this.dlg.f30 = 0;
    if (user) user.afterGoToArea(run);
  }

  // Oberon::MoveCase 0x0054A650
  moveCase(a) {
    const c = this.case, run = a.run, old = c.run;
    if (old !== this) {
      removeIn(old.area, c.s);
      delete old.props[c.s.id];
      delete old.beh[c.s.id];
      old.case = null;
    }
    removeIn(this.crib, c.s);
    run.area.push(c.s);
    run.props[c.s.id] = c.s;
    run.beh[c.s.id] = c;
    run.case = c;
    c.run = c.door.run = run;
    for (const b of [...c.door.inside]) this.transferPet(b, run);
    run.numberSprites();
    c.areaMoveCode(!!(a.kind & 0x40));
  }

  switchToNewEnvironment(b) { switchToNewEnvironment(b); }     // (for petcase.js, which hostchar.js needs loaded)

  transferPet(b, run) {
    const old = b.pet.run, sid = b.pet.s.id;
    if (old === run) return;
    delete old.beh[sid];
    delete old.props[sid];
    run.beh[sid] = b.pet;
    run.props[sid] = b.pet.s;
    b.pet.run = run;
  }

  // Area::MovePetz 0x005285F0
  movePetz(run) {
    for (const b of this.petzList) {
      if (!b) continue;
      b.leaveHost();
      this.transferPet(b, run);
      b.moveAlpoToHere();
      run.numberSprites();
      switchToNewEnvironment(b);
    }
    if (this.iconList.length) this.case.pickSlots = [...this.iconList];   // SetIconList 0x0055F030
    this.petzList = [];
    this.iconList = [];
  }

  // Oberon::FixSpritesOffscreen 0x0054A9A0: the direct children's ClipToPlaypen
  fixSpritesOffscreen(run) {
    for (const sp of [...run.area]) {
      if (sp === this.case.s) this.case.clipToPlaypen();
      else if (SS.isToy(sp) && sp.clip) sp.clip();
      else if (SS.isPet(sp)) clipToPlaypen(run, sp);
    }
  }
}

// gmtime(t)->tm_yday
export function yday(t) {
  const d = new Date(t * 1000);
  return Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
}

// GetPetzString over Petz 4.exe's STRING blocks (data/Petz_4/STRING/<block>.txt)
async function loadPetzStrings(io, manifest) {
  const m = new Map();
  for (const f of manifest['Petz_4/STRING'] ?? []) {
    const txt = new TextDecoder('utf-8').decode(await io.fetchBuf(`Petz_4/STRING/${f}`));
    for (const ln of txt.split(/\r?\n/)) {        // (CRLF files)
      const t = ln.indexOf('\t');
      if (t > 0 && /^\d+$/.test(ln.slice(0, t).trim())) m.set(+ln.slice(0, t), ln.slice(t + 1).replace(/\\n/g, '\n'));
    }
  }
  return m;
}

export const resetPet = (b) => b.resetPet();       // PetSprite::ResetPet 0x0051B5F0 (petcase.js)

// makePet for adopted entries: kits = Map(lnz -> [{pd, getBdt, scp,
// tables}, ...]) loaded ahead (petsprite.js PetSprite's arguments), one per pet made: a pet put
// away and made again is a new XBallz (its own pose and draw state)'s new PetDrawer
export function makeLnzPet(PetSprite, kits, at = [512, 600]) {
  return (session, run, e) => {
    let n = 0;
    for (const r of session.runs()) for (const q of Object.values(r.beh)) if (q?.s && 'pet' in q.s) n++;
    const q = kits.get(e.lnz);
    if (!q || !q.length) throw new Error(`makeLnzPet: no kit left for ${e.lnz}`);
    const k = q.shift();
    const pet = new PetSprite(run, k.pd, k.getBdt, k.scp, [], at, `pet:${n}`, k.tables, { start: false });
    if (e.age !== undefined) { pet.brain.bio[8].setVal(e.age); pet.brain.initLinezFileStuff(); }   // test setup
    for (const [i, v] of Object.entries(e.bio ?? {})) pet.brain.bio[+i].setVal(v);                     // test setup
    if (e.played) pet.brain.petzinfo.f30 = pet.brain.petzinfo.f44 = session.timeNow();   // test setup
    pet.s.sid = e.id;                            // +0x3698 = the LoadInfo id (3000..)
    run.beh[pet.s.id] = pet;
    run.props[pet.s.id] = pet.s;
    return pet.brain;
  };
}

installBornShell(Oberon);                          // born.js: the family branch, requests 10 / 11
