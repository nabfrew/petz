// For petbrain.ts, which puts the mind together: how a pet sleeps, eats and amuses itself (goalsolo.js).
import * as food from '../mind/food';
import * as eat from '../mind/goals/eat';
import * as spots from '../mind/goals/favourite-spots';
import * as hairball from '../mind/goals/hairball';
import * as sleep from '../mind/goals/sleep';
import * as snub from '../mind/goals/snub-sprite';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalSolo(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries({ ...food.METHODS, ...spots.METHODS, ...sleep.METHODS })) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, eat, snub, spots, hairball, sleep);
}
