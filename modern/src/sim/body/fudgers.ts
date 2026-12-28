// The 59 fudgers of a body: which number of it each one moves, how fast, and between which limits.
// The scripts and the faithful version's brain call them by these numbers.
import { Fudger, type FudgerKind } from './fudger';
import type { BodyState } from './body-state';

export const Channel = {
  Rotation: 0, Roll: 1, Tilt: 2,
  HeadRotation: 3, HeadTilt: 4, HeadCock: 5,
  RightLid: 6, LeftLid: 7, RightLidTilt: 8, LeftLidTilt: 9,
  EyeX: 10, EyeY: 11,
  /** Move the whole body over the screen, when it is thrown. */
  MoveX: 12, MoveY: 13,
  Wide: 14, High: 15, Deep: 16, BallScale: 17, PetScale: 18, EyeSize: 19, OtherEyeSize: 20,
  FrontLegs: 31,
  PreRotation: 39, PreRoll: 40, PreTilt: 41,
  /** 43 to 57: how much each of the 15 groups of extra balls shows. */
  FirstAddedBalls: 43,
} as const;
const COUNT = 59, ADDED_GROUPS = 15;

type Rate = [rate: number, steps: number, friction: number, brakeSteps: number];
const USUAL: Rate = [1000, 3, 90, 0], LID: Rate = [5000, 3, 90, 0], EYE: Rate = [1000, 1, 90, 0];

/** Those that are not simply a size, resting at 0, at the usual speed. The missing numbers (12, 13, 21 to 29, 58) never aim. */
const SPECIAL: Record<number, { kind?: FudgerKind; rest?: number | null; rate?: Rate; limits?: [number, number] }> = {
  [Channel.Rotation]: { kind: 'angle', rest: null },
  [Channel.Roll]: { kind: 'angle', limits: [-70, 70] },
  [Channel.Tilt]: { kind: 'angle', limits: [-70, 70] },
  [Channel.HeadRotation]: { kind: 'neck', limits: [-80, 80] },
  [Channel.HeadTilt]: { kind: 'angle', limits: [-75, 75] },
  [Channel.HeadCock]: { kind: 'angle', limits: [-70, 70] },
  [Channel.RightLid]: { rest: 30, rate: LID },
  [Channel.LeftLid]: { rest: 30, rate: LID },
  [Channel.EyeX]: { rate: EYE },
  [Channel.EyeY]: { rate: EYE },
  [Channel.PreRotation]: { kind: 'angle' },
  [Channel.PreRoll]: { kind: 'angle' },
  [Channel.PreTilt]: { kind: 'angle' },
};
const neverAims = (i: number): boolean => i === Channel.MoveX || i === Channel.MoveY || (i > 20 && i < 30) || i === 58;

/** The fudgers of a new body, all on their way to rest. */
export function newFudgers(): Fudger[] {
  return Array.from({ length: COUNT }, (_, i) => {
    const s = SPECIAL[i] ?? {};
    const f = new Fudger(s.kind, neverAims(i) ? null : s.rest === undefined ? 0 : s.rest);
    if (!neverAims(i)) f.setDefaultAimRate(...(s.rate ?? USUAL));
    if (s.limits) [f.low, f.high] = s.limits;
    if (i === Channel.Rotation) f.aimOff = 1;
    f.reset();
    return f;
  });
}

/** A script can also name several at once. */
const SEVERAL: Record<number, number[]> = {
  59: [Channel.RightLid, Channel.LeftLid], 60: [Channel.RightLidTilt, Channel.LeftLidTilt], 61: [Channel.EyeSize, Channel.OtherEyeSize],
};
export const channelsOf = (name: number): number[] => SEVERAL[name] ?? (name >= 0 && name < COUNT ? [name] : []);

type Numbers = 'rot' | 'roll' | 'tilt';
type Lists = 'pre' | 'scale_xyz' | 'head' | 'lid_tilt' | 'lids' | 'eye_target' | 'leg' | 'eye_size';
const ALL: [channel: number, what: Numbers][] = [[Channel.Rotation, 'rot'], [Channel.Roll, 'roll'], [Channel.Tilt, 'tilt']];
const TOYS: [channel: number, what: Lists, which: number][] = [
  [Channel.PreRotation, 'pre', 0], [Channel.PreTilt, 'pre', 1], [Channel.PreRoll, 'pre', 2]];
const SIZES: typeof TOYS = [[Channel.Wide, 'scale_xyz', 0], [Channel.High, 'scale_xyz', 1], [Channel.Deep, 'scale_xyz', 2]];
const PETS: typeof TOYS = [
  [Channel.HeadRotation, 'head', 0], [Channel.HeadTilt, 'head', 1], [Channel.HeadCock, 'head', 2],
  [Channel.LeftLidTilt, 'lid_tilt', 0], [Channel.RightLidTilt, 'lid_tilt', 1], [Channel.RightLid, 'lids', 0], [Channel.LeftLid, 'lids', 1],
  [Channel.EyeX, 'eye_target', 0], [Channel.EyeY, 'eye_target', 1], [Channel.FrontLegs, 'leg', 0],
  [Channel.EyeSize, 'eye_size', 0], [Channel.OtherEyeSize, 'eye_size', 1]];

export type BodyKind = 'pet' | 'mouse' | 'toy';

/** One step of all that a body of that kind uses. `scales`: its usual size and the usual size of its balls, which the fudgers know as 0. */
export function stepFudgers(kind: BodyKind, scales: readonly [number, number], fudgers: readonly Fudger[], s: BodyState): void {
  const [petScale, ballScale] = scales;
  for (const [i, what] of ALL) s[what] = fudgers[i]!.feed(s[what]);
  s.ball_scale = fudgers[Channel.BallScale]!.feed(s.ball_scale - ballScale) + ballScale;
  s.pet_scale = fudgers[Channel.PetScale]!.feed(s.pet_scale - petScale) + petScale;
  const feed = (list: typeof TOYS): void => { for (const [i, what, k] of list) s[what][k] = fudgers[i]!.feed(s[what][k]!); };
  if (kind === 'toy') feed(TOYS);
  if (kind !== 'mouse') feed(SIZES);
  if (kind === 'pet') feed(PETS);
}

/** A step of the extra balls. `shown`: how much of each group (from 1 on) shows now, -1 for a group the body has not. */
export function stepAddedBalls(fudgers: readonly Fudger[], shown: readonly number[], show: (group: number, percent: number) => void): void {
  for (let k = 0; k < ADDED_GROUPS; k++) {
    const f = fudgers[Channel.FirstAddedBalls + k]!, now = shown[1 + k]!;
    if (now !== -1 && now !== f.target) show(1 + k, f.feed(now));
  }
}
