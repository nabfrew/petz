// faithful/goalmanager.js against the self-test of tools/goalmanager.py (same fake registry, fake pet and
// MSVCRT rand()). Fixture: python tools/goalmanager.py --json fixtures/goalmanager/selftest.json
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import {
  GoalManager, GoalToken, GoalEntry, PlanEntry, Registry, GOAL_BYTES, EMPTY_SPRITE, cDiv,
} from '../faithful/goalmanager.js';
import { makeRegistry } from '../faithful/petbrain.js';

const FIX = new URL('../fixtures/goalmanager/selftest.json', import.meta.url);
const have = await access(FIX).then(() => true, () => false);
const skip = !have && 'fixture not built (python tools/goalmanager.py --json fixtures/goalmanager/selftest.json)';

class MsvcRand {
  constructor(seed = 1) { this.seed = seed >>> 0; this.draws = 0; }
  rand() {
    this.seed = (Math.imul(this.seed, 214013) + 2531011) >>> 0;
    this.draws++;
    return (this.seed >>> 16) & 0x7FFF;
  }
}

// tools/goalmanager.py PetStub
class PetStub {
  constructor(gm, rng, sprite = 'pet') {
    Object.assign(this, {
      gm, rng, sprite, events: [], newborn: false, shl: { b2B: 0, f274: 0, f4D8: 0 }, petzinfo: { f1C: 0, f44: 0 },
      cursorSprite: 'cursor', userGrabSprite: null, f4904: -1, f3EF8: 0, f3E20: 0, f3E08: 0, f3310: 0, f4AF0: null,
      f4B80: [0, 0], f4B9A: 0, f338C: 0, f3388: 0, f3389: 0, f3CE8: -1, f3B8C: null, f3B90: -1, f3F08: null,
    });
  }
  ev(...a) { this.events.push(a); }
  attitudeTowardsGoal() { return 50; }
  doIKnowOfSprite() { return true; }
  isSpriteInContainer1() { return false; }
  mapFromUBall() { return 0; }
  detachSprites(a, b) { this.ev('detach_sprites', a, b); }
  getDistanceToSprite1() { return 1 << 30; }
  getWhatThisSpriteIsHolding1() { return null; }
  myGet1AlpoByAdj() { return null; }
  getPetBiorhythm2() { return 0x32; }
  amIHostChar() { return false; }
  getAnyOffEdgePoint() { return [0, 0]; }
  targetSpriteVslot38() {}
  findPetByDependentId() { return null; }
}

function selftest() {
  const out = [];
  const log = (s) => out.push(s);
  let tick = 0;
  const clock = () => 1000000 + tick;
  const idleFilter = (pet, ctx, ev, sp1) => (ctx === 3 && sp1 === EMPTY_SPRITE ? [0x32, 0x4B] : null);
  const eatFilter = () => [0x14, 0x4B, 'bowl', EMPTY_SPRITE, 7, -1, -1];
  const makeExec = (plan) => (pet, g) => {
    g.f139 = 1;
    log(`    execute goal ${g.goal} status ${g.status}`);
    if (g.status === 0) { g.f138 = 1; g.pt.plan = plan; g.pt.a28 = g.goal; return; }
    if (g.status === 3 || g.status === 4) g.status = 5;
  };
  const planTail = (pet, pt, before) => {
    if (before !== pt.plan) return;
    if ((pt.step & 3) === 2) { pt.status = 5; pet.gm.updatePlan(pt); } else if ((pt.step & 3) === 3) pet.gm.planFailure();
  };
  const twoStepPlan = (pet, pt) => {
    const before = pt.plan, n = cDiv(pt.step, 4), ph = pt.step & 3;
    log(`    plan ${pt.plan} step ${n}.${ph} ticks ${pt.ticks}/${pt.stepTicks}`);
    if (pt.status === 0) pt.status = 1;
    if (n === 0 && ph === 1 && pt.stepTicks >= 2) { pet.gm.setPlanStepStatus(3); return; }
    if (n === 1 && ph === 1) {
      if (pt.f50 === 0) { pt.f50 = 1; pet.gm.setupGoToStep(pt, 0); } else pet.gm.planSuccess();
      return;
    }
    planTail(pet, pt, before);
  };
  const pausePlan = (pet, pt) => {
    const before = pt.plan, n = cDiv(pt.step, 4), ph = pt.step & 3;
    log(`    plan ${pt.plan} step ${n}.${ph}`);
    if (pt.status === 0) pt.status = 1;
    if (ph === 1 && pt.stepTicks >= 1) { pet.gm.planSuccess(); return; }
    planTail(pet, pt, before);
  };
  const goals = Array.from({ length: 109 }, (_, i) => new GoalEntry(i, `G${i}`, GOAL_BYTES[i]));
  goals[44] = new GoalEntry(44, 'Idle', GOAL_BYTES[44], idleFilter, makeExec(54));
  goals[24] = new GoalEntry(24, 'Eat', GOAL_BYTES[24], eatFilter, makeExec(54));
  goals[69] = new GoalEntry(69, 'Pause', GOAL_BYTES[69], null, makeExec(1));
  goals[52] = new GoalEntry(52, 'LookAroundAtToys', GOAL_BYTES[52], null, makeExec(1));
  const plans = Array.from({ length: 111 }, (_, i) => new PlanEntry(i, `P${i}`));
  plans[54] = new PlanEntry(54, 'TwoStep', twoStepPlan);
  plans[1] = new PlanEntry(1, 'Pause', pausePlan);
  const reg = new Registry(goals, plans);

  // 1. the tick loop from an empty stack
  const gm = new GoalManager(reg, clock, log);
  const pet = new PetStub(gm, new MsvcRand(1));
  pet.attitudeTowardsGoal = (tok) => (tok.goal === 24 ? 100 : 75);
  gm.initGoalManager(pet);
  gm.setGoalProcessing(true);
  for (let t = 0; t < 12; t++) {
    tick = t;
    log(`tick ${t} (rand draws so far ${pet.rng.draws})`);
    gm.updateGoals();
  }
  const trace1 = [...out];

  // 2. AddGoal ordering and pre-emption
  out.length = 0;
  const gm2 = new GoalManager(reg, clock, log);
  const pet2 = new PetStub(gm2, new MsvcRand(7));
  gm2.initGoalManager(pet2);
  gm2.processing = true;
  const ids = (n) => gm2.goals.slice(0, n).map((s) => s.goal);
  log('add Eat 0x4B (empty stack -> slot 0, runs at once)');
  gm2.addGoal(new GoalToken(24, 0x4B, 'bowl', EMPTY_SPRITE));
  assert.equal(gm2.goals[0].goal, 24); assert.equal(gm2.goals[0].status, 1);
  log('add Idle 0x19 (lower: slot 1, not run)');
  gm2.addGoal(new GoalToken(44, 0x19, EMPTY_SPRITE, EMPTY_SPRITE));
  assert.deepEqual(ids(2), [24, 44]);
  log('add Eat 0x4B again with the same sprite: rejected');
  gm2.addGoal(new GoalToken(24, 0x4B, 'bowl', EMPTY_SPRITE));
  assert.deepEqual(ids(3), [24, 44, -1]);
  gm2.goals[0].f138 = 0;
  log('add Pause 0x63 (pre-empts: Eat -> slot 1, status 2, saved at +0x24 as Eat +0x16 = 1)');
  gm2.addGoal(new GoalToken(69, 0x63, EMPTY_SPRITE, EMPTY_SPRITE));
  assert.deepEqual(ids(3), [69, 24, 44]);
  assert.equal(gm2.goals[1].status, 2); assert.equal(gm2.saved.goal, 24);
  assert.equal(gm2.goals[0].f139, 1); assert.equal(gm2.goals[1].f139, 0);
  log('add Pause 0x63 again while +0x138 set: same id and sp1 at >= priority -> rejected');
  gm2.addGoal(new GoalToken(69, 0x63, EMPTY_SPRITE, EMPTY_SPRITE));
  assert.deepEqual(ids(3), [69, 24, 44]);
  log('add Eat 0x63, same sprite: the Eat at 0x4B in slot 1 is deleted (loop 2), and Pause in');
  log('slot 0 (+0x138 set) is replaced in place; MaybeAddPauseGoal(24) -> false (priority 0x63)');
  gm2.addGoal(new GoalToken(24, 0x63, 'bowl', EMPTY_SPRITE));
  assert.deepEqual(gm2.goals.slice(0, 3).map((s) => [s.goal, s.priority]), [[24, 0x63], [44, 0x19], [-1, 0]]);
  const trace2 = [...out];

  // 3. TrimGoals deletes every other slot from the first match
  out.length = 0;
  const gm3 = new GoalManager(reg, clock);
  gm3.initGoalManager(new PetStub(gm3, new MsvcRand(3)));
  const layout = [[1, 0x63], [2, 0x32], [3, 0x32], [4, 0x19], [5, 0x32], [6, 0x32], [7, 0x32]];
  layout.forEach(([gid, p], i) => { gm3.goals[i].goal = gid; gm3.goals[i].priority = p; });
  gm3.trimGoals(0x32, 2);
  const left = gm3.goals.filter((s) => s.goal !== -1).map((s) => [s.goal, s.priority]);
  const pyList = (xs) => `[${xs.map(([a, b]) => `(${a}, ${b})`).join(', ')}]`;
  log(`TrimGoals(0x32, 2) on ${pyList(layout)} -> ${pyList(left)}`);
  return { trace1, trace2, trace3: [...out], events1: pet.events, draws1: pet.rng.draws };
}

test('GoalManager self-test matches tools/goalmanager.py', { skip }, async () => {
  const want = JSON.parse(await readFile(FIX, 'utf8'));
  const got = selftest();
  for (const k of ['trace1', 'trace2', 'trace3', 'events1', 'draws1']) assert.deepEqual(got[k], want[k], k);
});

test('the brain registry has every goal and plan', () => {
  const r = makeRegistry();
  assert.equal(r.goals.length, 109);
  assert.equal(r.plans.length, 111);
  assert.equal(r.goal(44).name, 'Idle');
  assert.equal(r.goal(-1), null);
});
