// For petbrain.ts, which puts the mind together: love (goallove.js).
import type { Brain } from '../mind/brain';
import { brainOf } from '../mind/events';
import type { GoalToken } from '../mind/goal-tokens';
import * as flirting from '../mind/goals/flirting';
import * as mating from '../mind/goals/mating';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Thing } from '../mind/sprites';
import { Goal, State } from '../mind/words';
import { Reset } from '../body/script-player';

export const GOAL_MATE = Goal.Mate;

const METHODS = {
  gimmeSpace0() {
    this.resetStack(Reset.AfterAction, 5);
    this.newState(State.gimmeSpace);
  },
  resetStackOf(pet: Thing, how: number, keep: number) { (pet === this.sprite ? this : brainOf(pet))?.resetStack(how, keep); },
  addGoalTo(pet: Thing, goal: GoalToken) { (pet === this.sprite ? this : brainOf(pet))?.gm?.addGoal(goal); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installGoalLove(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, flirting, mating);
}
