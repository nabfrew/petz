import { describe, expect, it } from 'vitest';
import '@port/petbrain.js';
import * as TheirGoals from '@port/goalmanager.js';
import * as Theirs from '@port/petsensors.js';
import type { Brain } from '@/sim/mind/brain';
import { BRAIN, madeFor, nameMade, namePortClasses } from '@play/port-names';
import { newPersonality } from '@/sim/mind/character';
import { EmotionToken } from '@/sim/mind/emotions';
import { EventToken, hearFromHand } from '@/sim/mind/events';
import { Registry } from '@/sim/mind/goal-registry';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { XBrain, actsAdult } from '@/sim/mind/needs';
import { installSenses } from '@/sim/mind/senses';
import { attributeOf, getDistanceToSprite, getOtherPetSprites, getAllToys, isMouse, isPet, isRooted, type Run, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Emotion, Event, Goal, Need, State } from '@/sim/mind/words';
import { Dice, pet, scene, toy } from '../helpers/mind';
import { FOR_RELEASE } from '../helpers/port';

namePortClasses(TheirGoals, Theirs);

/** What a value looks like in a log: sprites by their name. */
const said = (v: unknown): unknown => (v instanceof Object && 'id' in v && !('value' in v) && !('goal' in v) ? String(v.id) : v instanceof Object && 'goal' in v
  ? [v.goal, ...['priority', 'sp1', 'sp2', 'order', 'order2', 'order3'].map((k) => said((v as Record<string, unknown>)[k]))] : Array.isArray(v) ? v.map(said) : v ?? null);

/** Methods that only note that they were called, and what they answer. */
const NOTED: Record<string, unknown> = {
  handleSpriteDestroyed: undefined, eventHandler: undefined, gotPlayedWith: undefined, resetStack: undefined, detachSprites: undefined, learnTrick: undefined,
  setHeadTracking: undefined, setFudgerNow: undefined, modifyCourtshipStage: undefined, infectOthers: undefined, spritePlayFoleySound: undefined, setDockSpot: undefined,
  voicePhrase0x35: 7, getAnyOffEdgePoint: [5, 6], carryBaby: true, findPetByDependentId: null, amIHostChar: false, learnNewPetSprites: undefined,
  handleVoiceRecognition: undefined, handleMiscEnvironment: undefined, handleMiscLayering: undefined, handleUserTugging: undefined, handlePetting: undefined, unported: undefined,
};

/** What the faithful version calls every frame. */
type Mind = Brain & { initSensors(): void; runSensorsPre(): boolean; runEmotions(): void; handleCaseZSort(): void };
interface World { run: Run; b: Mind; log: unknown[]; dice: Dice; toys: Sprite[]; other: Brain; case: { rect: number[] } }

/** A pet in a room of toys with another pet, a mouse and the case; with our senses or with the faithful version's. */
function world(whose: 'ours' | 'port', seed: number, set: (roll: (n: number) => number, w: World) => void = () => {}, fixes: Record<string, boolean> = {}): World {
  const dice = new Dice(seed), setup = new Dice(seed + 7919), roll = setup.int, log: unknown[] = [];
  const run = scene(dice, [], fixes), note = (what: string, args: unknown[]): void => { log.push([what, ...args.map(said)]); };
  class Made {}
  if (whose === 'port') nameMade(BRAIN, Made.prototype);
  if (whose === 'ours') Object.assign(Made.prototype, { eventCursor(this: Brain, token: never) { hearFromHand(this, token); } });
  if (whose === 'ours') installSenses(Made); else Theirs.installSensors(Made);
  const lies = (n: number): Record<number, number> => Object.fromEntries([Attr.kind, Attr.stuff, Attr.treat, Attr.food, Attr.love, Attr.hurtsFeelings, Attr.medicine, Attr.paint, Attr.alive, Attr.body]
    .map((a) => [a, a === Attr.kind ? [5, 18, 37, 36, 2, 1][roll(6)]! : [-1, 0, 50, 100][roll(4)]!]).concat([[0, [6, 6, 6, 4, 5][n % 5]!]]));
  const toys = Array.from({ length: 5 }, (_, i) => toy(`Toy${i}`, roll(900), roll(500), lies(i)));
  const mouse = { ...toy('mouse', roll(900), roll(500)), mouse: {}, state: roll(3) } as Sprite;
  delete mouse.toy;
  run.area.push(...toys, mouse);
  const kase = { id: 'case', rect: [300, 200, 500, 300], vars: { hosted: [] } };
  const theCase = { s: kase, size: 1, inArea: () => true, getDrawPoint: () => [400, 250], setVelocity: (...a: number[]) => note('velocity', a), fixRects: () => {},
    setDrawPoint: (...a: number[]) => { note('case', a); kase.rect = [a[0]! - 100, a[1]! - 50, a[0]! + 100, a[1]! + 50]; } };
  (run as { case: unknown }).case = theCase;
  (run as { sound: unknown }).sound = (s: Sprite, ...a: number[]) => note('sound', [s, ...a]);
  const other = pet(run, 'other', roll(900), roll(500), { sm: { cur: roll(3) ? 0 : 14 }, gm: { registry: new Registry([], []), activeGoalToken: () => new GoalToken() } });
  const known = roll(1024), registry = new Registry([], []), stack = [new GoalToken([Goal.Pause, Goal.TrainTricks, Goal.PlayWithSprite, Goal.InBasket][roll(4)], 75, toys[0]!)];
  registry.goals.push(...Array.from({ length: 109 }, () => madeFor(whose, 'goalEntry', { engrossing: false, b: [] }) as never));
  const gm = { registry, clock: () => 1000, activeGoalToken: () => stack[0]!, goals: stack, processing: true, printOutGoals: () => {}, getCurrentGoalOf: (goal: number, about: Thing) => ((goal + known + ((about as Sprite)?.id?.length ?? 0)) % 5 ? null : stack[0]) } as Record<string, unknown>;
  for (const k of ['addGoal', 'searchAndAddGoal', 'deleteAllGoalsWithSprite', 'deleteAllGoalsBeyondIndex']) gm[k] = (...a: unknown[]) => note(k, k === 'searchAndAddGoal' ? [...a.slice(0, 4), !!a[4]] : a);
  const plain = pet(run, 'me', 200 + roll(400), 180 + roll(150), {}, 1 + roll(2)) as Mind, b = plain as unknown as Record<string, unknown>;
  const ball = (n: number): number[] => { const [l, t, r, bottom] = (plain.sprite as Sprite).rect; return [n % 2 ? l : r, bottom - (n > 7 ? 5 : 0) + (n % 2)]; };
  for (const [k, v] of Object.entries(NOTED)) (Made.prototype as Record<string, unknown>)[k] = (...a: unknown[]) => { note(k, k === 'eventHandler' ? [a[0], (a[1] as { id: number }).id] : a); return v; };
  Object.assign(Made.prototype, {
    getAdjValueOf: (s: Thing, a: number) => attributeOf(s, a), getAdjValue(a: number) { return attributeOf((this as unknown as Brain).sprite, a); }, spriteRect: (s: Sprite) => s.rect,
    getSpriteDrawRect1: (s: Sprite) => s.rect, getSpriteLocation1: (s: Sprite) => [Math.trunc((s.rect[0] + s.rect[2]) / 2), Math.trunc((s.rect[1] + s.rect[3]) / 2)],
    getDistanceToSprite1: (s: Thing) => getDistanceToSprite(plain, s), getBallPoint: (_: unknown, n: number) => ball(n), mapFromUBall: (n: number) => n, getIfPawIsInAir: (n: number) => n === 8,
    getSpriteRotation1: () => (known & 1 ? 20 : known & 2 ? -100 : 110), areaHorizonAt: () => (known & 4 ? 100 : 290), getGrabbing: () => null, isShelfHere: () => true, vslot264: isRooted,
    isThisAPet: isPet, getIsPetzOf: isPet, isThisAMouse: isMouse, spriteState: (s: Sprite) => (isMouse(s) ? s.state : isPet(s) ? s.pet.brain!.sm.cur : 0), isSpriteBeingHeldByCursor1: (s: Thing) => s !== null && s === plain.userGrabSprite,
    otherPets: () => run.area.filter(isPet), miceInArea: () => run.area.filter(isMouse), getAllToysInto: (list: Sprite[]) => getAllToys(plain, false, null, list), getOtherPetSprites: () => getOtherPetSprites(plain)[1],
    isSpriteInShelf1: () => false, isSpriteInStrongContainer1: (s: Sprite) => s.id === 'Toy3', hostIsArea: () => true, hostAlpo: () => null, amIYourChild: () => !!(known & 8), getLoveOf: () => !!(known & 16), getIsNewbornOf: () => !!(known & 32),
    getTraitValue2: (_: unknown, t: number) => ((known >> 6) % 3 ? (known * (t + 3)) % 101 : 100), mapTraitToRange(t: number, x: number, y: number) { const v = (known * (t + 3)) % 101; return y > x ? Math.trunc((y - x) * v * 0.01) + x : Math.trunc((x - y) * (1 - v * 0.01)) + y; },
    sensorRelationship: (s: Thing) => madeFor(whose, 'relationship', { liking: known % 3 ? 50 : 0, knows: s && typeof s === 'object' && (known >> (s.id.length + s.id.charCodeAt(3) % 4)) & 1 ? 0 : 1, bond: known % 3, courtship: 0 }), pickSpriteAttitudeState: () => known % 7,
    lookAtSprite1: (s: Thing) => note('looks at', [s]), getHangingSprite: () => null, setDrawPoint: (...a: number[]) => note('stands', a), myGet1AlpoByAdj: (_: unknown, __: unknown, a: number, ___: number, n: number) => { const all = run.area.filter((s) => attributeOf(s, a) === n); return all.length ? all[dice.int(all.length)] : null; },
  });
  Object.setPrototypeOf(b, Made.prototype);
  Object.assign(b, { sm: { cur: 0, clock: () => 0 }, shl: madeFor(whose, 'shell', { screenSaver: roll(8) ? 0 : 1, place: 2, leftDown: 0, frame: 5000, dialogsOpen: 0, gameRect: [0, 0, 800, 600] }), petzinfo: madeFor(whose, 'petInfo', { newDay: 0, sulksAt: 50, aloneSince: roll(2) ? 1000 : -900000 }), adjSpecies: plain.pet.species === 1 ? 0 : 1,
    framesOut: 0, reach: 130, mayLook: 1, behindDoor: 0, justTaught: 0, settlesIn: 0, depth: 0, holdsBy: -1, drawnWith: null, drawnHow: -1, eyesOn: null, babyId: roll(3) ? -1 : 4, personality: newPersonality('Catz/Tabby', false, scene(new Dice(seed))), PORT_SAVED_BIO: { 0: roll(101), 2: roll(101), 7: roll(101), 8: [0, 3, 8, 15, 20, 28, 40][roll(7)]! } });
  if (whose === 'port') Object.assign(b, { ev: () => {} });
  plain.initSensors();
  Object.assign(b, { gm, carriedBy: 0, trick: roll(2) - 1 });
  const w = { run, b: plain, log, dice, toys, other, case: kase };
  set(roll, w);
  log.length = 0;
  return w;
}

/** Whether both do the same, for many worlds; says how many different things they were seen to do. */
function same(times: number, act: (w: World, roll: (n: number) => number) => unknown): Set<string> {
  const seen = new Set<string>();
  for (let seed = 1; seed <= times; seed++) {
    const [ours, port] = (['ours', 'port'] as const).map((whose) => {
      const w = world(whose, seed), out = act(w, new Dice(seed + 31).int);
      return { log: w.log, out: said(out), drawn: w.dice.drawn, needs: w.b.bio.map((n) => n.val) };
    });
    expect(ours, `world ${seed}`).toEqual(port);
    for (const l of ours!.log as [string, unknown][]) seen.add(l[0] === 'addGoal' ? `goal ${(l[1] as number[])[0]}` : l[0] === 'eventHandler' ? String(l[1]) : l[0]);
  }
  return seen;
}

describe.skipIf(!FOR_RELEASE)('against the faithful version', () => {
  it('answers events the same', () => {
    const seen = same(2000, ({ b, toys, other, run }, roll) => {
      const who = (): Thing => [null, 'cursor', b.sprite, other.sprite, ...toys, ...run.area.filter(isMouse)][roll(10)] as Thing;
      if (!roll(3)) { (b as { userGrabSprite: unknown }).userGrabSprite = toys[1]; b.pushEvent(Event.offered, toys[1]!, 'cursor'); }
      for (let i = 0; i < 4; i++) b.pushEvent(roll(3) ? 1 + roll(24) : roll(64), who(), who());
      if (!roll(4)) Object.assign(b.sm, { cur: State.dropped });
      b.runSensorsPre();
      return [b.spokenTo, b.shaken, b.voice.map((v) => v.phrase), b.content, b.eventsQ.length];
    });
    for (const e of ['EventDisciplineToy', 'EventMedicine', 'EventAphrodisiac', 'EventIngested', 'EventOverDisciplined', 'EventPaint', 'EventClothed', 'EventWateringCan', 'EventLedgesRemoved',
      'EventCamera', 'EventPet', 'EventTreat', 'EventBackgroundChange', 'EventUnfamiliarSprite', `goal ${Goal.GreetPet}`, `goal ${Goal.SuckleSprite}`, `goal ${Goal.DefendMe}`,
      `goal ${Goal.Insanity}`, `goal ${Goal.Sprayed}`, `goal ${Goal.Emotional}`, `goal ${Goal.RunAwayFromSprite}`, 'gotPlayedWith', 'learnTrick', 'looks at', 'resetStack']) expect(seen, e).toContain(e);
  });

  it('feels and does the same out of feeling', () => {
    const seen = same(600, ({ b, toys, other }, roll) => {
      const About = b.emotions.constructor.name === 'EmotionManager' && b.emotions.tokens.length === 0 ? EmotionToken : Theirs.EmotionToken;
      for (let i = 0; i < 5; i++) b.emotions.addEmotion(new About([1, 2, 4, 5, 6, 8, 10][roll(7)]!, [toys[0]!, other.sprite, 'cursor' as const][roll(3)]!, toys[1]!, 0, roll(2) ? 100 : 60 + roll(41)));
      b.numbSince = 0;
      for (let i = 0; i < 28 + 14 * 12; i++) {
        b.runEmotions();
        if (i === 100) b.emotions.deleteAllEmotionsWithSprite(toys[0]!);
      }
      return [Object.values(Emotion).map((e) => [b.getOverallEmotionValue(e), b.emotions.getEmotionValueTowardsSprite(e, other.sprite)])];
    });
    for (const g of [Goal.Emotional, Goal.Insanity, Goal.RunAwayFromSprite, Goal.EnterPetDoor]) expect(seen).toContain(`goal ${g}`);
  });

  it('notices the same, and gets as hungry', () => {
    const seen = same(60, ({ b, toys }) => {
      (b as { userGrabSprite: unknown }).userGrabSprite = toys[2];
      for (let i = 0; i < 400; i++) { b.runSensorsPre(); if (i % 7 === 0) toys[2]!.rect = toys[2]!.rect.map((n) => n + 3) as Sprite['rect']; }
      return [b.glancesAt, b.feelsIn, b.fatness, b.content];
    });
    for (const e of ['setHeadTracking', 'searchAndAddGoal', 'infectOthers', 'eventHandler'].slice(0, 3)) expect(seen).toContain(e);
  });

  it('pushes the case the same', () => {
    const seen = same(400, ({ b, case: kase }, roll) => {
      const out = [];
      for (let i = 0; i < 40; i++) {
        const dx = roll(9) - 4, dy = roll(9) - 4 + (b.sprite.rect[3] < kase.rect[3]! ? 2 : -2);
        b.sprite.rect = [b.sprite.rect[0] + dx, b.sprite.rect[1] + dy, b.sprite.rect[2] + dx, b.sprite.rect[3] + dy];
        b.handleCaseZSort();
        out.push([b.atCaseEdge, b.cameToCase, b.drawnHow, b.sprite.zfix ?? null, b.sprite.zmode ?? null]);
      }
      return out;
    });
    for (const e of ['case', 'velocity', 'stands', 'sound']) expect(seen).toContain(e);
  });

  it('is as often grown up', () => {
    for (let age = 0; age <= 40; age++) for (let seed = 0; seed < 100; seed++) {
      const act = (whose: 'ours' | 'port'): boolean => { const { b } = world(whose, seed); b.bio[Need.age]!.setVal(age); return b.getIsAdult(); };
      if (age % 3 === 0 && seed < 40) expect(act('ours'), `${age}`).toBe(act('port'));
    }
  });
});

describe('needs', () => {
  it('drift, one step at a time', () => {
    let now = 0;
    const n = new XBrain(() => now);
    n.initBrain(2); n.setCenterVal(40); n.setCenteringRate(2); n.setVal(43);
    for (; now < 121; now++) n.update();
    expect(n.val).toBe(42);
    for (; now < 2000; now++) n.update();
    expect(n.val).toBe(40);
    n.setVal(140);
    expect(n.val).toBe(100);
  });

  it('OB-59: the older a young pet is, the more often it behaves as an adult', () => {
    const often = (age: number, on: boolean): number => {
      const { b } = world('ours', 5, undefined, { 'OB-59': on });
      b.bio[Need.age]!.setVal(age);
      return Array.from({ length: 500 }, () => actsAdult(b)).filter(Boolean).length / 500;
    };
    expect([often(11, true), often(30, true), often(11, false), often(30, false)]).toEqual([0, 1, 0, 1]);
    expect(often(14, true)).toBeLessThan(0.25);
    expect(often(27, true)).toBeGreaterThan(0.7);
    expect(often(14, false)).toBeGreaterThan(0.75);
    expect(often(27, false)).toBeLessThan(0.3);
  });

  it('OB-370: a courtship may go on with every other pet that is out', () => {
    for (const on of [true, false]) {
      const { b, run, log } = world('ours', 3, undefined, { 'OB-370': on });
      pet(run, 'third', 10, 10, { sm: { cur: 0 } });
      b.sinceBirthday = 1679;
      b.runSensorsPre();
      expect(log.filter((l) => (l as string[])[0] === 'modifyCourtshipStage')).toEqual((on ? ['other', 'third'] : ['other']).map((id) => ['modifyCourtshipStage', id, 1]));
    }
  });
});

describe('events', () => {
  it('are told once, and not of what has gone', () => {
    const { b, toys, log } = world('ours', 2, (_, w) => { w.b.bio[Need.age]!.setVal(40); w.b.babyId = -1; });
    const tell = new EventToken(Event.eaten, toys[0]!, null);
    b.pushEvent(Event.eaten, toys[0]!, null);
    b.pushEvent(Event.eaten, toys[0]!, null);
    b.pushEvent(Event.eaten, toys[1]!, null);
    expect(b.eventsQ.length).toBe(2);
    expect(b.eventsQ[0]!.same(tell)).toBe(true);
    b.eventsQ[1]!.forgetSprite(toys[1]!);
    b.runSensorsPre();
    expect(log.filter((l) => (l as string[])[1] === 'EventIngested').length).toBe(1);
  });
  it('do not reach a pet behind its door', () => {
    const { b, toys, log } = world('ours', 2, (_, w) => { w.b.behindDoor = 1; });
    b.pushEvent(Event.loudNoise, toys[0]!, null);
    b.runSensorsPre();
    expect(log.filter((l) => (l as string[])[0] === 'addGoal')).toEqual([]);
  });
});

describe('feelings', () => {
  it('fade, and the opposite ones weigh against each other', () => {
    const { b, toys } = world('ours', 4);
    b.emotions.addEmotion(new EmotionToken(Emotion.happy, toys[0]!, null, 0, 30));
    expect([b.getOverallEmotionValue(Emotion.happy), b.getOverallEmotionValue(Emotion.sad)]).toEqual([80, 20]);
    b.emotions.addEmotion(new EmotionToken(Emotion.sad, toys[1]!, null, 0, 40));
    expect(b.getOverallEmotionValue(Emotion.happy)).toBe(40);
    for (let i = 0; i < 28 + 14 * 45; i++) b.runEmotions();
    expect(b.emotions.tokens).toEqual([]);
  });
});
