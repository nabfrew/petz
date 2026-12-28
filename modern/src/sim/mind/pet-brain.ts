// The mind of a pet, put together: what it knows of itself, and what it goes through every frame. What it can do is in
// the other files here; pet/petbrain.ts joins them.
import type { PetBody } from './sprites';
import { CURSOR } from './sprites';
import type { Brain } from './brain';
import { StateMachine, type BodyState } from './body-states';
import { newFidgets, type Fidgets } from './fidgets';
import { GoalManager } from './goal-manager';
import { dllState } from './goal-registry';
import { STATES, makeRegistry } from './repertoire';
import type { MoveTables } from './gestures';
import { timeGetTime } from '../math/petmath';
import { State } from './words';
import { PetzInfo } from '../pet/pet-record';
import { timeNow } from '../pet/petinit';
import { arrives } from './coming-out';

/** What every pet starts from. What the walk, the senses and the pet door need of their own they set themselves. */
const fresh = (): object => ({
  move: 0, about: null, other: null, variant: 0, noted: 0, notedToo: 0, mayLook: 0, happened: 0, earth: null, glancesAt: null, count: 0, region: [0, 0, 0, 0], place: [0, 0],
  adult: true, babyId: -1, toys: [], toHide: [], number2: 0,
  framesOut: 0, reach: 130, content: 0, drowsiness: 0, purring: 0, shaken: 0, gotCatnip: 0,
  poseNow: 0, depth: 0, hasEaten: 0, painted: 0, spokenTo: 0, fedUp: 0, justTaught: 0, settlesIn: 0, wasDropped: 0,
  carries: 0, holdsBy: -1, dockSpot: null, scriptGoal: -1, headsForCase: null, behindDoor: 0,
});

/** What the player's window is taken to be doing where there is none, in tests. */
const NO_SHELL = { screenSaver: 0, leftDown: 0, place: 2, dialogsOpen: 0 };
const isInSession = (b: Brain): boolean => !!(b.pet.run.session ?? b.pet.run.case);

export interface PetBrain extends Omit<Brain, 'gm' | 'sm'> { gm: GoalManager; readonly sm: StateMachine }
export class PetBrain {
  readonly fidgets: Fidgets = newFidgets();
  scoldedAt: number[] = [];
  strikes = 0;
  snubbedAt = 0;

  /** tables: its movements. */
  constructor(pet: PetBody, readonly moves: MoveTables & { readonly key?: string | null }, gm: GoalManager | null = null) {
    const self = this as unknown as Brain, { run } = pet, { env } = pet.vm;
    const own = { pet, vm: pet.vm, rng: run.rng, gm, sprite: pet.s, cursorSprite: CURSOR, adjSpecies: pet.species === 1 ? 0 : 1 };
    Object.assign(this, own, { sm: new StateMachine((begins, ends) => { this.dispatch(begins, ends); }) });
    self.initPersonality(moves.key ?? null);
    env.otherFn = () => self.getOtherSuitablePet();
    env.adultFn = () => self.canISoundAdult();
    const [left, top, right, bottom] = run.playpen ?? [0, 0, 0, 0];
    Object.assign(this, fresh(), {
      target: [((right - left) >> 1) + left, ((bottom - top) >> 1) + top],
      shl: isInSession(self) ? run.shl : { ...NO_SHELL },
      petzinfo: Object.assign(new PetzInfo(), { newDay: 0 }),
    });
    self.drawnWith = null;
    self.drawnHow = -1;
    self.caseInitFields();
    self.initLocomote();
    self.initSensors();
    self.initGoalExec();
  }

  /** It begins to live: it comes through the pet door, unless it was out already (`wasOut`), or this is a test without any. */
  start(clock: (() => number) | null = null, wasOut = false): void {
    const { run } = this.pet, now = clock ?? ((): number => timeNow(run));
    this.sm.clock = () => Math.trunc(timeGetTime(run) / 17);
    this.gm = new GoalManager(makeRegistry(), now);
    this.numbSince = now();
    this.gm.initGoalManager(this);
    if (isInSession(this) || this.pet.hostChar || this.shl.screenSaver) { arrives(this as never, wasOut); return; }
    this.sm.cur = State.exitDoor;
    this.gm.setGoalProcessing(true);
  }

  /** A frame: it takes in what happens, feels, decides, and its body goes on. */
  runUpdate(): void {
    if (!this.runSensorsPre()) return;
    this.runEmotions();
    this.gm.updateGoals();
    this.sm.updateState();
    this.handleCaseZSort();
    this.updateShiftSprite();
    this.runSensorsTail();
  }

  /** The body's state, or one that a scene, a toy or a breed has brought along. */
  dispatch(begins: boolean, ends: boolean): void {
    const run = STATES[this.sm.cur] ?? (dllState(this.pet.run, this.sm.cur)?.execute as BodyState | undefined);
    run?.(this, begins, ends);
  }
}
