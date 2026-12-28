// When the game's frames are due. The game moves in steps of a fixed length (30 ms, or 50 ms
// at the pace of version 4.2), the screen refreshes when it likes; each refresh asks how many steps to run. Time the game could not use (it was paused, the
// window was hidden, the machine stalled) is dropped, never caught up on.

/** Most steps in one go: a short stutter is made up for, a long one is forgotten. */
const MAX_STEPS = 3;

export class FrameClock {
  private last: number | null = null;
  private owed = 0;
  private readonly holds = new Set<string>();

  constructor(private readonly frameMs: number) {}

  /** The steps due at `now` (milliseconds of any steady clock). */
  steps(now: number): number {
    if (this.holds.size) return 0;
    if (this.last === null) { this.last = now; return 0; }
    this.owed += Math.max(0, now - this.last);
    this.last = now;
    const n = Math.floor(this.owed / this.frameMs);
    if (n > MAX_STEPS) { this.owed = 0; return MAX_STEPS; }
    this.owed -= n * this.frameMs;
    return n;
  }

  /**
   * Runs the steps due at `now` -> how many. No further one when they already took as long as a frame lasts: this machine
   * cannot catch up, and would only show fewer pictures.
   */
  run(now: number, step: () => void, time: () => number = () => performance.now()): number {
    const due = this.steps(now), start = time();
    let done = 0;
    while (done < due) {
      step();
      done++;
      if (time() - start >= this.frameMs) break;
    }
    return done;
  }

  /** Stops the frames for a reason until release(reason); several can hold them at once. */
  hold(reason: string): void { this.holds.add(reason); this.last = null; this.owed = 0; }
  release(reason: string): void { this.holds.delete(reason); }
  isHeld(reason?: string): boolean { return reason ? this.holds.has(reason) : this.holds.size > 0; }
}
