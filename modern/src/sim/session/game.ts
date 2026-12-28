// A session of the game, from its start (starting.ts) to its quit: all its places, the pets of the player, what is kept,
// and the frame.
//
// A frame is a step of the scene the player is in; every other one stands still. What the player is asked is in
// asking.ts, going from place to place in travel.ts, how pets come and go in pets.ts. The faithful version's modules know this
// object as their Oberon: the names of what they use are theirs.
import '../pet/petbrain';                                // (first: see scene/loading.ts)
import * as Files from '../files/household-files';
import { soundOfCursor } from '../scene/cursor';
import type { Heart } from '../scene/heart';
import { seeToFamily } from '../family/mother-and-baby';
import { comeFromOutside } from '../mind/goals/passing-through';
import { callPet, whoComesOut } from '../keeping/calling-pets';
import type { Fixes } from '@/core/fixes';
import { PORT_NEGLECT, type Neglect } from '@/core/neglect';
import type { FileMap } from '@/platform/storage';
import type { Label } from '../clothes/outfit';
import type { Hearing } from '../hearing/hearing';
import type { BreedLibrary } from '../family/breed-library';
import type { SessionContext, Streams } from '../context';
import { saveAll } from '../keeping/records';
import { rememberPetsOut } from '../keeping/pets-out';
import { pushEventToAllPetz } from '../mind/events';
import type { Rect, Sprite } from '../mind/sprites';
import type { Mouse } from '../mice/mouse';
import { Pointer } from '../scene/pointer';
import type { DecodePicture } from '../rooms/own-pictures';
import type { BoardStrips } from '../rooms/adoption-board';
import type { Scene } from '../scene/scene';
import type { SceneEvent, SceneSprite, ToyKit } from '../scene/types';
import { NO_SCENE, type Stage } from '../stage/stage';
import { EndOfGame } from '../mind/goals/screen-saver';
import type { Registry } from '../toys/types';
import { Asking, type Task } from './asking';
import { carryOut } from './commands';
import type { Downloads } from './installed';
import type { MenuBar } from './menu-bar';
import type { SaverOptions } from './options';
import type { SlideShow } from './screen-saver';
import * as Pets from './pets';
import type { Entry, Pet } from './pets';
import { lookWhoIsHere, photoButton, takePhoto, type Photo, type PhotoDialog } from './photo';
import type { Place } from './place';
import type { TipsBar } from './tips-bar';
import * as Travel from './travel';
import type { Wallpaper } from './wallpaper';

const DAY_MS = 86_400_000;
/** The day of the year, counted from 0. */
export function yday(time: number): number {
  const d = new Date(time * 1000);
  return Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY_MS);
}

/** Commands from this one to that one are the player's pets. */
const FIRST_PET = 3000, LAST_PET = 3999;
/** From here on sprites get numbers of their own. */
const SPRITES = 1000;

/** Sets up what a session is given; the rest is starting.ts's. */
export class Game extends Asking implements SessionContext {
  // ---- what it goes by
  frameMs!: number;
  fixes!: Fixes;
  neglect: Neglect = PORT_NEGLECT;
  ownTunes: () => readonly string[] = () => [];
  streams!: Streams;
  /** The faithful version's random numbers, for its modules. */
  rng!: { rand(): number; srand(seed: number): void };
  /** When it started: in seconds since 1970, and in milliseconds since the computer did. */
  now = 0;
  uptime = 0;
  /** Counts the frames. */
  tick = 0;
  /** How many seconds the clocks on the wall are ahead of UTC; null: there is no telling. */
  localAhead: ((time: number) => number) | null = null;
  /** An error ended the game: only the original does that, in the screen saver (OB-571). */
  ended = false;
  /** Everything that happened, to be heard and seen; whoever reads it takes away what is old. */
  readonly events: SceneEvent[] = [];
  /** What belongs to no object, by the names of the faithful version. */
  readonly statics: Record<string, unknown> = {};
  /** For tests: the pets have lived with all toys. */
  petsKnowToys = false;

  // ---- where everything comes from, and goes to
  io: any;
  manifest!: Record<string, string[]>;
  pal: any;
  itable: any;
  /** What is kept: the options and the toys, the pets' files, the player's pictures and photos. */
  reg!: Registry;
  store!: FileMap | Map<string, Uint8Array>;
  pictures!: FileMap | Map<string, Uint8Array>;
  /** Files of scenes that players made (own-scenes.ts), and who can read pictures that this engine cannot. */
  scenes: FileMap | Map<string, Uint8Array> = new Map();
  decodePicture: DecodePicture | null = null;
  storePix: FileMap | Map<string, Uint8Array> = new Map();
  /** Pets that ran away, that were given back; whose file cannot be read. */
  readonly storeRunaway = new Map<string, Uint8Array>();
  readonly storeReturned = new Map<string, Uint8Array>();
  readonly storeInvalid = new Map<string, Uint8Array>();
  /** Files that are known to be of the last kind. */
  unusable: ReadonlySet<string> = new Set();
  /** What is installed: breeds, toys, clothes, scenes. */
  downloads!: Downloads;
  geneticsLib!: BreedLibrary;
  adptStrips!: BoardStrips;

  // ---- the places
  areas: Place[] = [];
  /** (null while they are made: some ask whether the game has begun.) */
  current: Place = null!;
  /** Where to go before the next frame. */
  pending: Place | null = null;
  previous: Place | null = null;
  waiting = new Travel.Waiting();
  xstage!: Stage;
  /** The screen. */
  playpen: Rect = [0, 0, 1024, 768];
  startRect: Rect = [0, 0, 1024, 768];
  /** How large the game is where a place does not want it otherwise. On a web page: the pet's window. */
  windowSize: readonly [w: number, h: number] = [1024, 768];
  /** The computer's screen, and what no task bar covers of it (rooms/whole-screen.ts); null: nobody has said. */
  desk: { readonly screen: readonly [number, number]; readonly work: readonly [number, number] } | null = null;
  /** The colour in place of the desktop, which is not the game's to draw. */
  desktopFill = NO_SCENE;
  /** The mouse is not shown: the screen saver is on. Its Slide Show, while that is. */
  cursorHidden = false;
  slideShow: SlideShow | null = null;

  // ---- what goes along from place to place
  /** What is nowhere, and the scene all of that belongs to. */
  readonly crib: SceneSprite[] = [];
  cribRun: Scene | null = null;
  /** (The case, before it is anywhere, takes the session for its scene.) */
  readonly area: SceneSprite[] = [];
  case: any = null;
  heart!: Heart;
  banner!: TipsBar;
  /** Who the items of "Restore Original Colors" are for. */
  restorable: number[] = [];
  mice: Mouse[] | null = null;
  readonly pointer = new Pointer();
  readonly keysDown = new Set<number>();
  /** All scenes that have sprites, and the numbers of those that are in none. */
  readonly sidRuns: Scene[] = [];
  readonly moreSids = new Set<number>();
  alpoN?: number;

  // ---- the pets
  adopted: Entry[] = [];
  /** What is said to them. */
  voice!: Hearing;
  petSerial = 0;
  /** The files of a pet of these looks, loaded ahead; the class that is made of them; the looks of all that were made. */
  kitFor!: (looks: string) => any;
  PetSprite: any;
  readonly made: string[] = [];
  /** Loads what pets that are to be made will need: their looks (by the names of their kits), and what they wear. */
  loadAhead: (kits: readonly string[], worn: readonly Label[]) => Promise<void> = async () => {};
  /** Called when a pet is expecting: the looks of its young can be loaded. */
  expecting?: (mother: Pet) => void;

  // ---- the shell
  ssv!: SaverOptions;
  menubar!: MenuBar;
  /** The texts of the pages the game introduces itself with. */
  pageTexts!: ReadonlyMap<number, string>;
  /** The files there are, and the one that is picked. */
  wallpaperNames: readonly string[] = [];
  wallpaper: Wallpaper | null = null;
  loadBoxes: Task[] = [];
  /** The photo dialog while it is up, its picture, and whether the pets on it have changed. */
  photo: PhotoDialog | null = null;
  photoDib: Photo | null = null;
  photoPost = false;
  /** Its first questions are still open: no frame yet. */
  starting = false;
  private stamps = 0;

  // ---------------------------------------------------------------- time

  /** In seconds. */
  timeNow(): number { return this.now + Math.trunc(this.tick * this.frameMs / 1000); }
  /** A number that is different every time, never 0. */
  qpc(): number { return Number(BigInt.asUintN(32, BigInt(Math.trunc(this.now * 1000 + this.tick * this.frameMs)) * 3n + BigInt(++this.stamps))) || 1; }
  /** Local time, as the UTC of a date. */
  localtime(time: number): Date { return new Date((time + (this.localAhead?.(time) ?? 0)) * 1000); }
  /** Hours, minutes and seconds. */
  wallClock(): number[] { const d = this.localtime(this.timeNow()); return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]; }
  /** Day, month and year. */
  localDate(): number[] { const d = this.localtime(this.timeNow()); return [d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear()]; }

  // ---------------------------------------------------------------- the frame

  get run(): Scene { return this.current.run!; }
  get screen(): Uint8Array { return this.xstage.screen; }
  event(about: Pick<Sprite, 'id'> | null, what: string, ...more: unknown[]): void { this.events.push([this.tick, about?.id ?? null, what, more]); }

  /** A frame with all that goes on around it. False: nothing moved; null: there was none. */
  timerFrame(): boolean | null {
    if (this.starting) {
      if (this.tasks.length) return null;
      this.starting = false;
      this.shl.dialogsOpen = this.dlg.skipFrames = 0;
    }
    this.pressPhotoButton();
    this.dealWithPosted();
    if (this.dlg.skipFrames > 0) { this.dlg.skipFrames--; return null; }
    if (this.dlg.photoAsked && !this.dlg.photoOpen) {
      this.startTask(takePhoto(this, this.dlg.photoOf));
      if (!this.shl.movieMode) this.dlg.photoAsked = 0;
    }
    this.refreshPhoto();
    const ran = this.step();
    this.refreshPhoto();
    this.dealWithRequests();
    return ran;
  }
  private pressPhotoButton(): void {
    const { dlg } = this, button = dlg.photoPressed;
    if (button !== null && !this.tasks.length) {
      dlg.photoPressed = null;
      this.photoCommand(button, null, dlg.photoWithScene);
    }
  }
  private refreshPhoto(): void {
    if (!this.photoPost) return;
    this.photoPost = false;
    lookWhoIsHere(this);
  }

  step(): boolean {
    this.run.prepareDrawFrame();
    this.inFrame = true;
    try { return this.play(); } finally { this.inFrame = false; }
  }

  private play(): boolean {
    this.voice.forget();
    if (this.travel()) return false;
    this.shl.frame = ++this.tick;
    for (const run of this.runs()) run.tick = this.tick;
    this.somebodyComes();
    const seen = this.events.length;
    this.voice.tell();
    try { this.run.runFrame(); } catch (e) {
      if (!(e instanceof EndOfGame)) throw e;
      this.ended = true;
      return false;
    }
    this.voice.done();
    for (const [, , what, more] of this.events.slice(seen)) if (what === 'goToArea') this.goToAreaByName(String(more[0]).replace(/_/g, ' '));
    return true;
  }

  /** Now and then one of the pets comes to the door by itself. */
  private somebodyComes(): void {
    const { run } = this;
    Files.refreshEntries(this);
    whoComesOut(run as never, this.shl as never, this.adopted, (e: Entry) => this.makeAdoptedPet(run, e), { case: this.case, pets: Pets.petsOut(run), allPets: this.allPets() });
  }

  // ---------------------------------------------------------------- places

  /** By the exact name; null: no such place. */
  find(name: string): Place | null { return this.areas.find((a) => a.name === name) ?? null; }
  runs(): Scene[] { return this.areas.flatMap((a) => a.run ?? []); }

  /** The game goes there before the next frame. */
  goToAreaByName(name: string): Place | null {
    const place = this.find(name);
    if (place && !place.run) this.event(null, 'unported', 'GoToArea', name);
    return this.pending = place?.run ? place : null;
  }

  /** Goes there, if it is to go somewhere. Not in the middle of a frame. */
  travel(): boolean {
    const from = this.current, to = this.pending;
    if (to === null || to === from) return false;
    Travel.leave(this, from);
    from.run!.fixShouldIBeDeleted();
    this.previous = from;
    this.current = to;
    // what is in the hand stays in it
    to.run!.vars.sUserGrab = from.run!.vars.sUserGrab ?? null;
    from.run!.vars.sUserGrab = null;
    Travel.arrive(this, to);
    to.run!.fixShouldIBeDeleted();
    return true;
  }

  /** The scene's own picture is the background from now on. */
  loadTilePort(run: Scene): void { Object.assign(this.xstage, { tile: run.bg, redoAll: true, last: [], fixed: [] }); }
  fixSpritesOffscreen(run: Scene): void { Travel.fixSpritesOffscreen(this, run); }

  /** What a toy is made of, from whatever scene has it. */
  kitOf(name: string): ToyKit | undefined {
    for (const run of [this.cribRun!, ...this.runs()]) { const kit = run.toyKit.get(name); if (kit) return kit; }
    return undefined;
  }

  // ---------------------------------------------------------------- numbers

  /** The first number from this one on that no sprite and no pet of the player has. */
  newSessionId(from: number): number {
    const taken = new Set([...this.spriteIds(false), ...this.adopted.map((e) => e.id)]);
    let id = from;
    while (taken.has(id)) id++;
    return id;
  }
  /** Keeps a number for something that is no sprite here. */
  reserveId(): void { this.moreSids.add(this.newSessionId(SPRITES)); }

  /** The numbers of all sprites, but not of `but`. `going`: those too that are about to be deleted. */
  spriteIds(going: boolean, but: Sprite | null = null): (number | null | undefined)[] {
    const ids: (number | null | undefined)[] = this.allPets().filter((b) => going || !b.pet.s.vars?.delete).map((b) => b.petId);
    ids.push(...this.moreSids, ...(this.mice ?? []).map((m) => m.sid as number));
    for (const run of this.sidRuns) {
      for (const s of Object.values(run.props)) if (s !== but && s.sid != null && (!s.toy || (s.id in run.beh && (going || !s.vars.delete)))) ids.push(s.sid);
    }
    return ids;
  }

  // ---------------------------------------------------------------- pets

  allPets(): Pet[] { return Pets.allPets(this); }
  newPet(run: Scene, module: string, who: unknown, saved?: unknown, coat = 0): Pet { return Pets.newPet(this, run, module, who, saved, coat); }
  makeAdoptedPet(run: Scene, entry: Entry): Pet {
    const b = Pets.makeAdoptedPet(this, run, entry);
    if (b && entry.petzinfo) seeToFamily(this as never, run as never, b);
    return b;
  }
  makeSaverPet(run: Scene, entry: Entry): Pet { return Pets.makeSaverPet(this, run, entry); }
  startPet(b: Pet, wasOut: boolean): void { Pets.startPet(this, b, wasOut); }
  petFreed(b: Pet): void { Pets.petFreed(this, b); }
  resetPet(b: Pet): void { b.resetPet(); }
  transferPet(b: Pet, to: Scene): void { Pets.transferPet(b, to); }
  switchToNewEnvironment(b: Pet): void { comeFromOutside(b); }
  casePickPetz(theCase: unknown, place: number): void { Files.casePickPetz(this, theCase, place); }
  letPetsKnowToys(): void {
    this.petsKnowToys = true;
    for (const b of this.allPets()) b.knowAllToys();
  }
  pushEventToAllPetz(event: number): void { pushEventToAllPetz(this.run.forMinds, event, null, 'cursor', null); }

  /** One of the pets was picked in a menu: on the adoption board, or the player's own, which comes out of the case. */
  protected *petCommand(id: number): Generator<unknown, boolean, any> {
    if (id < FIRST_PET || id > LAST_PET) return false;
    const { run } = this;
    if (this.current.name === 'Adoption Center' && run.adpt) { run.adpt.loadPetz(id, true); return true; }
    if (yield* Files.thisPetIsStillHere(this, id)) callPet(this.case, this.shl, this.adopted, id, true, (e: Entry) => this.makeAdoptedPet(run, e), this.allPets(), true);
    return true;
  }

  // ---------------------------------------------------------------- the shell

  /** A button of the photo dialog. */
  photoCommand(id: number, auto: boolean | null = null, background: boolean | null = null): boolean { return photoButton(this, id, auto, background); }
  protected menuCommand(id: number): Task { return carryOut(this, id); }
  /** Writes down the options, and who is out. */
  saveOptions(): void {
    this.shl.saveCounts(this.reg);
    if (!this.shl.fullGame || !this.shl.saves) return;
    this.shl.saveChoices(this.reg);
    Files.savePetsLeftOut(this);
  }
  cursorFoley(kind: number): void { soundOfCursor(this, kind); }

  // ---------------------------------------------------------------- the end

  /** False: not on the way to a far place. */
  wmClose(): boolean {
    if (this.current.trn) return false;
    this.quit();
    return true;
  }

  /** Everything is written down, and everybody goes. */
  quit(): void {
    this.saveOptions();
    rememberPetsOut(this);
    Files.quit(this);
    this.dlg.saveGlobals(this.reg);
    this.shl.ending = 1;
    Travel.leave(this, this.current);
    if (!this.current.isSaver) this.reg.set("Oberon's Area", this.current.name);
    saveAll(this as never);
  }
}
