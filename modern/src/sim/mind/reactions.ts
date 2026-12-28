// What a pet does at once about things that work on it whatever it is up to: a spray, a medicine, a love potion, a photo.
// events.ts decides which of these an event is for; other modules add answers of their own.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { tellGlobal } from '@/sim/session/tips';
import { vetRecord } from '../pet/petinit';
import { petDraws, pick, type Brain } from './brain';
import { handleDisciplined } from './blame';
import { EventToken, brainOf, hearFromHand } from './events';
import { EmotionToken } from './emotions';
import { Bond, traitOf } from './feelings';
import { areWeAsleep } from './goal-manager';
import { EMPTY_SPRITE, GoalToken, NULL, nullIfNone, type MaybeNobody } from './goal-tokens';
import { Reset } from '../body/script-player';
import { attributeOf, isSprite, type Thing } from './sprites';
import { Attr, Emotion, Event, Goal, Kind, Move, Need, Priority, Show, Species, State, Stuff, Trait, Voice } from './words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'react');
const isCat = (b: Brain): boolean => b.adjSpecies === Species.cat;
/** She has a baby to look after. */
const isMothering = (b: Brain): boolean => b.babyId !== -1;
const add = (b: Brain, goal: number, priority: number, sp1: Thing = null, sp2: Thing = null, ...rest: number[]): void => b.gm.addGoal(new GoalToken(goal, priority, sp1, sp2, ...rest));
/** It shows it, whatever else there is. */
const show = (b: Brain, move: number, order3 = 0, priority: number = Priority.must, order2 = 0): void => add(b, Goal.Emotional, priority, null, null, move, order2, order3);
const jump = (b: Brain, { sp1, sp2 }: EventToken): void => add(b, Goal.Sprayed, Priority.now, sp1, sp2, Move.shakeOff, 1);
const letGo = (b: Brain, how: number): void => b.detachSprites(how, 666);

// ---------------------------------------------------------------- on the ledge a window makes

/** For so many seconds after something happened to it there. */
const SHAKEN = 5;
/** On its ledge it does not do what it would, but remembers what happened (ledge goals look at it). */
export function handleOnLedge(b: Brain, t: EventToken): boolean {
  if (Math.trunc(b.timeNow() - b.numbSince) < SHAKEN) return true;
  if (b.sm.cur !== State.onLedge) return false;
  b.ledgeEvent = t.id;
  b.ledgeThing = t.sp1;
  b.numbSince = b.timeNow();
  return true;
}

// ---------------------------------------------------------------- what it answers

type Answer = (b: Brain, t: EventToken) => void;
/** The banner's words for it; of a pig others. */
const Banner = { someCats: 12, pig: 14, scolded: 15 } as const;
const isPig = (b: Brain): boolean => b.pet.drawer?.breed === 'Dogz/Pig';

function sprayed(b: Brain, t: EventToken): void {
  if (t.id !== Event.sprayed) return;
  letGo(b, 50);
  if (!isPig(b)) {
    handleDisciplined(b, t.sp1, t.sp2, false);
    if (handleOnLedge(b, t)) return;
  }
  jump(b, t);
  tellGlobal(b.pet.run, isPig(b) ? Banner.pig : Banner.scolded);
}

/** What dogs do in a shower: they enjoy it, in one of these ways. */
const SHOWER = { tail: [180, 175, 176, 178, 179], body: [188, 181, 182, 183, 184], both: [187, 172, 194, 197, 200] } as const;
const SHOWER_SOUNDS = [52, 29, 45, 52, 15];

/** Cats hate it, and so do timid dogs, sometimes. */
function watered(b: Brain, t: EventToken): void {
  const { gm } = b, chance = dice(b), confidence = traitOf(b, Trait.confidence);
  const isTimid = confidence < 50 && chance.percent(b.mapTraitToRange(Trait.confidence, 20, 0)), doing = gm.activeGoalToken();
  if (t.id !== Event.sprayed) return;
  if (isCat(b) || isTimid) {
    if (doing.goal === Goal.Sprayed) return;
    handleDisciplined(b, t.sp1, t.sp2, false);
    b.bio[Need.love]!.setVal(0);
    letGo(b, 50);
    if (!handleOnLedge(b, t)) jump(b, t);
    return;
  }
  if (handleOnLedge(b, t)) return;
  if (areWeAsleep(b)) {
    b.eyes('wide_open');
    b.makeVocalSound(null, true);
    gm.deleteGoal(0, true);
  }
  if ((doing.goal === Goal.Emotional && doing.priority === Priority.must) || doing.priority >= Priority.now) return;
  if (chance.percent(50)) b.mapAndPlayPetSound(pick(chance, SHOWER_SOUNDS)!);
  const move = pick(chance, chance.percent(50) ? SHOWER.tail : chance.percent(50) ? SHOWER.body : SHOWER.both)!;
  b.resetStack(Reset.AfterAction, 5);
  show(b, move);
}

/** Perfumes and love potions make the grown-up fond, or sick; some do the opposite. */
function smellsOfLove(b: Brain, t: EventToken): void {
  const strength = attributeOf(t.sp1, Attr.love), love = b.bio[Need.love]!, isGrown = b.getIsAtBreedableAge();
  if (t.id === Event.propOn) {
    if (!isGrown) return;
    love.setVal(Math.min(love.getVal() + 20, 50));
    b.mapAndPlayPetSound(Voice.fond);
    return;
  }
  if (t.id !== Event.sprayed) return;
  if (!isGrown || isMothering(b)) {
    letGo(b, -1);
    if (!handleOnLedge(b, t)) show(b, Show.sick);
  } else if (strength > 0) {
    love.setVal(Math.max(love.getVal(), strength));
    letGo(b, 50);
    if (handleOnLedge(b, t)) return;
    b.resetStack(Reset.AtOnce, 5);
    show(b, Show.smitten);
  } else if (strength < -1) {
    love.setVal(0);
    handleDisciplined(b, t.sp1, t.sp2, false);
    if (handleOnLedge(b, t)) return;
    letGo(b, 50);
    jump(b, t);
  }
}

function getsMedicine(b: Brain, t: EventToken): void {
  if (t.id !== Event.sprayed) return;
  const cures = attributeOf(t.sp1, Attr.stuff), fleas = b.bio[Need.fleas]!, sickness = b.bio[Need.sickness]!;
  if (cures === Stuff.fleaPowder) {
    vetRecord(b, 'MFLE', fleas.getVal(), 60);
    fleas.setVal(0);
    // it is not good for it
    sickness.increment(20);
    if (sickness.getVal() > 80) jump(b, t);
    letGo(b, -1);
    show(b, Show.sick);
  } else if (cures === Stuff.medicine) {
    vetRecord(b, 'MSCK', sickness.getVal(), 60);
    sickness.setVal(0);
  }
}

/** It poses, the vain ones more often. */
function photographed(b: Brain): void {
  const chance = dice(b), isVain = traitOf(b, Trait.finickiness) > 50;
  if (!chance.percent(b.mapTraitToRange(Trait.independence, 75, 5)) && !(isVain && chance.percent(80))) return;
  if (b.gm.activeGoalToken().priority <= Priority.urgent) show(b, Show.pose, -1, Priority.urgent);
}

function ate(b: Brain, { sp1 }: EventToken): void {
  letGo(b, -1);
  if (isSprite(sp1)) b.pet.run.beh[sp1.id]?.setShouldIBeDeleted?.(b.pet.run, sp1);
}

function scoldedTooOften(b: Brain, t: EventToken): void {
  if (handleOnLedge(b, t)) return;
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  show(b, Move.recoil);
}

/** The window its ledge belonged to is gone: it falls. */
function ledgeGone(b: Brain): void {
  const { gm } = b;
  if (b.ledge !== null && b.ledge !== undefined) {
    gm.deleteAllGoalsBeyondIndex(-1, false);
    b.resetStack(Reset.AtOnce, 5);
    gm.setGoalProcessing(false);
    letGo(b, 20);
    b.supressNextAutoTransition();
    b.newState(State.dropped);
  } else gm.goals.forEach((_, i) => { if (gm.goals[i]!.goal === Goal.BeOnLedge) gm.deleteGoal(i, true); });
}

const isThrilling = (thing: Thing): boolean => attributeOf(thing, Attr.alive) > 50 || attributeOf(thing, Attr.kind) === Kind.critter;

/** A thing it has never seen: the timid may run from it, the others have a look, at one thing at a time. */
function meetsUnknown(b: Brain, { id, sp1, sp2 }: EventToken): void {
  const { gm } = b, pressing = sp2 === b.cursorSprite ? Priority.urgent : Priority.normal;
  if (traitOf(b, Trait.confidence) < 30 && dice(b).percent(b.mapTraitToRange(Trait.confidence, 20, 0)) && !isMothering(b)) {
    add(b, Goal.RunAwayFromSprite, pressing, sp1, null, 0);
    return;
  }
  const priority = attributeOf(sp1, Attr.species) === Species.mouse ? Priority.must : pressing, looksAt = gm.getCurrentGoalOf(Goal.InvestigateSprite, null, null, priority);
  const isBetter = sp1 !== null && isThrilling(sp1), isBusy = looksAt !== null && looksAt.sp1 !== null && isThrilling(looksAt.sp1);
  if (looksAt === null || id === Event.offered || (isBetter && !isBusy)) add(b, Goal.InvestigateSprite, priority, sp1);
}

/** What an event is answered by, by the names events.ts calls. The parts in src/sim/pet put theirs here too. */
const SHOWN: number[] = [Event.comesOut, Event.pickedUp, Event.held, Event.offered];
const isTeachable = (b: Brain): boolean => traitOf(b, Trait.dogginess) === 100;
/**
 * CH-14: it is a cat that learns nothing, and the player tries: the bar explains it. The line is among the game's, right between those
 * about training, and is never shown. Not when another of the player's pets does learn: that one's training has more to say.
 */
function tellOfCats(b: Brain): void {
  const { run } = b.pet;
  if (b.adjSpecies !== Species.cat || !isOn(fixesOf(run), 'CH-14')) return;
  const others = run.session?.allPets?.() ?? [];
  if (!others.some((other) => other !== b && !(other as { freed?: unknown }).freed && !other.amIHostChar() && isTeachable(other))) tellGlobal(run, Banner.someCats);
}
/** A treat in the hand: those who can be taught try to earn it, unless they have such a one to eat already. */
function offeredTreat(b: Brain, { id, sp1, sp2 }: EventToken): void {
  if (sp2 === b.cursorSprite && id !== Event.noticed && id !== Event.ignored) b.gotPlayedWith();
  if (!SHOWN.includes(id) || sp2 === b.sprite) return;
  if (!isTeachable(b)) { if (sp2 === b.cursorSprite) tellOfCats(b); return; }
  const hasOne = b.gm.goals.some(({ goal, sp1: food }) => goal === Goal.Eat && b.isThisATrainableTreat(food) && !b.isSpriteInStrongContainer1(food) && !b.isSpriteBeingHeldByCursor1(food));
  if (!hasOne) b.gm.addGoal(new GoalToken(Goal.TrainTricks, Priority.must, sp1, sp2));
}

/** It, or one near it, is painted. */
function seesPaint(b: Brain, { id, sp1, sp2 }: EventToken): void {
  if (sp2 === b.sprite) return;
  if (id === Event.sprayed) b.painted = 1;
  if (id === Event.sprayed || id === Event.offered) b.gm.addGoal(new GoalToken(Goal.Painted, Priority.must, sp1, sp2));
}

function dressed(b: Brain, { id, sp1, sp2 }: EventToken): void {
  if (id === Event.dressed) b.gm.addGoal(new GoalToken(Goal.Clothed, Priority.must, sp1, sp2));
  else if (id === Event.undressed) b.gm.addGoal(new GoalToken(Goal.Metascript, Priority.must, sp1, sp2, Move.isUndressed, 1));
}

/** Another scene is round it: it forgets what it was doing and looks about. */
function inNewScene(b: Brain, t: EventToken): void {
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  if (handleOnLedge(b, t)) return;
  letGo(b, 20);
  b.gm.addGoal(new GoalToken(Goal.Metascript, Priority.must, null, null, Move.looksRoundScene, 1, 0));
}

export const ANSWERS: Record<string, Answer> = {
  EventAphrodisiac: smellsOfLove, EventCamera: photographed, EventMedicine: getsMedicine, EventDisciplineToy: sprayed, EventIngested: ate,
  EventPet: heardOfPet, EventLedgesRemoved: ledgeGone, EventOverDisciplined: scoldedTooOften, EventUnfamiliarSprite: meetsUnknown, EventWateringCan: watered, EventClothed: dressed, EventTreat: offeredTreat, EventPaint: seesPaint, EventBackgroundChange: inNewScene,
};

// ---------------------------------------------------------------- other pets

/** What another pet does to it; and what happens to the pet itself, which it is told as the second sprite. */
function heardOfPet(b: Brain, { id, sp1, sp2 }: EventToken): void {
  const { gm } = b, { bond } = b.getSpriteRelationship(sp2), isItself = sp2 === b.sprite, isFree = !isMothering(b), isCalm = (): boolean => gm.activeGoalToken().priority <= Priority.urgent;
  if (isItself && id !== Event.comesOut && id !== Event.held) return;
  switch (id) {
    case Event.comesOut:
      if (!isItself) add(b, Goal.GreetPet, Priority.urgent, null, sp2);
      else if (isFree) add(b, Goal.GreetUser, Priority.urgent);
      else gm.addGoal(new GoalToken(Goal.CarryPet, Priority.must, null, nullIfNone(b.findPetByDependentId(b.babyId)), 1));
      break;
    case Event.putAway:
      if (bond === Bond.enemies && isCalm()) show(b, Show.triumph, 0, Priority.urgent, 1);
      if (bond === Bond.lovers && isCalm()) show(b, Show.sorrow, 0, Priority.urgent);
      // (in the Adoption Center it will not see it again)
      if (!b.shl.place) b.forgetAboutSprite(sp2);
      break;
    case Event.held: b.shakenInHand = isItself ? 1 : 0; break;
    case Event.runInto: if (gm.activeGoalToken().priority !== Priority.now) add(b, Goal.Nudged, Priority.now, null, sp2); break;
    case Event.leaptOn: if (isFree) add(b, Goal.WrestlePet, Priority.now, null, sp2, 0, 0); break;
    case Event.wrestledWith: if (isFree) add(b, Goal.WrestlePet, Priority.now, null, sp2, 0, 1); break;
    case Event.foughtWith: if (isFree) add(b, Goal.CatFight, Priority.now, null, sp2, 0, 1); break;
    case Event.forsaken:
      if (bond === Bond.enemies || dice(b).percent(b.mapTraitToRange(Trait.independence, 25, 0))) b.emotions.addEmotion(new EmotionToken(Emotion.jealous, sp2, sp2, 0, 100));
      break;
    case Event.scolded: if (bond === Bond.enemies) show(b, Show.gloats, 0, Priority.urgent, 1); break;
    case Event.faceOff: add(b, Goal.AdoptionKitFaceoff, Priority.urgent, sp1, sp2); break;
  }
}

// ---------------------------------------------------------------- the player's hand

/** He clicks on the ground: it comes, or a cat goes up to the horizon if he clicked above it. */
function called(b: Brain, { sp2 }: EventToken): void {
  const { gm } = b, chance = dice(b);
  b.gotPlayedWith();
  if (b.mayLook) b.lookAtSprite1(sp2);
  const [x, y] = b.getSpriteLocation1(b.cursorSprite), isStubborn = chance.percent(b.mapTraitToRange(Trait.independence, 0, 50));
  if (isCat(b) && !isStubborn && !isMothering(b) && y < b.areaHorizonAt(x, y)) { add(b, Goal.BeOnLedge, Priority.must, null, null, 0); return; }
  if (b.about === sp2 || b.other === sp2) return;
  const follows = gm.getCurrentGoalOf(Goal.FollowSprite, sp2, null, 0) !== null;
  add(b, Goal.FollowSprite, !follows && isStubborn ? Priority.normal : Priority.urgent, null, sp2, b.reach, chance.percent(isCat(b) ? 50 : 80) ? Move.stand : Move.idleCat, 0);
}

/** Frames between two answers to it, times how independent it is. */
const WAGGLES = 840;
/** He shakes the mouse to and fro, which in the Adoption Center makes it go in, and at home now and then complain that it is lonely. */
function waggled(b: Brain): void {
  if (isMothering(b)) return;
  const { shl } = b, leave = (): void => add(b, Goal.EnterPetDoor, Priority.must);
  if (!shl.screenSaver && !shl.place && !shl.dialogsOpen) { leave(); return; }
  const every = Math.max(b.mapTraitToRange(Trait.independence, 2, 15), 1) * WAGGLES, waggles = b.pet.run.vars.cursorWiggles ?? 0;
  if (waggles < every || waggles % every !== 0 || shl.screenSaver) return;
  if (b.activeGoalIdOf(b.getOtherSuitablePet()) === Goal.Lonely) return;
  if (dice(b).percent(25)) leave(); else add(b, Goal.Lonely, Priority.must);
}

function heardFromHand(b: Brain, t: EventToken): void {
  if (t.id === Event.clickNothing) called(b, t);
  else if (t.id === Event.waggle) waggled(b);
  else if (t.id === Event.areaChanged) {
    b.resetStack(Reset.AfterAction, 5);
    show(b, Show.lookAround, -1);
  } else hearFromHand(b, t);
}

// ---------------------------------------------------------------- what the faithful version's modules ask for

/** So much it takes to know a thing. */
const JUST_MET = 20000;

const METHODS = {
  eventHandler(name: string, t: EventToken) { ANSWERS[name]?.(this, t); },
  eventCursor(t: EventToken) { heardFromHand(this, t); },
  handleOnLedge(t: EventToken) { return handleOnLedge(this, t); },
  handleDisciplined(by: Thing, what: Thing, trifle: unknown) { handleDisciplined(this, by, what, !!trifle); },
  areWeAsleep() { return areWeAsleep(this); },
  eyesSad() { this.eyes('sad'); },
  eyesWideOpen() { this.eyes('wide_open'); },
  getPetCurrentState1(pet: Thing) { return brainOf(pet)?.sm.cur ?? -1; },
  /** Only cats have such scripts. */
  pushCatLayeredAction(action: number, times: number, layer: number) { if (isCat(this)) this.vm.pushLayeredAction(action, -1, times, layer, -1); },
  /** It knows it from now on. */
  learnAboutSprite(thing: MaybeNobody) { if (thing !== EMPTY_SPRITE && thing !== NULL && !this.doIKnowOfSprite(thing as Thing)) this.matrixReinforce(thing, JUST_MET, 0); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installReactions(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
