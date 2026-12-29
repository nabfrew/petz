// What the makers had ready and the game never showed: ../docs/curiosities.md.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { GoalToken, Status } from '@/sim/mind/goal-tokens';
import { Goal, Move, Plan, Priority, Trait } from '@/sim/mind/words';
import { adopt, goTo, middle, notes, putToy, take, withTraits } from '../helpers/adopt';
import { haveData } from '../helpers/port';
import { pause } from '../helpers/pause';
import { startSession } from '../helpers/session';
import { world } from '../helpers/two-minds';

// (the pause lets the test runner hear of what is done: these sessions keep the thread busy for long)
afterEach(async () => { vi.unstubAllGlobals(); await new Promise((done) => { setTimeout(done, 20); }); });

describe('CH-13: a pet remembers that it snubbed food', () => {
  test.each([[true], [false]])('with the change %s, what it does with food it does not like', (on) => {
    const chooses = (since: number | null): number => {
      const { b, goals, toys } = world('ours', 3, { 'CH-13': on }), g = b.gm.activeGoalToken();
      Object.assign(b, { snubbedAt: since === null ? 0 : b.timeNow() - since, meetFoodFinickinessRequirement: () => false, isSpriteInContainer1: () => false });
      Object.assign(g, { goal: Goal.Eat, sp1: toys[0], status: Status.fresh, tries: 0 });
      goals[Goal.Eat](b, g);
      return g.pt.plan;
    };
    expect([null, 0, 29, 30, 1000].map(chooses)).toEqual(on ? [Plan.SnubSpriteFinicky, Plan.SwatSprite, Plan.SwatSprite, Plan.SnubSpriteFinicky, Plan.SnubSpriteFinicky] : Array(5).fill(Plan.SnubSprite));
  });

  /** Where it goes from a step, how often in 600 pets; and whether it has noted the time. */
  const goesTo = (step: number, isGood: boolean, corner = true): { steps: Record<number, number>; noted: number } => {
    const steps: Record<number, number> = {};
    let noted = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const { b, plans, toys, log } = world('ours', seed, { 'CH-13': true }), g = b.gm.activeGoalToken();
      Object.assign(b, { snubbedAt: 0, meetFoodFinickinessRequirement: () => isGood, targetACornerToAvoidSprite: () => [10, 20] });
      Object.assign(g, { goal: Goal.Eat, sp1: toys[0] });
      Object.assign(g.pt, { plan: Plan.SnubSpriteFinicky, sp1: toys[0], step, status: Status.running, x: corner ? 10 : 0, y: 20 });
      plans[Plan.SnubSpriteFinicky](b, g.pt);
      const jump = log.find(([what]: unknown[]) => what === 'setupGoToStep'), to = jump ? Number(jump[2]) : -1;
      steps[to] = (steps[to] ?? 0) + 1;
      if (b.snubbedAt) noted++;
    }
    return { steps, noted };
  };
  test('half the time it refuses once more, and half of those times it leaves it at that', () => {
    const { steps, noted } = goesTo(2, false);
    expect(Object.keys(steps)).toEqual(['12', '20']);
    expect(steps[12]! / 600).toBeCloseTo(0.5, 1);
    expect(noted).toBe(600);
    const refused = goesTo(14, false).steps;
    expect(Object.keys(refused)).toEqual(['20', '-1']);
    expect(refused[20]! / 600).toBeCloseTo(0.5, 1);
    expect(goesTo(6, false).noted).toBe(600);
    // it thinks better of it
    for (const step of [2, 10, 14, 18]) expect(goesTo(step, true).steps).toEqual({ 24: 600 });
    // and looks for another corner when the food comes after it
    expect([goesTo(18, false).steps, goesTo(18, false, false).steps]).toEqual([{ [-1]: 600 }, { 16: 600 }]);
  });

  test.skipIf(!haveData).each([['Labrador', Move.turnsUpNose], ['Calico', Move.refusesFood]])('a %s turns up its nose, then hits at the bowl; after a while it is polite again', async (breed, move) => {
    const g = await startSession({ fixes: { 'CH-13': true } }), [b] = adopt(g, breed), at = middle(b.pet.s.rect);
    const bowl = await putToy(g, 'Blue Dog Food Bowl', [at[0] > 512 ? at[0] - 100 : at[0] + 100, at[1]]);
    b.meetFoodFinickinessRequirement = () => false;
    const played = notes(b, 'playUAction4');
    const offer = (): number => {
      b.gm.deleteAllGoalsBeyondIndex(-1, false);
      b.gm.addGoal(new GoalToken(Goal.Eat, Priority.must, bowl, null));
      g.until(() => b.gm.activeGoalToken().goal === Goal.Eat && b.gm.activeGoalToken().stage === 4);
      return b.gm.activeGoalToken().pt.plan;
    };
    const isOver = (): boolean => b.gm.activeGoalToken().goal !== Goal.Eat;
    expect(offer()).toBe(Plan.SnubSpriteFinicky);
    g.until(() => b.snubbedAt > 0, 3000);
    g.until(isOver, 6000);
    expect(played.length).toBeGreaterThan(0);
    expect(played.every(([what]) => [move, Move.sniffsFood, Move.refusesFood].includes(what))).toBe(true);
    b.snubbedAt = b.timeNow();
    expect(offer()).toBe(Plan.SwatSprite);
    g.until(isOver, 6000);
    b.snubbedAt = b.timeNow() - 30;
    expect(offer()).toBe(Plan.SnubSpriteFinicky);
    // right before its nose it need not go anywhere
    played.length = 0;
    b.gm.setupGoToStep(b.gm.activeGoalToken().pt, 0);
    g.frames(2);
    expect(played[0]![0]).toBe(move);
    expect(b.mapFromUAction(move)).toBeGreaterThan(0);
  }, 120_000);
});

describe.skipIf(!haveData)('CH-14: some cats do tricks for treats, and some do not', () => {
  const TIP = 'Some Catz may do tricks for treatz, and some may not!';
  test.each([[true], [false]])('with the change %s, the bar says so when it helps', async (on) => {
    const g = await startSession({ fixes: { 'CH-14': on } }), [cat, other] = adopt(g, 'Calico', 'Tabby'), treat = await putToy(g, 'Cheese', [500, 600]);
    const { banner } = g.ob, isSaid = (b: any, by: unknown = b.cursorSprite): boolean => {
      banner.waiting = null;
      b.eventHandler('EventTreat', { id: 4, sp1: treat, sp2: by });
      const said = banner.waiting?.text === TIP;
      b.gm.deleteAllGoalsBeyondIndex(-1, false);
      return said;
    };
    withTraits(cat, { [Trait.dogginess]: 0 }); withTraits(other, { [Trait.dogginess]: 0 });
    expect(isSaid(cat)).toBe(on);
    expect(isSaid(cat, other.sprite)).toBe(false);                 // (another pet has it)
    withTraits(other, { [Trait.dogginess]: 100 });
    expect([cat, other].map((b) => isSaid(b))).toEqual([false, false]);        // (one of them learns: its training is what counts)
  }, 60_000);

  test('dogs that learn nothing are no cats', async () => {
    const g = await startSession(), [dog] = adopt(g, 'Labrador'), treat = await putToy(g, 'Cheese', [500, 600]);
    withTraits(dog, { [Trait.dogginess]: 0 });
    g.ob.banner.waiting = null;
    dog.eventHandler('EventTreat', { id: 4, sp1: treat, sp2: dog.cursorSprite });
    expect(g.ob.banner.waiting).toBe(null);
  }, 60_000);

  test('a cat that can learn does: the trick it is given treats for is the one it knows in the end', async () => {
    const g = await startSession(), [cat] = adopt(g, 'Calico'), { run } = g.ob;
    withTraits(cat, { [Trait.dogginess]: 100 });
    const weightOf = (way: number): number => Math.max(0, ...cat.petzinfo.tricks.filter((t: number[]) => t[4]! > 10).map((t: number[]) => (t[1] === way ? t[4]! : 0)));
    let wanted = -1, rewarded = 0;
    for (let round = 0; round < 12 && !(weightOf(wanted) >= 75); round++) {
      await pause();
      const treat = await putToy(g, 'Cheese', [500, 500]);
      g.frames(20);
      take(g, treat);
      for (let i = 0; i < 1500; i++) {
        const a = cat.gm.activeGoalToken(), [x] = middle(cat.pet.s.rect), above = Math.max(cat.pet.s.rect[1] - 80, 20);
        const waits = a.goal === Goal.TrainTricks && a.pt.plan === Plan.TrickPreWait && a.pt.step === 9;
        run.move(x + (waits ? (i % 2) * 24 - 12 : 0), above);
        g.frames(1);
        if (a.goal !== Goal.TrainTricks || cat.trick === -1 || cat.gestureShown !== 1 || a.pt.plan === Plan.TrickPreWait || a.pt.step < 1) continue;
        const [, movement] = cat.petzinfo.tricks[(cat.treatShown * 5 + 1) * 3 + cat.trick];
        if (wanted === -1) wanted = movement;
        if (movement !== wanted) continue;
        run.release(x, above, 'left'); g.frames(5);
        rewarded++;
        break;
      }
      run.release(500, 500, 'left'); g.frames(5);
      for (const s of run.area.filter((t: any) => t.toy === 'Cheese')) s.vars.delete = true;
      cat.gm.deleteAllGoalsBeyondIndex(-1, false);
      cat.bio[1]?.setVal?.(50);
      g.frames(30);
    }
    expect(rewarded).toBeGreaterThanOrEqual(3);
    expect(weightOf(wanted)).toBeGreaterThanOrEqual(75);
  }, 240_000);
});

describe.skipIf(!haveData)('CH-15: doubloons and carrots have more than one thing to say', () => {
  test.each([[true], [false]])('with the change %s, what the bar says', async (on) => {
    const g = await startSession({ fixes: { ...PORT_RULES, 'CH-15': on } }), { ob } = g, { run, banner } = ob;
    for (const [name, index, lines] of [['DoubloonA', 0, 3], ['DoubloonB', 0, 3], ['DoubloonC', 0, 3], ['Carrot Seeds', 1, 2], ['Carrot Seeds', 0, 1], ['Daisy Seeds', 1, 1]] as const) {
      const t = await putToy(g, name, [500, 600], index), said = new Map<string, number>();
      for (let i = 0; i < 600; i++) {
        banner.waiting = null;
        run.beh[t.id].runClicksGrabbed(run, t, null);
        said.set(banner.waiting.text, (said.get(banner.waiting.text) ?? 0) + 1);
      }
      expect(said.size, name).toBe(on ? lines : 1);
      for (const n of said.values()) expect(Math.abs(n / 600 - 1 / said.size), name).toBeLessThan(0.08);
    }
  }, 60_000);
});

describe.skipIf(!haveData)('CH-17: a pirate ship sails past the South Sea island', () => {
  test.each([[true], [false]])('with the change %s, how often there is one', async (on) => {
    const g = await startSession({ fixes: on ? APP_FIXES : PORT_RULES });
    goTo(g, 'South Seas Island');
    const { run } = g.ob, starts: number[] = [], FRAMES = 4e5;
    if (!on) { g.frames(900); expect(run.inArea(run.props.pirateShip)).toBe(false); return; }
    let frame = 0;
    run.beh.pirateShip.start = () => starts.push(frame);
    g.frames(1);
    expect(run.room.ship).toBeGreaterThan(400);
    expect(run.room.ship).toBeLessThan(840);
    for (; frame < FRAMES; frame++) run.room.lookOutForShips();
    expect(starts[0]).toBeGreaterThanOrEqual(400);
    const gaps = starts.map((at, i) => at - (starts[i - 1] ?? 0)).slice(1);
    expect(Math.min(...gaps)).toBeGreaterThan(1386);
    // 25 % every 2079 frames on average: with 20 frames a second one in about seven minutes
    expect(FRAMES / starts.length).toBeGreaterThan(5000);
    expect(FRAMES / starts.length).toBeLessThan(14000);
  });
  test('comes in on the left, waits, and leaves on the left; behind all else', async () => {
    const g = await startSession({ fixes: APP_FIXES });
    goTo(g, 'South Seas Island');
    const { run } = g.ob, ship = run.props.pirateShip, seen: number[] = [];
    run.beh.pirateShip.start(run);
    const kite = await putToy(g, 'Blue Butterfly', [230, 90]);
    let isBehind = true;
    for (let i = 0; i < 6000 && run.inArea(ship); i++) {
      g.frames(1);
      if (!run.inArea(ship)) break;
      seen.push(ship.player.cur);
      if (i === 40) { const at = seen.length; run.beh.pirateShip.start(run); g.frames(1); expect(ship.player.cur).toBeGreaterThanOrEqual(seen[at - 1]!); }
      isBehind &&= run.area.indexOf(ship) < run.area.indexOf(kite) || ship.z < kite.z;
    }
    expect(run.inArea(ship)).toBe(false);
    expect([Math.min(...seen), Math.max(...seen)]).toEqual([0, 100]);
    expect(seen.every((f, i) => !i || f >= seen[i - 1]! || (seen[i - 1]! <= 60 && f >= 51))).toBe(true);
    expect(isBehind).toBe(true);
  });
  test('leaving while it sails leaves nothing behind, and it can come again', async () => {
    const g = await startSession({ fixes: APP_FIXES });
    goTo(g, 'South Seas Island');
    const { run } = g.ob, sailed = run.props.pirateShip;
    run.beh.pirateShip.start(run);
    g.frames(60);
    expect(run.inArea(run.props.pirateShip)).toBe(true);
    goTo(g, 'Family Room');
    expect(g.ob.run.area.includes(sailed)).toBe(false);
    goTo(g, 'South Seas Island');
    expect(run.inArea(run.props.pirateShip)).toBe(false);
    run.beh.pirateShip.start(run);
    g.frames(60);
    expect(run.inArea(run.props.pirateShip)).toBe(true);
  });
});
