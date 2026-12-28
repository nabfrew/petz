// Takes a pet, a mouse or a toy away for good.
import type { Run, Sprite } from '../mind/sprites';

export function removeSprite(run: Run, sprite: Sprite): void {
  if (sprite.pet) { sprite.pet.brain?.setShouldIBeDeleted(); return; }
  const its = run.beh[sprite.id] as { setShouldIBeDeleted?(run: Run, sprite: Sprite): void } | null | undefined;
  its?.setShouldIBeDeleted?.(run, sprite);
}
