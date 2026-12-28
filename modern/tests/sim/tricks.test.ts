import { describe, expect, it } from 'vitest';
import { anything, goalAt, planAt, really, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';
import { Allele } from '@/sim/mind/genes';
import { Edge } from '@/sim/mind/edges';
import { Event, Goal, Plan, State } from '@/sim/mind/words';

const holds = (b: any, thing: unknown): void => { b.controlSprite = b.f32FC = b.sprite.vars.held = b.hangsFrom = thing; };
const about = (w: World, roll: Roll): any => w.toys[roll(3)];

/** Treats and balls, a hand that makes gestures and holds things, tricks it knows, a toy that can be drawn out. */
function setUp(w: World, roll: Roll): void {
  const { b, run } = w;
  really(w, 'learnTrick');
  const attach = b.attachSprite;
  b.attachSprite = (s: unknown, ball: unknown, solid = 0, free = -1, by = null, flag = 1, how = 0) => attach.call(b, s, ball, solid, free, by, flag, how);
  for (const pet of [w.b, w.other, w.baby]) {
    pet.reach = 40 + roll(80);
    pet.height = 40 + roll(60);
    pet.hangsFrom = pet.controlSprite;
    pet.motherId = roll(3) - 1;
    pet.treatShown = roll(8);
    pet.gestureShown = roll(5);
    pet.trick = roll(4) - 1;
    pet.edge = [Edge.leftWall, Edge.rightWall, Edge.ceiling][roll(3)];
    pet.climbs = [0x1d0, 0x34d, 0x34e, 0x34f, 0x12f, 0xc3][roll(6)];
    pet.painted = roll(4) ? 0 : 1;
    pet.vm.cueLayer = roll(3) ? 4 : 0;
    pet.petzinfo.tricks = Array.from({ length: 120 }, (_, i) => [100 + (i % 7), 531 + (i % 40), roll(2) ? -1 : 560, [-1, 0, 64, -64][roll(4)], roll(5) ? roll(101) : 5]);
    pet.petzinfo.slights = roll(3);
    const likes = Array.from({ length: 41 }, (_, i) => new Allele(i === 40 ? roll(100) : roll(5) ? 1 << roll(9) : -1, 0, 100, 1, 0, true));
    Object.defineProperty(pet, 'getSpriteAttitude', { value: (i: number) => likes[i] });
    const lovesIt = roll(2);
    Object.defineProperty(pet, 'matchAttitude', { value: () => lovesIt });
  }
  for (const toy of w.toys) {
    if (roll(2)) Object.assign((toy as any).vars.adj, { 0: 6, 2: [1, 35, 29, 5][roll(4)], 4: roll(5) ? 0 : 100, 7: roll(9), 11: 100, 12: 100, 19: roll(2), 25: roll(2) * 100, 26: roll(2) * 100, 8: roll(101) });
    const stretch = roll(3) * roll(20), hand = [undefined, 4, 7][roll(3)], note = (what: string) => (): void => { w.log.push([what, toy.id]); };
    class Its { static HAND_BALL = hand; toyDistFromPetMouth = (): number => stretch; setShouldIBeDeleted = note('is gone'); setUsed = note('used'); setColor = (_r: unknown, _t: unknown, c: number): void => { w.log.push(['colour', c]); }; }
    if (hand === undefined) delete (Its as { HAND_BALL?: number }).HAND_BALL;
    run.beh[toy.id] = new Its();
    if (roll(2)) (toy as any).ballz = { xb: { nb: 8 }, ballOffset: (i: number) => [toy.rect[0] + i, toy.rect[1]], vm: { nbs: { scale_xyz: [0, 0, stretch] } }, drawer: { L: { omit: [] } } };
  }
  // (the hand, under our names and the faithful version's)
  const lesson = roll(3) ? roll(5) : -1, ball = roll(2) ? about(w, roll) : null;
  const look = { shl: run.shl, pushTransitionToNeutral: (n: number): void => { w.log.push(['the hand rests', n]); } };
  (run.session ?? run).cursorSpriteState = { lesson, ball, look, f3CC8: lesson, f3CCC: ball, xc: look };
  if (roll(3)) {
    const held = about(w, roll), nose = b.getBallPoint(b.sprite, b.mapFromUBall(10));
    held.vars.grab = { ...held.vars.grab };
    b.getWhatThisSpriteIsHolding1 = (who: unknown) => (who === 'cursor' ? held : null);
    b.isSpriteBeingHeldByCursor1 = (thing: unknown) => thing === held || thing === 'cursor';
    b.isSpriteBeingHeldBySprite2 = (thing: unknown) => thing === held;
    if (roll(2)) held.rect = [nose[0] - 10, nose[1] - 10 - roll(20), nose[0] + 10, nose[1] + 10 - roll(20)];
  }
  if (roll(4) === 0) holds(b, w.toys[0]);
}
const GOALS = ['TrainTricks', 'Painted', 'ClimbWall', 'SSBringProp', 'SSIdle', 'TugOnSprite'] as const;
const PLANS = [['TrickPreWait', 12], ['TrickPerformMetascript', 2], ['TrickPerformLeftOrRight', 3], ['TrickBounceOnSprite', 5], ['TrickFetchSprite', 4], ['TrickToyBalance', 3], ['TrickSlideOnWall', 4], ['Painted', 3], ['ClimbWall', 3], ['SSBringProp', 11], ['SSIdle', 3], ['TugOnSprite', 15]] as const;

describe('tricks, paint, walls and a tug of war, against the faithful version', () => {
  it.each(GOALS)('the goal %s', async (name) => {
    const { fails } = await same(500, (w, roll) => {
      setUp(w, roll);
      const { b } = w;
      return [goalAt({ ...w, goals: { [Goal[name]]: (_: any, g: any) => { if (roll(3)) g.sp1 = about(w, roll); g.stage = roll(6); g.pt.order3 = roll(4); w.goals[Goal[name]](b, g); } } } as World, roll, Goal[name]), b.petzinfo.slights, b.treatShown, b.gestureShown, b.trick];
    });
    expect([...fails]).toEqual([]);
  });
  it.each(PLANS)('the plan %s', async (name, steps) => {
    const { fails, seen } = await same(100 * steps + 200, (w, roll) => {
      setUp(w, roll);
      const { b } = w;
      Object.assign(w.run.session, { downloads: { toyz: [{ module: 'Toyz/A', name: 'A' }, { module: 'Clothes/B', name: 'B' }] } });
      const makes = w.run.dllNew, adj: Record<number, number> = { 0: roll(4) ? 6 : 5, 2: [19, 20, 1, 9][roll(4)]!, 8: roll(4) ? 20 : 100 };
      w.run.dllNew = (n: string) => { const t = makes(n); w.run.beh[t.id] = Object.assign(w.run.beh[w.toys[0]!.id], { getAdj: (_: unknown, i: number) => adj[i] }); return t; };
      w.run.deleteAlpo = (t: any) => w.log.push(['deleted', t.id]);
      w.run.moveToArea = (t: any) => w.log.push(['comes in', t.id]);
      if (roll(2)) b.sprite.rect = b.sprite.rect.map((x: number) => x + 2000);
      const out = planAt({ ...w, plans: { [Plan[name]]: (_: any, p: any) => {
        if (roll(4)) p.sp1 = about(w, roll);
        if (name.startsWith('Trick') && roll(2)) p.order3 = [0, 3][roll(2)];
        if (name === 'TrickSlideOnWall') { p.order = roll(5); if (roll(2)) [p.screenLeft, p.screenTop, p.screenRight, p.screenBottom] = b.screen(); }
        if (name === 'ClimbWall') { p.edge = [1, 2, 5][roll(3)]; if (roll(2)) [p.screenLeft, p.screenTop, p.screenRight, p.screenBottom] = b.screen(); }
        if (/Bounce|Fetch|Balance/.test(name) && roll(2)) p.order2 = b.spriteToken(about(w, roll));
        else if (name !== 'TrickPreWait' && roll(2)) p.order2 = -1;
        if (name === 'TrickPreWait') { p.gesture = roll(5); p.sp3 = roll(2) ? about(w, roll) : null; }
        if (/Slide|Climb/.test(name)) b.vm.nbs.rot = b.vm.cbs.rot = [60, -60, 0, 128][roll(4)];
        w.plans[Plan[name]](b, p);
      } } } as World, roll, Plan[name], steps);
      return [out, b.petzinfo.tricks, b.shl.nextPetIn];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
  });
  it.each([['eatFromHand', 3], ['painted', 8], ['jumpToEdge', 4], ['crawlUpEdge', 12], ['crawlAlongCeiling', 12], ['userTugToyTugging', 12]] as const)('%s', async (name, frames) => {
    const { fails, seen } = await same(800, (w, roll) => {
      setUp(w, roll);
      const { b } = w, isHigh = roll(3);
      return [stateFor(w, roll, State[name], frames, () => {
        b.about = about(w, roll);
        b.pullsAt = about(w, roll);
        b.count = roll(4);
        if (isHigh) b.sprite.rect = [400, 60, 480, 60 + b.height];
        if (roll(3) === 0) b.screen = () => [0, 0, b.sprite.rect[0] % 5 ? 1000 : 999, 700];
      }), w.toys.map((t: any) => [t.vars.carriedHow ?? 0, t.ballz?.drawer.L.omit.length ?? 0]), b.climbs, b.pullsAt];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('setPlanStepStatus 3'.replace('3', name === 'jumpToEdge' ? '4' : '3'));
  });
  it('hears of treats and paint, reads the hand, and catches what the others have', async () => {
    const { fails, seen } = await same(800, (w, roll) => {
      setUp(w, roll);
      const { b } = w, treat = about(w, roll), event = (what: string, id: number, by: unknown): void => b.eventHandler(what, { id, sp1: treat, sp2: by });
      if (roll(2)) w.other.sprite.rect = [...b.sprite.rect];
      really(w, 'infectOthers');
      event('EventTreat', [Event.comesOut, Event.pickedUp, Event.offered, Event.noticed][roll(4)]!, roll(3) ? 'cursor' : anything(w, roll));
      event('EventPaint', roll(2) ? Event.sprayed : Event.offered, anything(w, roll));
      b.infectOthers(roll(2));
      b.learnTrick(roll(2));
      return [b.getCurrentGesture(), b.findBouncyBallishPropNearSprite(treat), b.findTugToy(), b.painted, b.petzinfo.tricks];
    });
    expect([...fails]).toEqual([]);
    expect([...seen].some((s) => s.includes('more'))).toBe(true);
  });
});

describe('a dog that stands at the right wall and is to slide down there (OB-21)', () => {
  /** What it does first: 8 it jumps, 4 it turns to us. */
  const does = (isFixed: boolean, facing: number): unknown => {
    const w = world('ours', 3, { 'OB-21': isFixed }), { b } = w, plan = b.gm.activeGoalToken().pt;
    b.reach = 80;
    b.sprite.rect = [900, 400, 980, 500];
    b.vm.nbs.rot = b.vm.cbs.rot = facing;
    b.getSpriteRotation1 = () => facing;
    Object.assign(plan, { plan: Plan.TrickSlideOnWall, order: 4, order3: 3, status: 0, step: 0 });
    let step: unknown;
    b.gm.setupGoToStep = (_: unknown, to: number) => { step = to; };
    w.plans[Plan.TrickSlideOnWall](b, plan);
    return step;
  };
  it('jumps when it faces the wall', () => { expect([does(true, -64), does(true, 64)]).toEqual([8, 4]); });
  it('jumped when it had its back to it', () => { expect([does(false, -64), does(false, 64)]).toEqual([4, 8]); });
});
