// Mouse and finger as the two buttons the game reads once a frame.
import { beforeEach, describe, expect, it } from 'vitest';
import { noFlicks, PointerInput, type PointerPoint } from '@/shell/pointer';

let log: string[], holding: boolean, modal: boolean, buzzes: number, input: PointerInput;
const at = (x: number, y: number, time = 0, id = 1): PointerPoint => ({ id, x, y, px: x, py: y, time });
/** What the game hears in one frame. */
const frame = (now = 0): string[] => { log = []; input.beforeFrame(now); return log; };

beforeEach(() => {
  log = []; holding = modal = false; buzzes = 0;
  input = new PointerInput({
    move: (x, y) => log.push(`move ${x},${y}`),
    press: (x, y, b, d) => log.push(`${d ? 'double ' : ''}press ${b} ${x},${y}`),
    release: (x, y, b) => log.push(`release ${b} ${x},${y}`),
    holding: () => holding, modal: () => modal,
  }, () => { buzzes++; });
});

describe('a quick drag', () => {
  it('is not taken for a flick by the browser: the page has the touch, where it wants it and may have it', () => {
    const on = new EventTarget();
    let wanted = true, passive: unknown;
    noFlicks({ addEventListener: (type: string, f: EventListener, how: AddEventListenerOptions) => { passive = how.passive; on.addEventListener(type, f, how); } } as unknown as HTMLElement, () => wanted);
    const taken = (type: string, cancelable = true): boolean => { const e = new Event(type, { cancelable }); on.dispatchEvent(e); return e.defaultPrevented; };
    // (a passive one could not take it)
    expect(passive).toBe(false);
    expect([taken('touchstart'), taken('touchstart', false), taken('touchmove'), taken('pointerdown')]).toEqual([true, false, false, false]);
    wanted = false;
    expect(taken('touchstart')).toBe(false);
  });
});

describe('the mouse', () => {
  it('a click shorter than a frame is still a press and then a release, a frame each', () => {
    input.down(at(5, 6), 'left', false);
    input.up(at(5, 6), 'left');
    expect(frame()).toEqual(['press left 5,6']);
    expect(frame()).toEqual(['release left 5,6', 'move 5,6']);
    expect(frame()).toEqual(['move 5,6']);
  });

  it('a press counts where it was made', () => {
    input.down(at(5, 6), 'left', false);
    input.move(at(90, 90));
    expect(frame()).toEqual(['press left 5,6']);
    expect(frame()).toEqual(['move 90,90']);
  });

  it('has two buttons that do not disturb each other', () => {
    input.down(at(1, 1), 'left', false);
    input.down(at(1, 1), 'right', false);
    expect(frame()).toEqual(['press left 1,1', 'press right 1,1']);
    input.up(at(2, 2), 'right');
    expect(frame()[0]).toBe('release right 2,2');
    input.up(at(3, 3), 'left');
    expect(frame()[0]).toBe('release left 3,3');
  });

  it('knows a double click: soon, near, and only once per pair', () => {
    const click = (x: number, t: number): string => {
      input.down(at(x, 0, t), 'left', false); input.up(at(x, 0, t + 20), 'left');
      const said = frame()[0]!; frame(); return said;
    };
    expect(click(10, 0)).toBe('press left 10,0');
    expect(click(11, 200)).toBe('double press left 11,0');
    expect(click(11, 400)).toBe('press left 11,0');
    expect(click(40, 500)).toBe('press left 40,0');
    expect(click(40, 1200)).toBe('press left 40,0');
  });

  it('lets go when the window loses it', () => {
    input.down(at(1, 2), 'right', false);
    frame();
    input.cancel();
    expect(frame()[0]).toBe('release right 1,2');
  });
});

describe('while a dialog is up', () => {
  it('a press is not the game\'s, but the button let go meanwhile is let go after', () => {
    input.down(at(1, 1), 'left', false);
    frame();
    modal = true;
    input.up(at(1, 1), 'left');
    input.down(at(9, 9), 'left', false);
    expect(frame()).toEqual(['move 9,9']);
    modal = false;
    expect(frame()[0]).toBe('release left 1,1');
  });
});

describe('a finger', () => {
  it('arrives before it presses', () => {
    input.down(at(5, 5), 'left', true);
    expect(frame()).toEqual(['move 5,5']);
    expect(frame()).toEqual(['press left 5,5']);
  });

  it('held still on something the left button does not take becomes the right button', () => {
    input.down(at(5, 5, 0), 'left', true);
    frame(10); frame(40);
    expect(frame(200)).toEqual(['move 5,5']);
    expect(frame(600)).toEqual(['release left 5,5', 'press right 5,5']);
    expect(buzzes).toBe(1);
    input.up(at(5, 5, 700));
    expect(frame(710)[0]).toBe('release right 5,5');
  });

  it('stays the left button when it has picked something up, or strokes', () => {
    input.down(at(5, 5, 0), 'left', true);
    frame(10); frame(40);
    holding = true;
    expect(frame(600)).toEqual(['move 5,5']);
    input.up(at(5, 5, 700)); frame(710); holding = false;

    input.down(at(5, 5, 2000), 'left', true);
    frame(2010); frame(2040);
    input.move(at(40, 5, 2100));
    expect(frame(2700)).toEqual(['move 40,5']);
    expect(buzzes).toBe(0);
  });

  it('stays the left button in small strokes to and fro', () => {
    input.down(at(5, 5, 0), 'left', true);
    frame(10); frame(40);
    for (let i = 1; i <= 6; i++) input.move(at(i % 2 ? 10 : 5, 5, 50 * i));
    expect(frame(600)).toEqual(['move 5,5']);
    expect(buzzes).toBe(0);
  });

  it('is the right button at once with `grab` on', () => {
    input.grab = true;
    input.down(at(5, 5), 'left', true);
    frame();
    expect(frame()).toEqual(['press right 5,5']);
  });

  it('a second one does nothing', () => {
    input.down(at(5, 5, 0, 1), 'left', true);
    frame(); frame();
    input.down(at(70, 70, 50, 2), 'left', true);
    input.move(at(80, 80, 60, 2));
    input.up(at(80, 80, 70, 2));
    expect(frame(80)).toEqual(['move 5,5']);
  });
});
