// For petbrain.ts, which puts the mind together: what mothers and babies do and know of each other.
import type { Brain } from '../mind/brain';
import * as together from '../mind/goals/adult-and-child';
import * as mothering from '../mind/goals/mothering';
import * as nesting from '../mind/goals/nesting';
import * as nursing from '../mind/goals/nursing';
import * as wriggle from '../mind/goals/wriggle';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import { Need } from '../mind/words';
import { AGES, METHODS } from '../family/mother-and-baby';

export { kitsOfPets as storedMixedKits } from '../family/mixed-kits';

export function installBorn(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  Object.defineProperties(brain.prototype, AGES);
  putInRepertoire(to, mothering, wriggle, nursing, nesting, together);
}

/** Makes one pet the baby of another, that old, as if it had been born to her. */
export function makeFamily(mother: Brain & { readonly petId: number }, baby: Brain & { readonly petId: number }, age: number): void {
  mother.petzinfo.female = 1;
  baby.petzinfo.dependent = 1;
  baby.bio[Need.age]!.setVal(age);
  mother.babyId = baby.petId;
  baby.motherId = mother.petId;
}
