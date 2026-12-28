// JS side of tools/emu_filters.py (the goal choice): the faithful version's Filters, pet functions and
// GoalManager on a mock pet that answers from the case's dictionary, as the Python side's Mock does.
import '../faithful/sceneanim.js';    // first: the toy modules import each other in a circle
import { Brain, GOAL_FILTERS } from '../faithful/petbrain.js';
import { DataValue, RelationshipRange, Relationship } from '../faithful/goalfilters.js';
import * as GM from '../faithful/goalmanager.js';
import { MsvcRand } from '../faithful/petmath.js';
import { Match, AdjMatch } from '../faithful/spritesearch.js';

const PETS = ['pet', 'pet2', 'pet3'];
const out = (n) => (n === 'empty' || n === 'null' ? null : n);
const TOK = { pet: 'tok', pet2: 'gid2', pet3: 'gid3' };
class Missing extends Error {}

function norm(v) {
  if (v === null || v === undefined) return 'empty';
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof DataValue) return [v.value, v.spread];
  if (v instanceof RelationshipRange) return [v.lo1, v.lo2, v.hi1, v.hi2, v.mode];
  if (v instanceof Match) return [v.kind, ...v.adjs.map((a, i) => [a, v.tests[i], v.values[i]])];
  if (Array.isArray(v)) return v.map(norm);
  if (typeof v === 'object' && 'id' in v) return v.id;                 // the sprites of tools/emu_dllplans.mjs
  return v;
}
// json.dumps of the arguments
const dumps = (v) => (Array.isArray(v) ? `[${v.map(dumps).join(', ')}]` : JSON.stringify(v));

// own properties shadow Brain's methods and accessors
export function mock(c, names, real = []) {
  const draws = new RegExp(names.draws);
  const b = Object.create(Brain.prototype), rng = new MsvcRand(c.seed), log = [], count = new Map();
  let n = 0;
  const own = (k, value) => Object.defineProperty(b, k, { value, writable: true, configurable: true });
  const kinds = Object.fromEntries(Object.values(names.ret));
  function ask(name, ...a) {
    const args = a.map(norm);
    if (name === 'my_get1_alpo_by_adj' && args[1] === 0) args[1] = 'empty';
    log.push([n, name, args]);
    const key = name + dumps(args), kind = kinds[name];
    let i = count.get(key) || 0;
    count.set(key, i + 1);
    if (kind === 'v') return null;
    if (name === 'get_adj_value_of' && args[0] === 'empty') return args[1] === 21 ? 50 : args[1] === 22 ? 0 : -1;
    if (name === 'get_adj_value_of' && args[1] === 1 && PETS.includes(args[0])) return c[`species${args[0].slice(3)}`];
    if (name === 'get_grabbing_of' && args[0] === 'empty') return null;
    const lst = c.ans[key] || [];
    if (!draws.test(name)) i = 0;
    if (i >= lst.length) throw new Missing(key + (i ? ` (call ${i + 1})` : ''));
    const r = lst[i];
    if (kind === 'b') return !!r;
    if (kind === 'S') return out(r);
    if (kind === 'R') return new Relationship(...r);
    if (kind === 'D') { const d = new DataValue(r[0], 0); d.offset = r[1]; return d; }
    return Array.isArray(r) ? r.map((q) => (Array.isArray(q) ? [...q] : q)) : r;
  }
  for (const [js, [name]] of Object.entries(names.ret)) if (!real.includes(js)) own(js, (...a) => ask(name, ...a));
  for (const [js, name] of Object.entries(names.own)) if (!real.includes(js)) own(js, (...a) => ask(name, 'pet', ...a));
  const pet = (sp) => PETS.includes(sp), sp2 = (sp) => c[`species${sp.slice(3)}`];
  const goals = Array.from({ length: 109 }, (_, index) => ({ index }));
  const fields = {
    sprite: 'pet', cursorSprite: 'cursor', f4AF0: 'point', newborn: !!c.newborn, infant: !!c.infant, adult: !!c.adult,
    adjSpecies: c.species, shl: { b2B: c.shl2b, f274: c.shl274 }, rng: { rand() { n++; return rng.rand(); } }, toys: [],
    gm: { activeGoalToken: () => ({ goal: c.tok, sp1: out(c.toksp1) }), getCurrentGoalOf: (...a) => ask('get_current_goal_of', ...a) || null,
      didGoalRecently: (...a) => ask('did_goal_recently', ...a), registry: { goalCount: () => 109, goal: (i) => goals[i] } },
    shl30: () => c.shl30, shl2b: () => c.shl2b, shl2b0: () => c.shl2b0, cursorF3cc4: () => c.f3CC4, petzinfoF5bb8c: () => c.f5BB8C,
    getIsNewborn: () => !!c.newborn, getIsInfant: () => !!c.infant, getIsAdult: () => !!c.adult,
    getIsNewbornOf: (sp) => pet(sp) && !!c[`newborn${sp.slice(3)}`], getIsPetzOf: pet, isThisAPet: pet,
    getIsCatz: () => c.species === 0, getIsDogz: () => c.species === 1,
    getIsCatzOf: (sp) => pet(sp) && sp2(sp) === 0, getIsDogzOf: (sp) => pet(sp) && sp2(sp) === 1,
    getNameOf: (sp) => (sp !== null && c.sink === sp ? 'Sink' : ''), activeGoalIdOf: (sp) => c[TOK[sp]],
    getAllToys: (sp = null, recurse = false) => ask(recurse ? 'get_all_toys_everywhere' : 'get_all_toys', sp),
    findPetByDependentId: (i) => ({ 3: 'pet', 5: 'pet2', 7: 'pet3' }[i] ?? null), gCasePtr: () => 'case',
    ...Object.fromEntries(['f4904', 'f3E20', 'f3E08', 'f3ED9', 'f3EA4'].map((k) => [k, c[k]])),
  };
  for (const [k, v] of Object.entries(fields)) own(k, v);
  return { b, ask, log, draws: () => n };
}

// -> [result, log, draws]; `f` returns the result
function run(m, f) {
  let r;
  try { r = f(m.b); } catch (e) { if (!(e instanceof Missing)) throw e; r = [`asks ${e.message}`]; }
  return [r, m.log, m.draws()];
}

export const filterHandlers = {
  finders({ names, cases }) {
    return cases.map(([name, kinds, c]) => {
      const m = mock(c, names, [name]);
      m.b.gm.goals = c.slots.map(([goal, priority, a, b]) => ({ goal, priority, sp1: out(a), sp2: out(b) }));
      const args = c.args.map((v, i) => {
        const k = kinds[i];
        if (k === 'S' || k === 'P') return out(v);
        if (k === 'R') return new RelationshipRange(...v);
        if (k === 'M') return new AdjMatch(0, v);
        return k === 'b' ? !!v : v;
      });
      return run(m, (b) => [norm(b[name](...args))]);
    });
  },
  filters({ names, cases }) {
    return cases.map(([gid, c]) => {
      if (!GOAL_FILTERS[gid]) return [['no JS Filter'], [], 0];
      return run(mock(c, names), (b) => {
        const sp1 = out(c.sp1), sp2 = out(c.sp2), w = GOAL_FILTERS[gid](b, c.ctx, c.event, sp1, sp2);
        if (w === null || w[0] === 0) return [0];
        return (w.length === 2 ? [w[0], w[1], sp1, sp2, -1, -1, -1] : w).map((x, i) => (x !== GM.NULL ? norm(x) : c['sp' + (i - 1)] === 'null' ? 'empty' : 'null'));
      });
    });
  },
};

// tools/emu_goalpick.py: the operations of faithful/goalmanager.js on a GoalManager filled from the case
const camel = (n) => n.replace(/_([a-z0-9])/g, (_, x) => x.toUpperCase());
filterHandlers.goalpick = ({ names, now, ops, results, tok, pt, req, cases }) => {
  const isSp = (n) => n.startsWith('sp');
  const js = (n) => camel(n);
  const fill = (o, fields, vals) => { fields.forEach((n, i) => { o[js(n)] = isSp(n) ? out(vals[i]) : vals[i]; }); return o; };
  const take = (o, fields) => fields.map((n) => norm(o[js(n)]));
  const dump = (s) => [take(s, tok), take(s.pt, pt)];
  return cases.map(([name, c]) => {
    const m = mock(c, names), { b, ask } = m;
    const own = (k, value) => Object.defineProperty(b, k, { value, writable: true, configurable: true });
    const filt = (gid) => (pet, ctx, ev, s1, s2) => {
      const r = ask('filter', gid, ctx, ev, s1, s2);
      return r[0] === 0 ? null : [r[0], r[1], out(r[2]), out(r[3]), ...r.slice(4)];
    };
    const goals = GM.GOAL_BYTES.map((bytes, i) => new GM.GoalEntry(i, `${i}`, bytes, c.goals.includes(i) ? filt(i) : null,
      (pet, t) => { [t.status, t.pt.plan] = ask('execute', i, t.status); }));
    const plans = Array.from({ length: 111 }, (_, i) => new GM.PlanEntry(i, `${i}`,
      (pet, p) => { p.status = ask('plan_execute', i, p.status, p.step); }));
    const gm = new GM.GoalManager(new GM.Registry(goals, plans), () => now);
    own('gm', gm);
    gm.pet = b;
    gm.savedTime = 5; gm.processing = !!c.processing;
    c.stack.forEach(([t, p], i) => { fill(gm.goals[i], tok, t); fill(gm.goals[i].pt, pt, p); });
    gm.todo = c.todo.map((q) => fill(new GM.GoalRequestToken(), req, q));
    const fields = { pet: null, ev() {}, petzinfo: { f1C: c.f1C, f44: now - c.f44 }, shl: { b2B: c.shl2b, f274: c.shl274, f4D8: c.f4D8 },
      userGrabSprite: out(c.grab), f3B8C: 'toy1', f3B90: 5, f3F08: 'toy1', f4B9A: 0,
      attitudeTowardsGoal: (t) => ask('attitude_towards_goal', take(t, tok.slice(0, 6))) };
    for (const k of ['f3310', 'f338C', 'f3388', 'f3389', 'f3CE8', 'f3EF8']) fields[k] = c[k];
    for (const [k, v] of Object.entries(fields)) own(k, v);
    const args = c.args.map((v, i) => {
      const k = ops[name][i];
      return k === 'S' ? out(v) : k === 'T' ? fill(new GM.GoalToken(), tok, v) : k === 'p' ? gm.goals[0].pt : k === 'b' ? !!v : v;
    });
    return run(m, () => {
      const f = js(name), r = f in gm ? gm[f](...args) : GM[f](b, ...args), kind = results[name];
      return [kind === 'b' ? (r ? 1 : 0) : kind === 'slot' ? gm.goals.indexOf(r) : 0, gm.goals.map(dump), dump(gm.saved), gm.savedTime,
        gm.todo.map((q) => take(q, req)), gm.history.map((h) => [...h]),
        [norm(b.f3B8C), b.f3B90, norm(b.f3F08), ...[b.f4B9A, b.f3388, b.f3389].map(Number), b.f3CE8]];
    });
  });
};
