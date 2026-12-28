// A breed's build: how its body differs from that of any cat or dog. Every frame of the movements is changed
// for it when it is loaded: longer legs, a bigger head, balls put elsewhere. All in whole numbers.
import { HEAD_AREAS, Kind } from '../looks/body-parts';
import type { Looks } from '../looks/looks';
import { atanAngle, tdiv } from '../math/petmath';
import { LEAN, STRIDE, TIP, TURN, X, Y, Z, type Frame } from './ballz-files';
import { turnAboutX, turnAboutY, turnAboutZ, type Place } from './turning';

type Balls = Int16Array;

export const placeOf = (b: Balls, ball: number): Place => { const at = ball * STRIDE; return [b[at]!, b[at + Y]!, b[at + Z]!]; };
export function setPlace(b: Balls, ball: number, p: Readonly<Place>): void { const at = ball * STRIDE; b[at] = p[0]; b[at + Y] = p[1]; b[at + Z] = p[2]; }
export function move(b: Balls, ball: number, by: Readonly<Place>): void { const at = ball * STRIDE; b[at]! += by[0]; b[at + Y]! += by[1]; b[at + Z]! += by[2]; }

/** Turns something that goes along with a ball the way the ball is turned. */
export function turnWith(p: Place, b: Balls, ball: number): void {
  const at = ball * STRIDE;
  turnAboutY(p, b[at + TURN]!);
  turnAboutZ(p, b[at + LEAN]!);
  turnAboutX(p, b[at + TIP]!);
}

const minus = (a: Readonly<Place>, b: Readonly<Place>): Place => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const middle = (a: Readonly<Place>, b: Readonly<Place>): Place => [tdiv(a[0] + b[0], 2), tdiv(a[1] + b[1], 2), tdiv(a[2] + b[2], 2)];
const lengthOf = ([x, y, z]: Readonly<Place>): number => Math.trunc(Math.sqrt(x * x + y * y + z * z));
const share = ([x, y, z]: Readonly<Place>, a: number, b: number): Place => (b ? [tdiv(x * a, b), tdiv(y * a, b), tdiv(z * a, b)] : [x, y, z]);

/** Puts a ball at `percent` of its distance from another. */
export function spread(b: Balls, from: number, ball: number, percent: number): void {
  for (let k = X, c = from * STRIDE, at = ball * STRIDE; k <= Z; k++, c++, at++) b[at] = b[c]! + tdiv((b[at]! - b[c]!) * percent, 100);
}

/** A leg: the ball it hangs from, then its joints. */
type Leg = readonly [root: number, first: number, second: number, third: number];

/** Which balls of a species' skeleton are what. */
interface Skeleton {
  /** A longer body: along the line between two balls, half of it for the belly. */
  body: { from: number; to: number; moved: number[]; belly: number };
  face: { from: number; to: number; moved: number[] };
  headCentre: number;
  /** What is made bigger, as [what it is measured from, ball]. */
  ears: [number, number][];
  feet: [number, number][];
  /** `ends`: the balls at the top; what is on top of them goes up and down with their middle. */
  rear: { legs: Leg[]; ends: [number, number]; carried: number[] };
  front: { legs: Leg[]; ends: [number, number]; carried: number[] };
  /** The line across which the body faces. */
  facing: [number, number];
}

// (65 is in some lists twice, for 65 and 66 perhaps. Neither has a place on the body.)
const CAT: Skeleton = {
  body: { from: 6, to: 3, moved: [3, 43, 44, 45, 46, 47, 48, 26, 25, 33, 32, 1, 0, 42, 41, 52, 53, 54, 49, 50, 51, 34, 35], belly: 2 },
  face: { from: 29, to: 37, moved: [37, 40, 7, 31, 30, 55, 56, 4, 5, 57, 58, 59, 60, 61, 62, 65, 65] },
  headCentre: 24,
  ears: [[24, 9], [24, 11]],
  feet: [[23, 19], [23, 20], [23, 21], [22, 16], [22, 17], [22, 18], [42, 52], [42, 53], [42, 54], [41, 49], [41, 50], [41, 51]],
  rear: { legs: [[42, 1, 33, 26], [41, 0, 32, 25]], ends: [26, 25], carried: [3, 43, 44, 45, 46, 47, 48] },
  // (measured from the rear paws, a slip of the original's that its cats were made with: OB-39, kept)
  front: { legs: [[42, 64, 13, 39], [41, 63, 12, 38]], ends: [39, 38],
    carried: [10, 11, 8, 9, 15, 28, 14, 27, 24, 29, 7, 40, 31, 30, 55, 56, 36, 37, 6, 4, 5, 57, 58, 59, 60, 61, 62, 65, 65] },
  facing: [3, 36],
};
const DOG: Skeleton = {
  body: { from: 50, to: 49, moved: [49, 57, 58, 59, 60, 61, 62, 0, 24, 12, 36, 19, 43, 20, 21, 22, 44, 45, 46, 40, 16], belly: 48 },
  face: { from: 53, to: 55, moved: [55, 56, 51, 39, 15, 63, 64, 17, 41, 65, 65] },
  headCentre: 52,
  ears: [[52, 5], [52, 29], [5, 6], [29, 30]],
  feet: [[37, 33], [37, 34], [37, 35], [13, 9], [13, 10], [13, 11], [36, 44], [36, 45], [36, 46], [12, 20], [12, 21], [12, 22]],
  rear: { legs: [[36, 24, 40, 43], [12, 0, 16, 19]], ends: [43, 19], carried: [49, 57, 58, 59, 60, 61, 62] },
  front: { legs: [[37, 47, 31, 42], [13, 23, 7, 18]], ends: [42, 18],
    carried: [1, 2, 3, 25, 26, 27, 4, 5, 6, 28, 29, 30, 32, 38, 8, 14, 52, 53, 51, 56, 39, 15, 63, 64, 54, 55, 50, 17, 41, 65, 65] },
  facing: [49, 54],
};
const SKELETONS: Readonly<Record<number, Skeleton>> = { [Kind.Cat]: CAT, [Kind.Dog]: DOG };

function stretch(b: Balls, { from, to, moved, belly }: Skeleton['face'] & { belly?: number }, by: number): void {
  const line = minus(placeOf(b, from), placeOf(b, to)), step = share(line, -by, lengthOf(line));
  for (const ball of moved) move(b, ball, step);
  if (belly !== undefined) move(b, belly, share(step, 1, 2));
}

/** Makes a leg longer: by `more` between its joints, a fifth of that at the paw. */
function stretchLeg(b: Balls, [root, first, second, third]: Leg, more: number): void {
  const places = [root, first, second, third].map((ball) => placeOf(b, ball)) as [Place, Place, Place, Place];
  [first, second, third].forEach((ball, i) => {
    const part = minus(places[i + 1]!, places[i]!), length = lengthOf(part);
    setPlace(b, ball, placeOf(b, [root, first, second][i]!));
    move(b, ball, share(part, length + (i ? more : tdiv(more, 5)), length));
  });
}

/** Makes the front and the rear legs longer or shorter; the body goes up and down with them. */
export function stretchLegs(b: Balls, species: number, front: number, rear: number): void {
  const skeleton = SKELETONS[species];
  if (!skeleton) return;
  const [up1, up2] = ([[skeleton.rear, rear], [skeleton.front, front]] as const).map(([{ legs, ends, carried }, more]) => {
    const top = (): Place => middle(placeOf(b, ends[0]), placeOf(b, ends[1])), before = top();
    for (const leg of legs) stretchLeg(b, leg, more);
    const up = minus(top(), before);
    for (const ball of carried) move(b, ball, up);
    return up;
  });
  move(b, skeleton.body.belly, middle(up1!, up2!));
}

const CANNOT_SAY = 500;
/** The way the body faces, from its rear to its chest as seen from above; null when it stands on end. */
function facing(b: Balls, [rear, chest]: [number, number]): number | null {
  const [x, , z] = minus(placeOf(b, rear), placeOf(b, chest));
  return x * x + z * z < CANNOT_SAY ? null : atanAngle(z, x);
}

/** Works a breed's build into frames as they come from the file, and notes which way each faces. */
export function giveBuild(frames: Frame[], looks: Looks, numBallz: number): void {
  const skeleton = SKELETONS[looks.species], { bodyExtension, faceExtension, earExtension, legExtension: [front, rear] } = looks;
  const [head, headLess] = looks.headEnlargement, [feet, feetLess] = looks.feetEnlargement;
  const headBalls = Array.from({ length: numBallz }, (_, i) => i).filter((i) => HEAD_AREAS.has(looks.bodyArea[i]!));
  for (const frame of frames) {
    const b = frame.balls;
    if (skeleton) {
      frame.facing = facing(b, skeleton.facing);
      if (bodyExtension) stretch(b, skeleton.body, bodyExtension);
      if (front || rear) stretchLegs(b, looks.species, front, rear);
      if (faceExtension) stretch(b, skeleton.face, faceExtension);
      if (head !== 100) for (const ball of headBalls) spread(b, skeleton.headCentre, ball, head - headLess);
      if (earExtension !== 100) for (const [from, ball] of skeleton.ears) spread(b, from, ball, earExtension);
      if (feet !== 100) for (const [from, ball] of skeleton.feet) spread(b, from, ball, feet - feetLess);
    }
    for (const { ball, x, y, z, key2 } of looks.moves) {
      const by: Place = [x, y, z];
      turnWith(by, b, key2);
      move(b, ball, by);
    }
    for (const p of looks.projectBalls) if (p.stationary < numBallz && p.projected < numBallz) spread(b, p.stationary, p.projected, p.amount);
  }
}
