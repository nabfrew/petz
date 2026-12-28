// The things in a scene as a mind sees them: what a sprite is, and finding sprites, in the area, in
// each other, in the hand, in the carrying case. Nothing here changes anything.
import type { BodyDrawer } from '../draw/drawer';
import type { Marks } from '../stage/dirty';
import { Attr, Kind, Species, Type } from './words';
import type { Brain, Shell } from './brain';
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '@/sim/context';
import type { BallzBody } from '../body/ballz-body';
import type { ScriptPlayer } from '../body/script-player';

export type Point = [x: number, y: number];
export type Rect = [left: number, top: number, right: number, bottom: number];

/** The player's hand. It is no object of the scene, only a name for one. */
export const CURSOR = 'cursor';
/** The carrying case, wherever it is; its sprite is `theCase(run).s`. */
export const CASE = 'case';

/** Anything that can be the subject of a goal, an event or a feeling. null: nobody in particular. */
export type Thing = Sprite | typeof CURSOR | typeof CASE | null;

export interface Sprite extends Marks {
  /** Its name within its scene. */
  id: string;
  /** Its number within the session, if it has one. */
  sid?: number | null;
  /** Sprites count up in the order they were made. */
  alpoN?: number;
  /** Where it is drawn. */
  rect: Rect;
  /** It is a pet: the pet itself, with its brain. */
  pet?: PetBody;
  /** It is a toy: the toy's name. */
  toy?: string;
  /** It is a mouse. */
  mouse?: unknown;
  /** A mouse's: what it is up to; 1: it sits in its hole. */
  state?: number;
  /** The id of the sprite it is drawn right before (zmode 0) or behind (3). */
  zfix?: string | null;
  zmode?: number | null;
  /** The scene is to be sorted by depth again. */
  flag?: boolean;
  /** A toy drawn in balls, as pets are. */
  ballz?: unknown;
  vars?: SpriteVars;
}

export interface SpriteVars {
  /** Its properties, by the numbers in `Attr`. */
  adj?: number[];
  /** About to be taken out of the game. */
  delete?: boolean;
  /** What it holds (a pet, in its mouth), and the one place to hold it in. */
  held?: Sprite | null;
  heldSlot?: (Sprite | null)[];
  /** What lies in it, for things others can lie in; slotted: in fixed places. eopen: see Container. */
  hosted?: (Sprite | null)[];
  slotted?: boolean;
  eopen?: Openness;
  /** Fixed to its place: a plant, a tap. */
  rooted?: boolean;
  /** A pet can sit in it. */
  basket?: boolean;
  clot?: unknown;
  /** A mouse's: 1 when it sits in its hole. */
  mouseState?: number;
  /** Its speed in pixels per frame. */
  speed?: number;
  /** Who holds it. */
  holder?: Thing;
  /** Where it was drawn in the last frames, the latest first. */
  trail?: Rect[];
  /** The feather or ball that hangs from a cat teaser. */
  pom?: Sprite | null;
  /** The hermit crab is out of its shell. (A shell that lies there is taken for one that cannot be moved.) */
  out?: number | boolean;
  /** False for what the hand cannot take. */
  grabbable?: boolean | number;
}

/** What a brain needs of its pet's body. */
export interface PetBody {
  /** The pet's own sprite. */
  readonly s: Sprite;
  readonly brain?: Brain | null;
  readonly run: Run;
  /** 1: a cat. */
  readonly species: number;
  readonly isCatz?: boolean;
  readonly isDogz?: boolean;
  /** It only visits. */
  readonly hostChar?: number;
  /** How it is drawn; missing in tests. */
  readonly drawer?: BodyDrawer | null;
  readonly vm: ScriptMachine;
  /** Its balls. */
  readonly xb?: BallzBody;
  /** How it came into the game: made, born or loaded. */
  readonly newpet?: { readonly li?: { readonly guid: Uint8Array } | null; readonly cls: number; initPersonality(b: Brain, breed: string | null): void } | null;
  forwardEvents?(run: Run, sprite: Sprite): void;
  setDrawRect?(rect: Rect): void;
  mapFromUBall(n: number): number;
  pawInAir?(mask: number): unknown;
}

/** What plays its movements, and what it looks like at the moment (`nbs`). */
export type ScriptMachine = ScriptPlayer;

/** A scene as it runs: one of a session's areas, the case's inside or a bare one of a test. */
export interface Run extends HasSession {
  readonly name?: string;
  /** What is directly in the scene, in the order it is drawn. */
  readonly area: (Sprite | null)[];
  /** What is about to come in. */
  readonly crib?: Sprite[];
  /** The carrying case while the pets are where it can be. */
  readonly case?: CarryingCase | null;
  readonly adpt?: { readonly s?: Sprite } | null;
  readonly session?: Session | null;
  readonly rng: { rand(): number };
  readonly props: Record<string, Sprite>;
  readonly beh: Record<string, Behaviour | null>;
  readonly vars: { cursorWiggles?: number; utilSprites?: Record<string, Sprite> } & Record<string, unknown>;
  readonly cursorRect?: Rect | null;
  readonly cursorSpriteState?: { vars: SpriteVars } | null;
  readonly sc: { readonly sprites?: { readonly id: string; readonly class?: string }[] };
  /** What a playpen the player built has of its own. */
  readonly user?: { readonly climbable?: boolean; lairs(run: Run): Sprite[] } | null;
  /** The part of the screen where pets can be. */
  readonly playpen: Rect;
  readonly tick: number;
  readonly now?: number;
  readonly toys?: Sprite[];
  readonly statics?: Record<string, unknown> | null;
  readonly shl?: Shell;
  /** Makes a toy; puts what it needs in place. */
  dllNew?(name: string): Sprite;
  initToy?(toy: Sprite, first?: boolean): void;
  sound?(sprite: Sprite, index: number, loop: number, volume: number, pan: number, pitch: number): void;
  /** Writes something down in the scene's log; some of it is what the sound listens to. */
  event?(sprite: Sprite | null, what: string, ...more: unknown[]): void;
}

export type Session = NonNullable<HasSession['session']> & {
  readonly case?: CarryingCase | null;
  readonly cribRun: Run;
  readonly cursorSpriteState?: { vars: SpriteVars } | null;
  readonly mice?: { readonly s: Sprite; handleSpriteDestroyed(gone: Thing): void }[] | null;
  /** For tests: the pets have lived with every toy. */
  readonly petsKnowToys?: boolean;
  /** Everything that lives with the player; used where a new pet gets to know it all. */
  readonly downloads?: unknown;
  runs(): Run[];
  allPets(): Brain[];
};

/** The code of a toy, a prop or a pet, for what it answers itself. */
export interface Behaviour {
  readonly brain?: Brain | null;
  /** It flies about and cannot be caught by hand. */
  readonly nonGrabbableFlying?: boolean;
  /** It plays a love song. */
  getLove?(run: Run, sprite: Sprite): boolean;
  setShouldIBeDeleted?(run: Run, sprite: Sprite): void;
  /** A hole, and the earth that comes out of it or goes back in. */
  dig?(run: Run, sprite: Sprite, deeper: boolean): void;
  doDigsAnimation?(run: Run, sprite: Sprite, x: number, y: number, way: number): void;
  doFillAnimation?(run: Run, sprite: Sprite, x: number, y: number, way: number): void;
  getSpeed?(run: Run, sprite: Sprite): number;
  /** Of a toy drawn as balls. */
  body?(sprite: Sprite): { setXyzRotation(tilt: number, rotation: number, roll: number, now: boolean): void };
  alignToPet?(run: Run, sprite: Sprite, pet: Sprite, ...how: boolean[]): void;
}

export interface CarryingCase {
  readonly s: Sprite;
  /** 0: folded up to a small icon. */
  readonly size: number;
  /** It stands in the pets' area. */
  inArea(): boolean;
  getDrawPoint(): Point;
  setDrawPoint(x: number, y: number): void;
  setVelocity(x: number, y: number): void;
  fixRects(on: boolean): void;
}

const half = (n: number): number => Math.trunc(n / 2);
export const isSprite = (thing: unknown): thing is Sprite => thing !== null && typeof thing === 'object';

export const isPet = (thing: unknown): thing is Sprite & { pet: PetBody } => isSprite(thing) && 'pet' in thing;
export const isMouse = (thing: unknown): thing is Sprite & { mouse: object } => isSprite(thing) && !!thing.mouse;
/** What the mouse is up to (Doing, mouse-mind.ts); null for anything else. */
export const mouseState = (thing: Thing): number | null => (isSprite(thing) ? (thing.vars as { mouse_state?: number } | undefined)?.mouse_state ?? null : null);
export const isToy = (thing: unknown): thing is Sprite & { toy: string } => isSprite(thing) && 'toy' in thing;
export const isClot = (thing: unknown): thing is Sprite & { vars: { clot: unknown } } => isSprite(thing) && !!thing.vars && 'clot' in thing.vars;
export const isBasketLike = (thing: unknown): boolean => isSprite(thing) && !!thing.vars?.basket;
export const spriteId = (sprite: Sprite): number | null => sprite.sid ?? null;

// ---------------------------------------------------------------- properties

/** How many properties a sprite has room for. */
export const ADJ_N = 64;

function petAttributes(pet: Sprite & { pet: PetBody }): number[] {
  const attrs = new Array<number>(ADJ_N).fill(-1), cat = pet.pet.species === 1;
  attrs[Attr.type] = Type.pet;
  attrs[Attr.species] = cat ? Species.cat : Species.dog;
  attrs[Attr.stuff] = cat ? 16 : 18;
  attrs[Attr.fall] = 50;
  attrs[Attr.sink] = 0;
  (pet.vars ??= {}).adj = attrs;
  return attrs;
}

/** A property of a sprite; -1 when it does not have it. */
export function getAdj(sprite: Sprite, attr: number): number {
  const attrs = isPet(sprite) ? sprite.vars?.adj ?? petAttributes(sprite) : sprite.vars?.adj;
  return attrs?.[attr] ?? -1;
}

/** The same of anything; the hand counts as a prop. */
export const attributeOf = (thing: Thing, attr: number): number =>
  (isSprite(thing) ? getAdj(thing, attr) : attr === Attr.type && thing === CURSOR ? Type.prop : attr === Attr.fall ? 50 : attr === Attr.sink ? 0 : -1);

/** Fixed to its place, like a plant. */
export const isRooted = (thing: Thing): boolean => isSprite(thing) && !!thing.vars?.rooted;

// ---------------------------------------------------------------- tests to search with

export const M_ALL = 0, M_NONE = 2;
/** Every condition must hold, or none may. */
export type Mode = typeof M_ALL | typeof M_NONE;
export const T_EQ = 0, T_GE = 1, T_LE = 2, T_NE = 3;
export type Comparison = typeof T_EQ | typeof T_GE | typeof T_LE | typeof T_NE;
export type Condition = readonly [attr: number, test: Comparison, value: number];

/** What a search is for: everything, here. Sprites on their way out never match. */
export class Match {
  constructor(readonly kind: Mode = M_ALL) {}
  protected test(_sprite: Sprite): boolean { return true; }
  /** The sprite if it is one of those looked for, else null. */
  screenAlpo(sprite: Sprite | null): Sprite | null {
    return sprite !== null && !sprite.vars?.delete && this.test(sprite) === (this.kind !== M_NONE) ? sprite : null;
  }
  countMatch(sprites: (Sprite | null)[]): number { return sprites.filter((s) => this.screenAlpo(s) !== null).length; }
}

export class PetzMatch extends Match { protected override test(s: Sprite): boolean { return isPet(s); } }
export class ToyzMatch extends Match { protected override test(s: Sprite): boolean { return isToy(s); } }
export class ClotMatch extends Match { protected override test(s: Sprite): boolean { return isClot(s); } }
export class MiceMatch extends Match { protected override test(s: Sprite): boolean { return isMouse(s); } }
/** Pets and mice. */
export class ChrzMatch extends Match { protected override test(s: Sprite): boolean { return isPet(s) || isMouse(s); } }

const COMPARE: Record<Comparison, (a: number, b: number) => boolean> = {
  [T_EQ]: (a, b) => a === b, [T_GE]: (a, b) => a >= b, [T_LE]: (a, b) => a <= b, [T_NE]: (a, b) => a !== b,
};

/** Sprites with certain properties. */
export class AdjMatch extends Match {
  private readonly conditions: Condition[];
  constructor(kind: Mode = M_ALL, conditions: readonly Condition[] = []) { super(kind); this.conditions = [...conditions]; }
  append(attr: number, test: Comparison, value: number): void { this.conditions.push([attr, test, value]); }
  override screenAlpo(sprite: Sprite | null): Sprite | null {
    if (sprite === null || sprite.vars?.delete) return null;
    const holds = ([attr, test, value]: Condition): boolean => COMPARE[test](getAdj(sprite, attr), value);
    return (this.kind === M_NONE ? !this.conditions.some(holds) : this.conditions.every(holds)) ? sprite : null;
  }
}

// ---------------------------------------------------------------- what lies in what

/** Whether what is inside can be got at: 0 not at all, 1 only the last thing put in, 2 all of it by hand, 3 all of it. */
export type Openness = 0 | 1 | 2 | 3;

/** What holds other sprites: the area, the case, a box or bowl, a pet's mouth. */
export interface Container { readonly children: (Sprite | null)[]; readonly eopen: Openness }

/** Toys that hold others, but do not say how open they are. */
const TOY_OPENNESS: Record<string, Openness> = { 'Coal Bag': 1, 'Olive Treat Dish': 1, 'Circus Cannon': 3 };

export const areaHost = (run: Run): Container => ({ children: run.area, eopen: 3 });

/** The carrying case, wherever it is. None in the Adoption Center. */
export const theCase = (run: Run | null | undefined): CarryingCase | null => run?.case ?? run?.session?.case ?? null;

/** What is in a sprite; null when nothing can be in it. */
export function hostOf(thing: Thing | undefined, run: Run | null = null): Container | null {
  const sprite = thing === CASE ? theCase(run)?.s : thing;
  if (!isSprite(sprite)) return null;
  if (isPet(sprite) || isMouse(sprite)) return { children: (sprite.vars ??= {}).heldSlot ??= [null], eopen: 3 };
  const v = sprite.vars;
  if (!v?.hosted) return null;
  return { children: v.hosted, eopen: v.eopen ?? TOY_OPENNESS[sprite.toy ?? ''] ?? 3 };
}

const isContainer = (x: Container | Thing): x is Container => x !== null && typeof x === 'object' && 'children' in x;

/**
 * How far a search goes. Without any of them it stays at the top; the others go on into what is found
 * there: F_ALL into everything, F_OPEN into what a hand can reach into, F_AREAS into what is quite open.
 * F_CLEAR empties the list first.
 */
export const F_ALL = 2, F_OPEN = 4, F_AREAS = 8, F_CLEAR = 16;

/** Adds what is in `where` and matches to `out`, in the order it lies there; says how many. */
export function getHostList(where: Container | Thing, out: Sprite[], match: Match, flags: number, run: Run | null = null): number {
  const host = isContainer(where) ? where : hostOf(where, run);
  if (host === null) return 0;
  if (flags & F_CLEAR) out.length = 0;
  const depth = flags & ~F_CLEAR, start = out.length, inside = host.children;
  const take = (sprite: Sprite | null, deeper: boolean): void => {
    if (sprite === null) return;
    if (match.screenAlpo(sprite) !== null) out.push(sprite);
    const h = deeper ? hostOf(sprite, run) : null;
    if (h !== null) getHostList(h, out, match, depth, run);
  };
  if (!(depth & (F_ALL | F_OPEN | F_AREAS))) for (const s of [...inside]) take(s, false);
  else {
    const needs = depth & F_ALL ? 0 : depth & F_OPEN ? 1 : 3;
    if (host.eopen < needs) return 0;
    if (needs === 1 && host.eopen === 1) take(inside.at(-1) ?? null, true);
    else for (let i = 0; i < inside.length; i++) take(inside[i]!, true);     // (things may move while it looks)
  }
  return out.length - start;
}

/** Everything that matches in one place, as a list of its own. */
export function collect(where: Container | Thing, match: Match, flags: number, run: Run): Sprite[] {
  const out: Sprite[] = [];
  getHostList(where, out, match, flags, run);
  return out;
}

// ---------------------------------------------------------------- what a pet can find

/** A brain, or whoever else looks about like one (a mouse). */
type Looker = Pick<Brain, 'pet' | 'rng' | 'userGrabSprite'>;

const petsInArea = (run: Run): Sprite[] => collect(areaHost(run), new PetzMatch(), 0, run);

/** Searches one place, or the area and the mouths of the pets in it. */
function search(b: Looker, where: Thing, match: Match, everywhere: boolean): Sprite[] {
  const run = b.pet.run, flags = everywhere ? F_ALL : 0;
  if (where !== null) return collect(where, match, flags, run);
  const out = collect(areaHost(run), match, flags, run);
  for (const p of petsInArea(run)) getHostList(p, out, match, 0, run);
  return out;
}

/** What is a toy but not to play with: holes in the ground, and the quirky 0x1C. */
const TOYS: readonly Condition[] = [[Attr.type, T_EQ, Type.toy], [Attr.kind, T_NE, Kind.hole], [Attr.kind, T_NE, 28]];

/**
 * All toys in the area, or in `where`. everywhere: also those inside others. loose: only what can be
 * carried off. They go into `out`, after what is in it with `append`.
 */
export function getAllToys(b: Looker, everywhere = false, where: Thing = null, out: Sprite[] | null = null, loose = false, append = false): Sprite[] {
  const found = search(b, where, new AdjMatch(M_ALL, loose ? [...TOYS, [Attr.kind, T_NE, Kind.planted], [Attr.size, T_LE, 99]] : TOYS), everywhere);
  if (out === null) return found;
  if (!append) out.length = 0;
  out.push(...found);
  return out;
}

/** One sprite with certain properties, drawn with the faithful version's own stream: for the faithful version's modules, which pass `attr, test, value` in a row up to -1. */
export function myGet1AlpoByAdj(b: Looker, everywhere: unknown, where: Thing, ...terms: (number | number[])[]): Sprite | null {
  const flat = terms.flat(), conditions: Condition[] = [];
  for (let i = 0; i < flat.length && flat[i] !== -1; i += 3) conditions.push([flat[i]!, flat[i + 1] as Comparison, flat[i + 2]!]);
  const found = search(b, where, new AdjMatch(M_ALL, conditions), !!everywhere);
  return found.length ? found[(b.rng.rand() >> 2) % found.length]! : null;
}

/** All sprites in the area, or in `where`, with certain properties. */
export const findByAttributes = (b: Looker, conditions: readonly Condition[], everywhere = false, where: Thing = null): Sprite[] =>
  search(b, where, new AdjMatch(M_ALL, conditions), everywhere);

/** The other pets out, wherever they are in the area; `species`: only cats or dogs. Also whether there are any. */
export function getOtherPetSprites(b: Looker, out: Sprite[] | null = null, species = -1): [boolean, Sprite[]] {
  const run = b.pet.run, list = out ?? [];
  const match = species === -1 ? new PetzMatch() : new AdjMatch(M_ALL, [[Attr.species, T_EQ, species]]);
  list.push(...collect(areaHost(run), match, F_ALL, run).filter((s) => s !== b.pet.s));
  return [list.length !== 0, list];
}

/** The holes mice live in, in the order the scene made them. */
export function lairList(run: Run | null): Sprite[] {
  if (!run) return [];
  if (run.user) return run.user.lairs(run);
  return (run.sc.sprites ?? []).filter((s) => String(s.class ?? '').includes('Sprite_Lair'))
    .map((s) => run.props[s.id] ?? run.area.find((q) => q?.id === s.id) ?? null).filter((s) => s !== null);
}

// ---------------------------------------------------------------- the carrying case

/** The case is where the pet is. */
export const isShelfHere = (b: Looker): boolean => b.pet.run.case?.inArea() ?? false;
export const isShelfMinimized = (b: Looker): boolean => isShelfHere(b) && b.pet.run.case!.size === 0;
/** It lies in the case; a mouse: it sits in its hole. */
export function isSpriteInShelf(b: Looker, thing: Thing): boolean {
  if (isMouse(thing)) return thing.vars?.mouseState === 1;
  return isSprite(thing) && isShelfHere(b) && b.pet.run.case!.s.vars!.hosted!.includes(thing);
}

// ---------------------------------------------------------------- where things are

export const cursorRect = (b: Looker): Rect => (b.pet.run.cursorRect ? [...b.pet.run.cursorRect] : [0, 0, 0, 0]);
const middle = (r: Rect): Point => [half(r[0] + r[2]), half(r[1] + r[3])];
export const cursorPoint = (b: Looker): Point => middle(cursorRect(b));
export const drawPoint = (sprite: Sprite): Point => middle(sprite.rect);

/** Where a pet takes a thing to be: what is in the folded case is at the case. */
function placeOf(b: Looker, thing: Thing): Point {
  if (!thing) return [0, 0];
  if (isSpriteInShelf(b, thing) && isShelfMinimized(b)) return drawPoint(b.pet.run.case!.s);
  return thing === CURSOR ? cursorPoint(b) : drawPoint(thing as Sprite);
}

/** From the pet's middle to the thing's, in whole pixels. */
export function getDistanceToSprite(b: Looker, thing: Thing): number {
  const [x, y] = placeOf(b, thing), [px, py] = placeOf(b, b.pet.s);
  return Math.round(Math.hypot(x - px, y - py));
}

/** `q` is drawn after `p`, that is in front of it. */
export function getIsBehind(run: Run, p: Sprite, q: Sprite): boolean {
  const all = collect(areaHost(run), new Match(), F_ALL, run), i = all.indexOf(p);
  return i >= 0 && all.includes(q, i + 1);
}

// ---------------------------------------------------------------- who holds what

/** What a pet or a mouse has in its mouth. */
export const controlSprite = (sprite: Sprite): Sprite | null => sprite.vars?.held ?? null;

/** Whoever holds a thing: the hand, a pet or nobody. */
export function getSpriteHoldingSprite(b: Looker, thing: Thing | undefined): Thing {
  if (!thing) return null;
  if (thing === CURSOR || thing === b.userGrabSprite) return CURSOR;
  return petsInArea(b.pet.run).find((p) => controlSprite(p) === thing) ?? null;
}

export function getWhatThisSpriteIsHolding(b: Looker, thing: Thing): Sprite | null {
  if (thing === CURSOR) return b.userGrabSprite ?? null;
  return isPet(thing) || isMouse(thing) ? controlSprite(thing) : null;
}

/** The sprite a thing lies in, however deep; null for what lies in the area itself. */
export function hostSpriteOf(b: Looker, thing: Sprite): Sprite | null {
  const run = b.pet.run, kase = theCase(run)?.s;
  const todo: (Sprite | null)[] = [...run.area, ...(run.crib ?? [])];
  if (kase && !todo.includes(kase)) todo.push(kase);      // an absent case still holds what is in it
  for (let i = 0; i < todo.length; i++) {
    const inside = hostOf(todo[i], run)?.children ?? [];
    if (inside.includes(thing)) return todo[i]!;
    todo.push(...inside.filter((s) => s !== null));
  }
  return null;
}

/** The code of a toy, wherever it is; null when it has none. */
function behaviourOf(run: Run, thing: Thing): Behaviour | null {
  if (!isToy(thing)) return null;
  const namesake = run.props?.[thing.id];
  if (!namesake || namesake === thing) return run.beh?.[thing.id] ?? null;
  // a toy of another scene, seen in the case: names are per scene
  const home = run.session ? [run.session.cribRun, ...run.session.runs()].find((r) => r.toys!.includes(thing)) : null;
  return home?.beh[thing.id] ?? null;
}

/** In pixels per frame. */
export function getSpeed(run: Run, thing: Thing): number {
  if (thing === CURSOR) return (run?.session ?? run)?.cursorSpriteState?.vars.speed ?? 0;
  if (!isSprite(thing)) return 0;
  return behaviourOf(run, thing)?.getSpeed?.(run, thing) ?? Number(thing.vars?.speed ?? 0);
}

/**
 * The pet cannot get at it: it is part of the scene, rooted, hung on the tree, or in something closed.
 * What a pet holds counts as within reach; what lies in an open hole does not, it has to be dug up. (The original
 * means that too, but asks whether the pet is a hole: OB-390.)
 */
export function isSpriteInStrongContainer(b: Looker, thing: Thing | undefined): boolean {
  if (!thing || isPet(getSpriteHoldingSprite(b, thing))) return false;
  if (isMouse(thing)) return thing.vars?.mouseState === 1;
  const run = b.pet.run, sprite = isSprite(thing) ? thing : null;
  const canBeTaken = sprite?.vars?.grabbable ?? (isPet(thing) || isToy(thing) || thing === CASE);
  if (!canBeTaken && !behaviourOf(run, thing)?.nonGrabbableFlying) return true;
  if (!sprite) return false;
  const holder = hostSpriteOf(b, sprite);
  if (holder !== null && holder === run.case?.s && isShelfMinimized(b)) return true;
  if (sprite.vars?.rooted || (getAdj(sprite, Attr.kind) === 10 && !sprite.vars?.out)) return true;
  if (holder === null) return false;
  return hostOf(holder, run)!.eopen === 0 || (getAdj(holder, Attr.kind) === Kind.hole && isOn(fixesOf(run), 'OB-390'));
}

/** It is rooted, or lies in something that is not a pet's mouth. */
export function isSpriteInContainer(b: Looker, thing: Thing): boolean {
  if (!isSprite(thing) || isPet(getSpriteHoldingSprite(b, thing))) return false;
  const holder = hostSpriteOf(b, thing);
  return (holder !== null && !isPet(holder)) || !!thing.vars?.rooted;
}
