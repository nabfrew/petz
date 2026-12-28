// The hand as the game sees it: the mouse is looked at once in a frame, and what was seen in the last ten is kept.
// There is one for all scenes of a session. (The names of the fields are the faithful version's, whose modules read them.)
import type { Point, Rect } from '../mind/sprites';
import { middle, shifted } from '../toys/geometry';

export type Button = 'left' | 'right';

/** Of the shell's globals: whether the game listens to the mouse, and its copy of what was seen. */
export interface PointerShell {
  /** The game has the focus; how it is shown (5: it is a picture in a dialog). */
  focused?: number | boolean;
  place?: number;
  /** How many dialogs are open; a menu is. */
  dialogsOpen?: number;
  menuOpen?: number;
  [more: string]: unknown;
}

const KEPT = 10, IN_A_DIALOG = 5;

export class Pointer {
  /** Where it is now, between frames; null: never seen. */
  at: Point | null = null;
  /** What happens to the buttons before the next frame. A second press in quick succession is a double click and no press (OB-262). */
  down = false;
  rdown = false;
  ldbl = false;
  rdbl = false;

  /** In this frame: where it is, the left button, and the same in the one before; `mouse`: where it has just been pressed. */
  cursor: Point | null = null;
  button = false;
  buttonPrev = false;
  mouse: Point | null = null;
  /** The last frames, the newest first: the left button, the right one, the place. */
  lhist: number[] = new Array<number>(KEPT).fill(0);
  rhist: number[] = new Array<number>(KEPT).fill(0);
  chist: Point[] = new Array<Point>(KEPT).fill([0, 0]);
  mouseHist: Point[] = this.chist.slice(0, 3);
  /** The hand among the sprites: nothing but a point. */
  cursorRect: Rect = [0, 0, 0, 0];

  /** While a dialog or a menu is open the buttons do nothing. (One let go then stays down: OB-261.) */
  static busy(shl: PointerShell): boolean { return !!(shl.dialogsOpen || shl.menuOpen); }

  /** What it was in the frame before moves back, and what it is now takes its place. */
  look(shl: PointerShell): void {
    const listens = !Pointer.busy(shl) && (!!(shl.focused ?? 1) || shl.place === IN_A_DIALOG);
    this.buttonPrev = this.button;
    this.button = listens && this.down;
    const right = listens && this.rdown, twice = listens && this.ldbl, rightTwice = listens && this.rdbl;
    // (a press that ended before anybody looked is never seen: OB-260)
    this.ldbl = this.rdbl = false;
    this.cursor = this.at;
    this.mouse = this.button && !this.buttonPrev ? this.cursor : null;
    this.lhist = [Number(this.button), Number(this.buttonPrev), ...this.lhist.slice(1, KEPT - 1)];
    this.rhist = [Number(right), ...this.rhist.slice(0, KEPT - 1)];
    this.chist = [this.cursor ? [...this.cursor] : this.chist[0]!, ...this.chist.slice(0, KEPT - 1)];
    this.mouseHist = this.chist.slice(0, 3);
    [shl.leftDown, shl.leftBefore, shl.left2Before, shl.left3Before] = this.lhist;
    [shl.rightDown, shl.rightBefore] = this.rhist;
    shl.leftTwice = Number(twice);
    shl.rightTwice = Number(rightTwice);
    const [[x, y], [x0, y0]] = this.chist as [Point, Point], [cx, cy] = this.point();
    Object.assign(shl, { handX: x, handY: y, handXBefore: x0, handYBefore: y0 });
    this.cursorRect = shifted(this.cursorRect, x - cx, y - cy);
  }

  point(): Point { return middle(this.cursorRect); }
}

/** What a scene shows of the hand as its own. */
export const HAND = ['at', 'down', 'rdown', 'ldbl', 'rdbl', 'cursor', 'button', 'buttonPrev', 'mouse', 'lhist', 'rhist', 'chist', 'mouseHist', 'cursorRect'] as const satisfies readonly (keyof Pointer)[];
export type Hand = Pick<Pointer, (typeof HAND)[number]>;
