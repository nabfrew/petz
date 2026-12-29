import { afterEach, describe, expect, it, vi } from 'vitest';
import '@port/petbrain.js';
import * as Theirs from '@port/locomote.js';
import * as TheirGoals from '@port/goalmanager.js';
import { channelAt } from '@/sim/body/pet-fudge';
import { BRAIN, madeFor, nameMade, namePortClasses, portName } from '@play/port-names';
import { Channel } from '@/sim/body/fudgers';
import type { Brain } from '@/sim/mind/brain';
import { ahead, directionTo, distance } from '@/sim/mind/directions';
import { GoalToken, NULL, Status, type PlanToken } from '@/sim/mind/goal-tokens';
import { PointSprite } from '@/sim/mind/places';
import { attributeOf, getAllToys, isPet, type Point, type Rect, type Run, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Ball, Goal, Move, Need, Plan, State, Trait } from '@/sim/mind/words';
import { bumpToys, dropToyFromCase } from '@/sim/mind/walking';
import { installLocomote } from '@/sim/pet/locomote';
import { Dice, pet, scene, toy } from '../helpers/mind';
import { startSession } from '../helpers/session';
import { FOR_RELEASE, haveData } from '../helpers/port';

namePortClasses(TheirGoals);
const { GoalToken: TheirGoal, NULL: THEIR_NULL } = TheirGoals;

type Steps = Record<number, (b: Brain, enter: boolean, exit: boolean) => void>;
interface World { run: Run; b: Brain; log: unknown[]; dice: Dice; things: Thing[]; other: Brain; states: Steps; plan: (b: Brain, p: PlanToken) => void; goal: (b: Brain, g: GoalToken) => void; traits: number[]; needs: number[]; nobody: typeof NULL; drop: (b: Brain) => void }
const NAMES: Record<string, string> = { pt4AE0: 'walk to', pt4B00: 'round the case', pt4AF0: 'dock at' };
const said = (v: unknown): unknown => {
  if (v === NULL || v === THEIR_NULL) return 'nobody';
  if (v instanceof PointSprite || v instanceof Theirs.PointSprite) { const p = v as PointSprite; return [NAMES[p.name] ?? p.name, ...p.rect.slice(0, 2)]; }
  if (v instanceof GoalToken || v instanceof TheirGoal) { const g = v as GoalToken; return ['goal', g.goal, g.priority, said(g.sp1), said(g.sp2), g.order, g.order2, g.order3]; }
  return Array.isArray(v) ? v.map(said) : v instanceof Object && 'id' in v ? v.id : v ?? null;
};

/** What is only noted when it is called, and what it answers. */
const NOTED: Record<string, unknown> = {
  resetStack: undefined, newState: undefined, setPlanStepStatus: undefined, pushUAction: undefined, pushLayeredUAction: undefined, pushDogAction: undefined, setHeadTracking: undefined, lookAtUser: undefined,
  lookForward: undefined, eyeTrackSprite1: undefined, detachSprites: undefined, mapAndPlayPetSound: undefined, stopAnySocialDiversion: undefined, handleCatnipped: undefined, spritePlayFoleySound: undefined,
  infectOthers: undefined, setSpriteVelocity: undefined, setUsed: undefined, moveSpriteToHere: undefined, caseSetVelocity: undefined, casePlaySound: undefined, pushEventTo: undefined, handleRewarded: undefined,
  bounceToRotation1: undefined, bounceDockToSprite2: undefined, resetDockingVariables0: undefined, areaSetHostCharacterInfo: undefined, setShouldIBeDeleted: undefined, restoreEnvironment: undefined,
};

/** A pet in a room with toys, another pet, a mouse and the case; it walks by our rules or by the faithful version's. */
function world(whose: 'ours' | 'port', seed: number, fixes: Record<string, boolean> = {}): World {
  const dice = new Dice(seed), roll = new Dice(seed + 4001).int, log: unknown[] = [], known = roll(1 << 14);
  const note = (what: string, args: unknown[]): void => { log.push([what, ...args.map(said).map((a) => (typeof a === 'boolean' ? Number(a) : a))]); };
  const run = scene(dice, [], fixes);
  Object.assign(run, { surface: { horizonAt: () => 150, pp: [0, 0, 1000, 700], srf: { horizon: [150], cellSize: 1000 } } });
  class Made {}
  if (whose === 'port') nameMade(BRAIN, Made.prototype);
  const states: Record<number, unknown> = {}, plans: Record<number, unknown> = {}, goals: Record<number, unknown> = {};
  (whose === 'ours' ? installLocomote : Theirs.installLocomote)(Made, { STATES: states, PLANS: plans, GOAL_EXECUTES: goals });
  const toys = Array.from({ length: 4 }, (_, i) => toy(`Toy${i}`, roll(900), roll(600), { 8: roll(4) ? 20 : 100, 11: roll(101), 12: roll(3) * 50 }, { rooted: !roll(4), speed: roll(9), trail: [0, 1].map(() => { const x = roll(800), y = roll(600); return [x, y, x + 20, y + 20]; }) } as never));
  const mouse = { ...toy('mouse', roll(900), roll(600)), mouse: {}, state: roll(3), rot: roll(200) - 100 } as Sprite;
  delete mouse.toy;
  run.area.push(...toys, mouse);
  const kase = { id: 'case', rect: roll(3) ? [300, 250, 500, 450] : [0, 0, 1000, 700], vars: { hosted: roll(2) ? [toys[3]] : [] } }, size = roll(2);
  if (roll(3)) Object.assign(run, { case: { s: kase, size, inArea: () => true, getDrawPoint: () => [400, 350], eopen: size ? 3 : 1, children: kase.vars.hosted } });
  const balls = (dx: number) => ({ getCartesian: () => ({ balls: Array.from({ length: 70 }, (_, i) => [i * 3 + dx, i]), bbox: [0, 0, 0, 200, 80, 0] }) });
  const other = pet(run, 'other', roll(900), roll(600), {}), me = pet(run, 'me', 100 + roll(800), 100 + roll(500), {}, 1 + roll(2)), b = me as unknown as Record<string, any>;
  Object.assign(other.pet, { vm: { nbs: { heading: roll(256) - 128 } }, xb: balls(5) });
  me.sprite.rect = [me.sprite.rect[0] - 50, me.sprite.rect[1] - 25, me.sprite.rect[2] + 50, me.sprite.rect[3] + 25];
  if (!roll(3)) other.sprite.rect = [me.sprite.rect[0] - 200, me.sprite.rect[1] - 200, me.sprite.rect[0] + 300, me.sprite.rect[1] + 300];
  const fudgers = Array.from({ length: 59 }, (_, i) => new Proxy({}, {
    get: (_t, k) => (...a: unknown[]) => note(k === 'setFudgerNow' ? 'fudger.setNow' : `fudger.${String(k)}`, [i, ...a]), set: (_t, k, v) => { note(String(k), [v]); return true; } })) as never[];
  const vm = { fudge: { fudgers, resetEyelids: () => note('eyes', ['resetEyelids']) }, nbs: { heading: roll(256) - 128, rot: 0, lids: roll(2) ? [100, 100] : [30, 30] }, startPose: 0, target: null, suppress: 0, headTrackAcuteness: 24, cueMain: 0,
    env: { shl30: 1, screen: () => [0, 0, 1000, 700], sessionId: (s: unknown) => said(s) }, layeredFramesRemaining: () => known & 1, pushScriptElements: (...a: unknown[]) => note('script', a),
    pushTransitionToNeutralPos: () => {}, popScript: () => 1 };
  Object.defineProperty(vm, whose === 'ours' ? 'turnsByItself' : portName('scriptPlayer', 'turnsByItself'), { set: (v) => note('aimOff', [v]) });
  Object.assign(me.pet, { vm, xb: balls(roll(40)), drawer: { breed: ['Catz/Siamese', 'Catz/Tabby', 'Dogz/Bulldog'][roll(3)] } });
  const traits = Array.from({ length: 22 }, () => [0, 10, 50, 90, 100][roll(5)]!), needs = Array.from({ length: 9 }, () => roll(101)), feels = Array.from({ length: 11 }, () => (roll(4) ? 0 : 90));
  const active = new (whose === 'ours' ? GoalToken : TheirGoal)([Goal.PlayFetch, Goal.TrainTricks, Goal.EnterPetDoor, Goal.Sleep][roll(4)]!, 75, toys[0], other.sprite, 1) as GoalToken;
  Object.assign(active.pt, { plan: roll(5) ? Plan.PlayFetch : Plan.SwitchSprite, step: [36, 37, 44, 49, 52, 0][roll(6)] });
  const gm = { activeGoalToken: () => active, registry: { goal: () => madeFor(whose, 'goalEntry', { engrossing: known & 2 ? 0 : 1 }) }, goals: [active] } as Record<string, unknown>;
  for (const k of ['addGoal', 'planFailure', 'planSuccess', 'setupGoToStep', 'updatePlan']) gm[k] = (...a: unknown[]) => note(k, k === 'addGoal' ? a : [(a[0] as PlanToken | undefined)?.status, a[1]]);
  Object.assign(Made.prototype, Object.fromEntries(Object.entries(NOTED).map(([k, v]) => [k, (...a: unknown[]) => { note(k, a); return v; }])), {
    mapFromUBall: (n: number) => (n === Ball.none ? -1 : n), getTraitValue2: (_: unknown, t: number) => traits[t], getPetBiorhythm2: (n: number) => needs[n], isShelfHere: () => run.case !== null, isShelfMinimized: () => run.case !== null && !size,
    mapTraitToRange: (t: number, x: number, y: number) => { const v = traits[t]!; return y > x ? Math.trunc((y - x) * v * 0.01) + x : Math.trunc((x - y) * (1 - v * 0.01)) + y; },
    getIsBehindCase: () => !!(known & 4), getOtherSuitablePet: () => (known & 8 ? other.sprite : null), amIAChildToYou: () => (known & 48) === 48, amIAnAdultToYou: () => (known & 48) === 16, isSpriteBeingHeldByCursor1: () => (known & 192) === 0,
    pickSpriteAttitudeState: () => (known >> 8) % 26, spriteAttitudeState: () => (known >> 8) % 26, emotion: (e: number) => feels[e], getOverallEmotionValue: (e: number) => feels[e], emotionToward: (e: number) => feels[e], emotionOf: (e: number) => feels[e],
    getSpriteRelationship: () => madeFor(whose, 'relationship', { liking: [0, 20, 50, 100][known % 4] }), getAffinity: () => [true, [known % 3, (known >> 3) % 6]], amIHostChar: () => !(known % 5), saveEnvironment: () => 'saved', cued: () => !!(known & 1024),
    eyes: (e: string) => note('eyes', [e]), gCasePtr: () => run.case?.s ?? null, caseSprite: () => run.case?.s ?? null, hostAlpoOf: (s: Sprite) => (kase.vars.hosted.includes(s) && run.case ? kase : null), getSpriteHoldingSprite1: () => null,
    getAllToys: (where: Thing, all = false, loose = false) => getAllToys(me, all, where, null, loose), getRootedOf: (s: Sprite) => !!s.vars?.rooted, supressNextAutoTransition: () => { vm.suppress = 1; },
    ev: (what: string, ...a: unknown[]) => { if (what.startsWith('fudger.')) note(what, [channelAt(a[0] as number), ...a.slice(1)]); else if (what === 'eyes') note(what, a); },
  });
  Object.setPrototypeOf(b, Made.prototype);
  Object.assign(b, { gm, vm, shl: madeFor(whose, 'shell', { screenSaver: 0 }), adjSpecies: me.pet.species - 1, infant: !roll(6), petzinfo: madeFor(whose, 'petInfo', { litterGenes: roll(5) ? 0 : 1 }), bio: needs.map((_, i) => ({ decrement: (n: number) => note('less', [i, n]) })), holdsBy: roll(4) ? -1 : Ball.mouth,
    carries: roll(5) ? 0 : other.sprite, babyId: -1, wasDropped: 0, notedToo: roll(2), mayLook: 0, number2: 0, behindDoor: 0, target: [500, 600], sm: { cur: 0 } });
  (b as { initLocomote(): void }).initLocomote();
  Object.assign(b, { atCaseEdge: roll(4) ? 0 : 1 + roll(2), catnip: roll(2) ? toys[1] : null, controlSprite: roll(4) ? null : toys[2] });
  log.length = 0;
  return { run, b: me, log, dice, things: [toys[0]!, toys[1]!, toys[3]!, mouse, other.sprite, 'cursor', null], other, states: states as Steps, plan: plans[Plan.GoToSprite] as World['plan'], goal: goals[Goal.GoToSprite] as World['goal'], traits, needs, nobody: whose === 'ours' ? NULL : THEIR_NULL, drop: whose === 'ours' ? dropToyFromCase : Theirs.knockCaseToy };
}

const ORDERS = ['nearEnough', 'facesFrom', 'facesTo', 'offBy', 'screenPart', 'setsOff', 'looksAround', 'runs', 'runsAfterFast', 'atLeastAStep', 'touching', 'noFasterThan', 'byMiddles', 'waitsForNothing', 'says', 'walkFor', 'mayGlide', 'endsWith', 'headFollows', 'aside', 'along', 'theirBall', 'ownBall', 'mayPose', 'posture',
  'poseNow', 'gait', 'reach', 'height', 'walkFrames', 'count', 'happened', 'variant', 'number', 'number2', 'number3', 'mayLook', 'target', 'walksTo', 'walksToPlace', 'looksAtOnWay', 'looksAtEmpty', 'walkSpot', 'caseSpot', 'dockSpot'];

/** (with pauses, or the test runner takes a busy machine for a dead one) */
async function same(times: number, act: (w: World, roll: (n: number) => number) => unknown): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let seed = 1; seed <= times; seed++) {
    if (seed % 200 === 0) await new Promise((go) => { setTimeout(go, 0); });
    const [ours, port] = (['ours', 'port'] as const).map((whose) => {
      const w = world(whose, seed), out = act(w, new Dice(seed + 31).int);
      // (how fast it may turn is set a little sooner or later within a frame)
      const isRate = (l: unknown): boolean => (l as string[])[0] === 'fudger.setAimRate';
      return { log: w.log.filter((l) => !isRate(l)), rates: w.log.filter(isRate), out: said(out), drawn: w.dice.drawn, now: ORDERS.map((k) => [k, said((w.b as unknown as Record<string, unknown>)[k])]), rot: w.b.vm.nbs.rot };
    });
    expect(ours, `world ${seed}`).toEqual(port);
    for (const [what, arg] of ours!.log as [string, unknown][]) seen.add(['pushUAction', 'newState', 'setPlanStepStatus', 'mapAndPlayPetSound', 'eyes'].includes(what) ? `${what} ${String(arg)}` : what);
  }
  return seen;
}

describe.skipIf(!FOR_RELEASE)('walking, against the faithful version', () => {
  it('starts, goes on and ends the same', async () => {
    const seen = await same(4000, (w, roll) => {
      const { b, things, states } = w, own = b as unknown as Record<string, unknown>, target = things[roll(7)]!;
      b.resetLocomoteVariables0();
      const set = (k: string, ...of: unknown[]): void => { if (!roll(3)) own[k] = of[roll(of.length)]; };
      set('nearEnough', 20, 60, 400); set('offBy', 32); set('screenPart', 0, 2, 3); set('setsOff', 1); set('looksAround', 0); set('runs', 1); set('runsAfterFast', 1); set('atLeastAStep', 1); set('touching', 1); set('noFasterThan', 3); set('byMiddles', 1); set('waitsForNothing', 1);
      set('says', 7, 0x21); set('walkFor', 1, 1, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9); set('headFollows', 2); set('aside', 40); set('along', -30); set('theirBall', 7); set('mayPose', 0); set('posture', 0x6d, 0x70); set('looksAtOnWay', null, things[1], 'cursor');
      if (roll(2)) b.locomoteToSprite1(roll(8) ? target : w.nobody); else b.locomoteToPoint2(roll(1200) - 100, roll(900) - 100);
      const popped = (): void => { own.popScript = () => { const r: [boolean, number] = [!pops(12), pops(3) ? 1 : 0]; return r; }; }, pops = new Dice(roll(9999)).int;
      popped();
      const at = (s: State): void => { for (const enter of [true, false, false, false, false, false, false]) { states[s]!(b, enter, false); move(); } states[s]!(b, false, true); };
      type State = number;
      const poses = [1, 5, 8, 9, 10, 11, 12];
      const move = (): void => {
        const { vm } = b, go = (r: Rect): Rect => { const dx = roll(60) - 30, dy = roll(40) - 20; return [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]; };
        b.sprite.rect = go(b.sprite.rect);
        (vm.nbs as { heading: number }).heading = roll(2) && b.walksTo !== undefined ? directionTo(b.drawPoint(b.sprite), b.drawPoint(b.walksTo)) : roll(256) - 128;
        (vm as { startPose: number }).startPose = b.mapFromUNeutral(poses[roll(7)]!);
      };
      move();
      at(State.locomote);
      at(State.performLocomote);
      at([State.spinOnAFoot, State.tripAndSkid, State.waitBelowHorizon, State.performLocomote][roll(4)]!);
      return b.isLocomotionTargetReached(target);
    });
    for (const m of ['run', 'scamper', 'walk', 'toddle', 'walkSlow', 'toddleSlow', 'creep', 'walkFat', 'walkFatSlow', 'sniffAlong', 'charge', 'dashAway', 'trotOut', 'catnip', 'scratch', 'cough', 'burp', 'sulk', 'tumble', 'rollOver', 'hopAlong', 'bump',
      'stumble', 'stumbleSlow', 'setOff', 'tripAndSkid', 'spinLeft', 'spinRight', 'spinLeftFar', 'spinRightFar', 'stand'] as const) expect(seen, m).toContain(`pushUAction ${Move[m]}`);
    for (const s of [State.performLocomote, State.spinOnAFoot, State.tripAndSkid, State.waitBelowHorizon]) expect(seen, `state ${s}`).toContain(`newState ${s}`);
    for (const e of ['pushEventTo', 'infectOthers', 'handleCatnipped', 'spritePlayFoleySound', 'pushDogAction', 'restoreEnvironment', 'caseSetVelocity', 'setSpriteVelocity', 'addGoal', `setPlanStepStatus ${Status.succeeded}`,
      `setPlanStepStatus ${Status.failed}`]) expect(seen, e).toContain(e);
  }, 120000);

  it('shakes the same out of the case', async () => {
    const seen = await same(400, ({ b, drop }) => { drop(b); });
    expect(seen).toContain('moveSpriteToHere');
  });

  it('knows where things are the same', async () => {
    await same(1500, ({ b, things, other }, roll) => {
      const any = (): Thing => [...things, b.sprite][roll(8)]!, x = roll(1000), y = roll(700);
      return things.concat(b.sprite).map((t) => [b.drawPoint(t), b.getSpriteDrawRect1(t), b.isSpriteInShelf1(t), b.getSpriteRotation1(t), b.isSpriteAboveHorizon1(t), b.amIOverlappingWithSprite1(t), b.getBallPoint(t, roll(70)),
        b.getSpriteDrawPointLog(t, roll(3)), b.getSpriteScreenArea(t), b.getAngleBetweenSprites2(any(), t), b.spriteToken(t)])
        .concat([[b.projectPointGivenRotation([x, y], roll(256) - 128, roll(3) * 40, roll(3) * 40, roll(2)), b.isPointAboveHorizon1(x, y), isPet(other.sprite)] as never]);
    });
  });

  it('says the same', async () => {
    const seen = await same(3000, ({ b, things, nobody }, roll) => {
      const about = things[roll(7)]!;
      Object.assign(b, { holdsBy: -1, carries: 0 });
      b.makeVocalSound(roll(5) ? about : nobody, !roll(6));
    });
    for (const sound of [3, 7, 22, 23, 25, 27, 28, 31, 40, 42, 46, 47, 48, 51, 54, 57]) expect(seen).toContain(`mapAndPlayPetSound ${sound}`);
  });

  it('carries out the plan and the goal the same', async () => {
    const seen = await same(2000, ({ b, plan, goal, things }, roll) => {
      const g = b.gm.activeGoalToken(), pt = g.pt;
      Object.assign(g, { sp1: roll(4) ? things[roll(7)] : null, sp2: roll(2) ? things[0] : null, status: roll(5), order: [0, -1, 40][roll(3)] });
      goal(b, g);
      const out = [g.status, g.listens, pt.plan, said(pt.p1), pt.order, pt.order2, pt.order3];
      Object.assign(pt, { plan: Plan.GoToSprite, sp1: roll(4) ? things[roll(7)] : null, sp2: roll(2) ? things[0] : null, status: roll(2), step: [0, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14, 15][roll(13)], order: [1, 0, -3, -4][roll(4)], order2: 30, order3: roll(3) - 1 });
      if (roll(2)) [pt.screenLeft, pt.screenTop, pt.screenRight, pt.screenBottom] = [0, 0, 1000, 700];
      if (!roll(3)) b.sprite.rect = [-200, 0, -100, 50];
      plan(b, pt);
      return [out, pt.status, pt.goto, said(pt.p1), pt.screenRight, b.vm.headTrackAcuteness];
    });
    for (const e of ['planFailure', 'planSuccess', 'setupGoToStep', 'updatePlan', 'bounceToRotation1', 'bounceDockToSprite2', 'areaSetHostCharacterInfo', 'fudger.setNow']) expect(seen, e).toContain(e);
  });

  it('measures directions the same', () => {
    for (let a = -255; a <= 256; a++) expect(ahead([100, 100], a, 50)).toEqual(Theirs.projectPoint([100, 100], a, 50));
    const { int } = new Dice(3);
    for (let i = 0; i < 2000; i++) {
      const p: Point = [int(900), int(700)], q: Point = [int(900), int(700)];
      expect(directionTo(p, q)).toBe(Theirs.ptToPtAngle(p, q));
      expect(distance(p, q)).toBe(Theirs.roundDist(q[0] - p[0], q[1] - p[1]));
    }
  });
});

describe('directions', () => {
  it('go round the clock: 0 to us, 64 to the left', () => {
    expect([0, 64, 128, -64].map((d) => ahead([0, 0], d, 100))).toEqual([[0, 100], [-100, 0], [0, -100], [100, 0]]);
    for (const d of [-100, -30, 0, 17, 90, 128]) expect(Math.abs(directionTo([0, 0], ahead([0, 0], d, 1000)) - d)).toBeLessThanOrEqual(1);
    expect(directionTo([5, 5], [5, 5])).toBe(0);
  });
  it('OB-29: go on beyond a half turn either way', () => {
    expect(ahead([0, 0], 128 + 32, 100, { 'OB-29': true })).toEqual(ahead([0, 0], -96, 100));
    expect(ahead([0, 0], -128 - 32, 100, { 'OB-29': true })).toEqual(ahead([0, 0], 96, 100));
    // the original lands on the other side
    expect(ahead([0, 0], -128 - 32, 100)).toEqual(ahead([0, 0], -96, 100));
    // a toy that a pet kicks while it walks away to the right flies on that way
    const kicks = (fixed: boolean): number[] => Array.from({ length: 200 }, (_, seed) => {
      const { b, log, things } = world('ours', 5, { 'OB-29': fixed }), ball = things[0] as Sprite;
      Object.assign(b.pet.run, { case: null, rng: new Dice(seed) });
      (b.vm.nbs as { heading: number }).heading = -120;
      (b.pet.run.session as { streams: unknown }).streams = { named: () => { const d = new Dice(seed * 77 + 1); return { int: d.int, range: (lo: number, hi: number) => lo + d.int(hi - lo + 1), percent: (p: number) => d.int(100) < p }; } };
      ball.rect = [...b.sprite.rect];
      Object.assign(ball.vars!, { rooted: false });
      ball.vars!.adj![8] = 20;
      b.walksTo = null;
      bumpToys(b);
      const [, , x, y] = log.find((l) => (l as unknown[])[0] === 'setSpriteVelocity' && (l as unknown[])[1] === 'Toy0') as [string, string, number, number];
      expect(y).toBeLessThanOrEqual(0);
      return x;
    });
    expect(kicks(false).filter((x) => x < 0).length).toBe(0);
    expect(kicks(true).filter((x) => x < 0).length).toBeGreaterThan(30);
  });
});

describe('a clumsy pet and the case', () => {
  it('OB-220: a dog bumps into it with its nose, not with some ball of its body', () => {
    const bumps = (fixed: boolean, noseInside: boolean): number => {
      let n = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const { b, states, log, run, needs, traits } = world('ours', seed, { 'OB-220': fixed });
        if (b.adjSpecies !== 1 || !run.case) continue;
        needs.splice(0, 9, 50, 50, 50, 0, 0, 0, 50, 0, 20);
        traits[Trait.acrobatics] = 0;
        b.gm.registry.goal = () => ({ engrossing: 0 }) as never;
        // its nose is ball 40 of this dog, and ball 10 is somewhere else
        Object.assign(b, { mapFromUBall: (i: number) => (i === Ball.nose ? 40 : i), runs: 1, carries: 0, holdsBy: -1, atCaseEdge: 0, getOtherSuitablePet: () => null });
        b.getBallPoint = (_t, ball) => ((ball === 40) === noseInside ? [400, 350] : [0, 0]);
        b.sprite.rect = [600, 500, 700, 550];
        b.runs = 1;
        b.walksTo = 'cursor';
        (b.vm.nbs as { heading: number }).heading = 120;
        (b.vm as { startPose: number }).startPose = b.mapFromUNeutral(5);
        Object.assign(b, { popScript: () => [false, 1] });
        states[State.performLocomote]!(b, false, false);
        if ((log as unknown[][]).some((l) => l[0] === 'addGoal' && (l[1] as number[])[1] === Goal.Metascript)) n++;
      }
      return n;
    };
    expect(bumps(true, true)).toBeGreaterThan(20);
    expect(bumps(true, false)).toBe(0);
    expect(bumps(false, true)).toBe(0);
    expect(bumps(false, false)).toBeGreaterThan(20);
  });
});

describe.skipIf(!haveData)('in the game', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('a pet walks to where it is told and stops there', async () => {
    const t = await startSession();
    t.ob.goToAreaByName('Adoption Center');
    t.until(() => t.s.area === 'Adoption Center' && !!t.ob.run.adpt);
    const b = t.ob.run.adpt.loadPetz(3000, true, true) as Brain;
    t.until(() => !b.behindDoor);
    const [left, top, right, bottom] = b.screen();
    for (const goal of [[left + 150, bottom - 80], [right - 150, bottom - 120]] as Point[]) {
      b.walkSpot.place(...goal);
      const toy = b.pet.run.area.find((s) => attributeOf(s, 0) >= 0 && s !== b.sprite)!;
      toy.rect = [goal[0] - 5, goal[1] - 5, goal[0] + 5, goal[1] + 5];
      b.gm.addGoal(new GoalToken(Goal.GoToSprite, 100, toy, null, 60));
      expect(b.gm.activeGoalToken().goal).toBe(Goal.GoToSprite);
      t.until(() => b.gm.activeGoalToken().goal !== Goal.GoToSprite, 1500);
      expect(distance(b.drawPoint(b.sprite), b.drawPoint(toy))).toBeLessThan(220);
    }
    expect(top).toBeLessThan(bottom);
    expect(b.getPetBiorhythm2(Need.energy)).toBeGreaterThanOrEqual(0);
    expect(Channel.Rotation).toBe(0);
  }, 60000);
});
