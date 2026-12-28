import { describe, expect, it } from 'vitest';
import { madeFor } from '@play/port-names';
import { mark, strongestMark } from '@/sim/mind/territory';
import { Goal, Plan, State } from '@/sim/mind/words';
import { anything, goalAt, planAt, really, same, stateFor, type Roll, type World } from '../helpers/two-minds';

/** A pet that can have a ledge near it, whose toy may lie on one, and that has more often something in its mouth. */
function setUp(w: World, roll: Roll): void {
  const { b } = w, ledge = madeFor(w.whose, 'ledge', { rect: [200 + roll(300), 100 + roll(300), 700, 500], reachDown: roll(2), forPets: 1 }), has = roll(4), own = roll(3), hanging = roll(3);
  b.ledgeOf = () => (has ? null : ledge);
  b.ownLedgeOf = () => (own ? ledge : null);
  if (!w.run.case) b.isSpriteInShelf1 = () => false;
  b.canISnagHang = () => hanging > 0;
  Object.assign(b, { holdsBy: [-1, 3, 20, 5][roll(4)], mayGlide: roll(2), endsWith: roll(3) ? -1 : 57 + roll(2), reach: 40 + roll(80), height: 40 + roll(60) });
  for (const k of ['nearEnough', 'facesFrom', 'facesTo', 'offBy', 'screenPart', 'setsOff', 'looksAround', 'runs', 'runsAfterFast', 'atLeastAStep', 'noFasterThan', 'says', 'walkFor', 'headFollows', 'number3']) b[k] = roll(3);
}
/** The things that a plan is about, in its mouth or in the hand, as they are when it gets on well. */
function hold(w: World, thing: unknown, roll: Roll): void {
  const how = roll(3);
  if (how === 0 || typeof thing !== 'object' || thing === null) return;
  if (how === 1) w.b.controlSprite = w.b.f32FC = w.b.hangsFrom = w.b.sprite.vars.held = thing;
  else (thing as { vars: Record<string, unknown> }).vars.holder = 'cursor';
}

describe('what pets do with things by themselves, against the faithful version', () => {
  const GOALS = ['AffectionToCursor', 'FollowSprite', 'GiveGiftSolo', 'Groom', 'MarkTerritory', 'PlayFetch', 'StalkAttackSprite', 'ChaseSprite', 'ChewOnSprite', 'PlayWithSprite', 'SharpenClawsOnSprite', 'SniffSprite'] as const;
  const PLANS = { AffectionToCursor: 6, MarkTerritory: 4, SnagHangFromSprite: 4, WantAttention: 4, StalkAttackSprite: 15, PlayFetch: 21, SwatSprite: 3, FollowSprite: 2, BringSpriteToSprite: 5, PickUpSprite: 13, PushWithNose: 7, CaptureSprite: 13, ChaseSprite: 4, ChewOnSprite: 6,
    PlayWithCapturedSprite: 3, SharpenClawsOnSprite: 4, SniffSprite: 4 } as const;
  it.each(GOALS)('the goal %s begins and ends the same', async (name) => {
    const { fails } = await same(500, (w, roll) => {
      setUp(w, roll);
      const goals = w.goals, goal = Goal[name], run = goals[goal];
      // (the faithful version empties a number that no chase ever has a use for)
      return goalAt({ ...w, goals: { [goal]: (b: never, g: { stage: number }) => { if (name === 'ChaseSprite') g.stage = 0; run(b, g); } } } as World, roll, goal);
    });
    expect([...fails]).toEqual([]);
  });
  it.each(Object.entries(PLANS))('the plan %s is carried out the same', async (name, steps) => {
    const { fails, seen } = await same(120 * steps, (w, roll) => {
      setUp(w, roll);
      const plans = w.plans, plan = Plan[name as keyof typeof PLANS], run = plans[plan];
      return planAt({ ...w, plans: { [plan]: (b: never, p: { sp1: unknown }) => { hold(w, p.sp1, roll); run(b, p); } } } as World, roll, plan, steps);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('planSuccess');
    expect(seen).toContain('planFailure');
  });
});

describe('how the body does it, against the faithful version', () => {
  const STATES = ['blendDock', 'bounceDock', 'skidorJumpDock', 'bounceToRotation', 'pickUp', 'dropSprite', 'throwSprite', 'leanOnLedge', 'preStalking', 'catStalking', 'pouncing', 'snagPouncing', 'snagHanging', 'swatting', 'mayEndSwatting'] as const;
  /** The cues that these wait for. */
  const CUES = [0, 2, 3, 7];
  it.each(STATES)('%s', async (name) => {
    const { fails, seen } = await same(600, (w, roll) => {
      setUp(w, roll);
      const { b } = w, pop = b.vm.petPopScript;
      b.vm.petPopScript = () => { if (roll(2)) b.vm.cueMain |= 1 << CUES[roll(4)]!; return pop(); };
      return stateFor(w, roll, State[name], 8, () => {
        Object.assign(b, { dockTakes: roll(2), ownBall: 3, dockMove: 1, dockNear: roll(60), dockAtBall: -1, dockFacing: roll(2) ? -999 : roll(200) - 100, dockAside: 0, dockBelow: 0, turnsTo: roll(3) ? b.vm.nbs.rot : roll(200) - 100, tugged: roll(2) });
        if (roll(2)) hold(w, b.about, roll);
        if (roll(2) && b.about !== null && typeof b.about === 'object') b.about.rect = [b.sprite.rect[0] + roll(90), b.sprite.rect[1] + roll(90), b.sprite.rect[2], b.sprite.rect[3]];
        b.vm.fudge.fudgers[2].state = 'idle';
      });
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain(name === 'snagPouncing' ? 'newState 34' : name === 'mayEndSwatting' ? 'newState 62' : 'setPlanStepStatus 3');
  });

  const BEGINNINGS: Record<string, (w: World, thing: unknown, roll: Roll) => unknown[]> = {
    resetDockingVariables0: () => [], bounceDockToSprite2: (_w, thing, roll) => [thing, roll(5) - 1], blendDockToSprite1: (_w, thing) => [thing], skidorJumpDockToSprite2: (_w, thing, roll) => [thing, 57 + roll(2)], bounceToRotation1: (_w, _t, roll) => [roll(200) - 100],
    eyeTrackSprite1: (_w, thing) => [thing], preStalkSprite1: (_w, thing) => [thing], catStalkSprite1: (_w, thing) => [thing], pounceOnSprite1: (_w, thing) => [thing], snagPounceOnSprite1: (_w, thing) => [thing], snagHangDraw: () => [], swatSprite1: (_w, thing) => [thing],
    waitAndWatchSprite3: (_w, thing, roll) => [thing, roll(40), roll(2)], playDogAction4Full: (w, thing, roll) => [roll(400), roll(2), thing, w.toys[1]], throwSprite1: (_w, _t, roll) => [roll(90)], dropSprite2: (w, _t, roll) => [roll(90), w.toys[1]], leanOnLedge2: (_w, thing) => [null, thing],
    resetPickUpVariables0: () => [], pickUpSprite4: (_w, thing, roll) => [thing, roll(90), roll(2) ? null : 0, roll(2)], getTargetHeight: (_w, thing) => [thing, 4], getOrientationInfo: (_w, thing) => [4, thing], targetACornerToAvoidSprite: (_w, thing) => [thing],
    isSafeToAttachSprite: (_w, thing, roll) => [thing, 3, 30 * roll(20)], isPositionSafeToAttachSprite: (_w, thing, roll) => [thing, 3, 30 * roll(20)], isSpriteBeingHeldByAPetOrMouse1: (_w, thing) => [thing], isSpriteBeingHeldByCursor1: (_w, thing) => [thing], getSpriteSpeed1: (_w, thing) => [thing],
    isSpriteBeingHeldBySprite2: (w, thing, roll) => [thing, ['cursor', w.b.sprite, w.other.sprite, null][roll(4)]], tryToTargetAnEdge6: (_w, _t, roll) => [[1, 2, 5, 8][roll(4)], roll(2), roll(6) ? { rect: [roll(500), roll(100), 500 + roll(500), 600] } : null],
    isThisADogLieDownNeutral: (_w, _t, roll) => [roll(100)],
  };
  it('begins, and looks at things, the same', async () => {
    const names = Object.keys(BEGINNINGS);
    const { fails } = await same(150 * names.length, (w, roll) => {
      setUp(w, roll);
      const name = names[roll(names.length)]!, thing = anything(w, roll);
      hold(w, thing, roll);
      really(w, name);
      return [name, w.b[name](...BEGINNINGS[name]!(w, thing, roll))];
    });
    expect([...fails]).toEqual([]);
  });

  it('marks territory the same', async () => {
    const { fails } = await same(300, (w, roll) => Array.from({ length: 6 }, () => {
      const b = [w.b, w.other, w.baby][roll(3)]!, at = [roll(1000), roll(700)] as [number, number], strength = roll(100);
      w.run.shl.frame = w.run.tick = roll(3) ? roll(400) : roll(3);
      [w.b, w.other, w.baby].forEach((p, i) => { p.sprite.sid = [3, 40, 170][i]; p.shl.frame = w.run.shl.frame; });
      if (w.whose === 'ours') mark(b, at, strength); else b.setTerritoryMarking(at, strength);
      return w.whose === 'ours' ? strongestMark(w.b) : w.b.getStrongestTerritoryMarking();
    }));
    expect([...fails]).toEqual([]);
  });

  it('takes, holds and lets go the same', async () => {
    const { fails, seen } = await same(3000, (w, roll) => {
      setUp(w, roll);
      really(w, 'attachSprite', 'detachSprites', 'setPetIAmCarrying', 'setUsed');
      const { b } = w, out: unknown[] = [];
      w.run.areaRemove = (t: unknown) => { w.run.area.splice(w.run.area.indexOf(t), 1); };
      w.run.areaAdd = (t: unknown) => { w.run.area.push(t); };
      for (const t of w.toys) w.run.beh[t.id] = new (class { remInHostExtra() {} addInHostExtra() {} setUsed(_run: unknown, _t: unknown, by: { id: string }) { w.log.push([`${t.id}.setUsed`, by?.id]); } })();
      for (let i = 0; i < 4; i++) {
        const thing = roll(4) ? w.toys[roll(5)] : [w.baby.sprite, w.other.sprite, null, 'cursor'][roll(4)];
        if (roll(2)) b.attachSprite(thing, roll(2) ? 3 : 20, roll(2), roll(2) ? -1 : 0, null, roll(3) ? 1 : 0, roll(3) - 1);
        else if (roll(3)) b.detachSprites(roll(2) ? -1 : roll(60), roll(2) ? 666 : roll(200) - 100);
        else if (roll(2)) b.setPetIAmCarrying(roll(2) ? w.baby.sprite : null);
        else b.setUsed(thing);
        out.push(b.controlSprite, b.getHangingSprite(), b.holdsBy, b.letGoOf, b.getPetIAmCarrying(), ...w.toys.map((t) => [t.rect, t.vars!.holder, t.vars!.speed, (t.vars as { heading?: number }).heading]));
        b.sprite.rect = b.sprite.rect.map((v: number) => v + 5);
        b.updateShiftSprite();
      }
      return out;
    }, ['f3C60']);
    expect([...fails]).toEqual([]);
    expect(seen).toContain('Toy1.setUsed');
  });
});
