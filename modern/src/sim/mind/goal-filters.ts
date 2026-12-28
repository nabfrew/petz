// What a pet wants to do. Every goal has a filter that answers, when something happens or when there
// is time, how much the pet feels like it: by its nature, its needs, whom and what it likes, and
// what is about. GoalManager asks them all and lets chance pick one.
//
// The rules below say in a table when a goal comes into question at all; its `wish` does the rest.
// The order of the checks matters only because some of them take chances.
import { fixesOf, type Draws } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { petDraws, pick, type Brain } from './brain';
import {
  Bond, Relationship, agesFit, amGrownUpTo, areGrownUpAndChild, areOnTerms, drawnTo, isFineWith, isFit, isTooFineFor, isWillingWith, suits, traitOf, type Terms,
} from './feelings';
import * as find from './find-toys';
import { DataValue } from './genes';
import { FLAG, GOAL_BYTES, type Filter, type Wish } from './goal-registry';
import { EMPTY_SPRITE, nullIfNone, type MaybeNobody } from './goal-tokens';
import {
  AdjMatch, F_ALL, M_ALL, T_EQ, T_GE, areaHost, attributeOf, collect, findByAttributes, getAllToys, getSpriteHoldingSprite, getWhatThisSpriteIsHolding, isBasketLike, isMouse, isPet, isRooted, isShelfHere,
  isSpriteInContainer, isSpriteInStrongContainer, theCase, type Sprite, type Thing,
} from './sprites';
import { Age, Attr, BedPart, Event, Goal, Kind, Need, Occasion, Priority, Region, Species, Stuff, Trait, Type } from './words';

// ---------------------------------------------------------------- how filters are written

/** What a filter is asked. sp1 is mostly the thing it is about, sp2 who brought it about; null: nobody, as always without an event. */
class Question {
  constructor(readonly b: Brain, readonly goal: number, readonly occasion: number, readonly event: number, readonly sp1: Thing, readonly sp2: Thing) {}
  get chance(): Draws { return petDraws(this.b, `wish/${this.goal}`); }
  get isDog(): boolean { return this.b.adjSpecies === Species.dog; }
  /** A toy (or mouse) is held out, thrown, dropped or shaken for the pet, or it is free to choose. */
  get isInvited(): boolean { return this.occasion !== Occasion.event || INVITING.includes(this.event); }
  /** The player is behind it. */
  get byHand(): boolean { return this.sp2 === this.b.cursorSprite; }
  /** Another pet did something, and the player nothing. */
  get byOther(): boolean { return this.sp2 !== null && !this.byHand; }
}
const INVITING: number[] = [Event.offered, Event.held, Event.thrown, Event.shaken, Event.dropIn];

type Body = (q: Question) => Wish | null;

interface Rule {
  /** On which occasions. */
  readonly on: readonly number[];
  readonly only?: 'cat' | 'dog';
  /** Not for the breeds that are neither (the Bunny, the Pig). */
  readonly catsAndDogsOnly?: true;
  /** Not while the screen saver runs. */
  readonly notInSaver?: true;
  /** Even when too tired, hungry or sick for other things; `mother`: for one with a baby. */
  readonly evenUnfit?: true | 'mother';
  /** It may be about the things that belong to a scene, and about the hand. */
  readonly props?: true;
  /** Something else that must hold, which takes no chances. */
  readonly if?: (q: Question) => boolean;
  readonly wish: Body;
}

const wish = (weight: number, priority: number, sp1: MaybeNobody = null, sp2: MaybeNobody = null, order = -1, order2 = -1, order3 = -1): Wish =>
  [Math.trunc(weight), priority, sp1, sp2, order, order2, order3];
/** Parts of a weight, in whole numbers. */
const part = (of: number, n: number): number => Math.trunc(of / n);

/** What a pet does not do at its age, or with a baby to look after. */
function mayAtItsAge(b: Brain, goal: number): boolean {
  const flags = GOAL_BYTES[goal]!;
  return (b.babyId === -1 || !!flags[FLAG.forMothers]) && (!b.getIsNewborn() || !!flags[FLAG.forNewborns]) && (!b.getIsInfant() || !!flags[FLAG.forInfants]);
}
/** Goals that forget to ask. */
const askedAtAnyAge = (b: Brain, goal: number): boolean => goal === Goal.WatchObject && !isOn(fixesOf(b.pet.run), 'OB-17');

const belongsToScene = (thing: Thing): boolean => attributeOf(thing, Attr.type) === Type.prop || attributeOf(thing, Attr.type) === Type.marker;

const filterOf = (goal: number, rule: Rule): Filter => (b, occasion, event, sp1, sp2) => {
  if (!askedAtAnyAge(b, goal) && !mayAtItsAge(b, goal)) return null;
  const q = new Question(b, goal, occasion, event, sp1, sp2);
  if (!rule.on.includes(occasion) || (rule.only && (rule.only === 'dog') !== q.isDog) || (rule.notInSaver && b.shl.screenSaver)) return null;
  if (rule.if && !rule.if(q)) return null;
  if (rule.evenUnfit !== true && !isFit(b) && !(rule.evenUnfit === 'mother' && b.babyId !== -1)) return null;
  if ((!rule.props && belongsToScene(sp1)) || (rule.catsAndDogsOnly && !b.getIsCatz() && !b.getIsDogz())) return null;
  return rule.wish(q);
};

const { event, need, between, idle } = Occasion;
const babyOf = (b: Brain): Sprite | null => b.findPetByDependentId(b.babyId);

/** Something the pet can get at, and carry. */
const isWithinReach = (b: Brain, thing: Thing): boolean => !isSpriteInStrongContainer(b, thing);
/** Something to reward a trick with: a morsel, not a bowl. */
export const isTreat = (thing: Thing): boolean => attributeOf(thing, Attr.treat) >= 90 && attributeOf(thing, Attr.kind) !== Kind.bowl && attributeOf(thing, Attr.food) === 100;
const isTooBig = (thing: Thing): boolean => attributeOf(thing, Attr.size) === 100;

/** How pressing something with a toy is: less so when it only hears of it, more when the player holds it out (which was forgotten: OB-15). */
const toyPriority = (q: Question, invited = q.isInvited): number =>
  (!invited ? Priority.whim : q.byHand && isOn(fixesOf(q.b.pet.run), 'OB-15') ? Priority.urgent : Priority.normal);

// ---------------------------------------------------------------- two pets

interface PairGoal extends Terms {
  readonly only?: 'cat' | 'dog';
  /** Only whoever begins wishes for it; the other comes in otherwise. */
  readonly beginsOnly?: true;
  /** Only the one who is asked to wishes for it. */
  readonly answersOnly?: true;
}
const { enemies, friends, lovers } = Bond;
const PAIR_GOALS: Partial<Record<keyof typeof Goal, PairGoal>> = {
  AdultAndChildTogether: { bond: [friends, friends], ages: 'family' },
  ComfortPet: { bond: [friends, friends], ages: 'family' },
  IdleWithPet: { bond: [friends, friends], ages: 'any' },
  NipAtPet: { bond: [friends, lovers], ages: 'peers', only: 'dog' },
  BondWithBuddy: { bond: [lovers, lovers], courtship: [0, 0], ages: 'any' },
  ChaseFlirt: { bond: [lovers, lovers], courtship: [1, 2], ages: 'peers' },
  CircleTogether: { bond: [lovers, lovers], courtship: [1, 2], ages: 'peers' },
  RunAwayFlirt: { bond: [lovers, lovers], courtship: [1, 2], ages: 'peers' },
  SniffPet: { bond: [lovers, lovers], courtship: [1, 2], ages: 'peers' },
  GivingGiftsTogether: { bond: [lovers, lovers], courtship: [1, 2], ages: 'any' },
  BattEyes: { bond: [lovers, lovers], courtship: [1, 3], ages: 'peers' },
  LookAtLover: { bond: [lovers, lovers], courtship: [1, 3], ages: 'peers' },
  ShowOff: { bond: [lovers, lovers], courtship: [2, 2], ages: 'peers' },
  LickNoses: { bond: [lovers, lovers], courtship: [2, 3], ages: 'peers' },
  LoveEyes: { bond: [lovers, lovers], courtship: [2, 3], ages: 'peers' },
  GroomOther: { bond: [lovers, lovers], courtship: [2, 3], ages: 'any' },
  SleepTogether: { bond: [lovers, lovers], courtship: [2, 3], ages: 'any' },
  Mate: { bond: [lovers, lovers], courtship: [4, 4], ages: 'peers' },
  DealWithEnemy: { bond: [enemies, enemies], ages: 'peers' },
  ScarePet: { bond: [enemies, enemies], ages: 'peers' },
  CatFight: { bond: [enemies, enemies], ages: 'peers', beginsOnly: true },
  WrestlePet: { bond: [enemies, friends], ages: 'peers', beginsOnly: true },
};

const isPetTalk = (e: number): boolean => e >= Event.petFirst && e <= Event.petLast;

/** Whether a pet begins something with another it noticed, or joins in what that one began; null: neither. */
function encounter(q: Question): 'begins' | 'joins' | null {
  if (q.event === Event.noticed) return 'begins';
  if (q.event === -1) return 'joins';
  return isPetTalk(q.event) && q.b.activeGoalIdOf(q.sp2) === q.goal ? 'joins' : null;
}
/** What order tells the goal of it. */
const WHO = { begins: 1, joins: 0 } as const;

/** The longer a pet has been out, the less it cares who comes near. */
const goesToMeet = (q: Question): boolean => q.chance.percent(q.b.framesOut < 420 ? 90 : q.b.framesOut < 840 ? 70 : 40);

const doTogether = (terms: PairGoal): Body => (q) => {
  const { b, sp1, sp2 } = q;
  if (!isPet(sp2) || b.alreadyInvolvedWith(sp2, q.event, false)) return null;
  const family = areGrownUpAndChild(b, sp2), how = encounter(q);
  if (!agesFit(terms, family) || how === null || sp1 !== null) return null;
  if (!family && !areOnTerms(b, sp2, terms, how === 'begins')) return null;
  const liking = drawnTo(b, sp2, terms.bond[0] === enemies ? 0 : 100);
  if (how === 'begins' && !goesToMeet(q)) return null;
  return wish((part(liking, 3) + suits(b, Trait.independence, 100, 100)) * 10, Priority.urgent, null, sp2, WHO[how]);
};

/** The same mould for all of them; what differs is in the table. */
function pairRule(goal: number, terms: PairGoal): Rule {
  const meet = doTogether(terms), isCatFight = goal === Goal.CatFight;
  return {
    on: [event], only: terms.only,
    if: (q) => !(terms.beginsOnly && isPetTalk(q.event)) && (!isCatFight || (q.b.getIsCatz() && isPet(q.sp2) && !!q.sp2.pet.isCatz)) && (goal !== Goal.Mate || canMate(q.b)),
    wish: goal !== Goal.Mate ? meet : (q) => { const w = meet(q); return w && wish(w[0] * 20, w[1], w[2], w[3], w[4]); },
  };
}

/** Not a mother or one to be, nor a host; and the player has to be there: the mouse has moved within the last few minutes. */
const canMate = (b: Brain): boolean =>
  (b.pet.run.vars.cursorWiggles ?? 0) <= 8400 && !b.petzinfo.litterGenes && b.babyId === -1 && !b.amIHostChar() && (b.getIsCatz() || b.getIsDogz());

// ---------------------------------------------------------------- the pet by itself

/** A place in the scene, instead of `toy` in some of the cases (all, without one): what the pet goes to is then its point sprite. */
function placeOrToy(q: Question, toy: Sprite | null, region: number, percentPlace: number): Sprite | null {
  const places = q.b.getAdjRegion(region);
  if (places.length === 0 || (toy !== null && !q.chance.percent(percentPlace))) return toy;
  const [x, y] = pick(q.chance, places)!;
  q.b.setDockSpot(x, y);
  return q.b.dockSpot;
}

/** How much it likes a toy; a place it takes as it is. null: it does not want it. */
function likingUnlessPlace(b: Brain, thing: Thing): number | null {
  if (thing === b.dockSpot) return 0;
  return isWillingWith(b, thing) ? drawnTo(b, thing) : null;
}

const hasRegion = (q: Question, region: number): boolean => q.b.getAdjRegion(region).length > 0;
const isTerribleNoise = (thing: Thing): boolean => attributeOf(thing, Attr.kind) === Kind.scary;
/** Having done it within the last `seconds`, a pet seldom does it again. */
const hadEnough = (q: Question, seconds: number): boolean => q.b.gm.didGoalRecently(q.goal, seconds) && q.chance.percent(95);

const RULES: Partial<Record<keyof typeof Goal, Rule>> = {
  AffectionToCursor: {
    on: [event, between, idle], notInSaver: true,
    wish(q) {
      const { b } = q, hand = b.cursorSprite;
      if (q.sp1 !== null || q.byOther || !isWillingWith(b, hand)) return null;
      // it was to depend on how much the pet likes the player, but asks how much it likes nobody (OB-15)
      const liking = isOn(fixesOf(b.pet.run), 'OB-15') ? drawnTo(b, hand) : 0;
      const affection = suits(b, Trait.independence, 0, 150) + suits(b, Trait.kindness, 100, 75);
      const nerve = suits(b, Trait.confidence, 100, 50) + suits(b, Trait.finickiness, 100, 50);
      return wish(part(affection, 2) + part(liking, 3) + part(nerve, 6), Priority.normal, null, hand);
    },
  },

  BeOnLedge: {
    on: [event, between, idle],
    wish(q) {
      const { b, sp1 } = q, clicked = q.event === Event.clickOnLedge;
      if (b.babyId !== -1 || (q.occasion === event && !clicked) || (sp1 !== null && (q.isDog || attributeOf(sp1, Attr.kind) !== Kind.post)) || q.byOther) return null;
      const factor = (q.byHand ? 0.5 : 1) * (clicked ? 1.5 : 1);
      const priority = clicked ? (q.chance.percent(50) ? Priority.must : Priority.now) : Priority.normal;
      let weight;
      if (!q.isDog) weight = part(suits(b, Trait.energy, 100, 70) + suits(b, Trait.acrobatics, 100, 100), 2) + part(suits(b, Trait.independence, 100, 50), 3);
      else {
        if (traitOf(b, Trait.confidence) <= 75 || traitOf(b, Trait.acrobatics) <= 75) return null;
        weight = part(suits(b, Trait.energy, 100, 70) + suits(b, Trait.confidence, 100, 25) + suits(b, Trait.acrobatics, 100, 25), 3);
      }
      return wish(weight * factor, priority, sp1, null, 0);
    },
  },

  BurySprite: {
    on: [event, between, idle], only: 'dog',
    wish(q) {
      const { b } = q, told = q.event === Event.clickOnDirt;
      if (!hasRegion(q, Region.dirt)) return null;
      if (q.sp1 !== null && (!isWithinReach(b, q.sp1) || isMouse(q.sp1) || isTooBig(q.sp1))) return null;
      const toy = q.sp1 ?? find.buryToy(b);
      if (toy === null || !isWillingWith(b, toy) || (q.byOther && !told)) return null;
      const liveliness = suits(b, Trait.playfulness, 100, 50) + suits(b, Trait.energy, 100, 50);
      const weight = part(liveliness, 2) + part(drawnTo(b, toy), 3) + part(suits(b, Trait.naughtiness, 0, 50), 3) + (told ? 3000 : 0);
      return wish(weight * (q.byHand ? 0.25 : 1), told ? Priority.must : q.isInvited ? Priority.normal : Priority.whim, toy, q.byHand ? null : q.sp2);
    },
  },

  CatNap: {
    on: [between, idle], only: 'cat', evenUnfit: true,
    wish(q) {
      const { b } = q;
      if (b.getPetBiorhythm2(Need.energy) > 80) return null;
      return wish(part(suits(b, Trait.energy, 0, 50) + suits(b, Trait.kindness, 100, 50), 2) + part(suits(b, Trait.independence, 0, 50), 3), Priority.normal);
    },
  },

  ChaseSprite: {
    on: [event],
    wish(q) {
      const { b, sp2 } = q, terms: Terms = { bond: [enemies, enemies], ages: 'peers' }, asked = q.event === Event.chaseMe;
      if (!isPet(sp2) || b.alreadyInvolvedWith(sp2, q.event, false)) return null;
      const family = areGrownUpAndChild(b, sp2);
      if (!agesFit(terms, family) || (!asked && q.event !== Event.noticed) || q.sp1 !== null || (!family && !areOnTerms(b, sp2, terms, !asked))) return null;
      // only dogs give chase to whoever runs away
      if (asked ? !q.isDog : !goesToMeet(q)) return null;
      return wish((part(drawnTo(b, sp2, 0), 3) + suits(b, Trait.independence, 100, 100)) * 10, Priority.urgent, null, sp2, asked ? 0 : 1);
    },
  },

  ChewOnSprite: {
    on: [event, between, idle],
    wish(q) {
      const { b } = q;
      if (q.sp1 !== null && (!isWithinReach(b, q.sp1) || isTooBig(q.sp1))) return null;
      const toy = q.sp1 ?? find.chewToy(b);
      if (toy === null || !isWillingWith(b, toy) || q.byOther) return null;
      let factor = q.sp1 !== null && attributeOf(toy, Attr.chewy) >= 50 ? 2 : 1;
      if (q.byHand) factor *= 0.5;
      if (q.isDog && b.getPetBiorhythm2(Need.age) === 100 && traitOf(b, Trait.energy) < 20) factor *= 3;
      return wish((part(drawnTo(b, toy), 3) + suits(b, Trait.energy, 30, 50)) * factor, toyPriority(q), toy);
    },
  },

  ClimbWall: {
    on: [between, idle], only: 'cat', catsAndDogsOnly: true, if: (q) => !!q.b.pet.run.user?.climbable,
    wish: ({ b }) => wish(part(suits(b, Trait.acrobatics, 100, 75) + suits(b, Trait.energy, 100, 75), 2), Priority.normal, null, null, 0),
  },

  DefendToy: {
    on: [event], only: 'dog', evenUnfit: true, if: (q) => q.event === Event.toyThreatened,
    wish(q) {
      const { b, sp1, sp2 } = q, terms: Terms = { bond: [enemies, friends], ages: 'peers' };
      if (!isPet(sp2) || sp1 === null) return null;
      const family = areGrownUpAndChild(b, sp2);
      return agesFit(terms, family) && (family || areOnTerms(b, sp2, terms, false)) ? wish(10000, Priority.must, sp1, sp2) : null;
    },
  },

  DigUpSprite: {
    on: [event, between, idle], only: 'dog',
    wish(q) {
      const { b } = q, hole = q.sp1 ?? q.sp2 ?? b.getHoleToDigUp();
      if (hole === null || attributeOf(hole, Attr.kind) !== Kind.hole) return null;
      const liveliness = suits(b, Trait.playfulness, 100, 50) + suits(b, Trait.energy, 75, 50);
      const mischief = suits(b, Trait.naughtiness, 100, 50) + suits(b, Trait.intelligence, 100, 50);
      return wish(part(liveliness, 2) + part(mischief, 6), q.isInvited ? Priority.normal : Priority.whim, null, hole);
    },
  },

  Eat: {
    on: [event, need, idle], evenUnfit: true,
    wish(q) {
      const { b, sp1, sp2 } = q, fullness = b.getPetBiorhythm2(Need.fullness), offered = getSpriteHoldingSprite(b, sp1) === b.cursorSprite;
      let liking = 0;
      if (sp1 !== null) {
        if (!(isWithinReach(b, sp1) || isRooted(sp1)) || attributeOf(sp1, Attr.food) <= 50 || !isFineWith(b, sp1)) return null;
        if (fullness > 10 && !offered && isTooFineFor(b, sp1)) return null;       // (hungry, or fed by hand, it is not so particular)
        liking = drawnTo(b, sp1);
      }
      const food = sp1 ?? find.somethingToEat(b);
      if (food === null) return null;
      const isWater = attributeOf(food, Attr.stuff) === Stuff.water;
      let priority: number = Priority.normal, factor = 1;
      if (fullness < 10 && b.getPetBiorhythm2(Need.energy) > 10 && !isWater) { priority = Priority.must; factor = 10; }
      else if (fullness < 95 && getSpriteHoldingSprite(b, food) === b.cursorSprite && !isWater) { priority = Priority.urgent; factor = 10; }
      else if (isTreat(food)) {
        // a treat for a trick, always welcome; what it is fetching for another it does not snatch
        if (!([Event.letGo, Event.thrown, Event.shaken, Event.noticed, Event.dropIn] as number[]).includes(q.event)) return null;
        const doing = b.gm.activeGoalToken();
        if (b.meetFoodFinickinessRequirement(food) && !(doing.goal === Goal.BringSpriteToSprite && doing.sp1 === food)) { priority = Priority.must; factor = 10; }
      } else if (fullness >= 20) return null;
      return wish((part(liking, 3) + 50) * factor, priority, food, sp2);
    },
  },

  /** For a mother; but mothers are not asked, so nobody does it (OB-360, kept). */
  FierceInfant: {
    on: [idle],
    wish(q) {
      const toy = q.b.babyId !== -1 ? q.b.getCloseToy(null) : null;
      return toy && wish(100, Priority.urgent, toy);
    },
  },

  FollowSprite: {
    on: [event, idle],
    wish(q) {
      const { b, sp1 } = q;
      if (sp1 !== null && !isWithinReach(b, sp1) && !isRooted(sp1)) return null;
      const whom = sp1 ?? q.sp2 ?? b.cursorSprite, speed = b.getSpriteSpeed1(whom), flies = attributeOf(whom, Attr.flies);
      const flits = flies >= 50 && speed > 0;
      const isPretty = flies > 0 && attributeOf(whom, Attr.pretty) > 0 && b.getSpriteAttitude(Attr.pretty).center() >= 50;
      if (!isWillingWith(b, whom) || (isPet(whom) && !areOnTerms(b, whom, { bond: [friends, lovers], courtship: [0, 1], ages: 'any' }, true))) return null;
      if (isRooted(whom) && hadEnough(q, isPretty ? 60 : 180)) return null;
      const factor = (flits && !q.isDog) || isPretty ? 3 : speed > 0 ? 0.5 : 0.1;
      const near = flits || isPretty ? b.reach * 2 : b.reach;
      const how = q.chance.percent(q.isDog ? 80 : 50) ? 1 : 27;
      const boldness = suits(b, Trait.confidence, 100, 100) + suits(b, Trait.playfulness, 100, 50) + suits(b, Trait.independence, 50, 50);
      const weight = part(boldness, 3) + part(drawnTo(b, whom), 3) + part(suits(b, Trait.intelligence, 100, 50), 3);
      return wish(weight * factor, q.isInvited ? Priority.normal : Priority.whim, whom, null, near, how, 0);
    },
  },

  GiveGiftSolo: {
    on: [event, idle],
    wish(q) {
      const { b, chance } = q;
      if (q.sp2 !== null && (!isWillingWith(b, q.sp2) || (isPet(q.sp2) && !areOnTerms(b, q.sp2, { bond: [lovers, lovers], courtship: [0, 2], ages: 'any' }, true)))) return null;
      const whom = q.sp2 ?? find.fetchPartner(b);
      if (whom === null || q.sp1 !== null) return null;
      const liking = drawnTo(b, whom), toPet = isPet(whom), between = b.getSpriteRelationship(whom);
      let factor = 1, priority: number = Priority.normal, gift;
      if (toPet && amGrownUpTo(b, whom)) { gift = find.childToy(b); factor = 10; priority = Priority.urgent; }
      else if (toPet && between.bond === lovers && between.courtship >= 1) { gift = find.romanticToy(b); factor = 5; }
      else if (traitOf(b, Trait.playfulness) === 100 && traitOf(b, Trait.independence) < 30) { gift = find.playToy(b); factor = 3; }
      else if (traitOf(b, Trait.finickiness) > 75) { gift = find.vanityToy(b); factor = 3; }
      else if (traitOf(b, Trait.kindness) > 75 && chance.percent(75)) { gift = find.sweetToy(b); factor = 1.5; }
      else gift = find.playToy(b);
      if (gift === null || !isWithinReach(b, gift)) return null;
      const affection = suits(b, Trait.independence, 0, 75) + suits(b, Trait.kindness, 100, 75);
      return wish((part(suits(b, Trait.confidence, 100, 50), 3) + part(liking, 3) + part(affection, 2)) * factor, priority, gift, whom);
    },
  },

  GravityGame: {
    on: [event, between, idle], only: 'cat', catsAndDogsOnly: true,
    wish(q) {
      const { b } = q;
      if (q.sp1 !== null && (!isWithinReach(b, q.sp1) || isTooBig(q.sp1) || isPet(q.sp1))) return null;
      const toy = q.sp1 ?? find.playToy(b);
      if (toy === null || !isWillingWith(b, toy) || q.byOther) return null;
      const skill = suits(b, Trait.playfulness, 100, 100) + suits(b, Trait.acrobatics, 100, 100);
      return wish((part(drawnTo(b, toy), 3) + part(skill, 2)) * (q.byHand ? 0.5 : 1), Priority.normal, toy, null, 0);
    },
  },

  /** Only in answer to another pet, whoever it is. */
  GreetPet: {
    on: [event], if: (q) => isPetTalk(q.event),
    wish(q) {
      const { b, sp1, sp2 } = q;
      if (!isPet(sp2) || b.alreadyInvolvedWith(sp2, q.event, false) || encounter(q) === null || sp1 !== null) return null;
      return wish((part(drawnTo(b, sp2, 0), 3) + suits(b, Trait.independence, 100, 100)) * 10, Priority.urgent, null, sp2, WHO.joins);
    },
  },

  Groom: {
    on: [need, idle], evenUnfit: true,
    wish(q) {
      const { b } = q, fleas = b.shl.screenSaver ? 0 : b.getPetBiorhythm2(Need.fleas);
      if (fleas <= 70 && q.occasion === need && q.chance.percent(90)) return null;
      return wish(suits(b, Trait.finickiness, 100, 75) + (fleas > 70 ? 100 : q.isDog ? 25 : 50), fleas > 90 ? Priority.urgent : Priority.normal);
    },
  },

  /** What a pet in the family way, and the mother of a newborn, does. */
  GroomCapturedSprite: { on: [idle], evenUnfit: true, wish: (q) => mothering(q, 100, true) },
  Nurse: { on: [idle], evenUnfit: true, wish: (q) => mothering(q, 100, true, 1) },
  Mothering: { on: [idle], evenUnfit: true, wish: (q) => mothering(q, 100, false) },
  MotheringGroom: { on: [idle], evenUnfit: true, wish: (q) => mothering(q, 100, false) },
  /** A bed for itself and its baby; and one for a newborn, which it carries there. */
  Nesting: {
    on: [idle], notInSaver: true, props: true, evenUnfit: true,
    wish(q) {
      const { b, sp1, sp2 } = q, baby = babyOf(b), bed = bedFor(q, sp1);
      return b.babyId === -1 || bed === null || (sp2 !== null && sp2 !== baby) || b.getPetBiorhythm2(Need.energy) > 80 ? null : wish(80, Priority.urgent, bed, nullIfNone(baby));
    },
  },
  PutToBed: {
    on: [idle], notInSaver: true, evenUnfit: true,
    wish(q) {
      const { b, sp1, sp2 } = q, baby = b.babyId === -1 ? null : babyOf(b), bed = baby && b.getIsNewbornOf(baby) ? bedFor(q, sp1) : null;
      // (the original does not say whose part it is, and the plan would take the mother for the baby)
      return bed === null || (sp2 !== null && sp2 !== baby) ? null : wish(100, Priority.urgent, bed, baby, BedPart.mother);
    },
  },

  Hairball: {
    on: [need, idle], only: 'cat', evenUnfit: true, catsAndDogsOnly: true,
    wish(q) {
      const { b, chance } = q;
      if (!b.hairballs || (!chance.percent(5) && (b.framesOut >= 420 || !chance.percent(25)))) return null;
      const weight = traitOf(b, Trait.messiness) > 0 ? suits(b, Trait.messiness, 100, 75) : 200;
      return wish(weight * (b.getPetBiorhythm2(Need.sickness) > 10 ? 3 : 1), Priority.must);
    },
  },

  HoardSprites: {
    on: [between], notInSaver: true,
    wish: ({ b }) => wish(suits(b, Trait.quirkiness, 100, 50), Priority.urgent),
  },

  InBasket: {
    on: [event], evenUnfit: 'mother',
    wish(q) {
      const { b, sp1 } = q;
      if (sp1 === null || !isWithinReach(b, sp1) || !isBasketLike(sp1) || !isWillingWith(b, sp1) || q.sp2 !== null) return null;
      return wish(part(drawnTo(b, sp1), 3) + suits(b, Trait.kindness, 100, 75) + part(suits(b, Trait.confidence, 0, 50), 3), Priority.urgent, sp1);
    },
  },

  JumpThroughHoop: {
    on: [event], evenUnfit: 'mother', catsAndDogsOnly: true,
    wish(q) {
      const { b, sp1 } = q;
      if (sp1 === null || !isWithinReach(b, sp1) || attributeOf(sp1, Attr.kind) !== Kind.hoop || !b.isSpriteBeingHeldByCursor1(sp1)) return null;
      if (!isWillingWith(b, sp1) || q.byOther) return null;
      const skill = suits(b, Trait.acrobatics, 100, 50) + part(suits(b, Trait.intelligence, 100, 50), 3);
      return wish((part(drawnTo(b, sp1, 100, 50), 3) + skill) * (hasRegion(q, Region.hoop) ? 3 : 1), Priority.must, sp1, b.cursorSprite);
    },
  },

  LureMouse: {
    on: [event, between], only: 'cat', catsAndDogsOnly: true, notInSaver: true,
    wish(q) {
      const { b } = q;
      if (traitOf(b, Trait.intelligence) <= 98 || (q.occasion === event && q.event !== Event.noticed)) return null;
      const bait = q.sp1 ?? pick(q.chance, collect(areaHost(b.pet.run), new AdjMatch(M_ALL, [[Attr.stuff, T_EQ, Stuff.mouse]]), F_ALL, b.pet.run));
      if (bait === null || !isWithinReach(b, bait) || attributeOf(bait, Attr.stuff) !== Stuff.mouse || isTooBig(bait) || q.sp2 !== null) return null;
      return wish(suits(b, Trait.intelligence, 100, 100), Priority.urgent, bait);
    },
  },

  MarkTerritory: {
    on: [idle],
    wish: ({ b }) => wish(part(suits(b, Trait.independence, 50, 50) + suits(b, Trait.kindness, 50, 50), 2), Priority.whim),
  },

  Naughty: {
    on: [between, idle],
    wish: ({ b }) => wish(suits(b, Trait.naughtiness, 100, 50), Priority.urgent),
  },

  NewbornWriggle: {
    on: [between, idle], evenUnfit: true,
    wish: ({ b }) => (b.getIsNewborn() ? wish(100, Priority.must) : null),
  },

  PlayFetch: {
    on: [event, idle],
    wish(q) {
      const { b } = q, dogginess = traitOf(b, Trait.dogginess);
      if (dogginess < 50 || (q.sp1 !== null && (!isWithinReach(b, q.sp1) || isTooBig(q.sp1) || isPet(q.sp1)))) return null;
      const toy = q.sp1 ?? find.fetchToy(b);
      if (toy === null || !isWillingWith(b, toy)) return null;
      const whom = q.sp2 ?? find.fetchPartner(b);
      if (whom === null || !isWillingWith(b, whom)) return null;
      const priority = !q.isInvited ? Priority.whim : whom === b.cursorSprite ? Priority.urgent : Priority.normal;
      const liveliness = suits(b, Trait.playfulness, 100, 75) + suits(b, Trait.energy, 100, 75);
      const weight = part(drawnTo(b, toy), 3) + part(drawnTo(b, whom), 3) + part(suits(b, Trait.independence, 0, 50), 3) + part(liveliness, 2);
      return wish(weight * (dogginess <= 75 ? 1 : q.event === Event.thrown ? 3 : 1.5), priority, toy, whom);
    },
  },

  PlayWithSprite: {
    on: [event, idle],
    wish(q) {
      const { b, sp1 } = q;
      // a teaser is played with by what hangs from it
      const given = attributeOf(sp1, Attr.kind) === Kind.teaser ? (sp1 as Sprite).vars!.pom ?? sp1 : sp1;
      if (given !== null && !isWithinReach(b, given)) return null;
      const toy = given ?? find.playToy(b);
      if (toy === null || !isWillingWith(b, toy) || q.byOther) return null;
      const isLively = attributeOf(toy, Attr.alive) > 50;
      let factor = 1;
      if (given !== null) {
        if (attributeOf(toy, Attr.rolls) >= 50) factor = q.isDog ? 1.5 : 2.5;
        else if (isLively) factor = 10;
        else if (attributeOf(toy, Attr.treat) > 40 && attributeOf(toy, Attr.food) < 100) factor = 1.5;
      }
      if (q.byHand) factor *= 0.5;
      const liveliness = suits(b, Trait.playfulness, 100, 75) + suits(b, Trait.energy, 100, 75);
      const weight = part(drawnTo(b, toy), 3) + part(suits(b, Trait.independence, 0, 50), 3) + part(liveliness, 2);
      return wish(weight * factor, isLively && !b.shl.screenSaver ? Priority.must : toyPriority(q), toy);
    },
  },

  /** Somebody turned something of the scene on or off. */
  PropUsed: {
    on: [event], notInSaver: true, props: true,
    wish(q) {
      const { b, sp1 } = q;
      if ((q.event !== Event.propOn && q.event !== Event.propOff) || sp1 === null || !isWillingWith(b, sp1)) return null;
      const weight = suits(b, Trait.intelligence, 100, 75) + part(suits(b, Trait.independence, 0, 100), 3) + part(drawnTo(b, sp1), 3);
      return wish(weight, q.chance.percent(60) ? Priority.urgent : Priority.must, sp1, q.sp2);
    },
  },

  PushWithNose: {
    on: [between, idle], notInSaver: true,
    wish({ b }) {
      const toy = b.getIsAdult() ? null : find.smallToyLyingAbout(b);
      if (toy === null || !isWillingWith(b, toy)) return null;
      const youth = b.getIsInfant() ? part(suits(b, Trait.intelligence, 100, 50), 3) : 25 + part(suits(b, Trait.intelligence, 0, 50), 3);
      return wish(part(drawnTo(b, toy), 3) + youth + suits(b, Trait.playfulness, 100, 75), Priority.urgent, toy);
    },
  },

  RideOnSprite: {
    on: [event],
    wish(q) {
      const { b } = q, given = q.sp1;
      if (given !== null && (!isWithinReach(b, given) || isTooBig(given) || attributeOf(given, Attr.rideable) !== 100)) return null;
      const toy = given ?? find.rideableToy(b);
      if (toy === null || (given === null && isSpriteInContainer(b, toy)) || !isWillingWith(b, toy) || q.byOther) return null;
      const factor = (given !== null && b.getSpriteSpeed1(toy) > 0 ? 2 : 1) * (attributeOf(toy, Attr.rideable) === 100 ? 2 : 1) * (q.byHand ? 0.5 : 1);
      const skill = suits(b, Trait.acrobatics, 100, 100) + suits(b, Trait.energy, 100, 100);
      return wish((part(drawnTo(b, toy), 3) + part(skill, 2)) * factor, toyPriority(q, INVITING.includes(q.event)), toy);
    },
  },

  RollOnGround: {
    on: [event, between, idle],
    wish(q) {
      const told = q.occasion === event && q.event === Event.rollHere;
      if ((q.occasion === event && !told) || q.sp1 !== null || !hasRegion(q, Region.roll) || (q.sp2 !== null && !told)) return null;
      return wish((suits(q.b, Trait.energy, 100, 100) + (told ? 3000 : 0)) * (q.occasion === idle ? 2 : 1), told ? Priority.must : Priority.normal, null, q.sp2);
    },
  },

  RunAround: {
    on: [event, between, idle], props: true, if: (q) => q.occasion !== event || isTerribleNoise(q.sp1),
    wish(q) {
      const { b } = q, liveliness = suits(b, Trait.energy, 100, 100), more = q.occasion === idle ? 2 : 1;
      if (isTerribleNoise(q.sp1)) {
        // the bold are only excited by it
        if (traitOf(b, Trait.confidence) < 50 || q.sp2 !== null) return null;
        return wish(part(suits(b, Trait.confidence, 100, 100) + liveliness, 2) * more, Priority.must, null, null, Kind.scary);
      }
      if (hadEnough(q, 180) || !hasRegion(q, Region.runAround)) return null;
      return wish(liveliness * more, Priority.normal);
    },
  },

  RunAwayFromSprite: { on: [event], evenUnfit: true, props: true, wish: (q) => (isTerribleNoise(q.sp1) ? fleeFromNoise(q) : fleeFromSomebody(q)) },

  SharpenClawsOnSprite: {
    on: [event, idle], only: 'cat', catsAndDogsOnly: true,
    wish(q) {
      const { b } = q;
      if (q.sp1 !== null && (!isWithinReach(b, q.sp1) || attributeOf(q.sp1, Attr.size) < 100)) return null;
      const thing = q.sp1 ?? placeOrToy(q, find.scratchableThing(b), Region.scratch, 40);
      const liking = thing && likingUnlessPlace(b, thing);
      if (thing === null || liking === null || q.byOther) return null;
      const weight = part(suits(b, Trait.finickiness, 100, 100), 3) + part(liking, 3) + 50;
      return wish(weight * (q.byHand ? 0.5 : 1), toyPriority(q, q.isInvited || thing === b.dockSpot), thing);
    },
  },

  SinkDrink: {
    on: [event, idle], notInSaver: true, props: true,        // (likewise)
    wish(q) {
      const { b, sp1 } = q;
      if (!b.getIsCatz() || q.event !== Event.propOn || sp1 === null || b.getNameOf(sp1) !== 'Sink') return null;
      if (!isWillingWith(b, sp1) || q.sp2 !== null) return null;
      const priority = q.chance.percent(20) ? Priority.urgent : Priority.must;
      return wish(suits(b, Trait.metabolism, 100, 75) + part(suits(b, Trait.acrobatics, 100, 50), 3) + part(drawnTo(b, sp1), 3), priority, sp1, null, 0);
    },
  },

  Sleep: {
    on: [event, need], evenUnfit: true,
    wish(q) {
      const { b } = q, energy = b.getPetBiorhythm2(Need.energy), isMother = b.babyId !== -1;
      if (!isMother && q.sp1 !== null && (!isWithinReach(b, q.sp1) || !isWillingWith(b, q.sp1))) return null;
      const where = isMother ? babyOf(b) : q.sp1, liking = isMother ? 0 : part(drawnTo(b, where), 3), about = isMother ? nullIfNone(where) : where;
      if (q.sp2 !== null) return null;
      if (energy < 10) return wish((liking + 25) * 10, Priority.must, about, null, 1);
      if (energy < 30) return wish(liking + 25, Priority.normal, about, null, 0);
      // not tired, but here is a good place to lie down
      if (where === null || attributeOf(where, Attr.size) < 75 || attributeOf(where, Attr.soft) < 75 || energy >= 75) return null;
      if (!q.chance.percent(b.mapTraitToRange(Trait.energy, 100, 25))) return null;
      return wish(liking + suits(b, Trait.energy, 0, 100), q.isInvited ? Priority.normal : Priority.whim, about, null, energy < 40 ? 1 : 0);
    },
  },

  SniffSprite: {
    on: [idle], only: 'dog',
    wish(q) {
      const { b } = q;
      const thing = placeOrToy(q, find.sniffableThing(b), Region.sniff, 65), liking = thing && likingUnlessPlace(b, thing);
      return thing === null || liking === null ? null : wish(part(liking, 3) + 75, Priority.normal, thing);
    },
  },

  SnubSprite: {
    on: [event, between],
    wish(q) {
      const { b, sp1 } = q;
      if (sp1 !== null && !isWithinReach(b, sp1) && !isRooted(sp1)) return null;
      const whom = sp1 ?? q.sp2 ?? (q.occasion === between ? b.cursorSprite : null);
      if (whom === null || !isFineWith(b, whom) || !isTooFineFor(b, whom)) return null;
      const coldness = suits(b, Trait.independence, 100, 50) + suits(b, Trait.kindness, 0, 50) + suits(b, Trait.patience, 0, 50);
      return wish(part(coldness, 9) + suits(b, Trait.finickiness, 100, 50), q.isInvited ? Priority.urgent : Priority.whim, whom);
    },
  },

  SpraySprite: {
    on: [event],
    wish(q) {
      const { b, sp2 } = q, how = encounter(q);
      if (!isPet(sp2) || b.alreadyInvolvedWith(sp2, q.event, false) || how === null) return null;
      const bottle = q.sp1 ?? pick(q.chance, collect(areaHost(b.pet.run), new AdjMatch(M_ALL, [[Attr.kind, T_EQ, Kind.perfume]]), F_ALL, b.pet.run));
      if (bottle === null || !isWithinReach(b, bottle) || attributeOf(bottle, Attr.kind) !== Kind.perfume || isTooBig(bottle)) return null;
      if (!areOnTerms(b, sp2, { bond: [enemies, enemies], ages: 'any' }, how === 'begins') || (how === 'begins' && !goesToMeet(q))) return null;
      return wish(suits(b, Trait.intelligence, 100, 100) * 10, Priority.urgent, bottle, sp2, WHO[how]);
    },
  },

  StalkAttackSprite: {
    on: [event, between, idle],
    wish(q) {
      const { b } = q;
      if (q.isDog || (q.sp1 !== null && (!isWithinReach(b, q.sp1) || isTooBig(q.sp1)))) return null;
      const prey = q.sp1 ?? find.attackableToy(b);
      if (prey === null || !isWillingWith(b, prey) || q.byOther) return null;
      const alive = attributeOf(prey, Attr.alive);
      let factor = q.byHand ? 0.75 : 1;
      if (q.sp1 !== null) factor *= alive > 90 ? 10 : b.getSpriteSpeed1(prey) > 0 || b.isSpriteBeingHeldByCursor1(prey) ? 2 : alive > 50 ? 1.5 : 1;
      const weight = part(drawnTo(b, prey), 3) + part(suits(b, Trait.playfulness, 0, 150) + suits(b, Trait.energy, 100, 150), 2);
      return wish(weight * factor, alive > 90 && !b.shl.screenSaver ? Priority.must : toyPriority(q), prey);
    },
  },

  /** From another dog that chews on it, or tugs at it. */
  StealToy: {
    on: [event], only: 'dog', evenUnfit: true, if: (q) => ([Event.noticed, Event.dropIn, Event.stealing] as number[]).includes(q.event),
    wish(q) {
      const { b, sp2 } = q, terms: Terms = { bond: [enemies, friends], ages: 'peers' }, asked = q.event === Event.stealing;
      if (!isPet(sp2) || !sp2.pet.isDogz) return null;
      const toy = getWhatThisSpriteIsHolding(b, sp2), doing = b.activeGoalIdOf(sp2), family = areGrownUpAndChild(b, sp2);
      if (toy === null || !(doing === Goal.ChewOnSprite || (doing === Goal.TugOnSprite && asked))) return null;
      if (!agesFit(terms, family) || (!family && !areOnTerms(b, sp2, terms, true))) return null;
      return wish(asked ? 10000 : suits(b, Trait.naughtiness, 100, 50) * (traitOf(b, Trait.naughtiness) > 50 ? 10 : 1), Priority.urgent, toy, sp2);
    },
  },

  /** On a bottle that the player holds. */
  SuckleSprite: {
    on: [event], notInSaver: true, evenUnfit: true, if: (q) => q.event === Event.offered,
    wish(q) {
      const { b, sp1 } = q, hand = b.cursorSprite;
      if (sp1 === null || !isWithinReach(b, sp1) || attributeOf(sp1, Attr.kind) !== Kind.bottle || !isFineWith(b, sp1) || !q.byHand || !isWillingWith(b, hand)) return null;
      const weight = part(drawnTo(b, hand), 3) + part(drawnTo(b, sp1), 3), refuses = isTooFineFor(b, sp1);
      const isYoung = b.getPetBiorhythm2(Need.age) <= 30, likesMilk = b.getSpriteAttitude(Attr.stuff).hasState(4);
      const isBabyish = traitOf(b, Trait.energy) <= 30 && traitOf(b, Trait.independence) <= 30 && traitOf(b, Trait.playfulness) >= 70;
      if (isYoung || isBabyish || likesMilk) return wish(weight + 500, Priority.urgent, sp1, hand);
      const softness = suits(b, Trait.energy, 0, 25) + suits(b, Trait.independence, 0, 25) + suits(b, Trait.playfulness, 100, 25);
      return refuses ? null : wish(weight + part(softness, 3), Priority.urgent, sp1, hand);
    },
  },

  SunYourself: {
    on: [between, idle],
    wish: (q) => (hasRegion(q, Region.sun) ? wish(suits(q.b, Trait.energy, 0, 100) * (q.occasion === idle ? 3 : 1), Priority.urgent) : null),
  },

  /** Something it does not like. */
  SwitchSprite: {
    on: [between], only: 'dog', notInSaver: true, if: (q) => q.b.shl.place !== 0,
    wish(q) {
      const { b } = q;
      if (traitOf(b, Trait.intelligence) < 95) return null;
      let toys = getAllToys(b);
      if ((toys.length === 0 || q.chance.percent(50)) && isShelfHere(b)) toys = getAllToys(b, false, 'case');
      b.toys = toys.filter((t) => b.doIKnowOfSprite(t));
      const disliked = b.toys.find((t) => b.getSpriteRelationship(t).liking < 40);
      return disliked ? wish(suits(b, Trait.intelligence, 100, 100), Priority.urgent, disliked) : null;
    },
  },

  TossSpriteWithPet: {
    on: [event], only: 'dog',
    wish(q) {
      const { b, sp2 } = q, how = encounter(q);
      if (!isPet(sp2) || b.alreadyInvolvedWith(sp2, q.event, false) || how === null) return null;
      if (q.sp1 !== null && (!isWithinReach(b, q.sp1) || attributeOf(q.sp1, Attr.size) >= 50 || isPet(q.sp1))) return null;
      const toy = q.sp1 ?? find.tossToy(b);
      if (toy === null || !areOnTerms(b, sp2, { bond: [friends, lovers], ages: 'any' }, how === 'begins') || (how === 'begins' && !goesToMeet(q))) return null;
      const fliesWell = q.sp1 !== null && attributeOf(toy, Attr.throwable) > 50 && attributeOf(toy, Attr.bouncy) > 50;
      return wish((part(drawnTo(b, sp2), 3) + suits(b, Trait.acrobatics, 100, 50)) * (fliesWell ? 15 : 10), Priority.urgent, toy, sp2, WHO[how]);
    },
  },

  /** With another dog, or with the player who holds a tug toy out. */
  TugOnSprite: {
    on: [event], only: 'dog',
    wish(q) {
      const { b, sp1, sp2 } = q, liveliness = (spread: number): number => suits(b, Trait.playfulness, 100, spread) + suits(b, Trait.energy, 100, spread);
      let toy: Thing, eagerness: number;
      if (q.event === Event.noticed) {
        if (!isPet(sp2) || !sp2.pet.isDogz || !goesToMeet(q) || b.alreadyInvolvedWith(sp2, q.event, false) || sp1 !== null) return null;
        const terms: Terms = { bond: [friends, lovers], ages: 'peers' }, family = areGrownUpAndChild(b, sp2);
        toy = b.findTugToy();
        if (toy === null || !agesFit(terms, family) || (!family && !areOnTerms(b, sp2, terms, true))) return null;
        eagerness = part(liveliness(100), 2);
      } else {
        if (q.event !== Event.offered || sp1 === null || !isWithinReach(b, sp1) || attributeOf(sp1, Attr.kind) !== Kind.tug || !q.byHand) return null;
        toy = sp1;
        eagerness = 500 + part(liveliness(50), 6);
      }
      if (!isWillingWith(b, toy) || !isWillingWith(b, sp2)) return null;
      return wish(part(drawnTo(b, toy), 3) + part(drawnTo(b, sp2), 3) + eagerness, Priority.urgent, toy, sp2);
    },
  },

  WatchClouds: {
    on: [between, idle],
    wish(q) {
      if (!hasRegion(q, Region.clouds)) return null;
      return wish((part(suits(q.b, Trait.intelligence, 100, 75), 3) + suits(q.b, Trait.energy, 0, 150)) * (q.occasion === idle ? 3 : 1), Priority.urgent);
    },
  },

  /** Something pretty that is about, when it has nothing else to do. */
  WatchObject: {
    on: [event, idle],        // (when idle it only gets as far as feeling fit)
    wish(q) {
      const { b, sp1 } = q;
      if (b.gm.activeGoalToken().goal !== -1 || (q.event !== Event.noticed && q.event !== Event.dropIn)) return null;
      if (sp1 !== null && ((!isWithinReach(b, sp1) && !isRooted(sp1)) || attributeOf(sp1, Attr.pretty) < 50 || isTooBig(sp1))) return null;
      const thing = sp1 ?? pick(q.chance, collect(areaHost(b.pet.run), new AdjMatch(M_ALL, [[Attr.kind, T_EQ, Kind.picture]]), 0, b.pet.run));
      if (thing === null || (sp1 === null && !b.isSpriteAboveHorizon1(thing)) || (isRooted(thing) && hadEnough(q, 180))) return null;
      if (!isWillingWith(b, thing) || q.byOther) return null;
      const beauty = attributeOf(thing, Attr.pretty) + b.getSpriteAttitude(Attr.pretty).center();
      return wish(part(suits(b, Trait.kindness, 100, 75), 3) + beauty + part(drawnTo(b, thing), 3), Priority.normal, thing);
    },
  },
};

/** Something big and soft. The original looks for it among no toys at all, so that a mother never found one (OB-14). */
function bedFor({ b }: Question, given: Thing): Thing {
  if (given !== null) return attributeOf(given, Attr.size) < 75 || attributeOf(given, Attr.soft) < 75 ? null : given;
  return isOn(fixesOf(b.pet.run), 'OB-14') ? find.freeToSleepOn(b, findByAttributes(b, [[Attr.type, T_EQ, Type.toy], [Attr.soft, T_GE, 75], [Attr.size, T_GE, 75]])) : null;
}

/** What a mother does with her baby; `newborn`: only while it is that small. */
function mothering(q: Question, weight: number, newborn: boolean, order = -1): Wish | null {
  const { b } = q;
  const baby = b.babyId === -1 ? null : babyOf(b);
  if (b.babyId === -1 || (newborn && !b.getIsNewbornOf(baby))) return null;
  return wish(weight, Priority.urgent, null, nullIfNone(baby), order);
}

/** From a pet or thing that scares it. */
function fleeFromSomebody(q: Question): Wish | null {
  const { b } = q, whom = q.sp1 ?? q.sp2;
  if (q.event !== Event.scared || belongsToScene(q.sp1) || whom === null) return null;
  isFineWith(b, whom);        // (asked twice, the first answer changes nothing)
  const dislike = drawnTo(b, whom, 0), factor = isFineWith(b, whom) ? 1 : 2;
  return wish((part(dislike, 3) + suits(b, Trait.confidence, 0, 50)) * factor, Priority.urgent, whom);
}

/** From a noise: cats and the timid run, others with less courage perhaps. The rest at most look. */
function fleeFromNoise(q: Question): Wish | null {
  const { b, chance } = q, courage = traitOf(b, Trait.confidence);
  const runs = courage < 25 || !q.isDog || (courage < 50 && chance.percent(b.mapTraitToRange(Trait.confidence, 50, 0)));
  // the further down the screen, the nearer to whatever it is
  const nearness = b.sprite.rect[3] - b.pet.run.playpen[1];
  const looks = (nearness > 300 || chance.percent(30)) && !!b.mayLook;
  b.setDockSpot(...b.getDrawPointOf(q.sp1));
  const where = b.dockSpot, ignore = (): null => { if (looks) b.lookAtSprite1(where); return null; };
  if (!runs) return ignore();
  const startle = (): void => { if (q.isDog) b.mapAndPlayPetSound(24); else b.pushCatLayeredAction(chance.int(2) ? 0x412 : 0x5b1, 1, 0); };
  let weight = 10000;
  if (q.event === Event.sprayed) startle();
  else if (q.event !== Event.sight) return null;
  else if (nearness < 450) return ignore();
  else if (q.isDog) weight = suits(b, Trait.confidence, 0, 50);
  else if (chance.percent(50)) startle();
  return wish(weight, Priority.must, where, null, 1);
}

// ---------------------------------------------------------------- what the faithful version's modules see

const entries = <T>(table: Partial<Record<keyof typeof Goal, T>>): [number, T][] => (Object.entries(table) as [keyof typeof Goal, T][]).map(([name, x]) => [Goal[name], x]);

/** The filters by goal. */
export const GOAL_FILTERS: Record<number, Filter> = Object.fromEntries(
  [...entries(RULES), ...entries(PAIR_GOALS).map(([goal, terms]): [number, Rule] => [goal, pairRule(goal, terms)])].map(([goal, rule]) => [goal, filterOf(goal, rule)]));

export { DataValue, Relationship };
export const EMPTY = EMPTY_SPRITE, MID_DATA_VALUE = 50;
export const isEmpty = (thing: Thing): boolean => thing === null;
export const cDiv = part;
export const attDv100 = (b: Brain, thing: Thing): number => drawnTo(b, thing);
export const adj04or05 = (_b: Brain, thing: Thing): boolean => belongsToScene(thing);
export const getOtherSuitablePet = find.otherPet;

/** What brains answer for the faithful version's modules, unless they have their own answer already. */
const METHODS: Record<string, (this: Brain, ...a: never[]) => unknown> = {
  rand() { return this.rng.rand(); },
  pickFrom2<T>(this: Brain, one: T, other: T) { return (this.rng.rand() >> 2) % 2 ? other : one; },
  matchAttitude(asked: DataValue, trait: number) { return this.genomeBehaviorAttitude(trait).overlap(asked); },
  matchAttitudeSprite(asked: DataValue, thing: Thing) { return new DataValue(thing === null ? 50 : this.spriteAttitudeValue(thing), 0).overlap(asked); },
  amIOkToDoStuff() { return isFit(this); },
  iFeelOkAbout(thing: Thing) { return isFineWith(this, thing); },
  iFeelFinickyAbout(thing: Thing) { return isTooFineFor(this, thing); },
  amIAnAdultToYou(other: Thing) { return amGrownUpTo(this, other); },
  getFavoriteToy() { return find.favoriteToy(this); },
  findSleepToy(toys: Sprite[]) { return find.freeToSleepOn(this, toys); },
  findSmallDesktopToy() { return find.smallToyLyingAbout(this); },
  genericFindToyMatch(match: AdjMatch, favorite: boolean) { return find.findToy(this, match, favorite); },
  gCasePtr() { return theCase(this.pet.run)?.s ?? null; },
  getCursorWiggles() { return this.pet.run.vars.cursorWiggles ?? 0; },
  areaGetHasClimbableWalls() { return !!this.pet.run.user?.climbable; },
  shl30() { return 1; },
  isThisATrainableTreat(thing: Thing) { return isTreat(thing); },
  getAdultAge() { return Age.adult; },
  hasState(value: DataValue, n: number) { return value.hasState(n); },
};

export function installFilters(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) if (!(name in brain.prototype)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
