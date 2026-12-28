import { describe, expect, it } from 'vitest';
import { goalAt, planAt, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';
import { distance } from '@/sim/mind/directions';
import { Allele } from '@/sim/mind/genes';
import { NULL } from '@/sim/mind/goal-tokens';
import { Goal, Plan, State } from '@/sim/mind/words';

const holds = (b: any, thing: unknown): void => { b.controlSprite = b.f32FC = b.sprite.vars.held = b.hangsFrom = thing; };

const holes = (w: World, at: number[]): void => {
  w.run.sc.sprites = at.map((_, i) => ({ id: `hole${i}`, class: 'Sprite_Lair' }));
  w.run.props = Object.fromEntries(at.map((x, i) => [`hole${i}`, { id: `hole${i}`, rect: [x - 25, 200, x + 25, 260], vars: {} }]));
};

/** Mouse holes, baskets with somebody in them, things to sleep with, a pet that has something in its mouth. */
function setUp(w: World, roll: Roll): void {
  for (const b of [w.b, w.other, w.baby]) {
    b.reach = 40 + roll(80);
    b.hangsFrom = b.controlSprite;
    const likes = Array.from({ length: 41 }, (_, i) => new Allele(i === 40 ? roll(100) : roll(5) ? 1 << roll(9) : -1, 0, 100, 1, 0, true));
    Object.defineProperty(b, 'getSpriteAttitude', { value: (i: number) => likes[i] });
    b.motherId = roll(3) - 1;
    b.place = [roll(900), roll(600)];
    b.attendsTo = roll(2) ? w.toys[roll(5)] : null;
    if (roll(3)) b.hoardAt = [roll(900), roll(600)];
    b.vm.cur = { count: 9, cursor: 3 + roll(4) };
    b.basketHow = roll(2);
  }
  holes(w, Array.from({ length: roll(4) }, (_, i) => i * 300 + 65));
  w.run.shl.coversHoles = roll(5) ? 0 : 1;
  w.run.shl.screenSaver = roll(8) ? 0 : 1;
  w.run.vars = { ...w.run.vars, cursorWiggles: roll(30) };
  for (const toy of w.toys) if (roll(2)) Object.assign((toy as any).vars.adj, { 0: 6, 2: [2, 7, 18, 1][roll(4)], 8: 60 + roll(41), 23: 60 + roll(41) });
  if (roll(4) === 0) holds(w.b, w.toys[0]);
}
const about = (w: World, roll: Roll): unknown => w.toys[roll(3)];
const GOALS = ['CatNap', 'InBasket', 'Metascript', 'Clothed', 'PushWithNose', 'SleepWalk', 'ActNeglected', 'DefendMe', 'Lonely', 'ComfortPet', 'WatchObject', 'SpraySprite', 'RideOnSprite', 'JumpThroughHoop', 'HoardSprites', 'LureMouse', 'TossSpriteWithPet'] as const;
const PLANS = [['CatNap', 10], ['InBasket', 4], ['ActNeglected', 3], ['DefendMe', 3], ['Lonely', 4], ['ComfortPet', 14], ['SpraySprite', 4], ['RideOnSprite', 3], ['JumpThroughHoop', 5], ['HoardSprites', 4], ['GuardSprites', 4], ['LureMouse', 17], ['TossSpriteWithPet', 15], ['DropZone', 3]] as const;

describe('the rest of what a pet does by itself, with a toy or with another, against the faithful version', () => {
  it.each(GOALS)('the goal %s', async (name) => {
    const { fails } = await same(400, (w, roll) => {
      setUp(w, roll);
      return goalAt({ ...w, goals: { [Goal[name]]: (b: any, g: any) => { if (roll(3)) g.sp1 = about(w, roll); g.stage = roll(name === 'CatNap' ? 7 : 5); w.goals[Goal[name]](b, g); } } } as World, roll, Goal[name]);
    });
    expect([...fails]).toEqual([]);
  });
  it.each(PLANS)('the plan %s', async (name, steps) => {
    const { fails, seen } = await same(80 * steps + 150, (w, roll) => {
      setUp(w, roll);
      return planAt({ ...w, plans: { [Plan[name]]: (b: any, p: any) => {
        if (p.step === 37 && name === 'ComfortPet') p.step = 41; // (it has no such step)
        if (roll(4)) p.sp1 = about(w, roll);
        if (roll(4)) { p.sp2 = w.other.sprite; w.other.gm.activeGoalToken().pt.plan = Plan[name]; w.other.gm.activeGoalToken().pt.step = roll(60); }
        w.plans[Plan[name]](b, p);
      } } } as World, roll, Plan[name], steps);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
  });
  it.each([['jumpOnAndRideSprite', 14], ['tosser', 6], ['tossee', 10], ['tosseeCatch', 6]] as const)('%s', async (name, frames) => {
    const { fails, seen } = await same(500, (w, roll) => {
      setUp(w, roll);
      const { b } = w, pop = b.vm.petPopScript, isNear = roll(3) > 0;
      if (roll(3)) b.vm.startPose = b.mapFromUNeutral(26);
      w.other.sm.cur = roll(3) ? State.tosser : State.tossee;
      w.other.happened = roll(3) ? 1 : 0;
      b.vm.petPopScript = () => { if (roll(2)) b.vm.cueMain |= 1 << [0, 3][roll(2)]!; return pop(); };
      return stateFor(w, roll, State[name], frames, () => {
        b.about = about(w, roll);
        b.other = w.other.sprite;
        if (isNear) b.about.rect = [480, 580, 520, 620];
        b.about.vars.speed = roll(20);
      });
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain(name.startsWith('tosse') || name === 'tosser' ? 'newState' : 'setPlanStepStatus 3');
  });
  it('sees the same toy close by, and the same pet in a basket', async () => {
    const { fails } = await same(300, (w, roll) => { setUp(w, roll); return [w.b.getCloseToy(null), w.b.getOtherPetInBasket(w.toys[0])]; });
    expect([...fails]).toEqual([]);
  });
});

describe('a cat that lies in wait at a mouse hole (OB-391)', () => {
  /** How far the cat waits from the hole before which it lays the cheese. */
  const distances = (isFixed: boolean): number[] => Array.from({ length: 60 }, (_, i) => {
    const w = world('ours', i + 1, { 'OB-391': isFixed }), { b } = w, pt = b.gm.activeGoalToken().pt;
    b.reach = 60;
    w.run.shl.screenSaver = 0;
    holes(w, [100, 500, 900]);
    b.dockSpot.place(100, 151);
    Object.assign(pt, { plan: Plan.LureMouse, status: 1, step: 4, order: 1, sp1: w.toys[0], sp2: NULL });
    w.plans[Plan.LureMouse](b, pt);
    return distance([pt.x, 0], [pt.x2, 0]);
  });
  it('waits beside that hole', () => { expect(new Set(distances(true))).toEqual(new Set([180])); });
  it('waited beside the hole of the time before', () => { expect(distances(false).filter((far) => far !== 180).length).toBeGreaterThan(20); });
});

