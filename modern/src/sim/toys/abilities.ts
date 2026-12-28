// Which toys can be put where, kept, or given away. Nearly all can do everything; these are the exceptions.
import { stateOf } from './state';
import type { ToySprite, ToyVars } from './types';

const BALLOONS_AND_BUTTERFLIES = ['Blue Balloon', 'Green Balloon', 'Red Balloon', 'Blue Butterfly', 'Red Butterfly'];
/** Gone when the player leaves: they are not there again the next time. */
const FLEETING = ['Beetle', 'Mosquito', 'Snowballz', 'Tumbleweedz', ...BALLOONS_AND_BUTTERFLIES];
const NOT_IN_THE_CASE = [...FLEETING, 'Circus Cannon', 'Desert Tortoise', 'Hermit Crab', 'Pirate Flag', 'Sled', 'Treasure Chest'];
/** Too big, too flat or too lively for a basket, and for all else that a toy can be put into. */
const NOT_IN_A_BASKET = [
  ...NOT_IN_THE_CASE, 'Arrowhead', 'Blue Carpet', 'Blue Picture Frame', 'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Picture Frame', 'Burlap Scratching Post',
  'Confetti Ball', 'Flea Circus', 'Flute', 'Fossil', 'Goldfish Bowl', 'Green Carpet', 'Green Picture Frame', 'Longhorn Skull', 'Rattlesnake Tail',
  'Red Picture Frame', 'Red Pillow', 'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Snake Basket', 'Surprise', 'Tall Stool', 'Watering Can', 'White Pillow',
  'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree', 'Yellow Picture Frame'];
const NOT_IN_A_PRESENT = [...NOT_IN_A_BASKET, 'Brown Message Bottle', 'Clear Message Bottle', 'Green Message Bottle'];
const NOT_IN_A_HOLE = [...NOT_IN_A_PRESENT, 'Fish Food', 'Marble Vase'];

const all = [FLEETING, NOT_IN_THE_CASE, NOT_IN_A_BASKET, NOT_IN_A_PRESENT, NOT_IN_A_HOLE].map((names) => new Set(names));
const [fleeting, notInCase, notInBasket, notInPresent, notInHole] = all as [Set<string>, Set<string>, Set<string>, Set<string>, Set<string>];

/** Of a toy just made. index: see `Toy.cls`; clothes lie about as toys do, until somebody wears them. */
export function applyFlags(t: ToySprite, index: number, clothes = false): void {
  const s = stateOf(t), name = t.toy;
  if (clothes) s.baskable = s.caseable = s.holeable = s.saveable = false;
  else if (index) {
    // What comes with a toy stays out of the case, unless its own code has said otherwise.
    (t.vars as ToyVars & { caseable?: boolean }).caseable ??= false;
  } else {
    s.baskable = !notInBasket.has(name);
    s.caseable = !notInCase.has(name);
    s.holeable = !notInHole.has(name);
    s.presentable = !notInPresent.has(name);
    s.saveable = !fleeting.has(name);
  }
}
