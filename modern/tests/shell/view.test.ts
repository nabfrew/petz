// The picture's place in the window, and points between the two.
import { describe, expect, it } from 'vitest';
import { GAME_H, GAME_W, buttonZoom, covered, fitView, enlargement, pinch, placePicture, smoothing, toGame, toPage, wholeSize } from '@/shell/view';

describe('the picture in its box', () => {
  it.each([
    // box, density -> css size, device size, enlarged
    [1024, 768, 1, 1024, 768, 1024, 768, 1],
    [2048, 1536, 1, 2048, 1536, 2048, 1536, 2],
    [1920, 1036, 1, 1381, 1036, 1381, 1036, 2],
    [375, 724, 2, 375, 281, 750, 562, 1],
    [812, 341, 3, 454.67, 341, 1364, 1023, 2],
  ])('%i x %i at density %f', (bw, bh, dpr, cssW, cssH, w, h, enlarge) => {
    const v = fitView(bw, bh, dpr);
    expect(v.w).toBe(w);
    expect(v.h).toBe(h);
    expect(v.cssW).toBeCloseTo(cssW, 1);
    expect(Math.abs(v.cssH - cssH)).toBeLessThanOrEqual(1);
    expect(enlargement(v, GAME_W)).toBe(enlarge);
  });

  it('never leaves the box, never bends the picture, and always fills one side', () => {
    for (const dpr of [1, 1.25, 1.5, 2, 2.625, 3]) {
      for (let bw = 200; bw < 2600; bw += 173) {
        for (let bh = 150; bh < 1500; bh += 131) {
          const v = fitView(bw, bh, dpr);
          expect(v.cssW).toBeLessThanOrEqual(bw + 1e-6);
          expect(v.cssH).toBeLessThanOrEqual(bh + 1e-6);
          expect(Number.isInteger(v.w) && Number.isInteger(v.h)).toBe(true);
          expect(Math.abs(v.w * GAME_H - v.h * GAME_W)).toBeLessThanOrEqual(GAME_W);
          expect(Math.min(bw - v.cssW, bh - v.cssH)).toBeLessThan(1);
          expect(enlargement(v, GAME_W) * GAME_W).toBeGreaterThanOrEqual(v.w);
        }
      }
    }
  });

  it('survives a box of no size', () => {
    expect(fitView(0, 0, 1).w).toBeGreaterThan(0);
  });
});

describe('points', () => {
  const box = { left: 30, top: 44, width: 512, height: 384 };
  it('finds the game pixel under the pointer', () => {
    expect(toGame(30, 44, box)).toEqual([0, 0]);
    expect(toGame(30 + 256, 44 + 192, box)).toEqual([512, 384]);
    expect(toGame(541.9, 427.9, box)).toEqual([1023, 767]);
  });
  it('goes on outside the picture', () => {
    expect(toGame(20, 34, box)).toEqual([-20, -20]);
    expect(toGame(552, 44, box)[0]).toBeGreaterThan(1023);
  });
  it('comes back from the page to where it was', () => {
    for (const [x, y] of [[0, 0], [513, 7], [1000, 700]] as const) {
      const [px, py] = toPage(x, y, box);
      expect(toGame(px + 0.01, py + 0.01, box)).toEqual([x, y]);
    }
  });
});

describe('closer', () => {
  const v = fitView(390, 650, 3), W = 390, H = 650;               // a phone held upright: 390 x 292.5
  it('the whole picture is in the middle', () => {
    const p = placePicture(v, W, H, { zoom: 1, x: 0.1, y: 0.9 });
    expect([p.left, p.width]).toEqual([0, 390]);
    expect(p.top).toBeCloseTo((H - 292.5) / 2, 0);
    expect(p.look).toEqual({ zoom: 1, x: 0.5, y: 0.5 });
  });
  it('the button fills the height, and no edge comes off the box', () => {
    const zoom = buttonZoom(v, H);
    for (const [x, y] of [[0, 0], [0.5, 0.7], [1, 1]] as const) {
      const p = placePicture(v, W, H, { zoom, x, y });
      expect(p.height).toBeCloseTo(H, 5);
      expect(p.left).toBeLessThanOrEqual(0);
      expect(p.left + p.width).toBeGreaterThanOrEqual(W - 1e-6);
    }
    expect(buttonZoom(fitView(812, 341, 3), 341)).toBe(2);
  });
  it('two fingers keep what is under them', () => {
    const p = placePicture(v, W, H, { zoom: 2, x: 0.5, y: 0.5 });
    const under = (b: typeof p, q: readonly [number, number]): [number, number] => [(q[0] - b.left) / b.width, (q[1] - b.top) / b.height];
    const from = [[150, 300], [230, 340]] as const, to = [[140, 290], [250, 345]] as const;      // apart, and a little to the right
    const q = placePicture(v, W, H, pinch(p, W, H, [...from, ...to]));
    expect(q.look.zoom).toBeGreaterThan(2);
    const mid = (a: readonly [readonly [number, number], readonly [number, number]]): [number, number] => [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2];
    const [x0, y0] = under(p, mid(from)), [x1] = under(q, mid(to));
    expect(x1).toBeCloseTo(x0, 6);
    expect(y0).toBeGreaterThan(0);
    expect(placePicture(v, W, H, pinch(q, W, H, [[0, 0], [300, 0], [100, 0], [101, 0]])).look.zoom).toBe(1);
  });
});

describe('bringing the picture to its size', () => {
  it('takes the costly way only when the plain one would leave pixels out', () => {
    const on = (w: number, h: number, dpr: number, width: number): string => { const v = fitView(w, h, dpr); return smoothing(v, width * enlargement(v, width)); };
    for (const [w, h, dpr] of [[1280, 756, 1], [390, 576, 3], [863, 326, 2.625]] as const) for (const width of [1024, 2048]) expect(on(w, h, dpr, width)).toBe('low');
    expect(on(320, 480, 2, 2048)).toBe('high');
    expect(on(400, 300, 1, 1024)).toBe('high');
  });
});

describe('what a phone lays over the page', () => {
  it('leaves dialogs the part above the keyboard, and the whole page when it is only magnified', () => {
    expect(covered(664, { offsetTop: 0, height: 664, scale: 1 })).toEqual({ top: 0, bottom: 0, low: false });
    expect(covered(664, { offsetTop: 0, height: 370, scale: 1 })).toEqual({ top: 0, bottom: 294, low: false });
    // held sideways, and moved up by the browser to show the field
    expect(covered(342, { offsetTop: 60, height: 130, scale: 1 })).toEqual({ top: 60, bottom: 152, low: true });
    expect(covered(664, { offsetTop: 100, height: 332, scale: 2 })).toEqual({ top: 0, bottom: 0, low: false });
    // (some count half pixels, or the browser's own bar)
    expect(covered(664, { offsetTop: -0.4, height: 664.4, scale: 1 })).toEqual({ top: 0, bottom: 0, low: false });
  });
});

describe('a whole screen', () => {
  it('the game gets its shape', () => {
    expect([wholeSize(1920, 1080), wholeSize(1366, 768), wholeSize(1024, 768), wholeSize(390, 844), wholeSize(844, 390)]).toEqual([[1365, 768], [1366, 768], [1024, 768], [600, 1298], [1298, 600]]);
    // (not without end)
    expect(wholeSize(5000, 1000)).toEqual([2048, 768]);
  });
  it('its picture fills it, and a place on it is one in the picture', () => {
    const size = wholeSize(1920, 1080), v = fitView(1920, 1080, 1, size, true);
    expect([v.w, v.h]).toEqual([1920, 1080]);
    const box = { left: 0, top: 0, width: v.cssW, height: v.cssH };
    expect(toGame(1919, 1079, box, size)).toEqual([1364, 767]);
    expect(toPage(1365, 768, box, size)).toEqual([1920, 1080]);
  });
});
