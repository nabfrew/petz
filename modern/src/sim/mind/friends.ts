// What there is between a pet and others: whom it knows and how it stands to them, what it can see of how another pet is
// and what it is up to. Each pet has its own view of the matter.
import { petDraws, type Brain } from './brain';
import { brainOf } from './events';
import { Bond, Relationship } from './feelings';
import { DataValue } from './genes';
import { FLAG } from './goal-registry';
import type { GoalToken } from './goal-tokens';
import type { Bonds } from './memory';
import { attributeOf, isPet, type Thing } from './sprites';
import { Attr, Event, Goal, Kind, Need, Priority, Trait } from './words';

const MIDDLE = 50;

/** The mind of another pet, or its own. */
const mindOf = (b: Brain, pet: unknown): Brain | null => (pet === b || pet === b.sprite ? b : brainOf(pet));

// ---------------------------------------------------------------- whom it is what to

/** The number that a pet goes by for life. One that was made for a test has none: the letters of its name do. */
export function guidOf(thing: Thing): Uint8Array {
  const own = isPet(thing) ? thing.pet.newpet?.li : null;
  if (own) return own.guid;
  const name = thing === null ? '' : typeof thing === 'string' ? thing : 'id' in thing ? String(thing.id) : '';
  return Uint8Array.from({ length: 16 }, (_, i) => { const c = i < name.length ? name.charCodeAt(i) : 0; return c < 256 ? c : 0x3f; });
}
export const isSame = (a: Uint8Array, b: Uint8Array): boolean => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

const allBonds = (b: Brain): Bonds[] => (b.personality.matrix.affinities ??= []);
const bondsWith = (b: Brain, pet: Thing): Bonds | null => { const guid = guidOf(pet); return allBonds(b).find((e) => isSame(e.guid, guid)) ?? null; };

type Standing = [bond: number, courtship: number];
/** What the other is to it; friends as long as it has not made up its mind. */
export function standing(b: Brain, pet: Thing): [known: boolean, Standing] {
  const e = bondsWith(b, pet);
  return e ? [true, [...(e.flag ? e.b : e.a)]] : [false, [Bond.friends, 0]];
}
function settle(b: Brain, pet: Thing, to: Standing): void {
  const e = bondsWith(b, pet);
  if (!e) allBonds(b).push({ guid: guidOf(pet), a: [...to], b: [Bond.friends, 0], flag: 0 });
  else e[e.flag ? 'b' : 'a'] = [...to];
}
/** For as long as they court; afterwards they are again what they were (endCourtship). */
export function court(b: Brain, pet: Thing, to: Standing): void {
  const e = bondsWith(b, pet);
  if (e) { e.flag = 1; e.b = [...to]; }
}
export function endCourtship(b: Brain, pet: Thing): void {
  const e = bondsWith(b, pet);
  if (e) e.flag = 0;
}

/** Of 16 pets of its kind it makes 8 friends, 5 more lovers, 3 enemies; of others 6, 3 and 7. */
const FIRST_SIGHT = { same: [8, 13], other: [6, 9] } as const;
/** It meets a pet for the first time: at once it knows what it thinks of it. */
export function makeUpItsMind(b: Brain, pet: Thing): void {
  let bond: number = Bond.friends;
  if (pet !== b.sprite) {
    const roll = petDraws(b, 'first-sight').range(1, 16), [friends, lovers] = attributeOf(pet, Attr.species) === b.adjSpecies ? FIRST_SIGHT.same : FIRST_SIGHT.other;
    bond = roll <= friends ? Bond.friends : roll <= lovers ? Bond.lovers : Bond.enemies;
  }
  if (pet !== null) b.learnAboutSprite(pet);
  settle(b, pet, [bond, 0]);
}

/** How it stands to somebody. A thing it does not know may take it aback, the timid more often; not so when `calmly`. */
function relationship(b: Brain, thing: Thing, calmly: boolean): Relationship {
  const knows = b.doIKnowOfSprite(thing), isTheirs = isPet(thing), rel = new Relationship(MIDDLE, knows ? 1 : 0, Bond.friends, 0);
  if (b.shl.screenSaver) return rel;                        // (no time for that in the screen saver)
  if (knows) {
    rel.liking = b.spriteAttitudeValue(thing);
    if (isTheirs) [, [rel.bond, rel.courtship]] = b.getAffinity(thing);
  } else if (!calmly && !isTheirs && !b.isThisATrainableTreat(thing) && attributeOf(thing, Attr.kind) !== Kind.quirk
    && petDraws(b, 'aback').percent(b.mapTraitToRange(Trait.confidence, 50, 10))) b.pushEvent(Event.unfamiliar, thing, null);
  return rel;
}

// ---------------------------------------------------------------- what the other is up to

const goalOf = (b: Brain, pet: unknown): GoalToken | null => mindOf(b, pet)?.gm?.activeGoalToken() ?? null;
const isPressing = (goal: GoalToken): boolean => goal.priority >= Priority.urgent;

/** The other does something for which two pets have to come together, now or as soon as it can. */
function isBusyWithSomebody(b: Brain, pet: unknown): boolean {
  const gm = mindOf(b, pet)?.gm;
  if (!gm) return false;
  const end = gm.goals.findIndex((g) => g.goal === -1), goals = end < 0 ? gm.goals : gm.goals.slice(0, end);
  return goals.some((g, i) => (i === 0 || isPressing(g)) && isPet(g.sp2) && !!gm.registry.goal(g.goal)?.b[FLAG.aligning]);
}

/** Nor is it asked when this pet has something pressing to do with it already. What pets say to each other gets through. */
function isInvolved(b: Brain, pet: Thing, event: number, regardless: unknown): boolean {
  if ((event >= Event.petFirst && event <= Event.petLast) || regardless) return false;
  return isBusyWithSomebody(b, pet) || b.gm.goals.some((g) => g.goal !== -1 && g.goal !== Goal.Nudged && isPressing(g) && (g.sp1 === pet || g.sp2 === pet));
}

const METHODS = {
  getAffinity(pet: Thing) { return standing(this, pet); },
  setFreshPetAffinity(pet: Thing) { makeUpItsMind(this, pet); },
  setTemporaryAffinity(pet: Thing, to: Standing) { court(this, pet, to); },
  relationship(thing: Thing, calmly: boolean) { return relationship(this, thing, calmly); },
  getSpriteRelationshipOf(pet: unknown, other: Thing) { return mindOf(this, pet)?.getSpriteRelationship(other) ?? new Relationship(); },
  getBehavioralAttitude(pet: unknown, trait: number) { return mindOf(this, pet)?.personality?.getBehavioralAttitude(trait) ?? new DataValue(MIDDLE, 0); },
  getPetBiorhythm2Of(pet: Thing, need: Need) { return mindOf(this, pet)?.getPetBiorhythm2(need) ?? MIDDLE; },
  amIAnAdultToYouOf(pet: unknown, other: Thing) { return !!mindOf(this, pet)?.amIAnAdultToYou(other); },
  getIsNewbornOf(pet: unknown) { return !!mindOf(this, pet)?.getIsNewborn(); },
  getActiveGoalOf(pet: unknown) { return goalOf(this, pet); },
  activeGoalIdOf(pet: unknown) { return goalOf(this, pet)?.goal ?? -1; },
  isPetInAnAlignmentGoal(pet: unknown) { return isBusyWithSomebody(this, pet); },
  alreadyInvolvedWith(pet: Thing, event: number, regardless: unknown) { return isInvolved(this, pet, event, regardless); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installFriends(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
