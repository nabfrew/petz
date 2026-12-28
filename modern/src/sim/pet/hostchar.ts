// For petbrain.ts, which puts the mind together: the pets that visit the far places (hostchar.js).
import type { Brain } from '../mind/brain';
import * as passing from '../mind/goals/passing-through';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Sprite } from '../mind/sprites';

const METHODS = {
  amIHostChar() { return !!this.pet.hostChar; },
  getAnyOffEdgePoint(of: Sprite) { return passing.placeOutside(this, of); },
  setDockSpot(x: number, y: number) { this.dockSpot.place(x, y); },
  /** Who was here is not remembered: the original writes something down, but nothing that can be read again. With OB-281 mended rooms/visitor-pet.ts puts something better in its place. */
  areaSetHostCharacterInfo() {},
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installHost(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, passing);
}
