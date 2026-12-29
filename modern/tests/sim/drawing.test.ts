import { describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import type { Fixes } from '@/core/fixes';
import { nodeData } from '@play/node-data';
import { newContext } from '@/sim/context';
import { drawBody } from '@/sim/draw/body';
import { gamePalette, nearestColours, pictureColours, shaded } from '@/sim/draw/colours';
import { drawDisc, limitSize, shineOf, type Disc } from '@/sim/draw/discs';
import { twitched } from '@/sim/draw/limbs';
import { Picture, StagePicture } from '@/sim/draw/picture';
import { Outlines } from '@/sim/draw/outlines';
import { DrawingMemory } from '@/sim/draw/scene';
import { newSpotMemory } from '@/sim/draw/spots';
import { ball, colours, limb, nobody, outlines, scene } from '../helpers/bodies';
import { readyFor } from '../helpers/every-body';
import { dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

const picture = (w = 100, h = 80): Picture => { const p = new Picture(w, h); p.initCircleLookup(outlines); p.translate = colours; return p; };
const disc = (more: Partial<Disc> = {}): Disc => ({ x: 20, y: 20, size: 21, edge: -1, colour: 50, outline: 60, rough: 0, texture: null, scroll: null, ...more });
const rowsOf = (p: Picture, y: number): string => String.fromCharCode(...p.image().subarray(y * p.W, (y + 1) * p.W).map((c) => (c === 0 ? 46 : c === 50 ? 111 : 35)));


describe('what bodies are made of', () => {
  test('a ball is as wide as its size, and has the outline asked for', () => {
    const p = picture();
    expect(drawDisc(p, disc())).toBe(true);
    expect(rowsOf(p, 30)).toBe(`${'.'.repeat(20)}${'o'.repeat(21)}${'.'.repeat(59)}`);
    for (const [edge, row] of [[0, '#oooooooooooooooooooo'], [-2, 'oooooooooooooooooooo#'], [1, '#ooooooooooooooooooo#'], [3, '##ooooooooooooooooo##']] as const) {
      const q = picture();
      drawDisc(q, disc({ edge }));
      expect(rowsOf(q, 30).slice(20, 41), String(edge)).toBe(row);
    }
  });

  test('one that is partly outside is not drawn, one that is too large is made smaller around its middle', () => {
    const p = picture();
    expect(drawDisc(p, disc({ x: -1 }))).toBe(false);
    expect(p.image().some((c) => c !== 0)).toBe(false);
    const large = disc({ x: 0, y: 0, size: 201, rough: 9 });
    limitSize(large, 1);
    expect([large.x, large.y, large.size, large.rough]).toEqual([41, 41, 120, 7]);
  });

  test('a shiny ball is a pile of smaller and smaller ones', () => {
    const pile = shineOf(disc({ size: 61 }), 1);
    expect(pile.map((d) => d.colour)).toEqual([0xf4, 27, 20, 19, 17, 14, 12, 10]);
    expect(pile.every((d, i) => i === 0 || d.size <= pile[i - 1]!.size)).toBe(true);
  });

  test('shades stay in their family', () => {
    expect([shaded(55, 9), shaded(55, -9), shaded(55, 2), shaded(244, 3), shaded(5, 3)]).toEqual([59, 50, 57, 244, 5]);
  });

  test('a whisker\'s tip moves to the side', () => {
    expect([twitched(0, 0, 10, 0, 0), twitched(0, 0, 10, 0, 3), twitched(0, 0, 0, 10, 5)]).toEqual([[10, 2], [10, 0], [1, 10]]);
  });

  test('limbs come under their balls, or over them', () => {
    for (const [after, seen] of [[0, 50], [1, 70]] as const) {
      const p = picture();
      drawBody(scene({ balls: [ball(20, 40, 10), ball(70, 40, 10)], lines: [limb({ after })] }), p, nobody(), new DrawingMemory());
      expect([p.image()[39 * 100 + 22], p.image()[39 * 100 + 45]]).toEqual([seen, 70]);
    }
  });

  test('what lies on a ball is drawn with it, also in place of a hidden one', () => {
    const drawn: [unknown, number][] = [], arr = ['on the first', null, 'for the hidden one'];
    const s = scene({ balls: [ball(20, 40, 10, { area: 8 }), ball(70, 40, 10, { area: 8 }), ball(50, 20, 10, { omit: true })] });
    s.stacked = { arr, one: 'hat', headTotal: 2, draw: (_, what, mode) => { drawn.push([what, mode]); } };
    drawBody(s, picture(), nobody(), new DrawingMemory());
    expect(drawn).toEqual([['hat', 1], ['on the first', 0], ['hat', 2], ['for the hidden one', 0]]);
  });

  test('the clip comes before the first ball that is nearer, or at the end', () => {
    for (const [threshold, before] of [[0, 1], [-9, 2]] as const) {
      const p = picture(), s = scene({ balls: [ball(20, 40, 10, { z: 5 }), ball(70, 40, 10, { z: -5 })] });
      let had = 0;
      s.clip = { threshold, fn: () => { had = [20, 70].filter((x) => p.image()[39 * 100 + x] === 50).length; } };
      drawBody(s, p, nobody(), new DrawingMemory());
      expect(had).toBe(before);
    }
  });
});

describe('corrected', () => {
  const rng = (fixes: Fixes) => ({ ...nobody(), session: newContext(30, fixes, new Rng(1)) });

  test.each([[{}, false], [{ 'OB-311': true }, true]] as const)('OB-311 %o: a limb from far outside stays straight', (fixes, straight) => {
    // from the picture's middle 45 degrees down to the left: 50 pixels in, 250 out
    const p = picture(), s = scene({ balls: [ball(50, 40, 3), ball(-250, 340, 3)], lines: [limb()] });
    drawBody(s, p, rng(fixes), new DrawingMemory());
    const image = p.image(), middleOf = (y: number): number => { const xs = colours.slice(0, 100).filter((x) => image[y * 100 + x] === 70); return xs.reduce((a, b) => a + b, 0) / xs.length; };
    expect(Math.abs(middleOf(70) - 19) < 1.5).toBe(straight);
  });

  test.each([[{}, false], [{ 'OB-530': true }, true]] as const)('OB-530 %o: a spot is where it is, whatever was drawn before', (fixes, same) => {
    // the ball's place is odd and even in turn; from the same place it must always look the same
    const looks = { ball: 0, pct: 45, dir: [0, 0, -1], color: 90, outline: -1, fuzz: 0, type: -1, group: -1, texture: -1, front: 0, scroll: [0, 0] as [number, number], mem: newSpotMemory() };
    const s = scene({ balls: [ball(40, 40, 12)], paint: [looks] }), seen = new Set<string>();
    for (const before of [-31, 40, -30, 41]) {
      for (const x of [before, 40]) {
        const stage = new StagePicture(100, 80), shown = new Uint8Array(8000);
        stage.initCircleLookup(outlines); stage.translate = colours;
        stage.load(shown);
        s.balls[0]!.x = s.balls[0]!.y = x;
        drawBody(s, stage, rng(fixes), new DrawingMemory());
        if (x === 40) seen.add(String(shown.map((c, i) => (c === 90 ? i : 0)).filter(Boolean)));
      }
    }
    expect(seen.size === 1).toBe(same);
  });
});

/** One graph of modules: the faithful version's own, or the faithful version's with ours in it. */
const graphs = async () => {
  await import('@port/petbrain.js'); await import('@engine/petbrain.js');
  const paint = await import('@/sim/draw/paint'), head = await import('@/sim/draw/portrait');
  return [
    { pet: await import('@port/pet.js'), clothes: await import('@port/clothes.js'), paint: await import('@port/paint.js'), head: await import('@port/headshot.js'), draw: await import('@port/render.js') },
    { pet: await import('@/sim/draw/pet-drawer'), clothes: await import('../helpers/clothes'), paint: { setGroupColor: paint.paintFur, applyToScene: paint.showPaint },
      head: { headState: head.portraitPose, headShotDib: head.portraitFile }, draw: { StagePort: StagePicture, CircleTables: Outlines } },
  ] as any[];
};

describe.skipIf(!FOR_RELEASE || !haveData)('the faithful version\'s pixels', () => {
  test('in the faithful version\'s colours', async () => {
    const [port] = await graphs(), data = await nodeData().fetchJson('palette.json');
    const pal = gamePalette(data), nearest = nearestColours(pal), wanted = port.draw.loadGamePalette(data);
    expect(pal).toEqual(wanted);
    expect([...nearest]).toEqual([...port.draw.buildITable(wanted)]);
    expect(pictureColours(pal, nearest)).toEqual([...port.draw.buildTranslateTable(wanted, port.draw.buildITable(wanted))]);
  });

  test('of every breed in many poses: dressed, painted, wet, with things on it, held, half outside', async () => {
    const g = await graphs(), port = await import('@port/petmath.js') as any, d = nodeData(), W = 420, H = 320;
    const [manifest, palette, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => d.fetchJson(f)));
    const io = { ...d, manifest, palette, exeTables };
    // (three of the bunny's files are no whole looks)
    const looks = dataFiles(/^(Catz|Dogz)\/[^/]+\/LNZ\/.*\.lnz$/i).filter((f) => !/BUNNY[A-Z]+\.lnz/.test(f));
    const items = dataFiles(/^Clothes\/[^/]+$/).map((f) => f.slice(8).replaceAll('_', ' '));
    expect([looks.length, items.length]).toEqual([48, 168]);
    const partOf = new Map<string, number>();
    for (const n of items) for (const { clothes } of g) partOf.set(n, clothes.initFromFile(await clothes.loadClothesKit(io, n), 0, 1)[0].type);

    const r = new Rng(5), someOf = (n: number, p: number): number => (r.int(p) ? 0 : r.int(n)), stages = g.map((x) => new x.draw.StagePort(W, H, [640, 480]));
    const wrong: string[] = [];
    for (const file of looks) {
      const seed = r.int(1000), pets = await Promise.all(g.map((x) => x.pet.PetDrawer.create(io, file, { seed })));
      for (const [i, pd] of pets.entries()) { pd.rng = new port.MsvcRand(1); pd.tables = new g[i].draw.CircleTables(pd.rng); }   // (outside of a session ours has random numbers of its own)
      const heads: Uint8Array[] = [];
      for (const [i, pd] of pets.entries()) { await readyFor(pd.xb, g[i].head.headState(pd.L)[0]); heads.push(g[i].head.headShotDib(pd)); }
      if (Buffer.compare(heads[0]!, heads[1]!)) wrong.push(`${file}: its portrait`);
      // one item for each part of the body: some Alley Cats of the faithful version's lack a ball after a change of hats (OB-600)
      const wears = [...new Map(Array.from({ length: r.int(5) }, () => r.pick(items)).map((n) => [partOf.get(n), n])).values()];
      if (wears.length) pets.forEach((pd, i) => g[i].clothes.dressForTest({ drawer: pd }, wears));

      for (let n = 0; n < 8; n++) {
        if (n % 5 === 4) { const group = r.int(15), family = r.int(15) - 1; pets.forEach((pd, i) => { g[i].paint.setGroupColor(pd, group, family); g[i].paint.applyToScene(pd); }); }
        const frame = r.int(pets[0].xb.bhd.numFrames), scale = 1 + r.float() * 1.5, tick = r.int(20), at = [r.int(W) - 100, r.int(H) - 100], wet = r.int(4) === 0;
        const pose = { rot: r.int(256), tilt: someOf(256, 3), roll: someOf(256, 3), head: [r.int(80) - 40, r.int(80) - 40, r.int(60) - 30], eye_grow: someOf(4, 4) };
        const eyes = { lid0: someOf(101, 2), lid1: someOf(101, 2), lidoff0: r.int(60) - 30, lidoff1: r.int(60) - 30, look: [r.int(20) - 10, r.int(20) - 10], look_mode: r.int(3) };
        const what = n % 7, place = r.int(60), headTotal = r.int(20), threshold = r.int(200) - 100;
        const drawn: string[] = [], shown: Uint8Array[] = [];
        for (const [i, pd] of pets.entries()) {
          const st = pd.defaultState(frame, structuredClone(pose)), port = stages[i], image = new Uint8Array(W * H).fill(246), log: number[] = [];
          st.pet_scale = Math.trunc(st.pet_scale * scale); st.ball_scale = Math.trunc(st.ball_scale * scale);
          pd.L.extraFuzz = Array.from({ length: 512 }, (_, b) => (wet && b % 3 === 0 ? 1 + b % 6 : 0));
          await readyFor(pd.xb, st);
          port.load(image);
          const sum = (a: Uint8Array): number => a.reduce((h, c) => (Math.imul(h, 31) + c) | 0, 0);
          const stacked = what < 3 ? null : { arr: Object.assign(new Array(80).fill(null), { [place]: 'x' }), one: what % 2 ? 'hat' : null, headTotal, draw(p: any, _: unknown, mode: number) {
            // (ours gives the picture itself)
            const whole: Uint8Array = p.img ?? new Uint8Array(W * H);
            p.store?.(whole);
            log.push(mode, sum(whole));
            for (let k = 0; k < 2000; k++) whole[k * 61 % whole.length] = 30 + mode;
            p.load?.(whole);
          } };
          const was = image.slice(), clip = what !== 2 && what !== 5 ? null : { threshold, fn(): void {
            const now = new Uint8Array(W * H);
            port.store(now);
            log.push(sum(now));
            for (let y = 100; y < 150; y++) now.set(was.subarray(y * W, y * W + 200), y * W);
            port.load(now);
          } };
          pd.drawInto(port, st, at, structuredClone(eyes), tick, stacked, clip);
          port.store(image);
          drawn.push(JSON.stringify([log, pd.rng])); shown.push(image);
        }
        if (drawn[0] !== drawn[1] || Buffer.compare(shown[0]!, shown[1]!)) wrong.push(`${file}: ${n}, frame ${frame}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);
});
