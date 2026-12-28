// Scene animation (faithful/sceneanim.js + faithful/scenebeh/*.js) against the Python reference
// (tools/sceneanim.py + tools/scenebeh/*.py).  Fixtures: python tools/gen_sceneanim_fixtures.py
// (gitignored, derived from game data); skipped when data/ or the fixtures are missing.
import { MEM_LNZ } from '../faithful/lnz.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { SceneRun, FilmPlayer } from '../faithful/sceneanim.js';
import { loadGamePalette, buildITable } from '../faithful/render.js';
import { MsvcRand } from '../faithful/petmath.js';
import { PointSprite } from '../faithful/locomote.js';
import { giveGift, addHostGoal, CURSOR } from '../faithful/hostchar.js';
import { Oberon, makeLnzPet } from '../faithful/oberon.js';
import { setDesktop, resizePlaypen } from '../faithful/exeareas.js';
import * as VO from '../faithful/voice.js';                                // VOICE
import { Registry } from '../faithful/shell.js';
import { moveIntoLair, lairList } from '../faithful/mice.js';
import { kitLnz } from '../faithful/genetics.js';
import { PetSprite } from '../faithful/petsprite.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { brainTables, EMPTY } from '../faithful/petbrain.js';
import { loadClothesKit, dressForTest, preloadLnzKits } from '../faithful/clothes.js';
import { texts } from '../faithful/textdraw.js';
import { GoalToken } from '../faithful/goalmanager.js';
import { snapshot } from '../faithful/toyguard.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = process.env.SCENEANIM_FIX ? new URL(`file:///${process.env.SCENEANIM_FIX.replace(/\\/g, '/').replace(/^\//, '')}`) : new URL('../fixtures/sceneanim/cases.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_sceneanim_fixtures.py)';

// Windows refuses to open a file now and then when several test runs go at once (code UNKNOWN): only that is tried again
const readAsset = async (p, enc) => {
  for (let k = 0; ; k++) {
    try { return await readFile(new URL(p, ROOT), enc); } catch (e) {
      if (e.code !== 'UNKNOWN' || k === 6) throw e;
      await new Promise((r) => setTimeout(r, 100 << k));
    }
  }
};
const fetchBuf = async (p) => { const b = await readAsset(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const io = { fetchBuf, fetchJson: async (p) => JSON.parse(await readAsset(p, 'utf8')) };

let pal = null, itable = null;
// event arguments: sprites as their ids, point sprites as 'pt:<name>', brains / PetSprites as their
// sprite's id (tools/gen_sceneanim_fixtures.py ids)
const ids = (ev) => ev.map((a) => (Array.isArray(a) ? ids(a) : a instanceof PointSprite ? `pt:${a.name}`
  : a !== null && typeof a === 'object' && 'id' in a ? a.id
    : a !== null && typeof a === 'object' && a.pet?.s ? a.pet.s.id
      : a !== null && typeof a === 'object' && a.s && typeof a.s === 'object' ? a.s.id : a));
// $SCENEANIM_PART "k/n" (tests/sceneanim1..4.test.mjs): every nth case from the kth on; unset: all of them
const [part, parts] = (process.env.SCENEANIM_PART ?? '1/1').split('/').map(Number);
const cases = have ? JSON.parse(await readFile(FIX, 'utf8')).filter((_, i) => i % parts === part - 1) : [];

// a pet's assets for makeLnzPet (as tests/petsprite.test.mjs loads them)
let petIo = null, colors = null;
async function ensurePetIo() {
  if (!petIo) {
    petIo = { ...io, manifest: await io.fetchJson('manifest.json'), palette: await io.fetchJson('palette.json'),
      exeTables: await io.fetchJson('exe_tables.json') };
    colors = makeColorTables(petIo.palette);
  }
}
async function petKit(name, seed = 1) {
  await ensurePetIo();
  const [lnz, child] = kitLnz(name);
  const pd = await PetDrawer.create(petIo, lnz, { seed, randSeed: 1, colors, child });
  await preloadLnzKits(petIo, pd.adult);   // the clothes its LNZ names
  const groups = new Map();                    // every BDT of its ballz libraries (the Bunny's BN after CAT)
  for (const [g, p] of pd.bdtPaths()) groups.set(g, await fetchBuf(p));
  return { pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(petIo, lnz, pd.xb.species), tables: await brainTables(petIo, lnz) };
}

// a registry as plain JSON, bools as numbers (4 / 1 byte values: the twins write either)
const plainReg = (v) => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'boolean' ? +x : x));

// tools/oberon.py sessions (tools/gen_sceneanim_fixtures.py run_session_case)
// (timer cases: PetzApp_TimerFrame frames, input, dialog answers and a quit / reload; the pets the
// session makes get the kits made ahead in their order, PetSprite takes the coat from its own seed)
async function runSession(c) {
  const kits = new Map();
  await ensurePetIo();
  // one kit per pet makeLnzPet makes (c.adopted_kits: tools/gen_sceneanim_fixtures.py counts them)
  for (const e of c.adopted) {
    if (kits.has(e.lnz)) continue;
    const q = [];
    for (let i = 0; i < Math.max(1, (c.adopted_kits ?? {})[e.lnz] ?? 1); i++) q.push(await petKit(e.lnz));
    kits.set(e.lnz, q);
  }
  const pool = new Map();
  // the in-memory Linez the session draws (a newborn's mixed Linez: faithful/genetics.js newbornLnz)
  for (const [n, t] of Object.entries(c.mem_lnz ?? {})) MEM_LNZ.set(n.slice(n.lastIndexOf('/') + 1).toUpperCase(), t);
  for (const lnz of c.made ?? []) { if (!pool.has(lnz)) pool.set(lnz, []); pool.get(lnz).push(await petKit(lnz, 0)); }
  const kitFor = (lnz) => pool.get(lnz).shift();
  const reg = new Registry(c.registry);
  const opts = { stage: 'dirty', pal, itable, kitFor, PetSprite, workH: c.work_h ?? null };
  const store0 = c.store0 ? new Map(Object.entries(c.store0).map(([k, v]) => [k, new Uint8Array(Buffer.from(v, 'base64'))])) : null;
  const unb64 = (v) => new Uint8Array(Buffer.from(v, 'base64'));      // the user's own files (tools/fixtures_shellbits.py)
  if (c.tz !== undefined) opts.tz = () => c.tz;
  opts.pictures = new Map();
  for (const [k, path] of Object.entries(c.pictures ?? {})) opts.pictures.set(k, new Uint8Array(await io.fetchBuf(path)));
  opts.userEnv = new Map(Object.entries(c.user_env ?? {}).map(([k, v]) => [k, unb64(v)]));
  let ob = await Oberon.create(petIo, { ...opts, seed: c.seed, registry: reg, adopted: c.adopted, now: c.now ?? 0, store: store0,
    reseed: c.reseed ?? null, makePet: c.adopted.length ? makeLnzPet(PetSprite, kits) : null });
  const disk0 = new Map(Object.entries(c.disk0 ?? {}).map(([k, v]) => [k, unb64(v)]));   // the player's own files (faithful/petimport.js)
  for (const [k, v] of disk0) ob.disk.set(k, v);
  if (c.fun_pack !== undefined) ob.funPack = c.fun_pack;
  if (c.publisher !== undefined) ob.publisher = c.publisher;
  if (c.knows_toys) ob.letPetsKnowToys();             // test setup: adopted pets that know every toy
  if (c.tick0) ob.tick = c.tick0;                    // test setup: the frame counter it starts at
  if (c.phrases) VO.startSessionVoice(ob);           // VOICE: the stand-in engine, Mic On
  const qr = c.quit_reload ?? null;
  for (const names of Object.values(c.dress ?? {})) for (const n of names) await loadClothesKit(petIo, n);
  let words = [];                                    // XDrawText's calls: a frame has them when they change
  for (const [f, t] of c.frames.entries()) {
    // test setup: tools/gen_sceneanim_fixtures.py PLAYPEN_AGAIN
    if (c.playpen_again && (f === 2 || (qr && f === qr.frame + 2))) ob.shl.f348 = [...reg.get('Pets in Playpen', [0, 0])];
    if (qr && f === qr.frame) {
      const kept = new Map([...reg.values, ...snapshot(ob)]);    // (a room left in play has written its shelves already)
      if (!qr.crash) ob.quit();                       // (crash: the program died, no PetzApp::Cleanup)
      assert.deepEqual(plainReg(Object.fromEntries(reg.values)), plainReg(c.quit_reg), `frame ${f}: the registry after the quit`);
      // the page's guard (faithful/toyguard.js): every toy the quit saved was in the snapshot before it
      if (!qr.crash) for (const [k, v] of reg.values) if (k.endsWith("'s AlpoInfo")) for (const t of v) assert.ok(kept.get(k)?.some((q) => q.toy === t.toy), `${k}: ${t.toy} not in the snapshot`);
      const { diaryFile } = ob;
      ob = await Oberon.create(petIo, { ...opts, seed: qr.seed, registry: reg, now: qr.now, reseed: qr.reseed ?? null, store: ob.store });
      ob.diaryFile = diaryFile;
    }
    const g = c.goto[String(f)];
    if (g !== undefined) ob.goToAreaByName(g);
    const a = (c.answers ?? {})[String(f)];
    if (a !== undefined) ob.answer(a);
    for (const k of (c.keys ?? {})[String(f)] ?? []) ob.accelerator(k);
    for (const k of (c.commands ?? {})[String(f)] ?? []) {
      if (k[0] === 'wm_close') assert.equal(ob.wmClose(), false, `frame ${f}: WM_CLOSE refused`);
      else if (k[0] === 'desktop') setDesktop(ob, ...k.slice(1));
      else if (k[0] === 'size') resizePlaypen(ob, ...k.slice(1));
      else if (k[0] === 'space') ob.spaceBar(k[1]);
      else if (Array.isArray(k)) ob.photoCommand(...k.slice(1));   // ['photo', button, 1051, 1055]
      else ob.command(k);
    }
    for (const [op, ...xy] of (c.mouse ?? {})[String(f)] ?? []) ob.run[op](...xy);
    const drop = (c.drop ?? {})[String(f)];
    if (drop) {
      for (const [k, v] of Object.entries(drop)) { if (v === null) ob.store.delete(k); else ob.store.set(k, disk0.get(v)); }
      ob.filesChanged();
    }
    const home = (c.mouse_home ?? {})[String(f)];      // test setup: [a mouse, the lair it is put into]
    if (home) moveIntoLair(ob, ob.mice[home[0]], lairList(ob.run)[home[1]]);
    const goal = (c.add_goal ?? {})[String(f)];        // test setup: [goal, priority, a sprite of the area or null] for the first pet
    if (goal) ob.allPets()[0].gm.addGoal(new GoalToken(goal[0], goal[1], goal[2] ? ob.run.area.find((p) => p.id === goal[2]) : EMPTY, EMPTY));
    const dress = (c.dress ?? {})[String(f)];          // PORT (test setup): clothes on the first pet
    if (dress) dressForTest(ob.allPets()[0].pet, dress);
    if (c.phrases) VO.applyInput(ob, c.phrases[String(f)] ?? []);   // VOICE
    if (qr && f % 10 === 0) snapshot(ob);              // (changes nothing: the frames go on as in Python)
    const nEv = ob.events.length;
    const ran = c.timer ? ob.timerFrame() : ob.step();
    const run = ob.run, where = `frame ${f} (${t.area})`;
    assert.deepEqual([ob.current.name, ran, ob.tick], [t.area, t.ran, t.tick], `${where}: area, ran, tick`);
    if (c.timer) assert.deepEqual(JSON.parse(JSON.stringify(ob.ui ?? null)), t.ui, `${where}: ui`);
    assert.deepEqual(run.area.map((p) => p.id), t.order, `${where}: order`);
    assert.deepEqual(run.area.filter((p) => p.id in run.beh).map((p) => [p.id, p.frame, p.rect]), t.sprites, `${where}: sprites`);
    assert.deepEqual(ob.events.slice(nEv).map((e) => [e[0], e[1], e[2], ids([...e[3]])]), t.events, `${where}: events`);
    assert.equal(ob.rng.s, t.rng, `${where}: rand state`);
    assert.deepEqual(ob.allPets().map((b) => [b.pet.s.id, b.pet.run.name, b.pet.s.rect, b.sm.cur]), t.pets, `${where}: pets`);
    if (c.has_texts) assert.deepEqual(texts(run), words = t.texts ?? words, `${where}: texts`);
    assert.equal(createHash('md5').update(ob.screen).digest('hex'), t.screen, `${where}: screen`);
  }
  assert.equal(createHash('md5').update(ob.run.compose().img).digest('hex'), c.md5);
  if (c.diary) assert.equal(Buffer.from(ob.diaryFile).toString('hex'), c.diary, 'Travel Diary.dat');
  if (c.timer) {
    const md5s = Object.fromEntries([...ob.store.entries()].sort().map(([k, v]) => [k, createHash('md5').update(v).digest('hex')]));
    assert.deepEqual(md5s, c.store, 'the Adopted Petz files');
    assert.deepEqual(ob.adopted.map((e) => [e.id, e.name ?? null, e.module ?? null]), c.adopted_end, 'the adopted pets');
    assert.deepEqual(reg.get('Pets in Playpen', null), c.reg, 'Pets in Playpen');
    if (c.disk) {
      assert.deepEqual(Object.fromEntries([...ob.disk].map(([k, v]) => [k, createHash('md5').update(v).digest('hex')])), c.disk, 'the files elsewhere');
      assert.deepEqual([ob.dlg.f16B, ob.dlg.f170], c.dlg_flags, 'the shut off warnings');
      assert.deepEqual(ob.adopted.map((e) => { const b = e.brain && !e.brain.freed ? e.brain : null; return (b ? b.petzinfo.f5BBA0 : e.petzinfo.female) ? 1 : 0; }), c.sexes, 'the sexes');
    }
  }
}

for (const c of cases.length ? cases : [{ name: 'sceneanim fixtures' }]) {
  test(`sceneanim ${c.name} matches tools/sceneanim.py`, { skip }, async () => {
    if (c.session) {
      if (!pal) { pal = loadGamePalette(await io.fetchJson('palette.json')); itable = buildITable(pal); }
      return runSession(c);
    }
    if (!pal) { pal = loadGamePalette(await io.fetchJson('palette.json')); itable = buildITable(pal); }
    // the frames go through XStage::DrawSprites (faithful/xstage.js) when the fixture has their screens
    const stage = c.ticks[0]?.screen !== undefined ? 'dirty' : null;
    const run = await SceneRun.create(io, c.scene, { st: structuredClone(c.state), seed: c.seed, tick0: c.tick0, stage, pal, itable });
    assert.ok(run.mod, `no faithful/scenebeh/${c.scene}.js`);
    for (const [name] of c.place ?? []) await run.loadToy(io, name);   // harness: toys put in (gen_sceneanim_fixtures.py)
    for (const [name, at, vars, index] of c.place ?? []) Object.assign(run.makeToy(name, at, true, index ?? 0).vars, vars ?? {});
    for (const [k, t] of c.ticks.entries()) {
      const click = c.clicks[String(run.tick + 1)];
      if (click) run.click(...click);
      for (const [op, ...xy] of (c.mouse ?? {})[String(run.tick + 1)] ?? []) run[op](...xy);   // press / release / move
      const gift = c.gift ?? null;                     // harness: a gift for the host (gen_sceneanim_fixtures.py)
      if (gift && run.tick + 1 === gift[0] && (run.vars[gift[1]] ?? null) !== null) {
        const hb = run.vars[gift[1]];
        addHostGoal(hb, giveGift(run, hb, gift[2]), CURSOR);
      }
      const nEv = run.events.length;
      run.step();
      const where = `tick ${run.tick} (#${k})`;
      assert.deepEqual(run.area.map((p) => p.id), t.order, `${where}: order`);
      assert.deepEqual(run.area.filter((p) => p.id in run.beh).map((p) => [p.id, p.frame, p.rect]), t.sprites, `${where}: sprites`);
      assert.deepEqual(run.events.slice(nEv).map((e) => [e[0], e[1], e[2], ids([...e[3]])]), t.events, `${where}: events`);
      assert.equal(run.rng.s, t.rng, `${where}: rand state`);
      if (t.screen !== undefined) assert.equal(createHash('md5').update(run.screen).digest('hex'), t.screen, `${where}: screen`);
      if (t.toys) {
        // doubles exactly too: the trig is tools/x87.py = faithful/x87.js
        const got = run.toys.map((q) => [q.id, q.vars.s3C18, q.vars.s3BD8, q.vars.s3BE0, q.vars.s3BF8, [...q.vars.adj]]);
        assert.equal(got.length, t.toys.length, `${where}: toy count`);
        for (const [j, w] of t.toys.entries()) {
          const g = got[j];
          assert.deepEqual([g[0], g[1], g[5]], [w[0], w[1], w[5]], `${where}: toy ${w[0]}`);
          for (const k of [2, 3, 4]) assert.ok(g[k] === w[k], `${where}: toy ${w[0]} field ${k}: ${g[k]} vs ${w[k]}`);
        }
      }
    }
    await run.loadBackground(io, pal, itable);
    assert.equal(createHash('md5').update(run.compose().img).digest('hex'), c.md5);
  });
}

// A synthetic strip: frames 0..5, groups A = 0..2 (end flag on 2), B = 3..5 (no end flag).
const strip = {
  frames: [[0, 0, 10, 10, 'A', 0], [2, 0, 14, 10, '', 0], [4, 2, 20, 12, '', 4], [100, 100, 110, 120, 'B', 0], [0, 0, 1, 1, '', 0], [0, 0, 1, 1, '', 0]],
  commentIndex(n) { return this.frames.findIndex((f) => f[4] === n); },
  commentCount(i) { for (let j = i; j < this.frames.length; j++) if (this.frames[j][5] & 4) return j - i + 1; return 1; },
  bounds(i) { return this.frames[Math.max(i, 0)].slice(0, 4); },
  comment(i) { return this.frames[Math.max(i, 0)][4]; },
};

if (part === 1) {
test('Filmstrip::Update: first frame centred on the rect, then moved by the bounds deltas', () => {
  const fp = new FilmPlayer(strip), rng = new MsvcRand(1);
  fp.pushGroup('A');
  assert.equal(fp.cur, 0);                       // PushGroup sets +0x1A when it was -1
  const r = [100, 100, 110, 110];
  assert.equal(fp.update(r, rng), true);
  assert.deepEqual(r, [100, 100, 110, 110]);     // centred: same size, same centre
  fp.update(r, rng);
  assert.deepEqual(r, [102, 100, 114, 110]);     // tl += (2,0) - (0,0); size of frame 1
  fp.update(r, rng);
  assert.deepEqual(r, [104, 102, 120, 112]);
  assert.equal(fp.update(r, rng), false);        // stack empty: rect unchanged
  assert.equal(fp.cur, 2);
  assert.equal(fp.comment, 'A');
});

test('Filmstrip: GetCommentCount without an end flag is 1; unknown groups are ignored', () => {
  const fp = new FilmPlayer(strip);
  fp.pushGroup('B');
  assert.equal(fp.stack.count, 1);
  fp.pushGroup('nope');
  assert.equal(fp.stack.count, 1);
});

test('Filmstrip::Update delay: reload > 0 holds each frame reload + 1 updates', () => {
  const fp = new FilmPlayer(strip), rng = new MsvcRand(1), r = [0, 0, 10, 10];
  fp.pushGroup('A');
  fp.reload = 2;
  const seen = [];
  for (let i = 0; i < 9; i++) { fp.update(r, rng); seen.push(fp.cur); }
  assert.deepEqual(seen, [0, 0, 0, 1, 1, 1, 2, 2, 2]);
});
}
