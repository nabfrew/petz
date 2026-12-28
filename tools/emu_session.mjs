// The JS side of tools/emu_session.py (sessionbody): a case's sessions played on faithful/oberon.js, the state and the
// events after each tick in the same words.  Run by tools/emu_js.mjs (kind 'sessionLive').
import { SceneRun } from '../faithful/sceneanim.js';
import { Oberon } from '../faithful/oberon.js';
import { ShlGlobals, Registry } from '../faithful/shell.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import * as CS from '../faithful/caseshelf.js';
import { getCursor } from '../faithful/cursorsprite.js';
import { io, clockAt } from './emu_toys.mjs';

const CLOSETS = ['Clothes Closet', 'Toy Closet'];
const FIXED = ['Family Room', ...CLOSETS];
const FUDGERS = [0, 1, 2, 39, 40, 41];
const QUIET = ['delete', 'freed', 'addLedges', 'remLedges', 'shellRequest', 'popupMenu', 'cursor.pushTransitionToNeutral',
  'postMessage', 'closetTake', 'log', 'cursor', 'unported', 'goToArea', 'banner', 'voiceWarning', 'mouse'];
const INNER = ['fudgers.resetAll', 'setEyesTarget'];
const seconds = (n) => { const [h, m, s] = clockAt(n); return h * 3600 + m * 60 + s; };

let side = null;                                         // { toys, log } of the session being played
let patched = false;
function patch() {                                       // what emu_session.py's PySide.start replaces
  if (patched) return;
  patched = true;
  const P = SceneRun.prototype, O = Oberon.prototype, init = P.initToy, load = ShlGlobals.prototype.loadGlobals;
  P.initToy = function (t, first = true) { side.toys.push(t); return init.call(this, t, first); };
  P.event = function (p, what, ...a) { side.log.push([p, what, a]); };
  P.sound = function (p, ...a) { side.log.push([p, 'sound', a]); };
  O.event = P.event;
  O.checkForPetToComeOut = () => null;
  O.timeNow = function () { return 1000000 + seconds(this.tick ?? 0); };
  // no mice: what they draw is given back, and their coming into the area numbers nobody
  const number = P.numberSprites;
  P.numberSprites = function () { if (!side.loading || !new Error().stack.includes('initMouseSprite')) number.call(this); };
  Object.defineProperty(O, 'mice', { get() { return []; }, set() { side.rng = this.rng.s; }, configurable: true });
  ShlGlobals.prototype.loadGlobals = function (...a) {   // createHostCharacter 0x00529AC0 answers null before it draws
    const s = load.apply(this, a);
    let v = s.f384;
    Object.defineProperty(s, 'f384', { get: () => (new Error().stack.includes('createHostCharacter') ? 1 : v), set: (x) => { v = x; }, enumerable: true });
    return s;
  };
}

export function words(ob, side, other = () => undefined) {   // other: names for what is neither toy nor case
  const { toys } = side, freed = new Set();
  const closet = (i) => ob.areas.find((a) => a.name === CLOSETS[i])?.run?.closet ?? null;
  const runs = () => [ob.cribRun, ...ob.runs()];
  const name = (x) => {
    if (x === null || x === undefined || x === 'cursor') return x ?? null;
    const o = other(x);
    if (o !== undefined) return o;
    if (x === ob.case.s || x === 'case') return 'case';
    if (x === ob.case.door.s) return 'door';
    for (const i of [0, 1]) if (closet(i) && x === closet(i).s) return `closet${i}`;
    const i = toys.indexOf(x);
    if (i >= 0) return `toy${i}`;
    if (typeof x === 'string') {
      for (let k = toys.length - 1; k >= 0; k--) if (toys[k].id === x && ob.run.beh[x]?.s === toys[k]) return `toy${k}`;
      return x === 'runAndSlide' || runs().some((r) => x in r.props) ? 'prop' : x;
    }
    return 'prop';
  };
  const value = (x) => (x !== null && typeof x === 'object' && 'interested' in x ? ['ledge', ...x.rect]
    : Array.isArray(x) || ArrayBuffer.isView(x) ? Array.from(x, value)
      : x === null || x === undefined || typeof x === 'object' || typeof x === 'string' ? name(x) : x);
  const one = (t, run) => ({ rect: [...t.rect], z: t.z,
    player: t.player ? [t.player.cur, Array.from(t.player.stack.data.slice(t.player.stack.cursor, t.player.stack.count))] : null,
    vars: Object.fromEntries(Object.entries(t.vars).map(([k, v]) => {
      const l = k === 's367C' && v !== null && v !== undefined ? run?.ledges?.find((q) => q[0] === v) : null;
      return [k, k === 's367C' && v !== null && v !== undefined ? ['ledge', ...(l ? l[1] : [null])] : k === 'hosted' ? null : value(v)];
    })),
    hosted: (t.vars.hosted ?? []).filter((q) => q !== null).map(name) });
  const gone = () => { for (const [p, what] of side.log) if (what === 'freed') freed.add(p); };
  const namesIn = (l) => l.filter((p) => p !== null).map(name).filter((n) => n !== 'prop' && n !== 'cursor');
  const state = () => {
    gone();
    const c = ob.case, u = getCursor(ob.current.run), cl = {};
    for (const i of [0, 1]) {
      const q = closet(i);
      if (q) cl[`closet${i}`] = { rect: q.s.rect, z: q.s.z, buttons: q.buttons, bstate: q.bstate, press: q.press, out: q.out.map(Number),
        tick: q.tick, scroll: q.scroll, area: q.area, dirty: q.dirtyRect, cw: [q.cw, q.ch], cells: q.cells, countdown: q.countdown,
        put_back: q.putBack, badges: q.badges, entries: q.entries.map((e) => e.id), sid: q.sid };
    }
    const exe = ob.areas.some((a) => a.name === 'Playpen' && a.run);
    const out = { shl: [ob.shl.f274, Number(ob.shl.f2B ?? 0), ob.shl.f368],
      ...(exe ? { fill: Number(ob.current.name === 'Screen Saver' && !ob.ssv.f9), hidden: Number(ob.cursorHidden) } : {}), toys: Object.fromEntries(toys.map((t, i) => {
      if (freed.has(t)) return [`toy${i}`, null];
      const d = one(t, CS.ownerRun(ob, t));
      d.sid = t.sid ?? 0;
      d.away = t.vars.in_case && 'away_frame' in t.vars ? t.vars.away_frame : null;
      if (t.ballz) d.fudge = FUDGERS.map((j) => t.ballz.vm.fudgers[j]).map((f) => [f.value, f.target]);
      return [`toy${i}`, d];
    })),
    case: { ...one(c.s, ob.run), size: c.size, buttons: c.buttons, bstate: c.bstate, press: c.press, out: c.out.map(Number), icons: c.icons,
      toyz: c.toyz, slot: [c.slotW, c.slotH], slots: c.slotRects, points: c.slotPoints, ledge: c.ledge, eopen: c.hostState, sid: c.sid,
      shelf: c.s.vars.hosted.map(name), door: c.door.s.rect, doorstate: c.door.state },
    closets: cl, current: ob.current.name, areas: Object.fromEntries(ob.areas.filter((a) => a.run).map((a) => [a.name, namesIn(a.run.area)])),
    crib: namesIn(ob.crib), rand: ob.rng.s, f49C: ob.shl.f49C ?? 0, wiggle: [u.f3C68, ...u.samples, u.f3CBC, u.f3CC0, u.f3CC4] };
    return JSON.parse(JSON.stringify(out));
  };
  const events = () => {
    gone();
    const e = [];
    for (const [p, what, a] of side.log) {
      const w = name(p);
      if (what === 'sound') e.push(['sound', w ?? 'prop', ...[...a, ...[false, 100, 0, 0].slice(a.length - 1)].map(Number)]);
      else if (what === 'sound_global') e.push(['global', a[0]]);
      else if (what === 'sound_file') e.push([what, w, a[0].split('/').pop(), ...a.slice(1)]);
      else if (what === 'cursor.playSoundIndex') e.push(['sound', 'cursor', a[0], 0, 100, 0, 0]);
      else if (what === 'cursorFoley') e.push([what, a[0]]);
      else if (what === 'petEventFrom') e.push(['event', a[0], w ?? 'empty', name(a[1])]);
      else if (what === 'petEvent' || what === 'pet event') e.push(['event', a[0], a.length > 1 ? name(a[1]) ?? 'prop' : w, 'empty']);
      else if (what === 'sound_stop' || what === 'stopSound') e.push(['stop']);
      else if (what === 'XSoundStopAll') e.push(['stopall']);
      else if (what === 'sound_stop_all' || what === 'sound_stop_mine') e.push([what.replace('sound_', '').replace('_', '')]);
      else if (!QUIET.includes(what) && !(what === 'toy' && INNER.includes(a[0]))) e.push([what, w, ...a.map(value)]);
    }
    side.log = [];
    return JSON.parse(JSON.stringify(e));
  };
  return { state, events, name, gone };
}

let pal = null, itable = null;
export async function sessionLive(c) {
  patch();
  if (!pal) { pal = loadGamePalette(await io.fetchJson('palette.json')); itable = buildITable(pal); }
  const out = [], only = [...FIXED, ...(c.area ? [c.area].flat() : [])];
  for (const ses of c.sessions) {
    side = { toys: [], log: [], rng: null, loading: true };
    const reg = new Registry(ses.registry);
    const ob = await Oberon.create(io, { seed: ses.seed, registry: reg, product: c.product, only, stage: null, pal, itable });
    side.loading = false;
    ob.rng.s = side.rng;
    for (const r of [ob.cribRun, ...ob.runs()]) {        // (Mouse put itself in its first area)
      for (const [k, b] of Object.entries(r.beh)) if (b.constructor.name === 'Mouse') { delete r.beh[k]; delete r.props[k]; r.area = r.area.filter((q) => q.id !== k); }
    }
    ob.shl.f385 = 0;
    ob.pending = ob.current;
    for (const r of [...ob.runs(), ob.cribRun]) r.clock = () => clockAt(ob.tick);
    const w = words(ob, side);
    out.push([w.state(), w.events()]);
    for (const ops of ses.ops) {
      for (const [k, ...a] of ops) {
        if (k === 'goto') ob.goToAreaByName(a[0]);
        else if (k === 'command') ob.command(a[0]);
        else if (k === 'rpress') ob.run.press(a[0], a[1], 'right');
        else if (k === 'rrelease') ob.run.release(a[0], a[1], 'right');
        else ob.run[k](...a);
      }
      ob.step();
      out.push([w.state(), w.events()]);
    }
    if (c.cut && c.cut !== 'start' && ses === c.sessions.at(-1)) break;
    ob.shl.f2D = 1;
    ob.killOberon();
    out.push([{ saved: JSON.parse(JSON.stringify(Object.fromEntries(reg.values))) }, []]);
  }
  return out;
}
