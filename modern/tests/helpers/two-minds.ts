// Two pets that are the same to the last dice, one with our mind and one with the faithful version's, in a made-up scene each: a test
// puts both in the same state, plan or goal and compares what they do. Everything that goes on in a pet is there; what it
// does to its body and to others is only noted.
import '@port/petbrain.js';
import '@engine/petbrain.js';
import * as TheirBrain from '@port/petbrain.js';
import * as OurBrain from '@engine/petbrain.js';
import * as TheirGoals from '@port/goalmanager.js';
import * as TheirFilters from '@port/goalfilters.js';
import * as TheirLedges from '@port/ledges.js';
import * as TheirSenses from '@port/petsensors.js';
import { PointSprite as TheirPoint } from '@port/locomote.js';
import { isDeepStrictEqual } from 'node:util';
import { expect } from 'vitest';
import { getCurrentTest } from 'vitest/suite';
import { BRAIN, madeFor, namePortClasses, portName } from '@play/port-names';
import { newFidgets } from '@/sim/mind/fidgets';
import { newSwats } from '@/sim/mind/swatting';
import { EmotionManager, EmotionToken } from '@/sim/mind/emotions';
import type { Brain } from '@/sim/mind/brain';
import { GoalToken, NULL, PlanToken, type MaybeNobody } from '@/sim/mind/goal-tokens';
import { PointSprite } from '@/sim/mind/places';
import * as Ours from '@/sim/mind/repertoire';
import type { Run, Sprite, Thing } from '@/sim/mind/sprites';
import { PetFudge } from '@/sim/pet/petfudge';
import { Dice, scene, sprite, toy } from './mind';
import { FOR_RELEASE } from './port';

type Any = Record<string, any>;
namePortClasses(TheirBrain, TheirGoals, TheirFilters, TheirLedges, TheirSenses);
const { GoalToken: TheirGoal, NULL: THEIR_NULL } = TheirGoals;
// (both have our list of feelings, and the faithful version's mind writes in it)
Object.defineProperty(EmotionToken.prototype, portName('emotion', 'felt'), { get(this: EmotionToken) { return this.felt; }, set(this: EmotionToken, v: number) { this.felt = v; } });
export interface World {
  whose: 'ours' | 'port'; run: any; log: unknown[][]; dice: Dice;
  /** The pet, another one, its baby. */
  b: any; other: any; baby: any;
  toys: Sprite[]; mouse: Sprite; nobody: MaybeNobody; states: Any; plans: Any; goals: Any;
  goalToken(goal: number, sp1?: unknown, sp2?: unknown): GoalToken;
}
export type Roll = (n: number) => number;

const moves = (from: number, by: number, n: number): number[] => Array.from({ length: n }, (_, i) => (i % 17 === 5 ? -1 : from + i * by));
/** Each species' and a breed's own movements. */
const MOVES = { uaCat: moves(1, 1, 728), uaDog: moves(2, 1, 728), breed: moves(900, 1, 108), petSound: Array.from({ length: 64 }, (_, i) => [i + 100, i + 200] as [number, number]) };

const NAMES: Record<string, string> = { pt4AE0: 'walk to', pt4B00: 'round the case', pt4AF0: 'dock at' };
/** Works something out for each name once: the same few are asked for in every one of thousands of worlds. */
function remembered<T>(of: (name: string) => T): (name: string) => T {
  const known = new Map<string, T>();
  return (name) => { let v = known.get(name); if (v === undefined) known.set(name, v = of(name)); return v; };
}
/** A value as it can be compared between the two. */
export function said(v: unknown, deep = 0): unknown {
  if (v === NULL || v === THEIR_NULL) return 'nobody';
  if (v === undefined || v === null || v === false) return 0;
  if (v === true) return 1;
  if (typeof v === 'number') return v === 0 ? 0 : v;
  if (typeof v !== 'object') return v;
  if (v instanceof PointSprite || v instanceof TheirPoint) { const p = v as PointSprite; return [NAMES[p.name] ?? p.name, ...p.rect.slice(0, 2)]; }
  if ('goal' in v && 'pt' in v) return deep ? 'a goal' : goalSaid(v as GoalToken);
  if ('id' in v) return v.id;
  if ('forPets' in v) { const l = v as unknown as { rect: number[]; petsOn?: number; interested?: Sprite[] }; return ['a ledge', ...l.rect, l.petsOn ?? 0, l.interested?.map((s) => s.id)]; }
  if ('sprite' in v && 'gm' in v) return ['brain of', (v.sprite as Sprite).id];
  return Array.isArray(v) ? v.map((x) => said(x, deep + 1)) : deep > 2 ? 'object' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, said(x, deep + 1)]));
}
const goalSaid = (g: GoalToken): unknown[] => ['goal', g.goal, g.priority, said(g.p1), said(g.p2), g.order, g.order2, g.order3];
/** By the faithful version's names. (Its f68 is a place that no plan uses, and we have none.) */
const planSaid = (p: PlanToken): unknown => {
  const out: Any = {};
  for (const k of Object.keys(p)) { const name = planField(k); if (name !== null) out[name] = said((p as Any)[k]); }
  out.sp1 = said(p.p1);
  out.sp2 = said(p.p2);
  return out;
};
const planField = remembered((k) => (k.startsWith('_') || k === 'sp1Null' || k === 'sp2Null' || k === 'f68' ? null : portName('plan', k)));

/** Only noted, with what they answer. */
const NOTED: Any = {
  newState: undefined, setPlanStepStatus: undefined, resetStack: undefined, detachSprites: undefined, attachSprite: undefined, ingestSprite: undefined, setUsed: undefined, setSpriteVelocity: undefined, setSpriteDrawPoint: undefined,
  moveSpriteToHere: undefined, moveAlpoToHere: undefined, moveAlpoToHost: undefined, pushEvent: undefined, pushEventTo: undefined, pushEventToAllPetz: undefined, spritePlayFoleySound: undefined, handleRewarded4: undefined,
  mapAndPlayPetSound: undefined, gimmeSpace0: undefined, infectOthers: undefined, areaSetHostCharacterInfo: undefined, setShouldIBeDeleted: undefined, playSoundIndex: undefined, learnTrick: undefined,
  modifyCourtshipStage: undefined, handleCatnipped: undefined, makeVocalSound: undefined, eyeTrackSprite1: undefined, setFatness: undefined, setPurring: undefined, matrixReinforce: undefined, setPetIAmCarrying: undefined,
  // walks and dockings
  locomoteToPoint2: undefined, locomoteToSprite1: undefined, resetDockingVariables0: undefined, bounceToRotation1: undefined, bounceDockToSprite2: undefined, jumpDockToSprite2: undefined, skidDockToSprite2: undefined, blendDockToSprite2: undefined,
  bounceContactDock: undefined, bounceContactDockToSprite2: undefined, carryPetDockToSprite: undefined, snagSprite1: undefined, catStalkSprite1: undefined, pounceOnSprite1: undefined, jumpToSprite1: undefined, blendDockToPoint: undefined,
  pushTransitionToNeutralPos: undefined, waitAndWatchSprite3: undefined, cleanUpAfterTugging: undefined,
};

/** What a brain's class has under a name: nothing, something that takes a value (a setter), or something else. (Always the same.) */
const inClass = new WeakMap<object, (name: string) => 'nothing' | 'setter' | 'other'>();
function classHas(prototype: object): (name: string) => 'nothing' | 'setter' | 'other' {
  let known = inClass.get(prototype);
  if (!known) inClass.set(prototype, known = remembered((k) => {
    for (let made: object | null = prototype; made; made = Object.getPrototypeOf(made)) {
      const its = Object.getOwnPropertyDescriptor(made, k);
      if (its) return its.set ? 'setter' : 'other';
    }
    return 'nothing';
  }));
  return known;
}
/** Gives a pet something of its own, over what all have. */
function own(b: object, fields: Any): void {
  const has = classHas(Object.getPrototypeOf(b));
  for (const k of Object.keys(fields)) {
    // (what its class has not can simply be put there, which is much faster)
    if (has(k) !== 'other') (b as Any)[k] = fields[k]; else Object.defineProperty(b, k, { value: fields[k], writable: true, configurable: true, enumerable: true });
  }
}

type Note = (what: string, args: unknown[]) => void;
/** Where a pet's world notes what it does. */
const NOTE = Symbol('note');
/** The brain's class of one of the two, in which what is NOTED is only noted. */
const noting = (side: new () => object): object => {
  class Made extends side { constructor() { super(); } }
  Object.defineProperty(Made.prototype, 'constructor', { value: side });
  for (const [k, v] of Object.entries(NOTED)) Object.defineProperty(Made.prototype, k, { value(this: { [NOTE]: Note }, ...a: unknown[]) { this[NOTE](k, a); return v; }, writable: true, configurable: true });
  return Made.prototype;
};
const MADE = { ours: noting(OurBrain.Brain as never), port: noting(TheirBrain.Brain as never) };

export function world(whose: 'ours' | 'port', seed: number, fixes: Record<string, boolean> = {}): World {
  const mine = whose === 'ours', dice = new Dice(seed), roll = new Dice(seed * 7 + 4001).int, log: unknown[][] = [], known = roll(1 << 13) * 2 + roll(2);
  const note = (what: string, args: unknown[]): void => { log.push([what, ...args.map((a) => said(a))]); };
  const run: Any = scene(dice, [], fixes);
  (dice as Any).session = run.session;
  Object.assign(run, { name: 'Family Room', playpen: [0, 0, 1000, 700], shl: madeFor(whose, 'shell', { screenSaver: 0, leftDown: roll(2), place: 2, dialogsOpen: 0, frame: roll(5000), fullGame: 1, gameRect: [0, 0, 1000, 700] }), tick: roll(9999), surface: { horizonAt: () => 150, pp: [0, 0, 1000, 700], srf: { horizon: [150], cellSize: 1000 } }, sound: (...a: unknown[]) => note('sound', a) });
  run.sc.adjRegion = Array.from({ length: 11 }, (_, i) => ({ list: i, rect: [i * 60, 300, i * 60 + 200, 500] })).filter(() => roll(3));
  run.session.cribRun = { toys: [], area: [], beh: {} };
  run.session.now = 1000000 + roll(100000);
  const toys = Array.from({ length: 5 }, (_, i) => toy(`Toy${i}`, roll(1000), roll(700), { 2: [1, 2, 4, 5, 7, 11, 16, 18, 21, 23, 26, 29, 35][roll(13)]!, 6: roll(8), 7: roll(18), 8: roll(4) ? 20 : 100, 9: roll(101), 11: roll(101), 12: roll(3) * 50, 14: roll(3) * 50, 16: roll(8) ? 0 : 100, 17: roll(8) ? 0 : 60, 18: roll(5) ? 0 : 100, 21: 50, 22: 0, 30: roll(8) ? 0 : 50, 37: 0 },
    { rooted: !roll(5), speed: roll(3) ? 0 : roll(30), trail: [0, 1].map(() => { const x = roll(800), y = roll(600); return [x, y, x + 20, y + 20]; }) } as never));
  const mouse = { ...toy('mouse', roll(900), roll(600)), mouse: { isMouse: true }, state: roll(3), rot: roll(200) - 100 } as unknown as Sprite;
  delete (mouse as Any).toy;
  run.area.push(...toys, mouse);
  run.toys = toys;
  let made = 0;
  run.dllNew = (name: string) => { note('makes', [name]); const t = toy(`New${made++}`, 0, 0, {}); run.beh[t.id] = behaviour(t.id); return t; };
  run.initToy = run.numberSprites = () => {};
  const behaviour = (id: string): Any => new Proxy({}, { get: (_t, k) => (typeof k === 'string' && /^(dig|do(Digs|Fill)Animation|setShouldIBeDeleted|setUsed|playFoleySound|spurt|empty|addInHostExtra|remInHostExtra)$/.test(k) ? (...a: unknown[]) => note(`${id}.${k}`, a.slice(1)) : undefined) });
  for (const t of toys) run.beh[t.id] = behaviour(t.id);
  const inCase = roll(2) ? [toys[3]!] : [], size = roll(2), kase = { id: 'case', rect: roll(3) ? [300, 250, 500, 450] : [0, 0, 1000, 700], z: 0, vars: { hosted: inCase } };
  if (roll(3)) Object.assign(run, { case: { s: kase, size, inArea: () => true, getDrawPoint: () => [400, 350], setDrawPoint: (...a: unknown[]) => note('case at', a), fixRects: () => {}, setVelocity: (...a: unknown[]) => note('push case', a), playCaseSound: (_: unknown, i: number) => run.sound(kase, i, 0, 100, 0, 0), eopen: size ? 3 : 1, children: inCase } });
  const Token = mine ? GoalToken : TheirGoal;

  const make = (id: string, at: number, n: number): Brain & Any => {
    const s = sprite(id, roll(1000), roll(700), { vars: {} }) as Sprite & Any, species = 1 + ((known >> n) & 1), w = 40 + roll(60), h = 25 + roll(30);
    s.rect = [s.rect[0] + 10 - w, s.rect[1] + 10 - h, s.rect[0] + 10 + w, s.rect[1] + 10 + h];
    const say = (what: string, args: unknown[]): void => note(at ? `${id}: ${what}` : what, args);
    const nbs = { heading: roll(256) - 128, rot: roll(256) - 128, tilt: roll(4) ? 0 : 12, roll: 0, head: [0, roll(3), 0], lids: roll(2) ? [100, 100] : [30, 30], lid_tilt: [0, 0], look_mode: 0, frame: roll(1000), eye_target: [0, 0], leg: [0], eye_size: [0, 0], pre: [0, 0, 0], scale_xyz: [0, 0, 0] };
    const turns = mine ? 'turnsByItself' : portName('scriptPlayer', 'turnsByItself');
    const vm: Any = {
      nbs, cbs: { ...nbs }, events: [], rng: run.rng, startPose: 0, target: null, suppress: 0, headTrackAcuteness: 24, headTrackMode: 0, reverseHeadTrack: 0, trackEyesOnly: false, cueMain: roll(3) ? 0 : 1 << roll(30), cueLayer: 0, tracked: null, swing: roll(4) ? null : 'cursor', action: roll(300),
      actions: Array(1000), dlActions: [], dlCount: 0, dlSafe: 1, dlRemove: 0, f3230: 0, stacks: [], depth: 0,
      env: { shl30: 1, screen: () => [0, 0, 1000, 700], sessionId: (x: unknown) => said(x) }, layeredFramesRemaining: () => known & 1, resetLayeredAction: (...a: unknown[]) => say('resetLayer', a), pushStoredAction: (...a: unknown[]) => say('action', a), pushLayeredAction: (...a: unknown[]) => say('layer', a),
      pushTransitionToNeutralPos: () => say('to neutral', []), resetStack: (...a: unknown[]) => say('reset', a), petPopScript: () => (dice.int(12) ? dice.int(3) ? 0 : 1 : null), popScript: () => 1, handleCallbacks: () => (known >> 3) & 1, pushScriptElements: (...a: unknown[]) => say('script', a),
      fd: { ballPoint: (_n: unknown, r: number[], i: number) => [r[0]! + i, r[1]! + 2], flags: () => known & 7 }, unloadDownloadedScripts: () => say('unload', []), stopWaitingForOtherPet: () => say('stop waiting', []),
      get [turns](): number { return this.fudge.fudgers[0].aimOff; }, set [turns](v: number) { this.fudge.fudgers[0].aimOff = v; }, get lookMode(): number { return nbs.look_mode; }, set lookMode(v: number) { nbs.look_mode = v; },
    };
    const xb = { base: Array(70).fill(20), fat: Array(70).fill(2), L: { omit: [], keyBalls: { neck: 5, belly: 6 }, headTiltLimits: [-60, 60], headRotationLimits: [-80, 80], defaultScales: [0, 0] }, species, getCartesian: () => ({ balls: Array.from({ length: 70 }, (_, i) => [i * 3 + at, i]), bbox: [0, 0, 0, 200, 80, 0] }), hitTest: () => -1 };
    const body: Any = { s, run, species, isCatz: species === 1, isDogz: species !== 1, mapFromUBall: (u: number) => (u === 0 ? -1 : u), vm, xb, drawer: { breed: species === 1 ? 'Catz/Tabby' : 'Dogz/Bulldog', L: xb.L, adult: {} }, pawInAir: (m: number) => known & m & 5 };
    s.z = 0;
    (s as Any).pet = body;
    new PetFudge(body as never, null);
    const b = Object.create(MADE[whose]) as Brain & Any;
    Object.defineProperty(b, NOTE, { value: note });
    body.brain = b;
    const traits = Array.from({ length: 22 }, () => [0, 10, 50, 90, 100][roll(5)]!), needs = Array.from({ length: 9 }, () => roll(101)), feels = Array.from({ length: 11 }, () => (roll(4) ? 0 : 90)), likes = Array.from({ length: 6 }, () => roll(101));
    if (id === 'baby') needs[8] = roll(12);
    const active = new Token(roll(109), [60, 75, 98, 99, 100][roll(5)], toys[0], null, -1) as GoalToken;
    const gm: Any = { processing: true, savedTime: 0, saved: new Token(), goals: [active, ...Array.from({ length: 9 }, () => new Token())], clock: () => 1000000, activeGoalToken: () => active, registry: { goal: () => madeFor(whose, 'goalEntry', { remembered: known & 2, engrossing: known & 2 ? 0 : 1, b: [0, 0, 0, 0, 0, 0, 0, 0] }) }, begun: new Map(),
      getCurrentGoalOf: (...a: unknown[]) => { say('getCurrentGoalOf', a); return known & 16 ? active : null; } };
    for (const k of ['addGoal', 'planFailure', 'planSuccess', 'setupGoToStep', 'updatePlan', 'updateGoals', 'setGoalProcessing', 'deleteAllGoalsBeyondIndex', 'deleteAllGoalsWithSprite', 'deleteCurrentGoal', 'searchAndAddGoal', 'setActiveGoalStatus', 'printOutGoals', 'deleteGoal', 'nextGoal', 'deleteActiveGoal', 'setPlanStepStatus', 'generateNewGoal'])
      gm[k] = (...a: unknown[]) => { if (k !== 'printOutGoals') say(k, a.map((x) => (x instanceof Object && 'step' in x ? ['plan', (x as PlanToken).status, (x as PlanToken).step] : x))); };
    own(b, {
      pet: body, vm, rng: run.rng, gm, sprite: s, cursorSprite: 'cursor', adjSpecies: species - 1, shl: run.shl, petzinfo: madeFor(whose, 'petInfo', { newDay: 0, litterGenes: roll(5) ? 0 : 1, tricks: [], lovers: [], female: roll(2) }),
      sm: { cur: roll(86), next: roll(86), clock: () => 5000 }, toys: toys.slice(0, roll(4)), eventsQ: [], voice: [], newborn: needs[8]! < 6, infant: needs[8]! >= 6 && needs[8]! < 12, adult: needs[8]! >= 30,
      target: [500, 600], place: [0, 0], region: [100, 100, 200, 200], babyId: at === 0 && known & 32 ? 7 : -1, motherId: 5, petId: () => 10 + at, bio: needs.map((_, i) => ({ get val() { return needs[i]; }, getVal: () => needs[i], setVal: (v: number) => { needs[i] = v; say('need', [i, v]); }, increment: (v: number) => say('more', [i, v]), decrement: (v: number) => say('less', [i, v]) })),
      emotions: new EmotionManager(), personality: { trait: (t: number) => traits[t] }, traits, needs, feels, likes, carries: 0, carriedBy: 0, holdsBy: -1, controlSprite: null, depth: 0, f32FC: null,
    });
    for (const k of ['move', 'variant', 'noted', 'notedToo', 'number', 'number2', 'number3', 'count', 'happened', 'mayLook', 'drowsiness', 'purring', 'behindDoor', 'walkFrames', 'settlesIn', 'justTaught', 'wasDropped', 'hasEaten', 'painted', 'spokenTo', 'fedUp', 'shaken', 'gotCatnip', 'hairballs', 'knowsNothing', 'poseNow', 'gait', 'trick', 'scriptGoal', 'tugged', 'justLetGo', 'heldBy', 'partner', 'glancesAt', 'lookedAt', 'headsForCase', 'catnip', 'earth', 'about', 'other', 'walksTo', 'f3F3C'])
      b[k] = /^f(48[DE]0|3F08|3F38|4AD0|4B[23]0|3DD8|3C40|3CE4)$/.test(portName(BRAIN, k)) ? null : 0;
    b.takesWith = b.takesByEnd = 3;
    own(b, mine ? { moves: MOVES, fidgets: newFidgets(), scoldedAt: [], strikes: 0, presents: [], swats: newSwats(), creeps: 0 } : { f4944: 0, f4948: 0, f494C: 0, f4950: 1, f4954: 0, catUa: MOVES.uaCat, dogUa: MOVES.uaDog, breedUa: MOVES.breed, petSound: MOVES.petSound, f3E34: 0, f3E38: 0, f3E3C: 0, f3E9C: 42 });
    const between = (x: Thing) => madeFor(whose, 'relationship', { liking: [0, 20, 50, 100][(known + String(said(x)).length) % 4], knows: known % 3, bond: (known >> 1) % 3, courtship: (known >> 4) % 5 });
    own(b, {
      getTraitValue: (t: number) => traits[t], getTraitValue2: (who: unknown, t: number) => (((who as Sprite)?.pet?.brain as Any | undefined)?.traits ?? traits)[t], traitCenter: (_: unknown, t: number) => traits[t],
      emotion: (e: number) => feels[e], getOverallEmotionValue: (e: number) => feels[e], emotionToward: (e: number) => feels[e], emotionOf: (e: number) => feels[e],
      getSpriteRelationship: between, relationship: between, getAffinity: () => [true, [known % 3, (known >> 3) % 6]],
      spriteAttitudeValue: () => likes[0], attitudeTowardsSprite: () => likes[0], getSpriteAttitude: (i: number) => ({ center: likes[i % 6], range: 5, pickState: () => likes[i % 6] }), pickSpriteAttitudeState: () => likes[1], spriteAttitudeState: () => likes[1], attitudeTowardsGoal: () => likes[2], doIKnowOfSprite: () => !!(known & 256),
      amIHostChar: () => false, getIsBehindCase: () => !!(known & 4), getOtherSuitablePet: () => (known & 8 ? (at ? me : other).sprite : null), saveEnvironment: () => 'saved', restoreEnvironment: () => {}, getFavoriteSprite: () => (known & 64 ? toys[1] : null),
      findPetById: (i: number) => (i === -1 || !(known & 128) ? null : baby), findPetByDependentId: (i: number) => (i === -1 || !(known & 128) ? null : baby.sprite), reinforceAssociation: (...a: unknown[]) => say('learns', a), getBallPointAfterSimulation: (ball: number) => [500 + ball, 400], forgetAboutSprite: (x: Thing) => say('forgets', [x]),
      timeNow: () => 1000000, frame: () => run.shl.frame, getIfPawIsInAir: (p: number) => !!(known & p), petHasSeen: () => true,
    });
    b.emotions.initEmotions(b);
    b.initLocomote();
    b.mayLook = 0;
    run.area.push(s);
    return b;
  };
  // eslint-disable-next-line prefer-const
  let me: Brain & Any, other: Brain & Any, baby: Brain & Any;
  baby = make('baby', 2, 5);
  other = make('other', 1, 4);
  me = make('me', 0, 3);
  if (!roll(5)) me.controlSprite = me.f32FC = me.sprite.vars!.held = toys[2]!;
  if (!roll(6)) { me.carries = baby.sprite; baby.carriedBy = me.sprite; }
  log.length = 0;
  run.session.allPets = () => [me, other, baby];
  return { whose, run, log, dice, b: me, other, baby, toys, mouse, nobody: mine ? NULL : THEIR_NULL, states: mine ? Ours.STATES : TheirBrain.STATES, plans: mine ? Ours.PLANS : TheirBrain.PLANS, goals: mine ? Ours.GOALS : TheirBrain.GOAL_EXECUTES,
    goalToken: (goal, sp1 = null, sp2 = null) => new Token(goal, 75, sp1, sp2, -1) as GoalToken };
}

/** From now on the pet really does these things, which otherwise are only noted. */
export function really(w: World, ...what: string[]): void {
  const its = Object.getPrototypeOf(Object.getPrototypeOf(w.b)) as Any;
  for (const k of what) Object.defineProperty(w.b, k, { value: its[k], writable: true, configurable: true });
}

/** Anything one can be about, the hand and nobody in particular included. */
export const anything = (w: World, roll: Roll): Thing => [...w.toys, w.mouse, w.other.sprite, w.other.sprite, w.baby.sprite, 'cursor' as const, null][roll(11)]!;

/** The faithful version's name of a field, if it is one that it knows by a number only. */
const brainField = remembered((field) => { const k = portName(BRAIN, field); return /^f[0-9A-F]{3,4}$/.test(k) ? k : null; });
const fieldsOf = (b: Any, except: ReadonlySet<string>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  // (every field that the faithful version has under a name like move, which is what it is called here, whatever we call it)
  for (const field of Object.keys(b)) {
    const k = brainField(field);
    if (k !== null && !except.has(k)) { const v = said(b[field]); if (v !== 0) out[k] = v; }
  }
  const swats = b.swats ? [b.swats.otherPaw, b.swats.missed, b.swats.height, b.swats.style] : [b.f4944, b.f4948, b.f494C, b.f4950];
  return { ...out, swats: said(swats), creeps: b.creeps ?? b.f4954, toys: said(b.toys), controlSprite: said(b.controlSprite), tracked: said(b.vm.tracked), suppress: b.vm.suppress, look: b.vm.nbs.look_mode, nbs: [b.vm.nbs.rot, b.vm.nbs.tilt, ...b.vm.nbs.lids], rect: b.sprite.rect, sm: b.sm.cur,
    fudgers: b.vm.fudge.fudgers.map((f: Any, i: number) => [i, f.state, f.target, f.jump, f.topSpeed]).filter((f: unknown[]) => f[1] !== 'aim' || f[2] !== 0) };
};

/** How the two were compared: what came up, and in how many both gave up because the made-up scene lacks something. */
export interface Compared { seen: Set<string>; fails: Map<string, number>; runs: number }

/** What only the faithful version keeps in fields of these names. */
const PRIVATE = ['f3230', 'f3E34', 'f3E38', 'f3E3C', 'f3E9C', 'f3E90', 'f3E94', 'f3E98', 'f4B88', 'f3E50', 'f3E78', 'f3C18', 'f32FC', 'f3320', 'f4944', 'f4948', 'f494C', 'f4950', 'f4954', 'f3E7C', 'f3E80', 'f4911', 'f3C94', 'f3C98', 'f3C9C', 'f4990', 'f48F0'];

/** Does the same with both, `times` worlds long (it takes long, and so is only for a release: `npm run test:release`). `act`: what it answers is compared too. except: fields that one of them has no use for. */
export async function same(times: number, act: (w: World, roll: Roll) => unknown, except: string[] = [], onlySeed: number | null = null): Promise<Compared> {
  if (!FOR_RELEASE) getCurrentTest()!.context.skip('compares with the faithful version: npm run test:release');
  const seen = new Set<string>(), fails = new Map<string, number>(), skip = new Set([...PRIVATE, ...except.map((field) => portName(BRAIN, field))]);
  for (let seed = onlySeed ?? 1; seed <= (onlySeed ?? times); seed++) {
    if (seed % 100 === 0) await new Promise((go) => { setTimeout(go, 0); });
    const [ours, port] = (['ours', 'port'] as const).map((whose) => {
      const w = world(whose, seed);
      let out: unknown, failed: string | null = null;
      try { out = act(w, new Dice(seed + 31).int); } catch (e) { failed = String((e as Error).message) + String((e as Error).stack).split('\n').slice(1, 3).map((l) => l.trim().replace(/.*[\\/]/, ' @')).join(''); }
      if (failed !== null) return { failed };
      return { log: w.log, out: said(out), drawn: w.dice.drawn, pets: [w.b, w.other, w.baby].map((b) => ({ ...fieldsOf(b, skip), active: said(b.gm.activeGoalToken()), more: [b.gm.activeGoalToken().status, b.gm.activeGoalToken().givesWay, b.gm.activeGoalToken().listens, b.gm.activeGoalToken().tries, b.gm.activeGoalToken().stage], plan: planSaid(b.gm.activeGoalToken().pt) })) };
    });
    if (ours!.failed || port!.failed) {
      if (!ours!.failed !== !port!.failed) throw new Error(`world ${seed}: ${ours!.failed ? `ours fails: ${ours!.failed}` : `the faithful version fails: ${port!.failed}`}`);
      fails.set(port!.failed!, (fails.get(port!.failed!) ?? 0) + 1);
      continue;
    }
    // (what is strictly equal is equal: vitest's own comparison, which is slow, is for saying what differs)
    if (!isDeepStrictEqual(ours, port)) expect(ours, `world ${seed}`).toEqual(port);
    for (const [what, arg] of ours!.log!) seen.add(what as string).add(`${String(what)} ${String(arg)}`);
  }
  return { seen, fails, runs: onlySeed === null ? times : 1 };
}

/** The times a goal, plan or state is told of: with fresh orders each. */
export function goalAt(w: World, roll: Roll, goal: number): unknown {
  const g = w.b.gm.activeGoalToken() as GoalToken & Any;
  Object.assign(g, { goal, sp1: roll(6) ? anything(w, roll) : w.nobody, sp2: roll(3) ? null : anything(w, roll), status: roll(6), order: [-1, 0, 1, 2, 3, 30][roll(6)], order2: roll(3) - 1, order3: roll(3) - 1, stage: roll(6), tries: roll(4), givesWay: 0, listens: 0 });
  Object.assign(g.pt, { plan: roll(111), sp1: roll(3) ? anything(w, roll) : w.nobody, sp2: roll(2) ? anything(w, roll) : w.nobody, order: roll(4) - 1, step: roll(12), status: roll(6), number: roll(3), ticks14: roll(60) });
  w.goals[goal](w.b, g);
  return null;
}
export function planAt(w: World, roll: Roll, plan: number, steps: number, ready: (p: PlanToken & Any) => void = () => {}): unknown {
  const g = w.b.gm.activeGoalToken() as GoalToken & Any, p = g.pt as PlanToken & Any;
  Object.assign(g, { sp1: roll(4) ? anything(w, roll) : w.nobody, sp2: roll(3) ? null : anything(w, roll), status: 1, order: roll(5) - 1, order2: roll(4) - 1, order3: roll(3) - 1 });
  Object.assign(p, { plan, sp1: roll(6) ? anything(w, roll) : w.nobody, sp2: roll(2) ? anything(w, roll) : w.nobody, order: roll(6) - 1, order2: roll(5) - 1, order3: roll(3) - 1, status: roll(5) ? 1 + roll(2) : 0, step: roll(4 * steps + 4), ticks: roll(600), stepTicks: roll(400) });
  p.ticks14 = Math.trunc(p.ticks / 14);
  p.stepTicks14 = Math.trunc(p.stepTicks / 14);
  for (const k of ['number', 'number2', 'times', 'holdsWith', 'staysFor', 'number3', 'flag', 'wantsChase', 'x', 'y', 'x2', 'y2', 'toyX', 'toyY', 'throwerX', 'throwerY', 'thingLeft', 'thingTop', 'thingRight', 'thingBottom', 'nextMove', 'chewMove', 'edge']) {
    if (!(k in p)) throw new Error(`a plan has no ${k}`);
    p[k] = [0, 0, 1, 2, 5, 40][roll(6)];
  }
  Object.assign(w.b, { move: roll(40) * 10, number: roll(5) });
  ready(p);
  w.plans[plan](w.b, p);
  return null;
}
export function stateFor(w: World, roll: Roll, state: number, frames = 6, ready: (b: Brain & Any) => void = () => {}): unknown {
  const { b, states } = w;
  Object.assign(b, { move: [0, 1, 0x19b, roll(600)][roll(4)], about: anything(w, roll), other: anything(w, roll), variant: roll(2), notedToo: roll(2), number2: roll(4), number3: roll(4), number: roll(4) });
  b.sm.cur = state;
  ready(b);
  states[state](b, true, false);
  for (let i = 0; i < frames; i++) {
    b.vm.cueMain = roll(3) ? 0 : 1 << roll(30);
    const dx = roll(60) - 30, r = b.sprite.rect;
    b.sprite.rect = [r[0] + dx, r[1], r[2] + dx, r[3]];
    states[state](b, false, false);
  }
  if (roll(2)) states[state](b, false, true);
  return null;
}
