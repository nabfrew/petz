// What a toy is, and what it needs of the scene and the session.
import type { SceneState } from '../stage/scene-file';
import type { Openness, Point, Rect, Run, Session, Sprite, SpriteVars, Thing } from '@/sim/mind/sprites';
import type { BodyState } from '@/sim/body/body-state';
import type { Filmstrip } from '@/sim/body/filmstrip';
import type { SurfaceMap } from './ground';
import type { BodyDrawer } from '../draw/drawer';
import type { Ledge } from './flight';
import type { BodyKits } from './toy-body';

/** Plays a strip: groups of frames wait in a row and are shown one frame at a time. */
export interface FilmPlayer {
  readonly strip: Filmstrip;
  /** The frame shown now, -1 before the first. */
  cur: number;
  /** The group that is shown. */
  readonly comment: string;
  /** It has been drawn: the next frame goes where that was, rather than to the middle of its rectangle. */
  shown: boolean;
  /** Nothing waits. */
  empty(): boolean;
  pushGroup(name: string): void;
  pushGroupIndex(first: number): void;
  pushFrame(frame: number): void;
  /** Drops what waits. `shown` as above. */
  reset(shown: boolean): void;
  jumpCut(frame: number): void;
}

/** The balls of a body as they are on the screen. */
export interface Balls { getCartesian(state: BodyState): { readonly balls: readonly (readonly number[])[]; readonly bbox: readonly number[] } }

/** A body of balls, as pets have (toy-body.ts). */
export interface BallBody {
  readonly vm: { nbs: BodyState; cbs: BodyState; readonly fudgers: { aimOff: unknown }[] };
  readonly xb: Balls;
  readonly drawer?: BodyDrawer;
  /** Where one of its balls is on the screen. */
  ballOffset(ball: number): Point;
  setDrawRect(rect: Rect): void;
  /** Turns it: tipped, turned, rolled; at once, or bit by bit. */
  setXyzRotation(tilt: number, turn: number, roll: number, now?: boolean): void;
  /** Has one of the numbers of its state (Channel) move there, or drift by so much. */
  aim(channel: number, to: number): void;
  drift(channel: number, by: number): void;
  setFudgerNow(channel: number, to: number): void;
  clearAimOffs(): void;
  /** A step of its scripts and of what is on its way. */
  popScriptLight(): void;
}

/** What a toy's sprite has in `vars` besides the record of state.ts. */
export interface ToyVars extends SpriteVars {
  adj: number[];
  /** Moved since its parts were last put in place. */
  moved?: boolean;
  /** The cursor's shape while the hand holds it, where that is not the one of its class. */
  grab_curs?: number;
  /** Where it lies: on the shelf of the case (its sprite), in another toy, in a pet's mouth. None of them: in the scene. */
  in_case?: Sprite | null;
  host_toy?: ToySprite | null;
  hostPet?: Sprite | null;
  /** While it is put into something, or taken out: what that is, and how open. */
  add_host?: string;
  rem_host?: string;
  rem_eopen?: Openness;
  /** Its name, where it is not the toy's: a treat of a box. */
  name?: string;
  /** Something says it was let go although nobody held it. */
  dropped?: boolean;
}

export interface ToySprite extends Sprite {
  /** What is to be done when it is deleted. */
  dlinks?: (() => void)[];
  toy: string;
  rect: Rect;
  /** Its depth in the scene; what is higher is drawn later. */
  z: number;
  /** Which class of its file it is: 0 the toy itself, others the things that come with it (a treat). */
  cls?: number;
  strip: Filmstrip | null;
  /** How it looks on a shelf. */
  away: Filmstrip | null;
  player: FilmPlayer | null;
  frame: number;
  /** Drawn as balls instead. */
  ballz?: BallBody;
  /** What takes other toys: whether it wants one (0 no, 1 no, but it is in the way, 2 yes), and takes it in. */
  dropTest?(run: ToyRun, t: ToySprite): number;
  moveInside?(run: ToyRun, t: ToySprite, by: Thing): void;
  /** It is to be drawn again; all of it. */
  xsDirty?: boolean;
  xsWhole?: boolean;
  /** It is drawn in every frame: a body; a number: so many things in it are. */
  xsAlways?: boolean | number;
  vars: ToyVars;
}

export type Io = { fetchBuf(path: string): Promise<ArrayBuffer>; [more: string]: unknown };

export interface Oberon {
  readonly case?: { readonly s: Sprite; fixRects(all: boolean): void } | null;
  readonly cribRun: ToyRun | null;
  readonly reg: Registry;
  readonly current: unknown;
  readonly startRect: Rect;
  /** The files of the player's own tunes. */
  readonly ownTunes?: () => readonly string[];
  readonly shl: { /** Counts frames. */ readonly frame?: number; /** The paint can whose colour the player is asked for. */ paintCan?: ToySprite | null; readonly wantsTips?: unknown; /** The player wants to hear sounds. */ readonly playsSounds?: unknown; clickedOn?: number; readonly saves?: unknown; readonly ending?: unknown; readonly fullGame?: unknown; readonly screenSaver?: unknown };
  alpoSoundInit?: boolean;
  runs(): ToyRun[];
  /** Asks the player something, when the frame is over. */
  pushRequest(what: number, about?: unknown): void;
}
/** What is kept between two games. */
export interface Registry { get<T>(key: string, unset: T): T; set(key: string, value: unknown): void; delete(key: string): void }

type Port = 'beh' | 'session' | 'crib' | 'area' | 'case' | 'vars' | 'sound' | 'shl' | 'dllNew' | 'initToy';
/** The scene, as toys use it. */
export interface ToyRun extends Omit<Run, Port> {
  readonly name: string;
  area: (Sprite | null)[];
  readonly crib: Sprite[];
  readonly beh: Record<string, ToyCode | null>;
  readonly session?: (Session & Oberon) | null;
  readonly case?: { readonly s: Sprite; readonly shelf?: unknown } | null;
  readonly vars: Run['vars'] & { sUserGrab?: Sprite | null; sUserStop?: number; sUserStopSprite?: Sprite; deadLedges?: Record<string, Rect> };
  readonly surface?: SurfaceMap | null;
  readonly ledges: Ledge[];
  /** What a scene of the player's own, or one of the game itself, answers. */
  readonly user?: (NonNullable<Run['user']> & { readonly physics2d?: boolean; readonly grow: readonly [left: number, top: number, right: number]; /** Which holes can be dug there (toys/dug.ts). */ holeAt?(x: number, y: number): string | undefined }) | null;
  readonly st: Partial<SceneState>;
  readonly shl?: Oberon['shl'];
  readonly toyKit: Map<string, unknown>;
  /** What bodies of balls are made of. */
  readonly toyBallz: BodyKits;
  readonly xstage?: { fixStage(s: Sprite): void } | null;
  /** The hand: where it is (null: never seen), whether it presses, and the same for the frames before, the newest first. */
  readonly cursor: Point | null;
  readonly button: boolean;
  readonly buttonPrev: boolean;
  readonly rhist: number[];
  readonly chist: Point[];
  /** The keys that are down, by their numbers under Windows. */
  readonly keysDown: ReadonlySet<number>;
  alpoSoundInit?: boolean;
  /** The time of day: hour, minute, second. */
  clock?(): readonly number[];
  cursorPoint(): Point;
  rand(): number;
  sound(sprite: Sprite, index: number, loop: boolean | number, volume: number, pan: number, pitch: number): void;
  /** Writes something down in the scene's log; some of it is what the pets and the sound listen to. */
  event(sprite: Sprite | null, what: string, ...more: unknown[]): void;
  inArea(s: Sprite): boolean;
  moveToArea(s: Sprite): void;
  moveToCrib(s: Sprite): void;
  areaRemove(s: Sprite): void;
  addInHost(s: Sprite): void;
  remInHost(s: Sprite): void;
  renumber(): void;
  /** The same for the sprites of this scene alone. */
  numberSprites(): void;
  updateFilmstripAndRect(s: Sprite): void;
  runAlwaysOne(s: Sprite): void;
  /** Makes a toy, or with an index what comes with it; it is in nothing yet. */
  dllNew(name: string, index?: number): ToySprite;
  initToy(t: ToySprite, first?: boolean): ToySprite;
  newPlayer(t: ToySprite): void;
  /** Puts a new toy into the scene, with its middle there. */
  placeToy(t: ToySprite, x: number, y: number): void;
  numberSprites(): void;
}

/**
 * The code of a toy: what the scene, the case, the hand and the pets ask of it. The names are the faithful version's,
 * whose toys and scenes call them and extend the classes that have them.
 */
export interface ToyCode {
  readonly brain?: unknown;
  /** A frame: the hand, then the clean-up before moving, then moving. */
  click?(run: ToyRun, t: ToySprite): void;
  runAlways?(run: ToyRun, t: ToySprite): void;
  update(run: ToyRun, t: ToySprite): void;
  foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void;
  fixRects(run: ToyRun, t: ToySprite, all: boolean): void;
  addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void;
  remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void;
  setUsed(run: ToyRun, t: ToySprite, who?: Thing): void;
  setVelocity(t: ToySprite, x: number, y: number): void;
  setShouldIBeDeleted(run: ToyRun, t: ToySprite): void;
  /** One step of the flight; letGo: it has just lost its hold. */
  doDefaultPhysics?(run: ToyRun, t: ToySprite, letGo: boolean): void;
  getAdj(t: ToySprite, attr: number): number;
  setAdj(t: ToySprite, attr: number, value: number): void;
  getGrabCurs(t: ToySprite): number;
  runClicksClicked(run: ToyRun, t: ToySprite): void;
  runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void;
  runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void;
  runUpdateGrabbed(run: ToyRun, t: ToySprite): void;
  /** Its speed as others see it, where that is not its own. */
  getSpeed?(run: ToyRun, t: Sprite): number;
  /** It is fixed to where it is. */
  getRooted?(run: ToyRun, t: Sprite): boolean;
  /** Stays inside the scene in a way of its own. */
  clipOverride?(run: ToyRun, t: ToySprite): void;
  /** What of it is in front of the head of a pet that has its nose in it. Without: it is drawn whole, behind and in front. */
  drawFrontItems?(run: ToyRun, t: ToySprite): [strip: Filmstrip, frame: number, left: number, top: number][];
  hostRemove?(run: ToyRun, t: ToySprite, child: Sprite, to?: ToyRun | null): void;
  /** The game ends; or it is deleted while the game goes on. */
  destroy?(ob: Oberon, run: ToyRun, t: ToySprite): void;
  freed?(ob: Oberon, run: ToyRun, t: ToySprite): void;
}
