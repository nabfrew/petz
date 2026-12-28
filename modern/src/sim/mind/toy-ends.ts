// Which end of a toy a pet takes.
import type { BodyToy } from '../toys/body-toy';
import type { ToyRun, ToySprite } from '../toys/types';
import type { Brain } from './brain';
import { isSprite, type Thing } from './sprites';

/** The end of the thing to take it by, for toys drawn in balls. `another`: the end that somebody else has. */
export function findGrip(b: Brain, thing: Thing, byAnEnd: number, another: number): boolean {
  const run = b.pet.run as unknown as ToyRun, code = isSprite(thing) ? run.beh[thing.id] ?? null : null;
  if (code === null) return false;
  const grip = (code as Partial<Pick<BodyToy, 'getFreeBallToAttachTo'>>).getFreeBallToAttachTo?.(run, thing as ToySprite, byAnEnd, another);
  if (grip) [b.gripBall, b.gripEnd] = grip;
  return true;
}
