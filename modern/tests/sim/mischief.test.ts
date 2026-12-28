import { describe, expect, it } from 'vitest';
import { Status } from '@/sim/mind/goal-tokens';
import { Attr, Goal, Kind, Plan } from '@/sim/mind/words';
import { anything, goalAt, planAt, same, world, type Roll, type World } from '../helpers/two-minds';

const told = (w: World, what: string): unknown[][] => w.log.filter(([k]) => k === what).map((x) => x.slice(1));

/** Holes, open and full, and toys in the case. */
function ground(w: World, roll: Roll): void {
  for (const [i, t] of w.toys.entries()) if (roll(3) === 0) {
    Object.assign(t.vars!.adj!, { [Attr.kind]: Kind.hole, [Attr.size]: [0, 0, 40, 100][roll(4)]! });
    if (roll(2)) t.vars!.hosted = w.toys.slice(i + 1).slice(0, 1);   // never one inside the other and back
  }
  if (roll(6) === 0) w.toys[roll(5)]!.vars!.delete = true;
  w.run.user = { holeType: () => null };   // no new holes: those need the game's pictures
}

describe('digging, bad manners and shame, against the faithful version', () => {
  it.each([['Dig', 9], ['NaughtyMetascript', 2], ['NaughtyMakeAMess', 18], ['BringToyInShame', 3]] as const)('follow the plan %s the same', async (name, steps) => {
    const { fails, seen } = await same(2000, (w, roll) => {
      ground(w, roll);
      if (roll(3) === 0) w.b.getSpriteSpeed1 = () => roll(2);
      const was = w.plans[Plan[name]]!;
      return planAt({ ...w, plans: { ...w.plans, [Plan[name]]: (b: never, p: never) => {
        const plan = p as unknown as { step: number; status: number; order: number; sp2: unknown; number: number; number2: number; times: number };
        plan.order = name === 'NaughtyMetascript' ? 574 + roll(6) : roll(2);
        if (name === 'NaughtyMakeAMess') { plan.times = roll(4); if (roll(2)) plan.step = [0, 4, 8, 11, 13, 14, 16, 18, 23, 25, 68, 72][roll(12)]!; }
        if (name === 'Dig' && !roll(3)) { plan.status = Status.fresh; plan.sp2 = null; }
        was(b, p);
      } } } as World, roll, Plan[name], steps);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain(name === 'BringToyInShame' ? 'locomoteToSprite1 cursor' : 'planFailure');
  });
  it('take their goals the same', async () => {
    const goals = [Goal.SnubSprite, Goal.PropUsed, Goal.Naughty, Goal.BringToyInShame, Goal.BurySprite, Goal.DigUpSprite];
    expect([...(await same(3000, (w, roll) => { ground(w, roll); return goalAt(w, roll, goals[roll(6)]!); })).fails]).toEqual([]);
  });
  it('find the same holes, and things sound the same', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      ground(w, roll);
      w.run.event = (t: unknown, ...a: unknown[]) => w.log.push(['event', (t as { id: string }).id.replace(/^pt:.*/, 'a point'), ...a]);
      w.run.rand = () => w.dice.rand();
      const kind = roll(12);
      Object.assign(w.run.surface.srf, { map: [kind], cols: 1 });
      w.run.surface.kindAt = () => kind;
      w.run.cursor = [roll(500), roll(500)];
      const real = Object.getPrototypeOf(Object.getPrototypeOf(w.b)).spritePlayFoleySound.bind(w.b), thing = roll(4) ? anything(w, roll) : w.b.dockSpot;
      real(thing, roll(9), roll(2) ? -1 : roll(25));
      return [w.b.getHoleToBuryInto(), w.b.getHoleToDigUp()];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('event cursor');
    expect(seen).toContain('event a point');
  });
});

describe('digging and bad manners', () => {
  /** A plan at a step, with the case between the pet and what it is about, or not. */
  function at(plan: number, step: number, fixes: Record<string, boolean>, isBetween: boolean) {
    const w = world('ours', 3, fixes), p = w.b.gm.activeGoalToken().pt;
    Object.assign(p, { plan, step, sp1: w.toys[0], sp2: w.toys[1], status: Status.running, order: 0, number3: 0, ticks: 0, stepTicks: 0, stepTicks14: 0, number: 3, number2: 0, times: 0 });
    w.b.isShelfHere = () => true;
    w.b.isSpriteJuxtaposedWithShelf1 = (t: unknown) => isBetween && t === w.b.sprite;
    return { w, go: (): void => { p.step = step; w.plans[plan]!(w.b, p); } };
  }
  it('OB-351: a dog gives up digging when the case is in its way', () => {
    for (const [on, isBetween, givesUp] of [[false, true, false], [true, true, true], [true, false, false]] as const) {
      const { w, go } = at(Plan.Dig, 11, { 'OB-351': on }, isBetween);
      go();
      expect([told(w, 'planFailure').length, told(w, 'setupGoToStep').length]).toEqual(givesUp ? [1, 0] : [0, 1]);
    }
  });
  it('OB-270: a pet goes on to the next toy when it cannot get at one, in the case too, and then gives up', () => {
    for (const [step, back] of [[11, 4], [23, 16]] as const) {
      const steps = (on: boolean): unknown[] => {
        const { w, go } = at(Plan.NaughtyMakeAMess, step, { 'OB-270': on }, true);
        for (let i = 0; i < 6; i++) go();
        return [...told(w, 'setupGoToStep').map((x) => x[1]), told(w, 'planFailure').length];
      };
      expect(steps(false)).toEqual([back, back, back, back, back, back, 0]);
      expect(steps(true)).toEqual([back, back, 68, back, back, 1]);
    }
    for (const [on, ticks, to] of [[true, 20, undefined], [true, 21, 68], [false, 400, undefined]] as const) {
      const { w, go } = at(Plan.NaughtyMakeAMess, 5, { 'OB-270': on }, false);
      w.b.gm.activeGoalToken().pt.stepTicks14 = ticks;
      w.b.getSpriteHoldingSprite1 = () => null;
      w.b.isSpriteInStrongContainer1 = () => false;
      go();
      expect(told(w, 'setupGoToStep').at(-1)?.[1]).toBe(to);
    }
    const { w, go } = at(Plan.NaughtyMakeAMess, 0, { 'OB-270': true }, true), plan = w.b.gm.activeGoalToken().pt;
    w.b.getAllToys = (_: unknown, __: unknown, ___: unknown, out: unknown[]) => { out.splice(0, out.length, ...w.toys.slice(0, 2)); return out; };
    for (const [letBe, takes, to] of [[0, w.toys[0], 4], [1, w.toys[1], 4], [2, w.toys[1], 72]] as const) {
      plan.number3 = letBe;
      go();
      expect([plan.sp1, told(w, 'setupGoToStep').at(-1)![1]]).toEqual([takes, to]);
    }
  });
});
