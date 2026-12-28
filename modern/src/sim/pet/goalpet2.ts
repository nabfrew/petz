// For petbrain.ts, which puts the mind together: a tug of war, and how pets catch things from each other (goalpet2.js).
import * as tug from '../mind/goals/tug-of-war';
import * as infection from '../mind/infection';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalPet2(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries({ ...tug.METHODS, ...infection.METHODS })) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, tug);
}
