// The Pig, the only breed that does things of its own: it roots about for toys, makes a mess, rolls on the ground,
// pushes toys with its nose, and hits with its snout instead of a paw. It cannot pounce, eats whatever it finds and
// is soon hungry again.
//
// All pets of a session learn of its goals when the first pig comes; the filters say no to everybody else.
import { PetBrain } from './pet-brain';
import { normAngle, timeGetTime } from '../math/petmath';
import { ahead, distance } from './directions';
import type { Home } from '@/sim/keeping/homes';
import type { ToySprite } from '@/sim/toys/types';
import { spurtFromShelf } from '@/sim/keeping/shelf';
import type { Draws } from '@/sim/context';
import { contains, overlap } from '@/sim/toys/geometry';
import { petDraws, type Brain } from './brain';
import { EmotionToken } from './emotions';
import { drawnTo, isFit, isWillingWith, suits, traitOf } from './feelings';
import { FLAG, registerGoal, registerPlan, registerState, type Filter, type GoalFlags, type GoalRunner, type PlanRunner } from './goal-registry';
import { NULL, Status, type GoalToken, type PlanToken } from './goal-tokens';
import { attributeOf, isMouse, isSpriteInContainer, mouseState, type Point, type Rect, type Run, type Sprite, type Thing } from './sprites';
import { endStep, succeed } from './plans';
import { newSwats } from './swatting';
import { ANY_WAY, Attr, Emotion, Goal, Kind, Need, Occasion, Priority, Region, State, Trait, Type } from './words';

/** What this asks of a mind. */
interface PigBrain extends Omit<Brain, 'pet' | 'vm'> {
  readonly pet: { readonly run: Run & { readonly playpen: Rect }; readonly s: Sprite };
  readonly isPig?: boolean;
  /** Its state of hitting, and what it hits. */
  swatState: number;
  about: Thing;
  /** It has hit; how often it has tried. */
  happened: number; count: number;
  /** How it goes: at a stroll, on all fours, nose down. */
  walkFor: number; looksAround: number; atLeastAStep: number; offBy: number;
  readonly vm: { readonly env: { readonly shl30: unknown } };
  shl30(): number;
  biorhythm(need: number): number;
  getAllToys(around: null, recurse: boolean, extra: boolean): Sprite[];
  getAngleBetweenSprites2(a: Thing, b: Thing): number;
  copyAdjRegion(from: number, to: number): void;
  pickAreaRegionRect(region: number): Rect | null;
  findSmallDesktopToy(): Sprite | null;
  getOnscreenIfNeeded(): [isNeeded: boolean, where: Point | null];
  resetLocomoteVariables0(): void;
  locomoteToPoint2(x: number, y: number): void;
  lookForward(): void;
  lookAtUser(): void;
  eyesNormal(): void;
  playUAction4(action: number, times: number, sp1: Thing, sp2: Thing, more: boolean): void;
  playDogAction4Full(action: number, times: number, sp1: Thing, sp2: Thing): void;
  pushDogAction(action: number): void;
  popScript(): [popped: boolean, result: number];
  cued(cue: number): boolean;
  newState(state: number): void;
  setPlanStepStatus(status: number): void;
  mapFromUBall(ball: number): number;
  getTargetHeight(thing: Thing, ball: number): number;
  getSwatMissDistance(): number;
  petGetsTiredAndHungry(energy: number, fullness: number): void;
  isShelfHere(): boolean;
  isShelfMinimized(): boolean;
  gCasePtr(): Sprite;
  caseSetVelocity(x: number, y: number): void;
  casePlaySound(sound: number): void;
  getCursorWiggles(): number;
  setCursorPosition(x: number, y: number): void;
  moveSpriteToHere(thing: Thing): void;
  setUsed(thing: Thing): void;
}
const pigOf = (b: Brain): PigBrain => b as unknown as PigBrain;
const isPig = (b: Brain): boolean => !!pigOf(b).isPig;
const dice = (b: PigBrain, use: string): Draws => petDraws(b as unknown as Brain, `pig/${use}`);

/** Plans of the game's own. */
const PICK_UP = 0x41, PUSH_WITH_NOSE = 0x46, MAKE_A_MESS = 0x3b;
/** The thing flies off so fast. */
const GENTLY = 5;
/** Actions. */
const NOSES_AT = 0x183, ROLLS = 0x1aa, ROOTS_ON_THE_SPOT = 0x668, HITS = 0x4f;
const GRUNT = 7, OINK = 0x1f;

// ---------------------------------------------------------------- what it feels like doing

const FOR_GROWN_UPS: GoalFlags = [0, 0, 32, 0, 0, 0, 0, 0], FOR_INFANTS_TOO: GoalFlags = [0, 0, 1, 0, 0, 0, 0, 1];
const mayAtItsAge = (b: Brain, flags: GoalFlags): boolean => b.babyId === -1 && !b.getIsNewborn() && (!b.getIsInfant() || !!flags[FLAG.forInfants]);
const isLeisure = (occasion: number): boolean => occasion === Occasion.between || occasion === Occasion.idle;

const wantsToRoot: Filter = (b, occasion, _event, sp1, sp2) => {
  if (!isPig(b) || !mayAtItsAge(b, FOR_GROWN_UPS)) return null;
  if (occasion === Occasion.between || !pigOf(b).shl30() || sp1 !== null || sp2 !== null) return null;
  const isHungry = b.getPetBiorhythm2(Need.fullness) < 10 && b.getPetBiorhythm2(Need.energy) > 20;
  return isHungry ? [90, Priority.urgent, null, null, -1, -1, -1] : [75, Priority.normal, null, null, -1, -1, -1];
};

const wantsToMakeAMess: Filter = (b, occasion, _event, sp1, sp2) => {
  if (!mayAtItsAge(b, FOR_GROWN_UPS) || !isLeisure(occasion) || !pigOf(b).shl30() || !isFit(b) || !isPig(b) || sp1 !== null || sp2 !== null) return null;
  return [100, Priority.urgent, null, null, -1, -1, -1];
};

const wantsToRoll: Filter = (b, occasion, _event, sp1, sp2) => {
  if (!isLeisure(occasion) || !isFit(b) || !isPig(b) || sp1 !== null || sp2 !== null || !b.getAdjRegion(Region.roll).length) return null;
  return [100, Priority.urgent, null, null, -1, -1, -1];
};

const wantsToPush: Filter = (b, occasion, _event, sp1, sp2) => {
  const pig = pigOf(b);
  if (!mayAtItsAge(b, FOR_INFANTS_TOO) || !isLeisure(occasion) || b.shl.screenSaver || !pig.shl30() || !isFit(b)) return null;
  const type = attributeOf(sp1, Attr.type);
  if (type === Type.prop || type === Type.marker || !isPig(b)) return null;
  if (sp1 === null) {
    sp1 = pig.findSmallDesktopToy();
    if (sp1 === null) return null;
  } else if (isSpriteInContainer(b, sp1) || attributeOf(sp1, Attr.size) > 80 || sp1 === b.cursorSprite) return null;
  if (!isWillingWith(b, sp1)) return null;
  const likes = Math.trunc(drawnTo(b, sp1) / 3);
  if (sp2 !== null) return null;
  return [likes + Math.trunc(suits(b, Trait.intelligence, 100, 50) / 3) + suits(b, Trait.playfulness, 100, 75), Priority.urgent, sp1, null, -1, -1, -1];
};

export const WISHES = { root: wantsToRoot, makeAMess: wantsToMakeAMess, roll: wantsToRoll, push: wantsToPush };

/** Rooting in two parts (stage): it roots about; and picks up what it has found. */
const Rooting = { about: 0, takes: 1 } as const;
/** It only makes the movement, on the spot (`where` of the plan). */
const ON_THE_SPOT = 1;

const root = (plan: () => number): GoalRunner => (b, g) => {
  const chance = dice(pigOf(b), 'rooting');
  if (g.status === Status.fresh) {
    g.givesWay = 1;
    if (g.stage === Rooting.about) {
      b.detachSprites(GENTLY, ANY_WAY);
      g.pt.plan = plan();
      g.sp1 = NULL;
      if (chance.percent(70)) g.pt.where = ON_THE_SPOT;
    } else if (g.stage === Rooting.takes) Object.assign(g.pt, { plan: PICK_UP, sp1: g.p1, byEnd: 0, keeps: 1 });
  } else if (g.status === Status.succeeded) {
    if (g.stage === Rooting.about) {
      if (g.pt.where === ON_THE_SPOT) { g.status = Status.over; return; }
      if (g.sp1 === null) return;
      g.stage = Rooting.takes;
    } else if (chance.percent(90)) g.stage = Rooting.about;
    else { g.status = Status.over; return; }
    g.status = Status.fresh;
    b.gm.updateGoals();
  } else if (g.status === Status.failed) g.status = Status.over;
};

/** A goal of a single thing to do. */
const once = (begin: (b: Brain, g: GoalToken) => void): GoalRunner => (b, g) => {
  if (g.status === Status.fresh) begin(b, g); else if (g.status === Status.succeeded || g.status === Status.failed) g.status = Status.over;
};

const push: GoalRunner = (b, g) => {
  if (g.status === Status.succeeded) pigOf(b).eyesNormal();
  once(() => {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = Status.over; return; }
    Object.assign(g.pt, { plan: PUSH_WITH_NOSE, sp1: g.sp2 ?? g.sp1, sp2: g.p2, times: 0 });
  })(b, g);
};

// ---------------------------------------------------------------- how it does it

/** A place ahead of it to root on to; when that is out of the picture, behind it. */
function placeToRoot(b: PigBrain): [isInPicture: boolean, place: Point] {
  const from = b.getSpriteLocation1(b.sprite), rotation = b.getSpriteRotation1(b.sprite);
  let place = from;
  for (const turn of [0, 128]) {
    place = ahead(from, normAngle(dice(b, 'rooting').range(-15, 15) + rotation + turn), b.reach);
    if (contains(b.pet.run.playpen, place)) return [true, place];
  }
  return [false, place];
}

/** A toy right before its nose; null none, undefined: there is none in the scene. */
function findBeforeNose(b: PigBrain): Sprite | null | undefined {
  const toys = b.getAllToys(null, false, true);
  if (!toys.length) return undefined;
  const isAhead = (t: Sprite): boolean => Math.abs(normAngle(b.getSpriteRotation1(b.sprite) - b.getAngleBetweenSprites2(t, b.sprite))) < 32;
  return toys.find((t) => b.getDistanceToSprite1(t) < b.reach && isAhead(t)) ?? null;
}

/** The steps of rooting: four times the number, plus 1 while it goes on, 2 when it worked, 3 when it did not. */
const Root = { ahead: 0, goes: 1, there: 2, finds: 4, found: 6, failed: 7, comes: 8, onTheSpot: 12, done: 16 } as const;

const rootingPlan: PlanRunner = (mind, pt) => {
  const b = pigOf(mind), before = pt.plan, { gm } = mind, again = (): void => gm.setupGoToStep(pt, Root.ahead);
  if (pt.status === Status.fresh) {
    pt.status = Status.running;
    if (pt.where === ON_THE_SPOT) pt.step = Root.comes;
  }
  switch (pt.step) {
    case Root.ahead: {
      const [isInPicture, [x, y]] = placeToRoot(b);
      if (!isInPicture) { gm.planFailure(); return; }
      b.resetLocomoteVariables0();
      Object.assign(b, { walkFor: 4, looksAround: 0 });
      b.lookForward();
      Object.assign(b, { atLeastAStep: 1, offBy: 64 });
      b.locomoteToPoint2(x, y);
      break;
    }
    case Root.goes: {
      if (b.frame() % 10 !== 0 || pt.stepTicks14 <= 0) break;
      const toy = findBeforeNose(b);
      if (toy === undefined) { succeed(mind); return; }
      if (toy === null) break;
      gm.activeGoalToken().sp1 = toy;
      pt.sp1 = toy;
      gm.setupGoToStep(pt, Root.finds);
      return;
    }
    case Root.there: again(); return;
    case Root.finds:
      pt.canTake = attributeOf(pt.sp1, Attr.size) <= 30 && attributeOf(pt.sp1, Attr.airy) === -1 ? 1 : 0;
      if (dice(b, 'rooting').percent(80) && pt.canTake) { succeed(mind); return; }
      b.playUAction4(NOSES_AT, 0, pt.sp1, b.sprite, true);
      b.lookAtSprite1(pt.sp1);
      break;
    case Root.found:
      if (pt.canTake) { succeed(mind); return; }
      b.mapAndPlayPetSound(GRUNT);
      again();
      return;
    case Root.failed: gm.planFailure(); return;
    case Root.comes: {
      const [isOut, place] = b.getOnscreenIfNeeded();             // (no place when it is in the picture)
      if (!isOut || !place) { gm.setupGoToStep(pt, Root.onTheSpot); return; }
      b.resetLocomoteVariables0();
      b.locomoteToPoint2(...place);
      break;
    }
    case Root.onTheSpot: b.playDogAction4Full(ROOTS_ON_THE_SPOT, 0, pt.sp1, pt.sp2); break;
    case Root.done: succeed(mind); return;
  }
  endStep(mind, pt, before);
};

const Roll = { goes: 0, rolls: 4, done: 8 } as const;

const rollingPlan: PlanRunner = (mind, pt: PlanToken) => {
  const b = pigOf(mind), before = pt.plan, chance = dice(b, 'rolling');
  if (pt.status === Status.fresh) pt.status = Status.running;
  if (pt.step === Roll.goes) {
    if (!b.getAdjRegion(Region.dirt).length) b.copyAdjRegion(Region.roll, Region.dirt);
    const where = b.pickAreaRegionRect(Region.dirt);
    if (where === null) { mind.gm.planFailure(); return; }
    const [left, top, right, bottom] = where, x = chance.range(left, right), y = chance.range(top, bottom);
    b.resetLocomoteVariables0();
    b.locomoteToPoint2(x, y);
  } else if (pt.step === Roll.rolls) {
    pt.goto = 0;
    b.playUAction4(ROLLS, 0, pt.sp1, pt.sp2, true);
  } else if (pt.step === Roll.done) { succeed(mind); return; }
  endStep(mind, pt, before);
};

// ---------------------------------------------------------------- hitting

const BALL_OF_HEAD = 4, BALL_OF_SNOUT = 10;
/** A mouse's in its hole. */
const MOUSE_AT_HOME = 1;

/** The state it is in while it hits at something. */
function hitting(b: PigBrain, enters: boolean, leaves: boolean): void {
  const chance = dice(b, 'hitting'), target = b.about, followWithHead = (): void => b.setHeadTracking(1, target, 0, 2500, 0);
  if (enters) {
    b.happened = b.count = 0;
    const isUsers = b.isSpriteBeingHeldByCursor1(target);
    if (chance.percent(50) && (target === b.cursorSprite || isUsers)) b.lookAtUser(); else followWithHead();
    b.swats = { ...newSwats(), otherPaw: !chance.percent(50) };
  }
  if (leaves) return;
  const [popped, result] = b.popScript();
  if (popped) return;
  if (b.cued(7)) {
    followWithHead();
    const miss = b.getSwatMissDistance();
    if (miss <= 60 || (isSpriteInContainer(b as unknown as Brain, target) && miss < 100)) hit(b, target, chance); else b.setPlanStepStatus(Status.failed);
    return;
  }
  if (!(result & 1)) return;
  const height = b.vm.env.shl30 ? b.getTargetHeight(target, b.mapFromUBall(BALL_OF_HEAD)) : 2;
  if (chance.percent(75)) b.mapAndPlayPetSound(OINK);
  b.pushDogAction(height >= 1 && height <= 8 ? HITS : -1);
  b.petGetsTiredAndHungry(1, 1);
  if (height !== b.swats.height) Object.assign(b.swats, { height, missed: false });
  b.count += height === 8 ? 2 : 1;
  if (chance.percent(20) && b.vm.env.shl30) b.swats.style = chance.percent(50) ? 1 : 2;
  const hasEnough = b.count > Math.trunc(b.biorhythm(Need.energy) / 20) && chance.percent(50);
  if (hasEnough || (isMouse(target) && mouseState(target) === MOUSE_AT_HOME)) { b.setPlanStepStatus(Status.failed); return; }
  b.popScript();
}

/** What comes of a hit: the hand or the case is knocked aside, or a toy flies off the shelf. */
function hit(b: PigBrain, target: Thing, chance: Draws): void {
  b.happened = 1;
  const isInShelf = b.isSpriteInShelf1(target), isMinimized = isInShelf && b.isShelfMinimized();
  if (!isInShelf || !b.isShelfHere()) { b.setPlanStepStatus(Status.failed); return; }
  const theCase = b.gCasePtr(), mine = b.spriteRect(b.sprite), its = b.spriteRect(theCase), isBeforeCase = overlap(mine, its) && its[3] - mine[3] > 10;
  const aside = chance.int(50), rotation = b.getSpriteRotation1(b.sprite), way = normAngle(b.swats.otherPaw ? rotation - aside : rotation + aside);
  const knockCase = (speed: number): void => {
    const [vx, vy] = ahead([0, 0], -way, speed);
    b.caseSetVelocity(vx, vy);
    b.casePlaySound(chance.int(7) + 5);
  };
  if (target === b.cursorSprite && b.getCursorWiggles() < 5880) {
    const [x, y] = ahead(b.getSpriteLocation1(target), way, 50);
    b.setCursorPosition(x, y);
  } else if (isMinimized || isBeforeCase) knockCase(25);
  else {
    let comesOut = true;
    if (target !== theCase) {
      knockCase(10);
      const goal = b.gm.activeGoalToken().goal, isAfterIt = goal === Goal.TrainTricks || goal === Goal.HoardSprites || goal === Goal.Naughty;
      if (!isAfterIt) comesOut = chance.percent(70);
    }
    if (comesOut && attributeOf(target, Attr.type) === Type.toy) {
      b.moveSpriteToHere(target);
      spurtFromShelf(b.pet.run as unknown as Home, target as ToySprite, 10, chance.int(256) - 128);
      b.setUsed(target);
      if (attributeOf(target, Attr.kind) === Kind.treatBox) b.spritePlayFoleySound(target, 1, -1);
      b.setPlanStepStatus(Status.succeeded);
      return;
    }
  }
  if (b.happened && chance.percent(75)) { b.setPlanStepStatus(Status.succeeded); return; }
  b.newState(b.swatState);
}

// ---------------------------------------------------------------- the Pig

const PORT = 'DEF ', PIG = 'PIG ';

/** Makes its goals known in the session; the number of its state. */
function register(run: Run): number {
  let rooting = 0, rolling = 0;
  registerGoal(run, PORT, 0x4e90, 'rooting', FOR_GROWN_UPS, root(() => rooting), WISHES.root);
  registerGoal(run, PORT, 0x4e9a, 'make a mess', FOR_GROWN_UPS, once((_b, g) => { g.givesWay = 1; g.pt.plan = MAKE_A_MESS; }), WISHES.makeAMess);
  registerGoal(run, PORT, 0x4e99, 'pigRollOnGround', FOR_GROWN_UPS, once((b, g) => { b.detachSprites(GENTLY, ANY_WAY); g.givesWay = 1; g.pt.plan = rolling; }), WISHES.roll);
  registerGoal(run, PORT, 0x4e9b, 'pigPushWithNose', FOR_INFANTS_TOO, push, WISHES.push);
  rooting = registerPlan(run, PIG, 'rooting', rootingPlan);
  rolling = registerPlan(run, PIG, 'pigRollOnGround', rollingPlan);
  return registerState(run, 0x6200, PORT, 'StatePigSwatting', hitting);
}

/** A tick of the clock is 17 ms, so this is about a second. */
const SECOND = 60, TICK = 17;

type AnyMind = new (...how: unknown[]) => any;
/** The mind of a pig. (Made when the first pig comes: the mind's modules load each other in circles.) */
export const makePigMind = () => class PigMind extends (PetBrain as unknown as AnyMind) {
  readonly isPig = true;
  readonly swatState: number;
  /** When it gets hungrier. */
  hungrierAt: number;
  constructor(...how: unknown[]) {
    super(...how);
    this.swatState = register(this.pet.run);
    this.hungrierAt = Math.floor(timeGetTime(this.pet.run) / TICK);
  }
  canIPounce(): boolean { return false; }
  canISnagHang(): boolean { return false; }
  meetFoodFinickinessRequirement(food: Thing): boolean { return food !== null; }

  petJustAteSomething(food: Thing): void {
    super.petJustAteSomething(food);
    if (attributeOf(food, Attr.nutritious) === 0) this.bio[Need.fatness].increment(1);
  }

  handleMiscEnvironment(): void {
    super.handleMiscEnvironment();
    const b = this as unknown as Brain, chance = dice(pigOf(b), 'moods'), now = this.sm.clock();
    if (this.hungrierAt < now) {
      const left = b.getPetBiorhythm2(Need.fullness) - 1;
      if (left > 60) this.setPetBiorhythm3(Need.fullness, left);
      this.hungrierAt = now + SECOND * chance.range(5, 10);
    }
    if (this.sm.cur !== State.held) return;
    // an independent one does not like to be held, a timid one is afraid
    const comesOver = (emotion: number): boolean => b.getOverallEmotionValue(emotion) < 50 && chance.percent(30);
    const mood = traitOf(b, Trait.independence) > 60 && comesOver(Emotion.angry) ? Emotion.angry
      : traitOf(b, Trait.confidence) < 30 && comesOver(Emotion.afraid) ? Emotion.afraid : null;
    if (mood === null) return;
    const who = this.carriedBy || this.cursorSprite;
    this.emotions.addEmotion(new EmotionToken(mood, who, who, 0, 55));
  }

  /** From its snout, not from a paw. */
  getSwatMissDistance(): number {
    const b = pigOf(this as unknown as Brain), snout = b.getBallPoint(b.sprite, b.mapFromUBall(BALL_OF_SNOUT)), [x, y] = b.getSpriteLocation1(b.about);
    if (b.gCasePtr() !== null && this.getIsBehindCase() && contains(b.spriteRect(b.gCasePtr()), snout)) return 1000;
    return contains((b as unknown as Brain).getSpriteDrawRect1(b.about), snout) ? 0 : distance(snout, [x, y]);
  }

  swatSprite1(what: Thing): void {
    this.resetStack(0, 5);
    this.about = what;
    this.newState(this.swatState);
  }
};

let pigMind: ReturnType<typeof makePigMind> | null = null;
/** What kind of mind a pet of that breed has. */
export const mindOfBreed = (breed: string | null): typeof PetBrain => (breed === 'Dogz/Pig' ? (pigMind ??= makePigMind()) as unknown as typeof PetBrain : PetBrain);
