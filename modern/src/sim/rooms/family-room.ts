// The Family Room: a fire to light, and a window.
import type { Draws } from '@/sim/context';
import { clickMeant } from '@/sim/toys/hand';
import { Event } from '@/sim/mind/words';
import { setDirtyRect } from '../stage/dirty';
import { registerWatchFire } from './goals';
import { Room, roomDice, type Fixture, type RoomRun, type RoomSession, type Scenery, type SceneryCode } from './room';
import { clickedOn, keep, partRect, recall } from './scenery';
import { roomWindow } from './window';

/** Its sounds: it catches, burns on and on, crackles; it goes out; the knob. */
const CATCHES = 0, BURNS = 1, CRACKLES = 2, GOES_OUT = 5, KNOB = 6;
const NEVER = -1;

class Fire implements SceneryCode {
  private burns: boolean;
  /** Its last pictures have been shown since it went out. */
  private isOut = true;
  /** When it crackles next, and when its steady sound begins. */
  private crackle = 0;
  private steady = 0;
  private readonly dice: Draws;

  constructor(run: RoomRun, p: Fixture) {
    this.dice = roomDice(run, 'fire');
    this.burns = recall(run, p, 'Burn', !!run.st.flags.fireBurning);
    run.st.flags.fireBurning = this.burns;
  }

  getActive(): boolean { return this.burns; }
  saveProp(ob: RoomSession, p: Fixture): void { keep(ob, p, 'Burn', this.burns); }

  /** Again in 15 to 30 half seconds. */
  private crackleLater(run: RoomRun): void { this.crackle = run.tick + this.dice.range(15, 30) * 14; }
  private oneOf3(run: RoomRun, p: Fixture, first: number): void { run.sound(p, this.dice.int(3) + first, 0, 100, 0, 0); }

  update(run: RoomRun, p: Fixture): void {
    if (this.burns) {
      if (this.crackle < run.tick) { this.crackleLater(run); this.oneOf3(run, p, CRACKLES); }
      if (this.steady !== NEVER && this.steady < run.tick) { this.steady = NEVER; run.sound(p, BURNS, 1, 100, 0, 0); }
    }
    if (p.player.empty()) {
      if (this.burns) p.player.pushGroup(this.dice.int(2) ? 'BurnB' : 'BurnC');
      else if (!this.isOut) { this.isOut = true; p.player.pushGroup('DoneA'); }
    }
    run.updateFilmstripAndRect(p);
  }

  click(run: RoomRun, p: Fixture): void {
    if (!clickedOn(run, partRect(p, 'KnobA'))) return;
    clickMeant(run as never);
    this.burns = !this.burns;
    if (this.burns) {
      p.player.pushGroup('BurnA');
      this.oneOf3(run, p, KNOB);
      run.sound(p, CATCHES, 0, 100, 0, 0);
      this.crackleLater(run);
      this.steady = run.tick + 8;
    } else {
      this.isOut = false;
      this.oneOf3(run, p, KNOB);
      run.sound(p, GOES_OUT, 0, 100, 0, 0);
      run.event(p, 'sound_stop', BURNS);
      if (this.dice.percent(50)) this.oneOf3(run, p, CRACKLES);
    }
    run.event(p, 'petEvent', this.burns ? Event.propOn : Event.propOff);
    setDirtyRect(p, partRect(p, 'KnobA'));
    run.st.flags.fireBurning = this.burns;
  }
}

export class FamilyRoom extends Room {
  static override readonly scenery: Record<string, Scenery> = { fire: Fire, window: roomWindow(50, 'Family Room') };
  override ready(): void { registerWatchFire(this.run); }
}
