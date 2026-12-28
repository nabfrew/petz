// For petbrain.ts, which puts the mind together: how a pet is taught tricks (goaltricks.js).
import * as perform from '../mind/goals/perform-trick';
import * as train from '../mind/goals/train-tricks';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import { METHODS } from '../mind/trick-memory';

export function installGoalTricks(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, train, perform);
}
