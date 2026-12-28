// Everything about a body that drawing needs, one object per body. The faithful version's pet.js makes it from the
// body's looks (`readyScene` finishes it) and writes the balls' places into it before every drawing.
// Fields keep the faithful version's names, as its mice.js and pet.js touch them too.
import type { Scroll } from './discs';
import { LimbEdges } from './limbs';
import { Spot, type SpotLooks } from './spots';
import type { Canvas8 } from '../body/filmstrip';
import type { Patch } from './picture';
import type { Texture } from './textures';
import type { BodyTurn } from './turning';

export interface BodyBall {
  /** Its place on the screen and how far away it is, in game pixels, and its radius: it is 2 r - 1 pixels wide. */
  x: number;
  y: number;
  z: number;
  r: number;
  color: number;
  outline: number;
  /** What its outline looks like (discs.ts, Edge). */
  type: number;
  /** How ragged it is, and how much more just now (wet, or stroked the wrong way). */
  fuzz: number;
  extra_fuzz: number;
  tex: Texture | null;
  /** 0: the texture does not turn with the ball. */
  tex_rotate: number;
  /** Painted by the player: a limb then takes its colour from it. */
  recoloured: boolean;
  /** The part of the body it belongs to. */
  area: number;
  /** Hidden. */
  omit: boolean;
  /** Extra balls come and go. */
  active: boolean;
  rot: readonly number[];
  head: boolean;
  /** How many shades darker it is for being farther away. */
  shade: number;
  /** What hangs on it: numbers of limbs, whiskers, spots. */
  line_list: number[];
  whisker_list: Whisker[];
  paints: Spot[];
}

export interface Limb {
  start: number;
  end: number;
  fuzz: number;
  /** -1: that of the first ball, below: of the second. */
  color: number;
  left: number;
  right: number;
  /** In percent of the balls' widths. */
  thick1: number;
  thick2: number;
  /** -1: none, 0: the first and last pixel of each row, 1: lines along the sides. */
  outline: number;
  /** Drawn over its balls instead of under them. */
  after: number;
}

export interface Whisker { start: number; end: number; color: number }

/** What the eyes do. */
export interface Eyes {
  /** How far each is closed, in percent, and its lid's slant; 0: the first eye, 1: the second. */
  lid0: number;
  lid1: number;
  lidoff0: number;
  lidoff1: number;
  /** Where they look, for mode 1. Mode 2: straight ahead. */
  look: readonly number[];
  look_mode: number;
  /** How much larger they are, in pixels on every side. */
  eye_grow: number;
}

/** Sprites on a pet (stage/on-body.ts): `one` is under and over its head, those in `arr` lie on the ball of their place. */
export interface Stacked {
  arr: readonly unknown[];
  one: unknown;
  /** How many balls the head has. */
  headTotal: number;
  /** `to`: the picture the pet is drawn into. */
  draw(to: Canvas8, sprite: unknown, mode: StackMode): void;
}
/** 0: on a ball; 1: the back half, before the head; 2: the front half, after it. */
export type StackMode = 0 | 1 | 2;

export interface BodyScene {
  balls: BodyBall[];
  lines: Limb[];
  whiskers: Whisker[];
  paint: SpotLooks[];
  eyes: [first: number, second: number];
  irises: [first: number, second: number];
  eyelid_color: number;
  /** The colours the player painted the groups of balls with; -1: none. */
  group_color: number[];
  _textures: (Texture | null)[];

  // set for every drawing
  state: BodyTurn & Eyes;
  tick: number;
  /** The balls from the farthest to the nearest, and the shade of each. */
  order: number[];
  zshade: number[];
  stacked: Stacked | null;
  /** The body is held in front of something: before the first ball nearer than `threshold`, `fn` takes away what is drawn outside of an opening. */
  clip: { threshold: number; fn(): void; /** For the sharp picture: its rectangle, and the opening it looks out of. */ held?: { rect: readonly number[]; opening: readonly number[] } } | null;
}

/** What pet.js gives: the texture of a ball by its number. */
type RawBall = Omit<BodyBall, 'tex' | 'shade' | 'line_list' | 'whisker_list' | 'paints'> & { texture: number };
export type RawScene = Omit<BodyScene, 'balls' | '_textures'> & { balls: RawBall[] };

export function readyScene(raw: RawScene, textures: (Texture | null)[]): BodyScene {
  const balls = raw.balls.map((b): BodyBall => Object.assign(b, {
    tex: textures[b.texture] ?? null, shade: 0, line_list: [], whisker_list: [], paints: [] }));
  const lines = raw.lines.filter((l) => !balls[l.start]!.omit && !balls[l.end]!.omit);
  // (each ball knows its limbs by a byte: there are never as many as 256)
  lines.forEach((l, i) => { for (const b of [l.start, l.end]) balls[b]!.line_list.push(i); });
  for (const w of raw.whiskers) balls[w.start]!.whisker_list.push(w);
  for (const p of raw.paint) balls[p.ball]!.paints.push(new Spot(p));
  return Object.assign(raw, { balls, lines, _textures: textures });
}

/** How a ball's texture follows its turning. */
export interface TextureTurn {
  /** What the ball turned by last, and in all. */
  dx: number;
  dy: number;
  acc: Scroll;
  /** Its three axes, as they were then. */
  axes: [number, number, number][];
}

/** What a body's drawing remembers from one time to the next. */
export class DrawingMemory {
  readonly texrot = new Map<number, TextureTurn>();
  lines = new LimbEdges();
  /** Set: what lies on the body is also kept by itself, in the order it was drawn, for the sharp picture. */
  record: Recorded[] | null = null;
}
export interface Recorded { sprite: unknown; mode: StackMode; patch: Patch | null }

/** The one set of ragged edges of limbs a session has; `statics`: what the faithful version keeps for a session under a name. */
export const sessionEdges = (statics: Record<string, unknown>): LimbEdges => (statics.Vertex4List ??= new LimbEdges()) as LimbEdges;
