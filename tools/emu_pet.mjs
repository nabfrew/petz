// The JS side of tools/emu_pet.py (livingpet): a case's pets, toys and recorded input played on faithful/sceneanim.js.
// Per tick: what changed of the state since the last tick, as {key: value}, and the events, in the same words.
// Run by tools/emu_js.mjs (kind 'petLive').
import { SceneRun } from '../faithful/sceneanim.js';
import { PetSprite } from '../faithful/petsprite.js';
import { PetDrawer, makeColorTables, lnzBreedKey } from '../faithful/pet.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { brainTables, makeRegistry } from '../faithful/petbrain.js';
import { GoalManager } from '../faithful/goalmanager.js';
import { GeneticsLib, breedLooksLnz } from '../faithful/genetics.js';
import { NewPet } from '../faithful/petinit.js';
import { runShl, initPetSpriteTail } from '../faithful/petcase.js';
import { switchToNewEnvironment } from '../faithful/hostchar.js';
import { EMPTY_STAND_IN } from '../faithful/petfudge.js';
import { LAYOUT } from '../faithful/fudger.js';
import { preloadLnzKits, clothingOf, dllName } from '../faithful/clothes.js';
import { timeNow } from '../faithful/petinit.js';
import { io, recorder, clockAt } from './emu_toys.mjs';

const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const num = (x) => (typeof x === 'boolean' ? Number(x) : Array.isArray(x) || ArrayBuffer.isView(x) ? Array.from(x, num) : x);
const unborn = (n) => (typeof n === 'string' && n.startsWith('toy:') ? 'new' : n);   // tools/emu_pet.py unborn
const SEEN = new Set(['sound', 'sound_global', 'sound_file', 'sound_stop', 'sound_stop_all', 'sound_stop_mine', 'cursor.playSoundIndex', 'freed']);
let lib = null, app = null;

async function kit(q) {
  if (app === null) {
    app = { ...io, manifest: await io.fetchJson('manifest.json'), palette: await io.fetchJson('palette.json'), exeTables: await io.fetchJson('exe_tables.json') };
    lib = await GeneticsLib.create(app);
  }
  const pd = await PetDrawer.create(app, q.lnz, { seed: 0, randSeed: 1, colors: makeColorTables(app.palette), breed: lnzBreedKey(q.lnz) });
  await preloadLnzKits(app, pd.adult);          // the clothes its LNZ names
  const groups = new Map();
  await Promise.all(pd.bdtPaths().map(async ([g, p]) => groups.set(g, await app.fetchBuf(p))));
  return { pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(app, q.lnz, pd.xb.species), tables: await brainTables(app, q.lnz) };
}

// what tools/emu_pet.py pet_state says of a pet, flat: (brain, prefix, out); `c` names the fields (js_case)
export function petStates(c, name) {
  const token = (t, names) => Object.fromEntries(names.map((n) => [n, n === 'sp1' || n === 'sp2' ? name(t[camel(n)]) : num(t[camel(n)])]));
  const petState = (b, pre, out) => {
    const vm = b.vm;
    const cl = clothingOf(b.pet.drawer.L);
    out[`${pre}.worn`] = [cl.flat, cl.add].map((q) => q.map((i) => dllName(i.dll)));
    out[`${pre}.rect`] = [...b.sprite.rect]; out[`${pre}.z`] = b.sprite.z;
    out[`${pre}.state`] = [b.sm.cur, b.sm.time];
    for (const [i, g] of b.gm.goals.entries()) {
      for (const [n, v] of Object.entries(token(g, c.tok))) out[`${pre}.goal${i}.${n}`] = v;
      for (const [n, v] of Object.entries(token(g.pt, c.pt))) out[`${pre}.goal${i}.pt.${n}`] = v;
    }
    out[`${pre}.processing`] = num(b.gm.processing);
    for (const n of c.vm) out[`${pre}.vm.${n}`] = num(vm[camel(n)]);
    for (const n of ['tracked', 'target', 'swing']) out[`${pre}.vm.${n}`] = name(vm[n]);
    for (const [n, k] of c.ball) {
      for (const [p, bs] of [['ball', vm.nbs], ['cur', vm.cbs]]) {
        const x = bs[n] ?? (k ? new Array(k).fill(0) : 0);
        out[`${pre}.${p}.${n}`] = k ? num(x).slice(0, k) : num(x);
      }
    }
    for (const [i, f] of vm.fudge.fudgers.entries()) for (const [k, [, n]] of LAYOUT.entries()) out[`${pre}.fud${i}.${c.fud[k]}`] = num(f[n]);
    out[`${pre}.f.f3DE8`] = name(b.f3DE8);
    out[`${pre}.bio`] = b.bio.map((x) => x.val);
    out[`${pre}.emotions`] = [b.emotions.countdown, ...b.emotions.tokens.filter((t) => t.id !== -1)
      .map((t) => [t.id, name(t.sp1), name(t.sp2), num(t.f28), t.value])];
    const m = b.personality.matrix;
    out[`${pre}.known`] = m.spriteKeys.map(([k, v]) => [Number(k.split('|').at(-1)), [...v]]);
    out[`${pre}.goalkeys`] = m.goalKeys.map(([k, v]) => [k, [...v]]);
    out[`${pre}.assoc`] = [...m.values];
    out[`${pre}.affinity`] = (m.affinities ?? []).map((x) => [...x.a, ...x.b, num(x.flag)]);
    for (const [o, p] of [[b, 'f.'], [b.petzinfo, 'pi.']]) {
      for (const k of c.fields[p]) {
        const x = o[k];
        if (x === undefined) { out[`${pre}.${p}${k}`] = '(none)'; continue; }
        out[`${pre}.${p}${k}`] = x !== null && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x) || typeof x === 'string' ? name(x) : num(x);
      }
    }
  };
  return petState;
}

export async function petLive(c) {
  const r = await SceneRun.create(io, c.scene ?? 'Family_Room');
  r.dllGoals = undefined;             // the area's own goals: its RealInitArea never ran here
  for (const n of new Set([...c.toys.map((t) => t[0]), 'Hair Ball', 'Fish Bone', 'Stick', 'Bone'])) await r.loadToy(io, n);  // (a pet makes the last four itself)
  const kits = [];
  for (const q of c.made) kits.push(await kit(q));
  r.mod = null;
  r.sc = { ...r.sc, adjRegion: [...(r.sc.adjRegion ?? []), ...c.garden] };
  r.area = []; r.toys = []; r.props = {}; r.beh = {}; r.ledges = []; r.vars = {};
  r.crib.length = 0; r.events.length = 0;
  r.rng.s = c.seed;
  const pets = [], pushes = [];
  const petName = (x) => {
    if (x === null || x === undefined || x === EMPTY_STAND_IN) return null;
    if (x === 'cursor' || x === 'case') return x;
    for (const [i, b] of pets.entries()) {
      if (x === b.sprite || x === b || x === b.sprite.id) return `pet${i}`;
      if (x === b.f4AE0 || x === b.f4AF0 || x === b.f4B00) return i ? `${x.name}.${i}` : x.name;
    }
    return undefined;
  };
  const rec = recorder(r, petName);
  r.tick = 0; r.now = 900000000;                // tools/emu_pet.py EPOCH
  r.clock = () => { const [h, m, s] = clockAt(r.tick); return [h % 24, m, s]; };
  r.cursor = [0, 0]; r.at = [0, 0];
  for (const [n, at, k = 0] of c.toys) {
    const t = r.dllNew(n, k);
    r.initToy(t, true);
    r.placeToy(t, ...at);
  }
  for (const [k, q] of c.made.entries()) {
    const np = new class extends NewPet {
      looksLinez(run, breed) {
        const rel = breedLooksLnz(breed);
        return rel === null ? null : { classid: q.cls, seed: this.seed, L: lib.load(rel, this.seed), pal: lib.pal };
      }
    }(q.breed, q.female);
    np.li = { guid: new Uint8Array(16).fill(0x50 + k) };
    np.cls = q.cls;
    const shl = runShl(r);
    shl.f274 = 0;
    r.case = {};                                         // (its brain takes the run's ShlGlobals only with a case)
    const pet = new PetSprite(r, kits[k].pd, kits[k].getBdt, kits[k].scp, [], [0, 0], `pet:${k}`, kits[k].tables, { newpet: np, start: false });
    r.case = null;
    const b = pet.brain;
    r.beh[pet.s.id] = pet; r.props[pet.s.id] = pet.s;
    pet.s.sid = 3000 + k;
    np.finish(b);
    pets.push(b);
    const push = b.pushEvent;
    b.pushEvent = function (e, s1, s2) { pushes.push(['push', rec.name(b.sprite), e, unborn(rec.name(s1)), unborn(rec.name(s2))]); return push.call(this, e, s1, s2); };
    pet.vm.sprite = pet;
    b.sm.clock = () => Math.trunc(r.tick * 30 / 17);
    b.gm = new GoalManager(makeRegistry(), () => timeNow(r));
    b.f3ED0 = timeNow(r);
    b.gm.initGoalManager(b);
    initPetSpriteTail(b, false);
    b.gm.setGoalProcessing(false);
    b.f3E10 = 0; b.f32A0 = 0; b.f4913 = 1;
    switchToNewEnvironment(b);
    b.f492C = 0;
    b.setZ(50);
    b.setDrawPoint(...q.at);
    b.gm.processing = true;
    shl.f274 = 2;
    b.bio[8].setVal(q.age);
  }
  if (c.mode === 'family' || c.mode === 'growfamily') {
    const [a, b] = pets;
    a.petzinfo.f5BBA0 = 1; b.petzinfo.f5BBA2 = 1;
    a.f4904 = b.petId; b.f4906 = a.petId;
  }
  r.fixZOrder(true);

  const petState = petStates(c, rec.name);
  const last = {};
  let told = 0;
  const frame = () => {
    const s = rec.state(), now = { area: s.area, crib: s.crib, rand: s.rand };
    for (const [n, q] of Object.entries(s.toys)) {
      if (q === null) { now[n] = null; continue; }
      for (const k of ['rect', 'z', 'player', 'hosted']) now[`${n}.${k}`] = q[k];
      for (const [k, v] of Object.entries(q.vars)) now[`${n}.${k}`] = v;
    }
    for (const [i, b] of pets.entries()) petState(b, `pet${i}`, now);
    const d = {};
    for (const [k, v] of Object.entries(now)) {
      const t = JSON.stringify(v);
      if (last[k] !== t) { last[k] = t; d[k] = v; }
    }
    const evs = r.events;                       // see tools/emu_pet.py PetSide.events
    r.events = evs.slice(told).filter((e) => SEEN.has(e[2]) || e[2] === 'cursor.sound')
      .map((e) => (e[2] === 'cursor.sound' ? [e[0], e[1], 'cursor.playSoundIndex', ...e.slice(3)] : e));
    const out = rec.events();
    evs.length = 0;
    r.events = evs; told = 0;
    return [d, [...out, ...pushes.splice(0)]];
  };
  const out = [frame()];
  for (const ops of c.ops) {
    for (const [k, ...a] of ops) {
      if (k === 'later') r.tick += a[0];                 // tools/emu_pet.py PetWorld.input
      else if (k === 'older') pets[a[0]].f3E40 = 0x127500 - 1;
      else if (k === 'rpress') r.press(a[0], a[1], 'right');
      else if (k === 'rrelease') r.release(a[0], a[1], 'right');
      else r[k](...a);
    }
    r.shl.f360 = r.tick + 1;
    r.step();
    out.push(frame());
  }
  return out;
}
