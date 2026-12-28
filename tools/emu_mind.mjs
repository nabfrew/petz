// The JS side of tools/emu_mind.py: the same calls on the port's biorhythm, matrix, emotions and event queue.
import { Brain } from '../faithful/petbrain.js';
import { XBrain, EmotionManager, EmotionToken } from '../faithful/petsensors.js';
import { Personality, DataValue } from '../faithful/personality.js';
import { GoalToken, NULL } from '../faithful/goalmanager.js';
import { MsvcRand } from '../faithful/petmath.js';

const CLS = { me: 7, pet2: 7, pet3: 9, toy1: 300, toy2: 300, toy3: 301, cursor: 100, empty: 0xD3 };
const NAMES = Object.keys(CLS).filter((n) => n !== 'empty');
const nm = (x) => (x === null || x === undefined ? 'none' : x.id);
const ident = (n) => (n === 'none' ? '0|-1' : n.includes('me') || n.includes('pet') ? `g${n}|${CLS[n]}` : `0|${CLS[n]}`);
const s32 = (v) => v | 0;

function one(c) {
  const sp = { none: null, empty: null };
  for (const n of NAMES) sp[n] = { id: n };
  const b = Object.create(Brain.prototype), log = [], out = [];
  const set = (o) => { for (const [k, value] of Object.entries(o)) Object.defineProperty(b, k, { value, writable: true, configurable: true }); };
  set({ pet: { run: { vars: {}, dllGoals: [] }, s: sp.me }, sprite: sp.me, cursorSprite: sp.cursor, ev() {}, spriteIdent: (s) => ident(s === NULL ? 'none' : s?.id ?? 'empty') });
  if (c.group === 'bio') {
    let t = c.time;
    const x = new XBrain(() => Math.floor(t / 17));
    const F = { set: 'setVal', inc: 'increment', dec: 'decrement', per: 'setPeriodicity', wt: 'setPeriodicityWeight', cen: 'setCenterVal', rate: 'setCenteringRate' };
    for (const [k, v] of c.ops) {
      if (k === 'tick') t = (t + v) % 4294967296;
      else if (k === 'type') x.initBrain(v, 3);
      else if (k === 'update') x.update();
      else x[F[k]](v);
      out.push([x.val, x.prev, x.period, x.weight, x.center, x.rate, x.type, x.index, s32(x.next), s32(x.phase), x.getDerivative()]);
    }
  } else if (c.group === 'tables') {
    const rng = new MsvcRand(c.seed), real = rng.rand.bind(rng), ids = { me: 40, pet2: 41, pet3: 42 }, shl = { f274: c.f274 };
    let draws = 0, adj, rate, at;
    rng.rand = () => { draws += 1; return real(); };
    const tricks = c.tricks.map((t) => [...t]);
    set({ rng, petzinfo: { tricks }, shl, f3F50: new Map(), f3E28: 0, f3E2C: 0, f3E30: 0, getAdjValueOf: () => adj, spriteToken: () => 44,
      getCurrentLearningRate: () => rate, getSpriteLocation1: () => at });
    set({ personality: new Personality(null, [], c.att.map(([v, s]) => new DataValue(v, s))), getAdjValue: () => c.dog, getIsAdult: () => c.adult, amIHostChar: () => 0 });
    b.pet.run.banner = null;
    c.ops.forEach(([k, ...a], i) => {
      shl.f360 = 1000 + i;
      let r = 0;
      if (k === 'fget') r = b.getFrameLastNoticed(a[0]);
      else if (k === 'fset') b.setFrameLastNoticed(...a);
      else if (k === 'tset') { sp.me.sid = ids[a[0]]; b.setTerritoryMarking([a[1], a[2]], a[3]); }
      else if (k === 'tget') { sp.me.sid = ids[a[0]]; at = a.slice(1); r = b.getStrongestTerritoryMarking() ?? 0; }
      else if (k === 'trick') { [adj] = a; r = [...b.getTrickToDo(sp.toy1, a[1], a[2] ? sp.toy2 : null)]; }
      else { [, rate] = a; b.learnTrick(!!a[0]); r = tricks.map((t) => [...t]); }
      out.push([r, [b.f3E28, b.f3E2C, b.f3E30], draws]);
    });
  } else if (c.group === 'traits') {
    set({ personality: new Personality(null, [], c.att.map(([v, s]) => new DataValue(v, s))) });
    for (const [k, t, x, y] of c.ops) out.push(k === 'map' ? b.mapTraitToRange(t, x, y) : b.getTraitValue2(b.sprite, t));
  } else if (c.group === 'matrix') {
    sp.none = NULL;
    const p = new Personality(null, [], Array.from({ length: 22 }, (_, i) => new DataValue(i === 10 ? c.strict : 1, 0)));
    let now = c.t0, ctl = null;
    set({ personality: p, timeNow: () => now, personalityT0: c.t0, personalityDt: p.relaxInterval(), getControlSprite: () => ctl, _guid: nm,
      gm: { registry: { goal: (i) => (i >= 0 ? { f16: c.f16[i] } : null) } } });
    const m = p.matrix;
    for (const [k, at, ...a] of c.ops) {
      now = at;
      let r = null;
      if (k === 'rein' || k === 'lbr') {
        const t = new GoalToken();
        [t.goal, t.sp1, t.sp2] = [a[0], sp[a[1]], sp[a[2]]];
        if (k === 'rein') b.reinforceAssociation(t, !!a[3], !!a[4]);
        else { t.pt.sp1 = sp[a[7]]; ctl = a[6] === 'none' ? null : sp[a[6]]; b.learnByReinforcement(t, !!a[3], !!a[4], !!a[5]); }
      } else if (k === 'learn') b.learnAboutSprite(sp[a[0]]);
      else if (k === 'relax') b.relaxAssociations();
      else if (k === 'know') r = b.doIKnowOfSprite(sp[a[0]]) ? 1 : 0;
      else if (k === 'sprite') r = m.spriteAssociation(ident(a[0]));
      else if (k === 'goal') r = m.goalAssociation(sp[a[1]] === null || sp[a[1]] === NULL ? null : ident(a[1]), b.goalWord(a[0]));
      else if (k === 'del') m.deleteSpriteKey(ident(a[0]));
      else if (k === 'aset') b.setAffinity(sp[a[0]], a.slice(1));
      else if (k === 'atemp') b.setTemporaryAffinity(sp[a[0]], a.slice(1));
      else if (k === 'areset') b.resetAffinity(sp[a[0]]);
      else { const [ok, v] = b.getAffinity(sp[a[0]]); r = [ok ? 1 : 0, ...v]; }
      out.push([r, JSON.parse(JSON.stringify([m.spriteKeys, m.goalKeys, m.values, m.stamps,
        b._affinities().map((e) => [e.guid, ...e.a, ...e.b, e.flag])])), b.personalityT0]);
    }
  } else if (c.group === 'clock') {
    let t = c.time, draws = 0, inside = false;
    const p = new Personality(null, [], c.att.map(([v, s]) => new DataValue(v, s)));
    const rng = new MsvcRand(c.seed), real = rng.rand.bind(rng);
    rng.rand = () => { draws += 1; return real(); };
    const bio = c.bio.map(([v, ty, cen, rate], i) => {
      const x = new XBrain(() => Math.floor(t / 17));
      x.initBrain(ty, i); x.setCenterVal(cen); x.setCenteringRate(rate);
      x.val = v;
      return x;
    });
    const who = (s) => (s === b || s === b.sprite ? 'me' : nm(s));
    set({ personality: p, rng, shl: { b2B: c.b2B, f274: c.f274 }, bio, petzinfo: { f4: c.info4 }, timeNow: () => 1000000, personalityT0: 1000000,
      personalityDt: p.relaxInterval(), f3E40: c.f3E40, f3E44: c.f3E44, f3E48: c.f3E48, f3E4C: c.f3E4C, f3E39: 0, f4A78: 7,
      gm: { registry: { goal: () => (c.f17 === null ? null : { f17: c.f17 }) }, activeGoalToken: () => new GoalToken(),
        searchAndAddGoal: (a, x, s1, s2, f) => log.push(['search', a, x, nm(s1), nm(s2), f ? 1 : 0]) },
      updateLinezFileStuff: () => log.push(['linez']), getOtherPetSprites: () => c.others.map((o) => sp[o]),
      modifyCourtshipStage: (s, n) => log.push(['courtship', who(s), n]), setFatness: (n, f) => log.push(['fat', n, f ? 1 : 0]),
      pushEvent: (e, a, s) => log.push(['event', e, nm(a), nm(s)]), infectOthers: (f) => log.push(['infect', f]),
      incrementTraitValue3: (s, i, n) => log.push(['inc', who(s), i, n]), decrementTraitValue3: (s, i, n) => log.push(['dec', who(s), i, n]),
      amIHostChar: () => !!c.host, PORT_SAVED_BIO: {}, PORT_MINUTES_SINCE_SAVE: c.since / 60,
      percentChance: (n) => {                                // the draw that calls GenerateNewGoal: only logged
        const r = Brain.prototype.percentChance.call(b, n);
        if (inside && (n === 0x19 || n === 0xF)) { if (r) log.push(['generate']); return false; }
        return r;
      } });
    for (const [k, v] of c.ops) {
      log.length = 0;
      if (k === 'zero') { b.f3E44 = 0; continue; }
      if (k === 'tick') { t = (t + v) % 4294967296; inside = true; b.handleBiorhythms(); inside = false; } else b.loadPetBiorhythms();
      out.push([k, log.map((x) => [...x]), bio.map((x) => [x.val, x.prev, x.period, x.weight, x.center, x.rate, x.type, x.index, s32(x.next)]),
        [b.f3E40, b.f3E44, b.f3E48, b.f3E4C], b.f3E39 ? 1 : 0, Number(b.f4A78), draws]);
    }
  } else if (c.group === 'emotions') {
    const m = new EmotionManager();
    let st = 0, dec = 1;
    const row = (t) => [t.id, nm(t.sp1), nm(t.sp2), t.f28, t.value];
    set({ state: () => st, dispatchEmotions(t) { log.push(['dispatch', ...row(t)]); t.value -= dec; } });
    m.initEmotions(b);
    for (const [k, ...a] of c.ops) {
      let r = null;
      log.length = 0;
      if (k === 'add') { st = a[5]; m.addEmotion(new EmotionToken(a[0], sp[a[1]], sp[a[2]], a[3], a[4])); }
      else if (k === 'update') { dec = a[1]; for (let i = 0; i < a[0]; i++) m.updateEmotions(); }
      else if (k === 'delete') m.deleteEmotion(a[0]);
      else if (k === 'delall') m.deleteAllEmotionsWithSprite(sp[a[0]]);
      else r = m.getEmotionValueTowardsSprite(a[0], sp[a[1]]);
      out.push([r, [...log], m.countdown, m.tokens.filter((t) => t.id !== -1).map(row), m.tokens.flatMap((t, i) => (t.id !== -1 ? [i] : []))]);
    }
  } else {
    set({ eventsQ: [], f4B58: 0, hostIsArea: () => !!c.area, handleSpriteDestroyed: (s) => log.push(['destroyed', nm(s)]) });
    for (const [k, ...a] of c.ops) {
      log.length = 0;
      if (k === 'take') { if (a[0] < b.eventsQ.length) b.eventsQ[a[0]].id = -1; } else b.pushEvent(a[0], sp[a[1]], sp[a[2]]);
      out.push([[...log], b.f4B58, b.eventsQ.map((t) => [t.id, nm(t.sp1), nm(t.sp2)])]);
    }
  }
  return out;
}

export function mindBody(job) {
  return job.cases.map((c) => {
    try { return one(c); } catch (ex) { return [String(ex.stack).split('\n').slice(0, 2).join(' ')]; }
  });
}
