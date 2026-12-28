// The JS side of tools/emu_petsession.py (petsession): a case's session with its pets played on faithful/oberon.js.
// Per tick: what changed of the state since the last one, as {key: value}, and the events, in the same words.
// Run by tools/emu_js.mjs (kind 'petSession').
import { readFileSync } from 'node:fs';
import { SceneRun } from '../faithful/sceneanim.js';
import { Oberon, preloadStoredClothes } from '../faithful/oberon.js';
import { Registry } from '../faithful/shell.js';
import { PetSprite } from '../faithful/petsprite.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { brainTables } from '../faithful/petbrain.js';
import { preloadLnzKits } from '../faithful/clothes.js';
import { MEM_LNZ } from '../faithful/lnz.js';
import { kitLnz } from '../faithful/genetics.js';
import { NewPet } from '../faithful/petinit.js';
import { mate } from '../faithful/breeding.js';
import { returnPet } from '../faithful/petmodule.js';
import { EMPTY_STAND_IN } from '../faithful/petfudge.js';
import { buildITable, loadGamePalette } from '../faithful/render.js';
import { resizePlaypen } from '../faithful/exeareas.js';
import { GoalToken, EMPTY_SPRITE } from '../faithful/goalmanager.js';
import { words } from './emu_session.mjs';
import { petStates } from './emu_pet.mjs';
import * as Arabia from '../faithful/scenebeh/Arabia.js';
import * as WildWest from '../faithful/scenebeh/Wild_West.js';
import * as SouthSeas from '../faithful/scenebeh/South_Seas_Island.js';

const AGE_WRAP = 0x127500;                               // tools/petsensors.py
const ROOT = new URL('../data/', import.meta.url);
const read = (p) => { const b = readFileSync(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const io = { fetchBuf: async (p) => read(p), fetchJson: async (p) => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8')) };
const unborn = (n) => (typeof n === 'string' && n.startsWith('toy:') ? 'new' : n);   // tools/emu_pet.py unborn

let side = null;                                         // { toys, log, pets, pushes, rng } of the session being played
let patched = false;
function patch() {                                       // what emu_petsession.py's Port.start wraps
  if (patched) return;
  patched = true;
  const P = SceneRun.prototype, O = Oberon.prototype, init = P.initToy, finish = NewPet.prototype.finish;
  P.initToy = function (t, first = true) { side.toys.push(t); return init.call(this, t, first); };
  for (const C of [P, O]) {
    const real = C.event;
    C.event = function (p, what, ...a) { side.log.push([p, what, a]); return real.call(this, p, what, ...a); };
  }
  P.sound = function (p, ...a) { side.log.push([p, 'sound', a]); };
  NewPet.prototype.finish = function (b) {
    finish.call(this, b);
    side.pets.push(b);
    const push = b.pushEvent;
    b.pushEvent = function (e, s1, s2) { side.pushes.push([b, e, s1, s2]); return push.call(this, e, s1, s2); };
  };
  // no mice (tools/emu_session.mjs patch)
  const number = P.numberSprites;
  P.numberSprites = function () { if (!side.loading || !new Error().stack.includes('initMouseSprite')) number.call(this); };
  Object.defineProperty(O, 'mice', { get() { return []; }, set() { side.rng = this.rng.s; }, configurable: true });
}

async function kits(c) {
  const app = { ...io, manifest: await io.fetchJson('manifest.json'), palette: await io.fetchJson('palette.json'), exeTables: await io.fetchJson('exe_tables.json') };
  const colors = makeColorTables(app.palette), pool = new Map();
  for (const n of c.made) {
    const [lnz, child] = kitLnz(n);
    const pd = await PetDrawer.create(app, lnz, { seed: 1, randSeed: 1, colors, child });
    await preloadLnzKits(app, pd.adult);
    const groups = new Map([...pd.bdtPaths()].map(([g, p]) => [g, read(p)]));
    if (!pool.has(n)) pool.set(n, []);
    pool.get(n).push({ pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(app, lnz, pd.xb.species), tables: await brainTables(app, lnz) });
  }
  return pool;
}

export async function petSession(c) {
  if (c.odds) ({ Arabia, 'Wild West': WildWest, 'South Seas Island': SouthSeas })[c.area].ODDS.splice(0, 2, ...c.odds);
  patch();
  const pal = loadGamePalette(await io.fetchJson('palette.json')), itable = buildITable(pal);
  for (const [n, t] of Object.entries(c.mem_lnz)) MEM_LNZ.set(n.slice(n.lastIndexOf('/') + 1).toUpperCase(), t);
  const pool = await kits(c);
  const out = [], ops = [...c.ops];
  const folder = (f) => new Map(Object.entries(f).map(([n, b]) => [n, new Uint8Array(Buffer.from(b, 'base64'))]));
  let next = { seed: c.seed, now: c.now, registry: c.registry, store: folder(c.files), away: folder(c.runaway ?? {}), back: new Map(), births: 0, typed: '' };
  while (next) next = await session(c, next, pool, pal, itable, ops, out);
  return out;
}

// One session: `ops` is used up to a quit, `out` gets the frames -> what the next one starts from, or null
async function session(c, { seed, now: start, registry, store, away, back, births, typed }, pool, pal, itable, todo, out) {
  side = { toys: [], log: [], pets: [], pushes: [], rng: null, loading: true };
  await preloadStoredClothes(io, store);
  const ob = await Oberon.create(io, { seed, registry: new Registry(registry), product: c.product, stage: null, pal, itable, now: start, store, desktop: c.desktop ?? null,
    only: ['Family Room', 'Clothes Closet', 'Toy Closet', ...c.areas], kitFor: (n) => pool.get(n).shift(), PetSprite });
  side.loading = false;
  ob.rng.s = side.rng;
  for (const r of [ob.cribRun, ...ob.runs()]) {          // (Mouse put itself in its first area)
    for (const [k, b] of Object.entries(r.beh)) if (b.constructor.name === 'Mouse') { delete r.beh[k]; delete r.props[k]; r.area = r.area.filter((q) => q.id !== k); }
  }
  ob.shl.f385 = 0;
  ob.doPhotoDialog = () => {};
  ob.shl.f4D8 = ob.dlg.f34 = 0;
  ob.storeRunaway = away;
  ob.storeReturned = back;
  if (typed) ob.dlgPetName = typed;
  let ui = [], menuSeen = false;
  const shell = () => {                                  // tools/emu_petsession.py Port.shell
    for (;;) {
      ob.dispatchPosted();
      const q = ob.ui;
      if (q === null || q.kind === 'menu') {
        if (q !== null && !menuSeen && q.items[0] && 'icon' in q.items[0]) ui.push(['menu', ...q.items.map((i) => [i.id, i.text, Number(i.disabled), i.icon])]);
        menuSeen = q !== null;
        return;
      }
      if (q.kind === 'message') {
        ui.push(q.shutoff ? ['dialog', 0xB0] : ['message', q.caption, q.text]);
        ob.answer(null);
        continue;
      }
      ui.push(['dialog', q.id]);
      if (q.id === 180) {
        const names = [q.name, q.breed, q.name, q.name];
        ui.at(-1).push(c.runaway_text.replace(/%s/g, () => names.shift()));
      }
      if (q.id === 188 || q.id === 187) {
        births++;
        typed = births % 2 ? 'Ann' : `Kit${births}`;
        ob.answer([typed, 'Me']);
      } else ob.answer(true);
    }
  };
  ob.pending = ob.current;
  for (const r of [...ob.runs(), ob.cribRun]) r.clock = () => ob.wallClock();
  const petName = (x) => {
    if (x === EMPTY_STAND_IN) return null;
    for (const [i, b] of side.pets.entries()) {
      if (x === b.sprite || x === b || x === b.pet || x === b.sprite.id) return `pet${i}`;
      if (x === b.f4AE0 || x === b.f4AF0 || x === b.f4B00) return i ? `${x.name}.${i}` : x.name;
    }
    return undefined;
  };
  const w = words(ob, side, petName), petState = petStates(c, w.name), last = {};
  const hostOf = (b) => {
    if (ob.case.door.inside.includes(b)) return 'door';
    if (ob.crib.includes(b.sprite)) return 'Crib';
    const a = ob.areas.find((q) => q.run && q.run.area.includes(b.sprite));
    const h = b.sprite.vars?.hostPet ?? b.host;           // (the sprite's, when one carries it)
    return a ? a.name : h ? w.name(h) : null;
  };
  const frame = () => {
    const now = {}, s = w.state();
    for (const [k, v] of Object.entries(s)) {
      if (k === 'toys' || k === 'closets') for (const [n, q] of Object.entries(v)) now[`${k}.${n}`] = q;
      else now[k] = v;
    }
    const d = ob.case.door;
    now.door = { pets: d.inside.map(w.name), locked: Number(d.locked), hold: Number(d.hold), slots: ob.case.pickSlots.map(w.name), pick: ob.case.pick,
      shl: [ob.shl.f360, ob.shl.f364, ob.shl.f368, ...ob.shl.f348] };
    now.n_pets = side.pets.length;
    now.shell = [Number(ob.shl.f4D8), Number(ob.shl.f4DC), ob.dlg.f34];
    now.ui = ui;
    ui = [];
    now.adopted = ob.adopted.map((e) => [e.id, Buffer.from(e.loadinfo.name).toString('latin1').split('\0')[0]]);
    now.hart = [[...ob.hart.s.rect], ob.hart.countdown, ob.hart.state];
    const gone = {};
    for (const [i, b] of side.pets.entries()) {
      gone[`pet${i}`] = Boolean(b.freed);
      if (b.freed) continue;
      petState(b, `pet${i}`, now);
      now[`pet${i}.host`] = hostOf(b);
      now[`pet${i}.pi.f9BC`] = Number(now[`pet${i}.pi.f9BC`] !== 0);
    }
    now.gone = gone;
    const out = {};
    for (const [k, v] of Object.entries(now)) {
      const t = JSON.stringify(v ?? null);
      if (last[k] !== t) { last[k] = t; out[k] = v ?? null; }
    }
    return [JSON.parse(JSON.stringify(out)), events()];
  };
  const events = () => {                                 // tools/emu_petsession.py Port.events
    const e = [];
    for (const [p, what, a] of side.log) {
      const n = w.name(p);
      if (what === 'sound') e.push(['sound', n ?? 'prop', ...[...a, ...[false, 100, 0, 0].slice(a.length - 1)].map(Number)]);
      else if (what === 'sound_global') e.push(['global', a[0]]);
      else if (what === 'sound_file') e.push([what, n, a[0].split('/').pop(), ...a.slice(1)]);
      else if (what === 'cursor.playSoundIndex' || what === 'cursor.sound') e.push(['sound', 'cursor', a[0], 0, 100, 0, 0]);
      else if (what === 'sound_stop' || what === 'stopSound') e.push(['stop']);
      else if (what === 'XSoundStopAll') e.push(['stopall']);
      else if (what === 'sound_stop_all' || what === 'sound_stop_mine') e.push([what.replace('sound_', '').replace('_', '')]);
    }
    side.log = [];
    for (const [b, k, s1, s2] of side.pushes.splice(0)) e.push(['push', w.name(b), k, unborn(w.name(s1)), unborn(w.name(s2))]);
    return JSON.parse(JSON.stringify(e));
  };
  out.push(frame());
  while (todo.length) {
    const ops = todo.shift();
    if (ops[0]?.[0] === 'quit') {                        // tools/emu_petsession.py restart
      const now = ob.timeNow() + ops[0][1];
      ob.quit();
      const v = ob.reg.values, saved = JSON.parse(JSON.stringify(v instanceof Map ? Object.fromEntries(v) : v));
      out.push([{ saved, files: Object.fromEntries([...ob.store, ...[...ob.storeRunaway].map(([n, b]) => [`runaway/${n}`, b]), ...[...ob.storeReturned].map(([n, b]) => [`returned/${n}`, b])].map(([n, b]) => [n, Buffer.from(b).toString('hex')])) }, []]);
      return { seed: ops[0][2], now, registry: saved, store: ob.store, away: ob.storeRunaway, back: ob.storeReturned, births, typed };
    }
    for (const [k, ...a] of ops) {
      if (k === 'goto') ob.goToAreaByName(a[0]);
      else if (k === 'load') {
        if (ob.case.pickLoadPetz()) {
          ob.startTask(ob.wmCommand(a[0]));
          shell();
        }
      } else if (k === 'choose') {
        ob.answer(a[0]);
        menuSeen = false;
        shell();
      } else if (k === 'mate') mate(side.pets[a[0]], side.pets[a[1]], ob.timeNow());
      else if (k === 'lose') ob.store.delete(a[0]);
      else if (k === 'return') {
        ob.startTask(returnPet(ob, a[0]));
        shell();
      } else if (k === 'lovers') {
        for (const [x, y] of [[0, 1], [1, 0]]) {
          side.pets[a[x]].setFreshPetAffinity(side.pets[a[y]].sprite);
          side.pets[a[x]].setTemporaryAffinity(side.pets[a[y]].sprite, [2, 4]);
        }
      } else if (k === 'rpress') ob.run.press(a[0], a[1], 'right');
      else if (k === 'seed') ob.rng.s = a[0];
      else if (k === 'later') {
        ob.tick += a[0];
        ob.shl.f360 = ob.tick;
        for (const r of [...ob.runs(), ob.cribRun]) r.tick = ob.tick;
      } else if (k === 'date') ob.now += a[0];
      else if (k === 'older') side.pets[a[0]].f3E40 = AGE_WRAP - 1;
      else if (k === 'size') resizePlaypen(ob, ...a);
      else if (k === 'want') side.pets[a[0]].gm.addGoal(new GoalToken(a[1], a[2], EMPTY_SPRITE, EMPTY_SPRITE, a[3], -1, -1));   // tools/emu_petexe.py
      else if (k === 'rrelease') ob.run.release(a[0], a[1], 'right');
      else ob.run[k](...a);
    }
    ob.timerFrame();
    shell();
    out.push(frame());
  }
  return null;
}
