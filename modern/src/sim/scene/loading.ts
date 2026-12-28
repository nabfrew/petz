// A scene is made when the session starts: its files are loaded, those of every toy that can turn up in it too, for what
// happens in a scene cannot wait. Then it gets its scenery and its toys: those of the last game, or at first its own.
import '../pet/petbrain';                                // (first: the modules of the mind load each other in circles)
import { loadFootStrips } from '../body/footsteps';
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import { readTexture } from '../draw/textures';
import { loadHoleStrips } from '../toys/dug';
import { loadVisitors } from '../rooms/visitor-pet';
import { garmentToy } from '../clothes/garment-toy';
import { loadGarment } from '../clothes/wardrobe';
import { initFillOnce, initLairHost, loadToyzArea, toysToLoad } from '../keeping/records';
import type { Rect } from '../mind/sprites';
import type { RoomKind } from '../rooms/room';
import { byDepth } from '../stage/depth';
import { loadToyTips } from '../session/tips';
import { holds, isInGame, loadStrips, thingsOf, toyBase, toyDir } from '../stage/scene-file';
import { SurfaceMap } from '../toys/ground';
import { bodyKits } from '../toys/toy-body';
import { Toy } from '../toys/toy';
import { makeCode, makeSprite, makeWaiting, only } from './making';
import { Scene, type OwnScene } from './scene';
import type { Io, SceneFile, SceneSession, SceneSprite, SceneState, ToyClass } from './types';

/** Toys that pets may make by themselves. */
const PETS_OWN = ['Hair Ball', 'Fish Bone', 'Bone'];
/** Scenery with this in what the file says about it is made anew for every visit. */
const ANEW = 'InitTempAlpo';

export interface Recipe {
  /** Its room, or for a scene that is none what else there is to know about it. */
  readonly kind: RoomKind;
  readonly own?: OwnScene & { surface(run: Scene): SurfaceMap; readonly sc: SceneFile } | null;
  readonly state: SceneState;
  readonly palette: unknown;
  readonly inverse: unknown;
}

export async function loadScene(io: Io, name: string, session: SceneSession, recipe: Recipe): Promise<Scene> {
  const { kind: Kind, own = null, state } = recipe;
  const sc = own?.sc ?? await io.fetchJson(`scenes/${name}.json`) as SceneFile, run = new Scene(name, sc, state, session);
  // (it needs numbers for its sprites from here on, and the session knows of those of all scenes)
  session.sidRuns.push(run);
  run.user = own;
  run.anew = (sc.sprites ?? []).filter((s) => String(s.created ?? '').startsWith(ANEW) || Kind.alsoMadeAnew.includes(s.id)).map((s) => s.id);
  run.kind = Kind;
  const area = await makeScenery(io, run);
  if (Kind.visitors) await loadVisitors(io, run as never, Kind.visitors as never);
  run.surface = own ? own.surface(run) : await loadGround(io, name, sc.background, run.playpen);
  run.holeStrips = await loadHoleStrips(io as never);
  run.footStrips = await loadFootStrips(io as never);
  run.toyBallz = await bodyKits(io as never);
  if (!own) await loadBackground(io, run, recipe);
  run.ledges = (sc.ledges ?? []).flatMap((l, i) => (holds(l.when, state) ? [[i, [...l.rect] as Rect] as Scene['ledges'][number]] : []));

  const called = own ? name : name.replace(/_/g, ' '), keepsToys = !run.isPassage;
  for (const toy of [...(sc.toys ?? []).map((t) => t.name), ...(keepsToys ? toysToLoad(session.reg, called) : []), ...Kind.toys, ...PETS_OWN]) await run.loadToy(io, toy);
  await Kind.preload(io as never, run as never);

  run.room = new Kind(run as never);
  initFillOnce(session.reg, session.shl, called, (product, again) => fill(run, product, again));
  if (keepsToys) loadToyzArea(run as never, called);
  // (what of the scenery was there before the toys comes after them all the same, until the scene is first sorted)
  run.area.push(...area);
  run.room.ready();
  makeCode(run, Kind.scenery, Object.keys(run.props).filter((id) => !run.anew.includes(id)));
  for (const s of sc.sprites ?? []) if ((s.class ?? '').includes('Sprite_Lair') && holds(s.when, state)) initLairHost(session as never, run.props[s.id]!);
  return run;
}

/** All of its filmstrips, and the things that are there from the start. */
async function makeScenery(io: Io, run: Scene): Promise<SceneSprite[]> {
  const { sc, st, sceneStrips: strips } = run, dir = `Area/${run.name}`, notYet = [...run.anew, ...run.kind.later];
  const now = only(sc, notYet, false);
  await loadStrips(only(sc, notYet), io as never, dir, st, strips, true);
  await loadStrips(now, io as never, dir, st, strips);
  const area = byDepth(thingsOf(now, st, strips).map((s) => makeSprite(run, s)) as never) as unknown as SceneSprite[];
  for (const { id, filmstrip, filmstripDir, z, when } of sc.sprites ?? []) {
    if (filmstrip && z != null && !strips.has(filmstrip) && (notYet.includes(id) || holds(when, st))) strips.set(filmstrip, await loadFilmstrip(io, filmstripDir || dir, filmstrip));
  }
  makeWaiting(run, now);
  return area;
}

/** The toys a scene has at first; `again`: those of the other game, when the player has changed over. */
function fill(run: Scene, product: number, again: boolean): void {
  const state = { ...run.st, product, refill: again };
  for (const toy of run.sc.toys ?? []) if (holds(toy.when, state)) run.makeToy(toy.name, toy.at);
}

async function loadGround(io: Io, name: string, background: string, playpen: Rect): Promise<SurfaceMap> {
  const file = new DataView(await io.fetchBuf(`Area/${name}/SRF/${background.toUpperCase()}.bin`)), HEAD = 12;
  const [cellSize, rows, cols] = [0, 4, 8].map((at) => file.getUint32(at, true)) as [number, number, number];
  const horizon = Array.from({ length: cols }, (_, i) => file.getInt32(HEAD + rows * cols + 4 * i, true));
  return new SurfaceMap({ cellSize, cols, map: new Uint8Array(file.buffer, HEAD, rows * cols), horizon }, playpen);
}

/** Its picture, as large as the scene: what is larger is cut off. */
export async function loadBackground(io: Io, run: Scene, { palette, inverse }: Pick<Recipe, 'palette' | 'inverse'>): Promise<void> {
  const { w, h, img } = readTexture(await io.fetchBuf(`Area/${run.name}/BMP/${run.sc.background.toUpperCase()}.bmp`), palette as never, inverse as never);
  const [, , width, height] = run.playpen, bg = run.bg = new Uint8Array(width * height);
  for (let y = 0; y < Math.min(h, height); y++) bg.set(img.subarray(y * w, y * w + Math.min(w, width)), y * width);
}

// ---------------------------------------------------------------- toys

const strips = new WeakMap<object, Map<string, Promise<Filmstrip | null>>>();
/** A toy may do without: some are drawn as balls. */
function toyStrip(io: Io, dir: string, name: string): Promise<Filmstrip | null> {
  let known = strips.get(io);
  if (!known) strips.set(io, known = new Map());
  const path = `${dir}/${name}`;
  let strip = known.get(path);
  if (!strip) known.set(path, strip = loadFilmstrip(io, dir, name).catch(() => null));
  return strip;
}

/** Loads all that `Scene.dllNew` needs to make this toy. */
export async function loadToy(run: Scene, io: Io, name: string): Promise<void> {
  if (run.toyKit.has(name)) return;
  if (io.manifest && !isInGame(io.manifest, name)) return;                                    // (each of the two games has some that the other has not)
  const base = (await toyBase(io as never, name)).toUpperCase(), dir = toyDir(name), isGarment = dir.startsWith('Clothes/');
  const strip = await toyStrip(io, dir, base), away = await toyStrip(io, dir, `${base}_AWAY`);
  if (isGarment) await loadGarment(io as never, name);
  // (not before the engine is there: the toys and it load each other in circles)
  const code = isGarment ? null : (await import('../toys/catalogue')).CATALOGUE[name] ?? null;
  const Cls = (isGarment ? garmentToy(name) : code?.T ?? Toy) as unknown as ToyClass, classes = (code?.CLASSES ?? {}) as unknown as Record<number, ToyClass>;
  await Cls.preload?.(io, run as never, name);
  if (Cls.LNZ) {
    run.toyBallz ??= await bodyKits(io as never);
    await run.toyBallz.load(Cls.LNZ, dir);
  }
  for (const Part of Object.values(classes)) await Part.preload?.(io, run as never, name);
  run.toyKit.set(name, { strip, away, Cls, classes, bevents: await loadToyTips(io as never, name, run.session.fixes) });
}
