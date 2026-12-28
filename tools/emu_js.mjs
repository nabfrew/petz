// JS side of tools/emu_tests.py: runs the faithful version's own modules on the jobs read from stdin
// (JSON list) and prints the results (JSON list, same order).  Not a test by itself.
//   node tools/emu_js.mjs < jobs.json
import * as TD from '../faithful/textdraw.js';
import '../faithful/sceneanim.js';    // first: the toy modules import each other in a circle
import { MsvcRand, COS, SIN, normAngle, xround } from '../faithful/petmath.js';
import { rotatePoint, headRotation, XBallz } from '../faithful/pose.js';
import { CircleTables, Port, Texture, newCrb, fillCircleEx, LineStatics, drawLineLrb, drawWhisker, drawLine1px,
  zorder, BallzDrawState } from '../faithful/render.js';
import { runCase as toyphysCase, run2DCase as toyphys2DCase } from './toyphys_case.mjs';
import { SurfaceMap } from '../faithful/toyphys.js';
import { IStream, Linez } from '../faithful/lnz.js';
import { growthOf } from '../faithful/petsensors.js';
import { axisRotate, convertTo, orthogonalize } from '../faithful/toybeh/Auto-Rolling_Ball.js';
import { drawCurve, W, H } from '../faithful/scene.js';
import { LocomoteMixin, statePerformLocomote } from '../faithful/locomote.js';
import { GOAL_EXECUTES } from '../faithful/petbrain.js';
import '../faithful/hostchar.js';
import { GoalToken } from '../faithful/goalmanager.js';
import { makeFudgers } from '../faithful/fudger.js';
import { STATES as INFANT_STATES } from '../faithful/goalinfant.js';
import { stateBounceDock } from '../faithful/goalexec.js';
import { SensorsMixin } from '../faithful/petsensors.js';
import * as T3 from '../faithful/toybeh/_toy_sprite3d.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { filterHandlers } from './emu_filters.mjs';
import { planBody } from './emu_plans.mjs';
import { mindBody } from './emu_mind.mjs';
import { petcase, numAdopted } from './emu_case.mjs';
import { runDiary } from './emu_diary.mjs';
import { petdraw } from './emu_petdraw.mjs';
import { scriptvm } from './emu_script.mjs';
import { family } from './emu_family.mjs';
import { worldQuery } from './emu_world.mjs';
import { toyLive, sceneLive } from './emu_toys.mjs';
import { petLive } from './emu_pet.mjs';
import { birthLive } from './emu_birth.mjs';
import { sessionLive } from './emu_session.mjs';
import { petSession } from './emu_petsession.mjs';
import { petToy } from './emu_pettoy.mjs';
import { handHandlers } from './emu_hand.mjs';
import { PetSprite } from '../faithful/petsprite.js';
import { stackedHook } from '../faithful/hold.js';
import { loadFilmstrip } from '../faithful/filmstrip.js';
import { SpriteBowl } from '../faithful/toybeh/_sprite_bowl.js';
import { loadClothesKit, dressForTest, takeOffAll, putOnAll, clothingOf } from '../faithful/clothes.js';
import { StagePort } from '../faithful/render.js';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const tablesBySeed = new Map();
function tables(seed) {
  if (!tablesBySeed.has(seed)) tablesBySeed.set(seed, new CircleTables(new MsvcRand(seed)));
  return tablesBySeed.get(seed);
}

function makeCrb(c, tex) {
  const crb = newCrb({ ...c, rect: [...c.rect], clip: null, tex: null, texoff: c.texoff ? [...c.texoff] : null });
  if (c.clip) crb.clip = makeCrb(c.clip, null);
  if (tex && c.tex) crb.tex = tex;
  return crb;
}

// tools/emu_growth.py linez_of / fields
const L_KEEP = ['bodyExtension', 'faceExtension', 'earExtension', 'numBallz', 'species', 'defaultGlueBall', 'numAddGroups',
  'legExtension', 'headEnlargement', 'feetEnlargement', 'defaultScales', 'headRotationLimits', 'headTiltLimits', 'thin', 'fat',
  'fuzz', 'sizeDiff', 'extraFuzz', 'color', 'baseColor', 'outlineColor', 'outlineType', 'group', 'bodyArea', 'omit', 'ballTexture',
  'numAddBallz', 'projectUsesAddBalls'];
const L_MOVE = ['ball', 'x', 'y', 'z', 'key2'], L_PROJ = ['stationary', 'projected', 'amount'];
const L_ADD = ['base', 'x', 'y', 'z', 'color', 'fuzz', 'ballSize', 'addGroup', 'texture', 'sizeBaseBall'];
const zip = (ks, r) => Object.fromEntries(ks.map((k, i) => [k, r[i]]));
function linezOf(d) {
  const L = new Linez(null, d.numBallz);
  for (const k of L_KEEP) L[k] = Array.isArray(d[k]) ? [...d[k]] : d[k];
  L.moves = d.moves.map((r) => zip(L_MOVE, r));
  L.projectBalls = d.projectBalls.map((r) => zip(L_PROJ, r));
  L.addBalls = d.addBalls.map((r) => zip(L_ADD, r));
  L.paintBallz = d.paint.map((q) => q.map((p) => ({ diameter: p[0], fuzz: p[1], color: p[2], dir: p.slice(3) })));
  L.clothingAdjust = Object.fromEntries(Object.entries(d.adjust).map(([k, v]) => [k, { slot: +k, offset: v.slice(0, 3), scale: v[3] }]));
  L.fur = d.fur === null ? null : { markingFactor: d.fur[0], spotFactor: d.fur[1] };
  return L;
}
function linezFields(L) {
  const d = Object.fromEntries(L_KEEP.map((k) => [k, L[k]]));
  const rows = (ks, l) => l.map((o) => ks.map((k) => o[k]));
  d.moves = rows(L_MOVE, L.moves); d.projectBalls = rows(L_PROJ, L.projectBalls); d.addBalls = rows(L_ADD, L.addBalls);
  d.paint = L.paintBallz.map((q) => q.map((p) => [p.diameter, p.fuzz, p.color, ...p.dir]));
  d.adjust = Object.fromEntries(Object.values(L.clothingAdjust).map((a) => [String(a.slot), [...a.offset, a.scale]]));
  d.fur = L.fur === null ? null : [L.fur.markingFactor, L.fur.spotFactor];
  return d;
}

const handlers = {
  ...filterHandlers,
  planBody,
  worldQuery,
  mindBody,
  petcase, numAdopted,
  diary: ({ case: c }) => runDiary(c),
  petdraw,
  scriptvm,
  family,
  birthLive,
  toyLive, sceneLive, sessionLive, petToy, petLive, petSession,
  ...handHandlers,
  rand({ seed, n }) {
    const r = new MsvcRand(seed);
    return Array.from({ length: n }, () => r.rand());
  },
  trig() { return { cos: Array.from(COS), sin: Array.from(SIN) }; },
  normAngle({ xs }) { return xs.map(normAngle); },
  xround({ xs }) { return xs.map(xround); },
  rotate({ cases }) {
    return cases.map(([v, a1, a2, a3, a4]) => { const w = [...v]; rotatePoint(w, a1, a2, a3, a4); return w; });
  },
  headRotation({ cases }) {
    return cases.map(([v, hp, c]) => { const w = [...v]; headRotation(w, hp, c); return w; });
  },
  circleTables({ seed }) {
    const t = tables(seed);
    return { ind: t.ind.map((a) => Array.from(a)), width: Array.from(t.width) };
  },
  circles({ seed, cases }) {
    const t = tables(seed);
    return cases.map((cs) => {
      const port = new Port(cs.W, cs.H, cs.fill, cs.origin);
      port.initCircleLookup(t);
      if (cs.translate) port.translate = cs.translate;
      let tex = null;
      if (cs.tex) tex = new Texture(Uint8Array.from(Buffer.from(cs.tex.mem, 'base64')), cs.tex.w, cs.tex.h, cs.tex.rb, cs.tex.tile_w, cs.tex.tile_h);
      const crb = makeCrb(cs.crb, tex);
      const ok = fillCircleEx(port, crb);
      return { ok: !!ok, mem: Buffer.from(port.mem).toString('base64'), rect: crb.rect, fuzz: crb.fuzz,
        angle: crb.angle, texoff: crb.texoff };
    });
  },
  // sequential thick lines sharing one RNG stream and one LineStatics (as in the original)
  lines({ seed, translate, cases }) {
    const rng = new MsvcRand(seed);
    new CircleTables(rng);                    // same rand() consumption as the circle tables
    const statics = new LineStatics();
    return cases.map((cs) => {
      const port = new Port(cs.W, cs.H, cs.fill, cs.origin);
      const lrb = { ...cs.lrb, texture: null };
      if (cs.tex) {
        lrb.texture = { pixels: Uint8Array.from(Buffer.from(cs.tex.pix, 'base64')), w: cs.tex.w, h: cs.tex.h, rb: cs.tex.w };
      }
      drawLineLrb(port, lrb, translate, statics, rng);
      return { mem: Buffer.from(port.mem).toString('base64'), fuzz: lrb.fuzz, rand: rng.s };
    });
  },
  whiskers({ seed, cases }) {
    const rng = new MsvcRand(seed);
    new CircleTables(rng);
    return cases.map((cs) => {
      const port = new Port(cs.W, cs.H, cs.fill, cs.origin);
      if (cs.whisker) drawWhisker(port, { tick: cs.tick, x1: cs.p1[0], y1: cs.p1[1], x2: cs.p2[0], y2: cs.p2[1], colour: cs.colour }, rng);
      else drawLine1px(port, cs.p1, cs.p2, cs.colour);
      return { mem: Buffer.from(port.mem).toString('base64'), rand: rng.s };
    });
  },
  // XDrawCurveHack: the bytes it wrote (offsets in the top-down port)
  // XDrawText's callers (tools/emu_text.py): the calls
  text({ cases }) {
    return cases.map(([what, names, a, b, press]) => {
      if (what !== 'hart') return [0, 1].map((i) => TD.buttonText(names[i], a[i], b[i], press[i]));
      return b ? [TD.lineText(`${names[0]} and ${names[1]}`, a, 0x3C), TD.lineText(names[2], a, 0)] : [];
    });
  },
  textTables() { return [TD.CELL, TD.WIDTHS]; },
  curve({ cases }) {
    return cases.map(([a, b]) => {
      const port = { W, H, img: new Uint8Array(W * H).fill(7) };
      drawCurve(port, a, b, 0xF4);
      const out = [];
      port.img.forEach((c, i) => { if (c !== 7) out.push(i); });
      return out;
    });
  },
  // PetSprite methods on a stub pet (tools/emu_behave.py)
  arrive({ cases }) {
    return cases.map((c) => {
      const b = Object.create(LocomoteMixin.prototype);
      Object.assign(b, { sprite: 'me', f3DD8: 'dd8', f3DC8: c.dc8, f3E08: c.f3E08, f3D60: c.f3D60, f3D64: c.f3D64,
        f3D68: c.f3D68, f3D6C: c.f3D6C, f3D80: c.f3D80, getSpriteLocation1: (s) => c[s],
        getSpriteDrawRect1: (s) => (s === 'me' ? c.rs : c.rt), isSpriteInShelf1: () => !!c.shelf,
        isSpriteAboveHorizon1: () => !!c.above, getSpriteRotation1: () => c.rot });
      return b.isLocomotionTargetReached('t') ? 1 : 0;
    });
  },
  catchToy({ cases }) {
    return cases.map((c) => {
      const b = Object.create(LocomoteMixin.prototype), r = new MsvcRand(c.seed);
      let n = 0;
      Object.assign(b, { sprite: 'me', rng: { rand() { n++; return r.rand(); } },
        vm: { startPose: c.pose, env: { shl30: !!c.shl30 } }, getSpriteLocation1: () => c.loc,
        getSpriteRotation1: () => c.rot, getPetBiorhythm2: () => c.age, mapFromUNeutral: (k) => 1000 + k,
        mapTraitToRange: (t, lo, hi) => lo + Math.trunc((hi - lo) * c.trait / 100) });
      const [ok, ua, pt] = b.computeCatchToyStuff(c.my, c.toy, c.prev);
      return [ok ? 1 : 0, ok ? ua : null, ok ? [...pt] : null, n];
    });
  },
  carryDock({ cases }) {
    return cases.map((c) => {
      const log = [];
      const mapFromUBall = (k) => 2000 + k;
      const baby = { pet: { brain: { mapFromUBall } } };
      const b = { sprite: 'me', f4B20: baby, f4B80: [0, 0], mapFromUBall, isShelfHere: () => !!c.shelf,
        isSpriteJuxtaposedWithShelf1: (s) => c.jux[s === baby ? 0 : 1],
        vm: { pushScriptElements: (v, ball, x, y) => log.push(['align', ball, x, y]) },
        pushUAction: (u) => log.push(['ua', u]), setPlanStepStatus: (k) => log.push(['status', k]),
        setDrawRect: (q) => log.push(['rect', ...q]), getSpriteDrawRect1: () => [10, 20, 110, 220] };
      return c.ticks.map((tk, t) => {
        log.length = 0;
        b.getBallPoint = (s) => (s === baby ? tk.b2 : tk.mouth);
        b.popScript = () => [!!tk.popped, tk.r];
        b.cued = () => !!tk.cue;
        INFANT_STATES[0x16](b, t === 0, false);
        return log.slice();
      });
    });
  },
  shelfDock({ cases }) {
    const mid = (q) => [Math.trunc((q[0] + q[2]) / 2), Math.trunc((q[1] + q[3]) / 2)];
    return cases.map((c) => {
      const log = [], b = Object.create(SensorsMixin.prototype), at = () => [500, 500];
      Object.assign(b, { sprite: 'me', f4B20: 'toy', f4B30: null, f4B80: [0, 0], f3C84: -1, f3C8C: 0, f3C90: 0, f3C88: 0, f3C78: 2, f3C74: 0x4A, f3CB8: 0,
        rng: { rand: () => 0 }, vm: { env: { shl30: true }, pushScriptElements() {} }, getIsAdult: () => true, isShelfHere: () => true,
        spriteRect: (sp) => c[sp], caseObj: () => ({ s: { rect: c.case } }), getBounceDockPoint: () => mid(c.toy),
        isPointAboveHorizon1: () => false, isThisAPet: () => false, cued: () => false, mapFromUBall: (n) => n, mapFromUAction: (n) => n,
        getBallPointAfterSimulation: at, getBallPoint: at,
        pushUAction: (u) => log.push(['ua', u]), setPlanStepStatus: (k) => log.push(['status', k]) });
      for (const t of [0, 1]) { b.popScript = () => [false, t]; stateBounceDock(b, t === 0, false); }
      return log;
    });
  },
  // a walk's tick when the gait's script has ended; chooseGait's first call (getTraitValue2) stands for the gait choice
  walkEnd({ cases }) {
    return cases.map((c) => {
      const log = [], GAIT = {}, pts = { me: c.me, t: c.t, pt: c.pt };
      const b = Object.create(LocomoteMixin.prototype);
      const at = { place: (x, y) => { pts.pt = [x, y]; } };
      const loc = (s) => pts[s === at ? 'pt' : s];
      Object.defineProperty(b, 'infant', { value: 0 });
      Object.assign(b, { sprite: 'me', f3DD8: 't', f3D88: c.mode, f3D84: 0x21, f3DAC: 0, f3DB0: 0, f3DB4: 0, f4928: 0, f3D94: 0, f3D98: 0,
        f4AE0: at, f4B00: at, shl: { b2B: 0 }, rng: { rand: () => 0 }, vm: { startPose: 0, nbs: {}, env: { shl30: true } },
        gm: { activeGoalToken: () => ({ goal: 1, sp1: null, sp2: null, pt: { plan: 0x56, step: 9 } }) },
        getSpriteScreenArea: () => c.area, screen: () => [0, 0, 1024, 768], getSpriteLocation1: loc,
        getSpriteDrawRect1: (s) => (s === 'me' ? c.rs : c.rt), areaHorizonAt: () => c.horizon, isThisAPet: () => false,
        mapFromUBall: (n) => n, isSpriteInShelf1: () => !!c.shelf, isShelfHere: () => false, isSpriteAboveHorizon1: () => false,
        getSpriteRotation1: () => c.rot, spriteSpeed: () => c.speed, amIOverlappingWithSprite1: () => !!c.overlap,
        checkForCustomLocomoteConditions: () => false, checkForBlendAlign: () => false, mapAndPlayPetSound() {},
        popScript: () => [false, 1], ev() {}, newState: (n) => log.push(['state', n]), setPlanStepStatus: (n) => log.push(['status', n]),
        getTraitValue2() { log.push(['gait']); throw GAIT; } });
      for (const k of ['f3E08', 'f3D60', 'f3D64', 'f3D68', 'f3D6C', 'f3D70', 'f3D7C', 'f3DC4', 'f3E24', 'f4B78', 'f3D78', 'f3D79',
        'f3D80', 'f3D81', 'f3DA4', 'f3DC8']) b[k] = c[k];
      try { statePerformLocomote(b, false, false); } catch (ex) { if (ex !== GAIT) throw ex; }
      return log;
    });
  },
  hopTurn({ turns, frames }) {
    return frames.map((n) => turns.map((d) => {
      const f = makeFudgers('pet')[0];
      f.setAimRate(2000); f.setAimTarget(d); f.aimOff = 0;
      let v = 0;
      for (let i = 0; i < n; i++) v = f.internalUpdate(v);
      return v;
    }));
  },
  // [goal, status, mode] -> [status, mode, UpdateGoals calls], null when the body needs more than the stub has
  goalTail({ cases }) {
    const TRAP = {};
    const trap = (own, ok) => new Proxy(own, { get(o, k) {
      if (k in o) return o[k];
      if (ok.test(k)) return 0;
      throw TRAP;
    } });
    return cases.map(([goal, status, mode]) => {
      const t = new GoalToken(goal, 0, {}, {}, 0, 0, 0);
      t.status = status; t.f3C = mode; t.pt.a28 = t.pt.a2c = t.pt.a30 = 0;
      let n = 0;
      const gm = trap({ goals: [t], activeGoalToken: () => t, updateGoals() { n++; }, setActiveGoalStatus(v) { t.status = v; } }, /^$/);
      const b = trap({ sprite: 'me', rng: new MsvcRand(5), shl: { b2B: 0 }, vm: { env: { shl30: 0 } }, gm }, /^f[0-9A-F]{4}$/);
      if (!GOAL_EXECUTES[goal]) return 'none';
      try { GOAL_EXECUTES[goal](b, t); } catch (ex) { if (ex === TRAP) return null; throw ex; }
      return [t.status, t.f3C, n];
    });
  },
  // istream number readers (tools/emu_istream.py): [text, ops] -> [[value bits (hex), pos, state], ...]
  istream({ cases }) {
    const b = Buffer.alloc(8);
    return cases.map(([text, ops]) => {
      const st = new IStream(text);
      return [...ops].map((op) => {
        b.writeDoubleBE(op === 'd' ? st.readDouble(99.0) : st.readInt(77));
        return [b.toString('hex'), st.pos, st.state];
      });
    });
  },
  // Linez::Average (tools/emu_growth.py fields: [adult, child, w])
  average({ cases }) { return cases.map(([a, b, w]) => linezFields(new Linez(null, 1).average(linezOf(a), linezOf(b), w))); },
  growth({ ages }) { return ages.map(growthOf); },
  // AlpoSprite::DoDefaultPhysics cases (tools/emu_toyphys.py format)
  toyphys({ cases }) { return cases.map(toyphysCase); },
  // tools/emu_tests.py test_toy3d
  toy3dRot({ cases }) { return cases.map(([axis, ang]) => [axisRotate(axis, ang)]); },
  toy3dMat({ ms }) { return ms.map((m) => [convertTo(m), orthogonalize(m, 2)]); },
  toy3dAlign({ cases }) {
    return cases.map((c) => {
      const aims = [];
      let rect = null;
      const nbs = { scale_xyz: [0, 0, 0], pet_scale: c.scale, roll: 0, rot: c.rot, bounds: [], head: [0, 0, 0], lids: [0, 0] };
      const pt = (i) => c.balls[i].map((q) => Math.trunc(q * (100 + nbs.scale_xyz[2]) / 100));
      const xb = { getCartesian(s) { s.bounds = [...c.bounds]; return { balls: c.balls.map((_, i) => pt(i)), bbox: [0, 0] }; } };
      const vm = { nbs, cbs: null, fudgers: Array.from({ length: 59 }, () => ({ aimOff: 1 })) };
      const b = Object.create(T3[c.cls].prototype);
      const t = { ballz: { vm, xb, aim: (i, v) => aims.push([i, v]), setDrawRect: (q) => { rect = q; } }, vars: {} };
      b.alignToPoints(null, t, c.p1, c.p2, T3.alignStruct(...c.st));
      const res = [rect, nbs.scale_xyz[2], nbs.roll, aims.splice(0)];
      b.petSnapPoint = () => c.p1;
      b.putToyInHand = () => {};
      b.alignHeldToyToPet({ chist: [c.p2] }, t, null);
      return [...res, aims];
    });
  },
  toyphys2d({ cases }) { return cases.map(toyphys2DCase); },
  // SurfaceMap queries: { srf, pp, q: [['h', l, r] | ['b', x, y, d], ...] } per map
  surface({ maps }) {
    return maps.map(({ srf, pp, q }) => {
      const m = new SurfaceMap(srf, pp);
      return q.map((a) => (a[0] === 'h' ? m.lowestHorizon(a[1], a[2]) : m.bouncey(a[1], a[2], a[3])));
    });
  },
  // ZOrder sequences: per case one persistent state, frames in order; both JS implementations
  zorder({ cases }) {
    return cases.map((cs) => {
      const K = cs.key, eyes = cs.eyes;
      const xb = Object.create(XBallz.prototype);
      Object.assign(xb, {
        L: { keyBalls: { head: K[0], chest: K[1], neck: K[2], jaw: K[3], tongue1: K[4], tongue2: K[5], chin: K[6], butt: K[8] },
          eyes: { rightEye: eyes[0], leftEye: eyes[1] }, zShadeSlope: cs.slope, hasJaw: cs.hasJaw, hasChin: cs.hasChin },
        order: Array.from({ length: 512 }, (_, i) => i), shade: new Array(512).fill(0), prevDz: new Array(512).fill(9999),
        nb: cs.nb, addActive: cs.addActive });
      const st = new BallzDrawState();
      const pose = [], rend = [];
      for (const fr of cs.frames) {
        xb.zorder({ total: cs.n, balls: fr.z.map((z) => [0, 0, z]), depth: fr.zrange }, fr.tol);
        pose.push({ order: xb.order.slice(0, cs.n), shade: xb.shade.slice(0, cs.n), last: xb.prevDz.slice(0, cs.n) });
        st.forceSort = fr.tol === 0;
        const active = Array.from({ length: cs.n }, (_, i) => i < cs.nb || cs.addActive[i - cs.nb] > 0);
        zorder(st, fr.z, cs.n, active, K, eyes, fr.zrange, cs.slope, cs.hasJaw && cs.hasChin);
        rend.push({ order: st.order.slice(0, cs.n), shade: st.zshade.slice(0, cs.n), last: st.zlast.slice(0, cs.n) });
      }
      return { pose, rend };
    });
  },
};

// tools/emu_ballz.py: whole pet frames of faithful/pet.js; one rand() stream, circle tables and line statics
// for all pets -> the md5 of each frame's port memory (with stacked sprites: of the stage's window)
handlers.ballzframe = async (j) => {
  const ROOT = new URL('../data/', import.meta.url);
  const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const json = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
  const io = { fetchBuf, fetchJson: json, manifest: await json('manifest.json'), palette: await json('palette.json'), exeTables: await json('exe_tables.json') };
  const colors = makeColorTables(io.palette), rng = new MsvcRand(j.seed), tab = new CircleTables(rng), lines = new LineStatics();
  const out = [], strips = {};
  if (j.pets.some((c) => c.win)) for (const [i, t] of j.toys.entries()) strips[t] = await loadFilmstrip(io, t, j.strips[i]);
  for (const c of j.pets) {
    const pd = await PetDrawer.create(io, c.lnz, { seed: c.seed, colors });
    pd.rng = rng; pd.tables = tab; pd.dstate.lines = lines;
    if (c.clothes.length) {
      for (const n of c.clothes) await loadClothesKit(io, n);
      dressForTest({ drawer: pd }, c.clothes);
    }
    for (const fr of c.frames) {
      if (fr.dress === 'off') takeOffAll(clothingOf(pd.L));
      else if (fr.dress === 'on') putOnAll(clothingOf(pd.L), pd);
      const st = pd.defaultState(fr.st.frame, structuredClone(fr.st));
      await pd.xb.prepare(st);
      let port;
      if (fr.stk) { port = new StagePort(...c.win); port.mem.fill(fr.fill); } else port = new Port(c.size[0], c.size[1], fr.fill, c.origin);
      const q = fr.clip, clip = q ? PetSprite.prototype.ballClip.call({ brain: { clipOn: 1, clipTop: q.top, clipBottom: q.bottom, clipRect: q.rect } }, port, fr.rect) : null;
      let stk = null;
      if (fr.stk) {
        const beh = {};
        const sp = (o) => {
          const t = { id: `s${Object.keys(beh).length}`, strip: strips[o.toy[0]], frame: o.frame, rect: [...o.rect], draw: null };
          beh[t.id] = o.toy[1] === 'bowl' ? { drawFrontItems: SpriteBowl.prototype.drawFrontItems } : null;
          return t;
        };
        const arr = [];
        for (const [b, o] of Object.entries(fr.stk.arr)) { while (arr.length <= +b) arr.push(null); arr[+b] = sp(o); }
        const vars = { ballzStacked: arr, ballzStacked1: fr.stk.one ? sp(fr.stk.one) : null };
        stk = stackedHook({ beh, st: null }, { vars }, PetSprite.prototype.headTotal.call({ xb: pd.xb }));
      }
      pd.drawInto(port, st, fr.rect.slice(0, 2), fr.r, fr.tick, stk, clip);
      let mem = port.mem;
      if (fr.stk) {                                    // the window, its rows bottom-up as in memory
        const m = port.margin, w = port.wW, h = port.wH;
        mem = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) mem.set(port.mem.subarray((y + m) * port.rb + m, (y + m) * port.rb + m + w), y * w);
      }
      out.push(createHash('md5').update(mem).digest('hex'));
    }
  }
  return out;
};

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', async () => {
  const jobs = JSON.parse(input);
  const out = [];
  for (const j of jobs) {
    const h = handlers[j.kind];
    if (!h) { out.push({ error: 'unknown job ' + j.kind }); continue; }
    try { out.push(await h(j)); } catch (e) { out.push({ error: String(e && e.stack || e) }); }
  }
  process.stdout.write(JSON.stringify(out));
});
