// The crashes found while writing the modern version: what the original does instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import '../faithful/sceneanim.js';                             // first: its import cycle
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { loadClothesKit, dressForTest, removeSlot, clothesAddBallzChanged } from '../faithful/clothes.js';
import { loadScpFor, makeVm, parseScp } from '../faithful/scriptvm.js';
import { MsvcRand } from '../faithful/petmath.js';
import { FIELDS } from '../faithful/pethand.js';
import { PLANS, PLAN_NURSE } from '../faithful/born.js';
import { Brain } from '../faithful/petbrain.js';
import { STATES as FACE_STATES, ST_MALTOSCRIPT } from '../faithful/goalface.js';

const ROOT = new URL('../data/', import.meta.url);
const have = await access(new URL('manifest.json', ROOT)).then(() => true, () => false);
const skip = !have && 'data not built (extract/extract.py)';
const toAB = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const fetchBuf = async (p) => toAB(await readFile(new URL(p, ROOT)));
const fetchJson = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
const io = have ? { fetchBuf, fetchJson, manifest: await fetchJson('manifest.json'), palette: await fetchJson('palette.json'),
  exeTables: await fetchJson('exe_tables.json') } : null;

test('a pet not stroked yet has 40 petting modes 0 (+0x49B0)', () => {
  assert.deepEqual([...FIELDS.f49B0], new Array(40).fill(0));
  assert.ok(Object.isFrozen(FIELDS.f49B0));               // the default is every pet's: nothing may write into it
});

test('PlanNurse step 0x18: only the baby gives up without an action (0x004FF949)', () => {
  const play = (a28, mothers) => {
    const log = [], pt = { plan: PLAN_NURSE, status: 1, step: 0x18, a28, fB0: 0, sp1: {}, sp2: {} };
    const b = { gm: { setupGoToStep: (_, s) => log.push(['goto', s]), getCurrentPlanToken: () => pt },
      getActiveGoalOf: () => ({ pt: { plan: PLAN_NURSE, fB0: mothers } }),
      playMaltoUAction4: (...a) => log.push(['play', a[0], a[1]]) };
    PLANS[PLAN_NURSE](b, pt);
    return log;
  };
  assert.deepEqual(play(1, 0), [['play', 0, 0x167]]);
  assert.deepEqual(play(0, 0), [['goto', 0x1B]]);
  assert.deepEqual(play(0, 0x165), [['play', 0x165, 0x167]]);
});

test('a partner that found no movement to copy: a dog plays action 0, a cat\'s plan fails (OB-610)', { skip }, () => {
  const enter = (adjSpecies, ua1, ua2, partners = 0) => {
    const log = [], other = { f4B34: partners, getScriptDialogState: () => 0 };
    const b = { adjSpecies, f3E7C: ua1, f3E80: ua2, f4B30: { pet: { brain: other } }, catUa: io.exeTables.uaCat, dogUa: io.exeTables.uaDog,
      ev() {}, vm: { pushStoredAction: (a) => log.push(['action', a]) }, setPlanStepStatus: (s) => log.push(['status', s]),
      mapFromUAction: Brain.prototype.mapFromUAction, pushUAction: Brain.prototype.pushUAction,
      ifOffscreenThenAnimateOnscreen() {}, getScriptDialogState: () => 0, popScript: () => [true, 0] };
    FACE_STATES[ST_MALTOSCRIPT](b, true, false);
    return log;
  };
  assert.deepEqual(enter(1, -1, -1), [['action', 0]]);
  assert.deepEqual(enter(0, -1, -1), [['status', 4]]);
  assert.deepEqual(enter(0, 0x137, -1, 0x137), [['status', 4]]);        // its half is the second, and there is none
  assert.deepEqual(enter(0, 0x137, -1), [['action', io.exeTables.uaCat[0x137]]]);
});

test('an Alley Cat changes hats: its own balls come back as they were (OB-600)', { skip }, async () => {
  const colors = makeColorTables(io.palette), dir = 'Catz/Alley_Cat/LNZ/', hats = ['Blue Baseball Cap', 'Top Hat', 'Blue Baseball Cap'];
  for (const h of hats) await loadClothesKit(io, h);
  let dropped = 0;
  for (const f of (await readdir(new URL(dir, ROOT))).filter((n) => /\.lnz$/i.test(n))) for (let seed = 1; seed <= 10; seed++) {
    const pd = await PetDrawer.create(io, dir + f, { seed, randSeed: 1, colors });
    const own = structuredClone(pd.L.addBalls);
    for (const h of hats) {
      dressForTest({ drawer: pd }, [h]);
      assert.deepEqual(pd.L.addBalls.slice(0, own.length), own, `${f} ${seed} ${h}`);
      assert.ok(pd.L.addBalls.length > own.length && pd.L.addBalls.every((b) => b.base >= 0));
      removeSlot(pd.L.clothing, 8);
      clothesAddBallzChanged(pd);
      assert.deepEqual(pd.L.addBalls, own.slice(0, pd.L.addBalls.length));
      if (pd.L.addBalls.length < own.length) dropped++;
    }
  }
  assert.ok(dropped > 0);                                 // the bug is kept: without clothes such a ball is gone
});

test('an unloaded file\'s action keeps its record and pool, the counts are 0 (0x004583B0)', { skip }, async () => {
  const lnz = 'Catz/Alley_Cat/LNZ/AC.lnz', pd = await PetDrawer.create(io, lnz, { seed: 1, randSeed: 1, colors: makeColorTables(io.palette) });
  const vm = makeVm(pd.xb, (g) => toAB(readFileSync(new URL(`${pd.dir ?? 'Catz'}/${g}`, ROOT))), await loadScpFor(io, lnz, pd.xb.species), new MsvcRand(1));
  const scp = parseScp(await fetchBuf('Toyz/Music_Box/SCP/_CAT_MBOX_H1.scp'), '_CAT_MBOX_H1');
  assert.throws(() => vm.rec(100008));
  assert.ok(vm.loadDownloadedScripts(scp));
  const r = vm.rec(100008), pool = vm.poolOf(r);
  assert.equal(vm.dlSize, 16);
  vm.unloadDownloadedScripts();
  assert.deepEqual([vm.dlSize, vm.dlCount], [0, 0]);
  assert.equal(vm.rec(100008), r);
  assert.equal(vm.poolOf(r), pool);
  assert.equal(vm.rec(776).downloaded, 0);                // the replaced base actions are the pet's own again
  assert.ok(vm.loadDownloadedScripts(scp));
  assert.equal(vm.rec(100008).id, r.id);
});
