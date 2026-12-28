import { describe, expect, it } from 'vitest';
import { inOurNames } from '@play/port-names';
import type { Brain } from '@/sim/mind/brain';
import { EventToken } from '@/sim/mind/events';
import { Bond } from '@/sim/mind/feelings';
import { Status } from '@/sim/mind/goal-tokens';
import { Attr, Event, Goal, Need, Plan, State, Trait } from '@/sim/mind/words';
import { anything, goalAt, planAt, same, stateFor, world, type Roll, type World } from '../helpers/two-minds';

const guid = (n: number): Uint8Array => Uint8Array.from({ length: 16 }, () => n);
/** What it would do if the made-up scene did not answer for it. */
const really = (b: any, name: string): ((...a: unknown[]) => any) => Object.getPrototypeOf(Object.getPrototypeOf(b))[name].bind(b);
const ANSWERED = ['getAffinity', 'relationship', 'getSpriteRelationship'];

/** Three pets with a past: who is whose child, what they think of each other, whom they loved. */
function family(w: World, roll: Roll): any[] {
  const pets = [w.b, w.other, w.baby] as any[], ids = [1, 2, 3];
  pets.forEach((b, i) => {
    for (const k of ANSWERED) delete b[k];
    const parent = (): unknown => (roll(3) ? { guid: guid(roll(2) ? ids[roll(3)]! : 40 + roll(2)) } : null);
    b.pet.newpet = { li: { guid: guid(ids[i]!) }, cls: 5 };
    b.loadinfo = { guid: guid(ids[i]!), name: new Uint8Array(4), breed: new Uint8Array(4) };
    b.personality.matrix = { affinities: ids.filter(() => roll(4)).map((id) => ({ guid: guid(id), a: [roll(3), 0], b: [2, roll(5)], flag: roll(2) })) };
    Object.assign(b.petzinfo, {
      litterGenes: roll(6) ? 0 : 1, female: roll(2), neutered: roll(8) ? 0 : 1, young: roll(3) * 20, registration: 100000 + roll(899999), loveGrewAt: 1000000 - roll(1600), loveShrankAt: 1000000 - roll(2400),
      saved: roll(4) ? { ancestry: { guid: guid(ids[i]!), parent0: parent(), parent1: parent() } } : null, lovers: roll(3) ? [] : [{ guid: guid(9), time: 0 }, { guid: guid(ids[roll(3)]!), time: 1000000 - roll(80) * 86400 }],
    });
    for (const t of [Trait.loveDestiny, Trait.fertility, Trait.loyalty]) b.traits[t] = [0, 0, 3, 30, 100][roll(5)];
    b.needs[Need.age] = roll(3) ? 40 : roll(60);
    b.needs[Need.love] = roll(2) ? roll(30) : roll(101);
    b.babyId = roll(8) ? -1 : 5;
  });
  if (roll(4)) w.other.adjSpecies = w.b.adjSpecies;
  Object.assign(w.run.shl, { conceptions: roll(6), installedAt: 1000000 - roll(20) * 86400, screenSaver: roll(8) ? 0 : 1 });
  return pets;
}

describe('what pets are to each other, against the faithful version', () => {
  it('is seen the same', async () => {
    const { fails, seen } = await same(1500, (w, roll) => {
      family(w, roll);
      const { b } = w, t = anything(w, roll), pet = [b.sprite, w.other.sprite, w.baby.sprite][roll(3)];
      const g = w.other.gm.goals;
      for (let i = 0; i < 4; i++) g[i] = w.goalToken(roll(4) ? [Goal.WrestlePet, Goal.Eat, Goal.LickNoses, -1][roll(4)]! : roll(109), anything(w, roll), roll(2) ? w.baby.sprite : anything(w, roll));
      for (const x of g) if (x) x.priority = [60, 98, 100][roll(3)]!;
      w.other.gm.registry = { goal: (n: number) => ({ b: [n % 2] }), goalCount: () => 109 };
      const between = (r: any): unknown => (w.whose === 'port' && r ? inOurNames('relationship', r) : r);
      const out = [b.getAffinity(t), between(b.getSpriteRelationship(t)), between(b.relationship(t, true)), between(b.getSpriteRelationshipOf(t, pet)), b.getPetBiorhythm2Of(t, roll(9)), b.amIAnAdultToYouOf(t, pet), b.getIsNewbornOf(t), b.activeGoalIdOf(t), !b.getActiveGoalOf(t), b.isPetInAnAlignmentGoal(w.other.sprite), b.alreadyInvolvedWith(w.other.sprite, 15 + roll(28), roll(4) ? 0 : 1),
        b.amILoyalToSomeoneElse(pet), b.amIFertileOf(pet), b.amIYourChild(pet), b.amIYourSibling(pet), b.areWeIncestuous(pet)];
      b.setFreshPetAffinity(pet);
      if (roll(2)) b.setTemporaryAffinity(w.other.sprite, [2, roll(5)]);
      return [out, b.personality.matrix.affinities];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('pushEvent 22');
  });
  it('changes the same with the time', async () => {
    let warmer = 0;
    const { fails, seen } = await same(4000, (w, roll) => {
      const pets = family(w, roll), on = roll(3) ? 1 : 0, before = JSON.stringify(w.b.personality.matrix);
      really(w.b, 'modifyCourtshipStage')(roll(9) ? w.other.sprite : anything(w, roll), on);
      if (before !== JSON.stringify(w.b.personality.matrix)) warmer++;
      return pets.map((b) => [b.personality.matrix.affinities, b.petzinfo.loveGrewAt, b.petzinfo.loveShrankAt]);
    });
    expect([...fails]).toEqual([]);
    expect(warmer).toBeGreaterThan(100);
    expect(seen).toContain('need 0');
  });
  it('makes them do the same when something happens to one', async () => {
    const { fails, seen } = await same(2000, (w, roll) => {
      const { b } = w, id = [0, 1, 4, 38, 39, 40, 41, 43, 44, 46, 3][roll(11)]!;
      const g = b.gm.activeGoalToken();
      g.priority = [60, 98, 100][roll(3)]!;
      b.shl.place = roll(2) * 2;
      b.eventHandler('EventPet', new EventToken(id, anything(w, roll), roll(3) ? w.other.sprite : b.sprite));
      return b.emotions.tokens;
    });
    expect([...fails]).toEqual([]);
    for (const what of ['addGoal', 'forgets other']) expect(seen, what).toContain(what);
  });
});

describe('two pets that do something together, against the faithful version', () => {
  const between = (w: World, roll: Roll): void => {
    const { b, other } = w;
    Object.assign(b, { wrestling: roll(4) ? 1 : 0, shakes: 0, dockWas: [0, 0], dockBall: roll(3) ? 20 : 22, dockAtBall: 16, dockFacing: roll(2) ? -999 : roll(256) - 128, happened: roll(2) });
    Object.assign(other, { shakes: roll(2) ? 0 : roll(9) - 4, variant: roll(2), move: 0xe6 + roll(24) });
    other.sm.cur = [State.wrestler, State.wrestlee, State.wrestleSwitch, State.nipToWrestle, State.wrestlee, 3][roll(6)]!;
    b.sm.next = [State.wrestler, State.wrestlee, State.wrestleSwitch, 3][roll(4)]!;
    b.vm.startPose = [16, 17, 18, 19, 20, 5].map((p) => b.mapFromUNeutral(p))[roll(6)];
    b.about = roll(5) ? other.sprite : anything(w, roll);
  };
  it.each([State.bounceContactDock, State.wrestler, State.wrestlee, State.wrestleSwitch])('move the same (state %i)', async (state) => {
    const { fails, seen } = await same(1000, (w, roll) => {
      const out = stateFor(w, roll, state, 0, () => between(w, roll));
      for (let i = 0; i < 8; i++) {
        w.b.vm.cueMain = roll(2) ? 0 : 1 << roll(3);
        if (!roll(12)) w.other.sprite.rect = w.other.sprite.rect.map((v: number) => v + 20);
        if (roll(2)) Object.assign(w.other, { variant: 1 });
        w.states[state](w.b, false, false);
      }
      return out;
    }, ['f3CA8']);
    expect([...fails]).toEqual([]);
    expect(seen.size).toBeGreaterThan(state === State.bounceContactDock ? 6 : 12);
  });
  it.each([[Plan.AmbushPet, 12], [Plan.WrestlePet, 12], [Plan.Nudged, 3]])('go about it the same (plan %i)', async (plan, steps) => {
    const { fails } = await same(900, (w, roll) => { between(w, roll); return planAt(w, roll, plan, steps); }, ['f3CA8']);
    expect([...fails]).toEqual([]);
  });
  it.each([Goal.WrestlePet, Goal.Nudged])('want the same (goal %i)', async (goal) => {
    const { fails } = await same(600, (w, roll) => {
      Object.assign(w.other.gm.activeGoalToken(), { goal: Goal.WrestlePet, order: roll(2) });
      return goalAt(w, roll, goal);
    });
    expect([...fails]).toEqual([]);
  });
  it('look back the same', async () => {
    const { fails } = await same(300, (w, roll) => {
      Object.assign(w.b, { glancesAt: anything(w, roll), lookedAt: anything(w, roll) });
      if (roll(2)) w.b.setHeadTracking(1, roll(2) ? w.b.glancesAt : anything(w, roll), 0, 2500, 0);
      w.b.stopAnySocialDiversion();
      really(w.b, 'cleanUpAfterWrestling')(roll(2));
      return w.b.eyesOn;
    });
    expect([...fails]).toEqual([]);
  });
});

/** Two that have the same mother. */
function siblings(fixes: Record<string, boolean>): { w: World; b: Brain & Record<string, any>; other: Brain & Record<string, any> } {
  const w = world('ours', 3, fixes), { b, other } = w as any;
  [b, other].forEach((x, i) => {
    for (const k of ANSWERED) delete x[k];
    x.pet.newpet = { li: { guid: guid(1 + i) }, cls: 5 };
    x.doIKnowOfSprite = () => true;
    x.adjSpecies = 0;
    x.pet.isDogz = !(x.pet.isCatz = true);
    x.personality.matrix = { affinities: [{ guid: guid(2 - i), a: [Bond.friends, 0], b: [1, 0], flag: 0 }] };
    Object.assign(x.petzinfo, { litterGenes: 0, female: i, neutered: 0, young: 0, registration: 111111, loveGrewAt: 0, loveShrankAt: 0, lovers: [], saved: { ancestry: { parent0: { guid: guid(7) }, parent1: { guid: guid(20 + i) } } } });
    Object.assign(x.traits, { [Trait.loveDestiny]: 1, [Trait.fertility]: 100, [Trait.loyalty]: 0 });
    x.needs[Need.age] = 50;
    x.needs[Need.love] = 0;
    x.babyId = -1;
    x.sprite.vars.adj = { ...x.sprite.vars.adj, [Attr.species]: 0 };
  });
  return { w, b, other };
}

describe('brothers and sisters', () => {
  it.each([[false, false], [true, true]])('know each other only with the fix (OB-280: %s)', (fix, know) => {
    const { b, other } = siblings({ 'OB-280': fix });
    expect(b.amIYourSibling(other.sprite)).toBe(know);
    expect(b.areWeIncestuous(other.sprite)).toBe(know);
    (other.petzinfo.saved as any).ancestry.parent0 = { guid: guid(8) };
    expect(b.areWeIncestuous(other.sprite)).toBe(false);
    // two that nobody knows the parents of
    for (const x of [b, other]) (x.petzinfo.saved as any).ancestry = { parent0: { guid: guid(0) }, parent1: null };
    expect(b.amIYourSibling(other.sprite)).toBe(false);
  });
  it.each([[false, 2], [true, 1]])('do not fall in love for being destined to (OB-280: %s)', (fix, bond) => {
    const { w, b, other } = siblings({ 'OB-280': fix });
    w.run.shl.conceptions = 9;
    really(b, 'modifyCourtshipStage')(other.sprite, 1);
    expect(b.getAffinity(other.sprite)[1][0]).toBe(bond);
  });
});

it.each([[false, 'other'], [true, 'Toy1']])('a pet looks back at what it was doing (OB-26: %s)', (fix, at) => {
  const w = world('ours', 5, { 'OB-26': fix }), { b } = w;
  Object.assign(b, { glancesAt: w.other.sprite, lookedAt: w.toys[1] });
  b.setHeadTracking(1, w.other.sprite, 0, 2500, 0);
  b.stopAnySocialDiversion();
  expect(b.eyesOn.id).toBe(at);
  expect(b.glancesAt).toBe(null);
});

it('a pet that is leapt on wrestles, unless it has a baby to look after', () => {
  const { b, other, log } = world('ours', 8);
  b.babyId = -1;
  b.eventHandler('EventPet', new EventToken(Event.leaptOn, null, other.sprite));
  expect(log.filter(([what]) => what === 'addGoal')).toEqual([['addGoal', ['goal', Goal.WrestlePet, 100, 0, 'other', 0, 0, -1]]]);
  b.babyId = 4;
  b.eventHandler('EventPet', new EventToken(Event.wrestledWith, null, other.sprite));
  expect(log.filter(([what]) => what === 'addGoal')).toHaveLength(1);
});

it('a wrestler leaves off when the other is no longer at it', () => {
  const w = world('ours', 11), { b, other } = w;
  Object.assign(b, { about: other.sprite, happened: 1, wrestling: 1 });
  other.sm.cur = State.wrestlee;
  w.states[State.wrestler](b, true, false);
  expect(b.wrestling).toBe(1);
  other.sm.cur = State.locomote;
  w.states[State.wrestler](b, false, false);
  expect(b.wrestling).toBe(0);
  expect(w.log).toContainEqual(['setPlanStepStatus', Status.succeeded]);
});
