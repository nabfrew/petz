// What a pet hears of. Whatever happens in a scene is told to its pets as an event; each keeps those
// of a frame in a list and then answers them one by one: some at once and in one way, most by asking
// its goals whether they make it want to do something.
import { vetRecord } from '../pet/petinit';
import { petDraws, pick, type Brain } from './brain';
import { Taste } from './genes';
import { greetsNewSpecies } from './goals/greet-new-species';
import { getActiveGoal, maybeAddPauseGoal } from './goal-manager';
import { GoalToken, SpritePair, type MaybeNobody } from './goal-tokens';
import { isNewborn } from './needs';
import { T_EQ, attributeOf, findByAttributes, isMouse, isPet, type Run, type Sprite, type Thing } from './sprites';
import { ANY_WAY, Attr, Event, Goal, Kind, NO_THROW, Need, Occasion, Priority, Show, Species, Trait, Type } from './words';

/** One event: sp1 is mostly the thing it is about, sp2 who did it. */
export class EventToken extends SpritePair {
  constructor(public id: number, sp1: MaybeNobody, sp2: MaybeNobody) { super(); this.sp1 = sp1; this.sp2 = sp2; }
  same(other: EventToken): boolean { return this.id === other.id && this.p1 === other.p1 && this.p2 === other.p2; }
}

/** Something the player said: a number of its own, or 1000 and more for the kinds of `Event.voiceFirst` and on. */
interface Phrase { phrase: number; frame: number; handled: number }
/** What a voice event that is no phrase counts as. */
const NO_PHRASE = 0x3b2;

// ---------------------------------------------------------------- telling

export const brainOf = (thing: unknown): Brain | null => (isPet(thing) ? thing.pet.brain ?? null : null);

/** All pets of the game, wherever they are. */
export const petBrains = (run: Run): Brain[] =>
  (run.session ? run.session.allPets() : Object.values(run.beh).flatMap((b) => b?.brain ?? [])).filter((b) => typeof b.pushEvent === 'function');

const goesAway = (s: Sprite | undefined): boolean => !!s?.vars?.delete;

export function pushEventToAllPetz(run: Run, event: number, sp1: MaybeNobody, sp2: MaybeNobody, except: Thing = null): void {
  if (event === Event.destroyed) for (const m of run.session?.mice ?? []) if (m.s !== except && !goesAway(m.s)) m.handleSpriteDestroyed(sp1 as Thing);
  for (const b of petBrains(run)) if ((except === null || b.sprite !== except) && !goesAway(b.sprite)) b.pushEvent(event, sp1, sp2);
}

/** Lets a pet know. Being told that a sprite is destroyed it does not wait to forget it; nor does it hear of much else outside a scene. */
export function pushEvent(b: Brain, event: number, sp1: MaybeNobody, sp2: MaybeNobody): void {
  const token = new EventToken(event, sp1, sp2);
  if (event === Event.destroyed) { b.handleSpriteDestroyed(token.sp1); return; }
  if (!b.hostIsArea() || b.eventsQ.some((t) => t.same(token))) return;
  // (a place that has come free is taken again: what comes up while events are answered may land behind, and is lost)
  const free = b.eventsQ.findIndex((t) => t.id === -1);
  if (free >= 0) b.eventsQ[free] = token; else b.eventsQ.push(token);
}

/** Goings-on in a scene that pets can sense, but not see: they come from a marker with a name. */
const MARKERS: Record<string, string> = { distantDog: 'DistantDog', actCold: 'ActCold', runAndSlide: 'RunAndSlide' };

export function utilSprite(run: Run, which: string): Sprite {
  const name = MARKERS[which]!, adj = new Array<number>(64).fill(-1);
  adj[Attr.type] = Type.marker;
  return (run.vars.utilSprites ??= {})[which] ??= { id: name, rect: [0, 0, 0, 0], frame: -1, strip: null, vars: { name, adj } } as Sprite;
}

/** What scenes and toys report that is meant for the pets: [when, who reports, what, the event and who else]. */
type Report = readonly [when: unknown, from: string, what: string, args?: readonly unknown[]];
export const SCENE_EVENTS = new Set(['petEvent', 'petEventFrom', 'pushEvent']);

export function deliverSceneEvent(run: Run, [, from, what, args = []]: Report): void {
  const [event, other] = args as [number, unknown], reporter = run.props[from] ?? run.area.find((s) => s?.id === from) ?? null;
  if (what === 'pushEvent') {                              // for one pet, by its id
    if (args.length === 2) for (const b of petBrains(run)) if (b.sprite.id === other) b.pushEvent(event, reporter, null);
  } else if (what === 'petEventFrom') {
    if (args.length === 2) pushEventToAllPetz(run, event, reporter, (other ?? null) as Thing);
  } else if (args.length === 1) pushEventToAllPetz(run, event, reporter, null);
  else if (args.length > 1) pushEventToAllPetz(run, event, (other as string) in MARKERS ? utilSprite(run, other as string) : run.props[other as string] ?? (other as Thing), null);
}

// ---------------------------------------------------------------- hearing

export function handleEvents(b: Brain): void {
  // sprites that have gone by now are forgotten, and what is told of them
  for (const t of [...b.eventsQ].reverse()) {
    if (t.id !== Event.destroyedLater) continue;
    const gone = t.p1;
    b.handleSpriteDestroyed(t.sp1);
    for (const u of b.eventsQ) if (u.p1 === gone || u.p2 === gone) u.id = -1;
  }
  for (const t of b.eventsQ) if (t.sp1Null || t.sp2Null) t.id = -1;
  for (const t of b.eventsQ) if (t.id > -1) handleOne(b, t);         // (including what comes up meanwhile)
  b.eventsQ = [];
}

const is = (thing: Thing, kind: number): boolean => attributeOf(thing, Attr.kind) === kind;
const add = (b: Brain, goal: number, priority: number, sp1: MaybeNobody = null, sp2: MaybeNobody = null, ...rest: number[]): void =>
  b.gm.addGoal(new GoalToken(goal, priority, sp1, sp2, ...rest));

/** Food for a trick well done: small, all to be eaten at once, and not in a bowl. */
export const isTrainingTreat = (thing: Thing): boolean => thing !== null && attributeOf(thing, Attr.treat) > 89 && !is(thing, Kind.bowl) && attributeOf(thing, Attr.food) === 100;

function handleOne(b: Brain, t: EventToken): void {
  const { gm } = b, { id: e, sp1, sp2 } = t, doing = (): number => gm.activeGoalToken().goal;
  if (e === Event.offered && (doing() === Goal.Pause || doing() === Goal.LookAroundAtToys)) b.resetStack(0, 5);
  if (b.carriedBy || b.behindDoor) return;                         // it is being carried, or not here yet
  if ((e === Event.letGo || e === Event.thrown) && doing() === Goal.TrainTricks && gm.activeGoalToken().sp1 === sp1 && b.trick !== -1) {
    b.detachSprites(NO_THROW, ANY_WAY);
    if (b.getDistanceToSprite1(sp1) < b.reach * 2) b.learnTrick(1);
  }
  if (isNewborn(b) && newbornAnswers(b, t)) return;
  if (b.knowsNothing) return;
  if (hearsVoice(b, t)) return;
  answerAtOnce(b, t);
  if ((e === Event.pickedUp || e === Event.letGo) && sp2 === b.sprite) return;
  if (getActiveGoal(b)?.engrossing || isNewborn(b)) return;
  if (e === Event.camera) b.eventHandler('EventCamera', t);
  else if (e === Event.putAway) {
    // it takes note that a thing is put away; the independent do not always
    if (!isPet(sp1) && (petDraws(b, 'events').percent(b.mapTraitToRange(Trait.independence, 75, 50)) || b.shl.screenSaver)) {
      gm.deleteAllGoalsWithSprite(sp1, false);
      maybeAddPauseGoal(b, -1);
      return;
    }
  } else if (e === Event.shaken) {
    // from afar it only counts when it goes on
    b.shaken += 5;
    if (b.shaken < 6 && b.getDistanceToSprite1(sp1) > b.reach) return;
    b.shaken = 0;
  } else if (e === Event.sight && b.mayLook && sp1 !== null) b.lookAtSprite1(sp1);
  if (!b.shl.screenSaver && meetsStranger(b, t)) return;
  const byHand = sp2 === b.cursorSprite, type = attributeOf(sp1, Attr.type), treat = isTrainingTreat(sp1);
  if (byHand) b.eventCursor(t, 100);
  if (isPet(sp2)) b.eventHandler('EventPet', t);
  if (treat) b.eventHandler('EventTreat', t);
  if (e === Event.backgroundChange) b.eventHandler('EventBackgroundChange', t);
  if (byHand && e !== Event.noticed && e !== Event.ignored) b.gotPlayedWith();
  // what every pet knows need not have been met
  const known = type === Type.prop || type === Type.marker || (treat && !b.shl.screenSaver && (type === Type.toy || isMouse(sp1)));
  gm.searchAndAddGoal(Occasion.event, e, sp1, sp2, known);
}

/** A newborn drinks from the bottle, and may be frightened by a stranger. */
function newbornAnswers(b: Brain, { id, sp1, sp2 }: EventToken): boolean {
  if (id === Event.offered && is(sp1, Kind.bottle) && b.isSpriteBeingHeldByCursor1(sp1)) {
    add(b, Goal.SuckleSprite, Priority.must, sp1, sp2);
    return true;
  }
  if (id !== Event.noticed || !isPet(sp2) || b.amIYourChild(sp2)) return false;
  const other = brainOf(sp2), busy = other?.gm ? getActiveGoal(other)?.engrossing : false;
  if (!petDraws(b, 'events').percent(20) || busy) return false;
  add(b, Goal.DefendMe, Priority.must, sp1, sp2);
  return true;
}

/** What the player says: phrases it listens to and nothing else; the rest it keeps in mind as well. */
function hearsVoice(b: Brain, { id }: EventToken): boolean {
  const hear = (phrase: number): void => { const p: Phrase = { phrase, frame: b.frame(), handled: 0 }; b.voice.unshift(p); };
  if (id === Event.voicePhrase) { hear(b.voicePhrase0x35()); return true; }
  if (id === Event.voice) b.spokenTo = 1;
  else if (id >= Event.voiceFirst && id <= Event.voiceLast) hear(id + NO_PHRASE);
  return false;
}

/** Things that work on a pet whatever it is doing, by what they are and what happened. */
function answerAtOnce(b: Brain, t: EventToken): void {
  const { id: e, sp1 } = t, answer = (name: string): void => b.eventHandler(name, t);
  if (attributeOf(sp1, Attr.hurtsFeelings) === 100) answer('EventDisciplineToy');
  if (attributeOf(sp1, Attr.medicine) === 100) answer('EventMedicine');
  const love = attributeOf(sp1, Attr.love);
  if (love > 0 || (e === Event.propOn && love !== 0 && b.getLoveOf(sp1))) answer('EventAphrodisiac');
  if (e === Event.loudNoise) hearLoudNoise(b, t);
  else if (e === Event.eaten) answer('EventIngested');
  else if (e === Event.overDisciplined) answer('EventOverDisciplined');
  if (attributeOf(sp1, Attr.paint) >= 90) answer('EventPaint');
  if (e === Event.dressed || e === Event.undressed) answer('EventClothed');
  if (is(sp1, Kind.wateringCan) || (b.adjSpecies === Species.cat && is(sp1, Kind.scary))) answer('EventWateringCan');
  if (e === Event.ledgesRemoved) answer('EventLedgesRemoved');
}

/** A pet or toy that it has not met before: first it gets to know it. (Of treats it needs no introduction.) */
function meetsStranger(b: Brain, t: EventToken): boolean {
  const { id: e, sp1, sp2 } = t, isNew = (thing: Thing): boolean => (!b.sensorRelationship(thing).knows && thing !== b.sprite) || e === Event.unfamiliar;
  const isTalk = e >= Event.petFirst && e <= Event.petTalkLast;
  if (isPet(sp2) && !isTalk && (!b.getIsNewbornOf(sp2) || petDraws(b, 'events').percent(25)) && isNew(sp2)) {
    if (greetsNewSpecies(b, sp2)) add(b, Goal.GreetNewSpecies, Priority.urgent, null, sp2);
    else add(b, Goal.GreetPet, Priority.urgent, null, sp2, 360);
    return true;
  }
  if ((attributeOf(sp1, Attr.type) !== Type.toy && !isMouse(sp1)) || isTrainingTreat(sp1) || !isNew(sp1)) return false;
  b.eventHandler('EventUnfamiliarSprite', t);
  return true;
}

/** Some go mad; close by all jump; a dog may bark at it, a cat runs. Not a mother with her baby. */
function hearLoudNoise(b: Brain, { sp1, sp2 }: EventToken): void {
  const chance = petDraws(b, 'events'), free = b.babyId === -1, isDog = b.adjSpecies === Species.dog;
  if (chance.percent(b.getTraitValue2(b.sprite, Trait.insanity)) && free) add(b, Goal.Insanity, Priority.must);
  else if (b.getDistanceToSprite1(sp1) < b.reach * 2) add(b, Goal.Sprayed, Priority.now, sp1, sp2, Show.shakesOff, 0);
  else if (isDog && chance.percent(20) && free) add(b, Goal.Emotional, Priority.urgent, null, null, Show.fright, 0, 0);
  else if (!isDog && free) add(b, Goal.RunAwayFromSprite, Priority.urgent, sp1, null, 0);
}

/** In the Adoption Center, when nothing goes on: it gets into a basket. */
export function hearFromHand(b: Brain, { id }: EventToken): void {
  if (id !== Event.adoptionIdle) return;
  const basket = pick(petDraws(b, 'events'), findByAttributes(b, [[Attr.kind, T_EQ, Kind.basket]]));
  if (basket === null || b.gm.activeGoalToken().goal === Goal.InBasket) return;
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  add(b, Goal.InBasket, Priority.urgent, basket, null, 0);
}

/** What catnip does to it, by its nature (Taste.catnip). `calmly`: without the show of delight. */
export function handleCatnipped(b: Brain, calmly: boolean): void {
  const { gm } = b;
  vetRecord(b, 'CATN', b.bio[Need.catnip]!.val, 60);
  if (b.catnip !== null) b.spritePlayFoleySound(b.catnip, 5, -1);
  switch (b.pickSpriteAttitudeState(Taste.catnip)) {
    case 1: b.content = 1; break;                           // it purrs
    case 2:                                               // it falls asleep
      gm.deleteAllGoalsBeyondIndex(-1, false);
      b.bio[Need.energy]!.setVal(0);
      add(b, Goal.Sleep, Priority.must, null, null, 1, 1, 0);
      break;
    case 3:                                               // it is sick
      gm.deleteAllGoalsBeyondIndex(-1, false);
      b.bio[Need.sickness]!.setVal(100);
      b.bio[Need.energy]!.setVal(25);
      b.detachSprites(NO_THROW, ANY_WAY);
      add(b, Goal.Emotional, Priority.must, null, null, Show.sick, 0, 0);
      return;
    case 4: add(b, Goal.Naughty, Priority.must); return;
    case 5: b.bio[Need.fleas]!.setVal(100); break;        // it itches
    case 6: add(b, Goal.Insanity, Priority.must); return;
  }
  if (!calmly) add(b, Goal.Emotional, Priority.must, null, null, Show.delight, 0, -1);
}
