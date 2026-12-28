// For petbrain.ts, which puts the mind together: what the hand does to a pet (pethand.js).
import type { Eyelids } from '../body/pet-fudge';
import { petDraws, type HandledPet, type Petting, type Tug } from '../mind/brain';
import type { GoalToken } from '../mind/goal-tokens';
import * as up from '../mind/pick-up';
import * as stroke from '../mind/petting';
import * as tug from '../mind/tugging';
import { theCase, type Point, type Rect, type Sprite, type Thing } from '../mind/sprites';
import { HandState, State, Trait, type Need } from '../mind/words';

type StateCode = (b: HandledPet, enter: boolean, exit: boolean) => void;

const STATES: Record<number, StateCode> = {
  [State.held]: up.held, [State.dropped]: up.dropped, [HandState.givesWay]: up.givesWay, [State.enterDoor]: up.entersDoor,
  [HandState.petted]: stroke.petted, [HandState.waitsForMore]: stroke.waitsForMore, [HandState.afterPetting]: stroke.afterPetting, [HandState.upset]: stroke.isUpset,
  [HandState.startsToHang]: tug.startsToHang, [HandState.isTugged]: tug.isTugged, [HandState.tugEnds]: tug.tugEnds,
};

const METHODS = {
  runClicks() { up.runClicks(this); },
  hitTest(rect: Rect, at: Point) { return stroke.hitTest(this, rect, at); },
  setZ(z: number) { this.depth = z; (this.pet.s as { z?: number }).z = z; },
  caseSprite() { return theCase(this.pet.run)?.s ?? null; },
  getGrabbing() { return this.heldBy; },
  setGrabbing(holder: Thing) { up.setGrabbing(this, holder); },
  alpoRunUpdate() { up.followHand(this); },
  setHoldPoint(x: number, y: number) { up.setHoldPoint(this, x, y); },
  alpoSetDrawPoint(x: number, y: number) { up.setDrawPoint(this, x, y); },
  userGrab() { return this.userGrabSprite; },
  /** How fast it is, from a push. */
  getSpeed() { return this.sprite.vars?.speed ?? 0; },

  handlePetting() { stroke.handlePetting(this); },
  whichBallBeingPet() { return stroke.pettedBall(this); },
  amIPetting() { return stroke.isPetted(this); },
  defuzzPet() { stroke.smoothFur(this); },
  gotPlayedWith() { stroke.playedWith(this); },
  handleRewarded4(sp1: Thing, sp2: Thing, trifle: unknown, told: unknown, really = false) { stroke.reward(this, sp1, sp2, trifle, told, really); },
  learnByReinforcement(about: GoalToken, good: unknown, trifle: unknown, told: unknown) { stroke.learn(this, about, good, trifle, told); },

  handleUserTugging() { tug.handleUserTugging(this); },
  cleanUpAfterTugging(goOn: number) { tug.endTug(this, !!goOn); },
  setCursorPosition(x: number, y: number) { tug.putCursor(this, x, y); },

  eyes(how: Eyelids | 'resetEyelids') { const { fudge } = this.vm; if (how === 'resetEyelids') fudge.resetEyelids(); else fudge.eyelids(how); },
  amINeverAfraid() { return this.getTraitValue2(this.sprite, Trait.confidence) === 100; },
  mapBiorhythmToRange(need: Need, from: number, to: number) {
    const share = this.getPetBiorhythm2(need) * 0.01;
    return to > from ? from + Math.trunc((to - from) * share) : to + Math.trunc((from - to) * (1 - share));
  },
  /** One of them, by chance; for the faithful version's modules only. */
  pickFrom(...list: number[]) { return list[petDraws(this, 'use').int(list.length)]!; },
} satisfies Record<string, unknown> & ThisType<HandledPet>;

/** These take the place of what the faithful version's brain has by the same name. */
const INSTEAD = new Set(['handleUserTugging', 'handlePetting', 'whichBallBeingPet', 'gotPlayedWith', 'getGrabbing', 'userGrab', 'amIPetting', 'cleanUpAfterTugging']);

/** What every pet starts with. (Nothing in these is written to in place.) */
const FIELDS = {
  heldBy: null, depthBefore: 0, shakenInHand: 0, motherId: -1, ledge: null, gripBall: -1, variant: 0, droppedOn: null, tooClose: null,
  tug: { toy: null, at: [0, 0], from: [0, 0], turned: 0 } as Tug,
};

export function installHand(brain: { prototype: object }, states: Record<number, StateCode> | null = null): void {
  const proto = brain.prototype as Record<string, unknown> & { runUpdate(): unknown };
  for (const [name, value] of Object.entries(METHODS)) if (INSTEAD.has(name) || !(name in proto)) Object.defineProperty(proto, name, { value, writable: true, configurable: true });
  Object.defineProperty(proto, 'userGrabSprite', {
    configurable: true,
    get(this: HandledPet) { return this.pet.run.vars.sUserGrab ?? null; },
    set(this: HandledPet, held: Sprite | null) { this.pet.run.vars.sUserGrab = held; },
  });
  // stroking changes its mood in place: every pet has its own
  Object.defineProperty(proto, 'petting', {
    configurable: true,
    get(this: HandledPet) { return this.petting = { moods: [], from: null, before: 0 }; },
    set(this: HandledPet, value: Petting) { Object.defineProperty(this, 'petting', { value, writable: true, enumerable: true, configurable: true }); },
  });
  for (const [name, value] of Object.entries(FIELDS)) if (!(name in proto)) proto[name] = value;
  const runUpdate = proto.runUpdate;
  proto.runUpdate = function (this: HandledPet) { up.followHand(this); return runUpdate.call(this); };
  if (states) Object.assign(states, STATES);
}
