// Mouse, finger and pen as the game's two buttons. The left button strokes a pet and picks up toys;
// the right one picks up a pet, and opens the Paint Can's colours.
//
// The game looks at the buttons once per frame. What happens in between waits its turn here, so a
// click shorter than a frame still counts, and a button let go while a dialog is up is let go when
// the dialog is gone.
//
// A finger has one button: it is the left one, and becomes the right one when it is held still on
// something the left one did not pick up. `grab` makes every touch the right button instead.

export type GameButton = 'left' | 'right';

export interface PointerTarget {
  move(x: number, y: number): void;
  press(x: number, y: number, button: GameButton, double: boolean): void;
  release(x: number, y: number, button: GameButton): void;
  /** Something hangs on the pointer. */
  holding(): boolean;
  /** A dialog or a menu is up: the game takes no buttons. */
  modal(): boolean;
}

export interface PointerPoint { id: number; /** The game's pixels. */ x: number; y: number; /** CSS pixels, for how far a finger strayed. */ px: number; py: number; time: number }

/** A finger is held still: for so long, no further than so from where it came down, no longer way than so (small strokes). */
const HOLD_MS = 450, HOLD_SLOP = 10, HOLD_WAY = 20;
const DOUBLE_MS = 500, DOUBLE_SLOP = 4;

/**
 * Chrome takes the end of a quick drag for a flick, and the next tap, on whatever button it is, only for the end of that.
 * Not when the page takes the touch for itself. (The pointer's events come as before; the click after a tap does not.)
 */
export function noFlicks(on: Pick<HTMLElement, 'addEventListener'>, wanted: () => boolean = () => true): void {
  on.addEventListener('touchstart', (e) => { if (e.cancelable && wanted()) e.preventDefault(); }, { passive: false });
}

type Step = { do: 'move' | 'press' | 'release'; x: number; y: number; button: GameButton; double?: boolean };

export class PointerInput {
  /** Touch picks pets up at once. */
  grab = false;
  private queue: Step[] = [];
  private at: { x: number; y: number } | null = null;
  private readonly held = new Map<GameButton, number>();
  private finger: { id: number; px: number; py: number; since: number; waiting: boolean; way: number; last: [number, number] } | null = null;
  private lastPress: { button: GameButton; px: number; py: number; time: number } | null = null;

  constructor(private readonly game: PointerTarget, private readonly onLongPress: () => void = () => {}) {}

  /** A finger is carrying something about. */
  get carrying(): boolean { return !!this.finger && this.game.holding(); }

  move(p: PointerPoint): void {
    if (this.finger && this.finger.id !== p.id) return;       // (a second finger does nothing)
    this.at = { x: p.x, y: p.y };
    const f = this.finger;
    if (!f) return;
    f.way += Math.hypot(p.px - f.last[0], p.py - f.last[1]);
    f.last = [p.px, p.py];
    if (f.way > HOLD_WAY || Math.hypot(p.px - f.px, p.py - f.py) > HOLD_SLOP) f.waiting = false;
  }

  down(p: PointerPoint, button: GameButton, touch: boolean): void {
    if (this.finger || this.held.has(button)) return;
    this.at = { x: p.x, y: p.y };
    if (touch) {
      if (this.grab) button = 'right';
      this.finger = { id: p.id, px: p.px, py: p.py, since: p.time, waiting: button === 'left', way: 0, last: [p.px, p.py] };
      // The finger was not over anything before: the game first sees the pointer arrive.
      this.queue.push({ do: 'move', x: p.x, y: p.y, button });
    }
    const l = this.lastPress;
    const double = !!l && l.button === button && p.time - l.time <= DOUBLE_MS && Math.hypot(p.px - l.px, p.py - l.py) <= (touch ? 5 : 1) * DOUBLE_SLOP;
    this.lastPress = double ? null : { button, px: p.px, py: p.py, time: p.time };
    this.press(p.x, p.y, button, p.id, double);
  }

  up(p: PointerPoint, button?: GameButton): void {
    if (this.finger && this.finger.id !== p.id) return;
    this.finger = null;
    this.at = { x: p.x, y: p.y };
    for (const [b, id] of [...this.held]) if (id === p.id && (!button || b === button)) this.release(p.x, p.y, b);
  }

  /** Lets go of everything: the window lost the pointer. */
  cancel(): void {
    this.finger = null;
    const { x, y } = this.at ?? { x: 0, y: 0 };
    for (const b of [...this.held.keys()]) this.release(x, y, b);
  }

  /** It was somewhere else, in another picture: nothing of it counts any more. */
  forget(): void { this.finger = null; this.at = null; this.held.clear(); this.queue.length = 0; this.lastPress = null; }

  /** Before each frame of the game: at most one change of each button, and the pointer's place. */
  beforeFrame(now: number): void {
    const f = this.finger;
    if (f?.waiting && now - f.since >= HOLD_MS && !this.queue.length) {
      f.waiting = false;
      if (!this.game.modal() && !this.game.holding()) {
        const { x, y } = this.at!;
        this.release(x, y, 'left');
        this.press(x, y, 'right', f.id, false);
        this.onLongPress();
      }
    }
    if (this.game.modal()) {
      if (this.at) this.game.move(this.at.x, this.at.y);
      // A press made in a dialog's last moment is not for the game.
      this.queue = this.queue.filter((s) => s.do === 'release');
      return;
    }
    const changed = new Set<GameButton>();
    let pressed = false;
    while (this.queue.length) {
      const s = this.queue[0]!;
      if (s.do !== 'move' && changed.has(s.button)) return;
      this.queue.shift();
      if (s.do === 'move') { this.game.move(s.x, s.y); return; }
      changed.add(s.button);
      if (s.do === 'press') { pressed = true; this.game.press(s.x, s.y, s.button, !!s.double); }
      else this.game.release(s.x, s.y, s.button);
    }
    // (a press counts where it was made, not where the pointer has got to since)
    if (this.at && !pressed) this.game.move(this.at.x, this.at.y);
  }

  private press(x: number, y: number, button: GameButton, id: number, double: boolean): void {
    this.held.set(button, id);
    this.queue.push({ do: 'press', x, y, button, double });
  }
  private release(x: number, y: number, button: GameButton): void {
    this.held.delete(button);
    this.queue.push({ do: 'release', x, y, button });
  }
}
