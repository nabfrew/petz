// The mice: MouseSprite (CharacterSprite, vtable 0x0059E2C4) and its GlobalMouseStateMachine.
import { globalEvent } from './banner.js';
import { MsvcRand, xround, cosT, sinT, normAngle } from './petmath.js';
import { LinezCache, Linez, lnzText } from './lnz.js';
import { XBallz, HEAD_AREAS } from './pose.js';
import { PetDrawer, makeColorTables, findTextureFile, eyesState } from './pet.js';
import { CircleTables, BallzDrawState, loadScene, lineStatics, GameTexture, loadTextureBmp } from './render.js';
import { Env, FrameData, parseScp } from './scriptvm.js';
import { ToyScriptSprite, ToyFudge } from './toyballz.js';
import * as FG from './fudger.js';
import * as AR from './alignreq.js';
import * as SS from './spritesearch.js';
import { lairList } from './spritesearch.js';
import { StateMachine } from './petbrain.js';
import { XBrain } from './petsensors.js';
import { areWeAsleep } from './goalmanager.js';
import { getCursor, xcursor } from './cursorsprite.js';
import { projectPoint } from './locomote.js';
import { initVars, doDefaultPhysics, do2DPhysics, area2d } from './toyphys.js';
import * as hold from './hold.js';
import * as GR from './toybeh/_grab.js';
import { moveFrameRect, moveFrameRectBall, getBallPoint } from './petsprite.js';
import { horizonAt, clipToPlaypen } from './toybeh/_foley.js';
import { stagePort } from './scene.js';
import { checkForFootstepCues } from './footstep.js';

const REZ = 'Petz_4_Rez';
export const N_MICE = 5;                               // PetModule::PetModule 0x0056DD7E
const LNZ = ['MOUSE1', 'MOUSE2', 'COCKROACH', 'COCKROACH', 'COCKROACH'];
const LIBRARY = 'MOUSE';
// MouseState (+0x3D08 +4)
export const WAIT_IN_HOLE = 1, MIGHT_COME_OUT = 2, LOCOMOTE = 3, SNIFFING = 4, LOOK_AROUND = 5,
  DANGLING = 6, POST_DANGLING = 7, PLAY_DEAD = 8;
// MouseGlobalState (+0x3D50 +4)
export const GS_IN_HOLE = 1, GS_EXPLORE = 2, GS_FLEE = 3;
const TWO_PI = 6.283185307179586;                      // [0x00642A98] (= 0x0059BFF8, 0x004C81F0)
const SECONDS_TO_DAYS = 1.1574074074074073e-05;        // c_SecondsToDays 0x0059BED8
const CURSOR = SS.CURSOR, CASE = SS.CASE;
const HAS_MICE = new Set(['Family Room', 'Back Yard', 'Arabia', 'South Seas Island']);
const HAS_ROACHES = new Set(['Kitchen']);
let TABLES = null;

const cdiv = (a, b) => Math.trunc(a / b) + 0;
const cmod = (a, b) => a - b * cdiv(a, b);
const s32 = (v) => v | 0;
export const drawPoint = (sp) => [cdiv(sp.rect[0] + sp.rect[2], 2), cdiv(sp.rect[1] + sp.rect[3], 2)];

// Normalize(round(atan2(dy, dx) * 256 / 2pi) + base) (DoMouseLocomote 0x004C9646..0x004C9706)
export const angle256 = (dy, dx, base) => normAngle(xround(Math.atan2(dy, dx) * 256.0 / TWO_PI) + base);

// NormalizeVector(XTPoint *, long) 0x0046BE30
export function normalizeVector(dx, dy, n) {
  if (dx === 0 && dy === 0) return [0, 0];
  const a = xround(Math.atan2(dy, dx) * 256.0 / TWO_PI);
  return [cdiv(s32(cosT(a) * n), 256), cdiv(s32(sinT(a) * n), 256)];
}

// The AlpoSprite ctor's adj array (-1; adj 21 = 50, adj 22 = 0) with vals set
function adjTable(vals) {
  const a = new Array(SS.ADJ_N).fill(-1);
  a[21] = 50; a[22] = 0;
  for (const [k, v] of Object.entries(vals)) a[Number(k)] = v;
  return a;
}

// A Sprite_Util (+0x3DBC / +0x3DCC): the point the mouse aims at
class PointUtil {
  constructor(id) { this.s = { id, rect: [0, 0, 0, 0], vars: { adj: adjTable({ 0: -1 }) }, util: true, frame: -1 }; }
  setDrawPoint(x, y) {
    const r = this.s.rect, [cx, cy] = drawPoint(this.s);
    this.s.rect = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy];
  }
}

// The files, loaded ahead (Oberon.create): the LNZ texts with their [Default Linez File] chain,
// MOUSE.bhd / .bdt, MOUSE.scp
const KITS = new WeakMap();
export function loadMiceKits(io) {
  if (!KITS.has(io)) {
    KITS.set(io, (async () => {
      const manifest = io.manifest ?? (io._manifest ??= await io.fetchJson('manifest.json'));
      const palette = io.palette ?? (io._palette ??= await io.fetchJson('palette.json'));
      const text = async (n) => lnzText(await io.fetchBuf(`${REZ}/LNZ/${n}.lnz`));
      const out = { lnz: {}, bdt: new Map(), io };
      for (const n of ['MOUSE1', 'MOUSE2', 'COCKROACH', 'MOUSE']) out.lnz[n] = await text(n);
      out.bhd = await io.fetchBuf(`${REZ}/BHD/${LIBRARY}.bhd`);
      out.scp = await io.fetchBuf(`${REZ}/SCP/${LIBRARY}.scp`);
      const re = new RegExp(`^${LIBRARY}(\\d+)\\.bdt$`, 'i');
      for (const f of manifest[`${REZ}/BDT`] ?? []) {
        const m = re.exec(f);
        if (m) out.bdt.set(Number(m[1]), await io.fetchBuf(`${REZ}/BDT/${f}`));
      }
      out.colors = makeColorTables(palette);
      const exe = io.exeTables ?? (io._exeTables ??= await io.fetchJson('exe_tables.json'));
      out.remap = [exe.remapA, exe.remapB];
      out.tex = new Map();                             // the [Texture List] bitmaps (the parse is synchronous)
      for (const n of ['MOUSE1', 'MOUSE2', 'COCKROACH']) {
        const L = chainLinez(out, n, 1);
        for (const t of L.textureList) {
          if (out.tex.has(t.file)) continue;
          let file = null;
          try { file = findTextureFile(t.file, manifest, [REZ]); } catch { out.tex.set(t.file, null); continue; }   // PORT: as pet.js
          out.tex.set(t.file, loadTextureBmp(await io.fetchBuf(file), out.colors.pal, out.colors.itable));
        }
      }
      return out;
    })());
  }
  return KITS.get(io);
}

// LinezCache::SetupCache's chain (MOUSE1 -> \ptzfiles\mouse\mouse.lnz) and the Linez
function chainLinez(kit, name, seed) {
  const cache = new LinezCache(seed, null);
  let cur = name;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const nxt = cache.parseFile(kit.lnz[cur], `${REZ}/LNZ/${cur}.lnz`);
    cur = nxt === null ? null : nxt.replace(/\//g, '\\').split('\\').pop().trim().replace(/\.lnz$/i, '').toUpperCase();
  }
  const nb = new DataView(kit.bhd).getInt16(6, true);
  return new Linez(cache, nb).load();
}

// draw_pet.PetDrawer on the mouse library, its LNZ (and the chain) with `seed`
function mouseDrawer(kit, name, seed) {
  const pd = new PetDrawer();
  pd.io = kit.io;
  pd.lnzPath = `${REZ}/LNZ/${name}.lnz`;
  pd.breed = null;
  const L = pd.L = chainLinez(kit, name, seed);
  pd.library = [REZ, LIBRARY];
  pd.xb = new XBallz(kit.bhd, (g) => Promise.resolve(kit.bdt.get(g)), L);
  pd.xb.libs[0].dir = REZ; pd.xb.libs[0].prefix = LIBRARY;
  pd.pal = kit.colors.pal; pd.itable = kit.colors.itable; pd.translate = kit.colors.translate;
  if (TABLES === null) TABLES = new CircleTables(new MsvcRand(1));   // PORT: as PetDrawer's (seed 1)
  pd.tables = TABLES;
  pd.rng = null;
  pd.dstate = new BallzDrawState(512);
  pd.textures = L.textureList.map((t) => {
    const bmp = kit.tex.get(t.file) ?? null;
    return bmp === null ? null : new GameTexture(bmp, t.flag, t.p1, t.p2, kit.remap);
  });
  pd.scene = loadScene(pd._staticScene(), pd.textures);
  return pd;
}

// The 59 fudgers, UpdateFudgers in mode 1 (InitScriptSprite mode 1)
class MouseFudge extends ToyFudge {
  constructor(body) {
    super(body);
    this.mode2d5c = 1;
    this.vm.swingAutoLen = 1; this.vm.swingLen = 0x2F;   // MouseSprite ctor 0x0054730A, 0x00547300
  }
  update() {
    const L = this.pet.xb.L;
    FG.updateFudgers({ mode: 1, linez118fc: L.defaultScales[0], linez11900: L.defaultScales[1] }, this.fudgers, this.vm.nbs);
  }
}

const PAWS = [[0x08, 6], [0x10, 7], [0x20, 8], [0x40, 9]];

export class Mouse {
  constructor(ses, index) {
    this.ses = ses;
    this.index = index;
    this.run = null;
    this.rng = ses.rng;
    this.pet = this;
    this.roach = index >= 2;                           // +0x3D64
    this.sid = (index * 5 + 0x1E0) * 2;                    // FixSessionID: the fifth's, 1000, is the case's
    if (ses.newSessionId) this.sid = ses.newSessionId(this.sid);
    this.s = { id: `mouse:${index}`, mouse: true, roach: this.roach, strip: null, frame: -1,
      rect: [0, 0, 0, 0], z: 0, flag: false, draw: null, zfix: null, zmode: null, stacked: false,
      armed: true, player: null, xsAlways: true, sid: this.sid, state: 0, rot: 0,
      vars: { mouseState: 0, mouse_state: 0, adj: adjTable({ 0: 0 }) } };
    this.s.mouseObj = this;
    this.f3D68 = 0; this.f3D6C = 0; this.f3D70 = 0; this.f3D74 = 0;
    this.target = null;                                // +0x3D84
    this.grabber = null;                               // +0x3DA4
    this.f3DA8 = this.f3DA9 = this.f3DAA = this.f3DAB = this.f3DAC = 0;
    initVars(this.s);                                  // the AlpoSprite physics fields (speed 0, state 1)
    const v = this.s.vars;
    v.s3310 = -1;                                      // +0x3310: the ball it holds / is held by
    v.s3320 = v.s330C = v.held = null;                 // +0x3320 holder, +0x330C, +0x32FC held
    this.utilA = new PointUtil(`mouse:${index}:util`);   // +0x3DBC
    this.hole = new PointUtil(`mouse:${index}:hole`);    // +0x3DCC
    const clock = () => this.clock17();
    this.sm = new StateMachine((e, x) => this.dispatch(e, x), clock);     // +0x3D08
    this.gsm = new StateMachine((e, x) => this.gdispatch(e, x), clock);   // +0x3D50
    this.bio = [0, 1, 2, 3].map(() => new XBrain(clock));                // +0x3D54
    this.tracked = null;                               // +0x3384 (the head-tracked sprite)
  }

  clock17() { return Math.floor(((this.ses.uptime ?? 0) + this.ses.tick * 30) / 17) >>> 0; }
  ev(what, ...args) { this.ses.event(this.s, 'mouse', what, ...args); }
  get state() { return this.sm.cur; }
  // +0x3B68: null in an Area, else the lair (vars.host_toy) or the pet carrying it
  get host() { return this.s.vars.hostPet ?? this.s.vars.host_toy ?? null; }
  get grabbing() { return this.s.vars.s3C40 ?? null; }   // GetGrabbing (vslot 0x220) +0x3C40
  get held() { return this.s.vars.held ?? null; }        // GetControlSprite (vslot 0x100) +0x32FC
  setGrabbing(grabber) { GR.setGrabbing(this.run, this.s, grabber, null); }   // SetGrabbing(grabber, 0) 0x00522860
  globalState() { return this.gsm.cur; }

  // -- InitMouseSprite 0x00547780
  initMouseSprite(kit, reseed) {
    const rng = this.rng, adj = this.s.vars.adj;
    adj[1] = 2;                                        // SetAdjValue(1, 2): EChrz mouse
    adj[0x24] = 100;
    adj[8] = ((rng.rand() >> 2) % 11) + 0x28;
    adj[9] = ((rng.rand() >> 2) % 11) + 0x28;
    adj[10] = ((rng.rand() >> 2) % 11) + 0x2D;
    const seed = Math.max(rng.rand(), 1);              // ReallyLoadLinezFile 0x0044B19E
    this.seed = seed;
    if (reseed !== null) rng.srand(reseed);            // Randomize (PORT: `reseed`)
    if (this.roach) this.s.name = 'Cockroach';
    const d = this.drawer = mouseDrawer(kit, LNZ[this.index], seed);
    d.rng = rng;
    d.dstate.lines = lineStatics(this.ses.statics);
    d.tables = this.ses.statics.circles ?? d.tables;
    const xb = this.xb = d.xb;
    const env = new Env(rng);
    env.screen = () => this.ses.playpen;
    this.kit = kit;
    const vm = this.vm = new ToyScriptSprite(new FrameData(xb, (g) => kit.bdt.get(g)), env);
    vm.initScriptSprite();                             // 150 draws
    new MouseFudge(this);
    vm.loadScripts(parseScp(kit.scp, 'MOUSE.scp'));    // 1 draw
    AR.ensureFields(vm, AR.HEFT_MOUSE);                // SetHeft(3)
    this.initBrain();                                  // 1 draw
    const F = vm.fudgers;
    F[FG.F_ROLL].setDefaultAimRate(5000, 3, 0x5A, 0);
    F[FG.F_TILT].setDefaultAimRate(5000, 3, 0x5A, 0);
    for (let k = 0; k < 2; k++) {
      F[FG.F_ROLL].setLowerLim(-0x28);
      F[FG.F_ROLL].setUpperLim(0x28);
      F[FG.F_TILT].setLowerLim(-0x32);
      F[FG.F_TILT].setUpperLim(0x32);
      F[FG.F_ROLL].setDefaultAimRate(3000, 3, 0x5A, 0);
      if (k === 0) {
        F[FG.F_PET_SCALE].setFudgerNow(xb.L.defaultScales[0]);
        F[FG.F_BALL_SCALE].setFudgerNow(xb.L.defaultScales[1]);
      }
    }
    F[FG.F_ROTATION].setAimRate(5000);
    this.f3DA8 = this.f3DA9 = 0;
    this.f3DAB = this.percentChance(this.roach ? 0x5A : 0x32) ? 1 : 0;
    this.f3DAA = this.f3DAC = 0;
    vm.sprite = this;
    this.s.petDraw = (port) => this.draw(port);
    this.s.sounds = [];
    const run = this.ses.run;
    this.run = run;
    run.area.push(this.s);                             // Oberon::MoveAlpoToHere(this, -1)
    run.beh[this.s.id] = this;
    run.numberSprites();
  }

  // MouseSprite::InitBrain 0x00548000
  initBrain() {
    const b = this.bio;
    b[0].initBrain(2, 0); b[0].setCenterVal(0); b[0].setCenteringRate(this.roach ? 2 : 8); b[0].setVal(100);
    for (const i of [1, 2]) { b[i].initBrain(2, i); b[i].setCenterVal(0); b[i].setCenteringRate(10); b[i].setVal(0); }
    b[3].initBrain(2, 3); b[3].setCenterVal(100); b[3].setCenteringRate(10); b[3].setVal(100);
    b[1].setVal(((this.rng.rand() >> 2) % 0x46) + 0x1E);
  }

  // -- small helpers
  percentChance(n) { return ((this.rng.rand() >> 2) % 100) < n; }   // vslot 0x2BC
  // MapBiorhythmToRange 0x00548880 (vslot 0x4B4)
  mapBiorhythmToRange(n, a, b) {
    const f = this.bio[n].getVal() * 0.01;
    if (b > a) return a + Math.trunc(f * (b - a));
    return b + Math.trunc((1.0 - f) * (a - b));
  }
  positiveTrait(n) { return this.bio[n].getVal() > 0x31; }   // vslot 0x4B8
  hasMice() { return this.ses.run?.user ? this.ses.run.user.hasMice() : HAS_MICE.has(this.ses.current.name); }
  hasRoaches() { return HAS_ROACHES.has(this.ses.current.name); }
  lairs() { return lairList(this.ses.run); }

  // AlpoSprite::SetDirty(true) 0x00521E90 (vslot 0x4C). In a lair: the lair's, so mice waiting in the hole keep
  // the stage drawing (and SetClean of every sprite) in each frame.
  setDirty() {
    const s = this.s, lair = s.vars.host_toy ?? null;
    if (lair === null || (this.run ?? null) === null) { s.xsDirty = s.xsWhole = true; return; }
    if (s.xsWhole) hold.setDirtyRect(this.run, lair, s.rect, true);
    hold.setDirtyRegion(this.run, lair, s, true);
  }

  // AlpoSprite::SetDrawPoint 0x00522220
  setDrawPoint(x, y) {
    const s = this.s, [cx, cy] = drawPoint(s), r = s.rect;
    s.rect = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy];
    s.vars.moved = true;
    s.vars.s3BB4 = [0, 0, 0, 0];
    this.setDirty();
    if (this.host === null && this.run !== null) clipToPlaypen(this.run, s);
  }

  // GetSpriteLocation1 (vslot 0x31C)
  locOf(sp) {
    if (sp === null) return drawPoint(this.s);
    if (sp === CURSOR) return this.run.cursorPoint();
    if (sp === CASE) return drawPoint(this.ses.case.s);
    if (sp instanceof PointUtil) return drawPoint(sp.s);
    return drawPoint(sp);
  }

  rectOf(sp) {
    if (sp === null || sp === CURSOR) return [...this.run.cursorRect];
    if (sp === CASE) return [...this.ses.case.s.rect];
    if (sp instanceof PointUtil) return [...sp.s.rect];
    return [...sp.rect];
  }

  dist(a, b) { const dx = a[0] - b[0], dy = a[1] - b[1]; return xround(Math.sqrt(dx * dx + dy * dy)); }

  // IsSpriteAboveHorizon1 (vslot 0x368)
  aboveHorizon(sp) {
    if (sp === null) return false;
    const [x, y] = this.locOf(sp);
    return horizonAt(this.run, x, y) > y;
  }

  areaHosts(match, flags = 0) {
    const out = [];
    SS.getHostList(SS.areaHost(this.run), out, match, flags, this.run);
    return out;
  }

  areaPets() { return this.areaHosts(new SS.PetzMatch(), 0); }

  adjOf(sp, n) {
    if (n === 0 && sp === CURSOR) return 4;          // InitCursorSprite 0x005334D0
    if (sp === null || sp === CURSOR || sp === CASE || sp instanceof PointUtil) return n === 21 ? 50 : (n === 22 ? 0 : -1);
    return SS.getAdj(sp, n);
  }

  userGrab() { return this.run !== null ? (this.run.vars.sUserGrab ?? null) : null; }
  get userGrabSprite() { return this.userGrab(); }   // AlpoSprite::s_UserGrab (spritesearch)
  cursorStill() { return !!getCursor(this.run).f3CD0; }

  // -- the state machines
  newState(st) {                                       // MouseSprite::NewState 0x00548160
    this.s.state = this.s.vars.mouseState = this.s.vars.mouse_state = st;   // (spritesearch / goalexec)
    this.sm.baseNewState(st);
    this.s.state = this.s.vars.mouseState = this.s.vars.mouse_state = this.sm.cur;
    const nbs = this.vm.nbs;                           // the "extra special tilt/roll reset"
    if (st === DANGLING || st === POST_DANGLING || (nbs.tilt === 0 && nbs.roll === 0)) return;
    this.vm.swing = null;
    for (const [k, i] of [['tilt', FG.F_TILT], ['roll', FG.F_ROLL]]) {
      if (nbs[k] !== 0) { this.vm.fudgers[i].setupAlign(0); this.vm.fudgers[i].alignOverStepsGo(5); }
    }
  }
  globalNewState(st) { this.gsm.baseNewState(st); }

  dispatch(enter, exit) {                              // MouseSprite::Dispatch 0x00548220
    switch (this.sm.cur) {
      case WAIT_IN_HOLE: this.doWaitInHole(enter, exit); break;
      case MIGHT_COME_OUT: this.doMightComeOut(enter, exit); break;
      case LOCOMOTE: this.doLocomote(enter, exit); break;
      case SNIFFING: this.doSniffing(enter, exit); break;
      case LOOK_AROUND: this.doLookAround(enter, exit); break;
      case DANGLING: this.doDangling(enter, exit); break;
      case POST_DANGLING: this.doPostDangling(enter, exit); break;
      case PLAY_DEAD: this.doPlayDead(enter, exit); break;
      default: break;
    }
  }

  gdispatch(enter, exit) {                             // GlobalMouseStateMachine::Dispatch 0x00547010
    switch (this.gsm.cur) {
      case GS_IN_HOLE: this.doGsInHole(enter, exit); break;
      case GS_EXPLORE: this.doGsExplore(enter, exit); break;
      case GS_FLEE: this.doGsFlee(enter, exit); break;
      default: break;
    }
  }

  // -- the VM's sprite interface
  getDrawRect() { return [...this.s.rect]; }
  moveFrameRect(rect, nbs, cbs) { moveFrameRect(this.xb, rect, nbs, cbs); }
  moveFrameRectBall(rect, nbs, cbs, ball) { moveFrameRectBall(this.xb, rect, nbs, cbs, ball); }
  mapFromUBall() { return 0; }                          // ScriptSprite::MapFromUBall 0x0045D500: xor eax, eax
  pawInAir(mask) { return (this.vm.fd.flags(this.vm.nbs.frame) & mask) !== 0; }

  // MouseSprite::GetShouldIDoHorizon 0x005489A0
  shouldDoHorizon() {
    const st = this.sm.cur;
    if (st === LOCOMOTE) {
      const [hx, hy] = drawPoint(this.getMouseHole().s), [x, y] = drawPoint(this.s);
      if (hy - 0x32 < y && hx - 0x32 < x && x < hx + 0x32) return false;
    }
    if (this.ses.shl.f2B) return false;
    return st !== MIGHT_COME_OUT && (st !== POST_DANGLING || !!this.f3D6C);
  }

  // ScriptSprite::DoLocationClipping 0x00460F20 (a Chrz: the horizon by the paws, the playpen)
  footstepCues(cue) { checkForFootstepCues(this.run, this, cue); }   // CheckForFootstepCues: sounds only

  locationClipping(rect) {
    if (this.host !== null) return;
    const run = this.run, [L, T, R, B] = run.playpen;
    if (this.shouldDoHorizon()) {
      const cx = cdiv(rect[0] + rect[2], 2), cy = cdiv(rect[1] + rect[3], 2);
      if (rect[1] < horizonAt(run, cx, cy)) {
        const must = rect[2] - L < 5 || R - rect[0] < 5;
        let push = 0;
        const old = this.s.rect;
        for (const [mask, ub] of PAWS) {
          if (this.pawInAir(mask) && !must) continue;
          const [x, y] = getBallPoint(this.xb, this.vm.nbs, old, this.mapFromUBall(ub));
          const d = horizonAt(run, x, y) - y;
          if (d > push) push = d;
        }
        if (push > 0) { rect[1] += push; rect[3] += push; }
      }
    }
    let d;
    if (rect[2] < L) { d = L - rect[2]; rect[0] += d; rect[2] += d; }
    if (rect[3] < T) { d = T - rect[3]; rect[1] += d; rect[3] += d; }
    if (rect[0] > R) { d = R - rect[0]; rect[0] += d; rect[2] += d; }
    if (rect[1] > B) { d = B - rect[1]; rect[1] += d; rect[3] += d; }
  }

  // AlpoSprite::SetDrawRect 0x005221C0
  setDrawRect(rect) {
    const s = this.s;
    s.vars.moved = true;
    s.vars.s3BB4 = [0, 0, 0, 0];
    s.rect = [...rect];
    this.setDirty();
    if (this.host === null && this.run !== null) clipToPlaypen(this.run, s);
  }

  // -- the stack
  popScript() { const r = this.vm.popScript(); this.forward(); return r; }
  pushStoredAction(a) { this.vm.pushStoredAction(a, -1); this.forward(); }
  pushLayeredAction(a) { this.vm.pushLayeredAction(a, -1, 1, 0, -1); this.forward(); }
  resetStack(kind, keep) { this.vm.resetStack(kind, keep); this.forward(); }
  layeredFramesRemaining() { const r = this.vm.layeredFramesRemaining(0); this.forward(); return r; }
  setHeadTracking(on, sp, mode, rate, eyes) {
    this.tracked = on ? sp : null;                     // +0x3384
    this.ev('setHeadTracking', on ? 1 : 0, sp, mode, rate, eyes ? 1 : 0);
  }
  forward() {
    for (const e of this.vm.events) {
      this.ses.event(this.s, 'mouse', ...e);
    }
    this.vm.events = [];
  }

  // GetNewMouseholeIndex 0x004CB450
  getNewMouseholeIndex() {
    const n = this.lairs().length;
    if (n < 1) return 0;
    return (this.rng.rand() >> 2) % n;
  }

  // GetMouseHole 0x004CB480 (vslot 0x4A8)
  getMouseHole() {
    const lairs = this.lairs();
    if (this.ses.shl.f2B || lairs.length < 1) {
      const [L, T, , B] = this.run.playpen;
      this.hole.setDrawPoint(L - 0x19, cdiv(B - T, 2) + T);
      return this.hole;
    }
    if (lairs.length <= this.f3D68) this.f3D68 = this.getNewMouseholeIndex();
    const r = lairs[this.f3D68].rect;
    this.hole.setDrawPoint(cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    return this.hole;
  }

  // ComputeComfort 0x004CA100 (vslot 0x48C)
  computeComfort(sp) {
    const d = this.dist(this.locOf(sp), drawPoint(this.s));
    return d < 100 + cdiv(this.bio[1].getVal() * 50, 100);
  }

  // IsSpriteTooCloseForComfort 0x004C9F90 (vslot 0x488)
  isSpriteTooCloseForComfort(sp) {
    if (sp === null) {
      let hit = false;
      for (const p of this.areaPets()) if (this.computeComfort(p)) hit = true;
      return hit;
    }
    if (sp === CURSOR && this.cursorStill()) return false;
    return this.computeComfort(sp);
  }

  // IsMouseInDanger 0x004CA1F0 (vslot 0x490)
  isMouseInDanger() {
    if (this.bio[1].getVal() > 0x5A) return true;
    const me = drawPoint(this.s);
    for (const p of this.areaPets()) {
      const d = this.dist(this.locOf(p), me);
      let hit = this.positiveTrait(1);
      if (!hit && d < 0xC9) {
        const b = p.pet.brain ?? null;
        const bio8 = b !== null ? b.getPetBiorhythm2(8) : 0;
        const asleep = b !== null && (b.gm ?? null) !== null ? areWeAsleep(b) : false;   // vslot 0x314
        hit = bio8 > 0x13 && !asleep;
      }
      if (hit) {
        if (!this.positiveTrait(1)) this.bio[1].setVal(((this.rng.rand() >> 2) % 0x32) + 0x32);
        return true;
      }
    }
    return false;
  }

  // ModifyVector 0x004CA410 (vslot 0x494)
  modifyVector(vec, sp, level, n) {
    const [px, py] = this.locOf(sp), [x, y] = drawPoint(this.s);
    const [nx, ny] = level === 1 ? normalizeVector(px - x, py - y, n) : normalizeVector(x - px, y - py, n);
    vec[0] += nx; vec[1] += ny;
  }

  // ScriptSprite::MakeFocusRect 0x0045A1E0 (vslot 0xCC)
  makeFocusRect(x, y, w = 0x28, h = 0x28, n = 4) {
    const nbs = this.vm.nbs, a = normAngle(nbs.tilt), b = normAngle(nbs.rot);
    const d = cdiv(Math.trunc(Math.sqrt(w * w + h * h)), n);
    x -= cdiv(s32(sinT(b) * cosT(a) * d), 65536);
    y -= cdiv(s32(sinT(a) * d), 256);
    const l = x - cdiv(w, 2), t = y - cdiv(h, 2);
    return [l, t, l + w, t + h];
  }

  // CollisionDetect 0x004CA5C0 (vslot 0x49C)
  collisionDetect(sp) {
    const [bx, by] = getBallPoint(this.xb, this.vm.nbs, this.s.rect, 9);
    const [fl, ft, fr, fb] = this.makeFocusRect(bx, by);
    let l, t, r, b;
    if (sp === CURSOR) {
      const [x, y] = this.locOf(CURSOR);
      [l, t, r, b] = [x - 0xF, y - 0xF, x + 0xF, y + 0xF];
    } else if (sp === this.hole) {
      const [x, y] = drawPoint(this.hole.s);
      [l, t, r, b] = [x - 5, y - 5, x + 5, y + 5];
    } else if (this.roach) {
      const [x, y] = this.locOf(sp), me = this.s.rect;
      return me[0] < x + 1 && me[1] < y + 1 && x - 1 < me[2] && y - 1 < me[3];
    } else {
      if (sp === null) return false;
      [l, t, r, b] = this.rectOf(sp);
    }
    return fl < r && ft < b && l < fr && t < fb;
  }

  // TechnicalConstraintsOkay 0x004CB1E0 (vslot 0x4A4)
  technicalConstraintsOkay() {
    const shl = this.ses.shl;
    if (this.roach) {
      if (!this.hasRoaches()) return false;
      if (this.ses.mice.some((m) => m.roach && m.f3DAC)) return false;
      const days = Math.trunc((this.ses.timeNow() - shl.f24) * SECONDS_TO_DAYS);
      if (shl.f360 < 0x41A0 || days < 7) return false;
      return true;
    }
    if (!this.hasMice()) return false;
    if (shl.f383) return false;                        // IsMouseHoleCovered (Cover Mouse Hole)
    if (shl.f278 === 1) return false;                  // Dogz only
    return true;
  }

  getOther() { const m = this.ses.mice; return m[0] === this ? m[1] : m[0]; }   // GetOther 0x005487B0

  pick(match) {
    const lst = this.areaHosts(match, 0), n = lst.length;
    if (n <= 0) return [false, null];
    const p = lst[(this.rng.rand() >> 2) % n];
    if (!this.aboveHorizon(p)) return [true, p];
    for (const q of lst) if (!this.aboveHorizon(q)) return [true, q];
    return [false, null];
  }

  // GetNextCuriosity 0x004CA760 (vslot 0x4A0)
  getNextCuriosity() {
    let ok, sp;
    if (!this.roach) { [ok, sp] = this.pick(new SS.AdjMatch(SS.M_ALL, [[7, SS.T_EQ, 7]])); if (ok) return sp; }
    [ok, sp] = this.pick(new SS.AdjMatch(SS.M_ALL, [[0xC, SS.T_GE, 2]])); if (ok) return sp;
    if (!this.roach) { [ok, sp] = this.pick(new SS.AdjMatch(SS.M_ALL, [[2, SS.T_EQ, 0x10]])); if (ok) return sp; }
    [ok, sp] = this.pick(new SS.AdjMatch(SS.M_ALL, [[0, SS.T_EQ, 6]])); if (ok) return sp;
    if (this.roach && this.isShelfHere()) return CASE;
    return CURSOR;
  }

  isShelfHere() { return SS.isShelfHere(this); }

  // BumpAnyToys 0x004CB560 (vslot 0x4AC)
  bumpAnyToys() {
    if (this.roach) return;
    const run = this.run;
    const lst = SS.getAllToys(this, false, null, [], false);
    const r = this.s.rect, k = this.sm.cur !== MIGHT_COME_OUT ? 10 : 0xF;
    const il = r[0] + k, it = r[1] + k, ir = r[2] - k, ib = r[3] - k;
    for (const t of lst) {
      if (t === null || t === this.target) continue;
      if (SS.getSpriteHoldingSprite(this, t) !== null) continue;
      if (SS.getAdj(t, 8) >= 100) continue;
      if (!run.inArea(t)) continue;
      const tr = this.rectOf(t);
      if (il < tr[2] && it < tr[3] && tr[0] < ir && tr[1] < ib) {
        if (!t.vars?.rooted) {
          const d = run.rand2(2, 10), a = run.rand2(-0x28, 0x28);
          const [vx, vy] = projectPoint([0, 0], this.vm.nbs.rot + a, d);
          const b = run.beh[t.id] ?? null;
          if (b !== null && b.setVelocity) b.setVelocity(t, vx, vy);
        }
        if (this.percentChance(0x19)) hold.setUsed(run, t, this.s);
      }
    }
  }

  // CharacterSprite::IsSpriteJuxtaposedWithShelf1 0x0052EDA0 (vslot 0x358) (sp, 1)
  juxtaposedWithShelf(sp) {
    const r = sp.rect, c = this.ses.case.s.rect;
    const jx = (c[0] <= r[0] && r[0] <= c[2]) || (c[0] <= r[2] && r[2] <= c[2]);
    return jx && c[1] - cdiv(r[3] - r[1], 2) < r[3] && r[3] < c[3];
  }

  // -- what it holds (CharacterSprite's, `this` a mouse)
  // CharacterSprite::AttachSprite 0x0052FE90 (vslot 0x398): (sp, ball, 0, -1, 0, 1, 0)
  attachSprite(sp, ball, free = -1) {
    if (sp === null || typeof sp !== 'object' || sp instanceof PointUtil || SS.isSpriteInContainer(this, sp)) return;
    if (SS.getAdj(sp, 8) === 0x64 || SS.getAdj(sp, 2) === 0x10) return;
    if ((sp.vars?.f3667 ?? true) === false) return;    // GetGrabable
    if (this.isShelfHere() && this.juxtaposedWithShelf(sp) !== this.juxtaposedWithShelf(this.s)) return;
    const run = this.run, s = this.s, v = s.vars;
    this.detachSprites();
    hold.endControlSpriteOf(sp);                       // vslot 0x104
    GR.setGrabbing(run, sp, s, null);                  // vslot 0x224
    hold.setSpeed(sp, 0.0);                            // vslot 0x284
    v.held = v.s330C = sp;                             // SetControlSprite 0x00459DB0, shift 0
    v.s3310 = ball;
    sp.vars.s3320 = s;
    sp.vars.s3310 = free;
    hold.setDirtyRect(run, s, sp.rect, false);
    const arr = new Array(ball + 1).fill(null);        // XBallz::SetStackedSprite, stack 0
    arr[ball] = sp;
    v.ballzStacked = arr;
    this.ev('attachSprite', sp.id, ball);
    hold.moveAlpoToHost(run, sp, s, 0);
  }

  // CharacterSprite::DetachSprites(-1, 0x29A) 0x005300E0 (vslot 0x3A4)
  detachSprites() {
    const v = this.s.vars, held = v.held ?? null;
    if (held === null) return;
    const run = this.run;
    v.ballzStacked = [];                               // EndControlSprite 0x00459F50
    v.ballzStacked1 = null;
    hold.endControlSpriteOf(this.s);
    hold.endControlSpriteOf(held);
    v.held = null;
    this.ev('detachSprites', held.id);
    if (SS.isToy(held)) {
      GR.setGrabbing(run, held, null, this.s);
      hold.setSpeed(held, 0.0);
    }
    hold.moveAlpoToHere(run, held, -1);
  }

  // GetHoldPoint (vslot 0x3C) 0x00522300 -> ScriptSprite's 0x00459CD0
  holdPoint() {
    const b = this.s.vars.s3310 ?? -1;
    return b > -1 ? getBallPoint(this.xb, this.vm.nbs, this.s.rect, b) : drawPoint(this.s);
  }

  // AlpoSprite::SetHoldPoint 0x00522440 (vslot 0x40)
  setHoldPoint(x, y) {
    const s = this.s, v = s.vars, [hx, hy] = this.holdPoint(), r = s.rect;
    s.rect = [r[0] + x - hx, r[1] + y - hy, r[2] + x - hx, r[3] + y - hy];
    v.moved = true;
    v.s3BB4 = [0, 0, 0, 0];
    if ((v.hostPet ?? null) !== null) hold.hostedSetDirty(this.run, s, true);
    else this.setDirty();
    if (this.host === null) clipToPlaypen(this.run, s);
  }

  // ScriptSprite::UpdateShiftSprite 0x0045A050 (vslot 0x108)
  updateShiftSprite() {
    const v = this.s.vars, sp = v.s330C ?? null;
    if (sp !== null && (v.s3310 ?? -1) > -1) {
      const [x, y] = this.holdPoint();
      GR.setHoldPoint(this.run, this.run.beh[sp.id] ?? null, sp, x, y);
    }
    const held = v.held ?? null;
    if (held !== null) {
      hold.setDirtyRect(this.run, this.s, held.rect, false);
      hold.setDirtyRegion(this.run, this.s, held, false);
    }
  }

  // -- global states
  doGsInHole(enter) {                                 // DoGSInMouseHole 0x004C8290
    if (enter) {
      const held = this.held;
      if (held !== null) {
        this.detachSprites();
        const b = this.run.beh[held.id] ?? null;
        if (b !== null) b.setShouldIBeDeleted(this.run, held);   // vslot 0x6C (1)
      }
      this.newState(WAIT_IN_HOLE);
    }
  }

  doGsExplore(enter, exit) {                          // DoGSMouseExplore 0x004C9160
    if (enter) {
      if (this.target !== null) this.setHeadTracking(1, this.target, 0, 0x9C4, 0);
      this.newState(LOCOMOTE);
      return;
    }
    if (exit) return;
    if (this.isMouseInDanger()) { this.resetStack(2, 5); this.globalNewState(GS_FLEE); return; }
    if (this.bio[0].getVal() < 10) {
      const h = this.getMouseHole();
      if (this.target !== h) { this.target = this.getMouseHole(); this.newState(LOCOMOTE); }
    }
  }

  doGsFlee(enter, exit) {                             // DoGSMouseFlee 0x004C9010
    if (enter && this.target !== null) this.setHeadTracking(1, this.target, 0, 0x9C4, 0);
    const st = this.sm.cur;
    if (exit || st === PLAY_DEAD || st === DANGLING || st === POST_DANGLING) return;
    if (this.grabber !== null && this.holderIsPet()) {
      this.resetStack(2, 5); this.pushLayeredAction(10); this.newState(DANGLING);
      return;
    }
    const h = this.getMouseHole();
    if (this.target !== h) {
      this.resetStack(2, 5);
      this.vm.resetLayeredAction(0);
      this.forward();
      if (!this.roach) this.pushStoredAction(0x29);
      this.target = this.getMouseHole();
      this.newState(LOCOMOTE);
    }
  }

  // -- the states
  doWaitInHole(enter, exit) {                         // DoMouseWaitInHole 0x004C82D0
    if (this.roach) { if (!this.hasRoaches()) return; } else if (!this.hasMice()) return;
    const rng = this.rng;
    if (enter) {
      this.vm.nbs.rot = 0;                             // +0x31F8
      this.f3D6C = 0; this.f3D70 = 0;
      this.target = null;
      this.setHeadTracking(0, null, 0, 0x9C4, 0);
      this.pushStoredAction(0x1C);
      if (SS.myGet1AlpoByAdj(this, false, null, [2, SS.T_EQ, 0x20]) === null) this.f3DA8 = 1;
    }
    if (exit) { this.f3DA8 = 0; return; }
    if (this.f3DA9) {
      this.f3DA9 = 0;
      this.setGrabbing(CURSOR); this.grabber = CURSOR;
      this.pushLayeredAction(10);
      this.newState(DANGLING);
      return;
    }
    if (this.f3D70 < 0) this.f3D70 = 0;
    if (this.f3D70 <= 0x64) this.f3D70++;
    else {
      this.f3D70 = 0;
      const h = this.getMouseHole();
      this.setDrawPoint(...drawPoint(h.s));
      this.bio[0].increment(5);
      const cheese = this.areaHosts(new SS.AdjMatch(SS.M_ALL, [[7, SS.T_EQ, 7]]), 0);
      const n = cheese.length;
      let found = this.roach ? SS.myGet1AlpoByAdj(this, false, null, [0xC, SS.T_GE, 2])
        : SS.myGet1AlpoByAdj(this, false, null, [0xC, SS.T_GE, 2], [8, SS.T_LE, 0x14]);
      if (this.aboveHorizon(found)) found = null;
      let pick = found;
      if (n < 1) {
        if (found !== null) {
          this.bio[0].increment(0x14); this.bio[1].decrement(0x14); this.bio[2].decrement(0x14);
          pick = this.perhapsBold(found);
        }
      } else {
        const hp = drawPoint(this.s);
        for (const q of cheese) {
          if (!this.aboveHorizon(q) && this.dist(this.locOf(q), hp) < 100) {
            this.bio[0].increment(10); this.bio[1].decrement(10); this.bio[2].decrement(5);
          }
        }
        pick = cheese[(rng.rand() >> 2) % n];
        pick = !this.aboveHorizon(pick) ? this.perhapsBold(pick) : null;
      }
      if (this.roach) this.target = this.getNextCuriosity();
      if (this.percentChance(this.mapBiorhythmToRange(2, 100, 0)) && pick !== null) this.target = pick;
      else if (this.percentChance(this.mapBiorhythmToRange(3, 0, 100))) this.target = this.getNextCuriosity();
      else this.target = null;
      const n1 = this.ses.shl.f2B ? 0x46 : 0;
      const bold = this.percentChance(this.mapBiorhythmToRange(1, 100, n1)) && !this.positiveTrait(1);
      if (this.percentChance(this.bio[0].getVal()) && this.technicalConstraintsOkay()
          && this.target !== null && bold && !this.isMouseInDanger()
          && !this.isSpriteTooCloseForComfort(null) && !this.isSpriteTooCloseForComfort(CURSOR)
          && (!this.roach || found !== null) && this.getOther().sm.cur !== MIGHT_COME_OUT) {
        if (!this.roach || !this.percentChance(0x19)) {
          this.f3D68 = this.getNewMouseholeIndex();
          this.resetStack(2, 5);
          this.vm.nbs.rot = 0;
          this.newState(MIGHT_COME_OUT);
          return;
        }
        this.bio[1].setVal(100);
        this.bio[0].setVal(0);
      }
    }
    const r = this.popScript();
    if (!(r & 1)) {
      const h = this.getMouseHole();
      this.setDrawPoint(...drawPoint(h.s));
    } else if (!this.f3D6C) {
      this.f3D6C = 1;
      const lairs = this.lairs();
      if (this.f3D68 < lairs.length) moveIntoLair(this.ses, this, lairs[this.f3D68]);
    }
  }

  perhapsBold(sp) {                                   // WaitInHole 0x004C8650
    if (sp !== null && !this.f3DAB && this.percentChance(0x5A)) {
      this.bio[0].setVal(100); this.bio[1].setVal(10); this.bio[2].setVal(10);
    }
    return sp;
  }

  doMightComeOut(enter, exit) {                       // DoMouseMightComeOut 0x004C8C50
    const h = this.getMouseHole();
    this.setDrawPoint(...drawPoint(h.s));
    const shl = this.ses.shl;
    if (enter) {
      this.f3D70 = 0; this.f3D74 = 0x14; this.f3D6C = 0;
      if (this.roach && (!this.f3DAA || this.percentChance(10))) {
        this.ev('banner', 'roach');
        globalEvent(this.ses, 20);                    // +0x2D00
        for (const m of this.ses.mice) if (m.roach) m.f3DAA = 1;
      }
      this.f3DAB = 1;
      moveOutOfLair(this.ses, this);
      if (!this.roach && this.isShelfHere()) {         // +0x3B80 = g_Case, +0x3B90 = 0, +0x3B7C = 1
        this.s.zfix = this.ses.case.s.id; this.s.zmode = 0; this.s.flag = true;
      }
      this.grabber = null;
      if (this.target !== null) this.setHeadTracking(1, this.target, 0, 0x9C4, 0);
      if (this.roach || !shl.f30 || shl.f2B) { this.globalNewState(GS_EXPLORE); return; }
      this.pushStoredAction(0x16);
    }
    if (exit) return;
    const r = this.popScript();
    if (!this.technicalConstraintsOkay()) { this.resetStack(2, 5); this.newState(WAIT_IN_HOLE); return; }
    if (this.f3D70 === 10) this.bumpAnyToys();
    if (this.f3D70 < this.f3D74) this.f3D70++;
    else {
      const grab = this.userGrab();
      const heldCheese = grab !== null && SS.getAdj(grab, 7) === 7;
      if (this.isMouseInDanger() || this.isSpriteTooCloseForComfort(null)
          || (this.isSpriteTooCloseForComfort(CURSOR) && !heldCheese)) {
        this.resetStack(1, 5); this.newState(WAIT_IN_HOLE); return;
      }
      if (this.percentChance(0x50) && this.f3D6C) { this.resetStack(1, 5); this.globalNewState(GS_EXPLORE); return; }
      this.f3D70 = 0;
      const k = this.bio[1].getVal();
      this.f3D74 = cmod(this.rng.rand() >> 2, k + 10);
      if (this.percentChance(this.bio[3].getVal()) && this.layeredFramesRemaining() === 0) this.pushLayeredAction(0x15);
    }
    if (r & 1) { this.f3D6C = 1; this.pushStoredAction(0x16); this.popScript(); }
  }

  doLocomote(enter, exit) {                           // DoMouseLocomote 0x004C9260
    let rot = this.vm.nbs.rot ?? 0;
    if (enter) this.f3D70 = 0;
    if (exit) return;
    const r = this.popScript();
    const shl = this.ses.shl;
    let speed, act;
    if (this.roach) { speed = 100; act = 0x1E; } else {
      let reach = false;
      if (this.target === null) reach = true;
      else if (shl.f360 % 0xE === 0) {
        const h = this.getMouseHole();
        if (this.target !== h && this.aboveHorizon(this.target)) reach = true;
      }
      if (reach) {
        this.target = this.getNextCuriosity();
        speed = this.bio[3].getVal();
        act = this.bio[0].getVal() < 0x1A ? 0x13 : 1;
      } else {
        const h = this.getMouseHole();
        if (this.target === h) {
          speed = this.bio[1].getVal();
          act = 0x1E;
          const hr = this.getMouseHole().s.rect, [L, T, R, B] = this.run.playpen;
          if (hr[2] <= L || hr[3] <= T || R <= hr[0] || B <= hr[1]) {
            const mr = this.s.rect;
            if (mr[2] <= L || mr[3] <= T || R <= mr[0] || B <= mr[1]) {
              this.resetStack(1, 5); this.globalNewState(GS_IN_HOLE); return;
            }
          }
        } else if (this.adjOf(this.target, 7) === 7) {
          speed = this.mapBiorhythmToRange(2, 100, 0); act = 1;
        } else {
          speed = this.bio[3].getVal();
          act = this.bio[0].getVal() < 0x1A ? 0x13 : 1;
        }
      }
    }
    const fear = this.bio[1].getVal();
    if (speed < 0x19) speed = 0x19;
    const vec = [0, 0];
    let scared = false;
    for (const p of this.areaPets()) {
      if (this.isSpriteTooCloseForComfort(p)) { scared = true; this.modifyVector(vec, p, 2, fear * 2); }
    }
    if (this.isSpriteTooCloseForComfort(CURSOR)) { scared = true; this.modifyVector(vec, CURSOR, 2, fear * 2); }
    if (!scared || this.percentChance(this.mapBiorhythmToRange(1, 100, 0))) this.modifyVector(vec, this.target, 1, speed);
    if (vec[0] || vec[1]) rot = angle256(vec[1], vec[0], -0x40);
    this.vm.fudgers[FG.F_ROTATION].setAimTarget(rot);
    if (!(r & 1)) return;
    if (this.f3D70 < 0x1F || act === 0x1E) {
      if (this.percentChance(0x32) && this.layeredFramesRemaining() === 0) this.pushLayeredAction(0x15);
      if (!this.collisionDetect(this.target)) {
        if (!this.roach && this.target !== this.getMouseHole() && this.percentChance(5)) {
          this.newState(LOOK_AROUND); return;
        }
      } else {
        const h = this.getMouseHole();
        if (this.target === h) {
          if (shl.f274 === 0) this.bio[1].setVal(100);
          this.resetStack(1, 5); this.globalNewState(GS_IN_HOLE); return;
        }
        if (!scared && !SS.isSpriteInShelf(this, this.target)) { this.newState(SNIFFING); return; }
      }
      this.pushStoredAction(act);
      this.f3D70++;
      this.bio[0].decrement(1);
      this.popScript();
      this.bumpAnyToys();
    } else {
      let st;
      if (!this.roach && this.positiveTrait(3)) { this.target = this.getNextCuriosity(); st = LOOK_AROUND; }
      else { this.target = this.getMouseHole(); st = LOCOMOTE; }
      this.newState(st);
    }
  }

  doSniffing(enter, exit) {                           // DoMouseSniffingInterest 0x004C99B0
    if (enter) this.pushStoredAction(7);
    if (exit) return;
    const r = this.popScript();
    if (this.isSpriteTooCloseForComfort(null) || this.isSpriteTooCloseForComfort(CURSOR)
        || !this.collisionDetect(this.target)) {
      this.resetStack(1, 5); this.newState(LOCOMOTE); return;
    }
    if (!(r & 1)) return;
    let tgt = this.target;
    if (this.adjOf(tgt, 0xC) < 2) {
      this.bio[0].decrement(5);
      if (this.percentChance(0x14) && this.layeredFramesRemaining() === 0) this.pushLayeredAction(0x15);
      if (this.percentChance(this.bio[3].getVal())) this.target = this.getNextCuriosity();
      if (this.percentChance(10)) { this.newState(LOOK_AROUND); return; }
      this.pushStoredAction(7); this.popScript();
      return;
    }
    const [nx, ny] = getBallPoint(this.xb, this.vm.nbs, this.s.rect, 10);
    const tr = this.rectOf(tgt);
    let eat = false;
    if (!this.roach) {
      const inside = tr[0] - 5 <= nx && nx < tr[2] + 5 && tr[1] - 5 <= ny && ny < tr[3] + 5;
      if (inside || Math.abs(this.vm.nbs.rot ?? 0) >= 0x61) eat = true;
    }
    if (eat && this.adjOf(tgt, 8) > 10) {
      let crum = null;
      if (this.adjOf(tgt, 2) === 0xE) crum = this.getNewCrum(tgt);
      if (crum === null) eat = false;
      else { this.pushLayeredAction(0x1F); this.target = tgt = crum; }
    }
    if (!eat) {
      if (this.percentChance(0x32) && this.layeredFramesRemaining() === 0) {
        this.pushLayeredAction(0x1F);
        this.bio[2].increment(10);
      }
      const k = ((this.rng.rand() >> 2) % 0x1E) + 0x46;
      if (k <= this.bio[2].getVal()) { this.target = this.getNextCuriosity(); this.newState(LOOK_AROUND); return; }
      this.pushStoredAction(7); this.popScript();
      return;
    }
    if (tgt !== null && this.userGrab() === tgt) {
      GR.setGrabbing(this.run, tgt, null, null);
      xcursor(this.run).pushTransitionToNeutral(0);
    }
    this.attachSprite(tgt, 0xA);                       // (tgt, 0xA, 0, -1, 0, 1, 0)
    this.pushStoredAction(0xB);
    this.target = this.getMouseHole();
    this.newState(LOCOMOTE);
  }

  // the cheese's vslot 0x2F0 (Sprite_Food::GetNewCrum). PORT: the toy behaviour's, else NULL
  getNewCrum(cheese) {
    const b = cheese !== null && typeof cheese === 'object' ? this.run.beh[cheese.id] : undefined;
    if (b && typeof b.getNewCrum === 'function') return b.getNewCrum(this.run, cheese);
    this.ev('unported', 'GetNewCrum');
    return null;
  }

  doLookAround(enter, exit) {                         // DoMouseLookAround 0x004C9E40
    if (enter) {
      this.setHeadTracking(0, null, 0, 0x9C4, 0);
      this.pushStoredAction(0x1D + (this.percentChance(0x14) ? 0xE : 0));
    }
    if (exit) { if (this.target !== null) this.setHeadTracking(1, this.target, 0, 0x9C4, 0); return; }
    const r = this.popScript();
    if (!this.isSpriteTooCloseForComfort(null) && !this.isSpriteTooCloseForComfort(CURSOR)) {
      if (!(r & 1)) return;
      if (this.percentChance(0x1E)) { this.pushStoredAction(0x20); this.popScript(); return; }
    } else this.resetStack(1, 5);
    this.newState(LOCOMOTE);
  }

  doPlayDead(enter, exit) {                           // DoMousePlayDead 0x004C9F40
    if (exit) return;
    const r = this.popScript();
    if (this.grabber === null) { this.newState(POST_DANGLING); return; }
    if (r & 1) { this.pushStoredAction(0x21); this.popScript(); }
  }

  doDangling(enter, exit) {                           // DoMouseDangling 0x00548370
    const rng = this.rng;
    if (enter) {
      // the holder's +0x3698 is read before its NULL test (no holder: a crash; every way in sets
      // one) [ORIG-BUG OB-140]; enableSwing: it swings from the holder
      this.vm.pushScriptElements(0x40000010, this.holderSid(), 0x40000063);
      this.forward();
      if (this.holderIsPet()) this.f3D70 = 0;
      else {
        this.bio[1].increment(this.roach ? 0x64 : 0x2D);
        xcursor(this.run).jumpCutToCursor(0, false);
        xcursor(this.run).pushTransitionToNeutral(1);
      }
      this.vm.fudgers[FG.F_ROTATION].aimOff = 0;
      this.vm.fudgers[FG.F_ROTATION].setDriftTarget(cmod(rng.rand() >> 2, 3) - 4);
    }
    if (exit) {
      this.setGrabbing(null);
      this.vm.swing = null;                            // the swing sprite +0x3358
      if (this.grabber === CURSOR) xcursor(this.run).pushTransitionToNeutral(0);
      return;
    }
    const run = this.run;
    if (this.grabber === null || (this.grabber === CURSOR && !run.lhist[0] && !run.rhist[0])) {
      this.resetStack(2, 5); this.newState(POST_DANGLING); return;
    }
    const r = this.popScript();
    if (r & 1) {
      if (this.holderIsPet()) {
        const k = this.f3D70;
        if (k < cmod(rng.rand() >> 2, 3) + 2) this.f3D70 = k + 1;
        else if (!this.roach) { this.newState(PLAY_DEAD); return; }
      } else this.bio[1].increment(5);
      this.pushStoredAction(this.roach ? 0x28 : 4);
      if (this.percentChance(0x32)) this.pushLayeredAction(0x15);
      this.popScript();
    }
    const rr = this.s.rect;
    const [bx, by] = getBallPoint(this.xb, this.vm.nbs, rr, 0xF);
    const [cx, cy] = run.chist[0];
    this.setDrawRect([rr[0] + cx - bx, rr[1] + cy - by, rr[2] + cx - bx, rr[3] + cy - by]);
  }

  holderIsPet() { return this.grabber !== null && typeof this.grabber === 'object' && 'pet' in this.grabber; }
  // the holder's +0x3698, found again by the VM (PORT: Env.sessionId, as locomote.js spriteToken)
  holderSid() {
    const g = this.grabber, sid = g !== null && typeof g === 'object' ? g.sid : null;
    return this.vm.env.sessionId(g, Number.isInteger(sid) ? sid : null);
  }

  doPostDangling(enter, exit) {                       // DoMousePostDangling 0x00548630
    if (enter) {
      this.grabber = null;
      this.vm.pushScriptElements(0x40000062, 0x40000063);
      this.forward();
      this.vm.fudgers[FG.F_ROTATION].setDriftTarget(0);
      this.vm.fudgers[FG.F_ROTATION].aimOff = 1;
      if (!this.amIAboveHorizon()) {
        this.f3D6C = 1;
        this.vm.pushTransitionToNeutralPos(9);
        this.forward();
      } else {
        this.f3D6C = 0;
        this.pushStoredAction(4 + (this.roach ? 0x24 : 0));
      }
    }
    if (exit) return;
    const r = this.popScript();
    if (!this.f3D6C && !this.amIAboveHorizon()) {
      this.f3D6C = 1; this.resetStack(2, 5); this.pushStoredAction(0x29);
    }
    if (r & 1) {
      if (!this.f3D6C) { this.pushStoredAction(4 + (this.roach ? 0x24 : 0)); this.popScript(); return; }
      this.globalNewState(GS_EXPLORE);
    }
  }

  // MouseSprite::AmIAboveHorizon 0x00547CB0
  amIAboveHorizon() {
    const [x, y] = drawPoint(this.s);
    return horizonAt(this.run, x, y + 100) > y + 100;
  }

  // ResetMouse 0x00548920 (vslot 0x46C)
  resetMouse() {
    this.resetStack(2, 5);
    this.vm.suppress = 1;                              // vslot 0xBC SupressNextAutoTransition
    this.vm.resetLayeredAction(0);
    this.forward();
    this.setHeadTracking(0, null, 0, 0x9C4, 0);
    for (const i of [FG.F_HEAD_ROT, FG.F_HEAD_TILT, FG.F_HEAD_COCK]) this.vm.fudgers[i].setAimTarget(0);
    moveOutOfLair(this.ses, this);
    this.globalNewState(GS_IN_HOLE);
  }

  // HandleSpriteDestroyed 0x005487D0 (vslot 0x464, PushEventToAllPetz 0xB)
  handleSpriteDestroyed(sp) {
    if ((this.s.vars.s330C ?? null) === sp) this.detachSprites();
    if (this.target === sp) this.target = this.getNextCuriosity();
    if (this.tracked === sp) this.setHeadTracking(0, null, 0, 0x9C4, 0);
  }

  // ~XSmartObject 0x004291E0 of a sprite that goes: the XTSmartPtrs to it read NULL.  The target too, which
  // HandleSpriteDestroyed can have set to the same toy again (it is still in the area then)
  spriteFreed(sp) {
    if (this.target === sp) this.target = null;          // +0x3D84
    if (this.grabber === sp) this.grabber = null;        // +0x3DA4
    if (this.tracked === sp) this.tracked = null;        // +0x3384
  }

  // -- the frame
  // MouseSprite::RunClicks 0x00547CE0
  click(run, s) {
    hold.hostRunClicks(run, s);
    if (this.grabbing !== null || GR.userGrab(run) !== null || GR.userStopped(run)) return;
    const [cx, cy] = run.chist[0];
    const r = s.rect;
    if (!(r[0] <= cx && cx < r[2] && r[1] <= cy && cy < r[3])) return;
    if (this.host === null) GR.setUserStop(run, s);
    const lpress = run.lhist[0] && !run.lhist[1];
    const rpress = run.rhist[0] && !run.rhist[1];
    if ((lpress || rpress) && this.sm.cur !== WAIT_IN_HOLE && !s.vars.s3320) {
      this.setGrabbing(CURSOR); this.grabber = CURSOR;
      this.resetStack(2, 5);
      this.newState(DANGLING);
    }
  }

  // MouseSprite::RunUpdate 0x00547EA0
  update(run, s) {
    this.run = run;
    hold.hostRunUpdate(run, s);                        // AlpoSprite::RunUpdate 0x005217F0
    if (this.grabbing === CURSOR) this.setHoldPoint(...run.chist[0]);   // RunUpdateGrabbed 0x00521910
    if (this.grabbing === null && this.host === null) this.doPhysics(run, s);
    const st = this.sm.cur, c = this.ses.case ?? null;
    let inside = st === DANGLING || st === POST_DANGLING;
    if (!inside && c !== null) {
      const cr = c.s.rect, [x, y] = drawPoint(s);
      inside = cr[0] <= x && x < cr[2] && cr[1] <= y && y < cr[3];
    }
    if (this.roach && !inside) s.z = -40000;
    else if (this.isShelfHere() && !inside) {
      if (s.zfix !== c.s.id) s.zfix = c.s.id;
      s.zmode = 0;
    }
    for (const b of this.bio) b.update();
    this.gsm.updateState();
    this.sm.updateState();
    this.updateShiftSprite();
  }

  // MouseSprite::DoPhysics 0x00547C80 (vslot 0x2C0): the fall
  doPhysics(run, s) {
    if (this.sm.cur !== POST_DANGLING || !this.amIAboveHorizon()) return;
    if (area2d(run)) do2DPhysics(s, run.toyServices(this));
    else doDefaultPhysics(s, run.toyServices(this), false);
  }
  foley() {}                                           // MouseSprite::PlayFoleySound 0x00547540: empty

  // ScriptSprite::Draw 0x0045C730 into the stage port ({W, H, img} top-down)
  draw(port) {
    const p = stagePort(this);
    p.load(port.img);
    const r = this.s.rect, nbs = this.vm.nbs;
    this.drawer.drawInto(p, nbs, [r[0], r[1]], eyesState(this.vm), nbs.tick,
      hold.stackedHook(this.run, this.s, this.headTotal()));
    p.store(port.img);
  }

  // XSpeciesInfo +0x70 (FixupBodyAreas 0x00466540)
  headTotal() {
    const xb = this.xb;
    let n = 0;
    for (let i = 0; i < xb.nb + xb.nadd; i++) if (HEAD_AREAS.has(xb.area(i))) n++;
    return n;
  }
}

// -- the lairs as hosts, the session hooks
export { lairList } from './spritesearch.js';

// A Sprite_Lair's Host while it holds mice (Sprite_Lair::RunUpdate 0x0057A220)
class LairHost {
  constructor(lair) { this.lair = lair; }
  click(run, p) {
    for (const m of [...(p.vars.hosted ?? [])].reverse()) if (m.mouseObj) m.mouseObj.click(run, m);
  }
  update(run, p) {
    for (const m of [...(p.vars.hosted ?? [])].reverse()) {
      if (m.mouseObj && (p.vars.hosted ?? []).includes(m)) m.mouseObj.update(run, m);
    }
    for (const m of p.vars.hosted ?? []) {             // Sprite_Lair::FixRects 0x0057A290 (its second loop; a
      hold.setDirtyRect(run, p, m.rect, false);        // lair never moves, so not the first)
      hold.setDirtyRegion(run, p, m, false);
    }
  }
}

// Sprite_Lair::MoveAlpoInside 0x0057A240
export function moveIntoLair(ses, m, lair) {
  const run = ses.run;
  const [x, y] = drawPoint(lair);
  m.setDrawPoint(x, y);
  removeMouse(ses, m);
  const v = (lair.vars ??= {});
  (v.hosted ??= []).push(m.s);
  v.eopen ??= 3;
  m.s.vars.host_toy = lair;
  lair.xsDirty = lair.xsWhole = true;                  // AlpoSprite::AddAlpoExtraCode 0x00521F90
  m.run = run;
  if (!(lair.id in run.beh)) run.beh[lair.id] = new LairHost(lair);
  run.beh[m.s.id] = m;
  run.numberSprites();                                 // Oberon::MoveAlpoToHost 0x0054A610
}

// Oberon::MoveAlpoToHere(this, -1)
export function moveOutOfLair(ses, m) {
  const run = ses.run;
  removeMouse(ses, m);
  run.area.push(m.s);
  m.run = run;
  run.beh[m.s.id] = m;
  run.numberSprites();
}

// Host::RemAlpo from wherever it is
function removeMouse(ses, m) {
  const s = m.s;
  for (const a of ses.areas) {
    const r = a.run;
    if (!r) continue;
    if (r.area.includes(s)) {
      if (r.xstage && r === ses.run) r.xstage.fixStage(s);
      if (r === ses.run) r.areaRemove(s);
      else r.area.splice(r.area.indexOf(s), 1);
    }
    if (r.beh[s.id] === m && r !== ses.run) delete r.beh[s.id];
  }
  if ((s.vars.hostPet ?? null) !== null) hold.remAlpo(ses.run, s);
  const lair = s.vars.host_toy ?? null;
  delete s.vars.host_toy;
  if (lair !== null) {
    const h = lair.vars.hosted ?? [], i = h.indexOf(s);
    if (i >= 0) h.splice(i, 1);
    lair.xsDirty = lair.xsWhole = true;                // AlpoSprite::RemAlpoExtraCode 0x00522000
  }
}

// PetModule::InitPetModule 0x0056E390 after InitOberon
export function initPetModule(ses, kit, reseed) {
  ses.mice = [];
  for (let i = 0; i < N_MICE; i++) {
    const m = new Mouse(ses, i);
    ses.mice.push(m);
    m.initMouseSprite(kit, reseed);
  }
  for (const m of ses.mice) m.globalNewState(GS_IN_HOLE);
}

// Area::MoveMice 0x005286D0 (vslot 0xD8)
export function moveMice(ses, run) {
  if (run.user) { run.user.moveMice(ses, run); return; }         // Area_Editor's 0x1000F010
  const lairs = lairList(run);
  if (!lairs.length) return;
  for (const m of ses.mice) moveIntoLair(ses, m, lairs[(ses.rng.rand() >> 2) % lairs.length]);
}
