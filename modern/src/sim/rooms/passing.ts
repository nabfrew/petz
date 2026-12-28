// Scenery that is out of sight most of the time, comes in, plays a few groups of its pictures and is gone again.
import type { Draws } from '@/sim/context';
import { roomDice, type Fixture, type RoomRun, type SceneryCode } from './room';
import { showFrom } from './scenery';

/** Its two groups. Something that opens and shuts plays the first, waits, and plays the second; else each is as good as the other. */
const GROUPS = ['PropA', 'PropB'] as const;

export class Passing implements SceneryCode {
  /** For how many frames it stays open: from this many on, and up to so many more. Null: it does not open. */
  protected readonly staysOpen: readonly [least: number, more: number] | null = null;
  protected readonly dice: Draws;
  private wait = 0;
  private done = true;

  constructor(run: RoomRun, protected readonly p: Fixture) {
    this.dice = roomDice(run, p.id);
    p.xsErase = false;
  }

  /** In it comes, for so many groups. Not when it is there already. */
  start(run: RoomRun, times: number): void {
    const { p, dice } = this;
    if (run.inArea(p)) return;
    p.flag = true;
    const any = (): string => GROUPS[dice.int(GROUPS.length)]!;
    if (this.staysOpen) {
      dice.int(1);                                         // (which of its ways to open: there is one)
      this.wait = this.staysOpen[0] + dice.int(this.staysOpen[1]);
      p.rect = showFrom(p, GROUPS[0]);
    } else {
      p.rect = showFrom(p, any());
      for (let more = times - 1; more > 0; more--) p.player.pushGroup(any());
    }
    this.done = false;
    p.frame = p.player.cur;
    run.moveToArea(p);
  }

  update(run: RoomRun, p: Fixture): void {
    if (p.player.empty() && !this.done) {
      if (this.staysOpen && this.wait > 0) this.wait--;
      else { this.done = true; if (this.staysOpen) p.player.pushGroup(GROUPS[1]); }
    }
    if (p.player.empty() && this.done) run.moveToCrib(p);
    run.updateFilmstripAndRect(p);
  }
}
