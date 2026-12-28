// The JS side of tools/emu_toys.py (toybody): a case's input played on faithful/sceneanim.js, the state and the
// events after each tick in the same words.  Run by tools/emu_js.mjs (kind 'toyLive').
import { readFile } from 'node:fs/promises';
import { SceneRun } from '../faithful/sceneanim.js';
import { defaultState } from '../faithful/scene.js';

const ROOT = new URL('../data/', import.meta.url);
const read = async (p, enc) => {
  for (let k = 0; ; k++) {
    try { return await readFile(new URL(p, ROOT), enc); } catch (e) {
      if (e.code !== 'UNKNOWN' || k === 6) throw e;
      await new Promise((r) => setTimeout(r, 100 << k));
    }
  }
};
export const io = { fetchBuf: async (p) => { const b = await read(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  fetchJson: async (p) => JSON.parse(await read(p, 'utf8')) };

export async function toyLive(c) {
  const { r, rec } = await toyRun(c);
  return play(r, c, rec);
}

// the emptied Family Room with the case's toys
export async function toyRun(c) {
  const r = await SceneRun.create(io, 'Family_Room');
  r.dllGoals = undefined;             // the area's own goals: its RealInitArea never ran here
  for (const n of [c.toy, ...c.with.map((q) => q[0])]) await r.loadToy(io, n);
  r.mod = null;
  r.sc = { ...r.sc, adjRegion: [...(r.sc.adjRegion ?? []), ...c.garden] };
  r.area = []; r.toys = []; r.props = {}; r.beh = {}; r.ledges = []; r.vars = {};
  r.crib.length = 0; r.events.length = 0;
  r.rng.s = c.seed;
  const rec = recorder(r);
  r.tick = 0;
  r.clock = () => clockAt(r.tick);
  const t = r.dllNew(c.toy, c.index);
  r.initToy(t, c.first);
  r.placeToy(t, ...c.at);
  for (const [n, at, k = 0] of c.with) {
    const q = r.dllNew(n, k);
    r.initToy(q, true);
    r.placeToy(q, ...at);
  }
  return { r, rec };
}

export const clockAt = (tick) => { const n = 11 * 3600 - 3 + Math.floor(tick / 17); return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]; };

// A playscene with its own code (tools/emu_scenes.py, scenebody): no session, no first toys, no host pet
export async function sceneLive(c) {
  const sc = await io.fetchJson(`scenes/${c.scene}.json`), st = defaultState(sc);
  if (c.bareChoices) st.choices = {};
  st.choices = { ...st.choices, ...c.choices };
  const was = SceneRun.prototype.realFillOnce;
  let r, rec = null;
  SceneRun.prototype.realFillOnce = function () {        // the last step before the DLL's own code
    rec = recorder(this);
    this.clock = () => clockAt(this.tick);
    // createHostCharacter 0x00529AC0 answers null there; its one way out before any draw is "No Hosts in Scene"
    Object.defineProperty(this, 'session', { get: () => (new Error().stack.includes('createHostCharacter') ? { shl: { f384: true } } : null) });
  };
  try { r = await SceneRun.create(io, c.scene, { st, seed: c.seed, sc }); } finally { SceneRun.prototype.realFillOnce = was; }
  for (const id of c.props) rec.toys.push(r.props[id] ?? r.area.find((p) => p.id === id) ?? r.crib.find((p) => p.id === id));
  r.fixZOrder(true);
  const own = () => Object.fromEntries(Object.entries(r.vars).filter(([k, v]) => /^[ah][0-9A-F]{3}$/.test(k) && ['number', 'boolean'].includes(typeof v)));
  return play(r, c, { ...rec, state: () => ({ ...rec.state(), own: own() }) });
}

export function recorder(r, other = () => undefined) {
  const toys = [];
  let draws = 0;
  const real = r.rng.rand.bind(r.rng), init = r.initToy.bind(r);
  r.rng.rand = () => { draws++; return real(); };
  r.initToy = (t, first = true) => { toys.push(t); return init(t, first); };
  const name = (x) => {
    if (x === null || x === undefined) return null;
    if (x === 'cursor') return x;
    const o = other(x);
    if (o !== undefined) return o;
    const i = toys.findIndex((t) => t === x || t.id === x);
    return i >= 0 ? `toy${i}` : typeof x === 'object' ? x.id : String(x);
  };
  const value = (x) => (x !== null && typeof x === 'object' && 'interested' in x ? ['ledge', ...x.rect] : Array.isArray(x) || ArrayBuffer.isView(x) ? Array.from(x, value)
    : x === null || x === undefined || typeof x === 'object' || typeof x === 'string' ? name(x) : x);
  const freed = new Set(), rectOf = (id) => ['ledge', ...r.ledges.find((q) => q[0] === id)[1]];
  const INNER = ['fudgers.resetAll', 'setEyesTarget'], SKIP = ['delete', 'freed', 'addLedges', 'remLedges', 'shellRequest', 'popupMenu'];
  const FIELD = /^[a-z][0-9A-F]{4}$|^(physical|moved|clipable|grab_curs|adj)$/;
  const state = () => {
    for (const e of r.events) if (e[2] === 'freed') freed.add(e[1]);
    return {
      toys: Object.fromEntries(toys.map((t, i) => [`toy${i}`, freed.has(t.id) ? null : { rect: [...t.rect], z: t.z,
        player: t.player ? [t.player.cur, Array.from(t.player.stack.data.slice(t.player.stack.cursor, t.player.stack.count))] : null,
        vars: Object.fromEntries(Object.entries(t.vars).filter(([k, v]) => FIELD.test(k) || typeof v === 'number' || typeof v === 'boolean' || (Array.isArray(v) && typeof v[0] === 'number')).map(([k, v]) => [k,
          k === 's367C' && v !== null && v !== undefined ? rectOf(v) : value(v)])),
        hosted: (t.vars.hosted ?? []).filter((q) => q !== null).map(name) }])),
      area: r.area.map(name), crib: r.crib.map(name), rand: r.rng.s, draws };
  };
  const events = () => {                                 // the recorder's words, as emu_toys.py PySide.events
    const e = [];
    for (const [, who, what, a0] of r.events) {
      const a = value(a0 ?? []), w = name(who);
      if (what === 'sound') e.push(['sound', w, ...[...a, ...[false, 100, 0, 0].slice(a.length - 1)].map(Number)]);
      else if (what === 'sound_global') e.push(['global', a[0]]);
      else if (what === 'sound_stop') e.push(['stop', a[0]]);
      else if (what === 'sound_file') e.push([what, w, a[0].split('/').pop(), ...a.slice(1)]);
      else if (what === 'cursor.playSoundIndex') e.push(['sound', 'cursor', a[0], 0, 100, 0, 0]);
      else if (what === 'petEventFrom') e.push(['event', a[0], w, a[1]]);
      else if (what === 'petEvent' || what === 'pet event') e.push(['event', a[0], w, 'empty']);
      else if (what === 'sound_stop_all' || what === 'sound_stop_mine') e.push([what.replace('sound_', '').replace('_', '')]);
      else if (!SKIP.includes(what) && !(what === 'toy' && INNER.includes(a[0]))) e.push([what, w, ...a]);
    }
    r.events.length = 0;
    return e;
  };
  return { toys, state, events, name };
}

export function play(r, c, { toys, state, events }, more = {}) {
  const out = [[state(), events()]];
  for (const ops of c.ops) {
    for (const [k, ...a] of ops) {
      if (more.ops?.[k]) more.ops[k](...a);
      else if (k === 'rpress') r.press(a[0], a[1], 'right');
      else if (k === 'rrelease') r.release(a[0], a[1], 'right');
      else if (k in r && !['set', 'used', 'foley', 'velocity', 'float'].includes(k)) r[k](...a);
      else {
        const q = toys[a[0]], b = r.beh[q.id];
        if (k === 'used') b.setUsed(r, q, a[1] === null ? null : toys[a[1]]);
        else if (k === 'foley') b.foley(r, q, a[1], a[2]);
        else if (k === 'velocity') b.setVelocity(q, a[1], a[2]);
        else if (k === 'float') b.doFloatCarpet(r, q);
        else if (k === 'set') q.vars[a[1].split('@')[0]] = a[2];
        else throw new Error(k);
      }
    }
    more.before?.();
    r.step();
    out.push([state(), events()]);
  }
  return out;
}
