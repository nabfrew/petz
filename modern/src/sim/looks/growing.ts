// The looks between a breed's young and its adults. The two are described by files of their own, which
// have mostly the same things in them.
import { isOn, type Fixes } from '@/core/fixes';
import { MOST_BALLS, type Looks, type Move, type Projection } from './looks';

/** `youth` percent of b, the rest a, in whole numbers. */
const mix = (a: number, b: number, youth: number): number => a + Math.trunc(((b - a) * youth) / 100);

const ONE_NUMBER = ['bodyExtension', 'faceExtension', 'earExtension'] as const;
const LISTS = ['legExtension', 'headEnlargement', 'feetEnlargement', 'defaultScales', 'thin', 'fat', 'fuzz', 'sizeDiff'] as const;

/** `looks` is a copy of the adult's: what is not mixed here stays the adult's. */
export function blendLooks(looks: Looks, adult: Looks, child: Looks, youth: number, fixes: Fixes): void {
  if (looks.fur) looks.fur.spotFactor = looks.fur.markingFactor;
  for (const k of ONE_NUMBER) looks[k] = mix(adult[k], child[k], youth);
  for (const k of LISTS) (looks[k] as number[]) = adult[k].map((a, i) => mix(a, child[k][i]!, youth));
  looks.extraFuzz = Array.from({ length: MOST_BALLS }, (_, i) => mix(adult.extraFuzz?.[i] ?? 0, child.extraFuzz?.[i] ?? 0, youth));
  blendSpots(looks, adult, child, youth);
  // (other numbers of balls: they cannot be told which is which)
  if (adult.addBalls.length === child.addBalls.length) {
    looks.addBalls.forEach((ball, i) => {
      for (const k of ['x', 'y', 'z', 'fuzz', 'ballSize'] as const) ball[k] = mix(adult.addBalls[i]![k], child.addBalls[i]![k], youth);
    });
  }
  looks.moves = blendMoves(adult.moves, child.moves, youth, isOn(fixes, 'OB-182'));
  blendProjections(looks, adult.projectBalls, child.projectBalls, youth, isOn(fixes, 'OB-183'));
  for (const [garment, fit] of Object.entries(looks.clothingAdjust)) {
    const a = adult.clothingAdjust[garment]!, c = child.clothingAdjust[garment];
    if (!c) continue;
    fit.offset = a.offset.map((p, i) => mix(p, c.offset[i]!, youth));
    fit.scale = (c.scale - a.scale) * youth * 0.01 + a.scale;
  }
}

function blendSpots(looks: Looks, adult: Looks, child: Looks, youth: number): void {
  looks.paintBallz.forEach((spots, ball) => {
    const as = adult.paintBallz[ball]!, cs = child.paintBallz[ball]!;
    if (as.length !== cs.length) return;                      // (they cannot be told which is which)
    spots.forEach((spot, i) => {
      const a = as[i]!, c = cs[i]!;
      spot.diameter = mix(a.diameter, c.diameter, youth);
      spot.fuzz = mix(a.fuzz, c.fuzz, youth);
      const [x, y, z] = a.dir.map((p, q) => (c.dir[q]! - p) * youth * 0.01 + p) as [number, number, number];
      const k = 1 / Math.sqrt((x * x + y * y) + z * z);
      spot.dir = [k * x, k * y, k * z];
    });
  });
}

/**
 * Balls that only the adult or only the young has out of place. With the fix (OB-182) they go there as the
 * pet gets like the one that has them; in the original they are there in full at any age.
 */
function blendMoves(adult: Move[], child: Move[], youth: number, fade: boolean): Move[] {
  const same = (m: Move) => (other: Move): boolean => m.ball === other.ball && m.key2 === other.key2;
  const between = (m: Move, a: Omit<Move, 'ball' | 'key2'>, c: typeof a): Move =>
    ({ ...m, x: mix(a.x, c.x, youth), y: mix(a.y, c.y, youth), z: mix(a.z, c.z, youth) });
  const still = { x: 0, y: 0, z: 0 };
  return [
    ...adult.map((a) => between(a, a, child.find(same(a)) ?? (fade ? still : a))),
    ...child.filter((c) => !adult.some(same(c))).map((c) => between(c, fade ? still : c, c)),
  ];
}

/**
 * Pulled and pushed balls: 100 percent is where they are without. The original takes the adult's and the
 * young's in their order, and where the two are not about the same balls, drops the young's (OB-183); with the
 * fix they are found by their balls.
 */
function blendProjections(looks: Looks, adult: Projection[], child: Projection[], youth: number, byBalls: boolean): void {
  const same = (p: Projection, q: Projection): boolean => p.stationary === q.stationary && p.projected === q.projected;
  const all = [
    ...adult.map((a, i) => {
      const c = byBalls ? child.find((q) => same(a, q)) : child[i] && same(a, child[i]) ? child[i] : undefined;
      return { ...a, amount: mix(a.amount, c?.amount ?? 100, youth) };
    }),
    ...child.filter((c, i) => (byBalls ? !adult.some((a) => same(a, c)) : i >= adult.length)).map((c) => ({ ...c, amount: mix(100, c.amount, youth) })),
  ];
  const { numBallz } = looks, balls = numBallz + looks.numAddBallz;
  looks.projectBalls = all.filter((p) => p.stationary < balls && p.projected < balls);
  looks.projectUsesAddBalls = looks.projectBalls.some((p) => p.stationary >= numBallz || p.projected >= numBallz);
}
