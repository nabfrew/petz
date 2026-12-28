// A cat and a dog that see each other for the first time (CH-19): each says hello with a movement of its own, looking at
// the other and at the player by turns. The original has the goal and both movements, and never begins it. Then they get
// to know each other as any two pets do (GreetPet).
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Brain } from '../brain';
import { brainOf } from '../events';
import { Bond } from '../feelings';
import { areWeAsleep } from '../goal-manager';
import { Status, type GoalToken } from '../goal-tokens';
import { overWithPlan } from '../plans';
import type { Sprite } from '../sprites';
import { ANY_WAY, Goal, Move, NO_THROW, Plan, Priority, Species } from '../words';

/** Out, on its own feet, awake and old enough. */
const isAbout = (b: Brain): boolean =>
  b.hostIsArea() && !b.behindDoor && !b.getIsDependent() && !b.carriedBy && !b.isSpriteBeingHeldByCursor1(b.sprite) && !areWeAsleep(b);
/** Busy with something that matters. */
const isBusy = (b: Brain): boolean => { const { goal, priority } = b.gm.activeGoalToken(); return !!b.carries || (goal !== -1 && goal !== Goal.Pause && priority >= Priority.urgent); };

/**
 * Whether it says hello to that pet, which it does not know. "For the first time" is what pets remember of each other
 * anyway, also in the files of the original; and once in a game, for it may be a while until they have made friends.
 */
export function greetsNewSpecies(b: Brain, pet: Sprite): boolean {
  const them = brainOf(pet);
  if (!isOn(fixesOf(b.pet.run), 'CH-19') || !them || b.saidHello?.has(them)) return false;
  const kinds = [b.adjSpecies, them.adjSpecies];
  if (!kinds.includes(Species.cat) || !kinds.includes(Species.dog) || b.amIHostChar() || them.amIHostChar()) return false;
  const [isKnown, [bond]] = them.getAffinity(b.sprite);
  if (b.getAffinity(pet)[0] || (isKnown && bond === Bond.enemies) || isBusy(b) || !isAbout(b) || !isAbout(them)) return false;
  (b.saidHello ??= new WeakSet()).add(them);
  return true;
}

/** sp2: the other. (The original forgot to say who: the movement looks at sp2.) */
export function greetNewSpecies(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status !== Status.fresh) { overWithPlan(goal); return; }
  b.detachSprites(NO_THROW, ANY_WAY);
  goal.givesWay = 1;
  Object.assign(goal.pt, { plan: Plan.Metascript, move: Move.greetNewSpecies, busy: 1, makesRoom: 0 });
}

export const GOALS = { [Goal.GreetNewSpecies]: greetNewSpecies };
