// One run of the game: the engine behind a small interface. The page asks for frames, shows
// the picture and the dialogs, and passes on input; nothing outside this folder knows the engine.
// No DOM here: what the engine needs of the browser (text drawing, sounds, storage) is handed in.
import type { SharpView } from '@/sim/stage/sharp-view';
import { preloadStoredClothes, startGame } from '@/sim/session/starting';
import { PetSprite } from '@/sim/body/pet-sprite';
import { gamePalette, nearestColours } from '@/sim/draw/colours';
import { setPainter } from '@/sim/draw/text';
import { lookOfCursor } from '@/sim/scene/cursor';
import { audible } from '@/platform/sound-files';
import { toyBase } from '@/sim/stage/scene-file';
import { saveAdoptedPets, setNeglect } from '@/sim/files/household-files';
import * as Guard from '@/sim/keeping/guard';
import { forgetMissing } from '@/sim/keeping/records';
import { REG_PREFIX, Registry } from '@/sim/keeping/registry';
import { isInGame } from '@/sim/stage/scene-file';
import type { DecodePicture } from '@/sim/rooms/own-pictures';
import { boxes } from '@/sim/session/general-options';
import { commandOf, goToItems } from '@/sim/session/go-to-menu';
import { Downloads, productOf } from '@/sim/session/installed';
import { Command, menuItems } from '@/sim/session/menu-bar';
import { DESKTOP, SCREEN_SAVER, resizeDesk } from '@/sim/rooms/whole-screen';
import { STARTS_AFTER, type Slide } from '@/sim/session/screen-saver';
import { OPEN } from '@/sim/stage/sharp-view';
import { bringBack, petsThatLeft, type LeftPet } from '@/sim/session/bring-back';
import { addScenes, ownSceneFiles, saveScene, type SceneFileChosen } from '@/sim/session/own-scenes';
import { Said } from '@/sim/mind/commands';
import type { Understood } from '@/sim/hearing/hearing';
import { rememberPetsOut } from '@/sim/keeping/pets-out';
import { kitOfLitter } from '@/sim/family/mixed-kits';
import { fetchBuf, fetchHooks, fetchJson, fetchText, getManifest, getPalette, dataUrl, type Rgb } from '@/platform/assets';
import { PORT_PACE, frameMs, type Pace } from '@/core/pace';
import { PORT_NEGLECT, type Neglect } from '@/core/neglect';
import { PORT_RULES, isOn, type Fixes } from '@/core/fixes';
import { Rng } from '@/core/random';
import { useBakedLooks } from '@/sim/looks/variants';
import { newContext } from '@/sim/context';
import { loadSaved } from '@/sim/clothes/labels';
import type { Label } from '@/sim/clothes/outfit';
import { BreedLibrary } from '@/sim/family/breed-library';
import { addFile, type FileMap, type KeyValues } from '@/platform/storage';
import { KitPool } from './kits';
import { convertOlderPets } from './older-pets';
import { bmpPicture, portraitPicture } from './pictures';
import { PlacePictures } from './place-pictures';
import { petForPage } from '@/player/pet-for-page';
import { isDependent, nameAmong } from '@/sim/files/household-files';
import { isWallpaper, makePly, petInPly } from '@/sim/files/ply-files';
import { readOwnPicture } from '@/sim/rooms/own-pictures';
import { bitmap } from '@/sim/session/photo';
import { FUN_PACK, LEFT_OUT, THE_PAGES, cleanMenu, menuText, withWebItems, type MenuItem, type Picture } from './menus';
import { parseDialog } from './template';
import { nextTip } from './tips';
import { dialogFor, type DialogModel, type DialogSources, type Template } from './dialogs';

/** Where the engine's sounds go. `run` and `events` are the engine's own. */
export interface SoundSink { handle(run: unknown, events: unknown[]): void }

export interface SessionFiles { pets: FileMap; photos: FileMap; pictures: FileMap; unreadable: FileMap; /** Pets' files as an earlier version of the game wrote them. */ older: FileMap; /** Scenes that players made. */ scenes?: FileMap; /** Pets that ran away or were given back. */ left?: FileMap }

export interface SessionOptions {
  registry: KeyValues;
  files: SessionFiles;
  sounds(manifest: any, toyBase: (name: string) => Promise<string | null>): SoundSink;
  /** Draws the game's texts into its picture (the engine's canvasPainter in a browser). */
  painter: unknown;
  seed: number;
  /** How long a frame is, from the start of the session to its end. Default 4.0. */
  pace?: Pace;
  /** What becomes of pets that nobody looks after, until setNeglect. Default: as in the faithful version. */
  neglect?: Neglect;
  /** The files of the player's own tunes for the music box, asked for whenever it chooses one. Default: none. */
  ownTunes?: () => readonly string[];
  /** The deviations from the faithful version that are on. Default: none. */
  fixes?: Fixes;
  /** Reads the pictures that the engine cannot: JPEG, behind scenes that players made. */
  decodePicture?: DecodePicture;
  /** Something went wrong in the background. */
  onError(e: unknown): void;
}

export interface TreeNode { text: string; female: boolean; portrait: Picture | null; known: boolean; parents: (TreeNode | null)[] }

/** What the game asks of the player: it goes on when `answer` is called with what `expects` says. */
export type UiRequest =
  | { kind: 'menu'; items: MenuItem[]; /** The game's pixels, or a button of the profile. */ at: [number, number] | null; anchor: number | null }     // the id, or null
  | { kind: 'message'; title: string; text: string; shutoff: boolean; yesNo: boolean }              // see messageAnswer
  | { kind: 'dialog'; model: DialogModel }                                                            // model.answer(..)
  | { kind: 'profile'; seq: number; title: string; info: string; comment: string; portrait: Picture | null; tree: TreeNode | null; labels: ProfileLabels }   // ProfileAnswer
  | { kind: 'picture'; title: string; current: string; saved: string[] }                              // the name from addPicture, or null
  | { kind: 'files'; title: string; accept: string; hint: string }                                      // the files as { name, bytes }[], or null
  | { kind: 'save'; name: string; bytes: Uint8Array }                                                   // whatever: it is the player's now
  | { kind: 'wait'; text: string; until: Promise<boolean> }                                           // what `until` comes to
  | { kind: 'other'; what: string };                                                                  // null

export interface ProfileLabels { dialog: string; info: string; comments: string; pick: string; tree: string; ok: string; cancel: string }
export type ProfileAnswer = { id: 1 | 2; comment: string | null } | { cmd: number | 'treeClose'; comment: string | null };
export const PROFILE_PICK = 1186, PROFILE_TREE = 1187;

export type SessionEvent =
  | { type: 'exit' }
  | { type: 'photoSaved'; name: string }
  | { type: 'photo' };                                  // the photo panel opened, changed or closed

export interface PhotoPanel { /** On a journey. */ isHidden: boolean; text: string; picture: Uint8Array; enabled: [boolean, boolean, boolean]; auto: boolean; background: boolean }
export const PHOTO_SAVE = 1, PHOTO_CLOSE = 2, PHOTO_AGAIN = 1052, PHOTO_OTHER = 1053, PHOTO_ALL = 1054;

/** What can be said to the pets, by what it is about; words of one meaning are together. */
export type Subject = 'praise' | 'scolding' | 'calling' | 'tricks' | 'toys' | 'fetching';
const SUBJECTS: Readonly<Record<Exclude<Subject, 'fetching'>, readonly number[]>> = {
  praise: [Said.praise], scolding: [Said.blame], calling: [Said.comeHere], tricks: [Said.sit, Said.up, Said.down, Said.rollOver, Said.playDead, Said.speak, Said.beg, Said.hold, Said.hide],
  toys: [Said.ball, Said.stick, Said.disk, Said.milk, Said.bowl, Said.brush, Said.shell, Said.clothes],
};
export type { Understood };

/** One that ran away or was given back. `pet` is null when its file is damaged. */
export interface PetThatLeft { readonly key: string; readonly name: string; readonly pet: (Omit<NonNullable<LeftPet['pet']>, 'portrait'> & { readonly portrait: Picture | null }) | null }
export interface PetToPublish { readonly name: string; readonly isDog: boolean; readonly portrait: Picture | null; readonly hasYoung: boolean }
export interface MenuTop { index: number; title: string }
const MENU_FILE = 0;
/** (What is in the second is the page's: the original's items are about its recogniser.) */
export const MENU_OPTIONS = 1, MENU_PETZ = 2, MENU_VOICE = 5;

/** Of the first games: the colours are in files of their own. */
const COLOURS_TOO = 'Its colors are in other files: saved.lnz, and those of its breed in Data (Dogz) or PTZFILES\\CAT\\RESOURCE (Catz). Choose them together with it to bring them too.';
/** How loud somebody is who speaks, of 10. */
const SPEAKING = 5;
const SCENES = 'Playscenes that were made with the Playscene Editor of Petz 4 are files that end in ".env". You can also drop them on this page.';
const DATA_MODULE = 'Petz_4', FUN_PACK_PAGES = 'Web Fun Pack', ASKS_BEFORE_WEB = 'Confirm Web Launch';

/** Whatever has a list of toys that is kept: the scenes, the case, and what there is on shelves and in toys. */
function listsOfToys(registry: KeyValues): string[] {
  const keys = Array.from({ length: registry.length }, (_, i) => registry.key(i) ?? '');
  return keys.flatMap((key) => (key.startsWith(REG_PREFIX) ? /^Host (.*)'s ListSize$/.exec(key.slice(REG_PREFIX.length))?.[1] ?? [] : []));
}

export class Session {
  private seen = 0;
  private readonly templates = new Map<string, Promise<Template>>();
  private uiShown: { raw: unknown; request: Promise<UiRequest> } | null = null;
  private over = false;
  private placePictures!: PlacePictures;
  /** 256 colours. */
  readonly palette: readonly Rgb[];
  /** The length of a frame, which the engine's clock goes by: frame() must be called this often (milliseconds). */
  readonly frameMs: number;
  readonly pace: Pace;

  private constructor(private readonly ob: any, private readonly io: any, private readonly opts: SessionOptions,
    private readonly sounds: SoundSink) {
    this.palette = ob.pal;
    this.frameMs = ob.frameMs;
    this.pace = opts.pace ?? PORT_PACE;
  }

  /** The line under the splash picture. `canListen`: the player can talk to the pets here. */
  static async tip(registry: KeyValues, now: number, fixes: Fixes = PORT_RULES, canListen = false): Promise<string> {
    return nextTip(new Registry(null, registry), await fetchText('shell/petzsplash.txt'), now, fixes, canListen);
  }

  /** Builds every area and loads the pets. `progress` gets 0..1. */
  static async start(opts: SessionOptions, progress: (done: number) => void): Promise<Session> {
    const { registry, files } = opts;
    // The last session ended without a quit: its toys as they were last kept.
    Guard.recover(registry);
    Guard.guardStart(registry);
    const reg = new Registry(null, registry);
    const expected = Math.max(1, reg.get('Num Inits', 32000));
    let asked = 0;
    const count = (): void => { asked++; progress(Math.min(1, asked / expected)); };
    fetchHooks.add(count);
    try {
      setPainter(opts.painter as never);
      const manifest = await getManifest(), palette = await getPalette();
      const io = { fetchBuf, fetchJson, manifest, palette, exeTables: await fetchJson('exe_tables.json') };
      useBakedLooks(await fetchJson('looks.json').catch(() => null));
      const pal = gamePalette(palette), product = productOf(manifest);
      if (product !== 2) forgetMissing(reg, listsOfToys(registry), (toy) => isInGame(manifest, toy));
      const kits = new KitPool(io, opts.onError);
      const [{ petz, areas }, library] = await Promise.all([Downloads.load(io, product), BreedLibrary.load(io)]), pictures = PlacePictures.load(io, areas);
      const unusable = convertOlderPets(files, library, pal);
      await Promise.all([kits.loadBreeds(), kits.loadFor(files.pets, petz, library), preloadStoredClothes(io, files.pets)]);
      const ob = await startGame(io, {
        uptime: 17 * opts.seed, registry: reg, product, pal, itable: nearestColours(pal),
        now: Math.floor(Date.now() / 1000), store: files.pets, kitFor: kits.take, PetSprite, library, unusable, pictures: files.pictures, scenes: files.scenes, decodePicture: opts.decodePicture,
        tz: (t: number) => -60 * new Date(t * 1000).getTimezoneOffset(),
        ours: newContext(frameMs(opts.pace), opts.fixes ?? PORT_RULES, new Rng(opts.seed), opts.neglect ?? PORT_NEGLECT, opts.ownTunes),
      });
      ob.storePix = files.photos;
      if (files.left) ob.left = files.left;
      // A litter's looks are its own: they are loaded from the day it is conceived, to be there when it is born.
      ob.expecting = (mother: unknown): void => {
        const name = kitOfLitter(ob as never, mother as never);
        if (name) kits.load(name).catch(opts.onError);
      };
      ob.loadAhead = async (names: readonly string[], worn: readonly Label[]): Promise<void> => { await Promise.all([...names.map((name) => kits.load(name)), loadSaved(io as never, worn)]); };
      reg.set('Num Inits', asked);
      const s = new Session(ob as never, io, opts, opts.sounds(manifest, (n) => toyBase(io, n)));
      s.placePictures = await pictures;
      Guard.guard(ob as never, registry);
      s.setAside();
      return s;
    } finally { fetchHooks.delete(count); }
  }

  // ---------------------------------------------------------------- the frame

  /** One frame: `frameMs` of the game's time. */
  frame(): SessionEvent[] {
    this.ob.timerFrame();
    const events = this.takeEvents();
    // An error the original dies of too, and saves first (OB-571).
    if (this.ob.ended) events.push({ type: 'exit' });
    return events;
  }

  private takeEvents(): SessionEvent[] {
    const { ob } = this;
    const news: any[] = ob.events.slice(this.seen);
    // The engine only ever adds to its log; it would grow for as long as the game runs.
    if (ob.events.length > 5000) { ob.events.length = 0; }
    this.seen = ob.events.length;
    if (!news.length) return [];
    // (the screen saver has a box of its own for sounds)
    this.sounds.handle(ob.run, audible(this.whole === 'saver' ? { playsSounds: ob.ssv.sound, playsRoomSounds: ob.shl.playsRoomSounds } : ob.shl, news));
    const out: SessionEvent[] = [];
    for (const [, , what, args] of news) {
      if (what === 'close') out.push({ type: 'exit' });
      else if (what === 'photoSaved') out.push({ type: 'photoSaved', name: args[0] });
      else if (what === 'photoDialog') out.push({ type: 'photo' });
    }
    return out;
  }

  /** The picture: colour numbers, as many as `size` says. */
  get pixels(): Uint8Array {
    const x = this.ob.xstage;
    return x.redoAll ? this.ob.run.bg ?? x.save : x.screen;      // (just arrived: nothing is drawn but the scene)
  }

  /** Has pets drawn sharp from now on, so many pixels to one of the game's; 0: as in the game. It changes nothing in the game. */
  showSharp(scale: number): void { this.ob.xstage.showSharp(scale, this.palette); }
  /** What drawing them sharp costs is measured with this clock from now on, and is in `sharpTime`: all of it so far. */
  timeSharp(clock: () => number): void { this.ob.xstage.sharpClock = clock; }
  get sharpTime(): number { return this.ob.xstage.sharpTime; }
  /** The same picture with sharp pets; null when it is off, went wrong or is not there yet. */
  get sharp(): SharpView | null { const x = this.ob.xstage; return x.redoAll ? null : x.sharp; }
  /** Why it went wrong. */
  get sharpTrouble(): unknown { return this.ob.xstage.trouble; }

  /** The game's mouse pointer, a number the cursor pictures go by. */
  get cursor(): number { return lookOfCursor(this.ob.run).shape; }
  get area(): string { return this.ob.current.name; }

  // ---------------------------------------------------------------- the screen saver and the Desktop

  /** How large the picture is: 1024 x 768, but for those two. */
  get size(): readonly [number, number] { return [this.ob.playpen[2], this.ob.playpen[3]]; }
  /** Which of them the player is in. */
  get whole(): 'saver' | 'desktop' | null { const { name } = this.ob.current; return name === SCREEN_SAVER ? 'saver' : name === DESKTOP ? 'desktop' : null; }
  /** The page's desktop is seen where the picture has nothing of the game (`isOpenAt`). */
  get isOpen(): boolean { return this.ob.xstage.isOpen; }
  isOpenAt(x: number, y: number): boolean { const [w, h] = this.size; return x < 0 || y < 0 || x >= w || y >= h || this.pixels[y * w + x] === OPEN; }
  /** The screen, and what of it no task bar covers, in the game's pixels: for the next time that one goes there, and at once for who is there. */
  setDesk(screen: readonly [number, number], work: readonly [number, number]): void {
    const { ob } = this, was = ob.desk;
    ob.desktopFill = OPEN;
    if (was && `${was.screen} ${was.work}` === `${screen} ${work}`) return;
    resizeDesk(ob, screen, work);
  }
  startSaver(): boolean { return !this.modal && !this.travelling && this.whole !== 'saver' && !this.ob.slideShow && this.command(Command.screenSaver); }
  /** So many minutes without the player until it begins by itself; 0: it does not. */
  get saverAfter(): number { return isOn(this.ob.fixes, 'CH-30') ? Number(this.ob.reg.get(STARTS_AFTER, 0)) || 0 : 0; }
  /** To where one came from. */
  leaveWhole(): void {
    const { ob } = this, { whole } = ob.current;
    if (whole && !this.modal) ob.goToAreaByName(whole.cameFrom && whole.cameFrom !== ob.current ? whole.cameFrom.name : 'Family Room');
  }
  /** The Slide Show is on. What is due now: see SlideShow. */
  get showsSlides(): boolean { return !!this.ob.slideShow; }
  slide(ms: number, w: number, h: number, sizeOf: (photo: string) => readonly [number, number] | null): Slide | null { return this.ob.slideShow?.draw(ms, w, h, sizeOf) ?? null; }
  slideHears(what: 'key' | 'button' | 'move', x = 0, y = 0): void { if (this.ob.slideShow?.hears(what, x, y)) this.ob.slideShow = null; }
  slidePlace(w: number, h: number, size: readonly [number, number]): [number, number] | null { return this.ob.slideShow?.place(w, h, size) ?? null; }
  /** What is said when there are no photos. */
  get noPhotos(): string { return this.ob.petzString(5303); }
  /** The file of what is behind the pictures; null: they are on black. */
  get slideBackground(): string | null {
    const { ssv, shl } = this.ob, name = shl.wallpaper;
    return ssv.wallpaper ? (this.io.manifest.Wallpaper ?? []).includes(name) ? `Wallpaper/${encodeURIComponent(name)}` : 'Petz_4/BITMAP/508.bmp' : null;
  }

  /** On the way to a travel scene. */
  get travelling(): boolean { return !!this.ob.current.trn; }
  get petNames(): string[] { return this.ob.adopted.map((e: any) => e.name); }
  /** The player's pets that are out here, and where in the picture. */
  get petsOut(): { name: string; isCat: boolean; rect: readonly [number, number, number, number] }[] {
    const { area } = this.ob.run;
    return this.ob.adopted.filter((e: any) => e.brain && area.includes(e.brain.pet.s)).map((e: any) => ({ name: e.name, isCat: e.brain.pet.isCatz, rect: e.brain.pet.s.rect }));
  }

  /** What becomes of pets that nobody looks after. A change counts at once, for all pets. */
  get neglect(): Neglect { return this.ob.neglect; }
  setNeglect(mode: Neglect): void { setNeglect(this.ob, mode); }

  // ---------------------------------------------------------------- input

  get modal(): boolean { return !!this.ob.ui; }
  get holding(): boolean { return !!this.ob.run.vars.sUserGrab; }
  move(x: number, y: number): void { this.ob.run.move(x, y); }
  press(x: number, y: number, button: 'left' | 'right', double: boolean): void {
    const { run } = this.ob;
    // The original drops the second press of a double click (OB-262); here it is both.
    if (double) run.dblclick(x, y, button);
    run.press(x, y, button);
  }
  release(x: number, y: number, button: 'left' | 'right'): void { this.ob.run.release(x, y, button); }
  /** The game's window is the one in use, or not. */
  setActive(on: boolean): void {
    const { run } = this.ob;
    run.activate(on);
    if (!on) run.keysDown.clear();
  }
  /** The keys the game reads as held, by Windows key code: arrows (the toy car), Enter. */
  keyDown(code: number): void { if (!this.modal) this.ob.run.keydown(code); }
  keyUp(code: number): void { this.ob.run.keyup(code); }
  /** The space bar, as in the original: what the case's camera button does; while the photo panel is open, one more photo like the last. */
  camera(): void { if (!this.modal && !this.travelling) this.ob.askForPhoto(); }
  /** Ctrl+letter -> true when it is one of the game's. */
  accelerator(letter: string): boolean {
    const id = commandOf(letter.toUpperCase());
    return id !== undefined && !this.travelling && this.command(id);
  }

  // ---------------------------------------------------------------- talking to the pets

  /** The player said this: words of the game, names, or a sentence with some of them -> what the pets will hear; nothing: only that something was said. */
  heard(text: string): readonly Understood[] { return this.ob.voice.heard(text); }
  /** The player is speaking, or stopped: the pets notice before the words are known. */
  speaking(on: boolean): void { this.ob.voice.level = on ? SPEAKING : 0; }
  /** What can be said, besides the names. */
  words(): { subject: Subject; words: string[][] }[] {
    const inShort = (meanings: readonly number[]): string[][] => meanings.map((meaning) => this.ob.voice.dict.shortest(meaning)).filter((w: string[]) => w.length);
    const all: { subject: Subject; words: string[][] }[] = (Object.keys(SUBJECTS) as (keyof typeof SUBJECTS)[]).map((subject) => ({ subject, words: inShort(SUBJECTS[subject]) }));
    if (isOn(this.ob.fixes, 'CH-18')) all.push({ subject: 'fetching', words: [['fetch'], ...inShort([...SUBJECTS.toys, Said.doll]).map(([thing]) => [`fetch the ${thing}`])] });
    return all;
  }
  /** All of them, as they are in the game, and all names: for a recogniser. */
  allWords(): string[] { return [...this.petNames, ...this.ob.voice.dict.words.map((w: { text: string }) => w.text)]; }
  /** The pets that are about and could hear it, and which of them is the one spoken to. */
  listeners(): { name: string; isMeant: boolean }[] { return this.ob.voice.listeners(); }

  // ---------------------------------------------------------------- menus

  menuBar(): MenuTop[] {
    return this.ob.menubar
      .map((m: any, index: number) => ({ index, title: menuText(m.text), popup: !!m.sub }))
      // File holds only Exit here, which the Go To menu has too.
      .filter((m: MenuTop & { popup: boolean }) => m.popup && m.index !== MENU_FILE);
  }

  menu(index: number): MenuItem[] {
    if (index === MENU_VOICE) return [];
    // (a copy of the data may be older than the Fun Pack in it)
    const items = cleanMenu(menuItems(this.ob, index).filter((item) => item.id !== FUN_PACK || FUN_PACK_PAGES in this.ob.manifest));
    // (it was in the File menu, which is not here)
    const at = items.findIndex((i) => i.id === Command.saverOptions);
    if (at >= 0) items.splice(at, 0, ...cleanMenu(menuItems(this.ob, MENU_FILE)).filter((i) => i.id === Command.screenSaver));
    return items;
  }

  goToMenu(): MenuItem[] {
    return this.travelling ? [] : this.placesOf(goToItems(this.ob));
  }

  private placesOf(items: Parameters<typeof cleanMenu>[0]): MenuItem[] { return this.placePictures.beside(withWebItems(cleanMenu(items)), this.ob); }

  /** Whether the player wants to be asked before a web page is opened. General Options turns it on again with the other questions. */
  static asksBeforeWeb(registry: KeyValues): boolean { return !!new Registry(null, registry).get(ASKS_BEFORE_WEB, 1); }
  get asksBeforeWeb(): boolean { return !!this.ob.dlg.confirmsWebLaunch; }
  set asksBeforeWeb(asks: boolean) { this.ob.dlg.confirmsWebLaunch = Number(asks); this.ob.dlg.saveGlobals(this.ob.reg); }

  /** A menu item was picked. (Not one of the page's own.) */
  command(id: number): boolean { return !LEFT_OUT.has(id) && !THE_PAGES.has(id) && this.ob.command(id); }

  // ---------------------------------------------------------------- dialogs

  /** What the game is asking now, or null. The same promise until it is answered. */
  get ui(): Promise<UiRequest> | null {
    const raw = this.ob.ui;
    if (!raw) { this.uiShown = null; return null; }
    if (this.uiShown?.raw !== raw) this.uiShown = { raw, request: this.describe(raw) };
    return this.uiShown!.request;
  }

  answer(value: unknown): void {
    this.uiShown = null;
    this.ob.answer(value);
  }

  private async describe(ui: any): Promise<UiRequest> {
    switch (ui.kind) {
      case 'menu': {
        const items: MenuItem[] = ui.menu === 'goto' ? this.placesOf(ui.items) : await Promise.all(ui.items.map((it: any) => this.menuItem(it)));
        return { kind: 'menu', items, at: ui.at ?? null, anchor: ui.anchor?.[1] ?? null };
      }
      case 'message': return { kind: 'message', title: ui.caption, text: String(ui.text).replace(/\r\n?/g, '\n'), shutoff: !!ui.shutoff, yesNo: !!ui.yesno };
      case 'openfile':
        return { kind: 'picture', title: ui.title, current: ui.file ?? '', saved: [...this.opts.files.photos.keys()] };
      case 'files': return { kind: 'files', title: ui.title, accept: ui.accept, hint: ui.accept.includes('.lnz') ? COLOURS_TOO : ui.accept === '.env' ? SCENES : '' };
      case 'save': return { kind: 'save', name: ui.name, bytes: ui.bytes };
      case 'wait': return { kind: 'wait', text: ui.text, until: ui.until };
      case 'dialog':
        if (ui.id === 183) return this.profile(ui);
        return { kind: 'dialog', model: await dialogFor(ui, this.sources) };
      default: return { kind: 'other', what: String(ui.kind) };
    }
  }

  /** A message's answer, as this message wants it. */
  messageAnswer(yes: boolean, dontShowAgain: boolean): unknown {
    const ui = this.ob.ui;
    if (ui?.yesno !== undefined && ui.yesno !== null) return { id: ui.yesno ? (yes ? 6 : 7) : 1, off: dontShowAgain };
    return ui?.shutoff ? dontShowAgain : true;
  }

  private async menuItem(it: any): Promise<MenuItem> {
    if (it.sep) return { id: 0, text: '', separator: true };
    const m: MenuItem = { id: it.id, text: it.text ?? '', disabled: !!it.disabled, checked: !!(it.checked || it.current) };
    if (it.swatch) m.swatch = it.swatch.map((c: number) => `rgb(${this.palette[c]!.join(' ')})`);
    if (it.bmp) {
      m.portrait = this.picture(it.portrait) ?? (it.picture ? await fetchBuf(encodeURI(it.picture)).then(bmpPicture, () => null) : null);
      if (!m.portrait) m.image = dataUrl(it.bmp);                 // the little dog or cat of its kind
      if (it.icon & 4) m.sex = it.icon & 2 ? 'female' : 'male';
      if (it.icon & 1) m.runaway = true;
    }
    if (it.sub) m.sub = await Promise.all(it.sub.map((q: any) => this.menuItem(q)));
    return m;
  }

  private async profile(ui: any): Promise<UiRequest> {
    const t = await this.template(183);
    const at = (id: number): string => String(t.items.find((i) => i.id === id)?.text ?? '').replace(/&(.)/g, '$1');
    const loose = t.items.filter((i) => i.cls === 'static' && i.id === -1).map((i) => String(i.text));
    return {
      kind: 'profile', seq: ui.seq, title: ui.title, info: String(ui.info).replace(/\r\n?/g, '\n').trim(), comment: String(ui.comment ?? '').replace(/\r\n?/g, '\n'),
      portrait: this.picture(ui.portrait), tree: ui.tree ? this.treeNode(ui.tree.root) : null,
      labels: { dialog: t.title, info: loose[0] ?? '', comments: loose[1] ?? '', pick: at(PROFILE_PICK), tree: at(PROFILE_TREE), ok: at(1), cancel: at(2) },
    };
  }
  private treeNode(n: any): TreeNode {
    return { text: n.text, female: n.female, known: n.pet >= 0, portrait: this.picture(n.portrait),
      parents: (n.parents ?? []).map((p: any) => (p ? this.treeNode(p) : null)) };
  }

  private picture(p: any): Picture | null { return portraitPicture(p?.dib); }

  private template(id: number, module = DATA_MODULE): Promise<Template> {
    const path = `${module}/DIALOG/${id}.bin`;
    let t = this.templates.get(path);
    if (!t) this.templates.set(path, (t = fetchBuf(path).then(parseDialog)));
    return t;
  }
  private has(path: string): boolean {
    const i = path.lastIndexOf('/');
    return (this.io.manifest[path.slice(0, i)] ?? []).includes(path.slice(i + 1));
  }
  private readonly sources: DialogSources = {
    template: (id, module) => this.template(id, module),
    text: (id) => this.ob.petzString(id),
    picture: (p) => this.picture(p),
    image: dataUrl,
    has: (p) => this.has(p),
    generalChecks: boxes,
  };

  /** A picture for a picture frame -> the name the game knows it by (another one of that name gets a number). */
  addPicture(name: string, bytes: Uint8Array): string {
    const { pictures } = this.opts.files;
    const cut = name.lastIndexOf('.') < 0 ? name.length : name.lastIndexOf('.');
    const free = (n: string): boolean => { const b = pictures.get(n); return !b || (b.length === bytes.length && b.every((x, i) => x === bytes[i])); };
    let n = name;
    for (let k = 2; !free(n); k++) n = `${name.slice(0, cut)} (${k})${name.slice(cut)}`;
    if (!pictures.has(n)) pictures.set(n, bytes);
    return n;
  }

  /** Files of scenes were dropped on the page. False: not now, something is asked already or the player is on his way. */
  addScenes(files: readonly SceneFileChosen[]): boolean {
    if (this.modal || this.travelling) return false;
    this.ob.startTask(addScenes(this.ob, files));
    return true;
  }

  /** Playscenes of the player's own that are here, for changing them; `isHere`: he is in it. */
  get ownScenes(): { readonly name: string; readonly bytes: Uint8Array; readonly isHere: boolean }[] { return ownSceneFiles(this.ob); }
  /** One that was made or changed on the page. False: not now. The game says what becomes of it. */
  saveScene(name: string, bytes: Uint8Array): boolean {
    if (this.modal || this.travelling) return false;
    this.ob.startTask(saveScene(this.ob, name, bytes));
    return true;
  }

  /** The pets that ran away or were given back, the last one first. */
  petsThatLeft(): PetThatLeft[] { return petsThatLeft(this.ob).map(({ pet, ...its }) => ({ ...its, pet: pet && { ...pet, portrait: portraitPicture(pet.portrait) } })); }
  /** One of them becomes the player's again. False: not now. The game says what becomes of it. */
  bringBack(key: string): boolean {
    if (this.modal || this.travelling) return false;
    this.ob.startTask(bringBack(this.ob, key));
    return true;
  }
  /** For good. */
  forgetLeft(key: string): void { this.ob.left.delete(key); }

  /** A photo the player saved. */
  photoFile(name: string): Uint8Array | undefined { return this.opts.files.photos.get(name); }

  // ---------------------------------------------------------------- the photo panel

  get photo(): PhotoPanel | null {
    const p = this.ob.photo;
    if (!p || !this.ob.photoDib) return null;
    return { isHidden: !!this.ob.dlg.noPhotoNow, text: p.text, picture: this.ob.photoDib.bmp, enabled: [...p.enabled] as PhotoPanel['enabled'], auto: p.auto, background: p.bg };
  }
  /** The box for the background was ticked, or not: the camera's next photo goes by it. */
  photoWithScene(on: boolean): void { this.ob.dlg.photoWithScene = on; }
  photoCommand(id: number, auto: boolean, background: boolean): void { this.ob.photoCommand(id, auto, background); }

  // ---------------------------------------------------------------- the Petz Publisher

  /** The pets that can be in a page. A young one that is with its mother is not a pet of its own yet. */
  petsToPublish(): PetToPublish[] {
    return this.ob.adopted.filter((e: any) => !isDependent(e) && nameAmong(this.ob.store, `${e.name}.pet`) !== null)
      .map((e: any) => ({ name: e.name, isDog: e.loadinfo.load_type === 1, portrait: portraitPicture(e.thumb), hasYoung: !!e.petzinfo.dependent_pet }));
  }
  /** A pet's file for a page: as it is now, without what is nobody else's business (player/pet-for-page.ts). */
  petForPage(name: string): Uint8Array {
    const { ob } = this;
    this.checkpoint();
    const key = nameAmong(ob.store, `${name}.pet`);
    if (key === null) throw new Error(`${name}: no such pet`);
    return petForPage(ob.store.get(key), ob.geneticsLib, ob.pal);
  }
  /** The .ply file of 1999 with that pet in it. */
  plyWith(name: string, pet: Uint8Array, wallpaper: Uint8Array | null): Promise<Uint8Array> { return makePly(this.io, { name, pet, wallpaper }, this.ob.geneticsLib, this.ob.pal); }
  /** The pet of a .ply file, as one of our files, and its wallpaper; null: there is none in it. */
  readPly(file: Uint8Array): { readonly name: string; readonly pet: Uint8Array; readonly wallpaper: Uint8Array | null } | null {
    const its = petInPly(file);
    return its && { ...its, pet: petForPage(its.pet, this.ob.geneticsLib, this.ob.pal) };
  }
  /** A picture as a file for a wallpaper: of 256 colours, the game's. null: the game does not know such files. */
  wallpaperFile(picture: Uint8Array): Uint8Array | null {
    if (isWallpaper(picture)) return picture;
    const read = readOwnPicture(picture);
    return read && bitmap({ w: read.w, h: read.h, pixels: read.img }, this.ob.pal).bmp;
  }

  // ---------------------------------------------------------------- saving

  /**
   * Puts everything as it is now where it is kept, and the game goes on: the pets, the toys lying
   * about, the options, where the player is. The page then writes the files (SaveStore.flush).
   */
  checkpoint(): void {
    // (what goes on in the screen saver is not kept: everything was, when it began)
    if (this.over || this.whole === 'saver') return;
    const { ob } = this;
    ob.reg.set('First Time Run', 0);
    ob.saveOptions();
    // (which questions the player does not want any more; the original writes that down only when it ends)
    ob.dlg.saveGlobals(ob.reg);
    rememberPetsOut(ob);
    saveAdoptedPets(ob);
    if (!this.travelling) ob.reg.set("Oberon's Area", ob.current.name);
    Guard.guard(ob, this.opts.registry);
    this.setAside();
  }

  /** Ends the session as the original's Exit does; refused on the way to a travel scene. */
  quit(): boolean {
    if (this.over) return true;
    if (this.travelling) return false;
    this.ob.reg.set('First Time Run', 0);
    this.ob.quit();
    Guard.unguard(this.opts.registry);
    this.setAside();
    this.over = true;
    return true;
  }

  /** Pet files the engine could not read are kept, out of its way. */
  private setAside(): void {
    const bad: Map<string, Uint8Array> = this.ob.storeInvalid;
    for (const [name, bytes] of bad) addFile(this.opts.files.unreadable, name, bytes);
    bad.clear();
  }
}
