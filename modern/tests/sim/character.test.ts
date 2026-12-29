import { describe, expect, it } from 'vitest';
import '@port/petbrain.js';
import { BREED_GENOME } from '@port/breedgenome.js';
import * as Theirs from '@port/personality.js';
import { Personality, identityOf, attitudeTowards, installPersonality, newPersonality } from '@/sim/mind/character';
import { AssociationMatrix, JUST_MET, NOBODY } from '@/sim/mind/memory';
import { Allele, DataValue, Genome, Part, Taste, type Genome as Genes } from '@/sim/mind/genes';
import { GoalToken, NULL } from '@/sim/mind/goal-tokens';
import type { Brain } from '@/sim/mind/brain';
import { Attr, Goal, Stuff, Trait } from '@/sim/mind/words';
import { Dice, oneStream, pet, scene, toy } from '../helpers/mind';
import { FOR_RELEASE } from '../helpers/port';

const values = (genes: Genes | { a: Allele[][]; b: Allele[][] }): unknown => [genes.a, genes.b].map((set) => set.map((part) => part.map(({ value, spread, weight, b10, b11, kind }) => [value, spread, weight, b10, b11, kind])));

describe.skipIf(!FOR_RELEASE)('against the faithful version', () => {
  const breeds = [...Object.keys(BREED_GENOME), 'Dogz/Unheard_of'];
  it.each(breeds)('a %s has the same genes and the same character from the same dice', (breed) => {
    for (let seed = 0; seed < 60; seed++) {
      const ours = new Dice(seed), theirs = new Dice(seed), isDog = breed.startsWith('Dogz');
      const a = newPersonality(breed, isDog, scene(ours)), b = Theirs.makePersonality(breed, isDog, null, null, theirs, null, null);
      expect(values(a.genome)).toEqual(values(b.genome));
      for (const what of ['spriteDesc', 'goalDesc'] as const) {
        expect(a[what].map((v) => [v.value, v.spread, v.weight, v.kind])).toEqual(b[what].map((v: DataValue) => [v.value, v.spread, v.weight, v.kind]));
      }
      expect(ours.drawn).toBe(theirs.drawn);
    }
  });

  it('remembers the same', () => {
    for (let seed = 0; seed < 300; seed++) {
      const dice = new Dice(seed), ours = new AssociationMatrix(), theirs = new Theirs.AssociationMatrix();
      for (let i = 0; i < 60; i++) {
        const who = `0|${dice.int(6)}`, goal = 1 + dice.int(5), amount = dice.int(90) - 45;
        const act = dice.int(12);
        for (const m of [ours, theirs]) {
          if (act === 0) m.deleteSpriteKey(who, false);
          else if (act === 1) m.relax();
          else m.reinforce(who, goal, amount, i);
        }
        // (the original's slip can make places that do not exist: OB-223)
        if (ours.spriteKeys.some(([, places]) => places.some((p) => p >= ours.values.length))) break;
        expect([ours.spriteKeys, ours.goalKeys, ours.values, ours.stamps]).toEqual([theirs.spriteKeys, theirs.goalKeys, theirs.values, theirs.stamps]);
        expect([ours.spriteAssociation(who), ours.goalAssociation(who, goal), ours.goalAssociation(null, goal)])
          .toEqual([theirs.spriteAssociation(who), theirs.goalAssociation(who, goal), theirs.goalAssociation(null, goal)]);
      }
    }
  });

  it('likes the same things as much', () => {
    for (let seed = 0; seed < 200; seed++) {
      const dice = new Dice(seed), run = scene(dice), b = pet(run, 'me', 0, 0);
      b.personality = newPersonality('Catz/Siamese', false, run);
      const adj = Object.fromEntries(Array.from({ length: 37 }, (_, i) => [i, dice.int(3) ? dice.int(i < 8 ? 30 : 101) : -1])), thing = toy('Bone', 0, 0, adj);
      const likes = b.personality.spriteDesc.map((v) => new Theirs.DataValue(v.value, v.spread, v.kind, v.weight, v.b10, v.b11));
      const like = new Theirs.Personality(null, likes, []);
      expect(attitudeTowards(b, thing)).toBe(like.similarity(Theirs.spriteDescriptor((i: number) => adj[i])));
    }
  });
});

describe('genes', () => {
  const chance = (seed: number) => oneStream(new Dice(seed)).named();
  it('make a child like one of its parents, or something in between', () => {
    const genome = new Genome(), seen = new Set<number>();
    genome.a[Part.traits][Trait.energy] = Allele.numeric(20, 0, 100, 0);
    genome.b[Part.traits][Trait.energy] = Allele.numeric(80, 0, 100, 0);
    for (let i = 0; i < 400; i++) seen.add(genome.express(chance(i), Part.traits)[Trait.energy]!.value);
    expect([Math.min(...seen), Math.max(...seen), seen.has(50)]).toEqual([20, 80, true]);
  });
  it('give a child the tastes of both', () => {
    const genome = new Genome();
    genome.a[Part.likes][Attr.stuff] = Allele.set(Stuff.catFood);
    genome.b[Part.likes][Attr.stuff] = Allele.set(Stuff.bone, Stuff.milk);
    const likes = genome.express(chance(1), Part.likes)[Attr.stuff]!;
    expect([Stuff.catFood, Stuff.bone, Stuff.milk, Stuff.dogFood].map((s) => likes.hasState(s))).toEqual([true, true, true, false]);
  });
  it('make breeds what they are known for', () => {
    const mean = (breed: string, trait: number) => Array.from({ length: 200 }, (_, i) => newPersonality(breed, breed.startsWith('Dogz'), scene(new Dice(i))).trait(trait)).reduce((a, b) => a + b) / 200;
    expect(mean('Dogz/Bulldog', Trait.energy)).toBeLessThan(25);
    expect(mean('Dogz/Labrador', Trait.energy)).toBeGreaterThan(75);
    expect(mean('Catz/Siamese', Trait.finickiness)).toBeGreaterThan(75);
    expect(mean('Dogz/Mutt', Trait.dogginess)).toBe(100);
    expect(mean('Catz/Persian', Trait.dogginess)).toBeLessThan(25);
  });
  it('have one peculiarity of a kind', () => {
    expect(Allele.set(0).pickState()).toBe(0);
    expect(Allele.set(24).pickState()).toBe(24);
    expect(new Allele().pickState()).toBe(-1);
    const walks = Array.from({ length: 50 }, (_, i) => newPersonality('Catz/Alley_Cat', false, scene(new Dice(i))).spriteDesc[Taste.pleasure]!.pickState());
    expect(walks.every((w) => w >= 8 && w <= 24)).toBe(true);
  });
});

describe('what it learns', () => {
  function learner(fixes = {}) {
    class B {}
    installPersonality(B);
    const run = scene(new Dice(1), [], fixes), plain = pet(run, 'me', 0, 0), b = Object.assign(new B(), plain, { timeNow: () => 7 }) as unknown as Brain & {
      reinforceAssociation(goal: GoalToken, good: boolean, trifle: boolean): void; forgetAboutSprite(thing: unknown): void;
    };
    const dull = new Genome();
    b.personality = new Personality(dull, Array.from({ length: 41 }, () => new DataValue()), Array.from({ length: 22 }, () => new DataValue(50)));
    return { b, run };
  }

  it('praise makes it like a thing, and what it did with it, better; blame worse', () => {
    const { b } = learner(), ball = toy('Bone', 0, 0), rug = toy('Stick', 0, 0), chew = new GoalToken(Goal.ChewOnSprite, 75, ball, null);
    expect([attitudeTowards(b, ball), b.attitudeTowardsGoal(chew), b.doIKnowOfSprite(ball)]).toEqual([50, 50, false]);
    b.reinforceAssociation(chew, true, false);
    expect([attitudeTowards(b, ball), b.attitudeTowardsGoal(chew), b.doIKnowOfSprite(ball)]).toEqual([53, 53, true]);
    b.reinforceAssociation(new GoalToken(Goal.ChewOnSprite, 75, rug, null), false, true);
    expect([attitudeTowards(b, rug), attitudeTowards(b, ball)]).toEqual([49, 53]);
  });

  it('things of a kind are all the same to it, pets are not', () => {
    const { run } = learner();
    expect(identityOf(toy('Bone', 0, 0), run)).toBe(identityOf(toy('Bone', 9, 9), run));
    expect(identityOf(pet(run, 'a', 0, 0).sprite, run)).not.toBe(identityOf(pet(run, 'b', 0, 0).sprite, run));
    expect(identityOf(NULL, run)).toBe(NOBODY);
  });

  it('forgets blame in time, not praise', () => {
    const m = new AssociationMatrix();
    m.reinforce('0|1', 3, -2, 0);
    m.reinforce('0|2', 3, 2, 0);
    for (let i = 0; i < 5; i++) m.relax();
    expect(m.values).toEqual([0, 2]);
  });

  it('OB-223: what it learned with somebody who has gone is added to what it learned with nobody', () => {
    for (const on of [true, false]) {
      const { b } = learner({ 'OB-223': on }), m = b.personality.matrix, gone = toy('Bone', 0, 0), who = identityOf(gone, b.pet.run);
      m.reinforce('0|1', JUST_MET, 40, 0);
      m.reinforce(NOBODY, JUST_MET, 10, 0);
      m.reinforce(who, JUST_MET, 5, 0);
      m.reinforce('0|2', 6, -30, 0);
      b.forgetAboutSprite(gone);
      expect(m.knows(who)).toBe(false);
      expect(m.spriteAssociation(NOBODY)).toBe(on ? 15 : -30);
      expect([m.spriteAssociation('0|1'), m.spriteAssociation('0|2')]).toEqual([40, -30]);
    }
  });
});
