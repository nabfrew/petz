// What a pet thinks fit to eat, and what eating does to it. Food itself (bowls, mugs, plants) says how much there is and how to get at it.
import { tdiv } from '../math/petmath';
import { petDraws, type Brain } from './brain';
import { Taste } from './genes';
import { AdjMatch, M_ALL, T_GE, attributeOf, isSprite, type Thing } from './sprites';
import { Attr, Event, Kind, Need, Stuff, Trait, Voice } from './words';

type Run = Brain['pet']['run'];
/** What food can do, as far as it is more than a morsel. */
export interface FoodCode {
  /** What is left in it, and how much makes a mouthful; a bite. */
  getEatenSize?(run: Run, food: Thing): number;
  getFullyEatenSize?(run: Run, food: Thing): number;
  eat?(run: Run, food: Thing): boolean;
  /** Where the mouth has to be, for a pet that faces that way. */
  getEatOffset?(facing: number): [x: number, y: number];
  /** Only bowls: there is medicine in it. */
  getMedicated?(run: Run, food: Thing): boolean;
  setMedicated?(run: Run, food: Thing, on: boolean): void;
  /** Only mugs. */
  doDrink?(run: Run, food: Thing, pet: unknown): void;
  isMoreToDrink?(run: Run, food: Thing): boolean;
}
export const foodCode = (b: Brain, food: Thing): FoodCode | null => (isSprite(food) ? (b.pet.run.beh[food.id] as FoodCode | undefined) ?? null : null);
/** Not even one more mouthful. */
export function isEmpty(b: Brain, food: Thing): boolean {
  const code = foodCode(b, food), { run } = b.pet;
  return (code?.getEatenSize?.(run, food) ?? 0) <= (code?.getFullyEatenSize?.(run, food) ?? 0);
}

const isIn = ([x, y]: readonly number[], [left, top, right, bottom]: readonly number[], in_: number): boolean => left! + in_ <= x! && x! < right! - in_ && top! <= y! && y! < bottom!;

/** Would it eat that? What it likes always, other things when it is hungry enough or coaxed as it likes to be. */
function isFitToEat(b: Brain, food: Thing): boolean {
  if (food === null) return false;
  const stuff = attributeOf(food, Attr.stuff), trait = (t: number): number => b.getTraitValue2(b.sprite, t), likesIt = b.getSpriteAttitude(Attr.stuff).hasState(stuff);
  const isBeneathIt = stuff === Stuff.dogFood && attributeOf(food, Attr.kind) === Kind.bowl && trait(Trait.dogginess) === 0 && (trait(Trait.independence) < 50 || trait(Trait.finickiness) > 0);
  const isToHunt = stuff === Stuff.mouse && (trait(Trait.intelligence) > 90 || trait(Trait.energy) > 80);
  if (!likesIt && (isBeneathIt || isToHunt)) return false;
  if (stuff === Stuff.water || stuff === Stuff.catnip || likesIt || b.getPetBiorhythm2(Need.fullness) <= b.getSpriteAttitude(Taste.notPicky).center()) return true;
  switch (b.getSpriteAttitude(Taste.coaxing).pickState()) {
    case 1: return false;
    case 2: return attributeOf(food, Attr.wet) > 0;
    case 3: {
      const beds = b.areaCollectHosts(new AdjMatch(M_ALL, [[Attr.size, T_GE, 75], [Attr.soft, T_GE, 75]]), 0), at = b.getSpriteLocation1(food);
      return beds.some((bed) => isIn(at, b.getSpriteDrawRect1(bed), 20));
    }
    case 4: return b.getPetBiorhythm2(Need.catnip) > 0;
    default: return true;
  }
}

/** A mouthful. */
function hasEaten(b: Brain, food: Thing): void {
  const love = attributeOf(food, Attr.love), metabolism = (from: number, to: number): number => b.mapTraitToRange(Trait.metabolism, from, to);
  if (b.getIsAtBreedableAge() && love > 0) {
    if (b.getPetBiorhythm2(Need.love) < 50) b.bio[Need.love]!.increment(love);
    b.mapAndPlayPetSound(Voice.fond);
  }
  if (attributeOf(food, Attr.stuff) === Stuff.catnip) {
    b.bio[Need.catnip]!.increment(10);
    b.catnip = food as Brain['catnip'];
    return;
  }
  b.bio[Need.fullness]!.increment(metabolism(3, 6));
  const fattening = attributeOf(food, Attr.nutritious), fat = tdiv(fattening, metabolism(50, 20));
  b.bio[Need.fatness]!.increment(fattening > 0 && fat === 0 && petDraws(b, 'eats').percent(25) ? 1 : fat);
  b.petzinfo.lastFed = b.timeNow();
}

/** The food for each peculiar pleasure (Taste.pleasure) that is a food: it purrs at that. */
const DELICACY: Readonly<Record<number, number>> = { 3: 0, 4: Stuff.dogFood, 5: Stuff.catFood, 6: 3, 7: Stuff.mouse };

export const METHODS = {
  meetFoodFinickinessRequirement(food: Thing) { return isFitToEat(this, food); },
  petJustAteSomething(food: Thing) { hasEaten(this, food); },
  /** It eats something whole. */
  ingestSprite(food: Thing) {
    this.petJustAteSomething(food);
    if (attributeOf(food, Attr.medicine) === 100 || attributeOf(food, Attr.love) === 100) this.pushEvent(Event.sprayed, food, null);
    this.pushEvent(Event.eaten, food, null);
    if (DELICACY[this.getSpriteAttitude(Taste.pleasure).pickState()] === attributeOf(food, Attr.stuff)) this.content = 1;
  },
  getIsAtBreedableAge() { return this.getPetBiorhythm2(Need.age) >= 30; },
  canISnagHang() { return true; },
  eyesMean() { this.eyes('mean'); },
} satisfies Record<string, unknown> & ThisType<Brain>;
