// What a pet's mind has for the carrying case and its door; petbrain.ts puts it in.
import * as coming from '../mind/coming-out';
import { spriteId, type Sprite } from '../mind/sprites';
import { METHODS } from '../mind/whereabouts';

export function installCase(brain: { prototype: object }, states: Record<number, unknown>): void {
  for (const [name, value] of Object.entries(METHODS)) if (!(name in brain.prototype)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  Object.assign(states, coming.STATES);
  Object.defineProperty(brain.prototype, 'petId', { get(this: { sprite: Sprite }) { return spriteId(this.sprite); }, configurable: true });
}
