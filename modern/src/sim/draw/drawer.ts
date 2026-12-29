// What a body is drawn with: its looks and their young, its balls, its textures, and the scene that is made of them.
// `create` loads all that a pet needs, for any number its variants are chosen by; `withSeed` then makes the pet itself.
//
// The fields keep the faithful version's names: its mice fill them in.
import { Rng, type RngState } from '@/core/random';
import type { BallzBody } from '../body/ballz-body';
import { BallzHeader } from '../body/ballz-files';
import { copyBodyState, freshBodyState, type BodyState } from '../body/body-state';
import { findMovements, findTextureFile, type Manifest } from '../looks/art-files';
import { HEAD_AREAS, Kind } from '../looks/body-parts';
import { BREEDS } from '../looks/breeds';
import { FileIndex, fetchDescription, fileText, readDescription, type Description } from '../looks/description';
import { wholeNumber } from '../looks/line-reader';
import { FUR_COLOURS, Looks, type PaintSpot } from '../looks/looks';
import { Variants, type Choices } from '../looks/variants';
import { asWritten } from '../looks/write-looks';
import { drawBody } from './body';
import { gamePalette, nearestColours, pictureColours, type Rgb } from './colours';
import { Outlines } from './outlines';
import { ballTexture, type SavedColours } from './paint';
import type { Picture } from './picture';
import type { PortRng } from './rough';
import { DrawingMemory, readyScene, type BodyScene, type Eyes, type RawScene, type Recorded, type Stacked } from './scene';
import { newSpotMemory, type SpotMemory } from './spots';
import type { Scroll } from './discs';
import { Texture, readTexture, type ShadeTables, type TextureFile } from './textures';

export interface ArtIo {
  fetchBuf(path: string): Promise<ArrayBuffer>;
  manifest: Manifest;
  palette: readonly (readonly number[])[];
  exeTables: { remapA: ShadeTables[0]; remapB: ShadeTables[1] };
}

/** Data that may still have to be fetched: a scene that is run by itself has no more than its files. */
export type LooseIo = { fetchBuf(path: string): Promise<ArrayBuffer>; fetchJson?(path: string): Promise<any> } & Partial<ArtIo>;
const completed = new WeakMap<object, Promise<ArtIo>>();
export function artOf(io: LooseIo): Promise<ArtIo> {
  if (io.manifest && io.palette && io.exeTables) return Promise.resolve(io as ArtIo);
  let art = completed.get(io);
  if (!art) {
    const file = (name: string): Promise<any> => io.fetchJson!(name);
    completed.set(io, art = (async () => ({ fetchBuf: (path: string) => io.fetchBuf(path), manifest: io.manifest ?? await file('manifest.json'), palette: io.palette ?? await file('palette.json'), exeTables: io.exeTables ?? await file('exe_tables.json') }))());
  }
  return art;
}

/** The palette, and what is worked out from it. */
export interface ColourTables { pal: Rgb[]; itable: Uint8Array; translate: number[] }
let lastTables: { of: string; tables: ColourTables } | null = null;
export function colourTables(palette: ArtIo['palette']): ColourTables {
  const of = palette.join();
  if (lastTables?.of !== of) {
    const pal = gamePalette(palette), itable = nearestColours(pal);
    lastTables = { of, tables: { pal, itable, translate: pictureColours(pal, itable) } };
  }
  return lastTables.tables;
}

/** Where the movements of a kind of animal are: the module, and what its files' names begin with. */
const MOVEMENTS: Readonly<Record<number, readonly [module: string, prefix: string]>> = { [Kind.Cat]: ['Catz_4_Rez', 'CAT'], [Kind.Dog]: ['Dogz_4_Rez', 'DOG'] };

/** 'Catz/Bunny/LNZ/BN.lnz' -> 'Catz/Bunny'; null for looks that belong to no breed. */
export function breedOfLooks(path: string): string | null {
  const parts = path.replaceAll('\\', '/').split('/'), i = parts.lastIndexOf('LNZ');
  return i >= 2 ? `${parts[i - 2]}/${parts[i - 1]}` : null;
}

/** What the eyes of a body in that state do. */
export const eyesOf = ({ lids, lid_tilt, eye_target, look_mode }: BodyState): Partial<Eyes> =>
  ({ lid0: lids[0], lid1: lids[1], lidoff0: lid_tilt[1], lidoff1: lid_tilt[0], look: eye_target, look_mode });

export interface CreateOptions {
  /** By this number the variants are chosen (src/sim/looks/variants.ts). */
  seed?: number;
  /** Where the random numbers start that it is drawn with outside of a session. */
  randSeed?: number;
  colors?: ColourTables | null;
  /** More folders to look for textures in, after its own. */
  textureDirs?: readonly string[];
  /** Whose movements it has, if that is not the breed the looks are of. */
  breed?: string | null;
  /** Its looks as a kitten or puppy; else what its description says. */
  child?: string | null;
}

/** All that was loaded for a pet, whatever its number. */
interface Loaded {
  io: ArtIo;
  lnzPath: string;
  breed: string | null;
  kind: number;
  randSeed: number;
  colours: ColourTables;
  descriptionOf(path: string, variants: Choices): Description;
  child: string | null;
  movements: ArrayBuffer;
  breedMovements: { dir: string; prefix: string; header: ArrayBuffer } | null;
  textureFolders: string[];
  textures: Map<string, ArrayBuffer>;
  /** The clothes that any variant names. */
  clothes: Set<string>;
}

/** Descriptions that are in no file, those of mixed pets: by upper-case name (family/kit-names.ts). */
export type OwnTexts = ReadonlyMap<string, string>;

const NOWHERE = 0x5000;

/** While something listens, it is told of every body that was drawn, and what lay on it. */
let listener: ((drawer: BodyDrawer, lying: readonly Recorded[]) => void) | null = null;
export function listeningToBodies(listen: typeof listener, draw: () => void): void {
  listener = listen;
  try { draw(); } finally { listener = null; }
}

export abstract class BodyDrawer {
  io!: ArtIo;
  lnzPath!: string;
  breed: string | null = null;
  library!: string[];
  /** The looks it has now; and those it had when it was made, grown up and young, which these are mixed from. */
  L!: Looks;
  adult: Looks | null = null;
  child: Looks | null = null;
  xb!: BallzBody;
  pal!: Rgb[];
  itable!: Uint8Array;
  /** Which number goes into the picture for each colour of the looks. */
  translate!: number[];
  /** The random numbers whiskers and ragged limbs are drawn with. */
  rng: PortRng | null = null;
  tables!: Outlines;
  dstate!: DrawingMemory;
  /** One for each of L.textureList; clothes add theirs. */
  textures: (Texture | null)[] = [];
  private ownTextures: (Texture | null)[] = [];
  scene!: BodyScene;
  /** Its paint as it was saved last: what it gets back when it has grown. */
  savedColors: SavedColours | null = null;
  seed = 0;
  private loaded: Loaded | null = null;

  protected abstract bodyOf(movements: ArrayBuffer, looks: Looks): BallzBody;
  protected abstract another(): this;

  // ------------------------------------------------------------------ made

  protected async load(io: ArtIo, lnzPath: string, ownTexts: OwnTexts, { seed = 1, randSeed = 1, colors = null, textureDirs = [], breed = null, child = null }: CreateOptions): Promise<this> {
    const files = FileIndex.of(io.manifest), texts = new Map<string, string>(), nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).toUpperCase();
    const read = async (path: string): Promise<string> => {
      const text = ownTexts.get(nameOf(path))?.replaceAll('\r', '') ?? fileText(await io.fetchBuf(path));
      texts.set(path, text);
      return text;
    };
    const description = await fetchDescription(lnzPath, new Variants(seed), files, read), adultTexts = [...texts.values()];
    const kind = wholeNumber(description.firstLine('[Species]') ?? '0');
    if (!MOVEMENTS[kind]) throw new Error(`${lnzPath}: there are no movements for species ${kind}`);
    const [module, prefix] = MOVEMENTS[kind], movements = await io.fetchBuf(`${module}/BHD/${prefix}.bhd`);
    const littleOne = description.firstLine('[Little one]');
    child ??= littleOne ? files.find(littleOne, lnzPath)[0] : null;
    if (child) await fetchDescription(child, new Variants(seed), files, read);
    breed ??= breedOfLooks(lnzPath);

    const textureFolders = [lnzPath.split('/').slice(0, -2).join('/'), ...textureDirs];
    // (a mixed pet has textures of any of its ancestors' breeds; no two breeds have one of the same name)
    if (ownTexts.has(nameOf(lnzPath))) textureFolders.push(...Object.keys(io.manifest).filter((k) => /^(Catz|Dogz)\/[^/]+\/BMP$/.test(k)).map((k) => k.slice(0, -'/BMP'.length)).sort());
    const textures = new Map<string, ArrayBuffer>();
    for (const [name] of adultTexts.flatMap((t) => [...t.matchAll(/[^\s",;]+\.bmp/gi)])) {
      const file = textureFile(name, io.manifest, textureFolders);
      if (file && !textures.has(file)) textures.set(file, await io.fetchBuf(file));
    }
    return this.build({
      io, lnzPath, breed, kind, randSeed, child, movements, textureFolders, textures, colours: colors ?? colourTables(io.palette),
      breedMovements: await ownMovements(io, breed),
      clothes: new Set(adultTexts.flatMap((t) => [...t.matchAll(/"([^"\n]+\.clo)"/gi)].map((m) => m[1]!))),
      descriptionOf: (path, variants) => readDescription(path, variants, files, (p) => {
        const text = texts.get(p);
        if (text === undefined) throw new Error(`${p}: not loaded`);
        return text;
      }),
    }, seed);
  }

  /** The same pet with its variants chosen by another number; or, for one that was saved, as they are given. */
  withSeed(seed: number, variants: Choices | null = null): this { return seed === this.seed ? this : this.another().build(this.loaded!, seed, variants); }

  private build(from: Loaded, seed: number, saved: Choices | null = null): this {
    const { io, lnzPath, kind, colours, movements, breedMovements } = from, [dir, prefix] = MOVEMENTS[kind]!;
    const variants = saved ?? new Variants(seed), finished = (looks: Looks): Looks => (saved ? asWritten(looks) : looks);
    this.loaded = from;
    this.seed = seed;
    this.io = io;
    this.lnzPath = lnzPath;
    this.breed = from.breed;
    this.library = [dir, prefix];
    const description = from.descriptionOf(lnzPath, variants), balls = BallzHeader.of(movements).numBallz;
    description.clothesNamed = from.clothes;
    this.L = finished(new Looks(description, balls).load());
    this.xb = this.bodyOf(movements, this.L);
    Object.assign(this.xb.libs[0]!, { dir, prefix });
    if (breedMovements) this.xb.loadBreedFrames(breedMovements.header, null, breedMovements);
    Object.assign(this, colours);
    ({ rng: this.rng, tables: this.tables } = edgesFor(from.randSeed));
    this.dstate = new DrawingMemory();
    const tables: ShadeTables = [io.exeTables.remapA, io.exeTables.remapB];
    this.textures = this.L.textureList.map((t) => {
      const file = textureFile(t.file, io.manifest, from.textureFolders);
      if (!file) return null;
      const bytes = from.textures.get(file);
      if (!bytes) throw new Error(`${file}: not loaded`);
      return Texture.of(textureOf(bytes, colours), t.flag, t.p1, t.p2, tables);
    });
    this.ownTextures = [...this.textures];
    this.adult = new Looks(description, balls).copy(this.L);
    this.child = from.child ? finished(new Looks(from.descriptionOf(from.child, variants), balls).load()) : this.adult;
    this.rebuildScene();
    return this;
  }

  // ------------------------------------------------------------------ changed

  /** The looks that it has now become a mixture: so many percent of the young. */
  average(youth: number): void {
    this.L.average(this.adult!, this.child!, youth);
    this.textures = [...this.ownTextures];
  }

  /** Its looks are others now: its body and the scene follow, and the clothes are put on again. */
  reloadLinezFile(): void {
    this.xb.reloadLinezFile();
    this.rebuildScene();
    this.L.clothing?.putOnAll(this);
  }

  rebuildScene(): void { this.scene = readyScene(this.rawScene(), this.textures); }

  /** The files of its movements that have to be loaded before it can move: [number of the group, path]. */
  bdtPaths(): [group: number, path: string][] {
    return this.xb.libs.filter(({ files }) => !files).flatMap(({ bhd, g0, dir, prefix }) => Array.from({ length: bhd.numGroups }, (_, g): [number, string] => [g0 + g, `${dir}/BDT/${prefix}${g}.bdt`]))
      .sort((a, b) => a[0] - b[0]);
  }

  // ------------------------------------------------------------------ drawn

  protected rawScene(): RawScene {
    const { L, xb } = this, numbers = Array.from({ length: xb.nb + xb.nadd }, (_, b) => b);
    return {
      balls: numbers.map((b) => ({ x: 0, y: 0, z: 0, r: 0, color: L.color[b]!, outline: L.outlineColor[b]!, type: L.outlineType[b]!, fuzz: L.fuzz[b]!, extra_fuzz: 0,
        texture: ballTexture(L, xb, b), tex_rotate: L.textureRotate[b] ? 1 : 0, recoloured: !!xb.recolored?.[b], area: L.bodyArea[b]!, omit: !!L.omit[b],
        active: false, rot: [0, 0, 0], head: false })),
      // (clothes that were taken off leave lines from nowhere)
      lines: L.lineSpecs.filter((l) => l.start >= 0).map((l) => ({ start: l.start, end: l.end, fuzz: l.fuzz, color: l.color, left: l.leftColor, right: l.rightColor,
        thick1: l.startThick, thick2: l.endThick, outline: l.field20, after: l.field24 ? 1 : 0 })),
      whiskers: L.whiskers.filter(([start, end]) => start !== end).map(([start, end, color]) => ({ start: start!, end: end!, color: color! })),
      paint: numbers.flatMap((b) => L.paintBallz[b]!.map((p: PaintSpot & { scroll?: Scroll; mem?: SpotMemory }) => ({ ball: b, pct: p.diameter, dir: p.dir, color: p.color,
        outline: p.outlineColor, type: p.outline, fuzz: p.fuzz, group: p.group, texture: p.texture, front: p.flag44 ? 1 : 0,
        // (these two outlast the scene)
        scroll: p.scroll ??= [0, 0], mem: p.mem ??= newSpotMemory() }))),
      eyes: [L.eyes.rightEye, L.eyes.leftEye], irises: [L.eyes.rightIris, L.eyes.leftIris],
      eyelid_color: L.eyelidColor[0]!, group_color: [...(xb.groupColor ?? new Array<number>(FUR_COLOURS).fill(-1))],
      state: { rot: [0, 0, 0, 0], head: [0, 0, 0], lid0: 0, lid1: 0, lidoff0: 0, lidoff1: 0, look: [0, 0], look_mode: 0, eye_grow: 0 },
      tick: 0, order: [], zshade: [], stacked: null, clip: null,
    };
  }

  /** The state it is in when nothing is said but the frame. */
  defaultState(frame: number, more: Partial<BodyState> = {}): BodyState {
    const [pet_scale, ball_scale] = this.L.defaultScales;
    return { ...copyBodyState(freshBodyState()), frame, pet_scale, ball_scale, ...more };
  }

  /**
   * Draws it in that state with the upper left of its rectangle at `at`. Its order of balls is kept from one time to
   * the next, and the hand asks for it: a body that is not drawn is another one.
   */
  drawInto(picture: Picture, s: BodyState, [left, top]: readonly number[], eyes: Partial<Eyes> = {}, tick = 0, stacked: Stacked | null = null, clip: BodyScene['clip'] = null): void {
    const { xb, scene, L } = this, [{ balls, radii, bbox, total }] = xb.display(s), dx = left! - bbox[0]!, dy = top! - bbox[1]!;
    scene.balls.forEach((ball, i) => {
      if (i < total) {
        const [x, y, z, tip, turn, lean] = balls[i]!;
        Object.assign(ball, { x: x! + dx, y: y! + dy, z, r: radii[i], rot: [tip, turn, lean], active: i < xb.nb || xb.addActive[i - xb.nb]! > 0 });
      } else Object.assign(ball, { x: NOWHERE, y: NOWHERE, z: 0, r: 0, rot: [0, 0, 0], active: false });
      ball.head = ball.active && HEAD_AREAS.has(xb.area(i));
      ball.omit = !!L.omit[i];
      if (L.extraFuzz) ball.extra_fuzz = L.extraFuzz[i] ?? 0;
    });
    const { lid0 = 0, lid1 = 0, lidoff0 = 0, lidoff1 = 0, look = [0, 0], look_mode = 0 } = eyes;
    scene.state = { rot: [s.rot, s.tilt, s.roll, s.after_tilt], head: [...s.head], lid0, lid1, lidoff0, lidoff1, look: [...look], look_mode, eye_grow: s.eye_grow };
    Object.assign(scene, { tick, stacked, clip, order: xb.order.slice(0, total), zshade: [...xb.shade] });
    picture.translate = this.translate;
    if (!picture.outlines) picture.initCircleLookup(this.tables);
    const memory = this.dstate;
    if (listener) memory.record = [];
    drawBody(scene, picture, this.rng!, memory);
    if (listener) listener(this, memory.record!);
    memory.record = null;
  }
}

/** Random numbers for a body that is drawn outside of any session. */
export function nobodys(seed: number, rng = new Rng(seed)): PortRng {
  return { rng, rand: () => rng.int(0x8000) } as PortRng;
}

const edges = new Map<number, { tables: Outlines; after: RngState }>();
/** The outlines that these random numbers make, the same for each body; and the numbers that come after them. */
function edgesFor(seed: number): { tables: Outlines; rng: PortRng } {
  let made = edges.get(seed);
  if (!made) {
    const rng = new Rng(seed);
    edges.set(seed, made = { tables: new Outlines(nobodys(seed, rng)), after: rng.state() });
  }
  return { tables: made.tables, rng: nobodys(seed, Rng.restore(seed, made.after)) };
}

const pictures = new WeakMap<ArrayBuffer, { colours: ColourTables; file: TextureFile }>();
function textureOf(bytes: ArrayBuffer, colours: ColourTables): TextureFile {
  let made = pictures.get(bytes);
  if (made?.colours !== colours) pictures.set(bytes, made = { colours, file: readTexture(bytes, colours.pal, colours.itable) });
  return made!.file;
}

/** Null: there is none of that name. The game goes on without it. */
function textureFile(name: string, manifest: Manifest, folders: readonly string[]): string | null {
  try { return findTextureFile(name, manifest, folders); } catch { return null; }
}

async function ownMovements(io: ArtIo, breed: string | null): Promise<Loaded['breedMovements']> {
  const name = breed && BREEDS[breed]?.frames;
  if (!name) return null;
  const found = findMovements(name, io.manifest, [breed]);
  if (!found) throw new Error(`${name}: not found`);
  const [dir, file] = found;
  return { dir, prefix: name.split('\\').pop()!.replace(/\.[^.]*$/, ''), header: await io.fetchBuf(`${dir}/BHD/${file}`) };
}
