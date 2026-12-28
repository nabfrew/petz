// How the mind moves the body: it puts it into a state, hands its scripts a movement, turns its head and makes it
// sound. Movements go by numbers that cats and dogs share (words.ts, Move); each species has its own scripts for them.
import { Channel } from '../body/fudgers';
import { NO_SPRITE } from '../body/env';
import { Reset } from '../body/script-player';
import { petDraws, type Brain } from './brain';
import { CURSOR, type Sprite, type Thing } from './sprites';
import { Attr, Move, Need, Species, State } from './words';

/** By species and Move: the script. From the first of its breed's on, a breed has its own. */
export interface MoveTables {
  readonly uaCat: readonly number[];
  readonly uaDog: readonly number[];
  readonly breed: readonly number[];
  /** By Voice: the movement that makes the sound, of a young one and of a grown one. */
  readonly petSound: readonly (readonly [young: number, grown: number])[];
}
const FIRST_OF_BREED = 620, END_OF_BREED = 728;
/** Scripts from here on have been added to the body's own by a toy or a scene. */
export const FIRST_ADDED = 100000;
/** What it does for want of a movement. */
const FALLBACK = { cat: 330, dog: 273 } as const;

/** The usual speed of its head. */
const HEAD_RATE = 2500;
/** Sounds that break off what is played on top of the movement; others wait for a better moment. */
const PRESSING_SOUNDS = [2, 17, 24, 30, 32];
/** In these a pet hangs or lies askew. */
const ASKEW: readonly number[] = [State.held, State.dropped, State.droppedInBasket, State.snagHanging];

/** Turns the body upright again, unless it goes into a state where it is to hang. */
function standUp(b: Brain, state: number): void {
  const { tilt, roll } = b.vm.nbs;
  if (ASKEW.includes(state) || (!tilt && !roll)) return;
  b.vm.swing = null;
  for (const [channel, angle] of [[Channel.Tilt, tilt], [Channel.Roll, roll]] as const) {
    if (!angle) continue;
    const fudger = b.vm.fudge.fudgers[channel]!;
    fudger.setupAlign(0);
    fudger.alignOverStepsGo(5);
  }
}

/** Pushes one of the species' own scripts, if it is there. */
function pushOwn(b: Brain, species: number, action: number): void {
  if (b.adjSpecies !== species) return;
  const { actions, dlActions } = b.vm, there = (action >= 0 && action < actions.length) || (action >= FIRST_ADDED && action < FIRST_ADDED + dlActions.length);
  b.vm.pushStoredAction(there ? action : b.mapFromUAction(Move.stand), -1);
}

/** Before one of the species' own scripts is played: that is no Move. */
function getReady(b: Brain, busy: unknown): void {
  b.variant = busy ? 1 : 0;
  b.resetStack(Reset.AfterAction, 5);
  b.move = 0;
}

/** A young pet that is nearly grown sounds like either; cats keep the voice longer. */
function soundsGrown(b: Brain): boolean {
  const age = b.getPetBiorhythm2(Need.age), cat = b.getAdjValue(Attr.species) === Species.cat, chance = petDraws(b, 'voice');
  const soft = cat && b.vm.env.shl30 !== 0, from = soft ? 12 : 30, to = cat ? 30 : 42;
  if (age < from) return false;
  return age > to || chance.percent(Math.trunc((age - from) * 100 / Math.max(to - from, 1))) || (soft && chance.percent(50));
}

const METHODS = {
  newState(state: number) {
    this.ev?.('newState', state);                          // (noted)
    this.sm.baseNewState(state);
    standUp(this, state);
  },
  popScript() {
    const result = this.vm.petPopScript(this.pet.run.tick);
    return [result === null, result ?? 0] as [boolean, number];
  },
  cued(cue: number) { return ((this.vm.cueMain >>> cue) & 1) !== 0; },
  setPlanStepStatus(status: number) { this.gm?.setPlanStepStatus(status); },
  resetStack(kind: number, keep: number) { this.vm.resetStack(kind, keep); },
  mapFromUBall(ball: number) { return this.pet.mapFromUBall(ball); },

  /** The script for a Move, -1 when the species has none. */
  mapFromUAction(move: number) {
    // no movement at all: a dog then does nothing (a cat is not asked, goals/face-to-face.ts)
    if (move === -1 && this.adjSpecies !== Species.cat) return 0;
    const { uaCat, uaDog, breed } = this.moves;
    return (move >= FIRST_OF_BREED && move < END_OF_BREED ? breed[move - FIRST_OF_BREED] : (this.adjSpecies === Species.cat ? uaCat : uaDog)[move])!;
  },
  pushUAction(move: number) {
    const action = this.mapFromUAction(move);
    this.vm.pushStoredAction(action !== -1 ? action : this.adjSpecies === Species.cat ? FALLBACK.cat : FALLBACK.dog, -1);
  },
  pushCatAction(action: number) { pushOwn(this, Species.cat, action); },
  pushDogAction(action: number) { pushOwn(this, Species.dog, action); },
  pushLayeredUAction(move: number, times: number, layer: number) {
    const action = this.mapFromUAction(move);
    if (action !== -1) this.vm.pushLayeredAction(action, -1, times, layer, -1);
  },

  /** Plays a movement to its end (goals/metascript.ts), about one or two sprites. busy: as mayLook. forget: what was still to come. */
  playUAction4(move: number, busy: unknown, first: Thing, second: Thing, forget: boolean) {
    this.move = move;
    this.about = first;
    this.other = second;
    this.variant = busy ? 1 : 0;
    if (forget) this.resetStack(Reset.AfterAction, 5);
    this.newState(State.metascript);
  },
  playCatAction4(action: number, busy: unknown, first: Thing, second: Thing) {
    getReady(this, busy);
    this.about = first;
    this.other = second;
    this.pushCatAction(action);
    this.newState(State.metascript);
  },
  /** (what it was last about stays) */
  playDogAction4(action: number, busy: unknown) {
    getReady(this, busy);
    this.pushDogAction(action);
    this.newState(State.metascript);
  },

  mapAndPlayPetSound(sound: number) {
    if (this.vm.layeredFramesRemaining(0) > 0) {
      if (!PRESSING_SOUNDS.includes(sound)) return;
      this.vm.resetLayeredAction(0);
    }
    const grown = this.vm.handleCallbacks(1, 0) !== 0, pair = sound >= 1 ? this.moves.petSound[sound] : undefined;
    this.pushLayeredUAction(pair?.[grown ? 1 : 0] ?? 0, 1, 0);
  },
  canISoundAdult() { return soundsGrown(this); },

  // ---- where it looks
  setHeadTracking(on: unknown, thing: Thing, mode: number, rate: number, eyesOnly: unknown) {
    this.vm.fudge?.setHeadTracking(!!on, on ? thing === CURSOR ? CURSOR : (thing as Sprite | null) ?? NO_SPRITE : null, mode, rate, !!eyesOnly);
  },
  lookAt(thing: Thing) { if (thing === CURSOR) this.lookAtUser(); else this.setHeadTracking(1, thing, 0, HEAD_RATE, 0); },
  lookAtUser() {
    this.lookForward();
    this.vm.fudge?.headToUser();
    this.vm.lookMode = 2;
  },
  lookForward() { this.setHeadTracking(0, null, 0, HEAD_RATE, 0); },
  lookAtRandomPoint() {
    this.lookForward();
    const [left, top, right, bottom] = this.getSpriteDrawRect1(this.sprite), chance = petDraws(this, 'look');
    const x = left + chance.int((right - left) || 1);
    this.vm.fudge?.setHeadTarget([x, top + chance.int((bottom - top) || 1)], 0);
  },

  /** Its plan has worked: that is its own reward. (Nobody found counts as somebody here.) */
  handleRewarded(by: Thing) { this.handleRewarded4(by, null, true, false, by === null && this.gm.activeGoalToken().sp1Null); },
} satisfies Record<string, unknown> & ThisType<Brain & { readonly moves: MoveTables }>;

/** What the body itself keeps: the way it will be turned next, what it looks at, scripts that were added to its own. */
const BODY: PropertyDescriptorMap & ThisType<Brain> = {
  rotation: { get() { return this.vm.nbs.rot; }, set(v: number) { this.vm.nbs.rot = v; } },
  eyesOn: { get() { return this.vm.tracked; }, set(v: Sprite | null) { this.vm.tracked = v; } },
  scripts: { get() { return this.vm.dlCount; }, set(v: number) { this.vm.dlCount = v; } },
  scriptMayEnd: { get() { return this.vm.dlSafe; }, set(v: number) { this.vm.dlSafe = v; } },
  scriptEnds: { get() { return this.vm.dlRemove; }, set(v: number) { this.vm.dlRemove = v; } },
};

export function installGestures(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  for (const [name, both] of Object.entries(BODY)) Object.defineProperty(brain.prototype, name, { ...both, configurable: true });
}
