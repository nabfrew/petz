// The JS side of tools/emu_plans.py (planbody): faithful/'s plan bodies on the same fake world, the answers
// from the same hash.  `spec` holds emu_plans.py's tables; -> [log, {changed}, rand] per case, or a string
// (what the fake world lacks).
import { PLANS, GOAL_EXECUTES, STATES, Brain } from '../faithful/petbrain.js';
import '../faithful/hostchar.js';
import { GoalToken, NULL, rand2 } from '../faithful/goalmanager.js';
import { MsvcRand } from '../faithful/petmath.js';
import { Personality, DataValue } from '../faithful/personality.js';
import { callMethod } from './emu_methods.mjs';
import { doorWorld } from './emu_petdoor.mjs';
import { stateWorld, stateValue } from './emu_states.mjs';
import { dllWorld } from './emu_dllplans.mjs';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function mix(s) {
  let h = 0xFFFFFFFF;
  for (let i = 0; i < s.length; i++) h = CRC[(h ^ s.charCodeAt(i)) & 0xFF] ^ (h >>> 8);
  h = Math.imul(~h, 0x2C1B3C6D);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297A2D39);
  return (h ^ (h >>> 15)) >>> 0;
}

const BALLSTATE = { heading: '32DC', rot: '31F8', tilt: '31FC', roll: '3200', head: ['320C', '3210', '3214'] };
const VM = { swing: '3364', lookMode: '3240', f3230: '3230', headTrackMode: '3044', dialog: '1D8', cueMain: '3068', startPose: '302C', headTrackAcuteness: '303C', f214: '214' };   // the ScriptSprite part's fields

class Left extends Error {}
const canon = (k) => k.replaceAll('_', '').toLowerCase();
const ATTR = { '3C': 'f3C', stepticks14: 'stepTicks14', stepticks: 'stepTicks' };
const TOK = ['goal', 'sp1', 'sp2', 'a28', 'a2c', 'a30', 'status', 'priority', '3C', 'pt.plan', 'pt.sp1', 'pt.sp2', 'pt.a28', 'pt.a2c',
  'pt.a30', 'pt.status', 'pt.step', 'pt.ticks14', 'pt.stepticks14', 'pt.ticks', 'pt.stepticks', 'pt.goto', 'pt.sp3', '134', '138', '139', '13C'];

export function planBody({ spec, consts, cases }) {
  if (spec.EXTRA) Object.assign(VM, { cueLayer: '306C', reverseHeadTrack: '3048' });
  const { END, STATE_NEAR, STATE_PET, STATE, OWN_PORT, SPR, GOAL, GOALF, NOW, TIME, ATTITUDE, DOOR, PCT, PETS, TOYS, ALIAS, DEFAULTS, HOLDERS, EVENTS, HAND, LOG_ONLY, DOM, FDOM, FBYTE, FPTR, PTDW, PTB, SHL, SCREENS, PET1, PET2, TOKEN_SP, NO_CURSOR, ASLEEP, FIELDS, XS, YS, TABLES, slots } = spec;
  const FBOOL = [0, 1], YN = [0, 0, 1];
  const tokNames = [...TOK, ...[...PTDW, ...PTB].map((k) => 'pt.' + k)];
  return cases.map((c) => {
    const pick = (key, dom) => dom[mix(c.seed + '|' + key) % dom.length];
    const point = (key) => [pick(key + '|x', XS), pick(key + '|y', YS)];
    let tick = 0;
    const str = (v) => (Number.isInteger(v) || typeof v === 'string' ? String(v) : 'float' + v);
    function value(name, recv, args) {
      if (spec.EXTRA) {
        const v = stateValue(spec.EXTRA, { pick, tick: () => tick, state: c.plan - STATE, plain: plainValue }, name, recv, args);
        if (v !== undefined) return v;
      }
      return plainValue(name, recv, args);
    }
    function plainValue(name, recv, args) {
      const ret = slots[name][0];
      if (name === 'gethorizonat') { recv = 'area'; args = args.slice(0, 1); }
      if (name === 'gethasclimbablewalls') recv = 'area';
      if (name === 'getpetbiorhythm2') recv = 'me';
      const key = `${name}|${recv}|${args.map(str).join(',')}` + (tick && !spec.STEADY.includes(name) ? '@' + tick : '');
      if (name === 'getaffinity') return [pick(key, FBOOL), [pick(key + '|0', FBOOL), pick(key + '|1', PCT)]];
      if (name === 'getspriterelationship') {
        return [pick(key + '|0', [0, 24, 25, 26, 49, 50, 51, 74, 75, 76, 100]), pick(key + '|4', FBOOL), pick(key + '|8', FBOOL), pick(key + '|C', PCT)];
      }
      if (name === 'getpetdoor') return pick(key, ['none', 'door', 'door', 'door']);
      if (name === 'getanglebetweensprites2' && args.includes('none') && args.includes(recv)) return 0;
      if (name === 'getischrz') return Number(PETS.includes(recv) || recv === 'mouse');
      if (name === 'getispetz') return Number(PETS.includes(recv));
      if (name === 'getismice') return Number(recv === 'mouse');
      if (name === 'canisnaghang') return 1;
      if (name === 'getadjvalue' && args[0] === 1) return pick(`${name}|${recv}|${args.join(',')}`, [0, 1]);
      if ((name === 'getrooted' || name === 'getspeed') && ['cursor', 'case', 'point', 'point2'].includes(recv)) return 0;
      if (name === 'isthisapet') return PETS.includes(args[0]) ? 1 : 0;
      if (name === 'isthisamouse') return args[0] === 'mouse' ? 1 : 0;
      if (recv === 'none' || (args[0] === 'none' && ret === 'b') || (HOLDERS.includes(name) && args.length === 1 && args[0] === 'none')) {
        if (ret === 'b' || ret === 'i' || ret === 'd') return 0;
        if (ret === 's') return 'none';
      }
      const base = { mapfromuball: 1000, mapfromuaction: 3000, mapfromuneutral: 4000 }[name];
      if (base !== undefined) return base + args[0] + 10000 * (PETS.includes(recv) ? PETS.indexOf(recv) : 3);
      if (ret === 'pt') return point(key);
      if (ret === 'bpt') return pick(key, FBOOL) ? point(key) : null;
      if (ret === 'rect') {
        const [x, y] = point(key);
        return [x, y, x + pick(key + '|w', [20, 100, 200]), y + pick(key + '|h', [20, 80, 150])];
      }
      if (ret === 'b') return pick(key, FBOOL);
      return pick(key, DOM[name] ?? (ret === 's' ? SPR : consts));
    }
    const stateOf = (n, what) => {
      const near = STATE_NEAR[c.plan] ?? [];
      return pick(`state|${n}|${what}`, near.length ? [...near, 0, 1, 0x13, 0x34, 9, 0xA] : [0, 1, 9, 0xA, 0x34, 0x10, 0xD, 0x11, 0x30, 0x2C, 0x3A, 0x3B, 0x22, 0x20]);
    };
    const field = (n, off) => pick(`field|${n}|${off}`, spec.EXTRA?.toy[c.plan - STATE]?.[off] ?? (off === '4B20' && spec.TOY_SP1.includes(c.plan) ? spec.ONLY_TOY : STATE_PET[off]?.includes(c.plan) ? ['pa', 'pb'] : FPTR[off] ?? (FBYTE.includes(off) ? FBOOL : FDOM[off] ?? consts)));
    const token = (t, off) => {
      if (c.plan === STATE + 9 && off === 'goal') return pick(`token|${t}|${off}`, ASLEEP);
      if (c.plan === 0x5F && off === 'sp1') return pick(`token|${t}|${off}`, NO_CURSOR);
      if (off === 'sp1' && spec.TOY_SP1.includes(c.plan)) return pick(`token|${t}|${off}`, spec.ONLY_TOY);
      const pet = off === 'sp1' ? PET1 : off === 'sp2' ? PET2 : [];
      return pick(`token|${t}|${off}`, PTB.includes(off) ? FBOOL : pet.includes(c.plan) && t.startsWith('me') ? ['pa', 'pb'] : TOKEN_SP[off] ?? consts);
    };
    const shl = (off) => pick('shl|' + off, SHL[off]);
    const screen = pick('screen', SCREENS);

    const log = [];
    let draws = 0;
    const rng = new MsvcRand(c.seed);
    const real = rng.rand.bind(rng);
    rng.rand = () => { draws++; return real(); };
    const lack = (o, what) => new Proxy(o, { get(t, k) { if (k in t) return t[k]; throw new Left(`${what}.${String(k)}`); } });
    const sp = { none: null, cursor: 'cursor', case: 'case' };
    for (const n of [...PETS, ...TOYS]) sp[n] = { id: n, vars: { s3BD8: value('getspeed', n, []), rooted: !!value('getrooted', n, []) } };
    sp.mouse.mouse = true;
    for (const n of ['point', 'point2']) sp[n] = { id: n, vars: {}, place(x, y) { log.push(['setdrawpoint', n, x, y, draws]); } };
    const nm = (v) => (v === null || v === undefined ? 'none' : v === NULL ? 'null' : typeof v === 'object' ? v.id : v);

    const isNull = (key) => !!(c.null ?? pick('null' + key, [0, 0, 0, 1]));       // NULL, not g_EmptySprite (World.sprite)

    // the tokens (emu_plans.py token_init)
    const tok = {}, at = (t, k) => { const pt = k.startsWith('pt.'); const a = pt ? k.slice(3) : k; return [pt ? t.pt : t, ATTR[a] ?? (/^[a-z]/.test(a) ? a : 'f' + a)]; };
    const get = (t) => Object.fromEntries(tokNames.map((k) => { const [o, a] = at(t, k); return [k, /sp\d$/.test(k) ? nm(o[a]) : Number(o[a])]; }));
    for (const n of PETS) {
      const t = {};
      for (const k of ['a28', 'a2c', 'a30', 'priority', 'goal', 'sp1', 'sp2']) t[k] = token(n, k);
      t.status = 1; t['3C'] = 0;
      for (const [k, d] of Object.entries(GOALF)) t[k] = pick(`token|${n}|${k}`, d);
      for (const k of ['a28', 'a2c', 'a30', 'ticks14', 'stepticks14', 'goto', ...PTDW, ...PTB]) t['pt.' + k] = token(n + '.pt', k);
      const same = pick('samesprites', YN);
      for (const k of ['sp1', 'sp2']) t['pt.' + k] = same ? t[k] : token(n + '.pt', k);
      t['pt.sp3'] = 'none';
      t['pt.ticks'] = 14 * t['pt.ticks14']; t['pt.stepticks'] = 14 * t['pt.stepticks14'];
      if (n === 'me' && c.plan >= STATE) { t['pt.plan'] = token('me.pt', 'plan'); t['pt.step'] = token('me.pt', 'step'); t['pt.status'] = 1; }
      else if (n === 'me' && c.goal) {
        t.goal = c.plan - GOAL; t.status = c.step; t['3C'] = c.mode; t['pt.status'] = 1;
        t['pt.plan'] = token('me.pt', 'plan'); t['pt.step'] = token('me.pt', 'step');
      } else if (n === 'me') { t['pt.plan'] = c.plan; t['pt.step'] = c.step; t['pt.status'] = c.status; }
      else { t['pt.plan'] = token(n + '.pt', 'plan'); t['pt.step'] = token(n + '.pt', 'step'); t['pt.status'] = 1; }
      tok[n] = new GoalToken();
      for (const [k, v] of Object.entries(t)) { const [o, a] = at(tok[n], k); o[a] = v === 'none' && /sp[12]$/.test(k) && isNull(n + k) ? NULL : typeof v === 'string' ? sp[v] : v; }
    }
    const old = Object.fromEntries(PETS.map((n) => [n, get(tok[n])]));

    function ask(recv, name, args, k) {
      const a = [...args];
      if (name === 'makevocalsound') a.length = 1;       // (its second argument: `sp` is NULL, not g_EmptySprite)
      if (ALIAS[name]) {
        const [to, r] = ALIAS[name];
        name = to;
        if (r >= 0) recv = nm(a.splice(r, 1)[0]);
      }
      if (name === 'soundstopmine') { log.push([name, recv, draws]); return undefined; }   // no virtual slot
      if (!slots[name]) throw new Left(k);
      const [ret, kinds, does] = slots[name];
      let flat = a.flat().map((y) => (typeof y === 'boolean' ? Number(y) : typeof y === 'number' ? y : nm(y)));
      const d = DEFAULTS[name];
      if (d && flat.length < d.length) flat.push(...d.slice(flat.length));
      if (name === 'getpetbiorhythm2' && flat.length === 1) flat.unshift(recv);
      flat = flat.map((x, i) => (kinds[i] === 's' && x === 0 ? 'none' : x));
      if (does) log.push([name, recv, ...flat, draws]);
      if (ret === 'v') return undefined;
      const v = value(name, recv, flat);
      if (name === 'getspriterelationship') return { f0: v[0], f4: v[1], f8: v[2], fC: v[3] };
      if (name === 'getpetdoor') return v === 'door' ? { rect: [...DOOR] } : null;
      if (name === 'getonscreenifneeded') return [v !== null, v];
      return typeof v === 'string' ? sp[v] : ret === 'b' ? !!v : v;
    }
    const brains = {}, vmSets = {};
    let banner = null, hand, f368 = null;
    const byId = (n, i) => sp[PETS.find((p) => field(p, '3698') === i)] ?? null;
    const special = {
      screen: () => [...screen],
      ev(n, what, ...a) {
        if (what === 'ballz.showOrHideBall') log.push([EVENTS[what], a[0] === 'self' ? n : a[0], a[1], Number(a[2]), draws]);
        else if (what.startsWith('sprite.') && EVENTS[what]) log.push([EVENTS[what], nm(a[0]), ...a.slice(1), draws]);
        else if (what === 'fudger.alignOverSteps') {
          log.push(['setupalign', n, a[0], a[1], draws]);
          log.push(['alignoverstepsgo', n, a[0], a[2], draws]);
        } else if (EVENTS[what]) log.push([EVENTS[what], n, ...a.map((x) => (['settargetsprite', 'setused'].includes(EVENTS[what]) ? nm(x) : x)), draws]);
        else if (what === 'eyes') log.push(['eyes' + canon(a[0]), n, draws]);
        else if (what === 'vetRecord') log.push(['vetrecord', n, [...a[0]].reduce((v, ch) => v * 256 + ch.charCodeAt(0), 0), a[1], a[2], draws]);
        else if (HAND[what]) log.push([HAND[what], n, ...(what.startsWith('cur') ? a.map(Number) : []), draws]);
        else if (what === 'banner') [, banner] = a;
        else if (what === 'bannerEvent') banner = Math.floor(a[0] / 0x240);
        else if (what === 'fudger.setState') brains[n]['f' + (a[0] + 8).toString(16).toUpperCase()] = a[1];
        else if (!LOG_ONLY.includes(what)) throw new Left('ev ' + what);
      },
      shlbyte: (n, k) => shl(k.slice(1)),
      rand2: (n, lo, hi) => rand2({ rng }, lo, hi),
      setplanstepstatus: (n, v) => { log.push(['setplanstepstatus', n, v, draws]); },
      newstate: (n, v) => { log.push(['newstate', n, v, draws]); },
      setused: (n, s) => { log.push(['setused', n, nm(s), draws]); },
      setdrawrect: (n, r) => { if (c.plan !== STATE + 9) throw new Left('setDrawRect'); log.push(['setdrawrect', n, ...r.map(Number), draws]); },
      cued: (n, i) => ((brains[n].vm.cueMain >>> i) & 1) !== 0,
      spritetoken: (n, s) => (PETS.includes(nm(s)) ? field(nm(s), '3698') : 500 + [...TOYS, 'mouse', 'cursor', 'case', 'none'].indexOf(nm(s))),
      eyes(n, what) { log.push([what === 'resetEyelids' ? 'reseteyelids' : 'eyes' + canon(what), n, draws]); },
      popscript(n) {
        log.push(['popscript', n, draws]);
        const t = tick ? '@' + tick : '';
        return [!!pick('popscript' + t, FBOOL), pick('popscript|r' + t, [0, 1, 2, 3, 4, 5, 6, 7])];
      },
      casesprite: () => 'case',
      trytotargetanedge6(n, edge, flag) {
        const key = `edge6|${edge},${Number(flag)}`;
        return [pick(key, [0, 1, 2, 5, 6, 7]), point(key), pick(key + '|a', [-0x80, 0, 0x20]), pick(key + '|b', [0, 0x80])];
      },
      determinedistance: (n, p, q) => Math.floor(Math.hypot(p[0] - q[0], p[1] - q[1]) + 0.5),
      frame: () => NOW,
      timenow: () => TIME,
      findpetbydependentid: byId,
      findpetbyid: (n, i) => brains[PETS.find((p) => field(p, '3698') === i)] ?? null,
      gcaseptr: () => 'case',
      addgoalto(n, s, t) { brains[nm(s)].gm.addGoal(t); },
      getactivegoalof: (n, s) => (PETS.includes(nm(s)) ? tok[nm(s)] : null),
      vmsprite330c: (n) => brains[n].f330C,
    };
    const run = lack({ playpen: [...screen], vars: {}, case: 'case', session: null, banner: null,
      cursorSpriteState: { f3CC8: 0, f3CCC: null, vars: {}, xc: { shl: {}, jumpCutToCursor() {}, pushTransitionToNeutral() {} } } }, 'run');
    function gmOf(n) {
      const put = (what, ...a) => {
        log.push([what, n, ...a, draws]);
        if (what !== 'addgoal' && pick('replaced', YN)) tok[n].pt.plan = 0x7E;
      };
      return lack({
        activeGoalToken: () => tok[n],
        registry: { goal: () => { const v = pick('goal17|' + n, [null, 0, 0, 1]); return v === null ? null : { f17: v }; } }, planSuccess() { put('plansuccess'); }, planFailure() { put('planfailure'); },
        updatePlan(pt) { put('updateplan', pt.status, pt.step); pt.status = 1; },
        setupGoToStep(pt, step) { put('setupgotostep', step); pt.step = step | 1; pt.status = 1; },
        updateGoals() { log.push(['updategoals', n, draws]); },
        processing: !!pick('processing|' + n, FBOOL),
        setPlanStepStatus(v) { log.push(['setplanstepstatus', n, v, draws]); },
        setGoalProcessing(v) { log.push(['setgoalprocessing', n, v ? 1 : 0, draws]); },
        deleteGoal(i, show) { log.push(['deletegoal', n, i, show ? 1 : 0, draws]); },
        deleteAllGoalsBeyondIndex(i, force) { log.push(['deleteallgoalsbeyondindex', n, i, force ? 1 : 0, draws]); },
        printOutGoals() { log.push(['printoutgoals', n, draws]); },
        setActiveGoalStatus(v) { tok[n].status = v; },
        addGoal(t) { put('addgoal', t.goal, nm(t.sp1), nm(t.sp2), t.a28, t.a2c, t.a30, t.priority); },
      }, 'gm');
    }
    for (const n of PETS) {
      const own = { id: n, sprite: sp[n], rng, gm: gmOf(n), cursorSprite: 'cursor', vm: null,
        personality: new Personality(null, Array.from({ length: 41 }, (_, i) => new DataValue(pick(`attitude|${n}|${i}`, ATTITUDE))), []),
        petzinfo: lack({ f18: pick('petzinfo|18', PCT), f1C: pick('petzinfo|1C', PCT), f30: pick('petzinfo|30', [TIME, TIME - 86399, TIME - 86400, TIME - 200000]) }, 'petzinfo'),
        voice: pick('voice', [[], [NOW], [NOW - 14 * 7 - 13], [NOW - 14 * 8, NOW], [NOW - 14 * 40]]).map((frame) => ({ frame })),
        emotions: { addEmotion: (t) => { log.push(['addemotion', n, t.id, nm(t.sp1), nm(t.sp2), t.value, draws]); } },
        pet: lack({ run }, 'pet') };
      const vmSet = new Set();
      own.vm = new Proxy({}, {
        get(_, k) {
          if (k === 'env') return { shl30: shl('30') };
          if (['pushScriptElements', 'pushTransitionToNeutralPos', 'resetLayeredAction'].includes(k)) {
            return (...a) => { log.push([canon(k), n, ...a.filter((x) => x !== END).map(Number), draws]); };
          }
          if (k === 'nbs') {
            return new Proxy({}, { get(_, q) {
              const f = BALLSTATE[q];
              if (!f) throw new Left('nbs.' + String(q));
              return Array.isArray(f) ? f.map((x) => brains[n]['f' + x]) : brains[n]['f' + f];
            } });
          }
          if (k === 'layeredFramesRemaining') return (...a) => ask(n, 'getlayeredframesremaining', a, k);
          if (!VM[k] && typeof k === 'string' && slots[canon(k)]) return (...a) => ask(n, canon(k), a, k);   // a ScriptSprite method
          if (!VM[k]) throw new Left('vm.' + String(k));
          vmSet.add('f' + VM[k]);
          return brains[n]['f' + VM[k]];
        },
        set(_, k, v) {
          if (k === 'suppress' && v) { log.push(['supressnextautotransition', n, draws]); return true; }
          if (k === 'target') { if (c.plan === STATE + 9) log.push(['settargetsprite', n, nm(v), draws]); return true; }
          if (!VM[k]) throw new Left('vm.' + String(k));
          vmSet.add('f' + VM[k]);
          own['f' + VM[k]] = v;
          return true;
        } });
      vmSets[n] = vmSet;
      brains[n] = new Proxy(own, { get(t, k) {
        if (typeof k === 'symbol' || k in t) return t[k];
        const m = /^f([0-9A-F]{3,4})$/.exec(k);
        if (m) {
          const f = m[1], F = (l) => l.map((q) => field(n, q));
          if (f === '4B80') t[k] = F(['4B80', '4B84']);
          else if (f === '4B88') t[k] = F(['4B88', '4B8C', '4B90', '4B94']);
          else if (f === '4908') t[k] = F(['4908', '490C']);
          else if (['3CA0', '3CA8', ...(spec.EXTRA ? ['4974', '497C'] : [])].includes(f)) t[k] = F([f, (parseInt(f, 16) + 4).toString(16).toUpperCase()]);
          else if (f === '3CCC') t[k] = F(['3CCC', '3CD0']);
          else if (!FIELDS.includes(f)) throw new Left('field +0x' + f);
          else if ((f === '3EF8' || f === '3EE8') && field(n, f) === 'none') t[k] = 0;   // the port's 0 for nobody
          else t[k] = FPTR[f] ? sp[field(n, f)] : field(n, f);
          return t[k];
        }
        if (k === 'f3DD8Null') return isNull(n + '3DD8');
        if (k === 'shl30') return () => shl('30');
        if (k === 'adjSpecies') return value('getadjvalue', n, [1]);
        if (k === 'shl') {
          return new Proxy({}, { get: (_, q) => { if (!SHL[q.slice(1)]) throw new Left('shl.' + q); return shl(q.slice(1)); },
            set: (_, q, v) => { if (q === 'f368') { f368 = v; return true; } if (q !== 'f2C8') throw new Left(`shl.${q} =`); hand = v; return true; } });
        }
        if (k === 'newborn') return !!value('getisnewborn', n, []);
        if (k === '_other') return (s) => (s && PETS.includes(s.id) ? brains[s.id] : null);
        if (k === 'state') return () => stateOf(n, 'cur');
        if (k === 'toys') throw new Left('.toys');
        if (k === 'sm') return { cur: stateOf(n, 'cur'), next: stateOf(n, 'next'), baseNewState: (s) => { log.push(['basenewstate', n, s, draws]); } };
        if (k === 'bio') {
          const does = (what, i) => (v) => { log.push([what, n, i, v, draws]); };
          return Array.from({ length: 20 }, (_, i) => ({ getVal: () => value('getpetbiorhythm2', 'me', [n, i]), setVal: does('bioset', i),
            increment: does('bioincrement', i), decrement: does('biodecrement', i) }));
        }
        const name = canon(k);
        const tab = { catua: 'cat_ua', dogua: 'dog_ua', petsound: 'pet_sound', breedua: 'breed_ua' }[name];
        if (TABLES[tab]) return TABLES[tab];
        if (OWN_PORT.includes(name)) return (...a) => Brain.prototype[k].apply(brains[n], a);
        if (special[name]) return (...a) => special[name](n, ...a);
        if (name === 'shiftsprite') return (s, x, y) => { log.push(['shift', nm(s), x, y, draws]); };   // the held sprite's own Shift (vslot 0x10C)
        if (name === 'eyetracksprite1') return (sp) => ask(n, name, [sp], k);   // (its second argument is the port's own: NULL or g_EmptySprite)
        return (...a) => ask(n, name, a, k);
      } });
      sp[n].pet = { brain: brains[n] };
      brains[n].own = own;
      Object.defineProperty(own, 'f3B80', { get: () => brains[n].f3B8C, set: (v) => { brains[n].f3B8C = v; } });   // as faithful/petbrain.js
    }
    const doors = spec.DOORS ? doorWorld(spec.DOORS, { pick, value, field, sp, nm, log, brains, special, run, rng, PETS, SHL, draws: () => draws }) : null;
    const world = spec.EXTRA ? stateWorld(spec.EXTRA, { pick, value, field, sp, nm, log, brains, special, run, rng, PETS, TOYS, TIME, tok, point, state: c.plan - STATE, draws: () => draws }) : null;
    const dll = spec.TOY_SP1.includes(c.plan) ? dllWorld(c.plan, { pick, value, sp, nm, log, ask, special, run, rng, draws: () => draws }) : null;
    const changed = () => {
      const out = {};
      for (const n of PETS) {
        const g = brains[n].gm;
        if (!!g.processing !== !!pick('processing|' + n, FBOOL)) out[`${n}.processing`] = g.processing ? 1 : 0;
        for (const [k, v] of Object.entries(get(tok[n]))) if (v !== old[n][k]) out[`${n}.${k}`] = v;
        for (const [k, v] of Object.entries(brains[n].own)) {
          if (!/^f[0-9A-F]{3,4}$/.test(k)) continue;
          const off = parseInt(k.slice(1), 16);
          if (Object.values(VM).includes(k.slice(1)) && !vmSets[n].has(k)) { out[`${n}.${k}, set on the Brain, not its vm`] = v; continue; }
          (Array.isArray(v) ? v : [v]).forEach((x, i) => {
            const f = (off + 4 * i).toString(16).toUpperCase();
            const y = FPTR[f] && x === 0 ? 'none' : FPTR[f] || (x !== null && typeof x === 'object') ? nm(x) : x === null ? 0 : typeof x === 'boolean' ? Number(x) : x;
            if (!FIELDS.includes(f) || y !== field(n, f)) out[`${n}.${f}`] = y;
          });
        }
      }
      if (world) world.changed(out);
      if (dll) dll.changed(out);
      if (doors) hand = doors.hand();
      if (hand !== undefined) out['shl.2C8'] = nm(hand);
      if (f368 !== null) out['shl.368'] = f368;
      return out;
    };
    let ret;
    try {
      if (dll) dll.run(brains.me, c, tok.me);
      else if (c.method) ret = callMethod(brains.me, c, { sp, nm, area: brains.me, log });          // tools/emu_methods.mjs
      else if (c.ticks) {                                 // emu_plans.py World.ticks
        for (let k = 0, last = false; k < (c.stop ?? Infinity); k++) {
          const n = log.length;
          tick = k;
          if (k) { vmSets.me.add('f3068'); brains.me.own.f3068 = pick('cues@' + k, FDOM['3068']); }
          STATES[c.plan - STATE](brains.me, k === 0, last);
          log.push(['tick', k, changed()]);
          if (last) break;
          last = k >= c.ticks || log.slice(n).some((x) => x[0] === 'newstate' && x[1] === 'me');
        }
      } else if (c.plan >= STATE) STATES[c.plan - STATE](brains.me, c.step === 0, c.step === 2);
      else if (c.goal) GOAL_EXECUTES[c.plan - GOAL](brains.me, tok.me);
      else PLANS[c.plan](brains.me, tok.me.pt);
    } catch (ex) {
      return ex instanceof Left ? ex.message : String(ex.stack).split('\n').slice(0, 2).join(' ');
    }
    const out = changed();
    if (banner !== null) out.banner = banner;
    if (c.method) out.ret = ret;
    if (doors) doors.finish(out);
    return [log, out, rng.s];
  });
}
