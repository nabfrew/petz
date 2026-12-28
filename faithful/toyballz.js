// A ToySprite3D's ballz body: its Linez, XBallz, script stack, fudgers and drawing, built with the
// pets' machinery.  Used by every
// ToySprite3D (toybeh/_toy_sprite3d.js): the 3D toys, the digging dirt (digsprites.js Dirt)
// and the 3D clothes (clothes.js ClotMore).
import { MsvcRand, timeGetTime } from './petmath.js';
import { LinezCache, Linez, lnzText } from './lnz.js';
import { XBallz } from './pose.js';
import { PetDrawer, makeColorTables, findTextureFile, eyesState } from './pet.js';
import { CircleTables, BallzDrawState, loadScene, lineStatics, loadTextureBmp, GameTexture } from './render.js';
import { Env, ScriptSprite, FrameData, parseScp, copyBallState } from './scriptvm.js';
import { PetFudge } from './petfudge.js';
import * as FG from './fudger.js';
import * as AR from './alignreq.js';
import { moveFrameRect, moveFrameRectBall, getBallPoint, statesDiffer } from './petsprite.js';
import { setDrawRect } from './toybeh/_foley.js';
import { checkForFootstepCues } from './footstep.js';
import { stagePort } from './scene.js';

const REZ = 'Petz_4_Rez';
// the ballz toys a run may make mid-tick (MakeDirtHere; a Sprite_Clot_More item: clothes.js ClotMore)
export const TOY_BALLZ = ['DIRT', 'GRASS', 'SAND', 'CLOTHES'];
const ROT_LIMIT = 0x80;
let TABLES = null;                                     // the circle tables (process statics)
const KITS = new WeakMap();

// Randomize 0x0046BA90: srand(timeGetTime() / 17) (petinit.js randomize, not imported here: its
// import graph reaches back to the toys)
export const randomize = (run) => run.rng.srand(Math.trunc(timeGetTime(run) / 17) >>> 0);

// kit_dir: the toy DLL's own resources when they hold LNZ/<NAME>.lnz, else Petz 4 Rez
function kitDir(manifest, prefix, toyDir) {
  if (toyDir && (manifest[`${toyDir}/LNZ`] ?? []).some((f) => f.toUpperCase() === `${prefix}.LNZ`)) return toyDir;
  return REZ;
}

// One name's files (the LNZ text, BHD, SCP, BDT groups, the [Texture List]'s textures)
async function loadKit(io, manifest, colors, name, toyDir) {
  const dir = kitDir(manifest, name, toyDir);
  const lnzPath = `${dir}/LNZ/${name}.lnz`;
  const kit = { name, dir, lnzPath, text: lnzText(await io.fetchBuf(lnzPath)),
    bhd: await io.fetchBuf(`${dir}/BHD/${name}.bhd`),
    scp: parseScp(await io.fetchBuf(`${dir}/SCP/${name}.scp`), `${name}.scp`), bdt: new Map(), io, textures: [] };
  const re = new RegExp(`^${name}(\\d+)\\.bdt$`, 'i');
  for (const f of manifest[`${dir}/BDT`] ?? []) {
    const m = re.exec(f);
    if (m) kit.bdt.set(Number(m[1]), await io.fetchBuf(`${dir}/BDT/${f}`));
  }
  // the texture list does not depend on the LNZ seed (render_ballz.load_scene's texture_dirs)
  const cache = new LinezCache(1, null);
  cache.parseFile(kit.text, lnzPath);
  const L = new Linez(cache, new DataView(kit.bhd).getInt16(6, true)).load();
  const exe = io.exeTables ?? (io._exeTables ??= await io.fetchJson('exe_tables.json'));
  const remap = [exe.remapA, exe.remapB];
  for (const t of L.textureList) {
    let file;
    try { file = findTextureFile(t.file, manifest, [dir]); } catch { kit.textures.push(null); continue; }
    const bmp = loadTextureBmp(await io.fetchBuf(file), colors.pal, colors.itable);
    kit.textures.push(new GameTexture(bmp, t.flag, t.p1, t.p2, remap));
  }
  return kit;
}

// The files of each name, loaded ahead (SceneRun.create: run.toyBallz), so a toy is built synchronously
export function loadToyBallzKits(io, names = TOY_BALLZ) {
  if (!KITS.has(io)) {
    KITS.set(io, (async () => {
      const out = {};
      // a playscene io may carry no manifest / palette (as clothes.js loadClothesKit)
      const manifest = io.manifest ?? (io._manifest ??= await io.fetchJson('manifest.json'));
      const palette = io.palette ?? (io._palette ??= await io.fetchJson('palette.json'));
      out.colors = makeColorTables(palette);
      out.attach = attach;                                // (toybeh/_toy_sprite3d.js calls it)
      for (const name of names) out[name] = await loadKit(io, manifest, out.colors, name, null);
      return out;
    })());
  }
  return KITS.get(io);
}

// A ToySprite3D's kit (SceneRun.loadToy: the class's LNZ, its DLL's resources toyDir), added to kits
export async function loadToyBallzKit(io, kits, name, toyDir) {
  const key = name.toUpperCase();
  if (kits[key]) return;
  const manifest = io.manifest ?? (io._manifest ??= await io.fetchJson('manifest.json'));
  kits[key] = await loadKit(io, manifest, kits.colors, key, toyDir);
}

// draw_pet.PetDrawer on a toy's own ballz library (<NAME>.bhd), the LNZ parsed with `seed`
function toyDrawer(kit, colors, seed) {
  const pd = new PetDrawer();
  pd.io = kit.io;
  pd.lnzPath = kit.lnzPath;
  pd.breed = null;
  const cache = new LinezCache(seed, null);           // LinezCache::SetupCache(seed)
  cache.parseFile(kit.text, kit.lnzPath);
  const nb = new DataView(kit.bhd).getInt16(6, true);
  const L = pd.L = new Linez(cache, nb).load();
  pd.library = [kit.dir, kit.name];
  pd.xb = new XBallz(kit.bhd, (g) => Promise.resolve(kit.bdt.get(g)), L);
  pd.xb.libs[0].dir = kit.dir; pd.xb.libs[0].prefix = kit.name;
  pd.pal = colors.pal; pd.itable = colors.itable; pd.translate = colors.translate;
  if (TABLES === null) TABLES = new CircleTables(new MsvcRand(1));   // PORT: as PetDrawer's (seed 1)
  pd.tables = TABLES;
  pd.rng = null;
  pd.dstate = new BallzDrawState(512);
  pd.textures = [...kit.textures];                    // its own list: a garment's textures are appended (clothes.js attach)
  pd.scene = loadScene(pd._staticScene(), pd.textures);
  return pd;
}

// ScriptSprite without PetSprite::ResetStack's fudger reset (vslot 0x84 = 0x00459310)
export class ToyScriptSprite extends ScriptSprite {
  resetStack(kind, keep) {
    const n = this.events.length;
    super.resetStack(kind, keep);
    const e = this.events[n];
    if (e && e[0] === 'fudger.reset' && e[1] === 0x1828) this.events.splice(n, 1);
  }

  // ScriptSprite::HandleCallbacks 0x0045C750 (vslot 0x11C): 0 a chance of arg %, 1 a coin
  handleCallbacks(code, arg) {
    if (code !== 0 && code !== 1) return 0;
    const r = this.rng.rand() >> 2;
    return code === 1 ? r & 1 : r % 100 < arg ? 1 : 0;
  }
}

// The ScriptSprite's 59 fudgers on a toy (InitScriptSprite's, no PetSprite calls), UpdateFudgers mode 2
export class ToyFudge extends PetFudge {
  constructor(body) {
    super(body);
    const vm = this.vm, L = body.xb.L;
    const F = FG.makeFudgers('script');
    vm.fudgers = F;
    vm.f3230 = 0;
    vm.swingFlagRoll = 0;              // ScriptSprite ctor 0x004566F0: [0x2D38..0x2D3A] = 0,
    vm.swingFlagTilt = 0;
    vm.swingAutoLen = 0;
    vm.swingLen = 0x93;                // [0x2D3C] = 0x93, [0x2D40] = 0.2
    vm.swingDamp = 0.2;
    AR.ensureFields(vm, AR.HEFT_SCRIPT);   // [0x3038] = 6 (the ctor)
    this.fudgers = F;
    this.mode2d5c = 2;                 // InitScriptSprite mode 2
    this.breedEyes = null;
    this.neck = L.keyBalls.neck ?? -1;
    this.belly = L.keyBalls.belly ?? -1;
  }

  // ScriptSprite::UpdateFudgers 0x00460A60, mode 2
  update() {
    const L = this.pet.xb.L;
    FG.updateFudgers({ mode: 2, linez118fc: L.defaultScales[0], linez11900: L.defaultScales[1] }, this.fudgers, this.vm.nbs);
  }

}

export class ToyBallz {
  constructor(run, t, prefix, toyDir = null) {
    this.run = run;
    this.s = t;
    this.prefix = prefix.toUpperCase();
    this.toyDir = toyDir;
    this.drawer = this.xb = this.vm = null;
  }

  build(seed) {
    const run = this.run;
    const kit = this.kit = run.toyBallz[this.prefix];
    const d = this.drawer = toyDrawer(kit, run.toyBallz.colors, seed);
    d.rng = run.rng;                                   // the render's rand(): the global stream
    d.dstate.lines = lineStatics(run.statics);
    d.tables = run.statics.circles ?? d.tables;
    this.xb = d.xb;
    const env = new Env(run.rng);
    env.screen = () => this.run.playpen;
    this.vm = new ToyScriptSprite(new FrameData(this.xb, (g) => kit.bdt.get(g)), env);
  }

  // InitToyLnzAndScp from LoadLinezFile on (the caller sets adj 5).  resting() -> [x, y, z]
  init(resting) {
    const run = this.run;
    const seed = Math.max(run.rand(), 1);              // ReallyLoadLinezFile 0x0044B198 (seed 0)
    this.build(seed);                                  // LinezCache::SetupCache(seed)
    randomize(run);                                    // SetupCache -> Randomize 0x0046BA90
    const vm = this.vm, xb = this.xb;
    vm.initScriptSprite();                             // 150 draws
    new ToyFudge(this);
    vm.loadScripts(this.kit.scp);                      // 1 draw
    const F = vm.fudgers;
    for (const i of [FG.F_TILT, FG.F_ROTATION, FG.F_ROLL]) F[i].setLowerLim(-ROT_LIMIT);
    for (const i of [FG.F_TILT, FG.F_ROTATION, FG.F_ROLL]) F[i].setUpperLim(ROT_LIMIT);
    vm.nbs.pet_scale = xb.L.defaultScales[0];
    vm.nbs.ball_scale = xb.L.defaultScales[1];
    const [x, y, z] = resting();
    this.setXyzRotation(x, y, z);
    vm.cbs = copyBallState(vm.nbs);                    // BallState::operator=
    vm.sprite = this;
    this.hosted = false;                               // InitToyResources comes before AddAlpo: nothing clips it
    this.popScript();
    this.hosted = true;
    return [x, y, z];
  }

  setXyzRotation(x, y, z, now = true) { this.vm.fudge.setXyzRotation(x, y, z, now); }   // 0x0045A0E0 (vslot 0x110)
  aim(i, v) { this.vm.fudgers[i].setAimTarget(v); }   // Fudger::SetAimTarget 0x00444020
  drift(i, v) { this.vm.fudgers[i].setDriftTarget(v); }

  // ScriptSprite::PopScriptLight 0x0045D730
  popScriptLight() {
    const vm = this.vm, r0 = this.getDrawRect(), r = [...r0];
    if ((this.s.vars.s3364 ?? null) !== null) vm.fudge.updateSwing(this.s.vars.s3364);
    vm.fudge.update();
    moveFrameRect(this.xb, r, vm.nbs, vm.cbs);
    vm.cbs.tick = vm.nbs.tick;
    if (r.some((q, i) => q !== r0[i]) || statesDiffer(vm.cbs, vm.nbs)) this.setDrawRect(r);
    vm.changed = statesDiffer(vm.cbs, vm.nbs) ? 1 : 0;
    vm.cbs = copyBallState(vm.nbs);
  }

  // XBallz::GetBallOffset 0x0042A880 of a ball on the next BallState and rect (the draw rect)
  ballOffset(ball, rect = null) { return getBallPoint(this.xb, this.vm.nbs, rect ?? this.s.rect, ball); }

  // bytes +0x214 / +0x2CC / +0x384 = 0: the rotation / roll / tilt fudgers' +0x34 (aimOff)
  clearAimOffs() { for (const i of [FG.F_ROTATION, FG.F_ROLL, FG.F_TILT]) this.vm.fudgers[i].aimOff = 0; }

  // -- the stack
  popScript() { const r = this.vm.popScript(); this.forwardEvents(); return r; }
  getNumFramesRemaining() { return this.vm.getNumFramesRemaining(); }   // vslot 0x98
  pushStoredAction(a) { this.vm.pushStoredAction(a, -1); this.forwardEvents(); }   // vslot 0xAC
  resetStack(kind, keep) { this.vm.resetStack(kind, keep); this.forwardEvents(); }   // vslot 0x84
  setFudgerNow(i, v) { this.vm.fudgers[i].setFudgerNow(v); }
  forwardEvents() {
    for (const e of this.vm.events) {
      this.run.event(this.s, 'toy', ...e);
    }
    this.vm.events = [];
  }

  // -- the VM's sprite interface
  getDrawRect() { return [...this.s.rect]; }
  moveFrameRect(rect, nbs, cbs) { moveFrameRect(this.xb, rect, nbs, cbs); }
  moveFrameRectBall(rect, nbs, cbs, ball) { moveFrameRectBall(this.xb, rect, nbs, cbs, ball); }
  mapFromUBall() { return 0; }                          // ScriptSprite::MapFromUBall 0x0045D500: xor eax, eax
  pawInAir(mask) { return (this.vm.fd.flags(this.vm.nbs.frame) & mask) !== 0; }
  checkForFootstepCues() { if (this.run) checkForFootstepCues(this, this.run, (u) => u); }   // not a dog, no footprints (XSprite's)

  // ScriptSprite::DoLocationClipping 0x00460F20, not Chrz: the playpen shift only
  footstepCues(cue) { checkForFootstepCues(this.run, this, cue); }   // CheckForFootstepCues: sounds only

  locationClipping(rect) {                             // (with an Area for a host only: 0x00460F34)
    const v = this.s.vars;
    if (!this.hosted || (v.hostPet ?? null) !== null || (v.host_toy ?? null) !== null || v.in_case) return;
    const [L, T, R, B] = this.run.playpen;
    if (rect[2] < L) { const d = L - rect[2]; rect[0] += d; rect[2] += d; }
    if (rect[3] < T) { const d = T - rect[3]; rect[1] += d; rect[3] += d; }
    if (rect[0] > R) { const d = R - rect[0]; rect[0] += d; rect[2] += d; }
    if (rect[1] > B) { const d = B - rect[1]; rect[1] += d; rect[3] += d; }
  }
  setDrawRect(rect) { setDrawRect(this.run, this.s, rect, this.hosted); }   // AlpoSprite::SetDrawRect (vslot 0x2C)

  // ScriptSprite::Draw 0x0045C730 into the stage port ({W, H, img} top-down)
  draw(port) {
    const p = stagePort(this);
    p.load(port.img);
    const r = this.s.rect, nbs = this.vm.nbs;
    this.drawer.drawInto(p, nbs, [r[0], r[1]], eyesState(this.vm), nbs.tick, null);
    p.store(port.img);
  }
}

// The scene dict's ballz drawing (PetSprite-like: unclipped, drawn whole); toyDir: the DLL's resources
export function attach(run, t, prefix, toyDir = null) {
  const body = new ToyBallz(run, t, prefix, toyDir);
  t.ballz = body;
  t.xsAlways = true;                                   // XSprite +0x138 (LoadScripts)
  t.petDraw = (port) => body.draw(port);
  return body;
}
