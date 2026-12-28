// The JS side of tools/emu_hand.py: the same sessions on faithful/*.js.  Handlers of tools/emu_js.mjs.
import { SceneRun } from '../faithful/sceneanim.js';
import { XCursor, SYSTEM, getCursor } from '../faithful/cursorsprite.js';
import * as PC from '../faithful/petcase.js';
import * as MI from '../faithful/mice.js';
import { hartOf } from '../faithful/hart.js';
import { loadHoleStrips, makeHoleHere, makeDirtHere } from '../faithful/digsprites.js';
import * as CL from '../faithful/clothes.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { MsvcRand } from '../faithful/petmath.js';
import { CircleTables, Port, LineStatics } from '../faithful/render.js';
import { HandMixin } from '../faithful/pethand.js';
import { createHash } from 'node:crypto';
import { io, io as baseIo, clockAt, recorder, play } from './emu_toys.mjs';

const cap = (l) => l.splice(0);

export function xcursorOps({ ops }) {
  const shl = { f28: 1, f29: 0, f2B: 0, f274: 2, r2AC: [0, 0, 1024, 768], f2F8: 0, f2FC: 0 };
  const x = new XCursor(shl), images = [], change = x.changeCursorImage;
  x.changeCursorImage = (t) => { images.push(t); change.call(x, t); };
  const f = { update: 'update', neutral: 'pushTransitionToNeutral', push: 'pushStoredAction', reset: 'resetStack', jump: 'jumpCutToCursor' };
  return ops.map(([k, ...a]) => {
    if (k === 'shl') shl[a[0]] = a[1];
    else if (k === 'mouse') [shl.f2F8, shl.f2FC] = a;
    else if (k === 'rect') [shl.r2AC] = a;
    else x[f[k]](...a);
    const t = x.classCursor;
    return [x.f11C, x.f128, x.f12C, x.f130, x.f134, x.f138, x.stack.length, x.read, x.stack.slice(x.read), !!x.isCursorStackEmpty(),
      [cap(images), x.f120, t in SYSTEM ? 0x10000 + SYSTEM[t] : 1000 + t]];
  });
}

// The empty Family Room of tools/emu_toys.py with the case's toys in it
export async function world(c, setup = null) {
  const r = await SceneRun.create(io, c.scene ?? 'Family_Room');
  r.dllGoals = undefined;             // the area's own goals: its RealInitArea never ran here
  for (const [n] of c.toys) await r.loadToy(io, n);
  r.lairProps = r.props;
  r.mod = null;
  r.sc = { ...r.sc, adjRegion: [...(r.sc.adjRegion ?? []), ...c.garden] };
  r.area = []; r.toys = []; r.props = {}; r.beh = {}; r.ledges = []; r.vars = {};
  r.crib.length = 0; r.events.length = 0;
  if (setup) await setup(r);
  r.rng.s = c.seed;
  const rec = recorder(r);
  r.tick = c.start ?? 0;
  r.clock = () => clockAt(r.tick);
  for (const [n, at, k = 0] of c.toys) {
    const q = r.dllNew(n, k);
    r.initToy(q, true);
    r.placeToy(q, ...at);
  }
  return [r, rec];
}

// more: what is compared besides the toys; ops: {name: function} the operations SceneRun has no method for
export function live(r, c, rec, more, ops, skip = []) {
  for (const [k, f] of Object.entries(ops)) { if (k in r) throw new Error(`${k} is SceneRun's`); r[k] = f; }
  return play(r, c, { ...rec, state: () => ({ ...rec.state(), more: more() }), events: () => rec.events().filter((x) => !skip.includes(x[0])) });
}

const name = (rec, x) => { const i = rec.toys.indexOf(x); return x === null || x === undefined ? null : i >= 0 ? `toy${i}` : typeof x === 'string' ? x : x.id; };
const player = (p) => [p.cur, Array.from(p.stack.data.slice(p.stack.cursor, p.stack.count))];

export async function hartLive(c) {
  const [r, rec] = await world(c);
  const h = hartOf(r), s = h.s, latin = (b) => Buffer.from(b).toString('latin1');
  const more = () => ({ rect: [...s.rect], z: s.z, countdown: h.countdown, button: [...h.button], state: h.state, press: h.press, out: Number(h.out),
    moved: !!s.vars.moved, names: h.names.map(latin), player: player(s.player), adj: [...s.vars.adj],
    grab: name(rec, r.vars.sUserGrab), f49C: PC.runShl(r).f49C });
  const start = (pt, n) => h.start(r, pt, ...n.map((x) => new Uint8Array(Buffer.from(x, 'latin1'))));
  return live(r, c, rec, more, { start }, ['cursorFoley']);
}

// A ballz body's script VM as tools/emu_script.py's state gives it; hashed as emu_hand.py squeeze does
const camel = (k) => k.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
export function vmState(c, vm, s, nm) {
  const out = [];
  for (const [, kind, key, i] of c.fields) {
    let v = vm[camel(key)];
    if (i !== undefined) v = v[i];
    out.push(kind === 's' ? nm(v) : kind === 'b' ? Number(v) & 0xff : Number(v) | 0);
  }
  for (const bs of ['cbs', 'nbs']) {
    for (const [, key, i] of c.ballstate) out.push((i === undefined ? vm[bs][key] : vm[bs][key][i]) | 0);
    out.push(vm[bs].diff_norot.map(Number));
  }
  out.push(vm.rbList.slice(0, Math.max(0, Math.min(vm.rbN, 100))).map((v) => v | 0), [...s.rect], vm.stacks.indexOf(vm.cur));
  for (const st of [...vm.stacks, ...vm.layers]) out.push([st.count, st.cursor, st.sdepth, Array.from(st.data.slice(st.cursor, Math.max(st.cursor, st.count)), (v) => v | 0)]);
  out.push([...vm.lastScript].map((v, i) => [i, v]).filter((q) => q[1] !== -1));
  out.push(vm.fudgers.map((f, i) => (c.blank?.includes(i) ? '' : Buffer.from(f.toBytes()).toString('hex'))));
  return c.full ? out : createHash('md5').update(JSON.stringify(out)).digest('hex');
}

export async function digLive(c) {
  const dug = [];
  const [r, rec] = await world(c, async (run) => { run.digMade = {}; run.holeStrips = await loadHoleStrips(io); });
  const nm = (x) => name(rec, x), beh = (k) => r.beh[dug[k].id];
  const freed = new Set(), events = rec.events;
  rec.events = () => { for (const e of r.events) if (e[2] === 'freed') freed.add(e[1]); return events(); };
  const more = () => {
    for (const e of r.events) if (e[2] === 'freed') freed.add(e[1]);
    return Object.fromEntries(dug.map((t) => {
      const v = t.vars;
      if (freed.has(t.id)) return [t.id, null];
      const d = { rect: [...t.rect], z: t.z, adj: [...v.adj], moved: !!v.moved, flag: !!t.flag };
      return [t.id, t.id.startsWith('dirt') ? { ...d, vm: vmState(c, t.ballz.vm, t, nm) }
        : { ...d, f3C80: v.f3C80, inner: [...(v.f3C70 ?? [0, 0, 0, 0])], eopen: v.eopen, hosted: v.hosted.map(nm), frame: t.player.cur }];
    }));
  };
  const made = (t) => { if (t) dug.push(t); };
  return live(r, c, rec, more, {
    hole: (x, y) => made(makeHoleHere(r, x, y)), dirt: (x, y) => made(makeDirtHere(r, x, y)),
    dig: (k, on) => beh(k).dig(r, dug[k], !!on),
    digs: (k, x, y, a) => beh(k).doDigsAnimation(r, dug[k], x, y, a), fill: (k, x, y, a) => beh(k).doFillAnimation(r, dug[k], x, y, a),
    unmake: (k) => beh(k).setShouldIBeDeleted(r, dug[k]),
  }, ['toy']);
}

// What faithful/mice.js asks of a session (emu_hand.py MiceSession)
class MiceSession {
  constructor(run, c) {
    Object.assign(this, { run, mice: [], areas: [{ run }], rng: run.rng, statics: run.statics, playpen: run.playpen, case: null, snd: {}, epoch: c.epoch,
      current: { name: c.scene.replaceAll('_', ' '), run }, shl: PC.runShl(run) });
    Object.assign(this.shl, { f24: c.launched, f278: 2, f383: 0, f2D: 0 });
  }
  get tick() { this.shl.f360 = this.run.tick; return this.run.tick; }
  timeNow() { return this.epoch + Math.floor(this.run.tick * 30 / 1000); }
  event(s, kind, what, ...a) {
    const snd = (this.snd[s.id] ??= [100, 0, 0, 0]), i = ['soundSetVolume', 'soundSetPan', 'soundSetPitch', 'soundLoop'].indexOf(what);
    if (what === 'soundPlay') this.run.event(s, 'sound', a[0], Number(snd[3]), ...snd.slice(0, 3));
    else if (i >= 0) snd[i] = Number(a[0]);
  }
}

const F3D = ['f3D68', 'f3D6C', 'f3D70', 'f3D74', 'f3DA8', 'f3DA9', 'f3DAA', 'f3DAB', 'f3DAC'];
export async function miceLive(c) {
  let lairs;
  const [r, rec] = await world({ ...c, toys: [] }, async (run) => {
    lairs = c.lairs.map((n) => run.lairProps[n]);
    for (const [n] of c.toys) await run.loadToy(io, n);
  });
  for (const q of lairs) { r.props[q.id] = q; r.moveToArea(q); }
  for (const [n, at, k = 0] of c.toys) { const q = r.dllNew(n, k); r.initToy(q, true); r.placeToy(q, ...at); }
  const ses = new MiceSession(r, c), nm = (x) => name(rec, x?.s ?? x);
  MI.initPetModule(ses, await MI.loadMiceKits(io), Math.floor(r.tick * 30 / 17));
  MI.moveMice(ses, r);
  let hearing = 0;                                       // a push from an event of the scene's is compared as that event
  const ev = r.event.bind(r);
  r.event = (...a) => { hearing++; ev(...a); hearing--; };
  r.beh.spy = { brain: { shl: ses.shl, sprite: null, pet: { s: { id: 'spy', vars: {} } }, spriteFreed: (q) => ses.mice.forEach((m) => m.spriteFreed(q)),
    pushEvent: (k, a, b) => { if (k === 0xB) ses.mice.forEach((m) => m.handleSpriteDestroyed(a)); else if (!hearing) ev(null, 'pushed', 'pushed', k, nm(a) ?? 'empty', nm(b) ?? 'empty'); } } };
  const events = rec.events;
  rec.events = () => events().map((x) => (x[0] === 'pushed' ? ['event', ...x.slice(3)] : x));
  const more = () => {
    const out = {};
    for (const m of ses.mice) {
      const s = m.s, v = s.vars;
      out[s.id] = { rect: [...s.rect], z: s.z, adj: [...v.adj.slice(0, 37)], state: [m.sm.cur, m.sm.time], global: [m.gsm.cur, m.gsm.time], bio: m.bio.map((b) => b.val),
        ...Object.fromEntries(F3D.map((k) => [k, Number(m[k])])), target: nm(m.target), grabber: nm(m.grabber), grabbing: nm(m.grabbing), holds: nm(v.s330C),
        zfix: nm(s.zfix), speed: [v.s3BD8 ?? 0, v.s3C18 ?? 0], hosted: m.held ? [nm(m.held)] : [], points: [[...m.utilA.s.rect], [...m.hole.s.rect]], vm: vmState(c, m.vm, s, nm) };
    }
    for (const q of lairs) out[q.id] = { rect: [...q.rect], hosted: (q.vars.hosted ?? []).map(nm) };
    const k = getCursor(r), x = k.xc, pick = (o, ...ks) => Object.fromEntries(ks.map((q) => [q, o[q]]));
    out.cursor = { rect: [...r.cursorRect], samples: [...k.samples], f3CCC: nm(k.f3CCC), f3CD0: Number(k.f3CD0), f49C: ses.shl.f49C, stack: x.stack.slice(x.read),
      ...pick(k, 'f3C68', 'f3CBC', 'f3CC0', 'f3CC4', 'f3CC8'), ...pick(x, 'f11C', 'f128', 'f12C', 'f130', 'f134', 'f138') };
    return out;
  };
  return live(r, c, rec, more, { bio: (k, i, v) => ses.mice[k].bio[i].setVal(v), resetmouse: (k) => ses.mice[k].resetMouse(), movemice: () => MI.moveMice(ses, r),
    setglobal: (k, v) => { ses.shl[k] = v; }, impatient: (k) => { ses.mice[k].f3D70 = 0x65; } }, ['cursorFoley']);
}

// The hand on a drawn pet (emu_hand.py one_dress)
export async function dressHand(c) {
  const rng = new MsvcRand(1), tab = new CircleTables(rng), lines = new LineStatics(), out = [];
  const io = { ...baseIo, manifest: await baseIo.fetchJson('manifest.json'), palette: await baseIo.fetchJson('palette.json'), exeTables: await baseIo.fetchJson('exe_tables.json') };
  const pd = await PetDrawer.create(io, c.lnz, { seed: c.seed, colors: makeColorTables(io.palette) });
  pd.rng = rng; pd.tables = tab; pd.dstate.lines = lines;
  const pet = { drawer: pd, xb: pd.xb, s: { rect: null }, vm: { cbs: null, nbs: null, getGlueBall: () => c.glue }, setDrawRect(r) { this.s.rect = [...r]; } };
  const hand = { pet, vm: pet.vm }, kits = {};
  for (const n of c.clothes) kits[n] = await CL.loadClothesKit(io, n);
  CL.dressForTest(pet, c.clothes);
  const file = (d) => CL.dllName(d);
  for (const fr of c.frames) {
    const st = () => pd.defaultState(fr.st.frame, structuredClone(fr.st));
    await pd.xb.prepare(st());
    const port = new Port(c.size[0], c.size[1], fr.fill, [0, 0]);
    pd.drawInto(port, st(), fr.rect.slice(0, 2), fr.r, fr.tick, null, null);
    pet.vm.cbs = pet.vm.nbs ?? st(); pet.vm.nbs = st();
    pet.s.rect = [...fr.rect];
    const hits = fr.hits.map(([q, b, extra]) => [HandMixin.prototype.hitTest.call(hand, pet.s.rect, q), CL.hitTestForClothes(pd.xb, pet.s.rect, pet.vm.nbs, q, extra),
      CL.hitTestDistance(pd.xb, b, pet.s.rect, pet.vm.nbs, q), HandMixin.prototype.getBallSize.call(hand, b)]);
    let ans = null;
    if (fr.do?.[0] === 'on') ans = !!CL.putOnNearestEmptySlot(pet, fr.do[1].map((n) => CL.initFromFile(kits[n], 0, pd.L.species)[0]), fr.do[2]);
    else if (fr.do) { const q = CL.removeItemFromPet(pet, fr.do[1]); ans = q ? file(q.dll) : null; }
    const cl = CL.clothingOf(pd.L);
    out.push([createHash('md5').update(port.mem).digest('hex'), hits, ans, [cl.flat, cl.add].map((l) => l.map((i) => file(i.dll))), [...pet.s.rect]]);
  }
  out.push(c.regions.map(([k, b]) => HandMixin.prototype.whichRegionBeingPet.call({ whichBallBeingPet: () => b, getAdjValue: () => k })));
  return out;
}

export const handHandlers = { xcursorOps, hartLive, digLive, miceLive, dressHand };
