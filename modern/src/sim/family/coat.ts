// How the colours of a breed's coat are laid out over its balls, and which of its balls and spots make up its markings,
// worked out so that a child's looks can take after them.
import type { Fur, Looks } from '../looks/looks';
import { WHITE, alike, lightest } from '../looks/ramps';

/** The kinds of markings that are not for the child to have or not: they come with the pattern, or with the feet. */
export const WITH_PATTERN = 2, WITH_FEET = 3;
/** The kind that covers a whole part of the body. */
export const WHOLE_PART = 1;

export interface Marking {
  /** Its place among those of the breed's description. */
  readonly index: number;
  readonly kind: number;
  /** -1: none of its balls or spots stands out. */
  readonly color: number;
  /** Its balls that have another colour than the coat has there. */
  readonly balls: readonly number[];
  /** `plain`: not of the marking's colour. */
  readonly spots: readonly { readonly ball: number; readonly spot: number; readonly plain: boolean }[];
}

export interface Coat {
  /** Which of the coat's colours each ball has; -1: none, it is no fur. */
  readonly colourOf: readonly number[];
  /** Added balls that make the pattern, by their number in the body. */
  readonly pattern: ReadonlySet<number>;
  readonly markings: readonly Marking[];
  /** Is this spot, or this ball's colour, a part of a marking? */
  isMarking(ball: number, spot?: number): boolean;
}

export const countBalls = (looks: Looks): number => Math.max(looks.numBallz, 0) + looks.addBalls.length;

/** Which of the coat's colours a ball has: by its group, else as the description says of the ball itself, else the first. */
export function coloursOf(looks: Looks, fur: Fur): number[] {
  return Array.from({ length: countBalls(looks) }, (_, ball) => {
    const group = looks.group[ball]!, own = fur.excluded.find((e) => e[1] === ball)?.[0] ?? -1;
    if (group < 0) return own;
    const ofGroup = fur.colorAreaTrait[group] ?? -1;
    return ofGroup >= 0 ? ofGroup : Math.max(own, 0);
  });
}

/** One of the coat's colours, as the ball that shows it has it. (White for a colour the breed lacks, as in the original: OB-90, kept.) */
export function shown(looks: Looks, fur: Fur, colour: number): number {
  const trait = fur.traits[colour];
  if (!trait) throw new Error(`a coat has no colour ${colour}`);
  return (trait.baseBall ?? -1) >= 0 ? looks.baseColor[trait.baseBall!]! : WHITE;
}

export function coatOf(looks: Looks): Coat | null {
  const { fur } = looks;
  if (!fur) return null;
  const colourOf = coloursOf(looks, fur), ofBall = (ball: number): number => shown(looks, fur, colourOf[ball]!);
  const markings = fur.markings.map(({ groupType: kind, balls: all, paintBalls }, index): Marking => {
    const balls = all.filter((ball) => !alike(ofBall(ball), looks.baseColor[ball]!));
    let color = balls.length ? lightest(looks.baseColor[balls.at(-1)!]!) : -1;
    const spots = paintBalls.flatMap(([ball, spot]) => {
      const its = looks.paintBallz[ball!]![spot!];
      if (!its) return [];
      const c = lightest(its.color);
      if (color < 0 && c !== (its.group >= 0 ? lightest(ofBall(ball!)) : -1)) color = c;
      return [{ ball: ball!, spot: spot!, plain: c !== color }];
    });
    return { index, kind, color, balls, spots: kind === WHOLE_PART && !balls.length ? [] : spots };
  });
  const spots = new Set(fur.markings.flatMap((m) => m.paintBalls.map(([ball, spot]) => `${ball}:${spot}`))), balls = new Set(markings.flatMap((m) => m.balls));
  return {
    colourOf, pattern: new Set(fur.patternAddBalls.map((i) => i + looks.numBallz)), markings: markings.filter((m) => m.balls.length || m.spots.length),
    isMarking: (ball, spot) => (spot === undefined ? balls.has(ball) : spots.has(`${ball}:${spot}`)),
  };
}
