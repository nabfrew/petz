import { describe, expect, it } from 'vitest';
import { bmp, MEADOW, wav, writeScene as madeUp } from '@play/made-up-scenes';
import { addCorner, boxAt, corners, dropped, FIRST_HORIZON, holdAt, HIGH, middles, moveAll, moveBox, moveCorner, newPath, placeFor, WIDE, type Kind, type Points } from '@/sim/files/scene-drawing';
import { clearColour, emptyScene, soundNames, withoutSound, withSound } from '@/sim/files/scene-draft';
import { readScene } from '@/sim/files/scene-file';
import { writeScene } from '@/sim/files/scene-writer';
import { Rng } from '@/core/random';
import { horizonOf } from '@/sim/rooms/outlines';

const BOX = boxAt([100, 100, 200, 160]);

describe('drawing the lines of a playscene', () => {
  it('a box stays one, whichever corner is dragged wherever', () => {
    expect(moveCorner(BOX, 0, [50, 80], 'box')).toEqual(boxAt([50, 80, 200, 160]));
    expect(moveCorner(BOX, 2, [300, 90], 'box')).toEqual(boxAt([100, 100, 300, 102]));
    const rng = new Rng(3);
    for (let i = 0, box: Points = BOX; i < 300; i++) {
      box = moveCorner(box, rng.int(4), [rng.int(1400) - 200, rng.int(1000) - 100], 'box');
      const [[l, t], , [r, b]] = box as any;
      expect(box).toEqual(boxAt([l, t, r, b]));
      expect(l >= 0 && t >= 1 && r < WIDE && b < HIGH && r > l && b > t).toBe(true);
    }
  });
  it('a free shape stays closed; corners are added between others and go when dropped on their neighbour', () => {
    const five = addCorner(BOX, 1, [260, 130]);
    expect(five).toEqual([[100, 100], [200, 100], [260, 130], [200, 160], [100, 160], [100, 100]]);
    const moved = moveCorner(five, 0, [90, 95], 'free');
    expect([moved[0], moved[5]]).toEqual([[90, 95], [90, 95]]);
    expect(dropped(five, 2, 'free')).toEqual(five);
    expect(dropped(moveCorner(five, 2, [203, 104], 'free'), 2, 'free')).toEqual(BOX);
    const three = corners(BOX).slice(0, 3), triangle = [...three, three[0]!];
    expect(dropped(moveCorner(triangle, 1, [100, 100], 'free'), 1, 'free')).toHaveLength(4);
    expect(middles(BOX, 'free')).toEqual([[150, 100], [200, 130], [150, 160], [100, 130]]);
  });
  it('the horizon reaches from side to side and never goes back', () => {
    let line = addCorner(FIRST_HORIZON, 0, [500, 300]);
    line = moveCorner(line, 0, [90, 400], 'line');
    line = moveCorner(line, 1, [2000, 350], 'line');
    expect(line).toEqual([[0, 400], [1023, 350], [1024, 256]]);
    expect(moveAll(line, [70, -9999], 'line')).toEqual([[0, 145], [1023, 95], [1024, 1]]);
    expect(dropped(line, 0, 'line')).toBe(line);
    expect(dropped(line, 1, 'line')).toEqual(line);
    expect(dropped(moveCorner(line, 1, [1020, 260], 'line'), 1, 'line')).toEqual([[0, 400], [1024, 256]]);
    expect(horizonOf(FIRST_HORIZON, WIDE, false).every((h) => h === 256)).toBe(true);
  });
  it('all of a shape goes no further than the picture', () => {
    expect(moveAll(BOX, [9999, 9999], 'box')).toEqual(boxAt([923, 707, 1023, 767]));
    expect(moveAll(BOX, [-9999, -9999], 'free')).toEqual(boxAt([0, 1, 100, 61]));
    // (one of an opened file may reach out of it: it is not pushed about)
    const wide = boxAt([-20, 300, 1100, 400]);
    expect(moveAll(wide, [5, 0], 'free')).toEqual(wide);
  });
  it('takes hold of a corner first, then of the place between two, then of the whole; the chosen one before others', () => {
    const shapes = [BOX, boxAt([150, 120, 400, 400])], hold = (x: number, y: number, chosen = -1, kind: Kind = 'free'): unknown => holdAt(shapes, chosen, [x, y], 10, kind);
    expect(hold(103, 98)).toEqual({ shape: 0, part: 'corner', at: 0 });
    expect(hold(170, 140)).toEqual({ shape: 1, part: 'all' });
    expect(hold(170, 140, 0)).toEqual({ shape: 0, part: 'all' });
    expect(hold(150, 101, 0)).toEqual({ shape: 0, part: 'middle', at: 0 });
    expect(hold(120, 101, 0, 'box')).toEqual({ shape: 0, part: 'all' });
    expect(hold(700, 700, 0)).toBeNull();
    expect(holdAt([FIRST_HORIZON], 0, [300, 262], 10, 'line')).toEqual({ shape: 0, part: 'all' });
    expect(holdAt([FIRST_HORIZON], 0, [300, 300], 10, 'line')).toBeNull();
  });
  it('new ones do not lie on each other', () => {
    const all: Points[] = [];
    for (let i = 0; i < 12; i++) all.push(placeFor([100, 60], 300, all));
    expect(new Set(all.map(String)).size).toBe(12);
    for (const p of all) expect(p.every(([x, y]) => x >= 0 && x < WIDE && y > 0 && y < HIGH)).toBe(true);
  });
});

describe('a playscene that is being made', () => {
  it('a new one can be written and read', () => {
    const plan = { ...emptyScene(-5, 'Ann'), picture: bmp(20, 20, () => 3, 24), background: 'a.bmp' };
    expect(readScene(writeScene(plan))).toEqual(plan);
  });
  it('sounds have names of their own, and go from every list', () => {
    let plan = readScene(madeUp(MEADOW));
    expect(soundNames(plan)).toEqual(['ping.wav', 'step.wav', 'gone.wav']);
    const first = withSound(plan, 'C:\\Sounds\\Ping.mp3', wav(9)), second = withSound(first.plan, 'łąka?.m4a', wav(9));
    expect([first.name, second.name]).toEqual(['Ping (2).wav', 'ka.wav']);
    plan = withoutSound(second.plan, 'ping.wav');
    expect(soundNames(plan)).not.toContain('ping.wav');
    expect([plan.timed, plan.switches.map((q) => q.sounds)]).toEqual([[['gone.wav'], [], [], ['gone.wav']], [['gone.wav'], [], [], []]]);
  });
});

describe('the paths of sprites', () => {
  const path = newPath([]);
  it('begin and end at the very edge when they are put near it', () => {
    expect([path, newPath([path])]).toEqual([[[0, 75], [1024, 75]], [[0, 115], [1024, 115]]]);
    expect(moveCorner(path, 1, [1015, 763], 'path')).toEqual([[0, 75], [1024, 768]]);
    expect(moveCorner(path, 0, [300, -40], 'path')).toEqual([[300, 0], [1024, 75]]);
    expect(moveAll([[10, 10], [500, 700]], [0, 500], 'path')).toEqual([[10, 78], [500, 768]]);
  });
  it('can be bent anywhere, and keep two points', () => {
    const bent = addCorner(path, 0, [300, 200], 'path');
    expect([bent, middles(bent, 'path')]).toEqual([[[0, 75], [300, 200], [1024, 75]], [[150, 138], [662, 138]]]);
    expect(dropped(moveCorner(bent, 0, [295, 205], 'path'), 0, 'path')).toHaveLength(2);
    expect(dropped(moveCorner(bent, 0, [1020, 75], 'path'), 0, 'path')).toHaveLength(3);
    expect(dropped([[5, 5], [6, 6]], 0, 'path')).toHaveLength(2);
  });
  it('a bitmap stays in the scene with its middle', () => { expect([moveBox([10, 10, 50, 30], [5, 5]), moveBox([10, 10, 50, 30], [-900, 9000])]).toEqual([[15, 15, 55, 35], [-20, 758, 20, 778]]); });
  it('white as the transparent colour is not taken for none', () => { expect([clearColour(255, 255, 255), clearColour(254, 255, 255), clearColour(255, 0, 255)]).toEqual([-3, -3, 0xffff00ff | 0]); });
});
