// For petbrain.ts, which puts the mind together: what two pets do face to face (goalface.js).
import * as faceToFace from '../mind/goals/face-to-face';
import * as nipAtPet from '../mind/goals/nip-at-pet';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalFace(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(faceToFace.METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, faceToFace, nipAtPet);
}
