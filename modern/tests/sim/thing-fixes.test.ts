import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/two-minds';
import { hopRound } from '@/sim/mind/docking';
import { Status } from '@/sim/mind/goal-tokens';
import { mark, strongestMark } from '@/sim/mind/territory';
import { Plan } from '@/sim/mind/words';

/** What bugs of the original look like with their fix and without. */
const both = <T>(id: string, what: (w: World) => T): [without: T, fixed: T] => [what(world('ours', 7)), what(world('ours', 7, { [id]: true }))];

describe('fixes to what pets do with things', () => {
  it('OB-30: a new mark takes the place of the older one', () => {
    const last = (w: World): unknown => {
      const { b: me, other, baby } = w;
      [me, other, baby].forEach((p, i) => { p.sprite.sid = i + 1; p.sprite.rect = [0, 0, 0, 0]; });
      [[other, 500, 100], [baby, 600, 200], [other, 700, 300], [other, 50, 400]].forEach(([who, x, frame]: any) => { who.shl.frame = frame; mark(who, [x, 0], 100); });
      baby.shl.frame = 500;
      mark(baby, [900, 0], 100);
      return [strongestMark(me), strongestMark(baby)];
    };
    // the first mark never goes; with the fix the last two are left, one of each
    const [without, fixed] = both('OB-30', last);
    expect(without).toEqual([[500, 0], [500, 0]]);
    expect(fixed).toEqual([[50, 0], [50, 0]]);
  });

  it('OB-320: a dog that sniffs round a toy has enough after a while', () => {
    const after = (ticks14: number) => (w: World): unknown => {
      const plan = w.b.gm.activeGoalToken().pt;
      w.toys[0]!.vars!.hosted = [];
      Object.assign(plan, { plan: Plan.SniffSprite, sp1: w.toys[0], step: 9, status: Status.running, ticks14 });
      w.log.length = 0;
      w.plans[Plan.SniffSprite](w.b, plan);
      return w.log.some(([what]) => what === 'setupGoToStep');
    };
    expect(both('OB-320', after(14))).toEqual([false, false]);
    expect(both('OB-320', after(15))).toEqual([false, true]);
  });

  it('OB-321: a turn that is a little short counts', () => {
    const turned = (short: number) => (w: World): unknown => {
      const { b } = w;
      Object.assign(b, { turnsTo: 60, popScript: () => [false, 1] });
      b.vm.nbs.rot = 60 - short;
      w.log.length = 0;
      hopRound(b, false, false);
      return w.log.find(([what]) => what === 'setPlanStepStatus')?.[1];
    };
    expect(both('OB-321', turned(0))).toEqual([Status.succeeded, Status.succeeded]);
    expect(both('OB-321', turned(8))).toEqual([Status.failed, Status.succeeded]);
  });
});
