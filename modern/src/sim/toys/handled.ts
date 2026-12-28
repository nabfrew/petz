// What happens to a toy that is handled, whoever does it. Apart from hand.ts, because toys with a body of
// balls (body-toy.ts) are loaded before that can be.
import { setShownDirty, setDirtyRegion } from './holding';
import { Event } from '@/sim/mind/words';
import type { Point } from '@/sim/mind/sprites';
import { shifted } from './geometry';
import { holdPoint } from './hold-point';
import { clipToPlaypen } from './place';
import { Sound } from './sounds';
import { stateOf } from './state';
import { THROWN } from './toy';
import type { ToyCode, ToyRun, ToySprite } from './types';

/** The place it is held by. */
export const heldAt = (run: ToyRun, t: ToySprite): Point => holdPoint(run, t);

/** Moves it so that the place it is held by is there. */
export function setHoldPoint(run: ToyRun, t: ToySprite, x: number, y: number): void {
  t.vars.moved = true;
  stateOf(t).grabRect = [0, 0, 0, 0];
  const [heldX, heldY] = heldAt(run, t);
  t.rect = shifted(t.rect, x - heldX, y - heldY);
  if (t.vars.hostPet) setShownDirty(run, t, true);
  else if (t.vars.host_toy) setDirtyRegion(run, t.vars.host_toy, t, true);
  clipToPlaypen(run, t);
}

type Sounding = Pick<ToyCode, 'foley'>;

/** What pets and ears notice of a toy that is taken, and of one that is let go or thrown. */
export function announceTaken(run: ToyRun, code: Sounding, t: ToySprite): void {
  code.foley(run, t, Sound.pickedUp, -1);
  run.event(t, 'petEventFrom', Event.pickedUp, stateOf(t).holder);
}
export function announceLetGo(run: ToyRun, code: Sounding, t: ToySprite): void {
  const s = stateOf(t), thrown = !(s.speed < THROWN);
  if (!thrown) code.foley(run, t, Sound.putDown, -1);
  run.event(t, 'petEventFrom', thrown ? Event.thrown : Event.letGo, s.lastHolder);
}
