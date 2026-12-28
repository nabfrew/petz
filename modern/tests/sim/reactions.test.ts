import { describe, expect, it } from 'vitest';
import type { Neglect } from '@/core/neglect';
import { EventToken } from '@/sim/mind/events';
import { STATES } from '@/sim/mind/repertoire';
import type { Thing } from '@/sim/mind/sprites';
import { Attr, Emotion, Event, Goal, Need, Plan, State } from '@/sim/mind/words';
import { anything, goalAt, planAt, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';

const event = (w: World, id: number, sp1: unknown, sp2: unknown): EventToken => new EventToken(id, sp1 as Thing, sp2 as Thing);
const EVENTS = { EventAphrodisiac: [17, 14], EventCamera: [48], EventMedicine: [14], EventDisciplineToy: [14, 13], EventIngested: [10], EventLedgesRemoved: [63], EventOverDisciplined: [23], EventUnfamiliarSprite: [19, 20, 22], EventWateringCan: [14, 13] } as const;
const NAMES = Object.keys(EVENTS) as (keyof typeof EVENTS)[];

/** A pet in some state of mind, for what events depend on. */
function setUp(w: World, roll: Roll): void {
  const { b } = w, g = b.gm.activeGoalToken();
  Object.assign(b, { numbSince: 1000000 - roll(3) * 4, ledgeEvent: -1, ledge: roll(4) ? null : { ledge: 1 }, about: anything(w, roll), other: anything(w, roll) });
  if (!roll(6)) b.sm.cur = State.onLedge;
  Object.assign(g, { goal: [Goal.Sprayed, Goal.Emotional, Goal.Naughty, Goal.Sleep, Goal.BeOnLedge, roll(109)][roll(6)], order: 1, sp1: anything(w, roll) });
  g.pt.sp1 = roll(3) ? anything(w, roll) : w.nobody;
  g.pt.sp2 = roll(3) ? anything(w, roll) : w.nobody;
  b.gm.saved = w.goalToken(roll(109), w.toys[1], null);
  b.gm.savedTime = 1000000 - roll(12);
  Object.assign(b.petzinfo, { lastStrike: [0, 1000000 - 90000, 1000000 - 100][roll(3)], scoldedStep: 10, sulksAt: 60, aloneSince: 5 });
  w.toys[0]!.vars!.adj![Attr.love] = [0, 50, -1, -100, 20][roll(5)]!;
  w.toys[0]!.vars!.adj![Attr.stuff] = [25, 26, 3][roll(3)]!;
}

describe('what a pet does at once, against the faithful version', () => {
  it('is the same for every event', async () => {
    const { fails, seen } = await same(2500, (w, roll) => {
      setUp(w, roll);
      const name = NAMES[roll(NAMES.length)]!, ids = EVENTS[name];
      w.b.eventHandler(name, event(w, ids[roll(ids.length)]!, roll(4) ? w.toys[0] : anything(w, roll), anything(w, roll)));
      return [w.b.emotions.tokens, w.b.petzinfo.lastStrike, w.b.petzinfo.aloneSince, w.b.gm.goals.map((g: any) => g.goal)];
    });
    expect([...fails]).toEqual([]);
    for (const what of ['addGoal', 'detachSprites 50', 'detachSprites -1', 'need 6', 'more 3', 'learns', 'newState 10', 'mapAndPlayPetSound 52', 'Toy0.setShouldIBeDeleted', 'getCurrentGoalOf 48', 'deleteGoal 0']) expect(seen, what).toContain(what);
  });
  it('is the same for scoldings and the hand', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      setUp(w, roll);
      const { b } = w, out: unknown[] = [];
      if (roll(2)) {
        for (let i = 0; i < 12; i++) {
          b.shl.frame = (b.shl.frame ?? 0) + roll(300);
          b.handleDisciplined(roll(2) ? b.gm.activeGoalToken().sp1 : anything(w, roll), roll(2) ? 'cursor' : anything(w, roll), roll(4) ? 0 : 1);
          out.push(b.fedUp, b.petzinfo.lastStrike, b.petzinfo.aloneSince);
        }
      } else {
        Object.assign(b.shl, { place: roll(3) ? 2 : 0, screenSaver: roll(5) ? 0 : 1, dialogsOpen: roll(5) ? 0 : 1 });
        w.run.vars.cursorWiggles = roll(6) ? 840 * roll(40) : roll(9999);
        b.mayLook = roll(2);
        b.eventCursor(event(w, [47, 49, 49, 50, 51][roll(5)]!, null, anything(w, roll)), 100);
      }
      const t = anything(w, roll);
      b.learnAboutSprite(roll(5) ? t : w.nobody);
      return [...out, b.emotions.tokens, b.getPetCurrentState1(t), b.areWeAsleep(), b.emotionOf(Emotion.afraid, t), b.petzinfo.lastPlayed && 1];
    });
    expect([...fails]).toEqual([]);
    for (const what of ['addGoal', 'learns', 'less 6', 'less 4', 'pushEventToAllPetz 44', 'more 7', 'matrixReinforce', 'getCurrentGoalOf 29', 'resetStack 0']) expect(seen, what).toContain(what);
  });
});

describe('the goals that come of it, against the faithful version', () => {
  const GOALS = [Goal.RunAwayFromSprite, Goal.Sprayed, Goal.Emotional, Goal.Insanity, Goal.InvestigateSprite, Goal.EnterPetDoor];
  const PLANS: [plan: number, steps: number][] = [[Plan.RunAwayFromSprite, 3], [Plan.HideBehindSprite, 3], [Plan.JumpToCeiling, 2], [Plan.Sprayed, 2], [Plan.Emotional, 3], [Plan.Insanity, 9], [Plan.BounceOffShelf, 17], [Plan.PotatoBug, 4], [Plan.EnterPetDoor, 6], [Plan.InvestigateSprite, 9]];
  it('begin and end the same', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      w.run.user = roll(2) ? { climbable: true, lairs: () => [] } : null;
      return goalAt(w, roll, GOALS[roll(GOALS.length)]!);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('addGoal');
  });
  it.each(PLANS)('are carried out the same (plan %i)', async (plan, steps) => {
    const { fails, seen } = await same(500, (w, roll) => {
      const door = { rect: [100, 200, 160, 300] };
      w.b.pickDoor = () => (w.b.getIfPawIsInAir(4) ? null : door);
      if (!roll(3)) w.b.gm.activeGoalToken().goal = Goal.Insanity;
      const out = planAt(w, roll, plan, steps), { pt } = w.b.gm.activeGoalToken();
      // the longer plans have most of their steps at the end
      if (plan === Plan.BounceOffShelf && w.b.isShelfHere()) for (const step of [56, 57, 60, 62]) { Object.assign(pt, { step, status: 1 }); w.plans[plan](w.b, pt); }
      return out;
    });
    expect([...fails]).toEqual([]);
    expect(seen.size).toBeGreaterThan(15);
  });
  it.each([[State.sprayed, 600], [State.catJumpToCeiling, 800], [State.potatoBug, 1000]])('move the body the same (state %i)', async (state, times) => {
    const { fails, seen } = await same(times, (w, roll) => {
      const { b, run } = w, { shl } = run;
      b.pet.drawer.L = { ...b.pet.xb.L, numBallz: 4, numAddBallz: 3, nAddOrig: roll(2) ? 2 : null, bodyArea: [1, 2, 3, 0x13, 5, 6, 7], clothing: null, extraFuzz: null };
      run.vars.sUserGrab = null;
      Object.assign(shl, { leftDown: 0, leftBefore: 0, rightDown: 0, rightBefore: 0, handX: roll(1000), handY: roll(700), handXBefore: roll(1000), handYBefore: roll(700) });
      run.cursorRect = [...b.sprite.rect];
      const out = stateFor(w, roll, state, 0);
      for (let i = 0; i < 25; i++) {
        if (state === State.potatoBug && i % 4 === 0) { shl.leftBefore = shl.leftDown; shl.leftDown = roll(2); Object.assign(shl, { handX: roll(1000), handY: roll(700), handXBefore: roll(1000), handYBefore: roll(700) }); if (!roll(4)) b.number = roll(90); }
        if (!roll(6)) b.sprite.rect = b.sprite.rect.map((v: number, j: number) => v + (j % 2 ? 0 : 900 * (roll(3) - 1)));
        if (!roll(6)) b.sprite.rect = b.sprite.rect.map((v: number, j: number) => v + (j % 2 ? 500 * (roll(3) - 1) : 0));
        b.framesOut = i;
        w.states[state](b, false, false);
      }
      return [out, b.heldBy, b.pet.drawer.L.extraFuzz, b.vm.fudge.fudgers.slice(0, 3).map((f: any) => [f.drift, f.aimOff])];
    });
    expect([...fails]).toEqual([]);
    if (state === State.potatoBug) for (const what of ['pushEventTo', 'layer 1411', 'layer 1465', 'setSpriteVelocity']) expect(seen, what).toContain(what);
  });
});

describe('a pet that is scolded', () => {
  const angers = (seed: number): World => { const w = world('ours', seed); w.b.gm.activeGoalToken().goal = Goal.PlayWithSprite; return w; };
  it('wants to leave when it happens again and again', () => {
    const { b } = angers(4);
    b.adjSpecies = 1;
    b.babyId = -1;
    b.petzinfo.lastStrike = 0;
    for (let i = 0; i < 5; i++) { b.shl.frame = 1000 + i * 50; b.handleDisciplined(b.other, 'cursor', false); }
    expect(b.fedUp).toBe(0);
    b.shl.frame = 1250;
    b.handleDisciplined(null, 'cursor', false);
    expect(b.fedUp).toBe(1);
    for (let i = 0; i < 40; i++) { b.shl.frame = 1300 + i * 50; b.handleDisciplined(null, 'cursor', false); }
    expect(b.petzinfo.lastStrike).toBe(1000000);
  });
  it('feels neglected by it, unless the player has turned that off', () => {
    const more = (neglect?: Neglect): unknown[] => {
      const { b, run, log } = angers(4);
      Object.assign(b, { adjSpecies: 1, babyId: -1 });
      Object.assign(b.petzinfo, { scoldedStep: 1, sulksAt: 101, lastStrike: 0 });
      if (neglect) run.session.neglect = neglect;
      b.handleDisciplined(null, 'cursor', false);
      return log.filter(([what, need]) => what === 'more' && need === Need.neglect).map(([, , by]) => by);
    };
    for (const mode of [undefined, 'normal', 'easy'] as const) expect(more(mode), mode).toEqual([1]);
    expect(more('off')).toEqual([]);
  });
  it('does not mind trifles, mostly', () => {
    const { b, log } = angers(5);
    for (let i = 0; i < 400; i++) b.handleDisciplined(null, 'cursor', true);
    const learnt = log.filter(([what]) => what === 'learns').length;
    expect(learnt).toBeGreaterThan(4);
    expect(learnt).toBeLessThan(120);
    expect(log.some(([what, need]) => what === 'less' && need === Need.love)).toBe(false);
  });
});

it('a rolled-up pet turns round at the edge of the screen', () => {
  const { b } = world('ours', 9), roll = STATES[State.potatoBug]!;
  Object.assign(b, { move: 484, popScript: () => [false, 0] });
  roll(b, true, false);
  Object.assign(b, { variant: 1, number: 40, number2: 64 });
  b.sprite.rect = [-30, 400, 60, 440];
  roll(b, false, false);
  expect(b.number2).toBe(-64);
  expect(b.number).toBeLessThan(40);
});
