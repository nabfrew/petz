import { describe, expect, it } from 'vitest';
import { GOAL_FILTERS as THEIRS, getOtherSuitablePet as theirOtherPet, installFilters as installTheirs } from '@port/goalfilters.js';
import * as SS from '@port/spritesearch.js';
import { GOAL_FILTERS, installFilters } from '@/sim/mind/goal-filters';
import { DataValue } from '@/sim/mind/genes';
import type { Brain } from '@/sim/mind/brain';
import { BRAIN, asPort, madeFor, nameMade, portName } from '@play/port-names';
import type { Run, Sprite, Thing } from '@/sim/mind/sprites';
import { Attr, Event, Goal, Occasion, Priority } from '@/sim/mind/words';
import { Dice, pet, scene, sprite, toy } from '../helpers/mind';
import { FOR_RELEASE } from '../helpers/port';

/** What a pet thinks and knows, for a brain whose own filters are being tested. */
interface Mind {
  bio: number[]; traits: number[]; liking: Map<unknown, number>; bond: Map<unknown, [number, number]>; mood: number; theirAge: number;
  involved: boolean; doing: number; recently: boolean; age: 'newborn' | 'infant' | 'young' | 'adult'; mother: boolean; regions: number[]; seen: boolean;
}
const calm = (): Mind => ({
  bio: [60, 60, 50, 0, 0, 0, 50, 0, 100], traits: Array.from({ length: 22 }, () => 50), liking: new Map(), bond: new Map(), mood: 0, theirAge: 100,
  involved: false, doing: -1, recently: false, age: 'adult', mother: false, regions: [], seen: true,
});

/** The methods of the faithful version's other modules, answering from a Mind. */
function brainClass(install: (cls: { prototype: object }) => void, mind: Mind, run: Run, log: unknown[]): new () => object {
  class B {
    declare pet: { s: Sprite; run: Run };
    declare sprite: Sprite;
    declare adjSpecies: number;
    declare babyId: number;
    getAllToys(where: Thing, everywhere = false, loose = false) { return SS.getAllToys(this, everywhere, where, null, loose); }
    getAdjValue(n: number) { return SS.getAdj(this.sprite, n); }
    getAdjValueOf(sp: Thing, n: number) { return typeof sp === 'object' && sp ? SS.getAdj(sp, n) : sp === 'cursor' && n === 0 ? 4 : n === 21 ? 50 : n === 22 ? 0 : -1; }
    getPetBiorhythm2(n: number) { return mind.bio[n]; }
    getPetBiorhythm2Of(sp: Thing, n: number) { return sp === this.sprite ? mind.bio[n] : SS.isPet(sp) ? (n === 8 ? mind.theirAge : 50) : 50; }
    getTraitValue2(sp: Thing, t: number) { return sp === this.sprite ? mind.traits[t] : 100 - mind.traits[t]!; }
    mapTraitToRange(t: number, a: number, b: number) { return Math.min(a, b) + Math.trunc((mind.traits[t]! / 100) * Math.abs(a - b)); }
    genomeBehaviorAttitude(t: number) { return new DataValue(mind.traits[t]!, 5); }
    getSpriteAttitude() { return new DataValue(mind.traits[5]!, 5); }
    spriteAttitudeValue(sp: Thing) { return mind.liking.get(sp) ?? 60; }
    getFavoriteSprite() { return run.area.find((s) => s && 'toy' in s) ?? null; }
    getSpriteRelationship(sp: Thing) { const [bond, courtship] = mind.bond.get(sp) ?? [1, 0]; return asPort('relationship', { liking: mind.liking.get(sp) ?? 60, knows: 1, bond, courtship }); }
    getSpriteRelationshipOf(sp: Thing) { return this.getSpriteRelationship(sp); }
    emotionOf() { return mind.mood; }
    meetFoodFinickinessRequirement(sp: Sprite) { return sp.id.length % 2 === 0; }
    doIKnowOfSprite(sp: Thing) { return mind.seen || (sp as Sprite).id !== 'toy1'; }
    getIsNewborn() { return mind.age === 'newborn'; }
    getIsInfant() { return mind.age === 'infant'; }
    getIsAdult() { return mind.age === 'adult'; }
    getIsNewbornOf(sp: Thing) { return sp !== null; }
    getIsCatz() { return this.adjSpecies === 0; }
    getIsDogz() { return this.adjSpecies === 1; }
    getIsCatzOf(sp: Thing) { return SS.isPet(sp) && !!(sp as Sprite).pet!.isCatz; }
    getIsDogzOf(sp: Thing) { return SS.isPet(sp) && !!(sp as Sprite).pet!.isDogz; }
    getIsPetzOf(sp: Thing) { return SS.isPet(sp); }
    getIsMiceOf(sp: Thing) { return SS.isMouse(sp); }
    getIsToyzOf(sp: Thing) { return SS.isToy(sp); }
    amIAnAdultToYouOf() { return mind.traits[8]! > 85; }
    amIHostChar() { return false; }
    alreadyInvolvedWith() { return mind.involved; }
    activeGoalIdOf() { return mind.doing; }
    findPetByDependentId() { return run.area.find((s) => s && SS.isPet(s) && s !== this.sprite) ?? null; }
    getAdjRegion(n: number) { return mind.regions.includes(n) ? [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]] : []; }
    areaCollectHosts(m: unknown, flags: number) { const l: Sprite[] = []; SS.getHostList(SS.areaHost(run), l, m, flags, run); return l; }
    getOtherSuitablePet() { return theirOtherPet(this); }
    myGet1AlpoByAdj(everywhere: boolean, where: Thing, ...terms: number[]) { return SS.myGet1AlpoByAdj(this, everywhere, where, ...terms); }
    getSpriteSpeed1(sp: Thing) { return SS.getSpeed(run, sp); }
    getGrabbingOf(sp: Thing) { return typeof sp === 'object' && sp ? sp.vars?.holder ?? null : null; }
    getSpriteHoldingSprite1(sp: Thing) { return SS.getSpriteHoldingSprite(this, sp); }
    getWhatThisSpriteIsHolding1(sp: Thing) { return SS.getWhatThisSpriteIsHolding(this, sp); }
    isSpriteInStrongContainer1(sp: Thing) { return SS.isSpriteInStrongContainer(this, sp); }
    isSpriteInContainer1(sp: Thing) { return SS.isSpriteInContainer(this, sp); }
    isBasketLikeOf(sp: Thing) { return SS.isBasketLike(sp); }
    isSpriteBeingHeldByCursor1(sp: Thing) { return sp !== null && (sp === 'cursor' || this.getGrabbingOf(sp) === 'cursor'); }
    isSpriteAboveHorizon1() { return mind.traits[1]! > 30; }
    isShelfHere() { return SS.isShelfHere(this); }
    isShelfMinimized() { return SS.isShelfMinimized(this); }
    getDrawPointOf() { return [33, 44]; }
    getDrawRect() { return this.sprite.rect; }
    shl2b0() { return run.playpen[1]; }
    getNameOf(sp: Thing) { return typeof sp === 'object' && sp ? (sp.vars as { name?: string } | undefined)?.name ?? '' : ''; }
    getActiveOf() { return true; }
    getHoleToDigUp() { return run.area.find((s) => s && SS.getAdj(s, 2) === 16) ?? null; }
    getCloseToy() { return run.area.find((s) => s && 'toy' in s) ?? null; }
    findTugToy() { return run.area.find((s) => s && SS.getAdj(s, 2) === 35) ?? null; }
    [install === installTheirs ? portName(BRAIN, 'setDockSpot') : 'setDockSpot'](...p: number[]) { log.push(['point', ...p]); }
    lookAtSprite1(sp: Thing) { log.push(['look', sp]); }
    mapAndPlayPetSound(n: number) { log.push(['sound', n]); }
    pushCatLayeredAction(...a: number[]) { log.push(['action', ...a]); }
  }
  if (install === installTheirs) nameMade(BRAIN, B.prototype);
  const { getSpriteRelationship } = B.prototype;
  install(B);
  Object.assign(B.prototype, { getSpriteRelationship });          // (the faithful version's install puts a stand-in there, which its personality.js replaces)
  return B;
}

function makePet(run: Run, mind: Mind, install: (cls: { prototype: object }) => void, more: object, species: number, log: unknown[], name = 'me'): Brain {
  const plain = pet(run, name, 100, 340, {}, species);
  const b = new (brainClass(install, mind, run, log))() as Record<string, unknown>;
  Object.assign(b, plain, {
    adjSpecies: species === 1 ? 0 : 1, babyId: mind.mother ? 7 : -1, reach: 90, framesOut: 500, hairballs: 1, mayLook: 1, partner: null, toys: [], petzinfo: {},
    dockSpot: { id: 'point', rect: [0, 0, 0, 0] }, shl: madeFor(install === installTheirs ? 'port' : 'ours', 'shell', { place: 2, screenSaver: 0, dialogsOpen: 0 }), vm: { env: { shl30: 1 } },
    gm: {
      didGoalRecently: () => mind.recently, activeGoalToken: () => ({ goal: -1, sp1: null, sp2: null }), getCurrentGoalOf: () => null,
      registry: { goalCount: () => 109, goal: (index: number) => ({ index }) },
    },
  }, more);
  (plain.pet as unknown as { brain: unknown }).brain = b;
  return b as unknown as Brain;
}

const KINDS = [1, 2, 4, 5, 7, 11, 16, 18, 21, 23, 27, 29, 33, 34, 35, 36, 40, 3];

/** What some goals wait for, which would rarely come together by chance: an event, a kind of thing that is meant, who is behind it. */
const WAITS_FOR: Partial<Record<number, { event?: number; kind?: number; sp2?: 'cursor' | 'them'; doing?: number; bond?: [number, number] }>> = {
  [Goal.DefendToy]: { event: Event.toyThreatened, kind: 1, sp2: 'them' }, [Goal.JumpThroughHoop]: { event: Event.offered, kind: 40, sp2: 'cursor' },
  [Goal.SinkDrink]: { event: Event.propOn, kind: 99 }, [Goal.StealToy]: { event: Event.stealing, sp2: 'them', doing: Goal.TugOnSprite }, [Goal.SuckleSprite]: { event: Event.offered, kind: 18, sp2: 'cursor' },
  [Goal.TugOnSprite]: { event: Event.offered, kind: 35, sp2: 'cursor' }, [Goal.SpraySprite]: { event: Event.noticed, kind: 27, sp2: 'them' },
  [Goal.GreetPet]: { event: Event.chaseMe, sp2: 'them' }, [Goal.TossSpriteWithPet]: { event: Event.noticed, sp2: 'them' }, [Goal.LureMouse]: { event: Event.noticed, kind: 1 },
  [Goal.ShowOff]: { event: Event.noticed, sp2: 'them', bond: [2, 2] }, [Goal.RunAwayFromSprite]: { event: Event.sprayed, kind: 36 },
  [Goal.InBasket]: { event: Event.noticed, kind: 2 }, [Goal.PropUsed]: { event: Event.propOn, kind: 1 }, [Goal.WatchObject]: { event: Event.noticed, kind: 1 },
};

/** One made-up situation, the same for the same seed. In half of them everything is as the goal would like it. */
function situation(seed: number, install: (cls: { prototype: object }) => void, goal: number, fixes = {}) {
  const make = new Dice(seed * 7919 + 13), any = <T>(...of: T[]): T => of[make.int(of.length)]!, upTo = (n: number) => make.int(n + 1);
  const run = scene(new Dice(seed), [], fixes), log: unknown[] = [];
  Object.assign(run, { playpen: [0, any(0, 0, 150), 640, 480], user: { climbable: make.int(2) === 1, lairs: () => [] } });
  run.vars.cursorWiggles = any(0, 9000);
  const mind = calm();
  const extreme = () => any(0, 5, 20, 45, 60, 80, 99, 100, upTo(100));
  mind.bio = Array.from({ length: 9 }, extreme);
  mind.traits = Array.from({ length: 22 }, extreme);
  for (const [i, usual] of [[0, 60], [1, 60], [3, 0]] as const) if (make.int(3)) mind.bio[i] = usual;
  if (make.int(2)) mind.traits[9] = 10;
  mind.mood = any(0, 0, 0, 0, 80); mind.involved = make.int(8) === 0; mind.recently = make.int(3) === 0;
  mind.age = any<Mind['age']>('adult', 'adult', 'adult', 'young', 'infant', 'newborn'); mind.mother = make.int(6) === 0; mind.seen = make.int(3) > 0;
  mind.regions = [0, 4, 5, 6, 7, 8, 9, 10].filter(() => make.int(2));
  mind.theirAge = any(20, 60);
  const wanted = make.int(2) ? WAITS_FOR[goal] ?? { event: Event.noticed, sp2: 'them' as const } : null;
  if (wanted) Object.assign(mind, { ...calm(), traits: mind.traits, regions: mind.regions, theirAge: mind.theirAge });
  const me = makePet(run, mind, install, {
    framesOut: any(100, 500, 2000), mayLook: any(0, 1), petzinfo: madeFor(install === installTheirs ? 'port' : 'ours', 'petInfo', { litterGenes: any(0, 0, 1) }),
  }, 1 + make.int(2), log);
  const them = pet(run, 'them', 300, 340, { getIsDependent: () => seed % 5 === 0 }, 1 + make.int(2)).pet.s;
  Object.assign(them.pet!, { isCatz: them.pet!.species === 1, isDogz: them.pet!.species !== 1 });
  Object.assign(me.pet, { isCatz: me.adjSpecies === 0, isDogz: me.adjSpecies === 1 });
  const toys = Array.from({ length: make.int(7) }, (_, i) => {
    const adj: Record<number, number> = { 0: any(6, 6, 6, 6, 4, 5), 2: any(...KINDS), 7: any(-1, 3, 6, 7, 14) };
    for (const a of [8, 11, 12, 15, 16, 17, 18, 19, 23, 24, 25, 26, 27, 28, 29, 30, 31, 34, 35, 36]) adj[a] = any(-1, 0, 30, 60, 100);
    const t = toy(`toy${'x'.repeat(make.int(2))}${i}`, 50 * i, 300, adj, { rooted: make.int(6) === 0, basket: make.int(4) === 0, speed: any(0, 0, 9), holder: any<Thing>(null, null, 'cursor'), grabbable: make.int(5) > 0 });
    if (make.int(5) === 0) (t.vars as { name?: string }).name = 'Sink';
    if (wanted?.kind && i === 0) {
      Object.assign(t.vars!.adj!, { 0: 6, 2: wanted.kind, 7: 7, 8: 30 });
      Object.assign(t.vars!, { rooted: false, holder: 'cursor', grabbable: true, basket: wanted.kind === 2, name: wanted.kind === 99 ? 'Sink' : undefined });
    }
    run.area.push(t);
    return t;
  });
  if (make.int(2)) {
    const kase = sprite('case', 600, 400, { vars: { hosted: toys.length > 3 ? [toy('inside', 600, 400, { 1: 1, 2: any(...KINDS), 8: 30 }), toy('inside too', 600, 400, { 2: 1, 8: 100 })] : [], eopen: 3 } });
    Object.assign(run, { case: { s: kase, size: any(0, 2, 2), inArea: () => true } });
    if (make.int(2)) run.area.push(kase);
  }
  if (toys.length && make.int(3) === 0) (me as { userGrabSprite: unknown }).userGrabSprite = toys[0];
  if (toys.length > 1 && (make.int(3) === 0 || wanted?.doing)) (them.vars ??= {}).held = toys[1]!;
  for (const s of ['cursor' as const, them, ...toys]) { mind.liking.set(s, any(10, 45, 60, 60, 90)); mind.bond.set(s, [make.int(3), make.int(5)]); }
  const occasion = any(0, 0, 0, 1, 2, 3), isEvent = occasion === Occasion.event;
  if (wanted?.bond) mind.bond.set(them, wanted.bond);
  mind.doing = wanted?.doing ?? any(goal, goal, Goal.ChewOnSprite, Goal.TugOnSprite, -1);
  const event = isEvent && wanted?.event ? wanted.event : isEvent ? any(19, 19, 20, 5, 6, 3, 4, 21, 13, 14, 17, 18, 24, 33, 34, 35, 42, 60, 61, 62) : -1;
  const sp1: Thing = isEvent && wanted ? (wanted.kind ? toys[0] ?? null : null) : isEvent ? any<Thing>(null, 'cursor', toys[0] ?? null, toys[1] ?? null, toys[2] ?? null, null) : null;
  const sp2: Thing = isEvent && wanted ? (wanted.sp2 === 'them' ? them : wanted.sp2 ?? null) : isEvent ? any<Thing>(null, 'cursor', them, them) : null;
  return { me, run, occasion, event, sp1, sp2, log };
}

const plain = (x: unknown): unknown => (typeof x === 'object' && x !== null && 'id' in x ? (x as Sprite).id : typeof x === 'object' && x !== null && !Array.isArray(x) ? 'nobody' : x);

describe.skipIf(!FOR_RELEASE)('against the faithful version', () => {
  const both = (seed: number, goal: number) => [
    [GOAL_FILTERS, (c: { prototype: object }) => installFilters(c)], [THEIRS, installTheirs],
  ].map(([filters, install]) => {
    const s = situation(seed, install as never, goal), f = (filters as typeof GOAL_FILTERS)[goal];
    let answer = f?.(s.me, s.occasion, s.event, s.sp1, s.sp2) ?? null;
    if (answer && answer[0] === 0) answer = null;
    if (answer?.length === 2) answer = [answer[0], answer[1], s.sp1, s.sp2, -1, -1, -1];
    return { answer: answer && answer.map(plain), drawn: (s.run.rng as Dice).drawn, log: s.log.map((l) => (l as unknown[]).map(plain)), toys: s.me.toys.map(plain) };
  });

  it('wishes for the same with the same dice, whatever the situation', async () => {
    const wished = new Map<number, number>();
    for (const goal of Object.keys(THEIRS).map(Number)) {
      await new Promise((r) => setTimeout(r));                // (lets the runner hear that it is still at work)
      for (let seed = 0; seed < 400; seed++) {
        const [ours, theirs] = both(seed, goal);
        expect(ours, `goal ${goal}, situation ${seed}`).toEqual(theirs);
        if (ours!.answer) wished.set(goal, (wished.get(goal) ?? 0) + 1);
      }
    }
    const never = Object.keys(THEIRS).map(Number).filter((g) => !wished.has(g));
    expect(never.map((g) => Object.keys(Goal)[g])).toEqual(['FierceInfant', 'Nesting', 'PutToBed']);
  }, 120_000);
});

describe('what a pet wants', () => {
  /** A calm grown-up dog (or cat) that likes the player and its toys well enough. */
  function calmPet(change: Partial<Mind> = {}, { species = 2, fixes = {} } = {}) {
    const run = scene(new Dice(5), [], fixes), mind = { ...calm(), ...change };
    Object.assign(run, { playpen: [0, 0, 640, 480] });
    const b = makePet(run, mind, installFilters, {}, species, []);
    Object.assign(b.pet, { isCatz: species === 1, isDogz: species !== 1 });
    const ask = (goal: number, event: number, sp1: Thing = null, sp2: Thing = null) => GOAL_FILTERS[goal]!(b, event === -1 ? Occasion.idle : Occasion.event, event, sp1, sp2);
    return { b, run, mind, ask };
  }
  const put = (run: Run, id: string, adj: Record<number, number>, vars = {}): Sprite => {
    const t = toy(id, 200, 340, adj, { grabbable: true, ...vars });
    run.area.push(t);
    return t;
  };
  const needs = (fullness: number): number[] => [60, fullness, 50, 0, 0, 0, 50, 0, 100];

  it('eats out of the hand unless it is full, and out of the bowl when it is hungry', () => {
    const food = { [Attr.food]: 100, [Attr.size]: 30 };
    for (const [fullness, held, priority] of [[5, false, Priority.must], [15, false, Priority.normal], [60, false, null], [60, true, Priority.urgent], [97, true, null]] as const) {
      const { b, run, ask } = calmPet({ bio: needs(fullness) }), meal = put(run, 'meal', food);
      if (held) (b as { userGrabSprite: unknown }).userGrabSprite = meal;
      expect(ask(Goal.Eat, Event.noticed, meal)?.[1] ?? null, `${fullness}, ${held}`).toBe(priority);
    }
  });

  it('has cats climb and hunt, dogs bury and fetch', () => {
    const dog = calmPet({ regions: [0] }), cat = calmPet({ regions: [0] }, { species: 1 });
    for (const { run } of [dog, cat]) { put(run, 'ball', { [Attr.size]: 30 }); Object.assign(run, { user: { climbable: true } }); }
    expect([Goal.ClimbWall, Goal.StalkAttackSprite, Goal.BurySprite].map((g) => [dog.ask(g, -1) !== null, cat.ask(g, -1) !== null])).toEqual([[false, true], [false, true], [true, false]]);
  });

  it('leaves mates, enemies and children to the goals that are for them', () => {
    const meet = (bond: [number, number], theirAge: number) => {
      const { run, ask, mind } = calmPet({ theirAge }), them = pet(run, 'them', 300, 340).pet.s;
      mind.bond.set(them, bond);
      // whether it goes to meet the other is chance too
      return [Goal.IdleWithPet, Goal.AdultAndChildTogether, Goal.ScarePet, Goal.ShowOff].map((g) => Array.from({ length: 40 }, () => ask(g, Event.noticed, null, them)).some((w) => w !== null));
    };
    expect(meet([1, 0], 100)).toEqual([true, false, false, false]);
    expect(meet([0, 0], 100)).toEqual([false, false, true, false]);
    expect(meet([2, 2], 100)).toEqual([false, false, false, true]);
    expect(meet([1, 0], 20)).toEqual([true, true, false, false]);
  });

  it('OB-15: a toy held out by the player is more pressing than one that lies there', () => {
    for (const [on, priority] of [[false, Priority.normal], [true, Priority.urgent]] as const) {
      const { run, ask } = calmPet({}, { fixes: { 'OB-15': on } }), ball = put(run, 'ball', { [Attr.size]: 30 });
      expect(ask(Goal.PlayWithSprite, Event.offered, ball, 'cursor')?.[1]).toBe(priority);
      expect(ask(Goal.PlayWithSprite, Event.offered, ball)?.[1]).toBe(Priority.normal);
      expect(ask(Goal.PlayWithSprite, Event.pickedUp, ball, 'cursor')?.[1]).toBe(Priority.whim);
    }
  });

  it('OB-15: how much a pet likes the player counts when it comes for affection', () => {
    const affection = (liking: number, on: boolean): number => {
      const { mind, ask } = calmPet({}, { fixes: { 'OB-15': on } });
      mind.liking.set('cursor', liking);
      return ask(Goal.AffectionToCursor, -1)![0];
    };
    expect(affection(90, false)).toBe(affection(50, false));
    expect(affection(90, true)).toBeGreaterThan(affection(50, true));
  });

  it('OB-14: a mother finds a bed among the toys that are there, for herself and to put her newborn on', () => {
    for (const on of [false, true]) {
      const { run, ask, b, mind } = calmPet({ mother: true, bio: needs(60) }, { fixes: { 'OB-14': on } }), baby = sprite('baby', 250, 340);
      const wished = (goal: number): unknown => { const w = ask(goal, -1); return w && [w[0], w[2], w[3], w[4]]; };
      b.findPetByDependentId = () => baby as never;
      b.getIsNewbornOf = (p) => p === baby;
      expect([wished(Goal.Nesting), wished(Goal.PutToBed)], 'no bed').toEqual([null, null]);
      put(run, 'stone', { [Attr.type]: 6, [Attr.size]: 80, [Attr.soft]: 0 });
      expect(wished(Goal.Nesting), 'a stone').toBeNull();
      const bed = put(run, 'pillow', { [Attr.type]: 6, [Attr.size]: 80, [Attr.soft]: 90 });
      expect([wished(Goal.Nesting), wished(Goal.PutToBed)]).toEqual(on ? [[80, bed, baby, -1], [100, bed, baby, 1]] : [null, null]);
      b.getIsNewbornOf = () => false;
      mind.bio[0] = 90;
      expect([wished(Goal.Nesting), wished(Goal.PutToBed)], 'wide awake, and the baby grown').toEqual([null, null]);
    }
  });

  it('OB-17: a mother with a baby does not stop to watch things', () => {
    for (const on of [false, true]) {
      const { run, ask, b } = calmPet({ mother: true }, { fixes: { 'OB-17': on } }), kite = put(run, 'kite', { [Attr.pretty]: 90, [Attr.size]: 30 });
      expect(ask(Goal.WatchObject, Event.noticed, kite) !== null).toBe(!on);
      b.babyId = -1;
      expect(ask(Goal.WatchObject, Event.noticed, kite)).not.toBeNull();
    }
  });

  it('compares natures: the nearer the better, half when it does not matter', () => {
    expect(new DataValue(80, 10).overlap(new DataValue(80, 0))).toBe(100);
    expect(new DataValue(80, 0).overlap(new DataValue(70, 19))).toBe(50);
    expect(new DataValue(0, 0).overlap(new DataValue(100, 9))).toBe(0);
    expect(new DataValue().overlap(new DataValue(100, 9))).toBe(50);
    expect([new DataValue(0b100, 0, true).hasState(2), new DataValue(0b100, 0, true).hasState(1)]).toEqual([true, false]);
  });
});
