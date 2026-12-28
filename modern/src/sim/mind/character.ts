// What a pet is like, and how it feels about the things and pets around it: what it was born with and
// what it has learned since, together.
import { draws, fixesOf, type Draws, type HasSession } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { petIdent } from '../pet/pet-ids';
import { newGenome } from './breeds';
import * as Class from './class-numbers';
import type { Brain } from './brain';
import { Part, type DataValue, type Genome } from './genes';
import { N_EXE_GOALS, regList } from './goal-registry';
import { NULL, type GoalToken, type MaybeNobody } from './goal-tokens';
import { AssociationMatrix, JUST_MET, NOBODY, goalKey } from './memory';
import { F_ALL, Match, areaHost, attributeOf, getHostList, isMouse, isPet, isSprite, type Run, type Sprite, type Thing } from './sprites';
import { Attr, Kind, Trait } from './words';

const MIDDLE = 50;
const percent = (n: number): number => Math.max(0, Math.min(100, n));

/** The attributes that a pet likes or dislikes in things; what follows them are its peculiarities. */
const N_LIKED = 37;

/** How much it likes a thing for what it is, 0..100: how well its attributes suit the pet, those that suit it best counting most. */
function likingFor(likes: readonly DataValue[], thing: Thing): number {
  let sum = 0, weights = 0;
  for (let attr = 0; attr < N_LIKED; attr++) {
    const like = likes[attr]!, has = attributeOf(thing, attr);
    if (like.weight === 0 || like.value === -1 || has === -1) continue;
    const fit = like.kind ? (like.hasState(has) ? 100 : 0) : Math.max(0, 100 - Math.trunc((Math.abs(like.center() - has) * 100) / (like.spread + 1)));
    const weight = Math.trunc((like.weight * fit) / 100);
    sum += weight * fit;
    weights += weight;
  }
  return weights > 0 ? Math.trunc(sum / weights) : MIDDLE;
}

export class Personality {
  /** What it has learned. */
  matrix = new AssociationMatrix();
  /** spriteDesc: what it likes in things, by Attr and Taste. goalDesc: its traits, by Trait. */
  constructor(readonly genome: Genome, readonly spriteDesc: DataValue[], readonly goalDesc: DataValue[]) {}
  /** A trait as the gene-like value it is. */
  getBehavioralAttitude(trait: number): DataValue { return this.goalDesc[trait]!; }
  trait(trait: number): number { return this.goalDesc[trait]!.center(); }
  /** How often, in seconds, it forgets a little of what was bad. */
  relaxInterval(): number { return this.trait(Trait.intelligence) + 10; }
}

/** What a pet with these genes is like. */
export const personalityOf = (genome: Genome, chance: Draws): Personality =>
  new Personality(genome, genome.express(chance, Part.likes), genome.express(chance, Part.traits));

/** That of a new pet of a breed. `stream`: whose session it is made in. */
export function newPersonality(breed: string, isDog: boolean, stream: HasSession, looks: (genome: Genome) => void = () => {}): Personality {
  const chance = draws(stream, 'genes');
  return personalityOf(newGenome(breed, isDog, chance, looks), chance);
}

/**
 * What a sprite is remembered by. Pets each have their own; things of the same class are all the same to
 * a pet. The part before the bar is the pet's, the part after it the class.
 */
export function identityOf(thing: MaybeNobody | undefined, run: Run): string {
  const ofClass = (id: number | string): string => `0|${id}`;
  if (thing === NULL) return NOBODY;
  if (thing === 'cursor') return ofClass(Class.HAND);
  if (typeof thing === 'string') return ofClass(thing);
  if (!isSprite(thing) || !('id' in thing)) return ofClass(Class.NOTHING);          // nobody, or a mere place
  if (thing === run.case?.s) return ofClass(Class.CASE);
  if (isPet(thing)) {
    const made = thing.pet.newpet;
    return made?.li ? petIdent(made.li.guid, made.cls) : `${thing.id}|pet`;
  }
  if (isMouse(thing)) return ofClass(Class.MOUSE);
  const { id } = thing, named = id.startsWith('toy:');
  const ofScene = !named && (id in (run.props ?? {}) || Class.isScenery(id));
  return ofClass(Class.numberOfThing(named ? id.split(':')[1] : thing.toy) ?? Class.numberOfThing(thing.toy) ?? (ofScene ? Class.numberOfScenery(id, run.name ?? null) : id));
}

const classPart = (identity: string): string => identity.split('|')[1]!;
const known = (b: Brain, thing: MaybeNobody | undefined): boolean => b.personality.matrix.knows(identityOf(thing, b.pet.run));

/** How much it likes somebody, 0..100: for what they are (pets are all alike in that), and for what came of being with them. */
export function attitudeTowards(b: Brain, thing: Thing): number {
  if (thing === null) return MIDDLE;
  const { spriteDesc, matrix } = b.personality;
  return percent((isPet(thing) ? MIDDLE : likingFor(spriteDesc, thing)) + matrix.spriteAssociation(identityOf(thing, b.pet.run)));
}

/** All sprites of the game, wherever they are, the oldest first. */
function allSprites(run: Run): Sprite[] {
  const found: Sprite[] = [];
  for (const r of run.session ? [run.session.cribRun, ...run.session.runs()] : [run]) {
    getHostList(areaHost(r), found, new Match(), F_ALL, r);
    found.push(...(r.crib ?? []));
  }
  return found.sort((a, b) => (a.alpoN ?? 0) - (b.alpoN ?? 0));
}

/** The best liked of the things of a type that it knows, but no bowls or baskets for toys. */
function favoriteOf(b: Brain, type: number): Sprite | null {
  const oldest = new Map<string, Sprite>();
  for (const s of allSprites(b.pet.run)) {
    const c = classPart(identityOf(s, b.pet.run));
    if (!oldest.has(c)) oldest.set(c, s);
  }
  let best: Sprite | null = null, most = 0;
  for (const [who] of b.personality.matrix.spriteKeys) {
    const s = oldest.get(classPart(who));
    if (!s || isPet(s) || attributeOf(s, Attr.type) !== type || ([Kind.bowl, 3] as number[]).includes(attributeOf(s, Attr.kind))) continue;
    const liking = attitudeTowards(b, s);
    if (liking > most) { best = s; most = liking; }
  }
  return best;
}

type Methods = Record<string, (...a: never[]) => unknown>;
/** What brains answer about it. */
const METHODS = {
  initPersonality(breed: string | null) {
    const made = this.pet.newpet;
    if (made) made.initPersonality(this, breed);
    else this.personality = newPersonality(breed ?? '', this.adjSpecies === 1, this.pet.run);
  },

  getTraitValue2(pet: unknown, trait: number) {
    const whose = pet === this || pet === this.sprite ? this : isPet(pet) ? pet.pet.brain : null;
    return whose?.personality?.trait(trait) ?? MIDDLE;
  },
  traitCenter(pet: unknown, trait: number) { return this.getTraitValue2(pet as Sprite, trait); },
  getTraitValue(trait: number) { return this.personality.trait(trait); },
  mapTraitToRange(trait: number, from: number, to: number) {
    const v = this.personality.trait(trait);
    return to > from ? Math.trunc((to - from) * (v * 0.01)) + from : Math.trunc((from - to) * (1 - v * 0.01)) + to;
  },
  genomeBehaviorAttitude(trait: number) { return this.personality.goalDesc[trait]; },
  getSpriteAttitude(like: number) { return this.personality.spriteDesc[like]; },
  /** One of its peculiarities. */
  pickSpriteAttitudeState(taste: number) { return this.personality.spriteDesc[taste]!.pickState(); },
  spriteAttitudeState(taste: number) { return this.personality.spriteDesc[taste]!.pickState(); },

  attitudeTowardsSprite(thing: Thing) { return attitudeTowards(this, thing); },
  spriteAttitudeValue(thing: Thing) { return attitudeTowards(this, thing); },
  attitudeTowardsGoal({ goal, sp1 }: GoalToken) {
    return percent(MIDDLE + this.personality.matrix.goalAssociation(sp1 === null ? null : identityOf(sp1, this.pet.run), keyOf(this, goal)));
  },
  getFavoriteSprite(type: number) { return favoriteOf(this, type); },

  doIKnowOfSprite(thing: MaybeNobody) { return thing !== NULL && known(this, thing); },
  matrixReinforce(thing: MaybeNobody, goal: number, amount: number) { this.personality.matrix.reinforce(identityOf(thing, this.pet.run), goal, amount, this.timeNow()); },
  /** Praise or blame for a goal: the clever learn faster, but not from trifles. */
  reinforceAssociation({ goal, sp1, sp2 }: GoalToken, good: unknown, trifle: unknown) {
    const lesson = trifle ? 1 : Math.trunc(this.personality.trait(Trait.intelligence) / 25) + 1;
    for (const thing of [sp1, sp2]) this.matrixReinforce(thing === null || thing === this.sprite ? NULL : thing, keyOf(this, goal), good ? lesson : -lesson);
  },
  /** What every new pet knows: itself, the hand and the case. */
  learnNewPetSprites() {
    const { run } = this.pet;
    for (const thing of [this.sprite, this.cursorSprite, run.case?.s]) if (thing && !known(this, thing)) this.matrixReinforce(thing, JUST_MET, 0);
    if (run.session?.petsKnowToys) this.knowAllToys();
  },
  /** For tests: a pet that has lived with every toy. */
  knowAllToys() {
    const { matrix } = this.personality;
    for (const id of Class.ALL) if (!matrix.knows(`0|${id}`)) matrix.reinforce(`0|${id}`, JUST_MET, 0, this.timeNow());
  },
  forgetAboutSprite(thing: MaybeNobody) {
    if (thing !== NULL) this.personality.matrix.deleteSpriteKey(identityOf(thing, this.pet.run), isOn(fixesOf(this.pet.run), 'OB-223'));
  },

  getSpriteRelationship(thing: Thing) { return this.relationship(thing, false); },
  /** The same without being taken aback by what it does not know. */
  sensorRelationship(thing: Thing) { return this.relationship(thing, true); },
  emotion(emotion: number) { return this.getOverallEmotionValue(emotion); },
  emotionToward(emotion: number, thing: Thing) { return this.emotions.getEmotionValueTowardsSprite(emotion, thing); },
} satisfies Methods & ThisType<Brain & { getTraitValue2(pet: unknown, trait: number): number; matrixReinforce(thing: MaybeNobody, goal: number, amount: number): void; knowAllToys(): void }>;

const keyOf = (b: Brain, goal: number): number => goalKey(goal, regList(b.pet.run, 'dllGoals'), N_EXE_GOALS);

/** They take the place of whatever stands there. */
export function installPersonality(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
