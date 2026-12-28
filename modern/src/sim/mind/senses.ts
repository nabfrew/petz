// What every frame does to a pet before it goes on with its goals: it hears, looks around, is stroked,
// gets hungry and older, and feels.
import { drawBeside } from '../toys/holding';
import { timeNow } from '../pet/petinit';
import type { Brain } from './brain';
import { handleCaseEdge, isAtCase } from './case-edge';
import { EmotionManager } from './emotions';
import { brainOf, handleCatnipped, handleEvents, isTrainingTreat, pushEvent, pushEventToAllPetz } from './events';
import { GoalToken, nullIfNone, type MaybeNobody } from './goal-tokens';
import { Awareness, lookAround } from './noticing';
import { N_NEEDS, XBrain, actsAdult, growTo, handleNeeds, isInfant, isNewborn, loadNeeds } from './needs';
import { attributeOf, drawPoint, theCase, type Thing } from './sprites';
import { Age, Attr, Goal, Need, Priority, State, Type } from './words';

export function initSenses(b: Brain): void {
  Object.assign(b, {
    trick: -1, content: 0, sinceBirthday: 0, feelsIn: 70, bodyAge: -1, shownFatness: -1, knowsNothing: 0, numbSince: 0, shaken: 0, gotCatnip: 0, carriedBy: 0, catnip: null,
    glancesAt: null, lookedAt: null, wasDropped: 0, painted: 0, spokenTo: 0, justLetGo: 0, mindsCase: 1, atCaseEdge: 0, cameToCase: 0, letGoOf: null, tugged: 0,
    strokedBalls: [0, 0, 0], ruffled: [0, 0, 0], fellAsleep: 0, f4A79: 0, handPauses: 0, strokedSpot: 0, strokedInBasket: 0, about: null, number2: 0, toSort: 0,
    lastFoot: [0, 0], casePush: [0, 0], eventsQ: [], voice: [], fatness: null,
    awareness: new Awareness(), relaxedAt: b.timeNow(), emotions: new EmotionManager(),
    bio: Array.from({ length: N_NEEDS }, () => new XBrain(() => b.sm.clock())),
  });
  b.learnNewPetSprites();
  b.emotions.initEmotions(b);
  loadNeeds(b);
}

/** Up to its goals. False: that is all for this frame, it has only just come into a new scene. */
export function sense(b: Brain): boolean {
  b.framesOut++;
  b.painted = b.spokenTo = 0;
  b.shaken = Math.max(0, b.shaken - 1);
  if (b.gotCatnip) { b.gotCatnip = 0; handleCatnipped(b, false); }
  if (!b.shl.leftDown) b.justTaught = 0;
  if (b.letGoOf !== null) { drawBeside(b.letGoOf, null, -1); b.letGoOf = null; }
  handleEvents(b);
  if (b.settlesIn > 0) {
    if (--b.settlesIn === 0 && b.carryBaby()) {
      b.gm.addGoal(new GoalToken(Goal.CarryPet, Priority.must, null, nullIfNone(b.findPetByDependentId(b.babyId)), 1));
    }
    return false;
  }
  b.handleVoiceRecognition();
  b.handleMiscEnvironment();
  b.handleMiscLayering();
  lookAround(b);
  b.handleUserTugging();
  b.handlePetting();
  handleNeeds(b);
  handleEvents(b);
  return true;
}

/** At the end of the frame: a toy drawn in balls turns with the pet that holds it. */
function turnWhatItHolds(b: Brain): void {
  const held = b.getHangingSprite(), { run } = b.pet;
  b.wasDropped = 0;
  if (held === null || !held.ballz || attributeOf(held, Attr.type) !== Type.toy || attributeOf(held, Attr.body) !== 100) return;
  run.beh[held.id]?.alignToPet?.(run, held, b.sprite, b.sm.cur !== State.pickUp && b.sm.cur !== State.regrab, b.holdsBy === b.mapFromUBall(3), !!b.tugged);
}

const METHODS = {
  initSensors() { initSenses(this); },
  runSensorsPre() { return sense(this); },
  runEmotions() { this.emotions.updateEmotions(); },
  handleCaseZSort() { handleCaseEdge(this); },
  runSensorsTail() { turnWhatItHolds(this); },

  pushEvent(event: number, sp1: MaybeNobody, sp2: MaybeNobody) { pushEvent(this, event, sp1, sp2); },
  pushEventTo(pet: Thing, event: number, sp1: MaybeNobody, sp2: MaybeNobody) { brainOf(pet)?.pushEvent(event, sp1, sp2); },
  pushEventToAllPetz(event: number, sp1: MaybeNobody, sp2: MaybeNobody, except: Thing) { pushEventToAllPetz(this.pet.run, event, sp1, sp2, except); },
  handleCatnipped(calmly: boolean) { handleCatnipped(this, calmly); },
  isThisATrainableTreat(thing: Thing) { return isTrainingTreat(thing); },

  biorhythm(need: number) { return this.bio[need]!.getVal(); },
  getPetBiorhythm2(need: number) { return this.bio[need]!.getVal(); },
  setPetBiorhythm3(need: number, n: number) { this.bio[need]!.setVal(n); },
  loadPetBiorhythms() { loadNeeds(this); },
  getIsNewborn() { return isNewborn(this); },
  getIsInfant() { return isInfant(this); },
  getIsAdult() { return actsAdult(this); },
  updateLinezFileStuff() { growTo(this, this.bio[Need.age]!.getVal()); },
  initLinezFileStuff() { this.bodyAge = this.bio[Need.age]!.getVal(); growTo(this, this.bodyAge); },
  setFatness(looks: number, atOnce: boolean) { this.fatness = looks; this.pet.drawer?.xb.setFatness(looks, atOnce); },
  /** (Nothing: traits do not change, but the faithful version's modules say when they were to.) */
  incrementTraitValue3() {},
  decrementTraitValue3() {},

  emotionOf(emotion: number, about: Thing) { return this.emotions.getEmotionValueTowardsSprite(emotion, about); },
  getOverallEmotionValue(emotion: number) { return this.emotions.overall(emotion); },

  isSpriteJuxtaposedWithShelf1(thing: Thing, strictly: boolean) { return isAtCase(this, thing, strictly); },
  PORT_SAVED_BIO: { [Need.fatness]: 50, [Need.neglect]: 0, [Need.age]: Age.adult },
  PORT_MINUTES_SINCE_SAVE: 24 * 60,
} satisfies Record<string, unknown> & ThisType<Brain>;

/** Small things that the faithful version's modules ask of a brain, where they have no answer of their own. */
const ANSWERS = {
  /** The time in seconds; a pet that is only being made has no goals to ask. */
  timeNow() { return this.gm ? this.gm.clock() : timeNow(this.pet.run); },
  frame() { return this.shl.frame ?? this.framesOut; },
  shlByte(name: string) { return (this.shl as unknown as Record<string, unknown>)[name] ?? 0; },
  shl30() { return 1; },
  /** Chance from the faithful version's one stream: for its modules only. */
  percentChance(p: number) { return (this.rng.rand() >> 2) % 100 < p; },
  rand2(lo: number, hi: number) { return hi <= lo ? lo : lo + (this.rng.rand() >> 2) % (hi - lo + 1); },
  state() { return this.sm.cur; },
  getDependentId() { return this.babyId; },
  unported(what: string, ...details: unknown[]) { this.ev?.('unported', what, ...details); },
  lookAtSprite1(thing: Thing) { this.setHeadTracking(1, thing, 0, 2500, 0); },
  getDrawPoint() { return drawPoint(this.sprite); },
  getIfPawIsInAir(paw: number) { return !!this.pet.pawInAir?.(paw); },
  playSoundIndex(sound: number, loop: number, volume: number, pan: number, pitch: number) {
    const { run } = this.pet;
    this.pet.forwardEvents?.(run, this.sprite);            // what its script has played this frame goes first
    run.sound?.(this.sprite, sound, loop, volume, pan, pitch);
  },
  /** Where a pet can be stroked that is behind everything: the case, or the door of the Adoption Center. */
  pettingRect() { return (this.shl.place === 0 ? this.pet.run.adpt : theCase(this.pet.run))?.s?.rect ?? [0, 0, 0, 0]; },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installSenses(brain: { prototype: object }): void {
  const put = (name: string, value: unknown): void => { Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true }); };
  for (const [name, value] of Object.entries(METHODS)) put(name, value);
  for (const [name, value] of Object.entries(ANSWERS)) if (!(name in brain.prototype)) put(name, value);
}
