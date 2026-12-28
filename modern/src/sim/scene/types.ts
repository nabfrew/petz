// What a running scene is made of, and what it needs of the session it belongs to.
import type { SessionContext } from '../context';
import type { Filmstrip } from '../body/filmstrip';
import type { Brain } from '../mind/brain';
import type { CarryingCase, Rect, Sprite, SpriteVars } from '../mind/sprites';
import type { Condition as When, Piece, SceneFile as Things, SceneState, Shelf } from '../stage/scene-file';
import type { Stage } from '../stage/stage';
import type { Tip } from '../session/tips';
import type { Drawn } from '../toys/moving';
import type { Oberon, Registry, ToySprite } from '../toys/types';
import type { Film } from './film';
import type { Pointer, PointerShell } from './pointer';
import type { Scene } from './scene';

export type { When };
export type Io = { fetchBuf(path: string): Promise<ArrayBuffer>; fetchJson(path: string): Promise<unknown>; readonly manifest?: Record<string, string[]>; [more: string]: unknown };
export type { SceneState };

/** Something in a scene: scenery, a toy, a pet, a mouse, the case. */
export interface SceneSprite extends Drawn {
  rect: Rect;
  z: number;
  strip?: Filmstrip | null;
  player?: Film | null;
  frame?: number;
  flag?: boolean;
  draw?: Piece[] | null;
  shelf?: Shelf | null;
  /** Never in front of a pet: it is drawn with the background. */
  stacked?: boolean;
  /** A mouse. */
  mouseObj?: { resetMouse(): void; setGrabbing(by: null): void };
  /** What is to be done when it is deleted. */
  dlinks?: (() => void)[];
  vars: SpriteVars & Record<string, unknown>;
}

/** What a scene asks of the code of a sprite; none of them has all of it. */
export interface SpriteCode {
  readonly brain?: Brain | null;
  readonly s?: Sprite;
  click?(run: Scene, s: SceneSprite): void;
  runAlways?(run: Scene, s: SceneSprite): void;
  update?(run: Scene, s: SceneSprite): void;
  fixRects?(run: Scene, s: SceneSprite, all: boolean): void;
  propFixRects?(run: Scene, s: SceneSprite, all: boolean): void;
  addInHostExtra?(run: Scene, s: SceneSprite, openness: number): void;
  remInHostExtra?(run: Scene, s: SceneSprite, grabbed: null, resting: null): void;
  kill?(run: Scene, s: SceneSprite): void;
  saveProp?(session: SceneSession, s: SceneSprite): void;
  freed?(session: SceneSession, run: Scene, s: SceneSprite): void;
}

type ThingFile = NonNullable<Things['sprites']>[number] & {
  readonly class?: string;
  /** Which of the original's functions made it: some scenery is made anew for every visit. */
  readonly created?: string;
  /** What it is to the pets: its kind, its other properties, its name. */
  readonly alpo?: { readonly etype: number; readonly adj?: [attr: number, value: number][]; readonly name: string };
};
/** A scene's file (scenes/<name>.json). */
export interface SceneFile extends Omit<Things, 'sprites'> {
  readonly background: string;
  readonly sprites?: ThingFile[];
  readonly ledges?: { readonly rect: Rect; readonly when?: When }[];
  readonly toys?: { readonly name: string; readonly at: [number, number]; readonly when?: When }[];
}

/** An entry of a toy's file as it is loaded: its pictures and the code of what is in it. */
export interface ToyKit {
  readonly strip: Filmstrip | null;
  readonly away: Filmstrip | null;
  readonly Cls: ToyClass;
  /** What comes with it (a treat of a box), from 1 on. */
  readonly classes: Record<number, ToyClass>;
  /** Its tips, for each of these. */
  readonly bevents: readonly (readonly Tip[])[];
}
export interface ToyClass {
  new (run: never, t: ToySprite): ToyCodeMade;
  preload?(io: Io, run: never, name: string): Promise<unknown> | void;
  nameOf?(index: number): string;
  /** The looks of its body, if it is one of balls. */
  LNZ?: string;
}
/** A toy's code, with what is asked of it while the toy is made. */
export interface ToyCodeMade extends SpriteCode {
  initResources(run: unknown, t: ToySprite): void;
  initExtra(run: unknown, t: ToySprite, first: boolean): void;
  initHostStuff(run: unknown, t: ToySprite): void;
  /** Clothes have more to do when all the rest is done. */
  initToyAfter?(run: unknown, t: ToySprite, first: boolean): void;
  drawItems?(run: unknown, t: ToySprite): unknown;
}

/** The session, as far as its scenes go. */
export type SceneSession = SessionContext & {
  readonly rng: { rand(): number };
  readonly tick: number;
  readonly events: SceneEvent[];
  readonly statics: Record<string, unknown>;
  readonly pointer: Pointer;
  readonly keysDown: Set<number>;
  readonly shl: PointerShell & Oberon['shl'] & { readonly product: number; onlyInFront?: unknown };
  readonly reg: Registry;
  readonly crib: SceneSprite[];
  /** All of its scenes, and where the case's toys belong. */
  readonly sidRuns: Scene[];
  readonly cribRun: Scene | null;
  readonly current: { readonly name: string; readonly run: Scene | null } | null;
  readonly run: Scene;
  /** How large all places are but the Desktop and the screen saver. */
  readonly windowSize?: readonly [w: number, h: number];
  readonly xstage: Stage | null;
  readonly case: (CarryingCase & { fixRects(on: boolean): void }) | null;
  readonly mice?: { spriteFreed(gone: Sprite): void }[] | null;
  readonly banner?: { areaRunUpdate(run: Scene): void } | null;
  /** The numbers sprites were given in the order they were made. */
  alpoN?: number;
  runs(): Scene[];
  allPets(): Brain[];
  newSessionId(from: number): number;
  kitOf(name: string): ToyKit | undefined;
  /** A frame, without what the shell does around it. */
  step(): boolean;
};

/** Written down as it happens: when, about whom (its id), what, and more about it. Sounds, pets and tests read it. */
export type SceneEvent = [tick: number, id: string | null, what: string, args: unknown[]];
