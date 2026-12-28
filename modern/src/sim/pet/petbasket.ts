// For petbrain.ts, which puts the mind together: pets in the basket (petbasket.js).
import * as basket from '../mind/basket';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Sprite } from '../mind/sprites';

const METHODS = {
  getInitialBasketPeekType(it: Sprite) { return basket.howInBasket(this, it); },
  hostAlpo() { return basket.whatHolds(this); },
  hostIsArea() { return basket.whatHolds(this) === null; },
} satisfies Record<string, unknown> & ThisType<basket.BasketPet>;

export function installPetBasket(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, basket);
}
