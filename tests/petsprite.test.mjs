// A pet in a playscene (faithful/petsprite.js + the VM's rect hooks) against tools/petsprite.py.
// Fixtures: python tools/gen_petsprite_fixtures.py (gitignored); skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { SceneRun } from '../faithful/sceneanim.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { statesDiffer } from '../faithful/petsprite.js';
import { brainTables } from '../faithful/petbrain.js';
import { ballState } from '../faithful/pose.js';
import { PointSprite } from '../faithful/locomote.js';
import { handPoint } from '../faithful/pethand.js';
import { GoalToken } from '../faithful/goalmanager.js';
import { loadClothesKit, dressForTest } from '../faithful/clothes.js';
import { setGroupColor, applyToScene } from '../faithful/paint.js';
import { makeLovers } from '../faithful/goallove.js';
import { buttonPoint } from '../faithful/hart.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/petsprite/cases.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_petsprite_fixtures.py)';

const fetchBuf = async (p) => { const b = await readFile(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
let io = null, colors = null, pal = null, itable = null;
const bdts = new Map();     // BDT path -> buf

// every BDT of the drawer's ballz libraries -> Map(global group -> buf)
async function allBdt(pd) {
  const m = new Map();
  for (const [g, p] of pd.bdtPaths()) {
    if (!bdts.has(p)) bdts.set(p, await fetchBuf(p));
    m.set(g, bdts.get(p));
  }
  return m;
}

const cases = have ? JSON.parse(await readFile(FIX, 'utf8')) : [];

for (const c of cases.length ? cases : [{ name: 'petsprite fixtures' }]) {
  test(`petsprite ${c.name} matches tools/petsprite.py`, { skip }, async () => {
    if (!io) {
      io = { fetchBuf, fetchJson: json, manifest: await json('manifest.json'), palette: await json('palette.json'),
        exeTables: await json('exe_tables.json') };
      colors = makeColorTables(io.palette);
      pal = loadGamePalette(io.palette); itable = buildITable(pal);
    }
    // the frames go through XStage::DrawSprites (faithful/xstage.js) when the fixture has their screens:
    // the pet is drawn each frame (its whiskers draw rand())
    const stage = c.ticks[0]?.screen !== undefined ? 'dirty' : null;
    const run = await SceneRun.create(io, c.scene, { seed: c.seed, case: !!c.case, stage, pal, itable });
    for (const [n, xy] of c.toys ?? []) { await run.loadToy(io, n); run.makeToy(n, xy); }   // (test setup) more toys on the floor
    const pd = await PetDrawer.create(io, c.lnz, { seed: 1, randSeed: 1, colors });
    const groups = await allBdt(pd);
    const scp = await loadScpFor(io, c.lnz, pd.xb.species);
    const brain = c.brain ? await brainTables(io, c.lnz) : null;
    const pet = run.addPet(pd, (g) => groups.get(g), scp, c.actions, c.at, brain);
    let other = null;                                   // a second brain pet (faithful/goalsocial.js)
    if (c.pet2) {
      const qd = await PetDrawer.create(io, c.pet2[0], { seed: 1, randSeed: 1, colors });
      const qg = await allBdt(qd);
      const qs = await loadScpFor(io, c.pet2[0], qd.xb.species);
      other = run.addPet(qd, (g) => qg.get(g), qs, [], c.pet2[1], await brainTables(io, c.pet2[0]));
    }
    if (c.goal || c.event || c.attach) for (const q of [pet, other]) q?.brain.knowRunToys();   // (test setup) toys the pets know
    if (c.dress) {                                      // PORT (test setup): clothes put on (faithful/clothes.js)
      for (const n of c.dress) await loadClothesKit(io, n);
      dressForTest(pet, c.dress);
    }
    if (c.paint) {                                      // PORT (test setup): colour groups painted (faithful/paint.js)
      for (const [g, col] of c.paint) setGroupColor(pet.drawer, g, col);
      applyToScene(pet.drawer);
    }
    if (c.climbable) pet.brain.areaGetHasClimbableWalls = () => true;   // PORT (test setup): Area_Playpen's walls
    if (c.event && Array.isArray(c.event[2])) await run.loadToy(io, c.event[2][1]);
    for (const [k, t] of c.ticks.entries()) {
      const click = c.clicks?.[String(run.tick + 1)];   // a scripted mouse click (SceneRun.click)
      if (click) run.click(...click);
      if (c.attach && run.tick + 1 === c.attach[0]) {   // PORT (test setup): the toy taken in the pet's mouth
        const toy = run.area.find((s) => s.id === c.attach[1]);
        pet.brain.attachSprite(toy, pet.brain.mapFromUBall(c.attach[2]));
      }
      if (c.lovers !== undefined && run.tick + 1 === c.lovers) makeLovers(pet.brain, other.brain);   // PORT (test setup)
      const h = run.hart ?? null;                      // the user clicks the heart's button once it shows
      if (c.hart_click && h !== null && h.inArea(run) && h.countdown === 0 && h.state === 0 && !run.button) run.click(...buttonPoint(run));
      if (c.goal && run.tick + 1 === c.goal[0]) {       // PORT (test setup): a goal added with a scene sprite as sp1
        const sp1 = c.goal[2] === null ? null : run.area.find((s) => s.id === c.goal[2]);
        const sp2 = c.goal.length > 6 ? run.area.find((s) => s.id === c.goal[6]) : null;
        pet.brain.gm.addGoal(new GoalToken(c.goal[1], 100, sp1, sp2, ...c.goal.slice(3, 6)));
        // PORT (test setup): the same goal on the other, toward the pet
        if (c.both) other.brain.gm.addGoal(new GoalToken(c.goal[1], 100, sp1, pet.brain.sprite, ...c.both));
      }
      if (c.event && run.tick + 1 === c.event[0]) {     // PORT (test setup): an event pushed on the pet
        const e1 = c.event[2];
        const sp1 = Array.isArray(e1) ? run.makeToy(e1[1], e1[2], true, e1[3])
          : e1 === null ? null : run.area.find((s) => s.id === e1);
        for (const [k2, v] of Object.entries(c.event[4] ?? {})) sp1.vars.adj[Number(k2)] = v;
        pet.brain.pushEvent(c.event[1], sp1, c.event[3] === 'cursor' ? pet.brain.cursorSprite : null);
      }
      if (c.hand && run.tick + 1 === c.hand[1]) {       // the hand starts at ball MapFromUBall(2) (or the held toy)
        assert.deepEqual(handPoint(pet, c.hand[0]), c.input[String(c.hand[1])].slice(1, 3), `tick ${run.tick + 1}: hand point`);
      }
      const inp = c.input?.[String(run.tick + 1)];      // the scripted hand (SceneRun.press / move / release)
      if (inp) run[inp[0]](...inp.slice(1));
      const nEv = run.events.length;
      run.step();
      const where = `tick ${run.tick} (#${k})`;
      assert.deepEqual(run.area.map((p) => p.id), t.order, `${where}: order`);
      assert.equal(pet.vm.nbs.frame, t.frame, `${where}: frame`);
      assert.deepEqual(pet.s.rect, t.rect, `${where}: rect`);
      assert.equal(run.rng.s, t.rng, `${where}: rand state`);
      if (t.screen !== undefined) assert.equal(createHash('md5').update(run.screen).digest('hex'), t.screen, `${where}: screen`);
      assert.deepEqual(run.events.slice(nEv).filter((e) => e[2] === 'pet').map((e) => ids(e[3])), t.events, `${where}: events`);
      assert.deepEqual(run.events.slice(nEv).filter((e) => e[2] === 'sound' && e[1] === pet.s.id).map((e) => [...e[3]]),
        t.sounds, `${where}: sounds`);
      if (t.hand) {                       // the user's hand (faithful/pethand.js): state, z bias, s_UserGrab
        assert.deepEqual([pet.brain.sm.cur, pet.s.z, (run.vars.sUserGrab ?? null) !== null], t.hand, `${where}: hand`);
      }
      if (t.nballs !== undefined) assert.equal(pet.xb.nb + pet.xb.nadd, t.nballs, `${where}: balls`);
      if (t.pet2) assert.deepEqual([other.brain.sm.cur, other.vm.nbs.frame, other.s.rect], t.pet2, `${where}: pet2`);
      if (t.dirt !== undefined) {                       // the dig sprites (faithful/digsprites.js, faithful/toyballz.js)
        assert.deepEqual(run.area.filter((p) => p.id.startsWith('dirt:') || p.id.startsWith('hole:')).map((p) => [p.id, p.frame, p.rect,
          ...(p.ballz ? [p.ballz.vm.nbs.frame, p.ballz.getNumFramesRemaining()] : [])]), t.dirt, `${where}: dig sprites`);
      }
      if (t.hart !== undefined) {                       // g_Hart (faithful/hart.js)
        const g = run.hart ?? null;
        assert.deepEqual(g === null ? null : [g.inArea(run), g.s.frame, g.s.rect, g.countdown, g.state, g.press, g.button], t.hart, `${where}: hart`);
      }
      if (t.case) {                       // the carrying case and its pet door (faithful/petcase.js)
        const k = run.case, d = k.door;
        assert.deepEqual({
          state: pet.brain.sm.cur, zfix: [pet.s.zfix ?? null, pet.s.zmode ?? null],
          rect: k.s.rect, frame: k.s.frame,
          door: [d.state, d.hold, d.s.frame, d.s.rect, d.lockCur, d.inside.length],
          buttons: [k.bstate, k.press, k.out, k.size, run.shl.f386],
          events: run.events.slice(nEv).filter((e) => e[1] === 'case' || e[1] === 'case:door').map((e) => [e[1], e[2], ...ids(e[3])]),
        }, t.case, `${where}: case`);
      }
    }
    await run.loadBackground(io, pal, itable);
    assert.equal(createHash('md5').update(run.compose().img).digest('hex'), c.md5, 'composed port');
  });
}

// an event's arguments with sprites (scene dicts) as their ids, as gen_petsprite_fixtures.py writes them
const ids = (ev) => ev.map((a) => (Array.isArray(a) ? ids(a) : a instanceof PointSprite ? `pt:${a.name}`
  : a !== null && typeof a === 'object' && 'id' in a ? a.id : a));

test('MoveFrameRect state compare ignores heading and bounds only', () => {
  const a = ballState({ pivot: -2, tick: 0, heading: 0 }), b = ballState({ pivot: -2, tick: 0, heading: 5 });
  b.bounds = [1, 2, 3, 4, 5, 6, 7];
  assert.equal(statesDiffer(a, b), false);
  b.tick = 1;
  assert.equal(statesDiffer(a, b), true);
});
