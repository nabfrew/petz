// What the mouse pointer looks like: a hand that opens, closes, points and strokes. It is always on its way to one of
// eight postures; between them, and for its gestures, there are short films, one picture of which is shown in a frame.

/** Pictures of the hand have numbers from 0 on (cursors.json); below 0 are those every computer has. */
export const ARROW = -100, WAIT = -99;

/** Its films: the posture it comes from, the pictures, and the posture it ends in. Gestures go by their places in here. */
const FILMS: readonly { readonly from: number; readonly pictures: readonly number[]; readonly to: number }[] = [
  [0, 40, 41, 42, 43, 44, 5],
  [5, 60, 61, 62, 0],
  [0, 80, 81, 82, 4],
  [4, 82, 81, 80, 0],
  [0, 200, 201, 202, 203, 204, 6],
  [6, 204, 203, 202, 201, 200, 0],
  [0, 160, 160, 161, 161, 162, 162, 1],
  [1, 180, 181, 182, 0],
  [0, 120, 121, 122, 123, 2],
  [2, 123, 122, 121, 120, 0],
  [2, 140, 141, 142, 143, 144, 145, 146, 145, 144, 143, 142, 141, 140, 2],
  [2, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 228, 227, 226, 225, 224, 223, 222, 221, 220, 2],
  [2, 240, 241, 242, 243, 3],
  [3, 243, 242, 241, 240, 2],
  [3, 260, 261, 262, 263, 262, 261, 260, 3],
  [0, 20, 21, 22, 22, 23, 23, 24, 24, 25, 25, 24, 24, 23, 22, 21, 0],
  [0, 280, 281, 282, 283, 284, 285, 284, 283, 282, 281, 0],
  [4, 82, 300, 301, 302, 303, 302, 301, 300, 301, 302, 303, 302, 301, 300, 82, 4],
  [4, 320, 321, 322, 323, 324, 325, 324, 323, 322, 321, 322, 323, 324, 325, 324, 323, 322, 321, 320, 82, 4],
  [4, 82, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340, 82, 4],
  [4, 82, 360, 361, 362, 363, 364, 363, 362, 361, 360, 361, 362, 363, 364, 363, 362, 361, 360, 4],
  [0, 380, 381, 382, 383, 384, 385, 7],
  [7, 385, 384, 383, 382, 381, 380, 0],
].map((film) => ({ from: film[0]!, pictures: film.slice(1), to: film.at(-1)! }));

type Way = readonly (typeof FILMS)[number][];
/** The first way from one posture to another in exactly so many films. */
function way(from: number, to: number, films: number): Way | null {
  for (const film of FILMS) {
    if (film.from !== from) continue;
    if (films === 1) { if (film.to === to) return [film]; continue; }
    const rest = way(film.to, to, films - 1);
    if (rest) return [film, ...rest];
  }
  return null;
}

/** What says whether the pointer is the game's to change: it has the focus, or is a picture in a dialog. */
interface Shell { readonly focused?: unknown; readonly place?: unknown }
const IN_A_DIALOG = 5;

/** (The names of the methods are the faithful version's.) */
export class CursorShape {
  /** The picture that is shown. */
  shape = 0;
  /** The posture it will be in when all that waits has been shown; null: whatever comes next begins at once. */
  private posture: number | null = 0;
  private waiting: number[] = [];

  constructor(private readonly shell: Shell | null) {}

  private show(picture: number): void {
    if (!this.shell || this.shell.place === IN_A_DIALOG || (this.shell.focused ?? 1)) this.shape = picture;
  }

  /** Everything has been shown. */
  isCursorStackEmpty(): boolean { return this.waiting.length === 0; }
  /** Nothing waits any more, and nobody knows how it stands. */
  forget(): void { this.waiting = []; this.posture = null; }

  /** At once. */
  jumpCutToCursor(posture: number): void {
    this.waiting = [];
    this.posture = posture;
    this.show(posture);
  }
  /** With the films that lead there. */
  pushTransitionToNeutral(posture: number): void {
    if (this.posture === null) { this.jumpCutToCursor(posture); return; }
    if (posture === this.posture) return;
    for (const film of way(this.posture, posture, 1) ?? way(this.posture, posture, 2) ?? way(this.posture, posture, 3) ?? []) this.waiting.push(...film.pictures);
    this.posture = posture;
  }
  /** One of the films, after those that lead to where it begins. */
  pushStoredAction(film: number): void {
    const { from, pictures, to } = FILMS[film]!;
    this.pushTransitionToNeutral(from);
    this.waiting.push(...pictures);
    this.posture = to;
  }

  /** A frame. */
  update(): void {
    const next = this.waiting.shift();
    if (next !== undefined) this.show(next);
  }
}
