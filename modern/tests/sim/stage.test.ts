// The stage, the scenes' things, portraits and strings against the faithful version's: pixel for pixel, and with our fixes on.
import { beforeAll, describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { addBaby } from '@/sim/draw/portrait';
import { byDepth } from '@/sim/stage/depth';
import { curveDots, drawThread, type Thread } from '@/sim/stage/strings';
import { Stage } from '@/sim/stage/stage';
import { setDirty, setDirtyRect } from '@/sim/stage/dirty';
import { loadThings, defaultState } from '@/sim/stage/scene-file';
import { nodeData } from '@play/node-data';
import { namePortClasses } from '@play/port-names';
import { dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

const W = 1024, H = 768;

describe('a mother with her baby', () => {
  const B = 0xfd, mother = () => ({ w: 8, h: 2, pixels: Uint8Array.from([B, B, B, 1, 2, 3, 4, 5, B, B, B, 1, 2, 3, 4, 5]) }), baby = { w: 1, h: 1, pixels: Uint8Array.from([9]) };
  const rows = (o: { wholeMother: boolean; blankBehind: boolean }): string[] => {
    const m = mother();
    addBaby(m, baby, o);
    return [0, 8].map((at) => [...m.pixels.subarray(at, at + 8)].map((c) => (c === B ? '.' : c)).join(''));
  };
  test('in the original she loses her left edge, and leaves some of the right one behind (OB-210, OB-211)', () => {
    expect(rows({ wholeMother: false, blankBehind: false })).toEqual(['.23453.9', '.23453.5']);
  });
  test('ours keeps all of her, and nothing twice', () => {
    expect(rows({ wholeMother: true, blankBehind: true })).toEqual(['.12345.9', '.12345..']);
  });
});

describe('the Yarn Ball\'s thread', () => {
  const thread: Thread = { rect: [2, 2, 22, 22], pts: [[12, 4], [9, -3], [5, 8]], phase: 0, cap: 400, colours: [1, 2], clip: [-10, -10, 60, 60] };
  const dots = (always: boolean, clip = thread.clip): number => {
    const to = { W: 80, H: 80, img: new Uint8Array(6400) };
    drawThread(to, thread, clip, always);
    return to.img.filter(Boolean).length;
  };
  test('OB-310: it is there too when what is drawn again reaches over the left or upper edge', () => {
    expect(dots(false)).toBe(0);
    expect(dots(true)).toBeGreaterThan(50);
    expect(dots(false, [0, 0, 60, 60])).toBe(dots(true));
  });
  test('the session\'s rules decide', () => {
    const at = (fixes: typeof APP_FIXES): number => {
      const stage = new Stage(new Uint8Array(W * H), [0, 0, W, H], { fixes });
      const s = { id: 'yarn', rect: [...thread.rect], strip: { bounds: () => [0, 0, 20, 20], draw: () => {} }, frame: 0, toyDraw: () => [['thread', thread, 0, 0]] } as never;
      stage.drawSprites([s], defaultState({}));
      setDirtyRect(s, thread.clip);
      stage.port.fill(0); stage.save.fill(0);
      stage.drawSprites([s], defaultState({}));
      return stage.port.filter(Boolean).length;
    };
    expect(at(PORT_RULES)).toBe(0);
    expect(at(APP_FIXES)).toBeGreaterThan(50);
  });
});

describe.skipIf(!haveData)('as the faithful version has it', () => {
  let scene: any, xstage: any;
  beforeAll(async () => { await import('@port/petbrain.js'); scene = await import('@port/scene.js'); xstage = await import('@port/xstage.js'); }, 120_000);

  test('a mother and her baby', async () => {
    const { addBaby: theirs } = await import('@port/headshot.js') as any, r = new Rng(2), upsideDown = (px: Uint8Array, w: number) => Uint8Array.from({ length: px.length }, (_, i) => px[px.length - w * (1 + Math.floor(i / w)) + i % w]!);
    for (let i = 0; i < 200; i++) {
      const picture = (w: number, h: number, left: number) => ({ w, h, pixels: Uint8Array.from({ length: w * h }, (_, k) => (k % w < left || r.int(3) === 0 ? 0xfd : r.int(200))) });
      const mother = picture(12, 7, r.int(13)), baby = picture(8, 5, r.int(4)), bits = upsideDown(mother.pixels, 12);
      theirs(bits, 12, 7, upsideDown(baby.pixels, 8), 8, 5);
      addBaby(mother, baby, { wholeMother: false, blankBehind: false });
      expect(upsideDown(bits, 12)).toEqual(mother.pixels);
    }
  });

  test('strings', () => {
    const r = new Rng(3), at = (): [number, number] => [r.int(W), r.int(H)];
    for (let i = 0; i < 300; i++) {
      const [a, b] = [at(), at()], [high, low] = a[1] > b[1] ? [a, b] : [b, a];
      for (const [p, q] of [[high, low], [low, high]] as const) expect(curveDots(p, q).map(([x, y]) => [x, 1023 - y])).toEqual(scene.curvePoints(p, q, 1024));
    }
    for (let i = 0; i < 60; i++) {
      const x = r.int(W + 100) - 50, y = r.int(H + 100) - 50, thread: Thread = { rect: [x, y, x + 24, y + 24], pts: Array.from({ length: 10 }, () => [r.int(41) - 20, r.int(41) - 20] as const), phase: r.int(2), cap: r.int(300), colours: [5, 9], clip: [x - 60, y - 60, x + 80, y + 80] };
      const [a, b] = [0, 1].map(() => ({ W, H, img: new Uint8Array(W * H) }));
      scene.drawThread(a, thread, thread.clip);
      drawThread(b!, thread, thread.clip, false);
      expect(Buffer.compare(a!.img, b!.img)).toBe(0);
    }
  });

  test('who is in front of whom', () => {
    const r = new Rng(4);
    for (let i = 0; i < 400; i++) {
      const make = (n: number): any => { const x = r.int(300), y = r.int(300); return { id: `${n}`, rect: [x, y, x + 1 + r.int(150), y + 1 + r.int(150)], z: r.int(60) - 30, flag: r.int(4) === 0, zfix: r.int(4) ? null : `${r.int(9)}`, zmode: r.int(5) }; };
      const list = Array.from({ length: 8 }, (_, n) => make(n)), all = r.int(5) === 0, height = (s: any): number => (s.id === '3' ? 40 : 0);
      const theirs = scene.fixZOrder(structuredClone(list), all, height), ours = byDepth(structuredClone(list), all, height);
      expect(ours).toEqual(theirs);
    }
  });

  test.skipIf(!FOR_RELEASE)('what stands in each scene', async () => {
    const d = nodeData(), io = { ...d, manifest: await d.fetchJson('manifest.json') }, told = (things: any[]) => things.map((t) => ({ ...t, strip: t.strip?.name ?? null, shelf: t.shelf && { ...t.shelf, toys: [...t.shelf.toys].map(([k, s]: any) => [k, s.name]) } }));
    let things = 0;
    for (const file of dataFiles(/^scenes\/[^/]+\.json$/)) {
      const file_ = await d.fetchJson(file), dir = `Area/${file.slice(7, -5)}`;
      for (const product of [0, 1, 2]) for (const refill of [false, true]) {
        const state = { ...defaultState(file_, product), refill };
        expect({ ...scene.defaultState(file_, product), refill }).toEqual(state);
        const ours = told(await loadThings(file_, io, dir, state));
        expect(ours).toEqual(told(await scene.buildSprites(file_, io, dir, state)));
        things += ours.length;
      }
    }
    expect(things).toBeGreaterThan(100);
  }, 120_000);

  test.skipIf(!FOR_RELEASE)('what is drawn again, whatever moves, comes, goes and changes', () => {
    const r = new Rng(6), background = Uint8Array.from({ length: W * H }, () => r.int(250));
    const strip = (n: number, w: number, h: number) => {
      const px = Uint8Array.from({ length: w * h }, (_, i) => ((i * 7) % 5 ? 20 + n : 0xfd));
      return { name: `${n}`, bounds: () => [0, 0, w, h], pixels: () => ({ w, h, px }), draw(to: any, _i: number, l: number, t: number) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x] !== 0xfd && t + y >= 0 && t + y < to.H && l + x >= 0 && l + x < to.W) to.img[(t + y) * to.W + l + x] = px[y * w + x]; } };
    };
    namePortClasses(xstage);
    const pen = [0, 0, W, H], stages: any[] = [new xstage.XStage(background, pen), new Stage(background, pen as never)], tools = [xstage, { setDirty, setDirtyRect }];
    const state = defaultState({});
    const kinds = [
      (s: any) => s,
      (s: any) => Object.assign(s, { stacked: true }),
      (s: any) => Object.assign(s, { xsErase: false }),
      (s: any) => Object.assign(s, { toyDraw: () => [[s.strip, 0, s.rect[0] + 5, s.rect[1] - 5], [s.strip, 0, s.rect[0], s.rect[1], true], ['curve', [s.rect[0] + 40, s.rect[1] + 50], [s.rect[0], s.rect[1]], 7]] }),
      (s: any) => Object.assign(s, { xsAlways: true, petDraw: (to: any) => s.strip.draw(to, 0, s.rect[0], s.rect[1]) }),
      (s: any) => Object.assign(s, { ownDirty: () => '', caseDraw: () => [['frame', s.strip, 0, [s.rect[0], s.rect[1]]], ['frame', s.strip, 0, [s.rect[0] + 9, s.rect[1] + 9]], ['clipframe', s.strip, 0, s.rect, [s.rect[0] + 3, s.rect[1] + 3, s.rect[0] + 20, s.rect[1] + 20]], ['fill', [s.rect[0] + 1, s.rect[1] + 1, s.rect[0] + 9, s.rect[1] + 4], 99]] }),
    ];
    let made = 0;
    const pairs: any[][] = [], add = (): void => {
      const w = 20 + r.int(120), h = 20 + r.int(120), x = r.int(W + 100) - 100, y = r.int(H + 100) - 100, kind = kinds[made % kinds.length]!, st = strip(made, w, h), id = `s${made++}`;
      pairs.push([0, 1].map(() => kind({ id, strip: st, frame: 0, rect: [x, y, x + w, y + h], z: 0, vars: {} })));
    };
    for (let i = 0; i < 12; i++) add();
    for (let frame = 0; frame < 150; frame++) {
      if (r.int(6) === 0) add();
      if (r.int(6) === 0) { const [gone] = pairs.splice(r.int(pairs.length), 1); if (r.int(2)) stages.forEach((s, i) => s.fixStage(gone![i])); }
      if (r.int(40) === 0) for (const s of stages) s.fillStage(2);
      if (r.int(40) === 0) for (const s of stages) s.redoAll = true;
      if (r.int(50) === 0) for (const s of stages) s.noBackground = !s.noBackground;
      for (const pair of pairs) {
        const what = r.int(5), dx = r.int(31) - 15, dy = r.int(31) - 15, all = r.int(2) === 0;
        for (const [i, s] of pair.entries()) {
          if (what === 0) s.rect = [s.rect[0] + dx, s.rect[1] + dy, s.rect[2] + dx, s.rect[3] + dy];
          if (what === 1) tools[i].setDirty(s, all);
          if (what === 2) tools[i].setDirtyRect(s, [s.rect[0] + dx, s.rect[1] + dy, s.rect[0] + dx + 30, s.rect[1] + dy + 30], all);
        }
      }
      stages.forEach((s, i) => s.drawSprites(pairs.map((p) => p[i]), state, frame));
      for (const picture of ['save', 'port', 'screen'] as const) if (Buffer.compare(stages[0][picture], stages[1]![picture])) throw new Error(`frame ${frame}: ${picture}`);
    }
    expect(stages[1]!.undirtied).toEqual(stages[0].undirtied);
  }, 60_000);
});
