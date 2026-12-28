// What can hang on a wall: clocks and pictures. Whether it hangs is kept from one game to the next.
import { keepHanging, recallHanging } from './pictures';
import type { Rect } from '@/sim/mind/sprites';
import { ON_THE_WALL, wallMountDropped } from './hand';
import { fixSessionId } from './number';
import { stateOf } from './state';
import { Toy } from './toy';
import type { Oberon, ToyRun, ToySprite } from './types';

export class WallToy extends Toy {
  static override GRAB_CURS = 5;
  /** Keeps the name of the player's own picture too. */
  protected readonly keepsPicture: boolean = false;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).physical = false;
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    fixSessionId(run, t);                                    // (what is kept is kept under its number)
    recallHanging(run.session ?? null, t);
    if (stateOf(t).physical) return;
    t.player!.pushGroup('HangingA');
    t.z = ON_THE_WALL;
    t.flag = true;
  }
  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void { keepHanging(ob, t, this.keepsPicture); }
  freed(ob: Oberon, _run: ToyRun, t: ToySprite): void { keepHanging(ob, t, this.keepsPicture); }

  /** The piece of wall it needs. */
  protected wallFor(t: ToySprite): Rect { return [...t.rect]; }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    wallMountDropped(run, this, t, this.wallFor(t), dropped, resting);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite, _grabbed: string | null, _resting: string | null): void {
    const loose = this.getPhysical(run, t);
    super.remInHostExtra(run, t, loose ? 'GrabbedA' : 'MountedA', loose ? 'RestingA' : 'HangingA');
  }
}
