// For petbrain.ts, which puts the mind together: what two pets do that love each other (goalmore.js).
import * as courting from '../mind/goals/courting';
import * as givePresents from '../mind/goals/give-presents';
import * as sleepTogether from '../mind/goals/sleep-together';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalMore(_brain: { prototype: object }, to: Registries): void {
  putInRepertoire(to, courting, sleepTogether, givePresents);
}
