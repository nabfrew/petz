// The picture with sharp pets: it is drawn in parts as the game's is, keeps the game's order, and the game does not notice.
import { beforeAll, describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { nodeData } from '@play/node-data';
import type { RunReport, RunSpec } from '@play/run';
import { setDirty, setDirtyRect } from '@/sim/stage/dirty';
import { defaultState } from '@/sim/stage/scene-file';
import { stagePicture } from '@/sim/stage/size';
import { Stage } from '@/sim/stage/stage';
import { readyFor } from '../helpers/every-body';
import { haveData } from '../helpers/port';

const W = 1024, H = 768, PEN = [0, 0, W, H] as [number, number, number, number], state = defaultState({});
const palette = Array.from({ length: 256 }, (_, c) => [c, (c * 7) % 256, 255 - c] as [number, number, number]);

/** A plain rectangle of one colour. */
const card = (id: string, colour: number, x: number, y: number, w: number, h: number): any => {
  const px = new Uint8Array(w * h).fill(colour);
  return { id, frame: 0, rect: [x, y, x + w, y + h], z: 0, vars: {}, strip: { bounds: () => [0, 0, w, h], pixels: () => ({ w, h, px }),
    draw(to: any, _i: number, l: number, t: number) { for (let r = Math.max(t, 0); r < Math.min(t + h, H); r++) to.img.fill(colour, r * W + Math.max(l, 0), r * W + Math.min(l + w, W)); } } };
};
const colourAt = (stage: Stage, x: number, y: number): number[] => { const { rgba, width } = stage.sharp!, at = 4 * (y * width + x); return [...rgba.subarray(at, at + 4)]; };

test('without a body it is the game\'s picture, enlarged', () => {
  const r = new Rng(1), stage = new Stage(Uint8Array.from({ length: W * H }, () => r.int(250)), PEN), cards = Array.from({ length: 6 }, (_, i) => card(`${i}`, 200 + i, r.int(900), r.int(700), 80, 60));
  Object.assign(cards[0], { stacked: true });
  stage.drawSprites(cards, state);
  stage.showSharp(3, palette);
  stage.sharp!.changed.clear();
  for (let i = 0; i < 20; i++) {
    const c = cards[r.int(6)], dx = r.int(41) - 20;
    c.rect = [c.rect[0] + dx, c.rect[1], c.rect[2] + dx, c.rect[3]];
    setDirtyRect(cards[r.int(6)], [300, 300, 340, 350]);
    stage.drawSprites(cards, state);
  }
  let wrong = 0;
  for (let y = 0; y < H * 3; y += 2) for (let x = 0; x < W * 3; x++) if (colourAt(stage, x, y)[0] !== stage.screen[Math.floor(y / 3) * W + Math.floor(x / 3)]) wrong++;
  expect(wrong).toBe(0);
  expect(stage.sharp!.changed.count).toBeGreaterThan(0);
}, 60_000);

describe.skipIf(!haveData)('with a pet', () => {
  let drawer: any;
  beforeAll(async () => {
    await import('@engine/petbrain.js');
    const { PetDrawer } = await import('@/sim/draw/pet-drawer') as any, d = nodeData();
    const [manifest, pal, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => d.fetchJson(f)));
    drawer = await PetDrawer.create({ ...d, manifest, palette: pal, exeTables }, 'Dogz/Dalmatian/LNZ/DM.lnz', { seed: 3 });
    await readyFor(drawer.xb, drawer.defaultState(700));
  }, 60_000);
  /** `drawer` in a pose, at a place. */
  const pet = (id: string, x: number, y: number): any => {
    const s: any = { id, frame: -1, strip: null, z: 0, vars: {}, xsAlways: true, pet: { drawer, vm: { nbs: drawer.defaultState(700), advanceToNextBallState() {} } } };
    drawer.xb.getCartesian(s.pet.vm.nbs);
    const [l, t, r, b] = s.pet.vm.nbs.bounds;
    s.rect = [x, y, x + r - l, y + b - t];
    s.petDraw = (to: any) => { const p = stagePicture(s); p.load(to.img); drawer.drawInto(p, s.pet.vm.nbs, s.rect); p.store(to.img); };
    return s;
  };
  const move = (s: any, dx: number, dy: number): void => { s.rect = [s.rect[0] + dx, s.rect[1] + dy, s.rect[2] + dx, s.rect[3] + dy]; };

  test('what is in front covers it, what is behind does not, and its edge is mixed with that', () => {
    const p = pet('p', 300, 300), [l, t, r, b] = p.rect, behind = card('b', 40, l - 20, t - 20, r - l + 40, b - t + 40), front = card('f', 41, l, t, (r - l) >> 1, b - t), stage = new Stage(new Uint8Array(W * H), PEN);
    stage.showSharp(2, palette);
    stage.drawSprites([behind, p, front], state);
    const seen = new Set<string>();
    for (let y = 2 * t; y < 2 * b; y++) for (let x = 2 * l; x < 2 * r; x++) {
      const c = colourAt(stage, x, y), game = stage.screen[(y >> 1) * W + (x >> 1)];
      if (x < 2 * front.rect[2]) expect(c[0]).toBe(41);
      else seen.add(c[0] === 40 ? 'behind' : palette.some((q) => q[0] === c[0] && q[1] === c[1] && q[2] === c[2]) ? 'pet' : 'edge');
      if (game === undefined) throw new Error('outside');
    }
    expect([...seen].sort()).toEqual(['behind', 'edge', 'pet']);
    expect(stage.sharp!.count).toEqual({ drawn: 1, kept: 0 });
  });

  test('drawn in parts it is what it is as a whole; a pet that looks the same is not made again', () => {
    const r = new Rng(9), background = Uint8Array.from({ length: W * H }, () => r.int(250)), p = pet('p', 300, 300);
    const all = [card('a', 50, 280, 330, 60, 60), p, card('b', 60, 330, 380, 70, 30), card('c', 70, 200, 500, 30, 30)], stage = new Stage(background, PEN);
    stage.showSharp(2, palette);
    for (let i = 0; i < 60; i++) {
      const s = all[r.int(4)];
      if (r.int(3)) move(s, r.int(21) - 10, r.int(21) - 10); else if (r.int(2)) setDirty(s); else setDirtyRect(s, [s.rect[0] + 5, s.rect[1] + 5, s.rect[0] + 25, s.rect[1] + 15]);
      stage.drawSprites(all, state);
    }
    const whole = new Stage(background, PEN);
    whole.showSharp(2, palette);
    whole.drawSprites(all.map((s) => ({ ...s, xs: undefined })), state);
    expect(Buffer.compare(stage.screen, whole.screen)).toBe(0);
    expect(Buffer.compare(Buffer.from(stage.sharp!.rgba.buffer), Buffer.from(whole.sharp!.rgba.buffer))).toBe(0);
    expect(stage.sharp!.count.drawn).toBe(1);
    expect(stage.sharp!.count.kept).toBeGreaterThan(20);
  });

  test('one that is drawn part by part is made once, and its soft edges are mixed once', () => {
    const background = new Uint8Array(W * H).fill(33), p = pet('p', 300, 300), [l, t, r, b] = p.rect, stage = new Stage(background, PEN), once = new Stage(background, PEN);
    p.xsAlways = false;
    for (const s of [stage, once]) { s.showSharp(2, palette); s.drawSprites([p], state); p.xs = undefined; }
    const before = Buffer.from(stage.sharp!.rgba);
    let bodies = 0;
    const { drawn } = stage.sharp!.count, { body } = stage.sharp!;
    stage.sharp!.body = function (...a) { bodies++; body.apply(this, a); };
    // (the first time also all of where it was before)
    for (let i = 0; i < 3; i++) {
      bodies = 0;
      for (const part of [[l, t, l + 9, b], [r - 25, t, r, b]]) setDirtyRect(p, part);
      stage.drawSprites([p], state);
    }
    expect(bodies).toBe(2);
    expect(stage.sharp!.count.drawn).toBe(drawn);
    expect(Buffer.compare(before, Buffer.from(once.sharp!.rgba))).toBe(0);
    expect(Buffer.compare(Buffer.from(stage.sharp!.rgba), before)).toBe(0);
  });

  test('when it fails, the game goes on without it', () => {
    const p = pet('p', 300, 300), stage = new Stage(new Uint8Array(W * H), PEN), plain = new Stage(new Uint8Array(W * H), PEN);
    stage.showSharp(2, palette);
    stage.sharp!.body = () => { throw new Error('broken'); };
    stage.drawSprites([p, card('f', 9, 310, 310, 20, 20)], state);
    plain.drawSprites([{ ...p, xs: undefined }, card('f', 9, 310, 310, 20, 20)], state);
    expect(stage.sharp).toBeNull();
    expect(String(stage.trouble)).toContain('broken');
    expect(Buffer.compare(stage.screen, plain.screen)).toBe(0);
  });

  test('the game plays exactly the same with and without it', async () => {
    const { portAdapter } = await import('@play/port-adapter'), { runSession } = await import('@play/run'), engine = await portAdapter();
    const spec: RunSpec = { seed: 3, pets: [{ breed: 'Calico', name: 'Cleo' }, { breed: 'Dalmatian', name: 'Rex' }], toys: [{ toy: 'Catz Plush', at: [600, 600] }, { toy: 'Wicker Basket', at: [420, 600] }], frames: 360, draw: true, looks: true,
      script: [{ at: 150, do: { move: { on: 'Cleo' } } }, { wait: 3, do: { press: { on: 'Cleo' }, button: 'right' } }, { wait: 20, do: { move: [500, 350] } }, { wait: 60, do: { release: [520, 380], button: 'right' } },
        { wait: 30, do: { move: { on: 'Catz Plush' } } }, { wait: 3, do: { press: { on: 'Catz Plush' } } }, { wait: 20, do: { move: { on: 'Rex' } } }, { wait: 30, do: { release: { on: 'Rex' } } }] };
    const play = async (sharp: number) => { const { report } = await runSession(engine, { ...spec, sharp }), { spec: _, ...rest } = report as RunReport; return rest; };
    const [without, sharp] = [await play(0), await play(2)];
    expect(without!.error).toBeNull();
    expect(without!.looks).toHaveLength(360);
    expect(sharp).toEqual(without);
  }, 240_000);
});
