import { describe, expect, test } from 'vitest';
import type { Rgb } from '@/sim/draw/colours';
import { nodeData } from '@play/node-data';
import { drawBody } from '@/sim/draw/body';
import { StagePicture, type Patch } from '@/sim/draw/picture';
import { DrawingMemory, type BodyScene } from '@/sim/draw/scene';
import { drawSharp, type SharpBody, type SharpLayer } from '@/sim/draw/sharp';
import { ball, colours, limb, nobody, outlines, scene } from '../helpers/bodies';
import { readyFor } from '../helpers/every-body';
import { haveData } from '../helpers/port';

/** A colour's red is its number. */
const palette = colours.map((c): Rgb => [c, 0, 0]);
const body = (s: BodyScene, more: Partial<SharpBody> = {}): SharpBody => ({ scene: s, memory: new DrawingMemory(), colours, ...more });
/** Colour number and opacity at a place of the stage, in game pixels. */
const at = (l: SharpLayer, scale: number, x: number, y: number): [number, number] => {
  const i = 4 * (Math.floor((y - l.y) * scale) * l.width + Math.floor((x - l.x) * scale));
  return [l.rgba[i]!, l.rgba[i + 3]!];
};
const opaque = (l: SharpLayer): number => l.rgba.reduce((sum, v, i) => (i % 4 === 3 ? sum + v / 255 : sum), 0);

describe('a sharp body', () => {
  test('is as large as the game\'s, round, and has soft edges', () => {
    for (const scale of [1, 2, 3]) {
      const l = drawSharp(body(scene({ balls: [ball(50, 40, 11)] })), scale, palette)!;
      expect(opaque(l) / scale ** 2).toBeCloseTo(Math.PI * 10.5 ** 2, 0);
      expect([at(l, scale, 49.5, 39.5), at(l, scale, 39.6, 39.5), at(l, scale, 38.4, 39.5)]).toEqual([[50, 255], [50, 255], [0, 0]]);
      expect(l.rgba.some((v, i) => i % 4 === 3 && v > 60 && v < 200)).toBe(true);
    }
  });

  test('may be anywhere between the pixels, and looks the same there: its raggedness goes with it', () => {
    const s = scene({ balls: [ball(50, 40, 11, { fuzz: 5, type: 3 }), ball(80, 60, 9)], lines: [limb({ fuzz: 3, outline: 0 })] });
    const moved = (by: number): SharpLayer => drawSharp(body(s, { places: s.balls.map(({ x, y, r }) => ({ x: x + by, y: y + by, r })) }), 4, palette)!;
    const cut = (l: SharpLayer, by: number): string => {
      const from = [32 + by - l.x, 25 + by - l.y], rows: string[] = [];
      expect(from[0]! >= 0 && from[1]! >= 0 && from[0]! + 60 <= l.width / 4 && from[1]! + 48 <= l.height / 4).toBe(true);
      for (let y = 0; y < 4 * 48; y++) { const i = 4 * ((from[1]! * 4 + y) * l.width + from[0]! * 4); rows.push(String(l.rgba.subarray(i, i + 4 * 240))); }
      return rows.join();
    };
    const here = cut(moved(0), 0);
    expect(cut(moved(0), 0)).toBe(here);
    expect([cut(moved(0.25), 0.25) === here, cut(moved(7.5), 7.5) === here, cut(moved(0.25), 0) === here]).toEqual([true, true, false]);
  });

  test('has what lies on it in its place: as the game drew it, or sharp too', () => {
    const s = scene({ balls: [ball(50, 40, 11, { z: 5 }), ball(50, 55, 11, { z: -5, color: 90 })] });
    s.stacked = { arr: ['bone', null], one: null, headTotal: 0, draw: () => {} };
    const bone: Patch = { x: 40, y: 38, w: 20, h: 12, pixels: new Int16Array(240).fill(7) }, small = scene({ balls: [ball(50, 40, 4, { color: 120 })] });
    bone.pixels[0] = -1;
    const flat = drawSharp(body(s, { lying: [bone] }), 2, palette)!, sharp = drawSharp(body(s, { lying: [body(small)] }), 2, palette)!;
    expect([at(flat, 2, 45, 42)[0], at(flat, 2, 40.2, 38.2)[0], at(flat, 2, 50, 48)[0]]).toEqual([7, 50, 90]);
    expect([at(sharp, 2, 49.5, 39.5)[0], at(sharp, 2, 44, 39.5)[0]]).toEqual([120, 50]);
  });

  test('is held behind the edge of an opening, but for what is nearer', () => {
    const s = scene({ balls: [ball(50, 40, 11, { z: 5 }), ball(50, 60, 11, { z: -5, color: 90 })] });
    s.clip = { threshold: 0, fn: () => {} };
    const l = drawSharp(body(s, { held: { rect: [30, 20, 70, 80], opening: [45, 20, 70, 80] } }), 2, palette)!;
    expect([at(l, 2, 42, 40), at(l, 2, 48, 40), at(l, 2, 42, 60)]).toEqual([[0, 0], [50, 255], [90, 255]]);
  });

  test('only the part that is wanted; nothing of what is elsewhere', () => {
    const s = scene({ balls: [ball(50, 40, 11)] });
    const l = drawSharp(body(s), 2, palette, [0, 0, 50, 40])!;
    expect([l.x + l.width / 2, l.y + l.height / 2]).toEqual([50, 40]);
    expect(drawSharp(body(s), 2, palette, [200, 0, 300, 40])).toBeNull();
  });
});

test('what lies on a body is also kept by itself when asked for, and the picture stays the same', () => {
  const s = scene({ balls: [ball(50, 40, 11)] }), draw = (record: boolean) => {
    const stage = new StagePicture(100, 80), shown = new Uint8Array(8000), memory = new DrawingMemory();
    stage.outlines = outlines; stage.translate = colours;
    stage.load(shown);
    if (record) memory.record = [];
    s.stacked = { arr: ['bone'], one: null, headTotal: 0, draw: ({ img }) => { img.fill(253, 41 * 100 + 45, 41 * 100 + 49); img[30 * 100 + 60] = 9; } };
    drawBody(s, stage, nobody(), memory);
    stage.store(shown);
    return { shown, record: memory.record };
  };
  const plain = draw(false), kept = draw(true), { patch } = kept.record![0]!;
  expect(kept.shown).toEqual(plain.shown);
  expect([patch!.x, patch!.y, patch!.w, patch!.h, patch!.pixels[15], patch!.pixels[0], patch!.pixels[11 * 16]]).toEqual([45, 30, 16, 12, 9, -1, 253]);
});

/** The numbers in something, without what it refers to. */
const numbers = (thing: object): string => Object.entries(thing).filter(([, v]) => typeof v !== 'object' || (Array.isArray(v) && typeof v[0] === 'number')).join(';');

test.skipIf(!haveData)('a real pet has the game\'s outline, and the game notices nothing', async () => {
  await import('@engine/petbrain.js');
  const { PetDrawer } = await import('@/sim/draw/pet-drawer') as any, d = nodeData(), W = 300, H = 260;
  const [manifest, pal, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => d.fetchJson(f)));
  for (const file of ['Catz/Calico/LNZ/CA.lnz', 'Dogz/Poodle/LNZ/PD.lnz']) {
    const pets = await Promise.all([0, 1].map(() => PetDrawer.create({ ...d, manifest, palette: pal, exeTables }, file, { seed: 3 })));
    let differ = 0, all = 0;
    for (const [n, frame] of [40, 700, 3000, 9000].entries()) {
      const [alone, looked] = await Promise.all(pets.map(async (pd: any, i) => {
        const st = pd.defaultState(frame, { rot: 40 * n, head: [10, 5, 0] }), stage = new StagePicture(W, H), shown = new Uint8Array(W * H).fill(255);
        await readyFor(pd.xb, st);
        stage.load(shown);
        pd.drawInto(stage, st, [90, 80], { lid0: 30, lid1: 30, look_mode: 1, look: [3, 1] }, 6 * n);
        const left = (): string => JSON.stringify([[pd.rng, pd.scene.state, ...pd.scene.balls, ...pd.scene.paint].map(numbers), [...pd.dstate.texrot]]), before = left();
        if (i === 0) return { shown, layer: null };
        const layer = drawSharp({ scene: pd.scene, memory: pd.dstate, colours: pd.translate }, 2, pd.pal)!;
        expect(left()).toBe(before);
        return { shown, layer };
      }));
      expect(Buffer.compare(alone!.shown, looked!.shown)).toBe(0);
      const l = looked!.layer!;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const inGame = looked!.shown[y * W + x] !== 255, here = x >= l.x && y >= l.y && x < l.x + l.width / 2 && y < l.y + l.height / 2;
        const sum = here ? [0, 0.5].flatMap((dy) => [0, 0.5].map((dx) => at(l, 2, x + dx, y + dy)[1])).reduce((a, b) => a + b, 0) / 1020 : 0;
        if (inGame) all++;
        if (inGame !== sum > 0.5) differ++;
      }
    }
    // (edges are ragged in another way, and rounded elsewhere)
    expect(differ / all, file).toBeLessThan(0.08);
  }
}, 60_000);
