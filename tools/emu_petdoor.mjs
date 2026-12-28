import { Brain, STATES } from '../faithful/petbrain.js';

// The JS side of tools/emu_petdoor.py: its doors, area, crib and case in the world of tools/emu_plans.mjs.
// 0x71..0x73 are not states: methods run like one (emu_petdoor.py GONE).
// `w` holds that world's parts; every name in `special` answers before the oracle does.
STATES[0x71] = (b) => Brain.prototype.enterBackyard.call(b);
STATES[0x72] = (b) => Brain.prototype.resetPet.call(b);
STATES[0x73] = (b) => Brain.prototype.setShouldIBeDeleted.call(b);

export function doorWorld(D, w) {
  const { pick, value, field, sp, nm, log, brains, special, run, rng, PETS } = w;
  const add = (name, recv, ...a) => { log.push([name, recv, ...a, w.draws()]); };
  const me = brains.me.own;
  const door = {};
  for (const n of Object.keys(D.rects)) {
    door[n] = { rect: [...D.rects[n]], state: pick('door.state|' + n, D.state), locked: pick('door.locked|' + n, [0, 1]),
      setOpen: (s, h) => add('setopen', n, s, Number(h)), moveAlpoInside: (b) => add('movealpotohost', b.id, n),
      playSound: (i) => add('playsoundindex', n, i, 0, 100, 0, 0) };
  }
  me.pet.s = sp.me;
  run.case = { setVelocity: (x, y) => add('setvelocity', 'case', x, y), playCaseSound: (_r, i) => add('playsoundindex', 'case', i, 0, 100, 0, 0) };
  run.banner = { events: Array.from({ length: 32 }, (_, i) => i), sBEvent: null };
  run.event = (_s, what, ...a) => add(what, 'me', ...a);
  me.infant = !!value('getisinfant', 'me', []);
  me.bevents = Array.from({ length: pick('events', D.events) }, (_, i) => 100 + i);
  me.petzinfo.saved = { ancestry: { flags: pick('pure', [0, 1]) } };
  for (const n of PETS) brains[n].own.petId = field(n, '3698');
  const was = pick('shl|2C8', ['none', 'me', 'pa', 'pb']);
  const shl = me.shl = new Proxy({ f2C8: was === 'none' ? null : pick('brain', [sp[was], brains[was]]) }, {
    get: (t, k) => (k === 'f2C8' ? t.f2C8 : pick('shl|' + k.slice(1), w.SHL[k.slice(1)])),
    set: (t, k, v) => { if (k !== 'f2C8') throw new Error(`shl.${String(k)} =`); t.f2C8 = v; return true; } });
  const doors = () => ['door', 'door2'].slice(0, pick('doors', D.n)).map((n) => door[n]);
  const dep = () => PETS.find((n) => field(n, '3698') === field('me', '4904')) ?? 'none';
  const plain = special.ev;
  Object.assign(special, {
    collectdoors: doors,
    pickdoor: () => { const d = doors(); return d.length ? d[(rng.rand() >> 2) % d.length] : null; },
    getotherpetsprites: () => pick('otherpets', D.others).map((n) => sp[n]),
    petsinarea: () => pick('areapets', D.area).map((n) => sp[n]),
    getpetiamcarrying: () => sp[pick('mine', [0, 1, 1, 1, 1]) ? dep() : pick('mine|', ['none', 'pa', 'pb'])],
    petrect: (n) => value('getspritedrawrect1', n, [n]),
    setclip: (n, r, top, bottom) => { Object.assign(brains[n].own, { clipOn: 1, clipTop: top, clipBottom: bottom, clipRect: [...r] }); },
    movealpotohere: (n) => add('movealpotohere', n),
    movealpotocrib: (n) => add('movealpotohost', n, 'crib'),
    setcontrolsprite: (n, s, ball, free) => add('setcontrolsprite', n, nm(s), 0, 0, ball, free),
    hostcarried: (n, x) => { x.own.host = brains[n]; },
    supressnextautotransition: (n) => add('supressnextautotransition', n),
    setfudgernow: (n, off, v) => add('setfudgernow', n, off, v),
    alposetdrawpoint: (n, x, y) => add('setdrawpoint', n, x, y),
    pusheventtoallpetz: (n, i, ...s) => add('pusheventtoallpetz', n, i, ...s.map(nm)),
    ev(n, what, ...a) {
      if (what === 'postMessage') add('postmessage', 'me', a[0]);
      else if (what === 'fudger.setDefaultAimRate') add('setdefaultaimrate', n, ...a);
      else if (what === 'fudger.setAimOff') brains[n].own['f' + (a[0] + 0x34).toString(16).toUpperCase()] = a[1];
      else if (what !== 'banner.BEvent' && what !== 'setShouldIBeDeleted') plain(n, what, ...a);
    },
  });
  me.emotions.initEmotions = (b) => add('initemotions', b.id);
  const CLIP = { clip_on: 'clipOn', clip_top: 'clipTop', clip_bottom: 'clipBottom', clip_rect: 'clipRect' };
  return {
    hand: () => { const v = nm(shl.f2C8); const n = typeof v === 'object' ? v.id : v; return n === was ? undefined : (n === 'none' ? null : sp[n]); },
    finish(out) {
      if (me.eventsQ && pick('queue', [0, 1, 2])) out.queue = 0;
      if (run.banner.sBEvent !== null) out.banner = run.banner.sBEvent;
      const z = sp.me.z;
      if (z !== undefined && z !== me.f3B70) out.z = z;
      for (const n of PETS) {
        const o = brains[n].own;
        for (const [k, a] of Object.entries(CLIP)) {
          if (a in o) [o[a]].flat().forEach((x, i) => { if (Number(x) !== field(n, D.clip[k][i])) out[`${n}.${D.clip[k][i]}`] = Number(x); });
        }
        if ('host' in o) out[n + '.host'] = o.host.id;
      }
    },
  };
}
