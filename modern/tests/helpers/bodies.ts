// Small bodies made by hand, for the tests of drawing.
import { Outlines } from '@/sim/draw/outlines';
import { readyScene, type BodyScene, type RawScene } from '@/sim/draw/scene';

/** Random numbers of nobody's session, always the same. */
export const nobody = () => { let seed = 1; return { rand: () => (seed = (Math.imul(seed, 214013) + 2531011) >>> 0) >>> 17 }; };
export const outlines = new Outlines(nobody());
/** Every colour as it is. */
export const colours = Array.from({ length: 256 }, (_, c) => c);

export const ball = (x: number, y: number, r: number, more = {}) => ({ x, y, z: 0, r, color: 50, outline: 60, fuzz: 0, type: -1, texture: -1, extra_fuzz: 0, recoloured: false, area: 1,
  omit: false, active: true, rot: [0, 0, 0], tex_rotate: 0, head: false, ...more });
export const limb = (more = {}) => ({ start: 0, end: 1, fuzz: 0, color: 70, left: 80, right: 80, thick1: 100, thick2: 100, outline: -1, after: 0, ...more });
export const scene = (more: Partial<RawScene>): BodyScene => Object.assign(readyScene({ balls: [], lines: [], whiskers: [], paint: [], eyes: [-1, -1], irises: [-1, -1], eyelid_color: 0, group_color: [],
  tick: 1, stacked: null, clip: null, state: { rot: [0, 0, 0, 0], head: [0, 0, 0], lid0: 0, lid1: 0, lidoff0: 0, lidoff1: 0, look: [0, 0], look_mode: 0, eye_grow: 0 },
  order: more.balls!.map((_, i) => i), zshade: more.balls!.map(() => 0), ...more } as RawScene, []));
