// For petbrain.ts, which puts the mind together: what mothers and babies do (goalinfant.js).
import type { Brain } from '../mind/brain';
import * as carry from '../mind/goals/carry-pet';
import * as fierce from '../mind/goals/fierce-infant';
import * as crawl from '../mind/goals/newborn-crawl';
import * as bed from '../mind/goals/put-to-bed';
import * as suckle from '../mind/goals/suckle';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalInfant(brain: { prototype: object }, to: Registries): void {
  Object.defineProperty(brain.prototype, 'iLoveYouMom', { value(this: Brain, goal: number) { carry.callMother(this, goal); }, writable: true, configurable: true });
  putInRepertoire(to, carry, fierce, crawl, bed, suckle);
}
