// What the headless runner needs from an engine. The faithful version's engine is the first implementation
// (port-adapter.ts); a rewritten engine gets its own, and the recorder, the scripts and the
// statistics then measure both in the same way. Nothing outside an adapter may look inside an
// engine. Each member's comment is its definition: an adapter that cannot follow it exactly must
// say so, because a difference in what is counted looks like a difference in behaviour.

import type { Goal } from '@/sim/mind/words';
import { frameMs, type Pace } from '@/core/pace';

/** A game frame is what the original did per timer message, whose distance is the pace's. */
export const framesPerHour = (pace?: Pace): number => 3_600_000 / frameMs(pace);

/** The slowly changing values of a pet, each 0..100. */
export const NEEDS = ['energy', 'fullness', 'fatness', 'sickness', 'catnip', 'fleas', 'love', 'neglect', 'age'] as const;
export type Need = (typeof NEEDS)[number];
/** The feelings a pet can have towards something, each 0..100 (0: not felt). */
export const MOODS = ['happy', 'sad', 'angry', 'craving', 'afraid', 'jealous', 'ashamed'] as const;
export type Mood = (typeof MOODS)[number];

export interface PetSpec {
  /** The breed as the game names it: 'Calico', 'Great Dane', 'B+W Shorthair'. */
  readonly breed: string;
  /** Its name; default 'Pet1', 'Pet2'. */
  readonly name?: string;
  /** Its age value when the session starts, 12 (just adopted) .. 100. Default 12. */
  readonly age?: number;
  /** Test setup: needs set when the pet first enters the scene. */
  readonly needs?: Partial<Record<Need, number>>;
}

export interface SessionSpec {
  /** Everything random in the session follows from this, the pets' own traits included. */
  readonly seed: number;
  /**
   * The version whose frames are played: '4.0' (30 ms, the default) or '4.2' (50 ms). The engine's clock
   * goes by it. Runs of different paces are different games: compare one only with itself.
   */
  readonly pace?: Pace;
  /** 'port' (the default): the faithful version's behaviour, its bugs included. 'game': with the fixes the game has. */
  readonly rules?: 'port' | 'game';
  /** The clock when the session starts, seconds since 1970, taken as local time. */
  readonly startTime?: number;
  /** The area the session starts in, as the Go To menu names it. Default 'Family Room'. */
  readonly area?: string;
  /** The adopted pets: they come out of the carrying case at the start. At most two. */
  readonly pets: readonly PetSpec[];
  /** Test setup: the second pet is the first one's baby, from when both are in play (give it the age of one: `needs: { age: 2 }`). */
  readonly family?: boolean;
  /**
   * Test setup: at frame `at` this pet (its place in `pets`) takes up a goal at once, with a toy of the scene if it is about one, or (`baby`)
   * because the baby it looks after asks for it; or with another pet: `them`, its place in `pets`, or true for the other one, whose part it is
   * to join in. `how`: what else the goal is told. For what pets do too seldom to wait for.
   */
  readonly orders?: readonly { readonly at: number; readonly pet: number; readonly goal: keyof typeof Goal; readonly toy?: string; readonly baby?: true; readonly them?: number | true;
    readonly how?: { readonly order?: number; readonly order2?: number; readonly order3?: number } }[];
  /** Test setup: toys put into the starting area before the first frame, by name and centre. */
  readonly toys?: readonly { readonly toy: string; readonly at: readonly [number, number] }[];
  /**
   * Test setup, for two pets of a kind: once adopted they are led to mate, the first as the mother, whatever they feel
   * for each other. The session starts when the litter is due, a day after `startTime`: she comes in, and gives birth.
   */
  readonly litter?: boolean;
  /** The computer's screen, and as much of it as no task bar covers: for the screen saver and the Desktop. */
  readonly desktop?: readonly [screen: readonly [number, number], work: readonly [number, number]];
  /** What the player has chosen before, by its names in the registry. */
  readonly options?: Readonly<Record<string, string | number>>;
  /** Somebody listens to what the player says: needed for `say`. */
  readonly listens?: boolean;
  /** Two scenes that a player made are installed, 'Made Up_Meadow' and 'Made Up Room' (made-up-scenes.ts). */
  readonly ownScenes?: boolean;
  /**
   * Also draw the picture of every frame. Off by default, and slower. It must not change how pets
   * behave (scripts/play-sanity.mjs checks), though the same seed may give another session.
   */
  readonly draw?: boolean;
  /** With `draw`: also draw pets sharp, at so many pixels to one of the game's. The game must not notice it at all. */
  readonly sharp?: number;
}

export interface PetView {
  /** The same value for the same pet during the whole session. */
  readonly key: string;
  readonly name: string;
  readonly breed: string;
  readonly species: 'cat' | 'dog';
  /** Its place in SessionSpec.pets, or -1 (a visitor, a host, a baby). */
  readonly index: number;
  /** In the current area and out of the carrying case. Only such frames are counted. */
  readonly inPlay: boolean;
  /** The goal the pet is pursuing at the end of the frame: the one on top of its goals. */
  readonly goal: string | null;
  /** The state (what the body is doing: walking, held, sleeping...) at the end of the frame. */
  readonly state: string;
  /** The whole-body animation playing at the end of the frame, e.g. 'cat 330'; null: none. */
  readonly action: string | null;
  /** How many frames of that animation have been shown: goes down when it starts again. */
  readonly actionFrame: number;
  /** The sprite's rectangle: left, top, right, bottom. */
  readonly rect: Rect;
  need(n: Need): number;
  /** The strongest value the pet feels of this mood, towards anything. */
  mood(m: Mood): number;
}

export type Rect = readonly [number, number, number, number];

export interface DialogView {
  /** 'dialog', 'message' or 'menu'. */
  readonly kind: string;
  /** The dialog's number in the game's resources, where it has one. */
  readonly id: number | null;
  readonly text: string | null;
  readonly items: readonly { readonly id: number; readonly text: string }[];
}

export type FrameEvent =
  /** A pet started a goal: counted once when it is first pursued, not when it is resumed. */
  | { readonly type: 'goal'; readonly pet: string; readonly goal: string }
  /** A pet's state machine entered a state (also the same one again). */
  | { readonly type: 'state'; readonly pet: string; readonly state: string }
  /** A sound was started (a loop counts once). `pet`: the pet that made it, else null. */
  | { readonly type: 'sound'; readonly pet: string | null; readonly source: string; readonly sound: string }
  /** A pet's file was written. */
  | { readonly type: 'saved'; readonly name: string }
  /** Anything the engine reports as missing or faulty. */
  | { readonly type: 'note'; readonly note: string };

export interface FrameResult {
  /** False: game time stood still (a dialog's opening, a change of area). */
  readonly advanced: boolean;
  readonly events: readonly FrameEvent[];
}

/** twice: the second press of a double click, which counts as no press. */
export type PointerOp = 'move' | 'press' | 'release' | 'twice';

export interface EngineSession {
  /** One timer message: input is seen by the next step. */
  step(): FrameResult;
  /** Work that cannot be done inside a frame (loading). Awaited before each step when not null. */
  prepare(): Promise<void> | null;
  readonly area: string;
  /** Every pet that exists, in a stable order. */
  pets(): readonly PetView[];
  /** All there is to the looks of the pets, mice and toys that have a body of balls, as one text: for comparing two engines exactly. */
  bodies(): string;
  /** The picture as it is shown, a colour number for each pixel. Without `draw` nobody is in it. */
  picture(): Uint8Array;
  readonly dialog: DialogView | null;
  /** Where a sprite of the current area is: a pet by its name, a toy by its game name. */
  locate(name: string): Rect | null;
  pointer(op: PointerOp, x: number, y: number, button: 'left' | 'right'): void;
  /** A key goes down, by its Windows key code. */
  key(code: number): void;
  /** The game's window comes to the front (or goes). */
  activate(on: boolean): void;
  /** A menu command by its number (the game's WM_COMMAND ids). False: refused, a dialog is up. */
  command(id: number): boolean;
  /** Go straight to an area by name, without the travel scene. */
  goTo(area: string): void;
  answer(value: unknown): void;
  /** The player says this (a word the game knows, a name, or something else), or it is so loud (0 to 10). */
  say(what: string | number): void;
  /** Test setup: set a need of the adopted pet `index`. */
  setNeed(index: number, need: Need, value: number): void;
  /** Leave the game as the player would: the pets are saved. Returns what happened meanwhile. */
  quit(): readonly FrameEvent[];
  /** All that is saved, by its name, each value as a text or as the sum of its bytes: for comparing two engines exactly. */
  kept(): Record<string, string>;
}

export interface EngineAdapter {
  readonly name: string;
  /** Which version of it was measured (a commit). */
  readonly version: string;
  createSession(spec: SessionSpec): Promise<EngineSession>;
}
