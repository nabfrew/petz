// The genes of a pet that is not born but made: those that every cat or dog may have, and then what is
// peculiar to its breed.
import type { Draws } from '@/sim/context';
import { Allele, Genome, Part, Taste } from './genes';
import { Attr, Stuff, Trait } from './words';

/** How much of something: a range to draw from, or a number. */
const NONE = [0, 0], LOW = [0, 20], MIDDLING = [30, 70], HIGH = [80, 100], HALF = [50, 50], FULL = [100, 100], ANY = [0, 100];
type Level = number[];
type Levels<Names> = { [name in keyof Names]?: Level };

class Maker {
  readonly genome = new Genome();
  constructor(readonly chance: Draws, readonly isDog: boolean) {}

  private level(part: number, i: number, [from, to]: Level): void {
    const value = this.chance.range(from!, to!);
    for (const set of [this.genome.a, this.genome.b]) set[part]![i]!.assign(Allele.numeric(value, this.chance.range(0, 50), 100, part === Part.traits ? 0 : 1));
  }
  is(traits: Levels<typeof Trait>): this {
    for (const [name, level] of Object.entries(traits)) this.level(Part.traits, Trait[name as keyof typeof Trait], level);
    return this;
  }
  /** What it likes about things. */
  likes(attrs: Levels<typeof Attr>): this {
    for (const [name, level] of Object.entries(attrs)) this.level(Part.likes, Attr[name as keyof typeof Attr], level);
    return this;
  }
  /** One of its peculiarities, or a set of things it likes. */
  has(like: number, ...things: number[]): this { this.genome.setBoth(Part.likes, like, Allele.set(...things)); return this; }
  /** More that it likes to eat. */
  alsoEats(...stuff: number[]): this {
    const set = Allele.set(...stuff);
    set.value |= this.genome.a[Part.likes][Attr.stuff]!.value;
    this.genome.setBoth(Part.likes, Attr.stuff, set);
    return this;
  }
  /** One that would rather go hungry than eat what it does not like, until its fullness is down to `until`. */
  isPicky(until: number, coaxing: number): this {
    this.genome.setBoth(Part.likes, Taste.notPicky, Allele.numeric(until, 0, 100, 1));
    return this.has(Taste.coaxing, coaxing);
  }
  mayBePicky(percent: number): this {
    const { chance } = this;
    if (!chance.percent(percent)) return this;
    return this.isPicky(chance.percent(50) ? 5 : chance.range(10, 30), chance.percent(90) ? 1 : chance.range(1, 4));
  }
  mayBeDoggy(percent: number): this { return this.is({ dogginess: this.chance.percent(percent) ? FULL : NONE }); }
}

/** What every pet starts from. */
function anyPet(m: Maker): void {
  const { chance, isDog, genome } = m, each = (make: (genes: Genome['a']) => void): void => { make(genome.a); make(genome.b); };
  const oneOf = (...things: number[]): number => things[chance.int(things.length)]!;
  /** Something nearly all are alike in: 9 of 10 are `usual`. */
  const mostly = (like: number, usual: Level, odd: Level): void => {
    const [from, to] = chance.percent(90) ? usual : odd;
    each((genes) => {
      const value = chance.range(from!, to!);
      genes[Part.likes][like]!.assign(Allele.numeric(value, chance.range(0, 25), 100, 1));
    });
  };

  for (const like of [Attr.size, Attr.weight, Attr.roughness, Attr.food, Attr.wet, Attr.fall, Attr.sink]) genome.setBoth(Part.likes, like, Allele.numeric(50, 0, 0, 1));
  m.likes({ treat: FULL, nutritious: FULL });
  m.likes({ clothing: chance.percent(50) ? NONE : FULL, medicine: NONE, love: ANY });
  each((genes) => {
    const spread = chance.range(0, 25);
    genes[Part.likes][Attr.hurtsFeelings]!.assign(Allele.numeric(chance.percent(90) ? 0 : 100, spread, 100, 0));
  });
  mostly(Attr.chewy, isDog ? [50, 100] : [0, 25], isDog ? [0, 25] : [75, 100]);
  mostly(Attr.forHolding, isDog ? [50, 100] : NONE, isDog ? [0, 25] : NONE);
  const catsDo = isDog ? LOW : HIGH;
  m.likes({ soft: FULL, cuddly: catsDo, throwable: FULL, bouncy: FULL, rolls: catsDo, scented: NONE, pretty: MIDDLING, paint: NONE, grooming: catsDo });
  m.likes({ messy: chance.percent(isDog ? 20 : 90) ? NONE : FULL, noisy: FULL, flies: FULL });
  m.likes({ rideable: chance.percent(50) ? HIGH : LOW });
  m.likes({ alive: chance.percent(isDog ? 75 : 95) ? FULL : NONE });
  m.has(Attr.color, chance.percent(95) ? oneOf(4, 5, 2, 3) : oneOf(7, 9, 0, 1, 8, 11));
  // one dog or cat in twenty prefers the other's food
  const eatsLikeADog = isDog ? chance.percent(95) || chance.percent(5) : chance.percent(5);
  m.has(Attr.stuff, eatsLikeADog ? oneOf(Stuff.dogFood, Stuff.dogFood, Stuff.dogFood, Stuff.dogFood, Stuff.bone, Stuff.mouse)
    : oneOf(0, Stuff.catFood, Stuff.catFood, 3, Stuff.mouse, Stuff.milk));
  m.has(Taste.pleasure, !chance.percent(15) ? 0 : chance.percent(50) ? chance.range(1, 7) : chance.range(8, 24));
  const onCatnip = chance.percent(50) ? chance.range(1, 6) : 0;
  m.has(Taste.catnip, isDog && onCatnip === 6 ? 0 : onCatnip);
  m.has(Taste.coaxing, 0);
  each((genes) => genes[Part.likes][Taste.notPicky]!.assign(Allele.numeric(100, chance.range(25, 75), 100, 1)));

  for (let trait = Trait.energy; trait < Trait.kindness; trait++) genome.setBoth(Part.traits, trait, Allele.numeric(50, 0, 100, 0));
  m.is({ kindness: HIGH, nurturing: HIGH, finickiness: isDog ? NONE : LOW, intelligence: MIDDLING, messiness: LOW });
  m.is({ quirkiness: chance.percent(15) ? LOW : NONE, insanity: NONE, constitution: MIDDLING, metabolism: MIDDLING });
  if (isDog) m.is({ dogginess: FULL }); else m.mayBeDoggy(10);
  genome.setBoth(Part.traits, Trait.loveDestiny, Allele.numeric(1, 0, 100, 0));
  m.is({ fertility: FULL, loyalty: NONE, libido: MIDDLING, offspringSex: HALF });
}

/** What the breeds are like: what is not said is as with any cat or dog. */
const BREEDS: Record<string, (m: Maker) => void> = {
  'Catz/Alley_Cat': (m) => m
    .is({ energy: HIGH, playfulness: LOW, independence: HIGH, confidence: HIGH, naughtiness: HIGH, acrobatics: HIGH, patience: LOW, kindness: LOW,
      nurturing: LOW, intelligence: ANY, libido: HIGH, messiness: FULL, quirkiness: HIGH, constitution: LOW, metabolism: HIGH })
    .likes({ clothing: HIGH, love: HIGH, chewy: HIGH, soft: LOW, grooming: LOW, pretty: NONE, messy: HIGH, noisy: LOW })
    .has(Attr.stuff, Stuff.catFood).has(Taste.pleasure, m.chance.range(8, 24)),
  'Catz/B+W_Shorthair': (m) => m
    .is({ energy: HIGH, playfulness: LOW, independence: HIGH, confidence: FULL, naughtiness: LOW, acrobatics: HIGH, patience: LOW, kindness: LOW,
      constitution: HIGH, metabolism: HIGH })
    .likes({ grooming: LOW, pretty: LOW }).alsoEats(Stuff.water, Stuff.cloth),
  'Catz/Bunny': (m) => m
    .is({ energy: LOW, playfulness: LOW, independence: LOW, confidence: LOW, naughtiness: LOW, acrobatics: NONE, patience: HIGH, kindness: HIGH,
      constitution: MIDDLING, metabolism: MIDDLING })
    .likes({ grooming: LOW, pretty: HIGH }),
  'Catz/Calico': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: HIGH, naughtiness: LOW, acrobatics: HIGH, patience: HIGH })
    .mayBeDoggy(25).mayBePicky(10),
  'Catz/Chinchilla_Persian': (m) => m
    .is({ energy: MIDDLING, playfulness: HIGH, independence: LOW, confidence: HIGH, naughtiness: LOW, acrobatics: ANY, patience: MIDDLING, kindness: FULL,
      quirkiness: ANY, insanity: HIGH })
    .likes({ hurtsFeelings: HIGH, pretty: FULL }).alsoEats(Stuff.cloth).mayBePicky(10),
  'Catz/Maine_Coon': (m) => m
    .is({ energy: HIGH, playfulness: LOW, independence: LOW, confidence: HIGH, naughtiness: LOW, acrobatics: HIGH, patience: HIGH, intelligence: FULL,
      constitution: HIGH, metabolism: HIGH, dogginess: HIGH })
    .likes({ chewy: HIGH, messy: HIGH, rideable: HIGH }),
  'Catz/Orange_Shorthair': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: LOW, naughtiness: LOW, acrobatics: LOW, patience: HIGH, constitution: LOW, metabolism: HIGH })
    .likes({ clothing: HIGH, hurtsFeelings: HIGH, rideable: LOW, alive: LOW }).alsoEats(Stuff.milk, Stuff.catnip).mayBePicky(10),
  'Catz/Persian': (m) => m
    .is({ energy: LOW, playfulness: HIGH, independence: LOW, confidence: MIDDLING, naughtiness: ANY, acrobatics: LOW, patience: LOW, metabolism: LOW })
    .likes({ clothing: HIGH, love: HIGH, chewy: HIGH, rolls: LOW, flies: LOW, rideable: LOW }).alsoEats(Stuff.catnip).mayBePicky(20),
  'Catz/Russian_Blue': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: HIGH, naughtiness: ANY, acrobatics: ANY, patience: HIGH }),
  'Catz/Siamese': (m) => m
    .is({ energy: LOW, playfulness: LOW, independence: HIGH, confidence: HIGH, naughtiness: ANY, acrobatics: HIGH, patience: LOW, kindness: LOW,
      nurturing: LOW, finickiness: HIGH, intelligence: HIGH, metabolism: HIGH })
    .likes({ clothing: LOW, love: LOW, scented: HIGH, grooming: HIGH, flies: LOW, rideable: LOW, alive: LOW }).mayBePicky(90),
  'Catz/Tabby': (m) => m
    .is({ energy: HIGH, playfulness: FULL, independence: LOW, confidence: HIGH, naughtiness: ANY, acrobatics: ANY, patience: HIGH, metabolism: HIGH })
    .mayBeDoggy(50),

  'Dogz/Bulldog': (m) => m
    .is({ energy: LOW, playfulness: LOW, independence: HIGH, confidence: FULL, naughtiness: ANY, acrobatics: LOW, patience: HIGH, intelligence: ANY, metabolism: LOW })
    .likes({ pretty: HIGH }).alsoEats(Stuff.bone),
  'Dogz/Chihuahua': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: MIDDLING, naughtiness: HIGH, acrobatics: MIDDLING, patience: LOW, kindness: ANY,
      nurturing: ANY, metabolism: HIGH })
    .likes({ alive: LOW }).alsoEats(Stuff.bone),
  'Dogz/Dachshund': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: MIDDLING, confidence: HIGH, naughtiness: LOW, acrobatics: LOW, patience: LOW }),
  'Dogz/Dalmatian': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: MIDDLING, naughtiness: ANY, acrobatics: ANY, patience: MIDDLING, intelligence: LOW,
      constitution: LOW, metabolism: LOW }),
  'Dogz/Great_Dane': (m) => m
    .is({ energy: LOW, playfulness: HIGH, independence: LOW, confidence: MIDDLING, naughtiness: LOW, acrobatics: LOW, patience: HIGH, intelligence: LOW, metabolism: LOW })
    .likes({ messy: LOW, rideable: LOW }),
  'Dogz/Labrador': (m) => m
    .is({ energy: HIGH, playfulness: HIGH, independence: LOW, confidence: HIGH, naughtiness: LOW, acrobatics: HIGH, patience: HIGH, intelligence: FULL }),
  'Dogz/Mutt': (m) => m
    .is({ energy: HIGH, playfulness: FULL, independence: LOW, confidence: MIDDLING, naughtiness: LOW, acrobatics: HIGH, patience: HIGH, intelligence: HIGH })
    .likes({ clothing: LOW, messy: LOW, pretty: FULL }),
  'Dogz/Pig': (m) => m
    .is({ energy: LOW, playfulness: MIDDLING, independence: ANY, confidence: ANY, naughtiness: MIDDLING, acrobatics: NONE, patience: ANY, intelligence: HIGH,
      constitution: LOW, metabolism: LOW })
    .likes({ food: FULL, treat: FULL }).alsoEats(Stuff.bone, Stuff.plastic, Stuff.rubber, Stuff.wood, Stuff.seeds),
  'Dogz/Poodle': (m) => {
    m.is({ energy: LOW, playfulness: LOW, independence: HIGH, confidence: HIGH, naughtiness: ANY, acrobatics: LOW, patience: LOW, kindness: LOW,
      finickiness: HIGH, intelligence: HIGH });
    const { chance } = m;
    // always picky, but some can be coaxed
    if (chance.percent(70)) m.isPicky(chance.percent(50) ? 5 : chance.range(10, 30), 1);
    else if (chance.percent(50)) m.isPicky(chance.range(5, 15), 3);
    else m.isPicky(chance.range(15, 30), 2);
    m.likes({ chewy: LOW, forHolding: LOW, cuddly: HIGH, scented: HIGH, grooming: HIGH, messy: LOW, flies: LOW, rideable: LOW, alive: LOW })
      .has(Attr.color, 7).has(Attr.stuff, 0);
  },
  'Dogz/Scottie': (m) => m
    .is({ energy: FULL, playfulness: FULL, independence: HIGH, confidence: HIGH, naughtiness: HIGH, acrobatics: MIDDLING, patience: ANY, libido: HIGH, constitution: HIGH }),
  'Dogz/Sheepdog': (m) => m
    .is({ energy: MIDDLING, playfulness: HIGH, independence: LOW, confidence: MIDDLING, naughtiness: ANY, acrobatics: NONE, patience: HIGH, intelligence: NONE, constitution: LOW }),
};

/** The genes of a new pet, all but its looks (`looks` puts those in, at the point where they are drawn). */
export function newGenome(breed: string, isDog: boolean, chance: Draws, looks: (genome: Genome) => void): Genome {
  const m = new Maker(chance, isDog);
  anyPet(m);
  looks(m.genome);
  BREEDS[breed]?.(m);
  return m.genome;
}
