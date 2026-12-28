// What a pet means to do, does or has put off: a goal, about one or two sprites, and the plan it is
// carried out by.
import type { Sprite, Thing } from './sprites';

/**
 * Nobody found. Not the same as null, "nobody meant": a goal about a baby that is not there is not a
 * goal about nothing in particular. It matters only where goals are compared (`p1`, `p2`).
 */
export const NULL = Object.freeze({ toString: () => 'nobody' });
export const EMPTY_SPRITE = null;
export type MaybeNobody = Thing | typeof NULL;

/** The result of a search, to go into a token: null becomes "nobody found". */
export const nullIfNone = (thing: Thing | undefined): MaybeNobody => thing ?? NULL;

/** Two sprites something is about. When one leaves the game it is forgotten (`forgetSprite`). */
export class SpritePair {
  private _sp1: Thing = null;
  private _sp2: Thing = null;
  /** Whether nobody was found, where sp1 or sp2 is null. */
  sp1Null = true;
  sp2Null = true;
  get sp1(): Thing { return this._sp1; }
  set sp1(thing: MaybeNobody) { this.sp1Null = thing === NULL; this._sp1 = thing === NULL ? null : thing as Thing; }
  get sp2(): Thing { return this._sp2; }
  set sp2(thing: MaybeNobody) { this.sp2Null = thing === NULL; this._sp2 = thing === NULL ? null : thing as Thing; }
  /** The same two, with "nobody found" told apart from "nobody meant". */
  get p1(): MaybeNobody { return this.sp1Null ? NULL : this._sp1; }
  get p2(): MaybeNobody { return this.sp2Null ? NULL : this._sp2; }
  copySprites(from: SpritePair): void { this.sp1 = from.p1; this.sp2 = from.p2; }
  forgetSprite(gone: Thing): void {
    if (this._sp1 === gone) this.sp1 = NULL;
    if (this._sp2 === gone) this.sp2 = NULL;
  }
}

/** How a goal or a plan stands. A goal that has reached an end is told so once more before it goes. */
export const Status = { fresh: 0, running: 1, resumed: 2, succeeded: 3, failed: 4, over: 5 } as const;
/** For a plan, `over` ends only its present step. */
export const NEXT_STEP = Status.over;

/** What a pet that is told to fetch something (Goal.VoiceBringSprite) has for order. */
export const Fetching = { thing: 0, nothing: 1 } as const;

/**
 * A goal and its plan have places for what each of them is to know or to remember besides: three orders and, in the plan,
 * numbers, points and movements. What a place holds differs from one plan to the next, so most of them have further
 * names, by which a plan calls what it keeps there. They are the same places all the same: a plan is mostly not
 * cleared for the next one, and several count on what was left there. A name belongs to one place only.
 */
const ALSO_GOAL = {
  order: ['part', 'move', 'purpose', 'near', 'yelps', 'comesOut', 'fetches', 'atOnce', 'once', 'together', 'veryTired', 'isThere', 'repeats', 'walks', 'brings', 'isMine', 'isPraised', 'thenPlan', 'nextGoal'],
  order2: ['busy', 'fights', 'onlyTake', 'turnsFirst', 'hairUp', 'watchesWith', 'howNear', 'roundLength', 'starts', 'isTired', 'skipsDrowsing', 'wayOrToy', 'nextOrder'],
  order3: ['makesRoom', 'look', 'tells', 'trickPlan', 'onBed', 'nextOrder2'],
} as const;
const ALSO_PLAN = {
  order: ['part', 'move', 'purpose', 'near', 'arrival', 'yelps', 'comesOut', 'withBait', 'atOnce', 'once', 'together', 'startAt', 'isThere', 'challenges', 'brings', 'tried', 'where', 'byEnd', 'end', 'toys'],
  order2: ['busy', 'fights', 'onlyTake', 'turnsFirst', 'hairUp', 'watchesWith', 'howNear', 'roundLength', 'starts', 'keeps', 'staysUp', 'looksRoundWith', 'onlySettles', 'isTired', 'next', 'theirMove', 'toFace', 'shownToy'],
  order3: ['makesRoom', 'pinsDown', 'look', 'tells', 'inPlace', 'apart', 'mayLook', 'calms', 'onBed', 'needs'],
  number: ['way', 'lasts', 'toyCount', 'slides'],
  number2: ['facing', 'misses'],
  number3: ['letBe', 'sniffsFor'],
  times: ['tries', 'turn', 'rounds', 'runs', 'moves', 'waited', 'asked', 'given', 'pushes', 'howls', 'slips', 'stepsBack'],
  flag: ['isIn', 'isAfraid', 'areEnemies', 'onSide', 'triedBefore', 'cameBack', 'outOfLine', 'staysAway', 'stepsCloser', 'takesStep', 'dashesOn', 'canTake'],
} as const;
type Also<Places extends Record<string, readonly string[]>> = { -readonly [P in keyof Places as Places[P][number]]: number };

function nameAlso(prototype: object, places: Record<string, readonly string[]>): void {
  for (const [place, names] of Object.entries(places)) for (const name of names) {
    if (name in prototype) throw new Error(`'${name}' is the name of something else already`);
    Object.defineProperty(prototype, name, { get(this: Record<string, number>) { return this[place]; }, set(this: Record<string, number>, value: number) { this[place] = value; } });
  }
}

/** What a plan has counted, measured and chosen: all of it is 0 to begin with. */
const NOTES = {
  number: 0, number2: 0, number3: 0,
  /** How often it has done something. */
  times: 0,
  /** Something that is so or not. */
  flag: 0,
  /** The ball that it holds a toy with. */
  holdsWith: 0,
  /** For how long it stays away from what has scared it. */
  staysFor: 0,
  /** It would like to be run after with what it has. */
  wantsChase: 0,
  /** It is up on the ledge. */
  isUp: 0,
  /** Places in the scene: where it goes, or what it has in view. */
  x: 0, y: 0, x2: 0, y2: 0, toyX: 0, toyY: 0, throwerX: 0, throwerY: 0,
  /** The part of the scene on the screen, and where the thing was, when it began. */
  screenLeft: 0, screenTop: 0, screenRight: 0, screenBottom: 0, thingLeft: 0, thingTop: 0, thingRight: 0, thingBottom: 0,
  /** Movements it has chosen: to go on with, to chew with, to watch with. */
  nextMove: 0, chewMove: 0, watchMove: 0,
  /** The edge of the scene, a ledge or a thing that it goes for (Edge in mind/edges.ts). */
  edge: 0,
};
type Notes = typeof NOTES;
const noteNames = Object.keys(NOTES) as (keyof Notes)[];

export interface PlanToken extends Notes, Also<typeof ALSO_PLAN> {}
export interface GoalToken extends Also<typeof ALSO_GOAL> {}

/**
 * How a goal is carried out: a plan of the registry, in steps. `step` is four times the step's number
 * plus its phase: 0 beginning, 1 going on, 2 it worked, 3 it did not.
 */
export class PlanToken extends SpritePair {
  plan = -1;
  /** What the plan is to know besides its sprites. */
  order = -1;
  order2 = -1;
  order3 = -1;
  status: number = Status.fresh;
  step = -1;
  /** The step to go to next, -1 for the one that follows. */
  goto = -1;
  /** For how many frames the plan and its step have run, and that in fourteens (about half a second). */
  ticks = 0;
  stepTicks = 0;
  ticks14 = 0;
  stepTicks14 = 0;
  /** The gesture it was shown (-1: none), another sprite, and the ledges it is about. */
  gesture = -1;
  sp3: Sprite | null = null;
  ledge1: unknown = null;
  ledge2: unknown = null;

  constructor() { super(); Object.assign(this, NOTES); }

  initialize(): void {
    this.plan = -1;
    this.sp1 = NULL;
    this.sp2 = NULL;
    this.order = this.order2 = this.order3 = -1;
    this.status = Status.fresh;
    this.step = this.goto = -1;
    this.ticks = this.stepTicks = this.ticks14 = this.stepTicks14 = 0;
    this.gesture = -1;
    this.sp3 = null;
    this.ledge1 = this.ledge2 = null;
    Object.assign(this, NOTES);
  }

  /** All but the ledges: a plan that is moved up or down the stack looks for them again. */
  assign(from: PlanToken): this {
    this.copySprites(from);
    for (const k of ['plan', 'order', 'order2', 'order3', 'status', 'step', 'goto', 'ticks', 'stepTicks', 'ticks14', 'stepTicks14', 'gesture'] as const) this[k] = from[k];
    this.sp3 = from.sp3;
    for (const n of noteNames) this[n] = from[n];
    return this;
  }
}

/** A goal, wished for or on the pet's stack. */
export class GoalToken extends SpritePair {
  status: number = Status.fresh;
  /** How it is being carried out. */
  readonly pt = new PlanToken();
  /** Which part it is at, for goals that go through several things. */
  stage = 0;
  /** How often it failed. */
  tries = 0;
  /** Not worth coming back to: what is more pressing takes its place instead of putting it off. */
  givesWay = 0;
  /** The pet answers, and does as it is told, when it is spoken to meanwhile. This stays with the place on the stack, not with the goal. */
  listens = 0;
  /** How often it was wished for again while put off. */
  wishedAgain = 0;

  /** goal: one of Goal, -1 for none. order, order2, order3: what else there is to say, -1 for nothing; each goal has its own use for them. */
  constructor(public goal = -1, public priority = 0, sp1: MaybeNobody = null, sp2: MaybeNobody = null, public order = -1, public order2 = -1, public order3 = -1) {
    super();
    this.sp1 = sp1;
    this.sp2 = sp2;
  }

  initialize(): void {
    this.goal = -1;
    this.sp1 = NULL;
    this.sp2 = NULL;
    this.order = this.order2 = this.order3 = -1;
    this.priority = 0;
    this.status = Status.fresh;
    this.stage = this.tries = this.givesWay = this.wishedAgain = 0;
    this.pt.initialize();
  }

  assign(from: GoalToken): this {
    this.copySprites(from);
    for (const k of ['goal', 'order', 'order2', 'order3', 'status', 'priority', 'stage', 'tries', 'givesWay', 'wishedAgain'] as const) this[k] = from[k];
    this.pt.assign(from.pt);
    return this;
  }
}

nameAlso(PlanToken.prototype, ALSO_PLAN);
nameAlso(GoalToken.prototype, ALSO_GOAL);
