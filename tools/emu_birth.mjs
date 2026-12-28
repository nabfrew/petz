// The JS side of tools/emu_birth.py (birthlive): a case's pets out of their files, their mating, the birth and the time
// after it, on one session of faithful/oberon.js for each case.  Per tick what changed of the state and the events, in the
// words of tools/emu_pet.mjs; last the files.  Run by tools/emu_js.mjs (kind 'birthLive').
import { Oberon, preloadStoredClothes } from '../faithful/oberon.js';
import { Registry } from '../faithful/shell.js';
import { PetSprite } from '../faithful/petsprite.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { MEM_LNZ } from '../faithful/lnz.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { brainTables } from '../faithful/petbrain.js';
import { preloadLnzKits, clothingOf, dllName } from '../faithful/clothes.js';
import { kitLnz } from '../faithful/genetics.js';
import { loadAdoptedPets, savePetToDisk } from '../faithful/petmodule.js';
import { doBirthDialog, doGrowingUpDialog } from '../faithful/born.js';
import { switchToNewEnvironment } from '../faithful/hostchar.js';
import { regList } from '../faithful/goalmanager.js';
import { EMPTY_STAND_IN } from '../faithful/petfudge.js';
import { LAYOUT } from '../faithful/fudger.js';
import { io, recorder } from './emu_toys.mjs';

const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const num = (x) => (typeof x === 'boolean' ? Number(x) : Array.isArray(x) || ArrayBuffer.isView(x) ? Array.from(x, num) : x);
const unborn = (n) => (typeof n === 'string' && n.startsWith('toy:') ? 'new' : n);   // tools/emu_pet.py unborn
const SEEN = new Set(['sound', 'sound_global', 'sound_file', 'sound_stop', 'sound_stop_all', 'sound_stop_mine', 'cursor.playSoundIndex', 'cursor.sound', 'freed']);
let app = null;

async function kit(n) {
  const [lnz, child] = kitLnz(n);
  const pd = await PetDrawer.create(app, lnz, { seed: 1, randSeed: 1, colors: makeColorTables(app.palette), child });
  await preloadLnzKits(app, pd.adult);
  const groups = new Map();
  for (const [g, p] of pd.bdtPaths()) groups.set(g, await app.fetchBuf(p));
  return { pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(app, lnz, pd.xb.species), tables: await brainTables(app, lnz) };
}

export async function birthLive(c) {
  app ??= { ...io, manifest: await io.fetchJson('manifest.json'), palette: await io.fetchJson('palette.json'), exeTables: await io.fetchJson('exe_tables.json') };
  for (const [n, t] of Object.entries(c.mem_lnz)) MEM_LNZ.set(n.slice(n.lastIndexOf('/') + 1).toUpperCase(), t);
  const pool = new Map();
  for (const n of c.made) {
    if (!pool.has(n)) pool.set(n, []);
    pool.get(n).push(await kit(n));
  }
  const reg = new Registry({ 'First Time Run': 0, 'Pets in Playpen': [0, 0], 'Want Banner Help': 0 });
  const ob = await Oberon.create(app, { seed: 1, registry: reg, stage: null, now: c.now, only: ['Family Room', 'Adoption Center'],
    kitFor: (n) => pool.get(n).shift(), PetSprite });
  const r = ob.run, pets = [], pushes = [];
  r.mod = null;
  r.sc = { ...r.sc, adjRegion: [...(r.sc.adjRegion ?? []), ...c.garden] };
  r.area = []; r.toys = []; r.props = {}; r.beh = {}; r.ledges = []; r.vars = {};
  r.crib.splice(0, r.crib.length, ...r.crib.filter((q) => q.id === ob.hart.s.id));
  ob.mice = [];
  for (const k of ['dllGoals', 'dllPlans', 'dllStates']) regList(r, k).length = 0;      // the session's toys'
  r.case = null;
  r.events.length = 0;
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
  for (const q of ob.runs()) q.tick = 0;
  Object.assign(ob, { tick: 0, now: c.now, adopted: [], made: [], qpcN: 0 });
  Object.assign(ob.shl, { f274: 2, f30: 1, f2C: 1, f35C: c.new_day, f240: 'Me' });
  r.now = c.now;
  r.clock = () => ob.wallClock();
  r.cursor = [0, 0]; r.at = [0, 0];
  delete ob.statics.Vertex4List;
  ob.requests.length = 0; ob.posted.length = 0;
  ob.store = new Map(Object.entries(c.files).map(([n, b]) => [n, new Uint8Array(Buffer.from(b, 'base64'))]));
  await preloadStoredClothes(app, ob.store);             // what the pets of the files wear
  loadAdoptedPets(ob);
  r.rng.s = c.seed;

  const join = (b) => {
    pets.push(b);
    const push = b.pushEvent;
    b.pushEvent = function (e, s1, s2) { pushes.push(['push', rec.name(b.sprite), e, unborn(rec.name(s1)), unborn(rec.name(s2))]); return push.call(this, e, s1, s2); };
  };
  const found = () => { for (const b of ob.allPets()) if (!pets.includes(b)) join(b); };
  for (const [k, at] of c.out) {
    let b = ob.makeAdoptedPet(r, ob.adopted.find((q) => q.name === k));
    ob.startPet(b, true);
    if (b.pet.s.vars.delete) {
      r.fixShouldIBeDeleted();
      b = ob.allPets().find((q) => !pets.includes(q));
    }
    join(b);
    b.gm.setGoalProcessing(false);
    b.f3E10 = 0; b.f32A0 = 0; b.f4913 = 1;
    b.setZ(50);
    switchToNewEnvironment(b);
    b.f492C = 0;
    b.setDrawPoint(...at);
    b.gm.processing = true;
    found();
    if (b.f4904 !== -1) {
      const x = b.findPetById(b.f4904);
      b.carryBaby();
      x.f3E10 = 0; x.clipOn = 0;
      b.setControlSprite(x.sprite, b.mapFromUBall(3), x.adjSpecies === 0 ? 0x24 : 0x36);
      b.hostCarried(x);
    }
  }
  for (const [kind, idx] of c.posts) {
    ob.events.length = 0;
    const g = (kind === 10 ? doBirthDialog : doGrowingUpDialog)(ob, idx), answers = [...c.dialog];
    for (let q = g.next(); !q.done;) q = g.next(answers.shift() ?? null);
    r.events.push(...ob.events.splice(0).filter((e) => SEEN.has(e[2])));                     // (may be one list)
  }
  ob.requests.length = 0; ob.posted.length = 0;
  if ((c.stage ?? null) !== null) {
    for (const [a, b] of [[0, 1], [1, 0]]) {
      pets[a].setFreshPetAffinity(pets[b].sprite);
      pets[a].setTemporaryAffinity(pets[b].sprite, [2, c.stage]);
    }
  }
  r.fixZOrder(true);

  const token = (t, names) => Object.fromEntries(names.map((n) => [n, n === 'sp1' || n === 'sp2' ? rec.name(t[camel(n)]) : num(t[camel(n)])]));
  const petState = (b, pre, out) => {                    // as tools/emu_pet.mjs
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
    for (const n of ['tracked', 'target', 'swing']) out[`${pre}.vm.${n}`] = rec.name(vm[n]);
    for (const [n, k] of c.ball) {
      for (const [p, bs] of [['ball', vm.nbs], ['cur', vm.cbs]]) {
        const x = bs[n] ?? (k ? new Array(k).fill(0) : 0);
        out[`${pre}.${p}.${n}`] = k ? num(x).slice(0, k) : num(x);
      }
    }
    for (const [i, f] of vm.fudge.fudgers.entries()) for (const [k, [, n]] of LAYOUT.entries()) out[`${pre}.fud${i}.${c.fud[k]}`] = num(f[n]);
    out[`${pre}.f.f3DE8`] = rec.name(b.f3DE8);
    out[`${pre}.bio`] = b.bio.map((x) => x.val);
    out[`${pre}.emotions`] = [b.emotions.countdown, ...b.emotions.tokens.filter((t) => t.id !== -1)
      .map((t) => [t.id, rec.name(t.sp1), rec.name(t.sp2), num(t.f28), t.value])];
    const m = b.personality.matrix;
    out[`${pre}.known`] = m.spriteKeys.map(([k, v]) => [Number(k.split('|').at(-1)), [...v]]);
    out[`${pre}.goalkeys`] = m.goalKeys.map(([k, v]) => [k, [...v]]);
    out[`${pre}.assoc`] = [...m.values];
    out[`${pre}.affinity`] = (m.affinities ?? []).map((x) => [...x.a, ...x.b, num(x.flag)]);
    for (const [o, p] of [[b, 'f.'], [b.petzinfo, 'pi.']]) {
      for (const k of c.fields[p]) {
        const x = o[k];
        if (x === undefined) continue;
        out[`${pre}.${p}${k}`] = x !== null && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x) || typeof x === 'string' ? rec.name(x) : num(x);
      }
    }
  };
  const last = {};
  const frame = () => {
    found();
    const s = rec.state(), now = { area: s.area, crib: s.crib.filter((x) => /^(pet|toy|har)/.test(x)), rand: s.rand };
    for (const [n, q] of Object.entries(s.toys)) {
      if (q === null) { now[n] = null; continue; }
      for (const k of ['rect', 'z', 'player', 'hosted']) now[`${n}.${k}`] = q[k];
      for (const [k, v] of Object.entries(q.vars)) now[`${n}.${k}`] = v;
    }
    const h = ob.hart;
    now.hart = [[...h.s.rect], h.countdown, h.state, h.names.map((n) => Buffer.from(n).toString('latin1'))];
    for (const [i, b] of pets.entries()) petState(b, `pet${i}`, now);
    const d = {};
    for (const [k, v] of Object.entries(now)) {
      const t = JSON.stringify(v);
      if (last[k] !== t) { last[k] = t; d[k] = v; }
    }
    const evs = r.events;
    r.events = evs.filter((e) => SEEN.has(e[2])).map((e) => (e[2] === 'cursor.sound' ? [e[0], e[1], 'cursor.playSoundIndex', ...e.slice(3)] : e));
    const out = rec.events();
    evs.length = 0;
    r.events = evs;
    return [d, [...out, ...pushes.splice(0)].filter((x) => !(x[0] === 'push' && x[2] === 11 && (String(x[1])[0] === '?' || x[3] === 'new')))];
  };
  const out = [frame()];
  for (const ops of c.ops) {
    for (const [k, ...a] of ops) r[k](...a);
    ob.tick++;
    for (const q of ob.runs()) if (q !== r) q.tick = ob.tick;
    ob.shl.f360 = ob.tick;
    r.step();
    out.push(frame());
  }
  for (const b of ob.allPets()) if (!b.petzinfo.f5BBA2) savePetToDisk(ob, b);
  const name = (li) => Buffer.from(li.name).toString('latin1');
  return { frames: out, names: [ob.adopted.map((e) => name(e.loadinfo)), pets.map((b) => name(b.loadinfo).split('\0')[0])], files: Object.fromEntries([...ob.store].map(([n, b]) => [n.toLowerCase(), Buffer.from(b).toString('base64')])) };
}
