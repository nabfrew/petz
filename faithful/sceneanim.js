// Playscene animation: the per-tick prop updates on top of the static composition (scene.js).
// Per-scene behaviour: scenebeh/<Scene>.js,
import { loadFilmstrip } from './filmstrip.js';
import { loadHoleStrips } from './digsprites.js';
import { loadFootStrips } from './footstep.js';
import { loadToyBallzKits, loadToyBallzKit } from './toyballz.js';
import { loadHartStrip } from './hart.js';
import { loadToyEvents } from './banner.js';
import { buildSprites, buildSpritesSync, preloadSpriteStrips, fixZOrder, drawSprites, defaultState, holds, W, H } from './scene.js';
import { loadTextureBmp } from './render.js';
import { Stack } from './scriptvm.js';
import { MsvcRand } from './petmath.js';
import { SurfaceMap } from './toyphys.js';
import { isInGame, toyBase, toyDir } from './scene.js';
import { PLAYPEN, alpoRunAlways, logRect, setDrawPoint } from './scenebeh/_engine.js';
import { Toy, ToyServices, newToyVars } from './toybeh/_toy.js';
import { applyFlags } from './toybeh/_flags.js';
import { setGrabbing } from './toybeh/_grab.js';   // (it installs AlpoSprite::RunClicks & co. on Toy)
import { fixSessionId } from './shell.js';
import { loadClothesKit, toyClass as clothingClass } from './clothes.js';
import { setDrawRect, clipToPlaypen } from './toybeh/_foley.js';
import { PetSprite } from './petsprite.js';
import { addCase, loadCaseStrips, runShl } from './petcase.js';
import { XStage } from './xstage.js';
import { getHostList, areaHost, Match, F_ALL } from './spritesearch.js';
import * as hold from './hold.js';
import * as CS from './caseshelf.js';
import { pushEventToAllPetz, petBrains, SCENE_EVENTS, deliverSceneEvent } from './petsensors.js';
import * as CU from './cursorsprite.js';
import { petSpriteList } from './born.js';

const STACK_CAP = 0x100;   // Filmstrip::LoadFilmstrip 0x0043F580: Stack::InitStack(0x100)
const tdiv = (a, b) => Math.trunc(a / b);
// the toys a pet's own code makes (DLLNew): the hairball cue (petbrain.js), PlanSwitchSprite::GetNewToy
const PET_TOYS = ['Hair Ball', 'Fish Bone', 'Bone'];

// DownloadArea's SurfaceMap (+0x8C8): SRF/<background>.bin.
async function loadSurface(io, name, background) {
  let buf;
  try { buf = await io.fetchBuf(`Area/${name}/SRF/${background.toUpperCase()}.bin`); } catch { return null; }
  const dv = new DataView(buf.buffer || buf, buf.byteOffset || 0);
  const cellSize = dv.getUint32(0, true), rows = dv.getUint32(4, true), cols = dv.getUint32(8, true);
  const map = new Uint8Array(dv.buffer, dv.byteOffset + 12, rows * cols);
  const horizon = [];
  for (let i = 0; i < cols; i++) horizon.push(dv.getInt32(12 + rows * cols + 4 * i, true));
  return new SurfaceMap({ cellSize, rows, cols, map, horizon }, PLAYPEN);
}

// The sequencing half of class Filmstrip: stack +0x14, shown +0x18, cur +0x1A, comment +0x1C,
// delay reload +0x11C / countdown +0x120.
export class FilmPlayer {
  constructor(strip) {
    this.strip = strip;
    this.stack = new Stack(STACK_CAP);
    this.shown = false;
    this.cur = -1;          // ctor: or eax,-1 at 0x0043F2DA
    this.comment = '';
    this.reload = 0;
    this.countdown = 0;
  }

  empty() { return this.stack.count <= this.stack.cursor; }

  // PushGroup(char const *) 0x0043FAD0
  pushGroup(name) {
    const i = this.strip.commentIndex(name);
    if (i >= 0) this.pushGroupIndex(i);
  }

  // PushGroup(short) 0x0043FB50
  pushGroupIndex(i) {
    this.stack.compress();
    const n = this.strip.commentCount(i);
    for (let f = i; f < i + n; f++) this.stack.append(f);
    if (this.cur === -1) this.cur = i;
  }

  pushFrame(f) { this.stack.compress(); this.stack.append(f); }       // 0x0043FBB0
  reset(shown) { this.stack.cursor = this.stack.count = 0; this.shown = !!shown; }   // 0x0043FBF0
  jumpCut(f) { this.stack.cursor = this.stack.count = 0; this.cur = f; }             // 0x0043FC10

  // Filmstrip::Update(XTRect &) 0x0043FC30: rect changed in place; true when a frame was taken.
  update(rect, rng) {
    if (this.reload > 0) {
      const old = this.countdown;
      this.countdown = old - 1;
      if (old > 0) return true;
      this.countdown = this.reload;
    }
    if (this.stack.count <= this.stack.cursor) { this.shown = true; return false; }
    const f = this.stack.read(rng);
    if (this.shown) {
      const ob = this.strip.bounds(this.cur), nb = this.strip.bounds(f);
      rect[0] += nb[0] - ob[0];
      rect[1] += nb[1] - ob[1];
      rect[2] = rect[0] - nb[0] + nb[2];
      rect[3] = rect[1] - nb[1] + nb[3];
    } else {
      const b = this.strip.bounds(f);
      const dx = tdiv(rect[0] + rect[2], 2) - tdiv(b[0] + b[2], 2);
      const dy = tdiv(rect[1] + rect[3], 2) - tdiv(b[1] + b[3], 2);
      rect.splice(0, 4, b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy);
    }
    this.cur = f;
    this.shown = true;
    const c = this.strip.comment(f);
    if (c) this.comment = c;
    return true;
  }
}

// A prop's adjective array and name: the AlpoSprite ctor 0x00520110
// leaves +0x3AC8 at -1 but adj[21] = 50, adj[22] = 0 (0x0052055D); InitAlpoSprite (vslot 0x1F8)
// 0x00520FA0 = SetLoadInfo 0x00521010 (the name +0x369A) + SetAdjValue(0, EType) (0x00520FB8); the
// DLL's later SetAdjValue calls follow.  `a` = the scene JSON's "alpo" entry.  No rand().
export function initAlpo(s, a) {
  const adj = [...new Array(21).fill(-1), 50, 0, ...new Array(14).fill(-1)];
  adj[0] = a.etype;
  for (const [i, v] of a.adj ?? []) adj[i] = v;
  s.vars.adj = adj;
  s.vars.name = a.name;
}

// The id +0x3698 a prop's Init passes on
const SID_FROM = { 'Circus_Shelves A': 3000, DistantDog: 4000 };
export function giveSid(ob, s, scene = '') {
  const name = s.vars.name;
  const start = name.startsWith('Kitchen_Cabinet') ? 5000 : scene === 'Snow_Scene' && name !== 'Lair' ? 4000 : SID_FROM[name] ?? 1000;
  s.sid = ob.newSessionId(start);
}

// A playscene ticking on its own (a first visit), or with `session` (oberon.js) one area of the
// session, built once at start-up and entered / left by it.
// The toy DLLs' filmstrips, shared by every run on the same io (they are never modified): the
// closets load every Toyz / Clothes item's (closet.js), once per session.
const kitStrips = new WeakMap();
function kitStrip(io, dir, name) {
  let m = kitStrips.get(io);
  if (!m) kitStrips.set(io, m = new Map());
  const k = `${dir}/${name}`;
  if (!m.has(k)) m.set(k, loadFilmstrip(io, dir, name).catch(() => null));
  return m.get(k);
}

export class SceneRun {
  // Use SceneRun.create (async: loads the filmstrips and the behaviour module).
  constructor(name, sc, st, seed, tick0, session = null) {
    this.name = name;
    this.session = session;
    this.stage = null;          // see create
    this.xstage = null;
    this.screen = null;
    this.sc = sc;
    this.st = st;
    this.rng = session ? session.rng : new MsvcRand(seed);
    this.tick = session ? session.tick : tick0;   // g_ShlGlobals+0x360; PORT: frames since start-up in the original
    this.events = session ? session.events : [];
    // the virtual-key codes held down (XSystem::NonTestingKeyIsPressed 0x00416560: GetAsyncKeyState
    // while the game has the focus): one keyboard for the session's areas
    this.keysDown = session ? (session.keysDown ??= new Set()) : new Set();
    this.vars = {};
    this.statics = session ? session.statics : {};   // the toy DLLs' module statics (PORT: per run)
    this.toyStrips = new Map();
    this.props = {};
    this.beforeCursor = null;   // (cursorSlot)
    // The mouse as PetzApp::PrepareDrawFrame 0x00472BC0 samples it at the start of a frame (see
    // prepareDrawFrame): the left button g_ShlGlobals+0x2DA (this frame) / +0x2DB (the last), the
    // cursor +0x2F8/+0x2FC. `mouse` is the cursor on a press frame (+0x2DA and not +0x2DB), else null.
    this.mouse = null;
    this.cursor = null;         // PORT: null until the first click / move (no cursor yet)
    this.button = false;        // +0x2DA
    this.buttonPrev = false;    // +0x2DB
    this.pending = null;        // click(): a press seen by the next tick
    this.down = false;          // PetzApp+0x2C (WM_LBUTTONDOWN / WM_LBUTTONUP 0x00472D90)
    this.rdown = false;         // PetzApp+0x2D (WM_RBUTTONDOWN / WM_RBUTTONUP)
    this.ldbl = false;          // PetzApp+0x2E (WM_LBUTTONDBLCLK), for one frame
    this.rdbl = false;          // PetzApp+0x2F (WM_RBUTTONDBLCLK)
    this.at = null;             // where the cursor is between frames (GetCursorPos)
    // the 10-frame histories, [0] = this frame: the left button +0x2DA.., the right +0x2D0.., the
    // cursor +0x2F8/+0x2FC, +0x300/+0x304 .. (PORT: [0, 0] before the first click / move)
    this.lhist = new Array(10).fill(0);
    this.rhist = new Array(10).fill(0);
    this.chist = new Array(10).fill([0, 0]);
    this.mouseHist = this.chist.slice(0, 3);   // g_ShlGlobals+0x2F8.. for the throw (petfudge.js)
    // g_CursorSprite (0x00643548) +0x140, its draw rect: zeroed by the XSprite ctor 0x00468080 and never
    // given a size (CursorSprite::InitCursorSprite 0x005334D0 loads no filmstrip: the cursor image is
    // the Windows cursor, XCursor); PetModule::DoDrawFrame moves it onto the cursor every frame
    // (prepareDrawFrame). The one cursor model: every reader of the cursor sprite's draw rect / point
    // (GetDrawRect vslot 0x28, GetDrawPoint vslot 0x34) reads this.
    this.cursorRect = [0, 0, 0, 0];
    this.beh = {};
    this.mod = null;
    this.case = null;           // petcase.js Case (g_Case_ptr) when the run has the carrying case
    this.gone = [];             // Host::RemAlpo'd during the Host pass going on (areaRemove)
  }

  // withCase: the carrying case (petcase.js); a brain pet then comes out of its door
  // stage: 'dirty' (XStage::DrawSprites each frame, xstage.js; `screen` = the window), 'full' (the
  // whole composition each frame into `screen`) or null (nothing drawn in step); with a stage, pal and
  // itable load the background (loadBackground) here.
  static async create(io, name, { st = null, seed = 1, tick0 = 0, sc = null, case: withCase = false,
    stage = null, pal = null, itable = null, session = null, user = null } = {}) {
    sc = sc || user?.sc || await io.fetchJson(`scenes/${name}.json`);
    st = st || defaultState(sc);
    const run = new SceneRun(name, sc, st, seed, tick0, session);
    if (session) session.sidRuns.push(run);
    run.user = user;                             // a Playscene Editor scene (userscene.js UserScene) or an area of the exe
    //                                              (exeareas.js): `mod` and `sc`, what the area's vslots answer (AreaHooks)
    const dir = `Area/${name}`, strips = new Map();
    run.mod = user ?? await (io.importBeh ? io.importBeh(name) : import(`./scenebeh/${name}.js`)).catch(() => null);
    // the session's split modules: the InitTempAlpo sprites are made per visit, not at start-up
    run.split = !!session && !!run.mod && ['initArea', 'realGoToArea', 'initTempAlpo', 'realExitArea'].some((k) => k in run.mod);
    // TEMP: InitTempAlpo sprites whose JSON `created` names another function; LATE: those initTempAlpo makes itself (makeTemp);
    // FLAGGED: those KillTempAlpo only flags (SetShouldIBeDeleted: gone with the frame, after what it destroys itself)
    run.tempIds = run.split ? (sc.sprites || []).filter((sp) => String(sp.created ?? '').startsWith('InitTempAlpo')
      || (run.mod.TEMP ?? []).includes(sp.id)).map((sp) => sp.id) : [];
    run.lateIds = run.split ? [...(run.mod.LATE ?? [])] : [];
    const notYet = [...run.tempIds, ...run.lateIds.filter((i) => !run.tempIds.includes(i))];
    run.visits = 0;
    run.sceneStrips = strips;
    if (notYet.length) await preloadSpriteStrips(run.scWithout(notYet, true), io, dir, st, strips, true);
    const area = await buildSprites(run.scWithout(notYet), io, dir, st, strips);
    for (const s of area) run.prep(s);
    run.area = fixZOrder(area);
    run.crib = session ? session.crib : [];      // Oberon's one Crib (Area_Crib) in a session
    for (const sp of sc.sprites || []) {
      if (!sp.filmstrip || sp.z == null || (!notYet.includes(sp.id) && !holds(sp.when, st))) continue;
      if (!strips.has(sp.filmstrip)) strips.set(sp.filmstrip, await loadFilmstrip(io, sp.filmstripDir || dir, sp.filmstrip));
    }
    run.cribSprites((sp) => !notYet.includes(sp.id));
    // the host pets the area DLL's SpawnHost may make (hostchar.js), loaded ahead
    if (run.mod && run.mod.HOSTS) await (await import('./hostchar.js')).loadHostKits(io, run, run.mod.HOSTS);
    run.playpen = PLAYPEN;
    run.surface = user ? user.surface(run) : await loadSurface(io, name, sc.background);
    run.holeStrips = await loadHoleStrips(io);   // the Hole_<type>.flm strips MakeHoleHere may load (digsprites.js)
    run.footStrips = await loadFootStrips(io);   // ... and the Foot_<type>.flm strips PlayFootstep may (footstep.js)
    run.toyBallz = await loadToyBallzKits(io);   // the DIRT / GRASS / SAND ballz MakeDirtHere may build (toyballz.js)
    if (!session) run.hartStrip = await loadHartStrip(io);   // a run's own g_Hart (PORT: hart.js hartOf)
    // the stage (XStage, g_Stage 0x00640E30)
    run.stage = stage;
    run.xstage = null;
    run.screen = null;
    if (session) {
      // the session's one stage; this area's background is its tile (LoadTilePort at entry)
      run.stage = session.stage;
      if (session.stage !== null) {
        if (!user) await run.loadBackground(io, pal, itable);   // (each InitTempAlpo makes it)
        run.xstage = session.xstage;
        run.screen = session.xstage ? session.xstage.screen : null;
      }
      run.shl = session.shl;                     // g_ShlGlobals
    } else if (stage !== null) {
      if (stage !== 'dirty' && stage !== 'full') throw new Error('stage: dirty, full or null');
      await run.loadBackground(io, pal, itable);
      if (stage === 'dirty') {
        run.xstage = new XStage(run.bg, PLAYPEN);     // LoadTilePort: a full redraw first
        run.screen = run.xstage.screen;
      }
    }
    // Area +0x650: its RealInitArea's Ledges in order; the toy physics asks for all of them.
    run.ledges = (sc.ledges ?? []).map((l, i) => [i, [...l.rect], l.when]).filter(e => holds(e[2], st)).map(e => [e[0], e[1]]);
    run.toys = [];
    run.toyKit = new Map();
    // in a session InitFillOnce may refill another product's toys and LoadToyz makes the saved ones
    const areaName = user ? name : name.replace(/_/g, ' '), hosted = !!session && (!!user || !name.endsWith('Trn'));
    const fill = (sc.toys || []).filter((ty) => !!session || holds(ty.when, st));
    for (const ty of fill) await run.loadToy(io, ty.name);
    if (hosted) for (const n of CS.toysToLoad(session.reg, areaName)) await run.loadToy(io, n);
    for (const name of (run.mod && run.mod.MAKES_TOYS) || []) await run.loadToy(io, name);   // toys the DLL code may make
    for (const name of PET_TOYS) await run.loadToy(io, name);
    if (run.mod && run.mod.preload) await run.mod.preload(io, run);   // what else its code makes synchronously (the closets' items)
    if (withCase && !session) {
      // The carrying case: made at start-up by Oberon::InitOberon, moved into the area by RealGoToArea
      // (Oberon::MoveCase). PORT: both here, before the area's own sprites run their code (its 9 ctor
      // draws come first, as at start-up).
      const strips = await loadCaseStrips(io);
      run.shl = runShl(run);
      addCase(run, strips);
      run.area = fixZOrder(run.area);
    }
    if (run.mod && run.mod.ctor) run.mod.ctor(run);          // the DLL's Area ctor (at DLLNew)
    // DownloadArea::RealInitArea 0x00528E40 -> InitHost -> InitFillOnce -> RealFillOnce(runMode, refill =
    // false); in a session InitFillOnce reads "Host <area>'s OnceOnly" and LoadToyz (vslot 0xC, 0x0052904C)
    // the toys saved at the last exit (caseshelf.js); a Trn (TransitionArea::RealInitArea 0x0052A0B0) has
    // no LoadToyz
    if (session) {
      // the DLL's own RealInitArea sprites (lairs, closets, the distant dog) come after the toys, unsorted:
      // FixZOrder first runs at the area's first RealGoToArea
      run.area = [];
      CS.initFillOnce(session.reg, session.shl, areaName, (m, r) => run.realFillOnce(m, r));
      if (hosted) CS.loadToyzArea(run, areaName);
      run.area.push(...area);
    } else run.realFillOnce(st.product, false);
    if (session) {
      if (run.split && run.mod.initArea) run.mod.initArea(run);   // the DLL's RealInitArea tail
      if (run.split) run.makeProps(Object.keys(run.props).filter((sid) => !run.tempIds.includes(sid)));
      for (const sp of run.sc.sprites) if (String(sp.class ?? '').includes('Sprite_Lair') && holds(sp.when, run.st)) CS.initLairHost(session, run.props[sp.id]);   // 0x0057A1FC
    } else if (run.mod) {
      run.mod.init(run);
      run.makeProps(Object.keys(run.props));
    }
    if (run.case !== null) run.fixZOrder(true);   // RealGoToArea's FixZOrder(true), after MoveCase
    return run;
  }

  // the scene JSON's sprites created but kept in the Crib host (no rect yet)
  cribSprites(want) {
    for (const sp of this.sc.sprites || []) {
      if (!holds(sp.when, this.st) || sp.id in this.props || !want(sp) || !sp.filmstrip || sp.z == null) continue;
      this.crib.push(this.prep({ id: sp.id, strip: this.sceneStrips.get(sp.filmstrip), frame: -1, rect: [0, 0, 0, 0], z: sp.z,
        flag: !!sp.sortFlag, draw: sp.draw ?? null, zfix: null, zmode: null, stacked: !!sp.stacked }));
    }
  }

  // the PROPS classes (the DLL sprite classes' ctor / Init state) for the sprites `ids`
  makeProps(ids) {
    for (const [sid, Cls] of Object.entries(this.mod?.PROPS || {})) {
      if (sid in this.props && ids.includes(sid)) this.beh[sid] = new Cls(this, this.props[sid]);
    }
  }

  // the scene JSON without the sprites `ids` (keep: only those)
  scWithout(ids, keep = false) {
    if (!ids.length) return keep ? { ...this.sc, sprites: [] } : this.sc;
    return { ...this.sc, sprites: (this.sc.sprites || []).filter((sp) => ids.includes(sp.id) === keep) };
  }

  // -- the session's visit (oberon.js) --
  // the DLL's RealGoToArea before Area::RealGoToArea 0x005280D0
  realGoToArea() { if (this.split && this.mod.realGoToArea) this.mod.realGoToArea(this); }

  // Area vslot 0x110 InitTempAlpo: the TEMP sprites made again and appended, the module's draws,
  // their PROPS
  initTempAlpo() {
    this.visits++;
    if (!this.split) return;
    const now = this.tempIds.filter((i) => !this.lateIds.includes(i));
    this.makeTemp(now);
    if (this.mod.initTempAlpo) this.mod.initTempAlpo(this);
    this.makeProps(now);
  }

  // the scene JSON's sprites `ids` (whose `when` holds) made now: in the area, or in the Crib (no rect yet)
  makeTemp(ids) {
    for (const s of buildSpritesSync(this.scWithout(ids, true), this.st, this.sceneStrips)) { this.prep(s); this.area.push(s); }
    this.cribSprites((sp) => ids.includes(sp.id));
  }

  // Area vslot 0x114 KillTempAlpo: the TEMP sprites deleted
  killTempAlpo() {
    for (const sid of this.tempIds) {
      const p = this.props[sid], b = this.beh[sid];
      delete this.props[sid];
      delete this.beh[sid];
      if (p && b?.kill) b.kill(this, p);                     // its dtor (the wagon shelves')
      if (p && b?.saveProp && this.session) b.saveProp(this.session, p);   // ... its SetInstData calls
      if (p && this.session && this.mod?.FLAGGED?.includes(sid)) {
        p.vars.delete = true;                                // vslot 0x6C (1): freed by fixShouldIBeDeleted
        this.moveToCrib(p);
      } else if (p) {
        this.area = this.area.filter((q) => q !== p);
        const i = this.crib.indexOf(p);
        if (i >= 0) this.crib.splice(i, 1);                  // in place: a session's Crib is shared
        this._destroyed(p);
      }
    }
    if (this.mod?.killTempAlpo) this.mod.killTempAlpo(this); // what the DLL's does besides (its random toys)
  }

  // the DLL's RealExitArea before Area::RealExitArea
  realExitArea() { if (this.split && this.mod.realExitArea) this.mod.realExitArea(this); }

  // the DLL's RealFillOnce(mode, refill): the scene JSON's toys whose `when` holds, each InitFillToyz
  realFillOnce(mode, refill) {
    const st = { ...this.st, product: mode, refill };
    for (const ty of this.sc.toys || []) if (holds(ty.when, st)) this.makeToy(ty.name, ty.at);
  }

  // A toy's strips and classes, loaded ahead of makeToy / dllNew (which the DLL code calls synchronously).
  async loadToy(io, name) {
    if (this.toyKit.has(name)) return;
    if (io.manifest && !isInGame(io.manifest, name)) return;   // PORT: each of the two games has toys that the other has not
    const base = (await toyBase(io, name)).toUpperCase(), dir = toyDir(name);
    // a 3D toy may have no <base>.flm at all (Fish Bone: its body is the ballz only)
    const strip = await kitStrip(io, dir, base);
    const away = await kitStrip(io, dir, base + '_AWAY');
    // a clothing item: Sprite_Clot_Flat / _More (clothes.js), its CLZ and textures loaded here
    const mod = dir.startsWith('Clothes/') ? null
      : await (io.importToy ? io.importToy(name) : import(`./toybeh/${name.replace(/ /g, '_')}.js`)).catch(() => null);
    if (dir.startsWith('Clothes/')) await loadClothesKit(io, name);
    const Cls = (mod && mod.T) || (dir.startsWith('Clothes/') ? clothingClass(name) : Toy);
    if (Cls.preload) await Cls.preload(io, this, name);   // a toy's extra strips (InitToyResources overrides)
    if (Cls.LNZ) {                                       // a ToySprite3D's ballz (toyballz.js)
      this.toyBallz ??= await loadToyBallzKits(io);      // (the case's crib run has none of its own: shared per io)
      await loadToyBallzKit(io, this.toyBallz, Cls.LNZ, dir);
    }
    const classes = (mod && mod.CLASSES) || {};          // the DLL's other RCDATA 1003 classes
    for (const C of Object.values(classes)) if (C.preload) await C.preload(io, this, name);
    this.toyKit.set(name, { strip, away, Cls, classes, bevents: await loadToyEvents(io, name) });
  }

  // Host::InitFillToyz(name, 0, at) 0x0053CF80: DLLNew, ToySprite::InitToy(first, NULL) 0x00567BA0,
  // SetDrawPoint(at) 0x00522220, MoveAlpoInside (appended).
  // at = null: DLLNew + InitToy only (the Area DLLs' own toys draw their position after InitToy);
  // the caller then calls placeToy.
  makeToy(name, at = null, first = true, index = 0) {
    const t = this.dllNew(name, index);
    this.initToy(t, first);
    if (at) this.placeToy(t, at[0], at[1]);
    return t;
  }

  // XDownload::DLLNew(2, "\\Resource\\Toyz\\<name>.toy", index) 0x00439070 + dynamic_cast<ToySprite *>:
  // class `index` of the DLL (0 = the toy; else the module's CLASSES[index]): the AlpoSprite ctor's
  // fields, then the class ctor (its rand() draws).
  dllNew(name, index = 0) {
    // (a toy box moved here from another area: the kit is that area's)
    const kit = this.toyKit.get(name) ?? this.session?.kitOf(name);
    let Cls, label, strip, away;
    if (index) { Cls = kit.classes[index]; label = Cls.nameOf(index); strip = null; away = null; }
    else { Cls = kit.Cls; label = name; strip = kit.strip; away = kit.away; }
    let n = this.toys.filter((q) => q.toy === name && (q.cls ?? 0) === index).length;
    while (`toy:${label}:${n}` in this.beh) n++;      // (an earlier one is gone, a later one still there)
    const t = this.prep({ id: `toy:${label}:${n}`, toy: name, strip, away, frame: 0, rect: [0, 0, 0, 0], z: 0,
      flag: true, draw: null, zfix: null, zmode: null, stacked: false });
    if (index) t.cls = index;
    t.vars = newToyVars();                    // ctor + InitAlpoSprite (adj[0] = 6)
    if (index) t.vars.name = label === 'Seed' ? name.replace(' Seeds', '') : label === 'Mist' ? `${name.split(' ')[0]} Mist` : label;   // +0x369A: RCDATA 1003's name of the class
    const b = new Cls(this, t);
    this.beh[t.id] = b;
    applyFlags(t, index, !!b.initToyAfter);   // +0x365C.. as the ctors leave them
    t.generic = Cls === Toy;                  // no toybeh module: exe defaults only
    t.clip = () => clipToPlaypen(this, t);    // SetDrawPoint's ClipToPlaypen (vslot 0x20C)
    if (b.drawItems) t.toyDraw = () => b.drawItems(this, t);
    return t;
  }

  // ToySprite::InitToy(first, NULL) (vslot 0x2DC) 0x00567BA0 on a sprite from dllNew
  initToy(t, first = true) {
    const b = this.beh[t.id];
    fixSessionId(this, t);                    // vslot 0x1F8 InitAlpoSprite: SetLoadInfo 0x0052116B
    b.initResources(this, t);
    b.initExtra(this, t, first);
    this.crib.push(t);                        // Oberon::AddAlpo 0x0054A3D0: the Crib host
    this.stamp(t);
    b.addInHostExtra(this, t, 3);             // Host::AddAlpo -> vslot 0x200 (Crib: EOpen 3)
    this.renumber();
    b.initHostStuff(this, t);
    b.fixRects(this, t, false);
    this.toys.push(t);
    if (b.initToyAfter) b.initToyAfter(this, t, first);   // a class's InitToy after ToySprite::InitToy (clothes.js)
    return t;
  }

  // a toy DLL's other filmstrip (preloaded by its class's preload)
  toyStrip(name, base) {                      // (as dllNew's kit: another area's, for a toy brought here)
    const key = `Toyz/${name}/${base}`;
    return [this, this.session?.cribRun, ...(this.session?.runs() ?? [])].map((r) => r?.toyStrips.get(key)).find((s) => s);
  }

  // new Filmstrip (ctor 0x0043F280) for t.strip
  newPlayer(t) { t.player = t.strip ? new FilmPlayer(t.strip) : null; }

  // SetDrawPoint (vslot 0x38) 0x00522220, then MoveAlpoInside / Oberon::MoveAlpoToHere: appended.
  placeToy(t, x, y) {
    setDrawPoint(t, x, y);                    // +0x3BD0 = 1
    this.moveToArea(t);
  }

  toyServices(beh) { return new ToyServices(this, beh); }

  // PORT: a pet put straight into the area at `at`, playing `actions` (petsprite.js); with the
  // case a brain pet comes out of the pet door instead (petcase.js).  pd: PetDrawer with every
  // BDT group loaded.
  addPet(pd, getBdt, scp, actions, at, brain = null) {
    const n = this.area.filter((q) => q.pet).length;
    const pet = new PetSprite(this, pd, getBdt, scp, actions, at, `pet:${n}`, brain);
    this.beh[pet.s.id] = pet;
    this.props[pet.s.id] = pet.s;
    if (!this.area.includes(pet.s) && !(brain && this.case !== null)) {
      this.area.push(pet.s);                    // (with a case the brain's start placed it)
    }
    return pet;
  }

  prep(s) {
    s.player = s.strip ? new FilmPlayer(s.strip) : null;
    if (s.player) s.player.cur = s.frame;
    s.armed = true;             // +0x3694, set in the ctor (0x00520399)
    s.vars = {};
    const sp = (this.sc.sprites || []).find((q) => q.id === s.id);
    if (sp && sp.alpo) {
      initAlpo(s, sp.alpo);
      if (this.session && sp.alpo.name) giveSid(this.session, s, this.name);
    }
    this.props[s.id] = s;
    this.stamp(s);
    return s;
  }

  // The sprite's place in g_Oberon+0x4C (Oberon::AddAlpo appends, RemAlpo closes the gap): the order
  // fixShouldIBeDeleted frees in.  PORT: stamped when made (the AddAlpo ends its Init)
  stamp(s) {
    const o = this.session ?? this;
    s.alpoN = o.alpoN = (o.alpoN ?? 0) + 1;
  }

  // -- engine services the DLL code calls
  rand() { return this.rng.rand(); }
  rand2(lo, hi) { return hi - lo <= 0 ? lo : lo + ((this.rng.rand() >> 2) % (hi - lo + 1)); }   // 0x0046C0E0
  percentChance(n) { return ((this.rng.rand() >> 2) % 100) < n; }                              // 0x00520D10
  sound(p, ...args) { this.events.push([this.tick, p ? p.id : null, 'sound', args]); }        // PlaySoundIndex
  event(p, what, ...args) {                             // logged; a pet event also reaches the pets
    this.events.push([this.tick, p ? p.id : null, what, args]);
    if (SCENE_EVENTS.has(what)) deliverSceneEvent(this, this.events.at(-1));
  }
  // A left click, seen by RunClicks on the next tick: the button is down for that frame only (a fresh
  // press: +0x2DB reads up) and up again from the frame after
  click(x, y) { this.pending = [x, y]; }
  // The window's mouse messages (PetzApp::DoWndProc 0x00472D90).  modal: g_ShlGlobals+0x4D8 (the modal
  // dialogs up) or +0x4DC (a popup menu tracked): they do nothing and no button is sampled.
  // [ORIG-BUG OB-261]: a button let go meanwhile stays down.
  modal() { return !!(this.shl?.f4D8 || this.shl?.f4DC); }

  // WM_LBUTTONDOWN 0x004734B8: PetzApp+0x2C = 1, seen by the next frame's prepareDrawFrame; already set
  // (its WM_LBUTTONUP never came): first cleared and a PetzApp::DoDrawFrame run at once (0x004734F3).
  // WM_RBUTTONDOWN 0x00473540 (button 'right'): the same with +0x2D
  press(x, y, button = 'left') {
    if (this.user && this.user.message(this, 'button', x, y)) return;   // Oberon::HandleWindozMessage first
    this.at = [x, y];
    if (this.modal()) return;
    const k = button === 'right' ? 'rdown' : 'down';
    let run = this;
    if (this[k]) {
      this[k] = false;
      if (this.session) { this.session.step(); run = this.session.run; }   // PetzApp::DoDrawFrame 0x004728D0 (no shell requests)
      else this.step();
    }
    run[k] = true;
  }

  // WM_LBUTTONUP 0x0047351B: PetzApp+0x2C = 0 (WM_RBUTTONUP 0x0047359B: +0x2D)
  release(x, y, button = 'left') {
    this.at = [x, y];
    if (this.modal()) return;
    if (button === 'right') this.rdown = false; else this.down = false;
  }

  // WM_LBUTTONDBLCLK 0x0047347F, what Windows sends for the second press of a double click (the window
  // class has CS_DBLCLKS, 0x00475E90): PetzApp+0x2E = 1 and +0x2C = 0, so that press is no press and picks
  // nothing up [ORIG-BUG OB-262].  WM_RBUTTONDBLCLK 0x00473672: +0x2F, +0x2D
  dblclick(x, y, button = 'left') {
    this.at = [x, y];
    if (this.modal()) return;
    if (button === 'right') { this.rdbl = true; this.rdown = false; } else { this.ldbl = true; this.down = false; }
  }

  // WM_ACTIVATEAPP 0x00473D30: g_ShlGlobals+0x28 = active (no buttons are sampled while it is clear);
  // "Only Sound in Front" (+0x382): XSound::XSoundMuteAll(not active) 0x00467C70, an event (xsound.js);
  // activated: XCursor::JumpCutToCursor(0, 0), then the warnings held back (petimport.js).
  // PORT: the force feedback mouse (+0x2CC) is not here
  activate(on) {
    if (this.shl) {
      this.shl.f28 = on ? 1 : 0;
      if (this.shl.f382) this.event(null, 'XSoundMuteAll', on ? 0 : 1);
    }
    if (this.user) this.user.message(this, 'activate', on ? 1 : 0);
    if (on) {
      CU.xcursor(this).jumpCutToCursor(0, false);
      if (this.session) this.session.warnHeld();
    }
  }

  move(x, y) { if (!this.user || !this.user.message(this, 'move', x, y)) this.at = [x, y]; }
  keydown(vk) { if (!this.user || !this.user.message(this, 'key', vk)) this.keysDown.add(vk); }
  keyup(vk) { this.keysDown.delete(vk); }

  // PetzApp::PrepareDrawFrame(1) 0x00472BC0, from PetzApp::DoDrawFrame 0x004728D0 before
  // PetModule::DoDrawFrame: the 10-frame histories shift (+0x2DA -> +0x2DB .., the cursor +0x2F8 ->
  // +0x300 ..), +0x2DA = PetzApp+0x2C (the button now), +0x2D0 = +0x2D, the double clicks +0x2EE = +0x2E,
  // +0x2E4 = +0x2F: all four 0 unless (g_ShlGlobals+0x28 (active) or +0x274 == 5) and +0x4D8 / +0x4DC are
  // clear.  Then +0x2E = +0x2F = 0: a double click is kept for the next frame, a press is not, so one let go
  // again before the frame is never seen [ORIG-BUG OB-260].  The cursor = GetCursorPos in the window now,
  // not where the click was.  click(): the button reads down this frame and up the last
  prepareDrawFrame() {
    const shl0 = this.shl ?? null;
    const ok = !this.modal() && (shl0 === null || !!(shl0.f28 ?? 1) || shl0.f274 === 5);
    this.buttonPrev = this.button;
    if (this.pending !== null) {
      this.at = this.pending;
      this.button = ok; this.buttonPrev = false; this.down = false;
      this.pending = null;
    } else this.button = ok && this.down;
    const rbutton = ok && this.rdown, ldbl = ok && this.ldbl, rdbl = ok && this.rdbl;
    this.ldbl = this.rdbl = false;
    this.cursor = this.at;
    this.mouse = this.button && !this.buttonPrev ? this.cursor : null;
    this.lhist = [this.button ? 1 : 0, this.buttonPrev ? 1 : 0, ...this.lhist.slice(1, 9)];
    this.rhist = [rbutton ? 1 : 0, ...this.rhist.slice(0, 9)];
    this.chist = [this.cursor !== null ? [this.cursor[0], this.cursor[1]] : this.chist[0], ...this.chist.slice(0, 9)];
    this.mouseHist = this.chist.slice(0, 3);
    const shls = this.case !== null || this.session ? [this.shl] : [];
    for (const b of Object.values(this.beh)) {
      const br = b?.brain ?? null;
      if (br === null) continue;
      if (!shls.includes(br.shl)) shls.push(br.shl);
    }
    for (const shl of shls) {
      [shl.b2DA, shl.b2DB, shl.b2DC, shl.b2DD] = this.lhist.slice(0, 4);
      [shl.b2D0, shl.b2D1] = this.rhist.slice(0, 2);
      shl.b2EE = ldbl ? 1 : 0; shl.b2E4 = rdbl ? 1 : 0;
      [shl.f2F8, shl.f2FC] = this.chist[0];
      [shl.f300, shl.f304] = this.chist[1];
    }
    this.setCursorDrawPoint(...this.chist[0]);
  }

  // PetModule::DoDrawFrame 0x0056F3C0 first: g_CursorSprite->SetDrawPointForSpriteOnly(g_ShlGlobals+0x2F8,
  // +0x2FC) (vslot 0x2DC, CursorSprite 0x00533740 -> AlpoSprite::SetDrawPoint 0x00522220): the rect moves
  // by the point minus its centre (C division). Its ClipToPlaypen does nothing (the ctor 0x005333A0
  // clears +0x3665) and its 0-size rect stays 0-size: the cursor sprite's rect is [x, y, x, y]
  setCursorDrawPoint(x, y) {
    const r = this.cursorRect;
    const dx = x - Math.trunc((r[0] + r[2]) / 2), dy = y - Math.trunc((r[1] + r[3]) / 2);
    this.cursorRect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
  }

  // XSprite::GetDrawPoint 0x0045D180 (vslot 0x34) of g_CursorSprite: its rect's centre
  cursorPoint() {
    const r = this.cursorRect;
    return [Math.trunc((r[0] + r[2]) / 2), Math.trunc((r[1] + r[3]) / 2)];
  }

  // AlpoSprite::UpdateFilmstripAndRect 0x005220F0: at most once per RunAlways.
  updateFilmstripAndRect(p) {
    if (!p.armed) return;
    if (p.toy && !(p.id in this.beh) && this.session) {   // PORT: a toy host on the case's shelf: its own run's
      const o = CS.ownerRun(this.session, p);
      if (o !== null && o !== this && p.id in o.beh) { o.updateFilmstripAndRect(p); return; }
    }
    p.armed = false;
    if (!p.player) return;
    const r = [...p.rect];
    if (p.player.update(r, this.rng)) {
      if (p.toy) {
        setDrawRect(this, p, r);              // SetDrawRect 0x005221C0: +0x3BD0, ClipToPlaypen
        const h = p.vars.host_toy ?? null, hb = h !== null ? this.beh[h.id] : null;
        if (hb) {
          // its host an AlpoSprite (0x0052214F): the host's FixRects(1) (0x0052219F).
          hb.fixRects(this, h, true);
        } else if (p.vars.shelf_host) p.vars.shelf_host();         // just put on a shelf (caseshelf.js)
        else if (p.vars.in_case && this.session) this.session.case.fixRects(true);   // (a brush taken from a Paint Can on its shelf)
      } else {
        p.rect = r;                           // the props' clip is off (+0x3665 = 0)
        p.xsDirty = p.xsWhole = true;         // SetDrawRect's SetDirty(true)
        if (this.beh[p.id]?.propFixRects) p.vars.moved = true;   // SetDrawRect's +0x3BD0 (read by its FixRects)
      }
    }
    p.frame = p.player.cur;
    if (p.toy) this.beh[p.id]?.fixRects(this, p, false);   // FixRects(0) (vslot 0x1B0)
    else this.beh[p.id]?.propFixRects?.(this, p, false);   // empty for the props but the wanted poster's
  }

  inArea(p) { return this.area.includes(p); }

  moveToArea(p) {               // Oberon::MoveAlpoToHere 0x0054A5D0 -> Host::AddAlpo: appended
    const k = this.crib.indexOf(p);
    if (k >= 0) { this.crib.splice(k, 1); this.remInHost(p); }   // Host::RemAlpo(Crib)
    if (!this.area.includes(p)) { this.area.push(p); this.addInHost(p); }
    this.renumber();
  }

  // Host::RemAlpo 0x0053E760 / AddAlpo 0x0053E570 end with the sprite's RemInHostExtraCode /
  // AddInHostExtraCode (vslots 0x204 / 0x200): only the toys' do anything here.
  remInHost(p) { if (p.toy) this.beh[p.id]?.remInHostExtra(this, p, null, null); }
  addInHost(p) { if (p.toy) this.beh[p.id]?.addInHostExtra(this, p, 3); }

  // Oberon::MoveAlpoToHost(p, GetArea("Crib")) 0x0054A610; Host::RemAlpo from the current area calls
  // Area::RemAlpoExtraCode 0x005286B0 -> XSprite::FixStage 0x00468570; from a pet's Host (a toy it
  // holds deleting itself) hold.js remAlpo
  moveToCrib(p) {
    if (this.area.includes(p)) {
      if (this.xstage) this.xstage.fixStage(p);
      this.areaRemove(p);
      this.remInHost(p);
    } else if ((p.vars?.hostPet ?? null) !== null || (p.vars?.host_toy ?? null) !== null || p.vars?.in_case) hold.remAlpo(this, p);
    if (!this.crib.includes(p)) { this.crib.push(p); this.addInHost(p); }
    this.renumber();
  }

  // Host::RemAlpo 0x0053E760's removal from the area's array: the original's slot goes NULL until the
  // next FixZOrder; the port removes the entry and remembers it for the Host passes going on (step)
  areaRemove(p) {
    this.area = this.area.filter((q) => q !== p);
    this.gone.push(p);
  }

  // A Host pass over the area (Host::RunClicks 0x0053D0E0 / RunAlways 0x0053D150 / RunUpdate
  // 0x0053D1B0): last first, the count read once, a slot emptied meanwhile skipped (gone)
  *pass() {
    const snap = [...this.area];
    this.gone = [];
    for (let i = snap.length - 1; i >= 0; i--) {
      const p = snap[i];
      if (this.gone.includes(p)) continue;
      yield p;
    }
  }

  // A sprite's Host vslot 4 RunAlways: an override (it calls AlpoSprite's), else AlpoSprite::RunAlways
  // 0x00521680: Host::RunAlways on its own children first (a pet: what it holds), then re-armed
  runAlwaysOne(p) {
    if ('pet' in p || p.mouse) hold.hostRunAlways(this, p);
    const b = this.beh[p.id];
    if (b?.runAlways) b.runAlways(this, p);
    else alpoRunAlways(p);
  }

  step() {
    this.tick++;
    if (this.case !== null) this.shl.f360 = this.tick;         // g_ShlGlobals+0x360, the frame counter
    this.prepareDrawFrame();
    this.runFrame();
  }

  // Oberon::Run 0x0054A260 on this area, then FixZOrder, DrawSprites and Oberon::FixShouldIBeDeleted.
  // XCursor::Update 0x00434BB0 first (PetModule::DoDrawFrame 0x0056F448); g_CursorSprite's RunUpdate
  // in the RunUpdate pass at its slot (cursorsprite.js; PORT)
  runFrame() {
    CU.xcursor(this).update();
    this.numberSprites();                                       // Oberon::Run 0x0054A260 first
    for (const p of this.pass()) {                              // RunClicks
      const b = this.beh[p.id];
      if (b && b.click) b.click(this, p);
    }
    for (const p of this.pass()) this.runAlwaysOne(p);          // RunAlways (Host part vslot +4)
    logRect(CU.getCursor(this).vars, this.cursorRect);                // the cursor's own
    const slot = CU.runUpdateSlot(this);                        // RunUpdate, the cursor between slot - 1 and slot
    const snap = [...this.area];
    this.gone = [];
    for (let i = snap.length - 1; i >= 0; i--) {
      if (i === slot - 1) CU.runUpdate(this);
      const p = snap[i];
      if (this.gone.includes(p)) continue;
      const b = this.beh[p.id];
      if (b) b.update(this, p);
    }
    if (slot === 0) CU.runUpdate(this);
    this.gone = [];
    // Area::RunUpdate 0x005272C0 after its children (banner.js); not a TransitionArea's 0x0052A210; the screen saver's
    if (this.session?.banner && !this.name.endsWith('Trn') && (!this.user || this.user.banner)) this.session.banner.areaRunUpdate(this);
    if (this.mod && this.mod.update) this.mod.update(this);
    this.fixZOrder();
    if (this.stage) this.drawStage();     // GetHostList(area, Match(), 0x10) 0x0054B930 -> XStage::DrawSprites
    this.fixShouldIBeDeleted();
    this.releaseUserGrab();
    CU.cursorReload(this);                // PetModule::DoDrawFrame 0x0056F4CB
  }

  // Oberon::Run's end (after FixShouldIBeDeleted): neither button down (+0x2DA, +0x2D0) and
  // AlpoSprite::s_UserGrab_ptr 0x00643204 still set (a sprite whose own RunClicks did not let go: one left
  // behind in another area, in a host that runs none) -> its SetGrabbing(NULL, NULL), s_UserGrab = NULL
  releaseUserGrab() {
    const g = this.vars.sUserGrab ?? null;
    if (g === null || this.lhist[0] || this.rhist[0]) return;
    if ('pet' in g) g.pet.brain?.setGrabbing(null, 0);
    else if (g.mouseObj) g.mouseObj.setGrabbing(null);
    else setGrabbing(this, g, null, null);
    this.vars.sUserGrab = null;
  }

  // Oberon::Run's first call, 0x0054A160: GetHostList(area, Match(), 2) (every sprite in the area and
  // the sprites they host, depth first) and each one's +0x3B98 = its index (GetIsBefore 0x00521AD0
  // compares it). A pet's Host (what it holds: hold.js) is recursed into.
  numberSprites() {
    const out = [];
    getHostList(areaHost(this), out, new Match(), F_ALL, this);
    out.forEach((q, i) => { (q.vars ??= {}).s3B98 = i; });
  }

  // AlpoSprite::GetAddH 0x00523B60: 0 unless the physics state +0x3C18 is 0 or 3 (flying); then how far the
  // horizon over its rect (area vslot 0x70) is below its ground rect's bottom +0x3C14, >= 0
  addH(p) {
    const v = p.vars;
    if (!v?.s3C08 || ((v.s3C18 ?? 1) !== 0 && v.s3C18 !== 3)) return 0;
    return Math.max(0, (this.surface ? this.surface.lowestHorizon(p.rect[0], p.rect[2]) : 0) - v.s3C08[3]);
  }

  // PORT: how many of the list are before g_CursorSprite, an area's child but not in `area`
  cursorSlot() {
    if (this.beforeCursor === null) return this.area.length;
    const i = this.area.findIndex((p) => !this.beforeCursor.includes(p));
    return i < 0 ? this.area.length : i;
  }

  // Host::FixZOrder 0x0053E260 on the area; at its end each child's own Host is sorted too (0x0053E46F, never
  // forced; a slotted one, the pets' and the case's, is left alone 0x0053E2A1)
  fixZOrder(force = false) {
    const h = (s) => this.addH(s);
    // g_CursorSprite is in the list: what sorts past its point stops at it
    const at = CU.runUpdateSlot(this);
    const c = { id: 'cursor', rect: [...this.cursorRect], z: 0, flag: false, zfix: null, zmode: null };
    const out = fixZOrder([...this.area.slice(0, at), c, ...this.area.slice(at)], force, h), i = out.indexOf(c);
    this.beforeCursor = out.slice(0, i);
    this.area = [...this.beforeCursor, ...out.slice(i + 1)];
    const kids = (p) => {
      const l = p.vars?.hosted;
      if (!l?.length || p.vars.slotted) return;
      l.splice(0, l.length, ...fixZOrder(l.filter((q) => q !== null), false, h));
      l.forEach(kids);
    };
    this.area.forEach(kids);
  }

  // Oberon::AddAlpo 0x0054A46B, MoveAlpoToHere 0x0054A5F8, MoveAlpoToHost 0x0054A639 and MoveCase 0x0054A677
  // all end with 0x0054A160 again: the current area's sprites renumbered, so what was moved in the middle of
  // a frame is compared (GetIsBefore) by its new place at once.
  renumber() {
    const cur = this.session ? this.session.current?.run : this;
    cur?.numberSprites();
  }

  // XStage::DrawSprites 0x00469830 on the area's list (xstage.js), or with stage 'full' the
  // port's whole composition (background, then drawSprites)
  // The list is GetHostList's (0x0054B930): Match::ScreenAlpo 0x00545980 passes over a sprite flagged by
  // SetShouldIBeDeleted (vslot 0x68), e.g. the baby its mother's DetachSprites put back into the area as both go home
  drawStage() {
    const area = this.area.filter((q) => !(q.vars ?? {}).delete);
    if (this.xstage) this.xstage.drawSprites(area, this.st, this.tick);
    else {
      const port = { W, H, img: this.bg.slice() };
      drawSprites(port, area, this.st);
      this.screen = port.img;
    }
  }

  // Oberon::FixShouldIBeDeleted 0x0054A690: the Crib's sprites flagged by
  // SetShouldIBeDeleted are freed: ~AlpoSprite's event 0xB to the other pets, then every smart
  // pointer to them emptied (`dlinks`, the pets' Brain.spriteFreed).  A flagged pet's dependent (+0x4904)
  // not flagged itself is freed before it (0x0054A6FA); no pet with that id: the original calls vslot 0x68
  // on NULL [ORIG-BUG OB-61] (here: a 'bug' event)
  fixShouldIBeDeleted() {
    // the scan is g_Oberon+0x4C (every AddAlpo'd sprite, 0x0054A6C9): a pet flagged and then moved
    // out of the Crib again (InitPetSprite's AddAlpo / MoveAlpoToHere after LearnAboutSelf's
    // SetShouldIBeDeleted: born.js, the mother of a grown-up baby) goes too
    for (const b of petBrains(this)) {
      const s = b.pet.s;
      if ((s.vars ?? {}).delete && !this.crib.includes(s) && b.leaveHost) {
        b.leaveHost();
        this.crib.push(s);
      }
    }
    // and a toy (a mist sprayed in the very tick its bottle was put back into the Toy Closet)
    for (const q of this.area.filter((q) => q.toy && q.vars.delete)) {
      this.areaRemove(q);
      this.crib.push(q);
    }
    for (const p of this.crib.filter((q) => (q.vars ?? {}).delete).sort((a, b) => (a.alpoN ?? 0) - (b.alpoN ?? 0))) {
      const b = p.pet?.brain ?? null;
      if ((b?.f4904 ?? -1) !== -1) {
        const o = petSpriteList(this).find((q) => q.petId === b.f4904) ?? null;
        if (o === null) b.ev('bug', 'FixShouldIBeDeleted: no pet has the id +0x4904', b.f4904);
        else if (!(o.pet.s.vars ?? {}).delete) this.freePet(o);
      }
      if (this.crib.includes(p)) this.freeSprite(p);            // else freed with its dependent (~PetSprite)
    }
  }

  // the scalar deleting destructor of a pet wherever it is (~AlpoSprite's Oberon::RemAlpo)
  freePet(b) {
    const s = b.pet.s;
    if (!this.crib.includes(s)) { b.leaveHost(); this.crib.push(s); }
    this.freeSprite(s);
  }

  // the scalar deleting destructor of a sprite in the Crib.  Someone's dependent (+0x4906): ~PetSprite
  // 0x0054C88C first deletes the pet of g_PetSpriteList with that id, its mother, there and then
  freeSprite(p) {
    const mum = p.pet?.brain?.f4906 ?? -1;
    if (mum !== -1) {
      const m = petSpriteList(this).find((q) => q.petId === mum) ?? null;
      if (m !== null) this.freePet(m);
    }
    const i = this.crib.indexOf(p);
    if (i >= 0) this.crib.splice(i, 1);                         // in place: a session's Crib is shared
    const own = this.beh[p.id];
    if (this.session && own?.freed) own.freed(this.session, this, p);   // the class dtor's own part (Xmas Tree, ...)
    else if (!this.session && own?.freeOwn) own.freeOwn(this, p);
    this._destroyed(p);
    this.event(p, 'freed');
  }

  // ~AlpoSprite 0x00520D90 (event 0xB) and ~XSmartObject 0x004291E0
  _destroyed(p) {
    if (this.vars.sUserGrab === p) this.vars.sUserGrab = null;   // 0x00520DE5: s_UserGrab = NULL (a held bubble bursts)
    if (!this.session?.shl.f2D) {                                // 0x00520E33: not while shutting down
      const b = p.pet?.brain;                                    // ~PetSprite 0x0054CA7B: its own three points go first
      for (const q of [b?.f4B00, b?.f4AF0, b?.f4AE0]) if (q) pushEventToAllPetz(this, 0xB, q, q, p);
      pushEventToAllPetz(this, 0xB, p, p, p);
    }
    const links = p.dlinks ?? [];
    delete p.dlinks;
    for (const f of links) f();
    delete (p.pet?.run ?? this).beh[p.id];                       // a pet left in the area before this one: that one's
    for (const b of petBrains(this)) b.spriteFreed(p);           // ~XSmartObject 0x004291E0
    // ... a toy's grabber, last frame's and the pending one (+0x3C34 / +0x3C44 / +0x3C54): a toy its host drops as
    // it goes is not GetDropped; and its z-fix (+0x3B80)
    for (const q of [...this.area, ...this.crib]) {
      const v = q.vars ?? {};
      for (const k of ['s3C40', 'f3C50', 'f3C60', 's3B8C']) {
        if ((v[k] ?? null) !== p) continue;
        v[k] = null;
        if (k === 's3B8C') q.zfix = q.zmode = null;
      }
    }
    for (const m of this.session?.mice ?? []) m.spriteFreed(p);
    CU.spriteFreed(this, p);
  }

  // vslot 0 (1) called directly (the DLLs' KillTempAlpo on a toy of theirs), wherever the sprite is
  deleteAlpo(p) {
    if (p.vars.in_case) CS.moveAlpoToHere(this.session, this, p);
    this.moveToCrib(p);
    this.freeSprite(p);
  }

  snapshot() { return this.area.map((p) => [p.id, p.frame, [...p.rect]]); }

  // The background port is built once (bg); each frame copies it and draws the area's sprites.
  async loadBackground(io, pal, itable) {
    const bg = loadTextureBmp(await io.fetchBuf(`Area/${this.name}/BMP/${this.sc.background.toUpperCase()}.bmp`), pal, itable);
    const [w, h] = PLAYPEN.slice(2);             // (whatever the window's size is now)
    this.bg = new Uint8Array(w * h);
    for (let y = 0; y < Math.min(bg.h, h); y++) this.bg.set(bg.img.subarray(y * bg.w, y * bg.w + Math.min(bg.w, w)), y * w);
  }

  compose(port = { W, H, img: new Uint8Array(W * H) }) {
    if (this.bg) port.img.set(this.bg);
    drawSprites(port, this.area, this.st);
    return port;
  }
}
