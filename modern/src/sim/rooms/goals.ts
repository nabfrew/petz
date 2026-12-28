// What a room gives pets to do: to lie down by the fire, to shiver in the snow, to look at a snowman. (Sliding on
// the snow: slide.ts.) Every pet learns of these goals; they only come into question where such a thing happens.
import '../pet/petbrain';                                // (first: the modules of the mind load each other in circles)
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '@/sim/mind/brain';
import { drawnTo, isFineWith, isFit, isTooFineFor, suits, traitOf } from '@/sim/mind/feelings';
import { FLAG, registerGoal, type Filter, type GoalFlags, type GoalRunner } from '@/sim/mind/goal-registry';
import { Status, type GoalToken } from '@/sim/mind/goal-tokens';
import { attributeOf, isToy, type Run, type Thing } from '@/sim/mind/sprites';
import { Attr, Event, Need, Occasion, Priority, Species, Trait } from '@/sim/mind/words';
import type { RoomRun } from './room';

/** What the faithful version's part of a mind can do besides (petbrain.js, goalexec.js). */
export interface RoomBrain extends Brain {
  getActiveOf(thing: Thing): boolean;
  getAdultAge(): number;
  shl30(): number;
}
const asRoomBrain = (b: Brain): RoomBrain => b as RoomBrain;

/** Plans of the game's own: to go to something, and to play one of the pet's actions. */
const GO_TO_SPRITE = 0x23, PLAY_ACTION = 0x36;
export function play(g: GoalToken, action: number, times: number): void { g.pt.plan = PLAY_ACTION; g.pt.move = action; g.pt.busy = times; g.pt.makesRoom = 0; }
/** Up to a little before it. */
function goTo(b: Brain, g: GoalToken): void { g.pt.plan = GO_TO_SPRITE; g.pt.sp1 = g.sp1; g.pt.arrival = -4; g.pt.howNear = b.reach; g.pt.order3 = 1; }

const REMEMBERED_FOR_INFANTS: GoalFlags = [0, 0, 1, 0, 0, 0, 0, 1];
export const SNOW_FLAGS: GoalFlags = [0, 0, 1, 0, 1, 0, 0, 1];

/** Mothers with a baby, newborns and infants do only what is meant for them; and nobody plays while the screen saver runs or the game loads. */
export const mayAtItsAge = (b: Brain, flags: GoalFlags): boolean =>
  (b.babyId === -1 || !!flags[FLAG.forMothers]) && (!b.getIsNewborn() || !!flags[FLAG.forNewborns]) && (!b.getIsInfant() || !!flags[FLAG.forInfants]);
export const isPlayTime = (b: Brain): boolean => !b.shl?.screenSaver && asRoomBrain(b).shl30() !== 0;

/** A goal in two parts: when it has got there, `then` says what follows. */
const arriveAndThen = (then: GoalRunner): GoalRunner => (b, g) => {
  if (g.status === Status.failed) g.status = Status.over;
  else if (g.status === Status.succeeded) {
    if (g.stage !== 0) { g.status = Status.over; return; }
    g.stage = 1;
    g.status = Status.fresh;
    b.gm.updateGoals();
  } else if (g.status === Status.fresh) {
    if (g.stage === 0) goTo(b, g); else then(b, g);
  }
};

/** A goal of a single thing to do: over when that is done. */
export const atOnce = (begin: GoalRunner): GoalRunner => (b, g) => {
  if (g.status === Status.fresh) { g.givesWay = 1; begin(b, g); } else if (g.status === Status.succeeded || g.status === Status.failed) g.status = Status.over;
};

const PORT = 'DEF ';
const chance = (b: Brain, what: string) => petDraws(b, `room/${what}`);

// ---------------------------------------------------------------- the Family Room

const FIRE = 'familyRoom_watchFire';
/** What it does there: sit, or now and then something else; and, when the fire goes out, look up. */
const WARMS_ITSELF = 0x1C8, STRETCHES = 0x1C9, FIRE_IS_OUT = 0x1E9;

const wantsToWatchFire: Filter = (b, occasion, event, sp1, sp2) => {
  if (!mayAtItsAge(b, REMEMBERED_FOR_INFANTS) || (occasion !== Occasion.event && occasion !== Occasion.idle) || !isPlayTime(b) || !isFit(b)) return null;
  const goesOut = event === Event.propOff;
  if ((event !== Event.propOn && !goesOut) || b.getNameOf(sp1) !== 'Fire') return null;
  if (goesOut && b.gm.registry.goal(b.gm.activeGoalToken().goal)?.name !== FIRE) return null;
  if (occasion === Occasion.idle && !asRoomBrain(b).getActiveOf(sp1)) return null;
  if (!isFineWith(b, sp1) || isTooFineFor(b, sp1)) return null;
  const likes = Math.trunc(drawnTo(b, sp1) / 3);
  if (sp2 !== null) return null;
  if (goesOut) return [likes + 500, Priority.now, sp1, null, 1, -1, -1];
  return [likes + suits(b, Trait.patience, 100, 75) + Math.trunc(suits(b, Trait.energy, 0, 50) / 3), Priority.must, sp1, null, 0, -1, -1];
};

/** order 1: the fire has just gone out. */
const watchFire: GoalRunner = (b, g) => {
  if (g.status === Status.fresh) {
    g.givesWay = 1;
    if (g.order !== 0) g.stage = 2;
    if (g.stage === 2) { b.resetStack(1, 5); play(g, FIRE_IS_OUT, 1); return; }
  }
  toFire(b, g);
};
const toFire = arriveAndThen((b, g) => {
  const dice = chance(b, 'fire');
  play(g, dice.percent(1) && dice.percent(20) ? STRETCHES : WARMS_ITSELF, 1);
});

export const registerWatchFire = (run: RoomRun): void => { registerGoal(run as unknown as Run, PORT, 0x4E94, FIRE, REMEMBERED_FOR_INFANTS, watchFire, wantsToWatchFire); };

// ---------------------------------------------------------------- the Back Yard

const NOTICES: GoalFlags = [0, 0, 1, 0, 1, 0, 0, 0];

/** A confident dog pricks up its ears at a dog far away; and that is all, because the file with its answer is on no CD (OB-491). */
const hearsDistantDog: Filter = (b, occasion, event, sp1) => {
  if (!mayAtItsAge(b, NOTICES) || occasion !== Occasion.event || b.adjSpecies !== Species.dog || !isPlayTime(b) || !isFit(b)) return null;
  if (b.getIsNewborn() || event !== Event.sight || b.getNameOf(sp1) !== 'DistantDog' || traitOf(b, Trait.confidence) <= 75) return null;
  if (!chance(b, 'distant dog').percent(b.mapTraitToRange(Trait.confidence, 0, 100))) return null;
  return [suits(b, Trait.confidence, 100, 75), Priority.urgent, null, null, -1, -1, -1];
};
export const registerDistantDog = (run: RoomRun): void => {
  registerGoal(run as unknown as Run, PORT, 0x4E93, 'backyard_distantDogBarking', NOTICES, (_b, g) => { g.status = Status.over; }, hearsDistantDog);
};

// ---------------------------------------------------------------- the Snow Scene

const SHIVERS = 0x1CB;

function isDressed(b: Brain): boolean {
  const garment = b.pet.drawer?.L.clothing?.all[0];
  return !!garment?.xb;
}

/** Pets with a weak constitution feel the cold when they wear nothing; young ones and sick ones more. */
const feelsCold: Filter = (b, occasion, event, sp1) => {
  if (!mayAtItsAge(b, SNOW_FLAGS) || occasion !== Occasion.event || !isPlayTime(b)) return null;
  if (event !== Event.sight || b.getNameOf(sp1) !== 'ActCold' || isDressed(b) || traitOf(b, Trait.constitution) >= 75) return null;
  const cold = suits(b, Trait.constitution, 0, 75), sick = b.bio[Need.sickness]!.getVal();
  const more = b.bio[Need.age]!.getVal() < asRoomBrain(b).getAdultAge() ? 1.1 : sick > 60 ? sick * 0.005 + 1 : 1;
  return [Math.trunc(cold * more), Priority.urgent, null, null, -1, -1, -1];
};
/** It costs strength, and makes sick. */
const shiver = atOnce((b, g) => {
  play(g, SHIVERS, 0);
  const cost = Math.trunc(100 / b.mapTraitToRange(Trait.constitution, 1, 50));
  b.bio[Need.energy]!.decrement(cost);
  b.bio[Need.sickness]!.increment(cost);
});

/** What makes a snowman of a heap of snow: a piece of coal and a carrot. */
const COAL = 0x2E, CARROT = 0x2F;
const ADMIRES = 0x1CD;

/** Somebody has put an eye or a nose on the snowman. The original asks for something that is both at once (OB-490). */
export const wantsToSeeSnowman: Filter = (b, occasion, event, sp1) => {
  if (!mayAtItsAge(b, SNOW_FLAGS) || occasion !== Occasion.event || !isFit(b)) return null;
  if (!isOn(fixesOf(b.pet.run), 'OB-490') || !isPlayTime(b) || event !== Event.sight || !isToy(sp1)) return null;
  const kind = attributeOf(sp1, Attr.kind);
  return (kind === COAL || kind === CARROT) && !b.isSpriteInStrongContainer1(sp1) ? [50, Priority.must, sp1, null, -1, -1, -1] : null;
};
const lookAtSnowman = arriveAndThen((b, g) => {
  g.givesWay = 1;
  b.lookAtSprite1(g.sp1);
  if (chance(b, 'snowman').percent(50)) play(g, ADMIRES, 1); else g.status = Status.over;
});

export const registerCold = (run: RoomRun): void => { registerGoal(run as unknown as Run, PORT, 0x4E9C, 'snowscene_actCold', SNOW_FLAGS, shiver, feelsCold); };
export const registerSnowman = (run: RoomRun): void => { registerGoal(run as unknown as Run, PORT, 0x4E9D, 'snowscene_watchSnowman', SNOW_FLAGS, lookAtSnowman, wantsToSeeSnowman); };
