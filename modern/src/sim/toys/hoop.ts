// Hoops: pets jump through them.
import { isPet } from '@/sim/mind/sprites';
import { toyRunClicksDropped } from './hand';
import { stateOf } from './state';
import { Toy } from './toy';
import type { FilmPlayer, ToyRun, ToySprite } from './types';

export class Hoop extends Toy {
  static override GRAB_CURS = 5;
  static override HOLD_MAGIC = [192, 154];

  /** While it falls over it cannot be taken. */
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    stateOf(t).grabbable = (t.player as (FilmPlayer & { comment: string }) | null)?.comment !== 'DroppedA';
  }

  /** A pet puts it down gently. */
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    toyRunClicksDropped(run, this, t, isPet(stateOf(t).lastHolder) ? 'RestingA' : dropped, resting);
  }
}
