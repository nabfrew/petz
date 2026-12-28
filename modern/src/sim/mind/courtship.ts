// How two pets fall in love, step by step: whether they may at all, how long it takes them, and who is related to whom.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { ancestryOf } from '../pet/breeding';
import { petDraws, type Brain } from './brain';
import { brainOf } from './events';
import { Bond, traitOf } from './feelings';
import { court, endCourtship, guidOf, isSame, makeUpItsMind } from './friends';
import { tdiv } from '../math/petmath';
import { attributeOf, isPet, type Thing } from './sprites';
import { Age, Attr, Need, Trait } from './words';

const DAY = 86400, MINUTE = 60;
/** Whole ones since then. */
const since = (b: Brain, when: number | undefined, unit: number): number => Math.trunc((b.timeNow() - (when ?? 0)) / unit);

// ---------------------------------------------------------------- the family

const MOTHER = 0, FATHER = 1;
/** What a pet has written down about one of its parents; nothing if it was not born here. */
const parentOf = (b: Brain, which: 0 | 1): { guid: Uint8Array } | null => b.petzinfo.saved?.ancestry?.[`parent${which}`] ?? null;
const isParent = (b: Brain, which: 0 | 1, of: Brain | null): boolean => { const p = of && parentOf(of, which); return !!p && isSame(p.guid, guidOf(b.sprite)); };

const isChildOf = (b: Brain, parent: Brain | null): boolean => {
  const p = parent && parentOf(b, parent.petzinfo.female ? MOTHER : FATHER);
  return !!p && isSame(p.guid, ancestryOf(parent).guid);
};

/**
 * Brothers and sisters, half ones too. In the original (not `mended`, OB-280) each looked whether the other had the very
 * same note about a parent, not one that says the same: only the pet itself has.
 */
function areSiblings(b: Brain, other: Brain, mended: boolean): boolean {
  const both = ([FATHER, MOTHER] as const).map((which) => [parentOf(b, which), parentOf(other, which)] as const);
  if (!mended) return b === other && both.some(([p]) => p !== null);
  return both.some(([mine, theirs]) => !!mine && !!theirs && mine.guid.some((x) => x !== 0) && isSame(mine.guid, theirs.guid));
}

const areRelated = (b: Brain, other: Brain): boolean =>
  areSiblings(b, other, isOn(fixesOf(b.pet.run), 'OB-280')) || ([FATHER, MOTHER] as const).some((which) => isParent(b, which, other) || isParent(other, which, b));

/** One of them is expecting or has a baby to look after. */
const areParents = (b: Brain, other: Brain): boolean => [b, other].some((x) => !!x.petzinfo.litterGenes || (x.babyId ?? -1) !== -1);

// ---------------------------------------------------------------- whether it can be

/** It has had a love already, and is still true to it: always, or for as many days as it is loyal. */
function isLoyalToAnother(b: Brain, pet: Thing): boolean {
  const loyalty = traitOf(b, Trait.loyalty), last = b.petzinfo.lovers?.at(-1);
  if (loyalty === 0 || !last || isSame(last.guid, guidOf(pet))) return false;
  return loyalty === 100 || since(b, last.time, DAY) < loyalty;
}

/** It can have so many young, as it is fertile. */
function isFertile(b: Brain): boolean {
  const fertility = traitOf(b, Trait.fertility), { neutered, young = 0 } = b.petzinfo;
  return fertility > 0 && !neutered && (fertility === 100 || young < fertility);
}

/** Meant for each other: their numbers for life have figures alike. The more they believe in it, the more figures count. */
function areDestined(b: Brain, other: Brain): boolean {
  const looks = Math.max(traitOf(b, Trait.loveDestiny), traitOf(other, Trait.loveDestiny)), mine = b.petzinfo.registration ?? 0, theirs = other.petzinfo.registration ?? 0;
  const figure = (n: number, i: number): number => tdiv(tdiv(n, Math.max(i * 10, 1)) % 10, 3);
  return Array.from({ length: looks }, (_, i) => i).some((i) => figure(mine, i) === figure(theirs, i));
}

/** The first young of a player come easily: two at once, the third after five days, the fourth after ten. */
function isEasy(b: Brain): boolean {
  const born = b.shl.conceptions ?? 0;
  return born < 2 || (born < 4 && since(b, b.shl.installedAt, DAY) > born * 5 - 5);
}

const IN_THE_MOOD = 20;
/** By chance, if one of them is in the mood. */
function longForEachOther(b: Brain, other: Brain): boolean {
  const moods = [b, other].map((x) => x.getPetBiorhythm2(Need.love));
  return moods.some((m) => m > IN_THE_MOOD) && petDraws(b, 'court').percent(Math.min(moods[0]! + moods[1]!, 100));
}

// ---------------------------------------------------------------- how it goes on

/** Minutes from one step to the next: one if it is easy, else twenty, or five. */
const SLOWLY = 20, SOON = 5;
function pace(b: Brain, other: Brain): number {
  if (isEasy(b) || areDestined(b, other) || [b, other].every((x) => x.getPetBiorhythm2(Need.love) > 50)) return 1;
  return longForEachOther(b, other) ? SOON : SLOWLY;
}

const knowEachOther = (b: Brain, other: Brain): boolean => !!b.getSpriteRelationship(other.sprite).knows && !!other.getSpriteRelationship(b.sprite).knows;
const bothCourt = (b: Brain, other: Brain, step: number): void => {
  court(b, other.sprite, [Bond.lovers, step]);
  court(other, b.sprite, [Bond.lovers, step]);
};
const stamp = (b: Brain, other: Brain, field: 'loveGrewAt' | 'loveShrankAt'): void => { b.petzinfo[field] = other.petzinfo[field] = b.timeNow(); };

/** Minutes after which their love cools down by a step. */
const COOLS = 20;
/** A step back, down to what they were before; for parents not that far. */
function coolDown(b: Brain, other: Brain): void {
  if (since(b, b.petzinfo.loveShrankAt, MINUTE) <= COOLS || !knowEachOther(b, other)) return;
  const at = b.getSpriteRelationship(other.sprite).courtship;
  if (!b.getAffinity(other.sprite)[0]) makeUpItsMind(b, other.sprite);
  stamp(b, other, 'loveShrankAt');
  const to = at === 3 ? 2 : at === 2 || areParents(b, other) ? 1 : at === 1 ? 0 : -1;
  if (to < 0) { endCourtship(b, other.sprite); endCourtship(other, b.sprite); } else bothCourt(b, other, to);
}

const LAST_STEP = 4;
/** A step on, if they are free and can have young, and there is something that draws them to each other. */
function warmUp(b: Brain, other: Brain): void {
  const pet = other.sprite, { knows, bond, courtship: at } = b.getSpriteRelationship(pet);
  if (!knows || !other.getSpriteRelationship(b.sprite).knows) return;
  if (!b.getAffinity(pet)[0]) makeUpItsMind(b, pet);
  const longing = longForEachOther(b, other);
  const canHaveYoung = attributeOf(pet, Attr.species) === b.adjSpecies && b.petzinfo.female !== other.petzinfo.female
    && [b, other].every((x) => x.getPetBiorhythm2(Need.age) >= Age.adult && isFertile(x));
  if (!canHaveYoung || isLoyalToAnother(b, pet) || isLoyalToAnother(other, b.sprite) || areParents(b, other)) return;
  if (!isEasy(b) && (areRelated(b, other) || !(areDestined(b, other) || longing))) return;
  if (since(b, b.petzinfo.loveGrewAt, MINUTE) < pace(b, other)) return;
  stamp(b, other, 'loveGrewAt');
  bothCourt(b, other, bond === Bond.lovers ? Math.min(at + 1, LAST_STEP) : 0);
  for (const x of [b, other]) for (const need of [Need.energy, Need.fullness]) x.bio[need]!.setVal(80);
}

const METHODS = {
  modifyCourtshipStage(pet: Thing, on: number) {
    const other = brainOf(pet);
    if (other) (on ? warmUp : coolDown)(this, other);
  },
  amILoyalToSomeoneElse(pet: Thing) { return isLoyalToAnother(this, pet); },
  amIFertileOf(pet: Thing) { return isFertile(brainOf(pet)!); },
  amIYourChild(parent: Thing) { return isPet(parent) && isChildOf(this, brainOf(parent)); },
  amIYourSibling(pet: Thing) { const x = brainOf(pet); return !!x && areSiblings(this, x, isOn(fixesOf(this.pet.run), 'OB-280')); },
  areWeIncestuous(pet: Thing) { const x = brainOf(pet); return !!x && areRelated(this, x); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installCourtship(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
