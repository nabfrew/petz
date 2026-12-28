import { describe, expect, it } from 'vitest';
import { Goal, Plan, State } from '@/sim/mind/words';
import { goalAt, planAt, same, stateFor, type Roll, type World } from '../helpers/two-minds';

const told = (w: World, what: string): unknown[][] => w.log.filter(([k]) => k === what).map((x) => x.slice(1));

/** The other pet is mostly at it too. */
function joined(w: World, roll: Roll, plan: number, goal: number): void {
  if (!roll(4)) return;
  Object.assign(w.other.gm.activeGoalToken(), { goal, order: roll(2) });
  Object.assign(w.other.gm.activeGoalToken().pt, { plan, step: roll(60) });
}

describe('two pets at odds, against the faithful version', () => {
  it.each([['ScarePet', 15, 5], ['CatFight', 12, 1], ['StealToy', 8, 3], ['AdoptionKitFaceoff', 4, 1]] as const)('follow the plan %s the same', async (name, steps, ways) => {
    const goneTo = new Set<unknown>();
    const { fails } = await same(1200, (w, roll) => {
      joined(w, roll, Plan[name], (Goal as Record<string, number>)[name]!);
      w.b.fighting = roll(2);
      w.b.mayGlide = roll(3);
      planAt(w, roll, Plan[name], steps, (p) => {
        if (roll(6)) p.sp2 = w.other.sprite;
        p.order = roll(2);
        p.number = roll(60) - 30;
        if (roll(2)) w.other.vm.nbs.rot = roll(60) - 30;
      });
      for (const [, step] of told(w, 'setupGoToStep')) goneTo.add(step);
    });
    expect([...fails]).toEqual([]);
    expect(goneTo.size).toBeGreaterThanOrEqual(ways);
  });
  it('take their goals the same', async () => {
    const goals = [Goal.ScarePet, Goal.CatFight, Goal.StealToy, Goal.AdoptionKitFaceoff, Goal.GreetUser];
    const { fails } = await same(1200, (w, roll) => {
      const goal = goals[roll(goals.length)]!;
      joined(w, roll, 0, goal);
      goalAt(w, roll, goal);
    });
    expect([...fails]).toEqual([]);
  });
  it.each([['catFighter', 'catFightee'], ['catFightee', 'catFighter'], ['catFightEnd', 'catFightEnd'], ['stealToyAttempt', 'metascript'], ['tugger', 'tuggee']] as const)('move the same: %s', async (state, theirs) => {
    const { fails, seen } = await same(800, (w, roll) => {
      stateFor(w, roll, State[state], 9, (b) => {
        if (roll(8)) b.about = w.other.sprite;
        if (roll(8)) w.other.sm.cur = State[theirs];
        w.other.move = [0x10b, 0x10c, 0x10d, 0xdb, 0xdc, 1][roll(6)];
        w.other.variant = roll(2);
        w.other.fightTurn = roll(6);
        b.fighting = roll(4) ? 1 : 0;
        b.happened = roll(2);
        b.gripEnd = roll(100);
        if (roll(4)) w.other.controlSprite = w.other.f32FC = w.other.hangsFrom = w.other.sprite.vars.held = w.toys[1];
        w.other.getHangingSprite = () => w.other.controlSprite;
        // some toys lie just where they fight, the toy that is to be snatched just before the mouth
        for (const t of w.toys) if (roll(2)) t.rect = [...b.sprite.rect];
      });
    }, ['drawnWith', 'drawnHow']);
    expect([...fails]).toEqual([]);
    expect(seen).toContain(state === 'catFightEnd' ? 'setPlanStepStatus' : 'newState');
  });
});
