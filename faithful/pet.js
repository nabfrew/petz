// One drawable pet: LNZ -> pose -> pixels.  JS Environment-agnostic: give it an asset reader `io = {fetchBuf(path), manifest, palette, exeTables}`
// where paths are relative to assets/ (the browser uses assets.js, the tests node:fs).

import { MsvcRand } from './petmath.js';
import { loadCache, loadCacheSync, Linez, Resolver, lnzText, atoi, KEY_BALLS, MEM_LNZ } from './lnz.js';
import { XBallz, ballState, HEAD_AREAS } from './pose.js';
import { ballTexture } from './paint.js';
import { clothesHooks } from './clotheshooks.js';
import { BREED_INIT } from './breedinit.js';
import {
  loadGamePalette, buildITable, buildTranslateTable, CircleTables, BallzDrawState, loadScene, render, Port,
  GameTexture, loadTextureBmp, newPaintMem,
} from './render.js';

// [Species] -> ballz library (module dir, BHD/BDT prefix)
export const LIBRARY = { 1: ['Catz_4_Rez', 'CAT'], 2: ['Dogz_4_Rez', 'DOG'] };

// XMemory::XFindNamedResource 0x00417010's module order after the XMemory's own library list (the
// pet's: LnzInfo 0x005432E0, its breed DLL(s) then the current area's): the exe, then the Rez DLLs
// in load order.
export const REZ_ORDER = ['Petz_4', 'Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez'];

const otherModules = new WeakMap();                  // manifest -> its modules not in REZ_ORDER, sorted
function restOf(manifest) {
  let rest = otherModules.get(manifest);
  if (!rest) {
    rest = [...new Set(Object.keys(manifest).map((k) => k.split('/')[0]))].sort().filter((m) => !REZ_ORDER.includes(m));
    otherModules.set(manifest, rest);
  }
  return rest;
}

// render_ballz.find_texture_file: '\art\textures\hair10.bmp' -> <module>/BMP/HAIR10.bmp: the pet's own
// module dirs first (Catz/Bunny), then REZ_ORDER.  No BMP name is in more than one of those modules.
// PORT: the current area's DLL (the library list's tail) is not searched; a name no module has falls
// back to the other top-level modules (sorted).
export function findTextureFile(name, manifest, ownDirs = []) {
  const b = name.replace(/\//g, '\\').split('\\').pop();
  const dot = b.lastIndexOf('.');
  const base = (dot >= 0 ? b.slice(0, dot) : b).toUpperCase();
  const mods = [...ownDirs, ...REZ_ORDER, ...restOf(manifest)];
  for (const mod of mods) {
    const files = manifest[`${mod}/BMP`];
    if (!files) continue;
    const hit = files.find((f) => f === `${base}.bmp`) || files.find((f) => f.toUpperCase() === `${base}.BMP`);
    if (hit) return `${mod}/BMP/${hit}`;
  }
  throw new Error(`texture not found: ${name}`);
}

// XMemory::XFindNamedResource 0x00417010 for a ballz header: '\\PtzFiles\\cat\\bn\\BN.bhd' -> [module,
// file] of resource BN of type BHD in ownDirs then REZ_ORDER, or null
export function findResource(type, name, manifest, ownDirs = []) {
  const b = name.replace(/\//g, '\\').split('\\').pop();
  const dot = b.lastIndexOf('.');
  const base = (dot >= 0 ? b.slice(0, dot) : b).toUpperCase();
  for (const mod of [...ownDirs, ...REZ_ORDER]) {
    const hit = (manifest[`${mod}/${type}`] || []).find((f) => f.slice(0, f.lastIndexOf('.')).toUpperCase() === base);
    if (hit) return [mod, hit];
  }
  return null;
}

// res/Catz/Bunny/LNZ/BN.lnz -> 'Catz/Bunny' (null outside a breed module)
export function lnzBreedKey(lnzPath) {
  const parts = lnzPath.replace(/\\/g, '/').split('/');
  const i = parts.lastIndexOf('LNZ');
  return i >= 2 ? `${parts[i - 2]}/${parts[i - 1]}` : null;
}

// vslots 0x14 GetIsCatz / 0x18 GetIsDogz: the species' (LNZ
// 1 cat, 2 dog) unless the breed DLL overrides them (Bunny, Pig: both false)
export function breedIsCatzDogz(breed, species) {
  const e = (breed && BREED_INIT[breed]) || {};
  return [e.isCatz ?? species === 1, e.isDogz ?? species === 2];
}

// Shared per-process statics: palette, ITable, translate table.
export function makeColorTables(bmpPalette) {
  const pal = loadGamePalette(bmpPalette);
  const itable = buildITable(pal);
  return { pal, itable, translate: buildTranslateTable(pal, itable) };
}

// What XBallz::DrawEyeball 0x0042F2D0 reads of a ScriptSprite's next BallState
export function eyesState(vm) {
  const { lids, lid_tilt: t = [0, 0], eye_target: look = [0, 0] } = vm.nbs;
  return { lid0: lids[0], lid1: lids[1], lidoff1: t[0], lidoff0: t[1], look, look_mode: vm.lookMode };
}

export class PetDrawer {
  // Use PetDrawer.create(); the constructor only stores.
  constructor() {
    this.adult = this.child = null;                    // LnzInfo +0x1E274 / +0x3C4E8 (create)
    this.savedColors = null;                           // PetzInfo+0x9C0 (paint.js)
  }

  // textureDirs: module dirs searched for textures after the pet's own (a travel scene's host: the breed's)
  // breed: the breed DLL's key ('Catz/Bunny'; default: the LNZ's module) whose InitPet may chain an
  // extension ballz library (breedinit.js breedFrames)
  // child: the LNZ of the pet as a kitten / puppy (null: the LNZ's own [Little one])
  static async create(io, lnzPath, { seed = 1, variation = null, randSeed = 1, colors = null, textureDirs = [], breed = null,
    child = null } = {}) {
    // everything a build needs, whatever the seed: the LNZ texts (its chain and the child's: the same files for
    // every seed), the ballz headers, every texture and clothing item the texts name
    const resolver = Resolver.of(io.manifest), texts = new Map();
    const readText = async (p) => {
      const mem = MEM_LNZ.get(p.slice(p.lastIndexOf('/') + 1).toUpperCase());     // (genetics.js newbornLnz)
      const t = mem !== undefined ? mem.replace(/\r/g, '') : lnzText(await io.fetchBuf(p));
      texts.set(p, t);
      return t;
    };
    const cache = await loadCache(lnzPath, seed, variation, resolver, readText);
    const adultTexts = [...texts.values()];
    const species = atoi(cache.firstLine('[Species]') ?? '0');
    if (!LIBRARY[species]) throw new Error(`${lnzPath}: species ${species} has no ballz library here`);
    // InitPetSprite 0x0054D0B0: InitScriptSprite("\\PtzFiles\\Cat\\", Linez, "CAT") -> XBallz::InitBallz
    const [mod, prefix] = LIBRARY[species];
    const bhd = await io.fetchBuf(`${mod}/BHD/${prefix}.bhd`);
    const littleOne = cache.firstLine('[Little one]');
    const kid = child ?? (littleOne ? resolver.find(littleOne, lnzPath)[0] : null);
    if (kid) await loadCache(kid, seed, variation, resolver, readText);
    breed = breed ?? lnzBreedKey(lnzPath);
    // the breed DLL's InitPet: XBallzDataBase::LoadBreedFrames 0x00428B80 (Bunny: BN, frames 16040..16627)
    const frames = breed && BREED_INIT[breed] ? BREED_INIT[breed].breedFrames : null;
    let extra = null;
    if (frames) {
      const hit = findResource('BHD', frames, io.manifest, [breed]);
      if (!hit) throw new Error(`${frames}: not found (error 4)`);
      const [bmod, bfile] = hit;
      extra = { dir: bmod, prefix: frames.replace(/\//g, '\\').split('\\').pop().replace(/\.[^.]*$/, ''),
        bhd: await io.fetchBuf(`${bmod}/BHD/${bfile}`) };
    }
    const own = [lnzPath.split('/').slice(0, -2).join('/'), ...textureDirs];      // e.g. Catz/Bunny
    // a mixed pet's own Linez (genetics.js newbornLnz): LnzInfo's library list 0x005432E0 is the breed DLLs of
    // its ancestors. All breeds are searched instead: no BMP name is in two of them
    if (MEM_LNZ.has(lnzPath.slice(lnzPath.lastIndexOf('/') + 1).toUpperCase())) {
      own.push(...Object.keys(io.manifest).filter((k) => /^(Catz|Dogz)\/[^/]+\/BMP$/.test(k)).map((k) => k.slice(0, -4)).sort());
    }
    const bmps = new Map();
    for (const t of adultTexts) {
      for (const [name] of t.matchAll(/[^\s",;]+\.bmp/gi)) {
        let file;
        try { file = findTextureFile(name, io.manifest, own); } catch { continue; }   // PORT: left out
        if (!bmps.has(file)) bmps.set(file, await io.fetchBuf(file));
      }
    }
    const clothes = new Set(adultTexts.flatMap((t) => [...t.matchAll(/"([^"\n]+\.clo)"/gi)].map((m) => m[1])));
    return PetDrawer.build({ io, lnzPath, breed, variation, randSeed, resolver, texts, species, bhd, kid, extra, own, bmps, clothes,
      ct: colors || makeColorTables(io.palette) }, seed);
  }

  // The drawer of the same pet from another LNZ seed: its coat and clothes (NewPet.coatSeed)
  withSeed(seed) { return seed === this.seed ? this : PetDrawer.build(this.parts, seed); }

  static build(parts, seed) {
    const { io, lnzPath, breed, variation, randSeed, resolver, texts, species, bhd, kid, extra, own, bmps, ct } = parts;
    const pd = new PetDrawer();
    pd.parts = parts;
    pd.seed = seed;
    pd.io = io;
    pd.lnzPath = lnzPath;
    pd.breed = breed;
    const warnings = [];
    pd.warnings = warnings;
    const text = (p) => { if (!texts.has(p)) throw new Error(`${p}: not loaded`); return texts.get(p); };
    const cache = loadCacheSync(lnzPath, seed, variation, resolver, text, (m) => warnings.push(m));
    cache.clothesNamed = parts.clothes;              // every variant's items (clothes.js preloadLnzKits)
    const [mod, prefix] = LIBRARY[species];
    pd.library = [mod, prefix];
    const nb = new DataView(bhd).getInt16(6, true);
    const L = new Linez(cache, nb, (m) => warnings.push(m)).load();
    pd.L = L;
    pd.xb = new XBallz(bhd, (g) => io.fetchBuf(`${mod}/BDT/${prefix}${g}.bdt`), L);
    pd.xb.libs[0].dir = mod; pd.xb.libs[0].prefix = prefix;
    if (extra) {
      pd.xb.loadBreedFrames(extra.bhd, (g) => io.fetchBuf(`${extra.dir}/BDT/${extra.prefix}${g}.bdt`), { dir: extra.dir, prefix: extra.prefix });
    }
    pd.pal = ct.pal; pd.itable = ct.itable; pd.translate = ct.translate;
    pd.rng = new MsvcRand(randSeed);
    pd.tables = new CircleTables(pd.rng);            // 58695 rand() calls
    pd.dstate = new BallzDrawState(512);
    const remap = [io.exeTables.remapA, io.exeTables.remapB];
    const textures = [];
    for (const t of L.textureList) {
      let file;
      try { file = findTextureFile(t.file, io.manifest, own); } catch { textures.push(null); continue; }   // PORT: left out
      if (!bmps.has(file)) throw new Error(`${file}: not loaded`);
      textures.push(new GameTexture(loadTextureBmp(bmps.get(file), pd.pal, pd.itable), t.flag, t.p1, t.p2, remap));
    }
    pd.textures = textures;                          // parallel to L.textureList (clothes.js appends)
    // LnzInfo::Load 0x00543B30: the adult Linez (L as loaded; L is the
    // working one) and the child's (GetKittenLnzFileName 0x00448A20, the same seed). PORT: not found: the adult
    pd.adult = new Linez(L.c, nb, L.warn).copy(L);
    pd.child = pd.adult;
    pd.adultTextures = [...textures];
    if (kid) pd.child = new Linez(loadCacheSync(kid, seed, variation, resolver, text), nb).load();
    pd.scene = loadScene(pd._staticScene(), textures);
    return pd;
  }

  // PORT: the render scene from the Linez again
  rebuildScene() { this.scene = loadScene(this._staticScene(), this.textures); }

  // Linez::Average of the working Linez (w percent child)
  average(w) {
    this.L.average(this.adult, this.child, w);
    this.textures = [...this.adultTextures];
  }

  // XBallz::ReloadLinezFile 0x00429BF0
  reloadLinezFile() {
    this.xb.reloadLinezFile();
    this.rebuildScene();
    if (this.L.clothing) clothesHooks.putOnAll(this.L.clothing, this, true);
  }

  // Every BDT of the pet's ballz libraries: [[global group, path under assets], ...] (the callers
  // preload them for FrameData's synchronous getBdt(g))
  bdtPaths() {
    const out = [];
    for (const lib of this.xb.libs) {
      for (let g = 0; g < lib.bhd.numGroups; g++) out.push([lib.g0 + g, `${lib.dir}/BDT/${lib.prefix}${g}.bdt`]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  // Linez -> render scene (field map)
  _staticScene() {
    const L = this.L, xb = this.xb;
    const nball = xb.nb + xb.nadd;
    const balls = [];
    const rc = xb.recolored ?? null;                 // XBallz +0x78E9 (paint.js: painted)
    for (let b = 0; b < nball; b++) {
      const painted = !!(rc !== null && rc[b]);
      balls.push({ x: 0, y: 0, z: 0, r: 0, color: L.color[b], outline: L.outlineColor[b], fuzz: L.fuzz[b],
        type: L.outlineType[b], texture: ballTexture(L, xb, b), extra_fuzz: 0,
        recoloured: painted, area: L.bodyArea[b], omit: !!L.omit[b],
        active: false, rot: [0, 0, 0], tex_rotate: L.textureRotate[b] ? 1 : 0, head: false });
    }
    // FixupLines skips freed specs (start < 0: clothes.js)
    const lines = L.lineSpecs.filter((s) => s.start >= 0).map((s) => ({ start: s.start, end: s.end, fuzz: s.fuzz, color: s.color, left: s.leftColor,
      right: s.rightColor, thick1: s.startThick, thick2: s.endThick, outline: s.field20, after: s.field24 ? 1 : 0 }));
    // start == end whiskers draw nothing and take no rand() (XDrawWhiskerLine returns first)
    const whiskers = L.whiskers.filter(([s, e]) => s !== e).map(([s, e, col]) => ({ start: s, end: e, color: col }));
    const paint = [];
    for (let b = 0; b < nball; b++) {
      for (const p of L.paintBallz[b]) {
        paint.push({ ball: b, pct: p.diameter, dir: p.dir, color: p.color, outline: p.outlineColor, fuzz: p.fuzz,
          type: p.outline, group: p.group, texture: p.texture, front: p.flag44 ? 1 : 0,
          // the texture scroll lives in the PaintBallInfo (+0x3C / +0x40, 0 from Parse 0x0044EDC1): it
          // outlasts a new scene, and goes with the record's copies
          scroll: p.scroll ??= [0, 0],
          mem: p.mem ??= newPaintMem() });                // ... and so do its last diameter and rect (+0x1C, +0x6C)
      }
    }
    return {
      colors_fixed: true,
      options: { z_shade_slope: L.zShadeSlope, circle_render_mode: L.circleRenderMode, line_render_mode: L.lineRenderMode,
        draw_linez_before_ballz: L.drawLinezBeforeBallz, default_linez_thickness: L.defaultLinezThickness,
        very_fast_render: false, chain_on: !!(L.hasJaw && L.hasChin) },
      key_balls: KEY_BALLS.map((k) => L.keyBalls[k]),
      eyes: [L.eyes.rightEye, L.eyes.leftEye],
      irises: [L.eyes.rightIris, L.eyes.leftIris],
      eyelid_color: L.eyelidColor[0],
      group_color: [...(xb.groupColor ?? new Array(15).fill(-1))],   // XBallz +0x7AEC
      balls, lines, whiskers, paint,
    };
  }

  defaultState(frame, kw = {}) {
    return ballState(Object.assign({ frame, pet_scale: this.L.defaultScales[0], ball_scale: this.L.defaultScales[1] }, kw));
  }

  // Pose BallState st and render into a fresh port -> {img (top-down W*H), width, height, info}.
  async draw(st, rstate = {}, { size = null, margin = 8, background = 246, tick = 0 } = {}) {
    await this.xb.prepare(st);
    const fx0 = this.xb.getCartesian(st);
    if (!size) size = [fx0.bbox[3] - fx0.bbox[0] + 2 * margin, fx0.bbox[4] - fx0.bbox[1] + 2 * margin];
    const port = new Port(size[0], size[1], background);
    const { fx, ox, oy } = this.drawInto(port, st, [margin, margin], rstate, tick);
    return { img: port.image(), width: size[0], height: size[1],
      info: { bbox: fx.bbox, origin: [ox, oy], after_tilt: st.after_tilt } };
  }

  // XBallz::DisplayBallzFrame 0x0042E810 into an existing port with the sprite rect's left/top at
  // origin (ScriptSprite::Draw 0x0045C730 passes the draw rect +0x140).  The frame's BDT group must
  // already be loaded.  stacked: the BallState +0xE4 sprites (hold.js stackedHook).  -> {fx, ox, oy}
  drawInto(port, st, origin, rstate = {}, tick = 0, stacked = null, clip = null) {
    const xb = this.xb;
    const [fx] = xb.display(st, origin);              // GetCartesianCoordinates + ZOrder
    const ox = origin[0] - fx.bbox[0], oy = origin[1] - fx.bbox[1];
    const sc = this.scene, total = fx.total;
    sc.balls.forEach((b, i) => {
      if (i < total) {
        const rec = fx.balls[i];
        b.x = rec[0] + ox; b.y = rec[1] + oy; b.z = rec[2];
        b.r = fx.radii[i];
        b.rot = [rec[3], rec[4], rec[5]];
        b.active = i < xb.nb || xb.addActive[i - xb.nb] > 0;
      } else {
        b.x = 0x5000; b.y = 0x5000; b.z = 0; b.r = 0; b.rot = [0, 0, 0]; b.active = false;
      }
      b.head = b.active && HEAD_AREAS.has(xb.area(i));
    });
    const ef = this.L.extraFuzz;                      // Linez+0x1DA70 (petting, spraying)
    if (ef) sc.balls.forEach((b, i) => { b.extra_fuzz = i < ef.length ? ef[i] : 0; });
    sc.balls.forEach((b, i) => { b.omit = !!this.L.omit[i]; });   // Linez+0x35CC (ShowOrHideBall)
    sc.state = { rot: [st.rot, st.tilt, st.roll, st.after_tilt], head: [...st.head], lid0: rstate.lid0 || 0,
      lid1: rstate.lid1 || 0, lidoff0: rstate.lidoff0 || 0, lidoff1: rstate.lidoff1 || 0,
      look: [...(rstate.look || [0, 0])], look_mode: rstate.look_mode || 0, eye_grow: st.eye_grow };
    sc.tick = tick;
    sc.stacked = stacked;
    sc.clip = clip;                                  // the BallState +0xE8 clip (render.js render)
    sc.order = xb.order.slice(0, total);
    sc.zshade = [...xb.shade];
    port.translate = this.translate;
    if (!port.off) port.initCircleLookup(this.tables);
    render(sc, port, this.rng, this.dstate);
    return { fx, ox, oy };
  }
}

// ------------------------------------------------------------------------------------------------
// Linez extra fuzz
const EXTRA_FUZZ_SKIP_AREAS = [0x13, 0x14];           // [Extra Balls], [Extra Head Balls]

// Linez+0x1DA70 int[512] (zero-filled by the Linez ctor): L.extraFuzz, made on first use
export function extraFuzzOf(L) {
  if (!L.extraFuzz) L.extraFuzz = new Array(512).fill(0);
  return L.extraFuzz;
}

// Linez::SetExtraFuzz(ball, n) 0x00448AD0: body area 0x13 / 0x14 or a Flat item's ball -> nothing
export function setExtraFuzz(L, ball, n) {
  if (EXTRA_FUZZ_SKIP_AREAS.includes(L.bodyArea[ball])) return;
  const cl = L.clothing;
  if (cl && cl.flags[ball]) return;
  extraFuzzOf(L)[ball] = n;
}

// Linez::ClearExtraFuzz 0x00448B10: +0x1DA70[0 .. numBallz + numAddBallz (+0xC) - 1] = 0
export function clearExtraFuzz(L) {
  const ef = L.extraFuzz;
  if (!ef) return;
  const n = Math.min(L.numBallz + L.numAddBallz, ef.length);
  for (let i = 0; i < n; i++) ef[i] = 0;
}

// XBallz::ShowOrHideBall(ball, show) 0x0042C730 on a scene sprite's ballz: its Linez +0x35CC[ball]
// = !show (a pet's or a ToySprite3D's; a sprite without ballz: nothing)
export function showOrHideBall(sp, ball, show) {
  if (sp === null || typeof sp !== 'object') return;
  const L = (sp.pet ?? sp.ballz ?? null)?.drawer?.L ?? null;
  if (L !== null) L.omit[ball] = !show;
}

// The brain's pet's Linez (its drawer's L); null without one
export function linezOf(brain) {
  const d = brain?.pet?.drawer;
  return d ? (d.L ?? null) : null;
}
