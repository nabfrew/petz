// What a body, a layer of it or a film strip still has to play: a row of frames and words, read from the front.
import type { Draws } from '../context';
import { WORD, Word, argumentsOf } from './script-words';

/** A layer or a nested action copies this whole when a pet thinks a movement through: plain fields only. */
export class Stack {
  private words: number[] = [];
  /** Where it is read next. */
  cursor = 0;
  /** For a script that was interrupted by another: the pose and the action to go on in. */
  pose = -1;
  action = -1;

  /** The number of words in it, those already read too; making it smaller cuts the end off. */
  get count(): number { return this.words.length; }
  set count(n: number) { this.words.length = n; }

  empty(): boolean { return this.words.length <= this.cursor; }

  clear(): void {
    this.words.length = 0;
    this.cursor = 0;
  }

  append(word: number): void { this.words.push(word); }

  /** Forgets what was read. */
  compress(): void {
    if (this.cursor === 0) return;
    this.words.splice(0, this.cursor);
    this.cursor = 0;
  }

  insertAt(at: number, word: number): void { this.words.splice(at, 0, word); }

  /** The next word or argument. A random one is drawn now. */
  read(draws: Draws): number {
    const word = this.words[this.cursor++]!;
    if (word !== Word.Random) return word;
    const from = this.words[this.cursor++]!, to = this.words[this.cursor++]!, n = to - from + 1;
    // Many ranges in the scripts are the wrong way round: those stop short of their larger end by two.
    return n < 0 ? to + draws.int(-n) : from + draws.int(Math.max(n, 1));
  }

  peek(): number | undefined { return this.words[this.cursor]; }

  /**
   * Looks ahead without reading: `see` gets every frame and word (without arguments) and where the next one
   * starts, until it returns true. Returns where it stopped, or the end.
   */
  look(see: (word: number, next: number) => boolean | void, from = this.cursor): number {
    const { words } = this;
    let at = from;
    while (at < words.length) {
      const word = words[at++]!;
      if (word >= WORD) for (let n = argumentsOf(word); n > 0; n--) at += words[at] === Word.Random ? 3 : 1;
      if (see(word, at)) return at;
    }
    return at;
  }

  /** The frames until the first of these words, or until the end. */
  framesUntil(...stops: number[]): number[] {
    const frames: number[] = [];
    this.look((w) => { if (w < WORD) frames.push(w); return stops.includes(w); });
    return frames;
  }

  /** The next frame, if there is one. */
  nextFrame(): number | undefined {
    let frame: number | undefined;
    this.look((w) => { if (w < WORD) frame = w; return w < WORD; });
    return frame;
  }

  /** Reads on to the end of the block it is in. A block that listens inside of it is not counted as one (OB-44; no script has that). */
  skipBlock(): void {
    let depth = 0;
    this.cursor = this.look((w) => {
      if (w === Word.EndBlock) return depth-- === 0;
      if (w >= Word.BlockLoop && w < Word.BlockListen) depth++;
      return false;
    });
  }

  /** Skips a word with its arguments, which was read already. */
  skipArguments(word: number): void {
    for (let n = argumentsOf(word); n > 0; n--) this.cursor += this.words[this.cursor] === Word.Random ? 3 : 1;
  }

  copy(): Stack { return Object.assign(new Stack(), this, { words: [...this.words] }); }
}
