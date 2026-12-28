// How a pet feels about doing something, and about others: what its goals' filters weigh.
import { petDraws, type Brain } from './brain';
import { DataValue } from './genes';
import { attributeOf, isMouse, isPet, isToy, type Sprite, type Thing } from './sprites';
import { Attr, Emotion, Need, Trait } from './words';

/** What there is between a pet and somebody. */
export class Relationship {
  /** liking: 0..100. knows: 1 when it does. bond: see Bond. courtship: how far it has come, 0..4. */
  constructor(public liking = 50, public knows = 0, public bond = 0, public courtship = 0) {}
}
export const Bond = { enemies: 0, friends: 1, lovers: 2 } as const;

/** One of its traits, 0..100. */
export const traitOf = (b: Brain, trait: number): number => b.getTraitValue2(b.sprite, trait);

/** How well something suits its nature, 0..100: the nearer a trait is to `value`, the better; `spread` says how much nearness matters less. */
export const suits = (b: Brain, trait: number, value: number, spread: number): number =>
  b.genomeBehaviorAttitude(trait).overlap(new DataValue(value, spread));

/** How well its feelings for somebody fit what is asked: with `value` 100 how much it likes them, with 0 how little. 0 for nobody. */
export const drawnTo = (b: Brain, thing: Thing, value = 100, spread = 100): number =>
  (thing === null ? 0 : new DataValue(b.spriteAttitudeValue(thing), 0).overlap(new DataValue(value, spread)));

/** Not too tired, hungry or sick to do things; near the limits by chance. */
export function isFit(b: Brain): boolean {
  const chance = petDraws(b, 'fit');
  const energy = b.getPetBiorhythm2(Need.energy), fullness = b.getPetBiorhythm2(Need.fullness), sickness = b.getPetBiorhythm2(Need.sickness);
  const awake = energy > 20 || chance.percent(energy), fed = fullness > 20 || chance.percent(fullness);
  const well = sickness < 50 || chance.percent(100 - sickness);
  return awake && fed && well;
}

/** It has nothing against them: likes them well enough, by chance if it does not much, and has no bad feeling for them if they are a pet. */
export function isFineWith(b: Brain, thing: Thing): boolean {
  if (thing === null) return true;
  const liking = b.getSpriteRelationship(thing).liking;
  if (liking < 50 && petDraws(b, 'fine-with').percent(100 - liking)) return false;
  return !isPet(thing) || [Emotion.sad, Emotion.angry, Emotion.afraid, Emotion.jealous, Emotion.ashamed].every((e) => b.emotionOf(e, thing) <= 50);
}

/** A finicky pet turns its nose up at them. */
export function isTooFineFor(b: Brain, thing: Thing): boolean {
  if (traitOf(b, Trait.finickiness) <= 50) return false;
  const chance = petDraws(b, 'finicky');
  if (thing === b.cursorSprite) return (b.getPetBiorhythm2(Need.fullness) > 90 || chance.percent(10)) && chance.percent(25);
  if (attributeOf(thing, Attr.food) > 0) return !b.meetFoodFinickinessRequirement(thing);
  if (isToy(thing)) return attributeOf(thing, Attr.scented) <= 0 && attributeOf(thing, Attr.grooming) <= 0 && chance.percent(50);
  if (isMouse(thing)) return chance.percent(90);
  return isPet(thing) && b.getTraitValue2(thing, Trait.finickiness) <= 50;
}

export const isWillingWith = (b: Brain, thing: Thing): boolean => isFineWith(b, thing) && !isTooFineFor(b, thing);

/** It is grown up and the other still a child. */
export const amGrownUpTo = (b: Brain, other: Thing): boolean => b.getPetBiorhythm2(Need.age) >= 50 && b.getPetBiorhythm2Of(other, Need.age) <= 30;

/** What must be between two pets for something they do together. */
export interface Terms {
  /** From which to which Bond, both ways; and for lovers how far their courtship has come. */
  readonly bond: readonly [number, number];
  readonly courtship?: readonly [number, number];
  /** A grown-up and a child do it regardless of that; or they never do ('peers'), or only they ('family'). */
  readonly ages: 'any' | 'peers' | 'family';
}

/** A grown-up and a child, whichever is which. */
export const areGrownUpAndChild = (b: Brain, other: Sprite): boolean => amGrownUpTo(b, other) || b.amIAnAdultToYouOf(other, b.sprite);
export const agesFit = (terms: Terms, grownUpAndChild: boolean): boolean => terms.ages === 'any' || (terms.ages === 'family') === grownUpAndChild;

/** Whether two pets are on such terms. For hostile ones (from Bond.enemies on) it only counts for who begins, and only one way. */
export function areOnTerms(b: Brain, other: Sprite, { bond: [from, to], courtship: [least, most] = [0, 0] }: Terms, begins: boolean): boolean {
  const mine = b.getSpriteRelationship(other);
  if (from === Bond.enemies) return !begins || mine.bond <= to;
  const theirs = b.getSpriteRelationshipOf(other, b.sprite);
  return isWillingWith(b, other) && [mine, theirs].every((r) => from <= r.bond && r.bond <= to && (from < Bond.lovers || (least <= r.courtship && r.courtship <= most)));
}
