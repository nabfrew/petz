// Which toy a pet picks for what it feels like doing.
import { petDraws, pick, type Brain } from './brain';
import { Bond, isFineWith } from './feelings';
import {
  AdjMatch, M_ALL, T_EQ, T_GE, T_LE, T_NE, attributeOf, findByAttributes, getAllToys, getOtherPetSprites, getSpriteHoldingSprite, isPet, isRooted, isShelfHere,
  isShelfMinimized, isSpriteInContainer, isSpriteInStrongContainer, theCase, type Condition, type Match, type Sprite, type Thing,
} from './sprites';
import { Attr, Kind, Need, Stuff, Trait, Type } from './words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'find-toy');

const LIGHT: Condition = [Attr.size, T_LE, 99];
/** Nothing that is only good for treating pets with. */
const FOR_PLAY: Condition[] = [[Attr.clothing, T_LE, 0], [Attr.medicine, T_LE, 0], [Attr.hurtsFeelings, T_LE, 0], [Attr.paint, T_LE, 0]];
const kind = (k: number): Condition => [Attr.kind, T_EQ, k];

/** The case, while it is here. */
export const caseHere = (b: Brain): Sprite | null => (isShelfHere(b) ? theCase(b.pet.run)?.s ?? null : null);

/** The toy it likes best, if that is about. */
export function favoriteToy(b: Brain): Sprite | null {
  const favorite = b.getFavoriteSprite(Type.toy);
  return favorite !== null && getAllToys(b, true, null, null, true).includes(favorite) ? favorite : null;
}

/**
 * A toy that it knows, out in the area or, in half the cases, in the open carrying case. With `favorite`
 * mostly its favourite, whatever that is. (That was meant for a quarter of the cases, not for three: OB-18, kept.)
 */
export function findToy(b: Brain, match: Match | readonly Condition[], favorite = false): Sprite | null {
  if (favorite) {
    const best = favoriteToy(b);
    if (best !== null && !isSpriteInContainer(b, best) && !dice(b).percent(25)) return best;
  }
  const toys = getAllToys(b);
  if ((toys.length === 0 || dice(b).percent(50)) && isShelfHere(b) && !isShelfMinimized(b)) toys.push(...getAllToys(b, false, 'case'));
  const wanted = 'screenAlpo' in match ? match : new AdjMatch(M_ALL, match);
  return pick(dice(b), toys.filter((t) => b.doIKnowOfSprite(t) && !isRooted(t) && wanted.screenAlpo(t) !== null));
}

/** One of two, by toss if both are there. */
const either = (b: Brain, one: Sprite | null, other: Sprite | null, chance = 50): Sprite | null =>
  (one === null || other === null ? one ?? other : dice(b).percent(chance) ? one : other);

export function attackableToy(b: Brain): Sprite | null {
  const living = findToy(b, [[Attr.alive, T_GE, 1], LIGHT]), teaser = findToy(b, [kind(Kind.teaser)]), cuddly = findToy(b, [[Attr.cuddly, T_GE, 50], LIGHT]);
  if (cuddly === null || dice(b).percent(50)) {
    const prey = either(b, living, teaser);
    if (prey !== null) return prey;
  }
  return cuddly !== null && dice(b).percent(75) ? cuddly : playToy(b);
}

export function buryToy(b: Brain): Sprite | null {
  if (dice(b).percent(50)) return findToy(b, [LIGHT]);
  const stick = findToy(b, [kind(Kind.stick)]), bone = findToy(b, [kind(Kind.bone)]);
  if ((stick ?? bone) !== null && dice(b).percent(75)) return either(b, stick, bone);
  return findToy(b, [LIGHT, ...FOR_PLAY]);
}

export const chewToy = (b: Brain): Sprite | null => findToy(b, dice(b).percent(50) ? [[Attr.type, T_EQ, Type.toy], LIGHT] : [[Attr.chewy, T_GE, 1], LIGHT], true);
export const playToy = (b: Brain): Sprite | null => findToy(b, dice(b).percent(50) ? [[Attr.type, T_EQ, Type.toy]] : FOR_PLAY, true);

/** Something for a child: often something to eat. */
export function childToy(b: Brain): Sprite | null {
  const food = findToy(b, [[Attr.food, T_GE, 1]]);
  return food !== null && dice(b).percent(50) ? food : findToy(b, [LIGHT, ...FOR_PLAY], true);
}

export function sweetToy(b: Brain): Sprite | null {
  const bottle = findToy(b, [kind(Kind.bottle)], true), plush = findToy(b, [kind(Kind.nap)], true);
  return bottle === null && plush === null ? childToy(b) : either(b, bottle, plush);
}

export function vanityToy(b: Brain): Sprite | null {
  const brush = findToy(b, [[Attr.grooming, T_GE, 1]]), scent = findToy(b, [[Attr.scented, T_GE, 1]]);
  return either(b, brush, scent);
}

export function romanticToy(b: Brain): Sprite | null {
  const pretty = findToy(b, [[Attr.pretty, T_GE, 50], LIGHT]);
  return pretty !== null && dice(b).percent(50) ? pretty : findToy(b, [[Attr.love, T_GE, 1], LIGHT]);
}

export function fetchToy(b: Brain): Sprite | null {
  if (dice(b).percent(25)) return findToy(b, [LIGHT]);
  const good = [Kind.stick, Kind.ball, Kind.frisbee].map((k) => findToy(b, [kind(k)])).filter((t) => t !== null);
  if (good.length && dice(b).percent(75)) return good.find(() => dice(b).percent(30)) ?? good[0]!;
  return findToy(b, [LIGHT, ...FOR_PLAY]);
}

/**
 * What it is told to fetch (CH-18): such a thing as is named, or what it likes to fetch. First what lies about, then what is
 * in something, then what is in the open case; and of those rather one that it knows. Not what it cannot carry or get at,
 * such as what stands on a shelf on the wall, or another pet has.
 */
export function toyToFetch(b: Brain, named: Condition | null): Sprite | null {
  const canGet = (t: Sprite): boolean => {
    const holder = getSpriteHoldingSprite(b, t);
    return attributeOf(t, Attr.size) < 100 && !isRooted(t) && !isSpriteInStrongContainer(b, t) && (!isPet(holder) || holder === b.sprite)
      && (holder !== null || !b.isSpriteAboveHorizon1(t));
  };
  if (named === null) {
    const liked = fetchToy(b);
    if (liked !== null && canGet(liked)) return liked;
  }
  const wanted = new AdjMatch(M_ALL, named === null ? [LIGHT, ...FOR_PLAY] : [named]), fits = (toys: Sprite[]): Sprite[] => toys.filter((t) => wanted.screenAlpo(t) !== null && canGet(t));
  const about = fits(getAllToys(b, true)), inCase = isShelfHere(b) && !isShelfMinimized(b) ? fits(getAllToys(b, true, 'case')) : [];
  for (const toys of [about.filter((t) => !isSpriteInContainer(b, t)), about.filter((t) => isSpriteInContainer(b, t)), inCase]) {
    const known = toys.filter((t) => b.doIKnowOfSprite(t));
    if (toys.length) return pick(dice(b), known.length ? known : toys);
  }
  return null;
}

/** Who to fetch for, or to bring a present: another dog that would throw it, or, mostly, the player. */
export function fetchPartner(b: Brain): Thing {
  const other = otherPet(b);
  const pet = other !== null && b.getTraitValue2(other, Trait.dogginess) >= 100 && b.getSpriteRelationship(other).bond !== Bond.enemies && isFineWith(b, other) ? other : null;
  if (!isFineWith(b, b.cursorSprite)) return pet;
  return pet === null || dice(b).percent(75) ? b.cursorSprite : pet;
}

/** Rideable or scratchable, really good at it in half the cases. */
export const rideableToy = (b: Brain): Sprite | null => findToy(b, [[Attr.rideable, T_GE, dice(b).int(2) ? 90 : 50]]);
export const scratchableThing = (b: Brain): Sprite | null => rideableToy(b) ?? caseHere(b);
export const sniffableThing = (b: Brain): Sprite | null => either(b, findToy(b, [[Attr.size, T_EQ, 100]]), caseHere(b), 75);

export const tossToy = (b: Brain): Sprite | null => findToy(b, [[Attr.size, T_LE, 40]]) ?? findToy(b, [[Attr.size, T_LE, 80]]);

/** One that lies about, out of everything; it need not know it. */
export function smallToyLyingAbout(b: Brain): Sprite | null {
  const find = (size: number): Sprite | null => {
    const small = new AdjMatch(M_ALL, [[Attr.size, T_LE, size]]);
    const toys = getAllToys(b).filter((t) => !isRooted(t) && small.screenAlpo(t) !== null);
    const first = pick(dice(b), toys);
    if (first === null || !isSpriteInContainer(b, first)) return first;
    const second = pick(dice(b), toys);
    return isSpriteInContainer(b, second) ? null : second;
  };
  return find(40) ?? find(80);
}

/** The first of these toys that is free to lie on. */
export const freeToSleepOn = (b: Brain, toys: Sprite[]): Sprite | null =>
  toys.find((t) => b.getGrabbingOf(t) === null && !isSpriteInStrongContainer(b, t) && getSpriteHoldingSprite(b, t) === null) ?? null;

/** Food that is within reach; else in something, but not what grows. A hungry pet does not go for catnip. */
export function somethingToEat(b: Brain): Sprite | null {
  const chance = petDraws(b, 'find-food');
  const food: Condition[] = [[Attr.food, T_GE, 50], [Attr.stuff, T_NE, Stuff.water]];
  if (b.getPetBiorhythm2(Need.fullness) < 50) food.push([Attr.stuff, T_NE, Stuff.catnip]);
  return pick(chance, findByAttributes(b, food)) ?? pick(chance, findByAttributes(b, [...food, [Attr.kind, T_NE, Kind.planted]], true));
}

/** Another pet to do something with: the one it is busy with, else the first that is not a baby carried about. */
export function otherPet(b: Brain): Sprite | null {
  const others = getOtherPetSprites(b)[1];
  if (others.length === 0) return null;
  return isPet(b.partner) ? b.partner : others.find((p) => !p.pet?.brain?.getIsDependent()) ?? null;
}
