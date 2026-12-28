// The Petz Player for today's browsers: a ".ply" (publisher.js readPly) played by the port's own engine.  It
// stands for the browser plug-in npPetz.dll (disc/*/PetzPlayer), a Petz 3 engine that current browsers cannot load.
// What it takes from the plug-in (Area_Plugin): the pet is in the area from the start, no carrying case, the
// wallpaper of the .ply, a Milk Bottle and for a dog the Rubber Star Ball, for a cat the Yarn Ball, each at a random
// place in the picture (placeToys).  PORT, all else is this game's Playpen: the engine, breeds and toys of Petz 4; the area is as
// large as the picture on the page (the plug-in's is 1024 x 768 behind a smaller window); it starts by itself
// (the plug-in shows a still picture until it is clicked when there are several); nothing is saved.
// the page's and the archive's format

import { Oberon } from './oberon.js';
import { Registry, Downloads, installedProduct } from './shell.js';
import { PetSprite } from './petsprite.js';
import { PetDrawer, makeColorTables } from './pet.js';
import { loadGamePalette, buildITable } from './render.js';
import { loadScpFor } from './scriptvm.js';
import { brainTables } from './petbrain.js';
import { breedLnz } from './adoption.js';
import { storedMixedKits } from './born.js';
import { kitLnz } from './genetics.js';
import { preloadLnzKits } from './clothes.js';
import { readPet, writePet, seal } from './petfile.js';
import { breedOf } from './petmodule.js';
import { PlaypenArea, setDesktop } from './exeareas.js';
import { wallpaperTile, tileWindow } from './shellmenu.js';
import { loadOne } from './caseshelf.js';
import { W, H } from './scene.js';
import { SoundPlayer, audible, resolve } from './xsound.js';
import { isInGame, toyBase } from './scene.js';
import { MouseInput } from './mouseinput.js';
import { CursorImages } from './cursorimage.js';
import { xcursor } from './cursorsprite.js';
import { setPainter, canvasPainter } from './textdraw.js';
import { setDrawPoint } from './scenebeh/_engine.js';
import { readPly } from './publisher.js';

// made at 20, 40, 60 (0x100DEEC0) and placed when the pet has come
const TOYS = [['Milk Bottle', 20, null], ['Rubber Star Ball', 40, 1], ['Yarn Ball', 60, 0]];   // for: any, a dog, a cat
const FRAME_MS = 30;                                     // the game's timer

// 0x100DF9A0: where a toy's middle goes in the page's window `area`, so that all of it is seen; two draws, x first;
// (0, 0) without a draw if the window is too small.  Rectangles [l, t, r, b]; rand() -> 0..0x7FFF
export function toyPlace(area, toy, rand) {
  const w = toy[2] - toy[0], h = toy[3] - toy[1];
  const l = area[0] + w, t = area[1] + h, r = area[2] - w, b = area[3] - h;
  if (l >= r || t >= b) return [0, 0];
  const x = rand() >> 2, y = rand() >> 2;
  return [x % (r - l) + w, y % (b - t) + h];
}

// Area_Plugin 0x100DFA80, when the pet has come (0x100DFBD0): the toys in the order of TOYS.  The ball that is not for
// this pet goes back into the case ("Crib") and is placed all the same: it draws too
export function placeToys(area, toys, rand) { return toys.map((t) => toyPlace(area, t, rand)); }

class PlayerArea extends PlaypenArea {
  constructor(size, wallpaper) { super(); this.size = size; this.wallpaper = wallpaper; }
  get movesCase() { return false; }
  get menu() { return false; }
  get banner() { return false; }
  windowSize() { return this.size; }
  async preload(io, run) { for (const [name] of TOYS) await run.loadToy(io, name); }

  loadBackground(run) {
    const ob = run.session;
    run.bg = tileWindow(wallpaperTile(this.wallpaper.slice().buffer, ob.pal, ob.itable), W, H);
    ob.loadTilePort(run);
  }
}

// the pet as the player takes it: without its unborn and its newborn (STRING 63: "published without its newborn")
export function playerPet(bytes) {
  const pet = readPet(bytes);
  if (pet.petzinfo === null) throw new Error('a Petz II pet');
  if (pet.petzinfo.pregnancy === null && pet.petzinfo.dependent_pet === null) return pet;
  pet.petzinfo.pregnancy = pet.petzinfo.dependent_pet = null;
  pet.thumbs = pet.thumbs.slice(0, 1);
  return readPet(writePet(seal(pet)));
}

// the .ply's pet -> {name, bytes, wall}.  PORT: the last one and the wallpaper after it: a .ply made after a preview
// begins with the pets of before (OB-626), and the plug-in shows the first
export function plyPet(ply) {
  const files = readPly(ply), k = files.findLastIndex(([n]) => /\.pet$/i.test(n));
  if (k < 0) throw new Error('no pet in the .ply');
  const wall = files.slice(k).find(([n]) => n === 'wallpaper')?.[1] ?? null;
  return { name: files[k][0], bytes: files[k][1], wall: wall !== null && wall.length > 4 ? wall : null };
}

// io: {fetchBuf(path) -> ArrayBuffer, fetchJson, manifest, palette, exeTables, importToy?}; ply: the file's bytes
export async function createPlayer(io, ply, [w, h], { uptime = 17 * Math.floor(Math.random() * 0x7FFF), painter = null } = {}) {
  if (painter) setPainter(painter);
  const { name, bytes, wall } = plyPet(ply);
  const pet = playerPet(bytes), li = pet.loadinfo;
  const store = new Map([[name, writePet(pet)]]);
  const wallpaper = wall ?? new Uint8Array(await io.fetchBuf('Petz_4/BITMAP/508.bmp'));
  const pal = loadGamePalette(io.palette), itable = buildITable(pal), colors = makeColorTables(io.palette);
  const { petz } = await Downloads.load(io, installedProduct(io.manifest));
  const breed = breedOf(petz, li);
  if (!breed) throw new Error(`no breed for ${name}`);
  const petKit = async (kit) => {
    const [lnz, child] = kitLnz(kit), pd = await PetDrawer.create(io, lnz, { seed: 0, randSeed: 1, colors, child });
    await preloadLnzKits(io, pd.adult);
    const groups = new Map();
    for (const [g, p] of pd.bdtPaths()) groups.set(g, await io.fetchBuf(p));
    return { pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(io, lnz, pd.xb.species), tables: await brainTables(io, lnz) };
  };
  const kits = new Map();
  for (const k of new Set([breedLnz(io.manifest, breed.module), ...storedMixedKits(store, io.manifest, petz)])) kits.set(k, await petKit(k));
  const reg = new Registry(null, null);
  reg.set("Oberon's Area", 'Playpen');
  const area = new PlayerArea([w, h], wallpaper);
  const ob = await Oberon.create(io, { uptime, registry: reg, product: installedProduct(io.manifest), pal, itable, store, PetSprite, only: ['Playpen'],
    // PORT: the time the pet was last out: it is met as it was published, whenever the page is opened
    now: pet.petzinfo.pod.time_44 > 0 ? pet.petzinfo.pod.time_44 + 60 : Math.floor(Date.now() / 1000),
    kitFor: (k) => { const kit = kits.get(k); if (!kit) throw new Error(`no kit for ${k}`); return kit; },
    exeAreas: { Playpen: function Playpen() { return area; } } });
  setDesktop(ob, w, h);
  const run = ob.run, dog = li.load_type === 1;
  const toys = TOYS.map(([toy, at, kind]) => {
    const rect = [at, at, at + 40, at + 40];                // (both balls' size)
    if (!isInGame(io.manifest, toy)) return { rect };        // PORT: the bottle came with Catz 4 only
    if (kind !== null && dog !== !!kind) return { rect };    // PORT: the other ball is not made, only its size is known
    const t = loadOne(run, { toy, name: toy, index: 0, sid: ob.newSessionId(1000), rect, adj: [] });
    run.moveToArea(t);
    return t;
  });
  const e = ob.adopted[0];
  if (!e) throw new Error(`${name} cannot be read`);
  // PetSprite::InitPetSprite's branch without a door (the screen saver's, 0x0054DF2C), but from the middle of the area
  const b = ob.makeAdoptedPet(run, e);
  ob.shl.f2B = 1;
  b.start(null, true);
  ob.shl.f2B = 0;
  b.setDrawPoint(w >> 1, Math.floor(h * 0.7));
  // PORT: only this once; the plug-in has also placed them in the whole screen before a pet was there (0x100DF068)
  placeToys(run.playpen, toys.map((t) => t.rect), () => run.rng.rand()).forEach(([x, y], k) => {
    if (toys[k].id) setDrawPoint(toys[k], x, y);
  });
  ob.checkForPetToComeOut = () => { ob.shl.f360 = run.tick; return null; };   // nobody else comes
  return { ob, pet: b, dog, io };
}

// one timer message; nothing the game asks in a box can be answered here
export function stepPlayer({ ob }) {
  while (ob.ui) ob.answer(null);
  return ob.timerFrame();
}

// every sound the player can need, asked for once: what publishweb.js puts into the archive
export async function loadSounds({ ob, io }) {
  const p = new SoundPlayer({ ...io, toyBase: (n) => toyBase(io, n) }, null);
  const run = ob.run, keys = ['Petz_4_Rez/SOUNDS_GLOBAL', 'Petz_4_Rez/SOUNDS_CURSOR', ...ob.allPets().map((b) => b.pet.s.sounds)];
  for (const [toy] of TOYS) if (isInGame(io.manifest, toy)) keys.push(await p.toyBank(toy));
  const paths = new Set();
  for (const key of keys) {
    const b = key && await p.bank(key);
    for (const n of b?.names ?? []) paths.add(resolve(n, b.module, p.names));
  }
  paths.delete(null);
  await Promise.all([...paths].map((f) => io.fetchBuf(f)));
  return run;
}

// The player on a page: `canvas` of w x h -> stop().  PORT: the sound starts with the first click (browsers ask for that)
export async function playOn(canvas, io, ply) {
  const { width: w, height: h } = canvas;
  const p = await createPlayer(io, ply, [w, h], { painter: canvasPainter() }), { ob } = p;
  const pointers = new CursorImages(await io.fetchJson('cursors.json'));
  const sound = new SoundPlayer({ ...io, toyBase: (n) => toyBase(io, n) }, null);
  const g = canvas.getContext('2d'), image = g.createImageData(w, h), px = new Uint32Array(image.data.buffer);
  const rgba = new Uint32Array(ob.pal.map((c) => new Uint32Array(Uint8Array.of(c[0], c[1], c[2], 255).buffer)[0]));
  const show = () => {
    const x = ob.xstage, img = x.f10 ? ob.run.bg : x.screen;
    for (let i = 0; i < px.length; i++) px[i] = rgba[img[i]];
    g.putImageData(image, 0, 0);
    pointers.show(canvas, xcursor(ob.run).classCursor);
  };
  const port = (ev) => {
    const r = canvas.getBoundingClientRect();
    return [Math.floor((ev.clientX - r.left - canvas.clientLeft) * w / canvas.clientWidth),
      Math.floor((ev.clientY - r.top - canvas.clientTop) * h / canvas.clientHeight)];
  };
  const mouse = new MouseInput({ run: () => ob.run, port, inside: (ev) => ev.target === canvas || canvas.hasPointerCapture(ev.pointerId) });
  const on = (ev) => {
    if (ev.type === 'pointerdown' && ev.target === canvas) {
      canvas.setPointerCapture(ev.pointerId);
      sound.ctx ??= globalThis.AudioContext ? new AudioContext() : null;
      if (sound.ctx?.state === 'suspended') sound.ctx.resume();
    }
    mouse.event(ev);
  };
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
  for (const t of types) addEventListener(t, on);
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.style.touchAction = 'none';
  let logged = ob.events.length, last = performance.now(), dead = false;
  const stop = () => { dead = true; clearInterval(timer); for (const t of types) removeEventListener(t, on); sound.stop(() => true); sound.ctx?.close(); };
  const timer = setInterval(() => {
    const now = performance.now();
    if (document.hidden) { last = now; sound.ctx?.suspend(); return; }
    if (sound.ctx?.state === 'suspended') sound.ctx.resume();
    try {
      let n = Math.min(3, Math.floor((now - last) / FRAME_MS));   // (a slow page: at most three frames at once)
      last = n === 3 ? now : last + n * FRAME_MS;
      if (!n) return;
      while (n--) stepPlayer(p);
      sound.handle(ob.run, audible(ob.shl, ob.events.slice(logged)));
      ob.events.length = logged = 0;
      show();
    } catch (err) { stop(); console.error(err); }
  }, 10);
  show();
  return () => { if (!dead) stop(); };
}
