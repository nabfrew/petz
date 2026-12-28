// A scene that a player made with the original's Playscene Editor: a file "<name>.env", which players gave to each other.
// (The game's own scenes have the same ending, but are programs.)
//
// Numbers are of 4 bytes. A text is its length and its letters, up to the first 0; a file in it is a mark, its length
// and its bytes. Nothing in such a file is trusted: whoever reads past its end, or finds a number that cannot be, stops.
// All that is in it is kept, also what only the Editor asks for: scene-writer.ts writes the same file again.
import type { Point, Rect } from '../mind/sprites';

/** Why a file is no scene: a program (one of the game's own scenes), something else altogether, one of an Editor that is not known, or a scene that is not whole. */
export type SceneTrouble = 'program' | 'other' | 'version' | 'damaged';
export class UnreadableScene extends Error {
  constructor(readonly trouble: SceneTrouble, what: string) { super(what); }
}

/** The player drew it as a line from point to point. */
export interface Outline { readonly points: readonly Point[]; /** A byte after them; what it says is not known. */ readonly after: number }
/** What the ground is like, within an outline or everywhere else. */
export interface GroundKind {
  /** What prints feet leave (body/footsteps.ts), and what holes can be dug (0: none). */
  readonly foot: number;
  readonly hole: number;
  /** 0 to 100. */
  readonly bounce: number;
  /** The sounds of steps: one of them each time. */
  readonly sounds: readonly string[];
  /** Petz enjoy rolling there; plants can grow there (0: no). Nothing in the game asks for them. */
  readonly rolls: number;
  readonly grows: number;
}
/** What a place above the horizon is like: Petz like to watch it; things can be hung there (0: no). Nothing in the game asks for them. */
export interface WallKind { readonly watched: number; readonly hangs: number }
/** What happens when the player clicks: a sound, and a picture that comes or goes. */
export interface SwitchPlan extends Outline {
  /** The colour of its pictures that is not drawn (own-pictures.ts). */
  readonly clear: number;
  readonly sounds: readonly string[];
  /** 0: on and off by turns; 1: on while the button is held; 2: plays once. */
  readonly kind: number;
  readonly picture: { readonly rect: Rect; /** 0 to 100. */ readonly speed: number; /** Without any it counts as none. */ readonly names: readonly string[]; readonly frames: readonly Uint8Array[] } | null;
}
/** A picture that goes along a line now and then. */
export interface PasserPlan extends Outline {
  /** How fast it goes, how long it waits before it comes again, and how fast its pictures change: 0 to 100. */
  readonly speed: number;
  readonly pause: number;
  readonly pace: number;
  /** 0: there; 1: back; 2: by turns; 3: whichever. */
  readonly way: number;
  /** Its pictures are shown forwards and backwards. */
  readonly backAndForth: boolean;
  readonly clear: number;
  readonly names: readonly string[];
  readonly frames: readonly Uint8Array[];
}
export interface ScenePlan {
  /** Of the Editor that wrote it, a number of SCENE_VERSIONS. Each release of the original opens only files that have its own. */
  readonly version: number;
  /** Drawn at random when it was first saved: the Editor knows by it whether two files are the same scene. */
  readonly number: number;
  /** The name it was saved under. (In the game it is called what its file is called.) */
  readonly title: string;
  /** For editing it. The Editor has dialogs that ask for one, but nothing in it opens them: files made with it have none. */
  readonly password: string;
  /** A small picture of it, at most 32 pixels wide and high (own-pictures.ts: not a whole .bmp file), and the name of the file it was made from: with its path, as the background's. */
  readonly icon: Uint8Array | null;
  readonly iconFile: string;
  /** Two bytes of the Editor's own: the first is never anything but 0, the second says that the scene had been saved before. */
  readonly flag: number;
  readonly saved: number;
  /** The background: its name, how it is laid (own-pictures.ts), and its file. */
  readonly background: string;
  readonly layout: number;
  readonly picture: Uint8Array | null;
  readonly ground: GroundKind;
  readonly horizon: Outline;
  readonly ledges: readonly Outline[];
  readonly mouseHoles: readonly Outline[];
  readonly grounds: readonly (GroundKind & Outline)[];
  /** Above the horizon: everywhere, and within an outline. */
  readonly wall: WallKind;
  /** Who made it, and what he says about it. */
  readonly maker: string;
  readonly about: string;
  readonly above: readonly (WallKind & Outline)[];
  readonly switches: readonly SwitchPlan[];
  readonly passers: readonly PasserPlan[];
  /** Four lists of sounds that are heard now and then, and how often: 0 (very) to 100. */
  readonly timed: readonly (readonly string[])[];
  readonly rates: readonly number[];
  /** The sounds that are in the file, by their names without the folder. */
  readonly sounds: ReadonlyMap<string, Uint8Array>;
}

/** What the file is otherwise like is the same in both. (4.2 is Ubi Soft's, of 2002; the CDs have 4.0.) */
export const SCENE_VERSIONS = { '4.2': 0x44000004, '4.0': 0x44000007 } as const;
/** The original's folder for sounds. Their names have it before them where they are in the file, nowhere else: without it the game does not find them there. */
export const SOUND_FOLDER = '\\resource\\playscene editor\\';
export const bareName = (path: string): string => path.replace(/^.*[\\/]/s, '');
export const MADE_BY = 'Playscene Editor (c) 1999 PF. Magic / Mindscape / TLC / Mattel', FILE_MARK = 0x15aa7;
export const MORE = 'more', DONE = 'done';
/** No scene is so far away. */
const FAR = 100_000;

class Reader {
  private at = 0;
  private readonly view: DataView;
  constructor(private readonly file: Uint8Array) { this.view = new DataView(file.buffer, file.byteOffset, file.byteLength); }

  bytes(n: number): Uint8Array {
    if (n < 0 || n > this.file.length - this.at) throw new UnreadableScene('damaged', `the file ends too early (at ${this.at}, ${n} more wanted)`);
    this.at += n;
    return this.file.subarray(this.at - n, this.at);
  }
  number(): number { this.bytes(4); return this.view.getInt32(this.at - 4, true); }
  byte(): number { return this.bytes(1)[0]!; }
  text(): string {
    const all = this.bytes(this.number()), end = all.indexOf(0);
    let text = '';
    for (const c of end < 0 ? all : all.subarray(0, end)) text += String.fromCharCode(c);
    return text;
  }
  /** (However many it says: every one of them takes some bytes, so that this ends with the file.) */
  list<T>(one: () => T, n = this.number()): T[] {
    if (n < 0) throw new UnreadableScene('damaged', `a list of ${n}`);
    const all: T[] = [];
    for (let i = 0; i < n; i++) all.push(one());
    return all;
  }
  texts(): string[] { return this.list(() => this.text()); }
  fileInIt(): Uint8Array {
    if (this.number() !== FILE_MARK) throw new UnreadableScene('damaged', 'no file where one should be');
    return this.bytes(this.number());
  }
  files(): Uint8Array[] { return this.list(() => this.fileInIt()); }

  private coordinate(): number {
    const n = this.number();
    if (Math.abs(n) > FAR) throw new UnreadableScene('damaged', `a place at ${n}`);
    return n;
  }
  rect(): Rect { return [this.coordinate(), this.coordinate(), this.coordinate(), this.coordinate()]; }
  outline(): Outline {
    const points = this.list((): Point => [this.coordinate(), this.coordinate()]);
    return { points, after: this.byte() };
  }
  ground(): GroundKind {
    return { foot: this.number(), hole: this.number(), rolls: this.byte(), grows: this.byte(), bounce: this.number(), sounds: this.texts() };
  }
  wall(): WallKind { return { watched: this.byte(), hangs: this.byte() }; }
  switch(): SwitchPlan {
    const its = { ...this.outline(), clear: this.number(), sounds: this.texts(), kind: this.number() };
    if (!this.byte()) return { ...its, picture: null };
    return { ...its, picture: { rect: this.rect(), speed: this.number(), names: this.texts(), frames: this.files() } };
  }
  passer(): PasserPlan {
    return { ...this.outline(), speed: this.number(), pause: this.number(), way: this.number(), names: this.texts(), pace: this.number(), backAndForth: this.byte() !== 0, clear: this.number(), frames: this.files() };
  }
}

/** Whether it says that it is a scene; the rest may be damaged. */
export function isScene(file: Uint8Array): boolean {
  try { header(new Reader(file), file); return true; } catch { return false; }
}

function header(r: Reader, file: Uint8Array): number {
  if (file[0] === 0x4d && file[1] === 0x5a) throw new UnreadableScene('program', 'a program');
  let version = 0, by = '';
  try { version = r.number(); by = r.text(); } catch { /* too short to be one */ }
  if (by !== MADE_BY) throw new UnreadableScene('other', 'not made with the Playscene Editor');
  if (!Object.values<number>(SCENE_VERSIONS).includes(version)) throw new UnreadableScene('version', `made with a Playscene Editor that is not known (${version.toString(16)})`);
  return version;
}

export function readScene(file: Uint8Array): ScenePlan {
  const r = new Reader(file), outlines = (): Outline[] => r.list(() => r.outline());
  const version = header(r, file);
  const flag = r.byte(), password = r.text(), maker = r.text(), icon = r.byte() ? r.fileInIt() : null, about = r.text(), title = r.text(), number = r.number();
  const saved = r.byte(), iconFile = r.text(), background = r.text(), ground = r.ground(), wall = r.wall();
  const layout = r.number(), horizon = r.outline(), ledges = outlines(), mouseHoles = outlines();
  const grounds = r.list(() => ({ ...r.ground(), ...r.outline() })), above = r.list(() => ({ ...r.wall(), ...r.outline() }));
  const switches = r.list(() => r.switch()), passers = r.list(() => r.passer());
  const timed = r.list(() => r.texts(), 4), rates = r.list(() => r.number(), 4), picture = r.byte() ? r.fileInIt() : null;
  const sounds = new Map<string, Uint8Array>();
  for (;;) {
    const word = r.text();
    if (word === DONE) break;
    if (word !== MORE) throw new UnreadableScene('damaged', 'neither another sound nor the end');
    const name = r.text();
    // (no name: the original did not find the sound when it wrote the file)
    // (the folder is left out: scenes made here before 2026-12-28 have none. The first of a name counts, as in the original.)
    if (name) { const file = r.fileInIt(), bare = bareName(name); if (!sounds.has(bare)) sounds.set(bare, file); }
  }
  return { version, number, title, password, icon, iconFile, flag, saved, maker, about, background, layout, picture, ground, wall, horizon, ledges, mouseHoles, grounds, above, switches, passers, timed, rates, sounds };
}
