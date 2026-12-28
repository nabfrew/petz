// What stands in a scene when the player comes in: a scene file lists its things, on what they depend and where they are.
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import type { Point, Rect } from '../mind/sprites';
import { tdiv } from '../math/petmath';
import { half } from '../toys/geometry';

/** What the things of a scene depend on. */
export interface SceneState {
  /** Which games are installed: 0 Catz, 1 Dogz, 2 both. */
  product: number;
  flags: Record<string, boolean | number>;
  /** What was picked at random for this visit: an attraction, places. */
  choices: Record<string, unknown>;
  /** What is made: what is always new at a visit, or what comes back only when the scene is filled for the other game. */
  refill?: boolean;
}

export type Condition = { not: Condition } | { product: number[] } | { flag: string } | { choice: string; is: unknown } | { refill: boolean };

/** A frame of the thing's filmstrip; `group`: the first of that name, with `plus` the one after it. */
export type FrameChoice = { index: number } | { byProduct: number[] } | ({ byFlag: string; groups: string[] } | { group: string }) & { plus?: Condition };

/** What a thing's picture is made of. */
export type Piece = { when?: Condition } & (
  { main: true } | { hostedToys: true } | { picture: unknown }
  /** Another frame of its strip, at the place it has against the main one, and cut off at its own edge. */
  | { frame: FrameChoice; at: 'bounds' });

type Placement = 'bounds' | { rect: Rect } | { topLeft: Point } | { centre: Point; computed?: Rect } | { origin: string; centreOffset: Point };

interface ShelfFile { cols: number; rows: number; jitter?: string; toys: [slot: number, name: string][] }

interface ThingFile {
  id: string; when?: Condition; rect: Placement | null; z: number | null; filmstrip?: string; filmstripDir?: string; frame?: FrameChoice | null;
  shelf?: ShelfFile; sortFlag?: boolean; draw?: Piece[] | null; zFix?: { target: string; mode: number }; stacked?: boolean;
}
export interface SceneFile { sprites?: ThingFile[]; flags?: Record<string, { default?: boolean }>; choices?: Record<string, { default: unknown }> }

/** Toys on shelves: their pictures by their place. */
export interface Shelf { cols: number; rows: number; /** The choice that says how far each is moved to the side. */ jitter: string | null; toys: Map<number, Filmstrip> }

export interface SceneThing {
  id: string; strip: Filmstrip | null; frame: number; rect: Rect; z: number; flag: boolean; draw: Piece[] | null;
  zfix: string | null; zmode: number | null; stacked: boolean; shelf: Shelf | null;
}

interface Io { fetchBuf(path: string): Promise<ArrayBuffer>; manifest?: Record<string, string[]> }
type Strips = Map<string, Filmstrip>;

export function defaultState(scene: SceneFile, product = 2): SceneState {
  const defaults = <T>(of: Record<string, { default?: T }> = {}, none?: T): Record<string, T> => Object.fromEntries(Object.entries(of).map(([k, v]) => [k, (v.default ?? none) as T]));
  return { product, flags: defaults(scene.flags, false), choices: defaults(scene.choices) };
}

export function holds(condition: Condition | null | undefined, state: SceneState): boolean {
  if (condition == null) return true;
  if ('not' in condition) return !holds(condition.not, state);
  if ('product' in condition) return condition.product.includes(state.product);
  if ('flag' in condition) return !!state.flags[condition.flag];
  if ('choice' in condition) return state.choices[condition.choice] === condition.is;
  if ('refill' in condition) return condition.refill === (state.refill ?? false);
  throw new Error(`unknown condition ${JSON.stringify(condition)}`);
}

export function frameOf(strip: Filmstrip, choice: FrameChoice, state: SceneState): number {
  if ('index' in choice) return choice.index;
  if ('byProduct' in choice) return choice.byProduct[state.product]!;
  const group = 'byFlag' in choice ? choice.groups[Number(state.flags[choice.byFlag])]! : choice.group, first = strip.commentIndex(group);
  if (first < 0) throw new Error(`${strip.name}: no group ${group}`);
  return choice.plus && holds(choice.plus, state) ? first + 1 : first;
}

// ---------------------------------------------------------------- the files of toys

/** Clothes are made like toys, and are in a folder of their own: where each name was found. */
const folders = new Map<string, string>();
const underscored = (name: string): string => name.replaceAll(' ', '_');
export const toyDir = (name: string): string => folders.get(name) ?? `Toyz/${underscored(name)}`;

const BASE_NAME = '1002', TEXTS = 'STRING/63.txt';
/** Whether the game has a toy or a garment of that name. */
export const isInGame = (manifest: Readonly<Record<string, unknown>>, name: string): boolean => ['Toyz', 'Clothes'].some((dir) => `${dir}/${underscored(name)}/STRING` in manifest);
/** What the names of a toy's files begin with. */
export async function toyBase(io: Io, name: string): Promise<string> {
  const toy = `Toyz/${underscored(name)}`, clothes = `Clothes/${underscored(name)}`, read = (dir: string): Promise<ArrayBuffer> => io.fetchBuf(`${dir}/${TEXTS}`);
  if (!folders.has(name) && io.manifest && !io.manifest[`${toy}/STRING`] && io.manifest[`${clothes}/STRING`]) folders.set(name, clothes);
  let file: ArrayBuffer;
  const known = folders.get(name);
  if (known) file = await read(known);
  else {
    try { file = await read(toy); folders.set(name, toy); } catch (e) {
      file = await read(clothes).catch(() => { throw e; });
      folders.set(name, clothes);
    }
  }
  const line = new TextDecoder('latin1').decode(file).split(/\r?\n/).find((l) => l.startsWith(`${BASE_NAME}\t`));
  if (!line) throw new Error(`${name}: no string ${BASE_NAME}`);
  return line.slice(BASE_NAME.length + 1);
}

/** The filmstrips that the things need, into `strips`. `all`: also of those that are not there now. */
export async function loadStrips(scene: SceneFile, io: Io, dir: string, state: SceneState, strips: Strips, all = false): Promise<void> {
  for (const thing of scene.sprites ?? []) {
    if (!all && !holds(thing.when, state) || thing.rect == null || thing.z == null) continue;
    const { filmstrip } = thing;
    if (filmstrip && !strips.has(filmstrip)) strips.set(filmstrip, await loadFilmstrip(io, thing.filmstripDir || dir, filmstrip));
    for (const [, name] of thing.shelf?.toys ?? []) {
      const key = `Toyz/${name}`;
      if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, toyDir(name), `${(await toyBase(io, name)).toUpperCase()}_AWAY`));
    }
  }
}

// ---------------------------------------------------------------- the things

function centredAt([l, t, r, b]: Rect, [x, y]: Point): Rect {
  const dx = x - half(l, r), dy = y - half(t, b);
  return [l + dx, t + dy, r + dx, b + dy];
}

function placed(thing: ThingFile, bounds: () => Rect, state: SceneState): Rect {
  const at = thing.rect!;
  if (at === 'bounds') return bounds();
  if ('rect' in at) return [...at.rect];
  const own = bounds(), [l, t, r, b] = own;
  if ('topLeft' in at) { const [x, y] = at.topLeft; return [x, y, x + r - l, y + b - t]; }
  if ('origin' in at) { const [x, y] = state.choices[at.origin] as Point; return centredAt(own, [x + at.centreOffset[0], y + at.centreOffset[1]]); }
  const rect = centredAt(own, at.centre);
  if (at.computed && String(rect) !== String(at.computed)) throw new Error(`${thing.id}: is at ${rect}, not at ${at.computed}`);
  return rect;
}

/** In the order in which they are made. Their filmstrips have to be in `strips`. */
export function thingsOf(scene: SceneFile, state: SceneState, strips: Strips): SceneThing[] {
  return (scene.sprites ?? []).filter((s) => holds(s.when, state) && s.rect != null && s.z != null).map((s) => {
    const strip = s.filmstrip ? strips.get(s.filmstrip) : null;
    if (strip === undefined) throw new Error(`${s.filmstrip}: filmstrip not preloaded`);
    const frame = strip && s.frame ? frameOf(strip, s.frame, state) : -1;
    const shelf = s.shelf ? { cols: s.shelf.cols, rows: s.shelf.rows, jitter: s.shelf.jitter ?? null, toys: new Map(s.shelf.toys.map(([slot, name]) => [slot, strips.get(`Toyz/${name}`)!])) } : null;
    return { id: s.id, strip, frame, rect: placed(s, () => strip!.bounds(frame), state), z: s.z!, flag: !!s.sortFlag, draw: s.draw ?? null,
      zfix: s.zFix?.target ?? null, zmode: s.zFix?.mode ?? null, stacked: !!s.stacked, shelf };
  });
}

export async function loadThings(scene: SceneFile, io: Io, dir: string, state: SceneState, strips: Strips = new Map()): Promise<SceneThing[]> {
  await loadStrips(scene, io, dir, state, strips);
  return thingsOf(scene, state, strips);
}

/** Where a toy that is put away lies in its compartment: on the bottom, moved by `to`, but not out at the sides. */
export function shelvedRect(strip: Pick<Filmstrip, 'bounds'>, frame: number, cell: Rect, to: Point): Rect {
  const [l, t, r, b] = strip.bounds(frame), left = half(cell[0], cell[2]) - half(l, r) + l + to[0], width = r - l, bottom = cell[3] + to[1];
  const x = Math.max(Math.min(left, cell[2] - width), cell[0]);
  return [x, bottom - (b - t), x + width, bottom];
}

/** A shelf's toys: the picture, the frame, and where. */
export function shelfPictures({ shelf, rect: [l, t, r, b] }: { shelf: Shelf; rect: Rect }, state: SceneState): [Filmstrip, number, number, number][] {
  const { cols, rows, toys, jitter } = shelf, wide = tdiv(r - l, cols), high = tdiv(b - t, rows), moved = jitter ? state.choices[jitter] as number[] | undefined : undefined;
  return [...Array(cols * rows).keys()].flatMap((i) => {
    const strip = toys.get(i), row = tdiv(i, cols), x = l + wide * (i % cols), y = t + high * row;
    if (!strip) return [];
    const frame = strip.commentIndex('AwayA') + row - rows + 5;            // (of five sizes the largest is for the lowest shelf)
    const [left, top] = shelvedRect(strip, frame, [x, y, x + wide, y + high], [moved?.[i] ?? 0, -5]);
    return [[strip, frame, left, top] as [Filmstrip, number, number, number]];
  });
}
