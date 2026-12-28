// The JS side of tools/emu_states.py: what that world adds to tools/emu_plans.mjs's (ledges, basket, bowl, drink, toys in reach).
// `w` holds that world's parts; every name in `special` answers before the oracle does.
import { GiftList } from '../faithful/goalmore.js';
import { wideWorld } from './emu_wide.mjs';

// Oracle.value with this world's questions (emu_states.py _value); undefined: not one of them
export function stateValue(X, w, name, recv, args) {
  const at = w.tick() ? '@' + w.tick() : '';
  if (X.answers[name]) return w.pick(name + at, X.answers[name]);
  if (name === 'gethorizonat' && w.state === 0x41) return w.plain(name, 'area', []);
  if (name === 'getalltoys') return w.pick(`${name}|${args.join(',')}` + at, X.around);
  return undefined;
}

class Toy { static HAND_BALL = 0; remInHostExtra() {} addInHostExtra() {} }                          // a toy's behaviour object: what the states ask of it

export function stateWorld(X, w) {
  const { pick, value, field, sp, nm, log, brains, special, run, PETS, TOYS } = w;
  const add = (name, recv, ...a) => { log.push([name, recv, ...a, w.draws()]); };
  const me = brains.me.own, LEDGES = X.answers.getledgenearby.slice(1), SPRITES = [...PETS, ...TOYS, 'cursor', 'case'];
  const held = {};
  const vals = (n, args = [], recv = 'me') => value(n, recv, args);
  ['ledge', 'ledge2'].forEach((n, i) => {
    sp[n] = { id: n, rect: [...pick('ledge|' + i, X.ledges)], f2C: 5, f29: pick('ledge.29|' + i, [0, 1, 1]), interested: [],
      addInterested(s) { if (!this.interested.includes(s)) this.interested.push(s); } };
  });
  for (const n of [...PETS, ...TOYS]) sp[n].z = 50;
  if (!X.wide) {                     // SetSpeed / SetAngle (hold.js: the fields alone) logged as the original's calls (emu_states.py Vars)
    for (const n of [...PETS, ...TOYS]) {
      for (const [f, name] of [['s3BD8', 'setspeed'], ['s3BE0', 'setangle']]) {
        let x = sp[n].vars[f];
        Object.defineProperty(sp[n].vars, f, { get: () => x, set(v) { x = v; add(name, n, v); } });
      }
    }
  }
  for (const n of PETS) sp[n].pet.xb = null;
  for (const n of PETS) Object.defineProperty(brains[n].own, 'controlSprite', { get: () => sp[vals('getcontrolsprite', [], n)], set: () => {} });
  for (const n of TOYS) sp[n].ballz = { drawer: null, vm: null };
  const mv = sp.mouse.vars;
  Object.defineProperty(mv, 'mouse_state', { get: () => vals('mousestate', [], 'mouse') });
  run.beh = {};
  for (const n of [...TOYS, ...PETS]) {
    run.beh[n] = Object.assign(new Toy(), {
      moveAlpoInside: (_r, _bk, alpo, by = null) => add('movealpoinside', n, nm(alpo), nm(by)),
      getInBasketPoint: () => [...vals('getinbasketpoint', [], n)],
      getCenterLipPoint: () => [...vals('getcenterlippoint', [], n)],
      handDistFromPetMouth: (_r, _s, pet) => vals('gethanddistfrompetmouth', [nm(pet)], n),
      toyDistFromPetMouth: (_r, _s, pet) => vals('gettoydistfrompetmouth', [nm(pet)], n),
    });
    run.beh[n].inBasketPoint = run.beh[n].getInBasketPoint;
    run.beh[n].centerLipPoint = run.beh[n].getCenterLipPoint;
  }
  run.cursor = [0, 0];
  run.area = TOYS.filter((n) => pick('hosted|' + n, [0, 0, 1])).map((n) => ({ id: 'bag', vars: { hosted: [sp[n]] } }));
  for (const n of TOYS) sp[n].vars.hosted = Array.from({ length: pick('hostsize|' + n, [0, 0, 2]) }, () => ({}));
  sp.mouse.vars.heldSlot = [pick('hostsize|mouse', [0, 0, 2]) ? {} : null];
  run.numberSprites = () => {};
  if (w.state === 0x48) run.session = { hart: { inArea: () => pick('hart', [1, 1, 0]) === 1 } };
  run.sound = (s, ...a) => add('playsoundindex', nm(s), ...a.map(Number));
  me.toys = pick('toys', X.around).map((n) => sp[n]);
  for (const n of ['pa', 'pb']) brains[n].f48F0 = new GiftList();
  me.f48F0 = new GiftList();
  for (const n of pick('gifts', X.gifts)) me.f48F0.push(sp[n]);
  w.tok.me.pt.ledge1 = sp[pick('ledge1', LEDGES)];
  me.infant = !!vals('getisinfant');
  me.pet.s = { id: 'me', rect: [...vals('getdrawrect')], vars: {}, z: X.wide ? field('me', '3B70') : 50 };
  const cls = (s) => (TOYS.includes(nm(s)) ? pick('class|' + nm(s), X.class) : '');
  const plain = special.ev;
  const sprites = (l) => l.map((n) => sp[n]);
  Object.assign(special, {
    getadjregion: (n, i) => pick('getadjregion|' + i, X.regions).map((r) => [...r]),
    getledgelist: (n, every) => sprites(pick('getledgelist|' + Number(every), X.lists)),
    areacollecthosts(n, m, flags) {
      const name = { BaskMatch: 'bask', AdjMatch: 'adj', PetzMatch: 'petz' }[m.constructor.name] ?? m.constructor.name;
      const key = `${name},${flags}` + (name === 'adj' ? m.adjs.map((x, i) => `,${x} ${m.tests[i]} ${m.values[i]}`).join('') : '');
      return pick('hosts|' + key, X.around).map((q) => (q === 'none' ? null : sp[q]));
    },
    ownledgeof: (n, s) => (SPRITES.includes(nm(s)) ? sp[pick('ownledge|' + nm(s), X.answers.getledgenearby)] : null),
    trytotargetanedge6(n, edge, flag, ledge) {
      const key = `edge|${edge},${Number(flag)},${nm(ledge)}`, e = pick(key, [0, 6, 7]);
      return [e, w.point(key), ...(e === 6 ? [-0x80, 0] : [0, 0x80])];
    },
    gettricktodo(n, treat, g, prop) {
      const key = `trick|${nm(treat)},${g},${nm(prop)}`;
      return [pick(key, [0x4A, 0x52, 0x5B]), pick(key + '|28', [0, 1, 3]), pick(key + '|2C', [0, 2])];
    },
    isspritedrinkable: (n, s) => cls(s) === 'drink',
    isspritebowl: (n, s) => cls(s) === 'bowl',
    getmedicatedof: (n, s) => !!vals('getmedicated', [], nm(s)),
    setmedicatedof: (n, s, on) => add('setmedicated', nm(s), Number(on)),
    spriteeat: (n, s) => add('eat', nm(s)),
    drinkabledrink: (n, s) => { add('dodrink', nm(s), n); return !!vals('ismoretodrink', [], nm(s)); },
    geteatensizeof: (n, s) => vals('geteatensize', [], nm(s)),
    getfullyeatensizeof: (n, s) => vals('getfullyeatensize', [], nm(s)),
    caseplaysound: (n, i) => add('playsoundindex', 'case', i, 0, 100, 0, 0),
    casesetvelocity: (n, x, y) => add('setvelocity', 'case', x, y),
    setpetbiorhythm3: (n, i, v) => add('setpetbiorhythm3', n, n, i, v),
    spriteadjvalue: (n, s, i) => value('getadjvalue', nm(s), [i]),
    hostalpoof: (n, s) => (PETS.includes(nm(s)) ? sp[pick('host|' + nm(s), X.hosts)] : TOYS.includes(nm(s)) && pick('hosted|' + nm(s), [0, 0, 1]) ? { id: 'bag' } : null),
    hold: (n, s, ball, shift, stack, free) => add('setcontrolsprite', n, nm(s), shift, stack, ball, Number(free)),
    setz: (n, v) => { brains[n].f3B70 = v; },
    isspritedirectlyinarea: (n, s) => TOYS.includes(nm(s)) && !pick('hosted|' + nm(s), [0, 0, 1]),
    setgrabbing: (n, s, who) => { Object.assign(sp[n].vars, { s3C40: s, f3C60: who }); },
    shelfstandin: () => 'case',
    getbiorhythm: (n, i) => value('getpetbiorhythm2', 'me', [n, i]),
    biorhythm: (n, i) => value('getpetbiorhythm2', 'me', [n, i]),
    otherpets: () => sprites(vals('areapets')),
    getstackremaining: (n) => vals('getstackremaining', [], n),
    rand: () => w.rng.rand(),
    spritetoken: (n, s) => (['point', 'point2'].includes(nm(s)) ? 0 : nm(s) === 'mouse' ? 503 : PETS.includes(nm(s)) ? field(nm(s), '3698')
      : 500 + [...TOYS, 'mouse', 'cursor', 'case', 'none'].indexOf(nm(s))),
    petzinfo5bb8c: () => 0,
    getadultage: () => 0x1E,
    getotherpetsprites: () => sprites(vals('getotherpetsprites')),
    getledgenearby: () => sp[vals('getledgenearby')],
    getalltoys(n, around = null, recurse = false, extra = false, out = null) {
      const l = sprites(vals('getalltoys', [Number(recurse), nm(around), Number(extra), 0]));
      return out ? (out.splice(0, out.length, ...l), out) : l;
    },
    setdrawrect: (n, r) => add('setdrawrect', n, ...r.map(Number)),
    alposetdrawpoint: (n, x, y) => add('setdrawpoint', n, x, y),
    setspritedrawpoint: (n, s, x, y) => add('setdrawpoint', nm(s), x, y),
    movealpotohere: (n) => add('movealpotohere', n),
    movespritetohere: (n, s) => add('movealpotohere', nm(s)),
    playsoundindex: (n, i, loop, vol, pan, pitch) => add('playsoundindex', n, i, Number(loop), vol, pan, pitch),
    now: () => w.TIME,
    ledgenow: () => w.TIME,
    pusheventtoallpetz: (n, i, ...s) => add('pusheventtoallpetz', n, i, ...s.map(nm)),
    fflevel: () => 0,
    forcefeedback: (n, v) => add(v === 'stop' ? 'ffstop' : 'ffsetlevel', n),
    setextrafuzz: (n, v) => { for (let ball = 14; ball >= 0; ball--) add('setextrafuzz', n, ball, v); },
    ev(n, what, ...a) {
      if (what === 'detachSprites' || (what === 'sprite.field' && a[1] === 0x3B90)) return;      // logged beside the calls
      if (what === 'sprite.field' && a[1] === 0x3D98) { if (a[2] != null) held[nm(a[0])] = a[2] === 'pet' ? 'me' : nm(a[2]); } else if (what === 'sprite.setSpeed' || what === 'sprite.setAngle') add(what.slice(7).toLowerCase(), nm(a[0]), a[1]);
      else if (what === 'fudger.setAimOff') brains[n].own['f' + (a[0] + 0x34).toString(16).toUpperCase()] = a[1];
      else if (what === 'setGrabbing') Object.assign(sp[n].vars, { s3C40: a[0], f3C60: a[1] });
      else if (what === 'fudger.setLowerLim') add('setlowerlim', n, a[0], typeof a[1] === 'string' ? parseInt(a[1].slice(-6), 16) : a[1]);
      else if (what === 'cursor' && a[0] === 'PushTransitionToNeutral') add('pushtransitiontoneutral', n, a[1]);
      else plain(n, what, ...a);
    },
  });
  const more = X.wide ? wideWorld(X, w, me) : null;
  return {
    changed(out) {
      if (more) more(out);
      for (const n of ['ledge', 'ledge2']) {
        if (sp[n].f2C !== 5) out[n + '.2C'] = sp[n].f2C;
        if (sp[n].interested.length) out[n + '.interested'] = sp[n].interested.map(nm);
      }
      for (const n of Object.keys(held)) out[n + '.3D98'] = held[n];
      const cu = run.cursorSpriteState.vars;
      if ('s3BD8' in cu) out['cursor.speed'] = cu.s3BD8;
      if ('s3BE0' in cu) out['cursor.angle'] = cu.s3BE0;
      out.toys = me.toys.map(nm);
      for (let i = 0; i < 9; i++) delete out['me.' + (0x48F0 + 4 * i).toString(16).toUpperCase()];
      out.gifts = me.f48F0.slots.slice(0, me.f48F0.length).map(nm);
      for (const n of ['pa', 'pb']) {
        for (const k of ['48F0', '48F4', '48F8']) delete out[`${n}.${k}`];
        const l = brains[n].f48F0;
        if (l.length) out[n + '.gifts'] = l.slots.slice(0, l.length).map(nm);
      }
      if (nm(w.tok.me.pt.ledge1) !== pick('ledge1', LEDGES)) out.ledge1 = nm(w.tok.me.pt.ledge1);
      for (const n of [...TOYS, 'pa', 'pb']) {
        const v = sp[n].vars;
        if ('s3C40' in v) out[n + '.grab'] = [nm(v.s3C40), nm(v.f3C60 || null)];
        if ((v.s3B8C ?? null) !== null) out[n + '.3B8C'] = nm(v.s3B8C);
        if (TOYS.includes(n) && 's3B90' in v) out[n + '.3B90'] = v.s3B90;
        for (const f of ['330C', '3320']) if ((v['s' + f] ?? null) !== null) out[`${n}.${f}`] = nm(v['s' + f]);
        if (v.s3310) out[n + '.3310'] = v.s3310;
        if (v.s3CA8) out[n + '.3CA8'] = nm(v.s3CA8);
        if (v.s3CAC) out[n + '.3CAC'] = v.s3CAC;
      }
    },
  };
}
