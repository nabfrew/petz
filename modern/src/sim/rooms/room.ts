// What a room is: the scenes of the game, from the Kitchen to the Wild West, and the short ways to the far ones.
//
// A room is made once, when a session starts, and is entered and left many times. Its toys, pets and pictures
// belong to the scene (src/sim/scene/), which goes from frame to frame; a room says what is special about it: its
// scenery (fire, windows, waves), what it puts in when somebody comes, its sounds and visitors.
import { draws, type Draws } from '@/sim/context';
import type { Filmstrip } from '@/sim/body/filmstrip';
import type { Point, Rect, Run, Sprite, SpriteVars } from '@/sim/mind/sprites';
import type { FilmPlayer, Io, Oberon, Registry, ToyRun, ToySprite } from '@/sim/toys/types';
import type { Drawn } from '@/sim/toys/moving';

/** A piece of scenery: a sprite that belongs to the room, with a strip of pictures. */
export interface Fixture extends Drawn {
  rect: Rect;
  strip: Filmstrip;
  player: FilmPlayer;
  frame: number;
  z: number;
  /** False: what it leaves behind when it moves is not painted over by itself. */
  xsErase?: boolean;
  vars: SpriteVars & { name: string; moved?: boolean; hosted?: (ToySprite | null)[] };
}

/** What a scene's file says, and what its pictures go by: `flags` (is the window open?) and `choices` (is there a band today?). */
interface SceneState { readonly product?: number; readonly flags: Record<string, boolean | number>; readonly choices: Record<string, unknown> }

export type RoomSession = NonNullable<Run['session']> & Oberon & {
  readonly reg: Registry;
  /** A number that no sprite has, from this one on. */
  newSessionId(from: number): number;
  /** In seconds. */
  timeNow(): number;
  /** Asks for a dialog. */
  pushRequest(kind: number, about?: unknown): void;
  readonly adptStrips?: unknown;
};

/** The scene as its room sees it. */
export interface RoomRun extends Omit<ToyRun, 'session' | 'sound' | 'props' | 'st' | 'sc'> {
  readonly session: RoomSession;
  readonly props: Record<string, Fixture>;
  readonly st: SceneState;
  readonly sc: { readonly sprites: { readonly id: string; readonly args?: number[]; readonly frame: { readonly group: string } }[] };
  /** Where the hand has just pressed its button; null in every other frame. */
  readonly mouse: Point | null;
  /** How often somebody has been here. */
  readonly visits: number;
  adpt?: { readonly s?: Sprite; areaGoToCode(): void; killPetz(): void } | null;
  sound(from: Sprite | null, index: number, loop: number | boolean, volume: number, pan: number, pitch: number): void;
  /** Makes a toy and puts it there; without a place it is in nothing yet. */
  makeToy(name: string, at?: Point): ToySprite;
  placeToy(t: ToySprite, x: number, y: number): void;
  /** Makes pieces of scenery now that the room makes itself (`later`): the sprites, then what they do. */
  makeTemp(ids: readonly string[]): void;
  makeProps(ids: readonly string[]): void;
  /** Deletes a sprite at once, wherever it is. */
  deleteAlpo(s: Sprite): void;
  loadToy(io: Io, name: string): Promise<void>;
}

/** What the scene, the pets and a quit ask of a piece of scenery; the names are the faithful version's. */
export interface SceneryCode {
  update(run: RoomRun, p: Fixture): void;
  click?(run: RoomRun, p: Fixture): void;
  runAlways?(run: RoomRun, p: Fixture): void;
  /** It burns, runs, stands open: pets notice. */
  getActive?(run: RoomRun, p: Fixture): boolean;
  /** Its picture has changed or moved. */
  propFixRects?(run: RoomRun, p: Fixture, all: boolean): void;
  /** What of it is kept when it goes: when the room is left, and at a quit. */
  saveProp?(ob: RoomSession, p: Fixture): void;
  /** The toys in it, when the room is left (before saveProp), and at a quit. */
  kill?(run: RoomRun, p: Fixture): void;
  saveShelf?(ob: RoomSession): void;
}
export type Scenery = new (run: RoomRun, p: Fixture) => SceneryCode;

/** The random numbers of a room for one use of them. */
export const roomDice = (run: RoomRun, use: string): Draws => draws(run, `room/${run.name}/${use}`);

export class Room {
  /** Its scenery, by the names in the scene's file: made anew for every visit, in this order. */
  static readonly scenery: Readonly<Record<string, Scenery>> = {};
  /** Of the scenery: what the file does not give away as made for every visit; and what the room makes itself, as it comes to it. */
  static readonly alsoMadeAnew: readonly string[] = [];
  static readonly later: readonly string[] = [];
  /** Of the scenery: what goes with the frame when the room is left, rather than at once. */
  static readonly goesLast: readonly string[] = [];
  /** Toys that its code may make, so that they are loaded ahead. */
  static readonly toys: readonly string[] = [];
  /** The pets that may come by. */
  static readonly visitors: readonly unknown[] | undefined = undefined;
  /** Loads what else its code needs. */
  static preload(_io: Io, _run: RoomRun): Promise<void> | void {}

  /** The session starts; the room is still empty. */
  constructor(protected readonly run: RoomRun) {}
  protected dice(use: string): Draws { return roomDice(this.run, use); }

  /** The session starts, and the room has its toys. */
  ready(): void {}
  /** Somebody comes: first this, then, when the room is on the screen, that. */
  enter(): void {}
  furnish(): void {}
  /** Everybody goes: first this, then, when the scenery is gone, that. */
  leave(): void {}
  clear(): void {}
  /** The toys that would go now if everybody went. */
  goingToys(): ToySprite[] { return []; }
  /** A frame, after everything in the room has had its own. */
  frame(): void {}
}
export type RoomKind = Omit<typeof Room, 'prototype'> & (new (run: RoomRun) => Room);
