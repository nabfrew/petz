// The start of a session: everything is loaded, for what happens in the game cannot wait; the places are made with
// their toys, and the player is where the last game ended.
//
// The order matters for one reason only: the faithful version draws its random numbers, and gives out its numbers for sprites, in it.
import '../pet/petbrain';                                // (first: see scene/loading.ts)
import { Heart } from '../scene/heart';
import { startMice } from '../mice/mouse';
import { loadMiceFiles } from '../mice/files';
import { CarryingCase, loadCaseStrips } from '../keeping/carrying-case';
import { Outlines } from '../draw/outlines';
import * as Files from '../files/household-files';
import { isOn } from '@/core/fixes';
import { Hearing } from '../hearing/hearing';
import { Vocabulary } from '../hearing/vocabulary';
import type { SessionContext } from '../context';
import { BreedLibrary } from '../family/breed-library';
import { clothesIn } from '../files/household-files';
import { loadSaved } from '../clothes/labels';
import type { Label } from '../clothes/outfit';
import { loadShelfKits } from '../keeping/case';
import { releaseAll, reserveAll } from '../keeping/records';
import { Registry } from '../keeping/registry';
import { PortNumbers } from '../math/petmath';
import { loadScene, type Recipe } from '../scene/loading';
import { cribScene } from '../scene/scene';
import type { Io } from '../scene/types';
import { loadAdptStrips } from '../rooms/adoption-board';
import { Playpen } from '../rooms/playpen';
import { Room } from '../rooms/room';
import { ROOMS } from '../rooms/rooms';
import { DESKTOP, Desktop, SCREEN_SAVER, ScreenSaver, setDesk } from '../rooms/whole-screen';
import { defaultState } from '../stage/scene-file';
import { setStageSize } from '../stage/size';
import { Stage } from '../stage/stage';
import { loadPageTexts } from './about';
import { makeOwnScenes } from './own-scenes';
import { Game, yday } from './game';
import { Downloads, textsOf } from './installed';
import { loadMenus } from './menu-bar';
import { DialogOptions, Options, SaverOptions } from './options';
import { Place, sceneDir } from './place';
import { makeTipsBar } from './tips-bar';
import { arrive } from './travel';
import { loadWallpaper, loadWallpaperNames } from './wallpaper';

/** Every game has these, whatever is installed. (The Editor cannot be visited.) */
const ALWAYS = ['Family Room', 'Adoption Center', 'Clothes Closet', 'Toy Closet', 'Editor', SCREEN_SAVER, DESKTOP, 'Playpen'];
/** None of the rooms, but places of the program's own. */
const OPEN: Readonly<Record<string, new () => Playpen>> = { Playpen, [DESKTOP]: Desktop, [SCREEN_SAVER]: ScreenSaver };
const EDITOR = 'Editor', PLAYPEN = 'Playpen', HOME = 'Family Room', ADOPTION_CENTER = 'Adoption Center';
const BOTH_GAMES = 2;
const HALF_FRAME = 17;

export interface StartOptions {
  /** The session's rules and random numbers; what is left out is as in the faithful version. */
  readonly ours: SessionContext;
  /** Milliseconds since the computer was started: where the faithful version's random numbers begin. */
  readonly uptime: number;
  /** The time, in seconds since 1970, and how much of it local time is ahead. */
  readonly now?: number;
  readonly tz?: ((time: number) => number) | null;
  readonly registry?: unknown;
  readonly store?: Map<string, Uint8Array> | Game['store'] | null;
  readonly pictures?: Game['pictures'] | null;
  /** Scenes that players made, and who can read pictures that this engine cannot (JPEG). */
  readonly scenes?: Game['scenes'] | null;
  readonly decodePicture?: Game['decodePicture'];
  readonly pal: unknown;
  readonly itable: unknown;
  readonly product?: number;
  readonly kitFor: Game['kitFor'];
  readonly PetSprite: unknown;
  /** What the breeds look like, for one who has it already. */
  readonly library?: BreedLibrary | null;
  /** Files of pets that are put out of the way without being read. */
  readonly unusable?: ReadonlySet<string>;
  /** The computer's screen, and as much of it as no task bar covers; without it the screen saver and the Desktop are as large as every other place. */
  readonly desktop?: readonly [screen: readonly [number, number], work: readonly [number, number]] | null;
  /** Only these places can be visited: for tests, which start faster so. */
  readonly only?: readonly string[] | null;
  /** In the place of the Playpen, and how large the window is then: a pet on a web page (src/player). */
  readonly pen?: { readonly own: Playpen; readonly size: readonly [w: number, h: number]; readonly toys: readonly string[] } | null;
}

/** The clothes of all pets in these files are loaded: a pet comes at once, dressed. */
export async function preloadStoredClothes(io: unknown, store: { values(): Iterable<Uint8Array> }): Promise<void> {
  const worn: Label[] = [];
  for (const file of store.values()) {
    try { worn.push(...clothesIn(file)); } catch { /* no pet: loadAdoptedPets says so */ }
  }
  await loadSaved(io as never, worn);
}

export async function startGame(io: Io, options: StartOptions): Promise<Game> {
  const { ours, uptime, now = 0, tz = null, product = BOTH_GAMES } = options, seed = Math.trunc(uptime / HALF_FRAME);
  const game: Game = Object.assign(new Game(), ours, { io, uptime, now, localAhead: tz, pal: options.pal, itable: options.itable, kitFor: options.kitFor, PetSprite: options.PetSprite });
  game.rng = new PortNumbers(seed);
  // (modules that are only handed the random numbers ask those for the session)
  Object.defineProperty(game.rng, 'session', { value: game });
  if (options.pen) { game.windowSize = options.pen.size; game.playpen = [0, 0, ...options.pen.size]; game.startRect = [...game.playpen]; }
  game.statics.circles = new Outlines(game.rng);
  game.statics['PlanSwitchSprite+18'] = (game.rng.rand() >> 2) % 100 >= 50 ? 4 : 0x1d;

  loadOptions(game, (options.registry ?? new Registry()) as Game['reg'], product);
  await loadFiles(game, io, options, product);
  setStageSize(game.playpen[2], game.playpen[3], [1280, 1024]);
  if (options.desktop) {
    const [, [w, h]] = options.desktop;
    game.startRect = [0, 0, w, h];
    setDesk(game, ...options.desktop);
  }
  game.xstage = new Stage(new Uint8Array(game.playpen[2] * game.playpen[3]), game.playpen, game as never);

  loadPets(game);
  game.menubar = await loadMenus(io);
  game.pageTexts = await loadPageTexts(io, game.manifest);
  game.wallpaperNames = await loadWallpaperNames(io);
  await loadWallpaper(game);
  game.voice = new Hearing(game, await Vocabulary.load(io, game.manifest, game.downloads.toyz));
  await makePlaces(game, io, options.only ?? null, options.pen ?? null);
  if (game.loadBoxes.length) {
    game.starting = true;
    game.startTask((function* () { for (const box of game.loadBoxes) yield* box; })());
  }
  startMice(game as never, await loadMiceFiles(io), seed);

  game.shl.timesRun += 1;                                      // how often it was started
  if (!game.adopted.length) game.goToAreaByName(ADOPTION_CENTER);
  game.shl.saves = 1;                                        // from here on everything is written down
  return game;
}

function loadOptions(game: Game, reg: Game['reg'], product: number): void {
  game.reg = reg;
  const shl = game.shl = new Options(isOn(game.fixes, 'CH-05')).load(reg, product, game.now);
  shl.gameRect = [...game.playpen];
  game.dlg = new DialogOptions(isOn(game.fixes, 'OB-08')).load(reg);
  // was the last time on another day?
  const last: number = reg.get('Time Last Launched', game.now), day = (time: number): number => yday(time + (game.localAhead?.(time) ?? 0));
  shl.newDay = day(last) !== day(game.now) ? 1 : 0;
}

async function loadFiles(game: Game, io: Io, { store, pictures, scenes, decodePicture, library, unusable }: StartOptions, product: number): Promise<void> {
  game.downloads = await Downloads.load(io, product);
  game.pictures = pictures ?? new Map();
  game.scenes = scenes ?? new Map();
  game.decodePicture = decodePicture ?? null;
  game.store = store ?? new Map();
  if (unusable) game.unusable = unusable;
  game.manifest = io.manifest ?? await io.fetchJson('manifest.json') as Game['manifest'];
  game.geneticsLib = library ?? await BreedLibrary.load({ ...io, manifest: game.manifest } as never);
  await preloadStoredClothes(io, game.store);
  for (const [id, text] of await textsOf(io, game.manifest, 'Petz_4')) game.strings.set(id, text.replace(/\\n/g, '\n'));
  game.adptStrips = await loadAdptStrips(io, game.manifest);
}

function loadPets(game: Game): void {
  Files.loadAdoptedPets(game);
  game.reg.set('Time Last Launched', game.now);
  game.ssv = new SaverOptions(game.reg);
  Files.setNumAdoptedPetz(game);
}

/** The case, the heart and the tips first, which are nowhere yet, then all places with their toys. */
async function makePlaces(game: Game, io: Io, only: readonly string[] | null, pen: StartOptions['pen']): Promise<void> {
  const { moreSids, reg } = game, crib = game.cribRun = cribScene(game as never);
  game.sidRuns.push(crib);
  reserveAll(game as never, (reg as unknown as Partial<Registry>).names?.() ?? []);
  await loadShelfKits(io, game as never);
  const theCase = game.case = new CarryingCase(game as never, await loadCaseStrips(io), reg.get('Case Size', 1), reg.get('Case Spot', null));
  Object.assign(theCase.s, { caseDraw: () => theCase.drawOps(), ownDirty: () => theCase.hostedIds() });
  // (the case's door, the hand and "nobody" have numbers too)
  moreSids.add(theCase.sid!);
  game.reserveId();
  game.heart = await Heart.load(game, io, () => game.newSessionId(1000));
  moreSids.add((game.heart.s.vars as { sid: number }).sid);
  game.reserveId();
  game.banner = await makeTipsBar(game, io as never);
  moreSids.add(game.banner.s.vars.sid as number);
  game.reserveId();

  const flags = new Map<string, number>(game.downloads.areas.map((e: { name: string; flags: number }) => [e.name, e.flags]));
  const make = async (name: string): Promise<void> => { game.areas.push(new Place(name, flags.get(name), name === EDITOR || (only && !only.includes(name)) ? null : await makeScene(game, io, name, pen?.own))); };
  for (const toy of pen?.toys ?? []) await crib.loadToy(io, toy);
  for (const name of ALWAYS) {
    if (name === SCREEN_SAVER && !only) {
      game.reserveId();                                    // (the mouse hole of the Editor's)
      for (const toy of game.downloads.toyz) if (!toy.extra && !game.kitOf(toy.name)) await crib.loadToy(io, toy.name);
    }
    await make(name);
  }
  for (const name of flags.keys()) if (!game.find(name)) await make(name);
  await makeOwnScenes(game, only);
  releaseAll(game as never);

  const last = game.find(reg.get("Oberon's Area", HOME));
  game.current = game.pending = last?.run ? last : game.find(HOME)!;
  if (game.localAhead) for (const run of [...game.runs(), crib]) (run as { clock?: () => number[] }).clock = () => game.wallClock();
  arrive(game, game.current);
}

async function makeScene(game: Game, io: Io, name: string, pen?: Playpen): Promise<Place['run']> {
  const more = { palette: game.pal, inverse: game.itable };
  const Open = OPEN[name];
  if (Open) return loadScene(io, name, game as never, { kind: Room, own: (name === PLAYPEN && pen || new Open()) as unknown as Recipe['own'], state: { product: game.shl.product, flags: {}, choices: {} }, ...more });
  const dir = sceneDir(name), file = await io.fetchJson(`scenes/${dir}.json`);
  return loadScene(io, dir, game as never, { kind: ROOMS[dir]!, state: defaultState(file as never, game.shl.product), ...more });
}
