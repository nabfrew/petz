// A grown pet and a child do something together, face to face.
import { petDraws, pick, type Brain } from '../brain';
import type { GoalToken } from '../goal-tokens';
import { attributeOf } from '../sprites';
import { Attr, Goal, Move, Species } from '../words';

/** How near they come to each other. */
const APART = 75;

function together(b: Brain, goal: GoalToken): void {
  const chance = petDraws(b, 'with a child'), { sp2: them } = goal, isCat = (species: number): boolean => species === Species.cat;
  goal.listens = 1;
  let which = chance.range(1, 5);
  // two of these are for dogs only
  if ((which === 3 || which === 4) && them !== null && (isCat(b.getAdjValue(Attr.species)) || isCat(attributeOf(them, Attr.species)))) which = pick(chance, [1, 2, 5])!;
  const [grown, child] = Move.withChild[which - 1]!;
  if (b.amIAnAdultToYou(them)) b.standardFaceToFaceGoalLogic(goal, grown, child, APART);
  else b.standardFaceToFaceGoalLogic(goal, child, grown, APART);
}

export const GOALS = { [Goal.AdultAndChildTogether]: together };
