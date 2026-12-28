// What is in what.
import type { Brain } from './brain';
import { hostSpriteOf, isSprite, type Sprite, type Thing } from './sprites';

/** It is in that, or in something in it. */
export function inside(b: Brain, thing: Thing, container: Thing): boolean {
  if (!isSprite(thing) || container === null) return false;
  let host: Sprite | null = hostSpriteOf(b, thing);
  while (host !== null && host !== container) host = hostSpriteOf(b, host);
  return host !== null;
}
