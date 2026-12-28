// What a body looks like: its balls and their colours, the lines between them, spots, garments, fur, and
// the sizes of its parts. Read from a description (read-looks.ts), made younger or older (growing.ts), and
// changed by paint, clothes and food while the pet plays.
//
// Most is said ball by ball, in lists as long as a body can be: first the balls of the skeleton, which the
// animations move, then those the breed adds to them, which go along with one of the skeleton's.
//
// The names are the faithful version's.
import { PORT_RULES, type Fixes } from '@/core/fixes';
import type { Outfit } from '../clothes/outfit';
import { KEY_BALLS, type KeyBall } from './body-parts';
import type { Description } from './description';
import { blendLooks } from './growing';
import { readLooks } from './read-looks';

export const MOST_BALLS = 512;
export const FUR_COLOURS = 15;

export interface TextureUse { file: string; flag: number; solid: boolean; /** for see-through ones, how much */ level: number; p1: number; p2: number }

/** A line between two balls. */
export interface LineSpec {
  start: number; end: number; fuzz: number;
  color: number; leftColor: number; rightColor: number;
  /** Thickness at its ends, in percent of the balls. */
  startThick: number; endThick: number;
  /** How it is outlined, and whether it is drawn after its balls. */
  field20: number; field24: boolean;
}

/** A ball the breed adds: it goes along with a ball of the skeleton. */
export interface AddedBall {
  base: number; x: number; y: number; z: number;
  color: number; outlineColor: number; fuzz: number; group: number; outline: number;
  ballSize: number; bodyArea: number;
  /** Of the group of balls that show together, such as the tongue. */
  addGroup: number;
  texture: number;
  /** Its size is that of this ball and `ballSize` more; its base's if negative. */
  sizeBaseBall: number;
  /** The base as the file says it: that can be an added ball too. */
  declaredBase: number;
  index: number;
}

/** A spot on a ball. */
export interface PaintSpot {
  /** In percent of the ball. */
  diameter: number;
  dir: number[];
  color: number; outlineColor: number; fuzz: number; outline: number; group: number; texture: number;
  /** Is it fixed to the ball (or to the screen)? */
  flag44: boolean;
  baseColor: number; ball: number;
}

/** A ball put elsewhere than the skeleton has it, as seen from the ball `key2`. */
export interface Move { ball: number; x: number; y: number; z: number; key2: number }
/** `projected` is pulled to `stationary` or pushed away from it: to `amount` percent of the distance. */
export interface Projection { stationary: number; projected: number; amount: number }

/** The pose for the portrait. */
export interface HeadShot {
  scale: number; frame: number; rotation: number; roll: number; tilt: number;
  headRotation: number | null; headTilt: number | null; headCock: number | null;
  eyelidHeight: (number | null)[]; eyelidTilt: (number | null)[];
  eyeTarget: number[] | null;
}

export interface Garment { kind: string; slot: number; dll: string; clz: string; /** nothing at all goes there */ removesSlot: boolean }
export interface GarmentFit { slot: number; offset: number[]; scale: number }

/** How the genes for fur colours apply to a breed. */
export interface Fur {
  /** For each of a pet's five colours a ball that shows it. */
  traits: { baseBall: number | null; rampBase: number | null }[];
  /** For each group of balls and spots the colour it takes, -1 for none; `excluded`: [colour, ball] that have a colour whatever their group says. */
  colorAreaTrait: number[]; excluded: number[][];
  patternAddBalls: number[];
  markings: { groupType: number; balls: number[]; paintBalls: number[][] }[];
  markingFactor: number | null; spotFactor: number | null;
}

const every = <T>(value: () => T, n = MOST_BALLS): T[] => Array.from({ length: n }, value);

function copyOf<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copyOf) as T;
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copyOf(x)])) as T;
  return v;
}

export class Looks {
  /** How many balls the skeleton has, and how many the breed adds. */
  numBallz: number;
  numAddBallz = 0;
  lnzVersion = 1;
  species = 0;

  // of each ball
  color = every(() => 248);
  /** The colour it had before it was painted. */
  baseColor = every(() => 248);
  outlineColor = every(() => 244);
  outlineType = every(() => 2);
  /** How ragged it is. */
  fuzz = every(() => 1);
  /** The fur colour it goes with. */
  group = every(() => -1);
  ballTexture = every(() => -1);
  /** Does its pattern turn with it? */
  textureRotate = every(() => true);
  /** How much bigger than the skeleton's it is. */
  sizeDiff = every(() => 0);
  /** How it changes when the pet is as thin or as fat as can be. */
  thin = every(() => 0);
  fat = every(() => 0);
  bodyArea = every(() => 0);
  /** Not drawn. */
  omit = every(() => false);
  paintBallz: PaintSpot[][] = every(() => []);
  /** Its lines, by their place in lineSpecs. */
  ballLines: number[][] = every(() => []);

  addBalls: AddedBall[] = [];
  numAddGroups = 0;
  /** An added ball takes its size from another than its base. */
  addBallSizeBaseUsed = false;
  lineSpecs: LineSpec[] = [];
  whiskers: number[][] = every(() => [0, 0, 0], 16);
  textureList: TextureUse[] = [];

  keyBalls = Object.fromEntries(KEY_BALLS.map((k) => [k, -1])) as Record<KeyBall, number>;
  hasTongue = false;
  hasChin = false;
  hasJaw = false;
  eyes = { rightEye: -1, leftEye: -1, rightIris: -1, leftIris: -1 };
  eyelidColor = [244, 244, -1];
  headShot: HeadShot | null = null;
  headRotationLimits: [low: number, high: number] = [-80, 80];
  headTiltLimits: [low: number, high: number] = [-75, 75];
  /** The ball that stays in place when nothing else is said. */
  defaultGlueBall = -1;

  // the build
  bodyExtension = 0;
  faceExtension = 0;
  earExtension = 100;
  legExtension: [rear: number, front: number] = [0, 0];
  headEnlargement: [percent: number, more: number] = [100, 0];
  feetEnlargement: [percent: number, more: number] = [100, 0];
  defaultScales: [body: number, balls: number] = [100, 130];
  moves: Move[] = [];
  projectBalls: Projection[] = [];
  projectUsesAddBalls = false;

  flatClothing: Garment[] = [];
  addClothing: Garment[] = [];
  clothingAdjust: Record<string, GarmentFit> = {};
  /** What the pet wears; none: nothing yet. */
  declare clothing?: Outfit | null;
  /** More raggedness for each ball, from paint. */
  declare extraFuzz?: number[];
  fur: Fur | null = null;
  /** The fur colours nothing on the body has. */
  unusedColorAreas: number[] = every(() => 0, FUR_COLOURS).map((_, i) => i);

  // how it is drawn
  drawLinezBeforeBallz = 1;
  circleRenderMode = 0;
  lineRenderMode = 0;
  zShadeSlope = 0;
  drawSmallBalls = 1;

  forceToFemale = 0;
  forceToMale = 0;
  sounds = '';
  breedName = '';
  /** The file that describes the breed's young. */
  littleOne = '';
  additionalFrames = '';

  #fixes: Fixes = PORT_RULES;

  /** `numBallz`: of the skeleton, unless the description says it. */
  constructor(readonly c: Description, numBallz = -1) { this.numBallz = numBallz; }

  load(): this {
    readLooks(this.c, this);
    return this;
  }

  /** The deviations from the faithful version that count when it grows; they are the session's, not copied with the looks. */
  growBy(fixes: Fixes): void { this.#fixes = fixes; }

  /** Becomes the same as another's. */
  copy(from: Looks): this {
    const { c, clothing, ...rest } = from;
    for (const k of Object.keys(this)) if (!(k in from)) delete (this as Record<string, unknown>)[k];
    Object.assign(this, copyOf(rest), { c });
    if ('clothing' in from) this.clothing = clothing?.copy() ?? null;
    return this;
  }

  /** Becomes something between a breed's adult and its young: `youth` percent of the latter. */
  average(adult: Looks, child: Looks, youth: number): this {
    blendLooks(this.copy(adult), adult, child, youth, this.#fixes);
    return this;
  }
}
