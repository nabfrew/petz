// The JS side of tools/emu_dllplans.py: the goals, plans and states of faithful/toybeh/ (the Music Box, the plush toys, the Sled,
// the snowball) in the worlds of tools/emu_plans.mjs and tools/emu_filters.mjs.  The registrations are taken as the toys make them.
import '../faithful/sceneanim.js';    // first: the toy modules import each other in a circle
import * as MB from '../faithful/toybeh/Music_Box.js';
import * as PP from '../faithful/toybeh/_plush_pet.js';
import * as SLED from '../faithful/toybeh/Sled.js';
import * as SNOW from '../faithful/toybeh/Snowballz.js';
import { EMPTY_SPRITE } from '../faithful/goalmanager.js';
import { mock, filterHandlers } from './emu_filters.mjs';

const P0 = 0x200, G0 = 0x1200, S0 = 0x2200, PLAN_ID = 0x71, STATE_ID = 0x62, FBOOL = [0, 1];
const plush = [PP.CATZ, PP.DOGZ, PP.PARROT];
const BODY = { [P0]: MB.planExecute, [G0]: MB.goalExecute, [S0]: MB.stateExecute, [S0 + 1]: PP.stateExecute,
  [P0 + 4]: SLED.planExecute, [G0 + 4]: SLED.goalExecute, [S0 + 4]: SLED.stateExecute, [G0 + 5]: SNOW.goalHitBySnowballExecute };
plush.forEach((c, i) => {
  BODY[P0 + 1 + i] = (b, pt) => PP.planExecute(c, b, pt);
  BODY[G0 + 1 + i] = (b, g) => PP.goalExecute(c, b, g);
});

export function dllWorld(plan, { pick, value, sp, log, ask, special, run, rng, draws }) {
  const toys = ['ta', 'tb', 'mouse'], was = {}, KEYS = ['s3BD8', 's3BE0', 'physical', 'f3667', 'clipable'];
  run.beh = {};
  for (const n of toys) {
    Object.assign(sp[n].vars, { s3C70: PLAN_ID, s3C74: STATE_ID, flip: !!pick('flip|' + n, FBOOL), physical: true, f3667: true, clipable: true, s3BE0: 0 });
    sp[n].toy = n;
    const p = value('getdrawpoint', n, []);
    sp[n].rect = [...p, ...p];
    was[n] = { ...sp[n].vars };
    run.beh[n] = {
      patchDownloadedScripts: (_r, t, b, name, frames) => ask(t.id, 'patchdownloadedscripts', [b.sprite, name, frames], ''),
      getPlaying: (_r, t) => ask(t.id, 'getplaying', [], ''),
    };
  }
  run.rand = () => rng.rand();
  run.sound = (t, ...a) => { log.push(['playsoundindex', t.id, ...a, draws()]); };
  special.setdrawrect = (n, r) => {
    const old = value('getspritedrawrect1', n, [n]);
    log.push(['moveby', n, r[0] - old[0], r[1] - old[1], draws()]);
  };
  special.setpetbiorhythm3 = (n, ...a) => { ask(n, 'setpetbiorhythm3', a.length === 2 ? [sp[n], ...a] : a, ''); };
  return {
    changed(out) {
      for (const n of toys) for (const k of KEYS) if (sp[n].vars[k] !== was[n][k]) out[`${n}.${k}`] = Number(sp[n].vars[k]);
    },
    run(me, c, tok) {
      if (c.plan >= S0) BODY[c.plan](me, c.step === 0, c.step === 2);
      else BODY[c.plan](me, c.goal ? tok : tok.pt);
    },
  };
}

// -- the Filters
// the Sled asks its sprites and the area themselves: sprites whose rect, speed and place in the area are the case's answers
function sledSprites(c, m) {
  const all = {}, { b, ask } = m;
  let last = null;
  const obj = (n) => (n === null ? null : all[n] ??= Object.defineProperties((c.ans[`get_is_toyz_of["${n}"]`] ?? [1])[0] ? { id: n, toy: n } : { id: n }, {
    rect: { get() {                                      // its middle for GetDrawPoint, then (the snow being the sled) the rect
      if (n === c.sp1 && last !== n) { last = n; const p = ask('get_draw_point_of', n); return [...p, ...p]; }
      last = null;
      return ask('get_draw_rect_of', n);
    } },
    vars: { value: Object.defineProperty({ adj: [4] }, 's3BD8', { get: () => ask('get_speed_of', n)[0] }) },
  }));
  b.pet.run = { get area() { return ask('area_collect_hosts', [0, [0, 0, 4]], 0).map(obj); }, beh: {} };
  Object.defineProperty(b, 'cursorSprite', { value: obj('cursor') });
  Object.defineProperty(b, 'getNameOf', { value: (s) => (s !== null && c.sink === s.id ? 'Snow' : '') });
  return obj;
}

filterHandlers.dllFilter = ({ names, cases }) => cases.map(([k, c]) => {
  const m = mock(c, names), { b, ask } = m;
  const own = (o, q, v) => Object.defineProperty(o, q, { value: v, writable: true, configurable: true });
  own(b.gm, 'clock', () => names.now);
  own(b.gm, 'getGoalFromHistory', () => { const r = ask('get_goal_from_history'); return r.length ? names.now - r[0] : null; });
  own(b, 'pet', { run: { dllGoals: [] } });
  const at = k === 4 ? sledSprites(c, m) : (n) => n;
  const [sp1, sp2] = [c.sp1, c.sp2].map((n) => at(n === 'empty' || n === 'null' ? null : n));
  let r;
  try {
    const w = k === 0 ? MB.goalFilter(b, c.ctx, c.event, sp1, sp2) : k === 4 ? SLED.goalFilter(b, c.ctx, c.event, sp1, sp2)
      : PP.goalFilter(plush[k - 1], b, c.ctx, c.event, sp1, sp2);
    r = w === null || w[0] === 0 ? [0] : w.map((v) => (v === null || v === EMPTY_SPRITE ? 'empty' : v.id ?? v));
  } catch (e) { r = [`asks ${e.message}`]; }
  return [r, m.log, m.draws()];
});
