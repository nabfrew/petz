// The ways to the far places: a picture for a second or two, and a sound. Nothing can be done there.
import type { Sounds } from './ambience';
import { Room, type RoomKind } from './room';

/** For how many frames: longer the first time. */
const FIRST_TIME = 56, LATER = 28;

export function wayTo(place: string, [first, count = 1]: Sounds): RoomKind {
  return class Way extends Room {
    private been = false;
    private frames = 0;
    private last = 0;
    private heard = false;

    override enter(): void {
      this.frames = 0;
      this.last = this.been ? LATER : FIRST_TIME;
      this.been = true;
      this.heard = false;
    }
    override frame(): void {
      this.frames++;
      if (this.frames > this.last) this.run.event(null, 'goToArea', place);
      if (this.heard) return;
      this.run.sound(null, first + this.dice('sounds').int(count), false, 100, 0, 0);
      this.heard = true;
    }
  };
}
