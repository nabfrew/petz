// How a body looks at one moment: which frame of its movements it is in, and everything that is added
// to that. Drawing turns this into balls (ballz-body.ts); the scripts and the fudgers write it.
//
// Every body has two: `nbs`, the state it is drawn in and that the next step works on, and `cbs`, the
// one before. The names are the faithful version's. Angles are 256 to a full turn.

export interface BodyState {
  /** The frame of the movement files. */
  frame: number;
  /** The way it is turned, tipped forward, tipped sideways. */
  rot: number;
  tilt: number;
  roll: number;
  /** The way it faces on the screen: its turn, less the turn the frame itself has. */
  heading: number;
  /** The ball it is turned about; negative: the middle. */
  pivot: number;
  /** The head's turn, tilt and cock. */
  head: number[];
  /** How far each eyelid is closed (right, left), and its slant (left, right). */
  lids: number[];
  lid_tilt: number[];
  /** Where the eyes look, how large each is, and whom they are for: 1 anything, 2 the player. */
  eye_target: number[];
  eye_size: number[];
  look_mode: number;
  eye_grow: number;
  /** The size of the whole body, of its balls, along each axis, and of the legs. */
  pet_scale: number;
  ball_scale: number;
  scale_xyz: number[];
  leg: number[];
  /** A second frame shown through the first: which (-1: none), how much of it in percent, and how far it is moved. */
  blend_frame: number;
  blend_pct: number;
  blend_off: number[];
  /** Layers: movements added on top. Of each, the frame it starts from (-1: none) and the frame it is in; whether it leaves out the turn. */
  diff_a: number[];
  diff_b: number[];
  diff_norot: boolean[];
  /** Turned by this before anything else (toys). */
  pre: number[];
  after_tilt: number;
  after_tilt_fixed: boolean;
  /** Counts the steps: whiskers move by it. */
  tick: number;
  /** The rectangle its balls fill, once it was worked out. */
  bounds?: number[];
}

export const freshBodyState = (): BodyState => ({
  frame: 0, scale_xyz: [0, 0, 0], pet_scale: 0, leg: [0, 0], ball_scale: 0, rot: 0, tilt: 0, roll: 0, after_tilt: 0, after_tilt_fixed: false,
  head: [0, 0, 0], tick: 0, lid_tilt: [0, 0], eye_target: [0, 0], look_mode: 0, eye_size: [0, 0], lids: [0, 0], eye_grow: 0,
  blend_frame: 0, blend_pct: 0, blend_off: [0, 0, 0], pre: [0, 0, 0, 0], diff_a: [0, 0, 0, 0, 0], diff_b: [0, 0, 0, 0, 0],
  diff_norot: [false, false, false, false, false], pivot: -2, heading: 0,
});

export function copyBodyState(s: BodyState): BodyState {
  const copy: BodyState = { ...s, scale_xyz: [...s.scale_xyz], leg: [...s.leg], head: [...s.head], lid_tilt: [...s.lid_tilt], eye_target: [...s.eye_target],
    eye_size: [...s.eye_size], lids: [...s.lids], blend_off: [...s.blend_off], pre: [...s.pre], diff_a: [...s.diff_a], diff_b: [...s.diff_b],
    diff_norot: [...s.diff_norot] };
  if (s.bounds) copy.bounds = [...s.bounds];
  return copy;
}
