import { describe, expect, it } from 'vitest';
import * as Theirs from '@port/petbrain.js';
import { StateMachine } from '@/sim/mind/body-states';
import { newFidgets } from '@/sim/mind/fidgets';
import { GOALS, PLANS, STATES, makeRegistry } from '@/sim/mind/repertoire';
import { T_EQ } from '@/sim/mind/sprites';
import { Goal, Need, Plan, State } from '@/sim/mind/words';
import { Brain as OurBrain } from '@/sim/pet/petbrain';
import { anything, goalAt, planAt, same, stateFor, world } from '../helpers/two-minds';

const theirOwn = (b: object, name: string): ((...a: unknown[]) => unknown) => {
  const proto = 'moves' in b ? OurBrain.prototype : Theirs.Brain.prototype;
  return (proto as Record<string, (...a: unknown[]) => unknown>)[name]!.bind(b);
};

describe('a pet, against the faithful version', () => {
  it.each([[State.metascript, 2000], [State.catMoment, 600], [State.lookAroundAtToys, 600]])('is in state %i the same', async (state, times) => {
    const { fails, seen } = await same(times, (w, roll) => stateFor(w, roll, state, 12, (b) => { b.earth = w.toys[4]; if (!roll(4)) b.sprite.rect = [1200, 100, 1300, 160]; }));
    expect([...fails]).toEqual([]);
    for (const what of ['setPlanStepStatus 3', 'action']) expect(seen).toContain(what);
    // a hairball, a sleeper, a push, a scare, a hole
    if (state === State.metascript) for (const what of ['makes Hair Ball', 'makes Fish Bone', 'more 0', 'other: action', 'other: addGoal', 'spritePlayFoleySound', 'setUsed', 'Toy0.dig', 'Toy4.doDigsAnimation', 'Toy4.doFillAnimation']) expect(seen, what).toContain(what);
  });

  it('carries out its goals and plans the same', async () => {
    const goals = [Goal.Idle, Goal.Pause, Goal.LookAroundAtToys], plans = [Plan.CatMoment, Plan.Metascript, Plan.LookAroundAtToys];
    const { fails, seen } = await same(1500, (w, roll) => [goalAt(w, roll, goals[roll(3)]!), planAt(w, roll, plans[roll(3)]!, 2)]);
    expect([...fails]).toEqual([]);
    for (const what of ['newState 1', 'newState 51', 'newState 35', 'planSuccess', 'gimmeSpace0', 'setupGoToStep', 'updateGoals']) expect(seen).toContain(what);
  });

  it('fidgets, sounds and comes back into sight the same', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      const { b } = w;
      if (!roll(3)) b.content = 1;
      if (!roll(3)) { b.hasEaten = roll(2); b.purring = roll(3); b.poseNow = roll(2) * 103; b.drowsiness = roll(2) * 100; }
      b.gm.activeGoalToken().goal = Goal.Idle;
      for (let i = 0; i < 300; i++) b.handleMiscLayering();
      Object.assign(b, { depth: roll(2) ? -30000 : 0, fedUp: roll(2), happened: 0 });
      b.handleMiscEnvironment();
      for (let i = 0; i < 4; i++) theirOwn(b, 'mapAndPlayPetSound')(roll(64));
      const x = [-300, -150, 1100, 400][roll(4)]!, y = [-200, 800, 300][roll(3)]!;
      b.sprite.rect = [x, y, x + 120, y + 60];
      return [b.ifOffscreenThenAnimateOnscreen(), b.ifOffscreenThenAnimateOnscreen(), theirOwn(b, 'canISoundAdult')(), b.mapFromUAction(roll(728))];
    });
    expect([...fails]).toEqual([]);
    for (const what of ['layer', 'resetLayer', 'pushEvent 23', 'mapAndPlayPetSound 10', 'mapAndPlayPetSound 4', 'action']) expect(seen).toContain(what);
  });

  it('knows the same of what is around it', async () => {
    const { fails } = await same(500, (w, roll) => {
      const { b } = w, t = anything(w, roll);
      return [b.otherPets(), b.getOtherPetSprites(-1), b.miceInArea(), b.areaCollectHosts({ screenAlpo: (s: unknown) => s } as never, 0), b.getAllToys(null), b.getAllToys(b.gCasePtr(), false, true, []), b.myGet1AlpoByAdj(false, null, 2, T_EQ, 1, -1),
        b.getAdjRegion(roll(12)), b.getAdjValue(roll(37)), b.getAdjValueOf(t, roll(37)), b.getIsCatz(), b.getIsDogz(), b.getIsPetzOf(t), b.isThisAMouse(t), b.isBasketLikeOf(t), b.getRootedOf(t), b.getLoveOf(t), b.spriteState(t), b.getDrawPointOf(t), b.getDrawRect(),
        b.getDistanceToSprite1(t), b.getGrabbingOf(t), b.getWhatThisSpriteIsHolding1(t), b.getSpriteHoldingSprite1(t), b.isSpriteInContainer1(t), b.isSpriteInStrongContainer1(t), b.isShelfHere(), b.isShelfMinimized(), b.eyesOn, b.rotation, b.knownAction?.(3) && 0];
    });
    expect([...fails]).toEqual([]);
  });

  it('forgets the same about what has gone', async () => {
    await same(400, (w, roll) => {
      const { b } = w, gone = w.toys[roll(3)]!, g = b.gm.activeGoalToken();
      Object.assign(b, { lookedAt: roll(2) ? gone : null, glancesAt: roll(2) ? gone : w.toys[0], catnip: roll(2) ? gone : null, walksTo: roll(2) ? gone : null, looksAtOnWay: roll(2) ? gone : null, about: gone, toys: [...w.toys] });
      b.vm.tracked = roll(2) ? gone : null;
      Object.assign(g, { sp1: gone, sp2: w.toys[1] });
      g.pt.sp1 = gone;
      b.handleSpriteDestroyed(gone);
      b.spriteFreed(gone);
      return [b.walksToPlace, b.looksAtEmpty];
    });
  });

  it('goes from state to state the same, also while one begins or ends', () => {
    const told = (Machine: typeof StateMachine): unknown[] => {
      const log: unknown[] = [], m: StateMachine = new Machine((begins, ends) => {
        log.push([m.cur, m.next, begins, ends]);
        if (m.cur === 2 && begins) m.baseNewState(3);
        if (m.cur === 3 && ends && m.next === 4) m.baseNewState(5);
      });
      for (const s of [1, 2, 4, 1]) { m.baseNewState(s); m.updateState(); }
      return log;
    };
    expect(told(StateMachine)).toEqual(told(Theirs.StateMachine as typeof StateMachine));
  });
});

describe('a pet', () => {
  it('blinks every now and then, for a moment', () => {
    const { b } = world('ours', 1);
    Object.assign(b, { fidgets: newFidgets(), content: 0 });
    b.vm.nbs.lids = [30, 30];
    let closed = 0, times = 0, was = false;
    for (let i = 0; i < 3000; i++) {
      b.handleMiscLayering();
      const now = b.vm.nbs.lids[0] === 100;
      closed += Number(now);
      times += Number(now && !was);
      was = now;
    }
    expect(times).toBeGreaterThan(20);
    expect(closed / times).toBeLessThan(5);
  });
  it('gets some of its strength back in its sleep', () => {
    const { b, log } = world('ours', 2);
    Object.assign(b, { newborn: false, move: 0, variant: 0, notedToo: 0, popScript: () => [false, 0], comeBackOnScreen: () => false });
    STATES[State.metascript]!(b, true, false);
    b.vm.cueMain = 1 << 13;
    STATES[State.metascript]!(b, false, false);
    b.vm.cueMain = 1 << 14;
    for (let i = 0; i < 100; i++) STATES[State.metascript]!(b, false, false);
    const slept = log.filter(([what, need]) => what === 'more' && need === Need.energy).length;
    expect(slept).toBeGreaterThan(25);
    expect(slept).toBeLessThan(75);
  });
  it('knows a goal and a plan for everything there is a name for', () => {
    const { goals, plans } = makeRegistry(), missing = (names: object, has: object): string[] => Object.keys(names).filter((_, i) => !(i in has));
    expect([goals.length, plans.length]).toEqual([109, 111]);
    expect(goals[Goal.Idle]!.name).toBe('Idle');
    // the original never does these (../docs/reverse-engineering/dead_goals.md); two of them are done here (CH-18, CH-19)
    expect(missing(Goal, Theirs.GOAL_EXECUTES)).toEqual(['ExploreOceanWaves', 'GoToOpenFullscreenArea', 'GreetNewSpecies', 'MountSprite', 'VoiceBringSprite']);
    expect(missing(Goal, GOALS)).toEqual(['ExploreOceanWaves', 'GoToOpenFullscreenArea', 'MountSprite']);
    // what no goal of the original asks for, and ours do (../docs/curiosities.md)
    const UNSEEN = ['SnubSpriteFinicky', 'NaughtyHideAllToys'];
    expect(UNSEEN.every((name) => (Plan as Record<string, number>)[name]! in PLANS)).toBe(true);
    // (the faithful version has a plan for drinking at the sink; no goal ever asks for it: they drink as they stand on the ledge)
    expect(missing(Plan, PLANS).filter((name) => name !== 'SinkDrink')).toEqual(missing(Plan, Theirs.PLANS).filter((name) => !UNSEEN.includes(name)));
  });
});
