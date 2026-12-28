// The JS side of tools/emu_pettoy.py (pettoy): tools/emu_toys.mjs with the stand-in pet in the area, its brain a
// Brain without its constructor.  Run by tools/emu_js.mjs (kind 'petToy').
import { toyRun, play } from './emu_toys.mjs';
import { Brain } from '../faithful/petbrain.js';
import { GoalToken } from '../faithful/goalmanager.js';
import { UBALL } from '../faithful/petsprite.js';
import * as SS from '../faithful/spritesearch.js';
import { getCursor } from '../faithful/cursorsprite.js';
import { hostRunClicks, hostRunUpdate } from '../faithful/hold.js';
import { setHoldPoint } from '../faithful/toybeh/_grab.js';
import { holdPoint } from '../faithful/toybeh/Flowers.js';

const SIZE = [150, 170], HOLD = [100, 60];
const mapTrait = (v, a, b) => a + Math.trunc((b - a) * v / 100);
const NULLS = { held: [], ask: [], eat: [], learn: [], goal: [2, 3], emotion: [1, 2] };   // g_EmptySprite's places

class Shl {                                              // the cursor's own double click is left out (emu_toys)
  b2B = 0; b2DA = 0; f274 = 2; f4D8 = 0;
  get b2EE() { return 0; }
  set b2EE(v) {}
}

function pet(r, c) {
  const s = { id: 'pet:0', rect: [0, 0, 0, 0], z: 0, flag: false, zfix: null, zmode: null, frame: -1, strip: null, player: null,
    armed: false, vars: { adj: [-1, 1, ...Array(35).fill(-1)], held_slot: [null] } };
  const b = Object.create(Brain.prototype), vm = { nbs: { heading: 0, head: [0, 0, 0] }, cbs: { heading: 0 } }, tok = new GoalToken();
  s.pet = { run: r, s, brain: b, vm, mapFromUBall: (u) => UBALL[2][u],
    click: (run, q) => hostRunClicks(run, q), runAlways() {}, update: (run, q) => hostRunUpdate(run, q) };
  Object.assign(b, { pet: s.pet, vm, sprite: s, cursorSprite: SS.CURSOR, rng: r.rng, sp5: null, f32FC: null, f330C: null, f3320: null,
    controlSprite: null, f3310: -1, f3EF8: 0, f4940: null, f3B8C: null, f3B90: -1, f3CBC: -1, f3CC0: 0, host: null, shl: new Shl(),
    f3E10: 0, f3ED8: 0, eventsQ: [], f4904: -1, emotions: { tokens: [], addEmotion: (x) => r.event(s, 'emotion', x.id, x.sp1, x.sp2, x.value) },
    gm: { goals: [tok], saved: new GoalToken(), todo: [], processing: 1, registry: { goals: [], plans: [] }, activeGoalToken: () => tok,
      addGoal: (g) => r.event(s, 'goal', g.goal >= 109 ? g.goal - 109 : g.goal, g.priority, g.sp1, g.sp2, g.a28, g.a2c, g.a30) } });
  let hearing = 0;                                       // what a scene's event tells the pet (at once) is no push of its own
  const ev = r.event.bind(r);
  r.event = (...a) => { hearing++; ev(...a); hearing--; };
  Object.assign(b, { ev() {}, getSpriteRotation1: () => 0, pushEvent: (e, x, y) => { if (!hearing) ev(s, 'petpush', e, x, y); },
    learnAboutSprite: (x) => r.event(s, 'learn', x), getTraitValue2: () => c.trait, mapTraitToRange: (k, x, y) => mapTrait(c.trait, x, y),
    getIsNewborn: () => false });
  r.beh[s.id] = s.pet;
  r.props[s.id] = s;
  return s;
}

export async function petToy(c) {
  const { r, rec } = await toyRun(c), s = pet(r, c), b = s.pet.brain, size = c.size ?? SIZE, toys = rec.toys;
  const put = (at) => { s.rect = [at[0], at[1], at[0] + size[0], at[1] + size[1]]; };
  put(c.pet);
  r.area.push(s);
  r.numberSprites();
  r.events.length = 0;
  r.rng.s = c.seed;
  const freed = new Set();
  const say = (e) => {
    if (e[0] === 'petpush') return ['petpush', e[2], ...e.slice(3).map((x) => x ?? 'empty')];
    const k = NULLS[e[0]];
    return k ? [e[0], ...e.slice(2).map((x, i) => (k.includes(i) ? x ?? 'empty' : x))] : e;
  };
  const pets = (x) => (Array.isArray(x) ? x.map(pets) : x === 'pet:0' ? 'pet' : x);
  const look = { toys,
    state: () => {
      for (const e of r.events) if (e[2] === 'freed') freed.add(e[1]);
      const q = rec.state();
      for (const t of Object.values(q.toys)) if (t) { t.vars = Object.fromEntries(Object.entries(t.vars).map(([k, v]) => [k, pets(v)])); t.hosted = pets(t.hosted); }
      q.area = pets(q.area);
      return q;
    },
    events: () => pets(rec.events()).map(say).filter((e) => !(e[0] === 'petpush' && e[1] === 11)) };
  const answers = (t) => [b.getEatenSizeOf(t), b.getFullyEatenSizeOf(t), [...b.getEatOffsetOf(t, 0)], [...b.getEatOffsetOf(t, 1)],
    Number(b.getRootedOf(t)), Number(SS.flying(r, t)), Number(!!b.getLoveOf(t)), [...holdPoint(r, t)], SS.getSpeed(r, t)];
  const ops = {
    petat(at) {
      put(at);
      const q = b.f330C;
      if (b.f32FC !== null && b.f32FC === q) setHoldPoint(r, r.beh[q.id], q, at[0] + HOLD[0], at[1] + HOLD[1]);
    },
    attach(k, ball, a3, flag, stack) { b.attachSprite(toys[k], ball, a3, -1, null, flag, stack); r.event(s, 'held', b.f32FC); },
    detach(x, y) { b.detachSprites(x, y); },
    pused(k) { b.setUsed(toys[k]); },
    gone(k) { r.beh[toys[k].id].setShouldIBeDeleted(r, toys[k]); },
    medicate(k, on) { b.setMedicatedOf(toys[k], on); },
    eat(k) { r.event(s, 'eat', Number(!!b.spriteEat(toys[k]))); },
    ask() { toys.forEach((t, i) => { if (!freed.has(t.id)) r.event(s, 'ask', i, ...answers(t)); }); },
  };
  const before = () => { const x = getCursor(r); x.f3C68 = x.f3CC4 = 0; };
  return play(r, c, look, { ops, before });
}
