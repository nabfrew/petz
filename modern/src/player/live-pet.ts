// A pet on a web page of the Petz Publisher, without the page: the game's own engine with one pet in a Playpen of its own.
//
// It stands for the plug-in that the browsers of 1999 had for it, and does what that did: the pet is there from the start,
// before the wallpaper that was chosen, with a Milk Bottle and a ball somewhere; there is no carrying case, no menu and no door, nobody
// else comes, and nothing is written down. (The plug-in had the engine of Petz 3; here it is this game's.)
import { APP_FIXES } from '@/core/fixes';
import { frameMs, type Pace } from '@/core/pace';
import { Rng } from '@/core/random';
import { KitPool } from '@/engine/kits';
import { loadSaved } from '@/sim/clothes/labels';
import { newContext } from '@/sim/context';
import { gamePalette, nearestColours, type Rgb } from '@/sim/draw/colours';
import { readTexture, type TextureFile } from '@/sim/draw/textures';
import { BreedLibrary } from '@/sim/family/breed-library';
import { breedLnz } from '@/sim/family/identity';
import { moduleOfLabel, readPetFile } from '@/sim/files/pet-file';
import { clothesIn } from '@/sim/files/household-files';
import { loadOne } from '@/sim/keeping/records';
import { Registry } from '@/sim/keeping/registry';
import { useBakedLooks } from '@/sim/looks/variants';
import { lookOfCursor } from '@/sim/scene/cursor';
import { Playpen } from '@/sim/rooms/playpen';
import type { Scene } from '@/sim/scene/scene';
import type { Game } from '@/sim/session/game';
import { isInGame } from '@/sim/stage/scene-file';
import { Downloads, productOf } from '@/sim/session/installed';
import type { Pet } from '@/sim/session/pets';
import { startGame } from '@/sim/session/starting';
import { spread } from '@/sim/session/wallpaper';
import { PetSprite } from '@/sim/body/pet-sprite';

/** What the game asks for: its files by their paths, and what there is in each folder. */
export interface PlayerFiles { fetchBuf(path: string): Promise<ArrayBuffer>; readonly manifest: Record<string, string[]> }
export interface PlayerOptions {
  readonly size: readonly [w: number, h: number];
  /** A pet's file, of our kind. */
  readonly pet: Uint8Array;
  /** A picture file of 256 colours; null: the game's own. */
  readonly wallpaper: Uint8Array | null;
  readonly seed: number;
  readonly pace: Pace;
  onError(e: unknown): void;
}

const LOGO = 'Petz_4/BITMAP/508.bmp';
const BOTTLE = 'Milk Bottle', FOR_DOGS = 'Rubber Star Ball', FOR_CATS = 'Yarn Ball';
/** (The bottle came with Catz.) */
export const toysFor = (isDog: boolean, manifest: Readonly<Record<string, readonly string[]>>): readonly string[] => [BOTTLE, isDog ? FOR_DOGS : FOR_CATS].filter((toy) => isInGame(manifest, toy));
/**
 * How far from the edges a pet can still be seen that is with something there: it is above it and to its sides (CH-26). Toys
 * are put out no closer; the plug-in had them anywhere in the window (0x100DF9A0 in npPetz.dll).
 */
const ROOM = { side: 70, above: 130, below: 30 };
/** The upper left corner of a toy. */
export function placeFor(dice: Rng, [w, h]: PlayerOptions['size']): [x: number, y: number] {
  const between = (from: number, to: number, all: number): number => (to > from ? dice.range(from, to) : Math.floor(Math.max(0, all - TOY_SIZE) / 2));
  return [between(ROOM.side, w - ROOM.side - TOY_SIZE, w), between(ROOM.above, h - ROOM.below - TOY_SIZE, h)];
}
/**
 * Where the hand is for the pet, which likes to come to it. A mouse beside the window counts as at the closest place where the
 * pet is seen. (The plug-in took the mouse wherever it was on the screen, 0x100E1F5E, so that the pet went out after it.)
 */
export function handFor(x: number, y: number, [w, h]: PlayerOptions['size']): [x: number, y: number] {
  if (x >= 0 && y >= 0 && x < w && y < h) return [x, y];
  const within = (n: number, from: number, to: number, all: number): number => (from < to ? Math.min(Math.max(n, from), to) : all >> 1);
  return [within(x, ROOM.side, w - ROOM.side, w), within(y, ROOM.above, h - ROOM.below, h)];
}
const TOY_SIZE = 40, FIRST_ID = 1000, A_MINUTE = 60, MS_PER_SEED = 17;
/** Where it stands at first: so far down. */
const STANDS_AT = 0.7;

class PagePen extends Playpen {
  readonly isOnPage = true;
  override readonly banner: boolean = false;
  override readonly menu: boolean = false;
  constructor(private readonly picture: TextureFile) { super(); }
  override loadBackground(run: Scene): void { run.bg = spread(this.picture); (run.session as unknown as Game).loadTilePort(run); }
}

export class LivePet {
  private constructor(private readonly game: Game, private readonly size: PlayerOptions['size'], readonly pet: Pet, readonly palette: readonly Rgb[], readonly frameMs: number) {}

  static async start(files: PlayerFiles, { size, pet: file, wallpaper, seed, pace, onError }: PlayerOptions): Promise<LivePet> {
    const fetchJson = async (path: string): Promise<any> => JSON.parse(new TextDecoder().decode(await files.fetchBuf(path)));
    const palette = await fetchJson('palette.json') as Rgb[], io: any = { fetchBuf: files.fetchBuf, fetchJson, manifest: files.manifest, palette, exeTables: await fetchJson('exe_tables.json') };
    useBakedLooks(await fetchJson('looks.json').catch(() => null));
    const product = productOf(files.manifest), pal = gamePalette(palette), nearest = nearestColours(pal), [{ petz }, library] = await Promise.all([Downloads.load(io, product), BreedLibrary.load(io)]);
    const { loadinfo, petzinfo } = readPetFile(file, library, pal), breed = moduleOfLabel(loadinfo), isDog = loadinfo.load_type === 1, toys = toysFor(isDog, files.manifest);
    if (breed === null) throw new Error('a pet of a breed that is not there');
    const store = new Map([['Pet.pet', file]]), kits = new KitPool(io, onError, 1), registry = new Registry();
    await Promise.all([kits.load(breedLnz(io.manifest, breed)), kits.loadFor(store, petz as never, library), loadSaved(io, clothesIn(file))]);
    registry.set("Oberon's Area", 'Playpen');
    const own = new PagePen(readTexture((wallpaper?.slice().buffer ?? await files.fetchBuf(LOGO)) as ArrayBuffer, pal, nearest)), last = petzinfo.pod.time_44!;
    const game = await startGame(io, {
      uptime: MS_PER_SEED * seed, registry, product, pal, itable: nearest, store, kitFor: kits.take, PetSprite, library, only: ['Playpen'], pen: { own, size, toys },
      // whenever the page is opened, it is a minute after the pet was out the last time: nobody has neglected it
      now: last > 0 ? last + A_MINUTE : Math.floor(Date.now() / 1000), tz: (t) => -60 * new Date(1000 * t).getTimezoneOffset(),
      ours: newContext(frameMs(pace), APP_FIXES, new Rng(seed), 'off'),
    });
    const entry = game.adopted[0];
    if (!entry) throw new Error('the pet cannot be read');
    const { run, shl } = game;
    const dice = new Rng(seed).fork('where the toys are');
    for (const toy of toys) {
      const [x, y] = placeFor(dice, size);
      run.moveToArea(loadOne(run as never, { toy, name: toy, index: 0, sid: game.newSessionId(FIRST_ID), rect: [x, y, x + TOY_SIZE, y + TOY_SIZE], adj: [] }) as never);
    }
    // it comes without a door, as in the screen saver, but is in the middle at once
    const pet = game.makeAdoptedPet(run, entry);
    shl.screenSaver = 1;
    pet.start(null, true);
    shl.screenSaver = 0;
    pet.setDrawPoint(size[0] >> 1, Math.floor(size[1] * STANDS_AT));
    // (nobody's mouse has been here yet, and a phone has none)
    run.move(size[0] >> 1, size[1] >> 1);
    return new LivePet(game, size, pet, pal as never, game.frameMs);
  }

  /** What happened since, for the sounds. (Nothing that the game asks can be answered here.) */
  frame(): readonly unknown[] {
    const { game } = this;
    game.events.length = 0;
    while (game.ui) game.answer(null);
    game.timerFrame();
    return game.events;
  }
  get isDog(): boolean { return !!this.pet.pet.isDogz; }
  /** The list of its sounds. */
  get sounds(): string { return this.pet.pet.s.sounds as string; }
  get room(): unknown { return this.game.run; }
  get wishes(): Game['shl'] { return this.game.shl; }
  /** The picture, in numbers of colours. */
  get pixels(): Uint8Array { const x = this.game.xstage; return (x.redoAll ? this.game.run.bg : null) ?? x.screen; }
  get cursor(): number { return lookOfCursor(this.game.run as never).shape; }

  // ---- the hand
  move(x: number, y: number): void {
    const { run } = this.game, isBusy = run.down || run.rdown || this.holding();
    run.move(...(isBusy ? [x, y] as const : handFor(x, y, this.size)));
  }
  press(x: number, y: number, button: 'left' | 'right', double: boolean): void {
    if (double) this.game.run.dblclick(x, y, button);
    this.game.run.press(x, y, button);
  }
  release(x: number, y: number, button: 'left' | 'right'): void { this.game.run.release(x, y, button); }
  holding(): boolean { return !!(this.game.run.vars as { sUserGrab?: unknown }).sUserGrab; }
  modal(): boolean { return false; }
}
