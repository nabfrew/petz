// For petbrain.ts, which puts the mind together: the goals about a toy that another has, or that it does not like (goalcarry.js).
import * as defendToy from '../mind/goals/defend-toy';
import * as switchSprite from '../mind/goals/switch-sprite';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalCarry(_brain: { prototype: object }, to: Registries): void {
  putInRepertoire(to, defendToy, switchSprite);
}
