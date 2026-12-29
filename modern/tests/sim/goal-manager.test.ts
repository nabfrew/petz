import { describe, expect, test } from 'vitest';
import * as ours from '@/sim/mind/goal-manager';
import { Goal, Priority } from '@/sim/mind/words';
import type { Brain } from '@/sim/mind/brain';
import { madeFor, namePortClasses } from '@play/port-names';
import { Dice, pet, scene, toy } from '../helpers/mind';
import { FOR_RELEASE } from '../helpers/port';

type Module = typeof ours;

/** A pet with a goal manager; `run`: what a goal does when asked, `filters`: what it wishes for. */
function thinker(m: Module, dice: Dice, opts: { execute?: ours.GoalRunner; plan?: ours.PlanRunner; filter?: (goal: number, ...a: Parameters<ours.Filter>) => ours.Answer; more?: object } = {}) {
  const run = scene(dice, [toy('Ball', 50, 50), toy('Bone', 300, 50), toy('Bed', 90, 90)]);
  const log: unknown[] = [];
  let now = 1000;
  const b = pet(run, 'cat', 100, 100, {
    shl: madeFor(m === ours ? 'ours' : 'port', 'shell', { place: 2, screenSaver: 0, dialogsOpen: 0 }), petzinfo: madeFor(m === ours ? 'ours' : 'port', 'petInfo', { sulksAt: 200, aloneSince: 0 }), newborn: false, babyId: -1, carries: 0, framesOut: 500, reach: 130, holdsBy: -1, scripts: 0, place: [0, 0],
    doIKnowOfSprite: () => true, attitudeTowardsGoal: (t: ours.GoalToken) => 40 + ((t.goal * 7) % 61), getPetBiorhythm2: () => 0, amIHostChar: () => false,
    detachSprites: (...a: number[]) => log.push(['let go', ...a]), mapFromUBall: () => 3, isSpriteInContainer1: () => false,
    getWhatThisSpriteIsHolding1: () => null, getDistanceToSprite1: () => 1000, findPetByDependentId: () => null, isPet: true, ...opts.more,
  }) as Brain;
  const execute: ours.GoalRunner = (p, t) => { log.push(['goal', t.goal, t.status]); if (opts.execute) opts.execute(p, t); else if (t.status > 2) t.status = 5; else t.pt.plan = t.goal % 111; };
  const goals = Array.from({ length: 109 }, (_, i) => new m.GoalEntry(i, `g${i}`, m.GOAL_BYTES[i], (...a) => opts.filter?.(i, ...a), execute));
  const plans = Array.from({ length: 111 }, (_, i) => new m.PlanEntry(i, `p${i}`, (p, t) => { log.push(['plan', t.plan, t.step, t.status]); opts.plan?.(p, t); }));
  const gm = new m.GoalManager(new m.Registry(goals, plans), () => now);
  Object.assign(b, { gm });
  gm.initGoalManager(b);
  return { b, gm, log, run, later: (s: number) => { now += s; }, stack: () => gm.goals.filter((g) => g.goal !== -1).map((g) => [g.goal, g.priority]) };
}
const wish = (goal: number, priority: number, ...rest: (ours.MaybeNobody | number)[]): ours.GoalToken =>
  new ours.GoalToken(goal, priority, ...rest as [ours.MaybeNobody]);

describe('the goals of a pet', () => {
  test('a more pressing goal goes first, the other is put off and comes back', () => {
    const t = thinker(ours, new Dice(1), { more: { newborn: true } });      // newborns do not pause between goals
    t.gm.setGoalProcessing(true);
    t.gm.goals[0]!.assign(wish(Goal.Sleep, Priority.normal));
    t.gm.updateGoals();
    t.gm.addGoal(wish(Goal.RunAwayFromSprite, Priority.must));
    expect(t.stack()).toEqual([[Goal.RunAwayFromSprite, Priority.must], [Goal.Sleep, Priority.normal]]);
    t.gm.planSuccess();
    expect(t.stack()).toEqual([[Goal.Sleep, Priority.normal]]);
    expect(t.log.at(-1)).toEqual(['plan', Goal.Sleep, 0, ours.Status.running]);      // where it was, not from the beginning
  });

  test('a goal it has already is not taken up twice', () => {
    const t = thinker(ours, new Dice(1));
    t.gm.addGoal(wish(Goal.Groom, Priority.normal));
    t.gm.addGoal(wish(Goal.Groom, Priority.normal));
    expect(t.stack()).toEqual([[Goal.Groom, Priority.normal]]);
  });

  test('of two ordinary goals the new one goes first, but eating waits its turn', () => {
    const a = thinker(ours, new Dice(1)), b = thinker(ours, new Dice(1));
    for (const t of [a, b]) t.gm.addGoal(wish(Goal.Groom, Priority.normal));
    a.gm.addGoal(wish(Goal.WatchObject, Priority.normal, a.run.area[0]!));
    b.gm.addGoal(wish(Goal.Eat, Priority.normal, b.run.area[0]!));
    expect(a.stack()).toEqual([[Goal.WatchObject, Priority.normal], [Goal.Groom, Priority.shelved]]);
    expect(b.stack()).toEqual([[Goal.Groom, Priority.normal], [Goal.Eat, Priority.shelvedTwice]]);
  });

  test('a sleeper is woken only by what cannot wait', () => {
    const t = thinker(ours, new Dice(1));
    t.gm.addGoal(wish(Goal.Sleep, Priority.normal, null, null, 1));
    t.gm.addGoal(wish(Goal.GreetUser, Priority.must));
    expect(t.stack()).toHaveLength(1);
    t.gm.addGoal(wish(Goal.GreetUser, Priority.now));
    expect(t.stack()[0]).toEqual([Goal.GreetUser, Priority.now]);
  });

  test('it takes up what it feels like, by weight, and nothing it dislikes', () => {
    const chosen = { [Goal.Groom]: 0, [Goal.Sleep]: 0, [Goal.Eat]: 0 } as Record<number, number>, dice = new Dice(3);
    for (let i = 0; i < 2000; i++) {
      const t = thinker(ours, dice, {
        filter: (g) => (g === Goal.Groom ? [30, 75] : g === Goal.Sleep ? [10, 75] : g === Goal.Eat ? [50, 75] : null),
        more: { attitudeTowardsGoal: (g: ours.GoalToken) => (g.goal === Goal.Eat ? 49 : 50) },
      });
      t.gm.searchAndAddGoal(3, -1, null, null);
      chosen[t.gm.goals[0]!.goal]!++;
    }
    expect(chosen[Goal.Eat]).toBe(0);
    expect(chosen[Goal.Groom]! / 2000).toBeGreaterThan(0.7);
    expect(chosen[Goal.Groom]! / 2000).toBeLessThan(0.8);
  });

  test('a sprite that leaves the game is forgotten, and that is not "nobody in particular"', () => {
    const ball = toy('Ball', 0, 0), g = wish(Goal.PlayWithSprite, 75, ball);
    g.forgetSprite(ball);
    expect([g.sp1, g.p1, g.p2]).toEqual([null, ours.NULL, null]);
  });
});

test.skipIf(!FOR_RELEASE)('goals come and go as in the faithful version, whatever happens', async () => {
  const port = await import('@port/goalmanager.js') as unknown as Module;
  namePortClasses(port);
  expect(ours.GOAL_BYTES).toEqual(port.GOAL_BYTES);
  for (let seed = 1; seed <= 150; seed++) {
    const play = (m: Module): unknown[] => {
      const dice = new Dice(seed), what = new Dice(seed + 999), any = <T>(list: T[]): T => list[what.int(list.length)]!;
      const t = thinker(m, dice, {
        execute: (_, g) => { if (g.goal % 5 === 0) g.givesWay = 1; if (g.status > 2) g.status = any([5, 5, 0]); else g.pt.plan = g.goal; },
        filter: (g, _b, occasion, event) => ((g * 13 + occasion * 5 + event) % 17 === 0 ? (g % 2 ? [g, 75] : [g, 98, null, 'cursor', g, -1, 2]) : null),
        plan: (_, p) => { if (what.int(4) === 0) p.status = any([2, 3, 4, 5]); if (what.int(9) === 0) p.goto = 8; },
        more: { userGrabSprite: seed % 3 ? null : 'later', shl: madeFor(m === ours ? 'ours' : 'port', 'shell', { place: seed % 5 ? 2 : 0, screenSaver: Number(seed % 11 === 0), dialogsOpen: 0 }), petzinfo: madeFor(m === ours ? 'ours' : 'port', 'petInfo', { sulksAt: 40, aloneSince: 0 }),
          getPetBiorhythm2: () => (seed % 7 ? 10 : 90), amIHostChar: () => seed % 14 === 0, getAnyOffEdgePoint: () => [1, 2], setDockSpot: () => 0, dockSpot: null,
          myGet1AlpoByAdj: () => t.run.area[dice.int(3)], babyId: seed % 13 ? -1 : 5, carries: seed % 4 ? 0 : 'baby', framesOut: seed % 2 ? 60 : 500 },
      });
      const things: ours.MaybeNobody[] = [null, m.NULL, 'cursor', t.run.area[0]!, t.run.area[1]!, t.run.area[2]!];
      if (t.b.userGrabSprite) Object.assign(t.b, { userGrabSprite: t.run.area[1], getWhatThisSpriteIsHolding1: () => t.run.area[1], getDistanceToSprite1: () => 206 });
      const seen: unknown[] = [];
      for (let i = 0; i < 120; i++) {
        t.later(what.int(3) * 1000);
        const op = what.int(12), goal = what.int(109), a = any(things), b = any(things);
        if (op < 4) t.gm.addGoal(new m.GoalToken(goal, any([25, 50, 60, 75, 75, 75, 98, 99, 100]), a, b, what.int(3) - 1));
        else if (op < 7) t.gm.updateGoals();
        else if (op === 7) t.gm.setGoalProcessing(what.int(3) > 0);
        else if (op === 8) t.gm.searchAndAddGoal(what.int(4), what.int(60), null, null);
        else if (op === 9) { if (what.int(2)) t.gm.planSuccess(); else t.gm.planFailure(); }
        else if (op === 10) t.gm.deleteAllGoalsWithSprite(t.run.area[what.int(3)]!, false);
        else if (what.int(4) === 0) t.gm.deleteAllGoalsBeyondIndex(what.int(3), true);
        const show = (x: ours.MaybeNobody): string => (x === null ? '-' : x === m.NULL ? 'nobody' : typeof x === 'string' ? x : (x as { id: string }).id);
        seen.push(t.gm.goals.filter((g) => g.goal !== -1).map((g) => [g.goal, g.priority, g.status, show(g.p1), show(g.p2), g.order, g.givesWay, g.wishedAgain, g.pt.plan, g.pt.step, g.pt.status, g.pt.ticks, g.pt.stepTicks14, show(g.pt.p1)].join(' ')),
          t.gm.saved.goal, t.gm.savedTime, t.gm.didGoalRecently(goal, 5000), m.areWeAsleep(t.b), dice.drawn);
      }
      return [...seen, ...t.log];
    };
    expect(play(ours), `seed ${seed}`).toEqual(play(port));
  }
});
