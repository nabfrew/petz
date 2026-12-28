// Does this machine keep up with sharp Petz? Whatever it is, only the time counts that its pictures take. It has to be too
// slow for a good while: a stutter, or another program that is busy for a moment, says nothing.

/** So long is a stretch that is judged as one, in milliseconds. */
const STRETCH = 5000;
/** So many slow ones in a row are enough. */
const ENOUGH = 3;

export class SharpWatch {
  private slowStretches = 0;
  private time = 0;
  private frames = 0;
  private slow = 0;
  private work = 0;
  private sharp = 0;

  constructor(private readonly frameMs: number) {}

  /**
   * `frames` of the game were played and shown in one go, which took `work` milliseconds, `sharp` of them for drawing sharp.
   * True: it has been too slow for long enough, and mostly because of that.
   */
  note(frames: number, work: number, sharp: number): boolean {
    const lasts = frames * this.frameMs;
    this.time += Math.max(work, lasts);
    this.frames += frames;
    if (work > lasts) this.slow += frames;
    this.work += work;
    this.sharp += sharp;
    if (this.time < STRETCH) return false;
    const isSlow = this.slow * 2 > this.frames && this.sharp * 2 > this.work, stretches = isSlow ? this.slowStretches + 1 : 0;
    this.reset();
    this.slowStretches = stretches;
    return stretches >= ENOUGH;
  }

  /** What was before does not count: the game stood still, or was busy with something else. */
  reset(): void { this.slowStretches = this.time = this.frames = this.slow = this.work = this.sharp = 0; }
}
