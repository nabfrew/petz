// Reads a line of a description file word by word. The files were written by hand, and the game takes
// them as they come: a number that is missing keeps the value there was, text where a number should be
// counts as 0, and after either nothing more is read from the line.

const isSpace = (c: string): boolean => c === ' ' || (c >= '\t' && c <= '\r');
const WHOLE = /[+-]?\d+/y;
const FRACTION = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

/** The whole number a line begins with, 0 for none. */
export const wholeNumber = (line: string): number => Number(/^\s*([+-]?\d+)/.exec(line)?.[1] ?? 0) | 0;

const within32Bits = (n: number): number => Math.max(-0x80000000, Math.min(0x7fffffff, n)) | 0;

const AT_END = 1, FAILED = 2;

export class LineReader {
  /** How far it is read, and what became of it so far. */
  private pos = 0;
  private state = 0;
  constructor(private readonly s: string) {}

  /** The end was reached (by the last thing read, or by skipping the space after it). */
  eof(): boolean { return (this.state & AT_END) !== 0; }
  failed(): boolean { return (this.state & FAILED) !== 0; }

  /** Skips the space before the next thing. */
  eatwhite(): void {
    while (this.pos < this.s.length && isSpace(this.s[this.pos]!)) this.pos++;
    this.noteEnd();
  }

  /** Is there something more on the line? */
  more(): boolean {
    this.eatwhite();
    return !this.eof();
  }

  private noteEnd(): void { if (this.pos >= this.s.length) this.state |= AT_END; }

  /** Goes to the next thing, if there is one and nothing has gone wrong. */
  private ready(): boolean {
    if (!this.state) this.eatwhite();
    if (this.state) this.state |= FAILED;
    return !this.state;
  }

  private match(what: RegExp): string | null {
    what.lastIndex = this.pos;
    const found = what.exec(this.s)?.[0] ?? null;
    if (found === null) this.state |= FAILED;
    else {
      this.pos += found.length;
      this.noteEnd();
    }
    return found;
  }

  /** `current`: what the value is when the line has no more to say. */
  readInt<T extends number | null>(current: T): number | T { return this.ready() ? within32Bits(Number(this.match(WHOLE) ?? 0)) : current; }
  readDouble(current: number): number { return this.ready() ? Number(this.match(FRACTION) ?? 0) : current; }
  readWord(current: string): string {
    if (!this.ready()) return current;
    const from = this.pos;
    while (this.pos < this.s.length && !isSpace(this.s[this.pos]!)) this.pos++;
    this.noteEnd();
    return this.s.slice(from, this.pos);
  }

  /** Between two things there may be a comma. */
  skipComma(): void {
    if (this.more() && !this.state && this.s[this.pos] === ',') this.pos++;
  }

  /** The next whole number of a list. */
  next<T extends number | null>(current: T): number | T {
    const n = this.readInt(current);
    this.skipComma();
    return n;
  }
}
