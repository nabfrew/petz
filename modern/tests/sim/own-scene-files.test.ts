import { beforeAll, describe, expect, it } from 'vitest';
import { ATTIC, bmp, box, disc, icon, madeUpScenes, MEADOW, ROOM, wav, writeScene } from '@play/made-up-scenes';
import { nodeData } from '@play/node-data';
import { emptyScene, withoutPaths } from '@/sim/files/scene-draft';
import { bareName, isScene, MADE_BY, readScene, SCENE_VERSIONS, UnreadableScene } from '@/sim/files/scene-file';
import { inLetters, writeScene as writePlan } from '@/sim/files/scene-writer';
import type { Point } from '@/sim/mind/sprites';
import { boundsOf, horizonOf, innerRect, isInside, lengthOf } from '@/sim/rooms/outlines';
import { asIcon, backgroundOf, fromTrueColours, iconOf, pictureFile, readIcon, PictureStrip, readOwnPicture, withClearCorner } from '@/sim/rooms/own-pictures';
import { OwnPlace } from '@/sim/rooms/own-scene';
import { PasserPreview } from '@/sim/rooms/passer-preview';
import { loadOurPicture } from '@/sim/toys/pictures';
import { Rng } from '@/core/random';
import { lengthOfWav, wavOf } from '@/platform/scene-media';
import { FOR_RELEASE, fresh, haveData } from '../helpers/port';

/** One has something in every field that only the Editor asks for; the last is as those of players are. */
const FILES = [...madeUpScenes().values(), writeScene({ ...MEADOW, full: true }), writeScene({ ...ATTIC, size: 0 })];
const SCREEN = [0, 0, 1024, 768] as [number, number, number, number];
const trouble = (file: Uint8Array): string => { try { readScene(file); return 'none'; } catch (e) { return e instanceof UnreadableScene ? e.trouble : String(e); } };

describe.skipIf(!haveData)('scenes that players made, against the faithful version', () => {
  let port: any;
  beforeAll(async () => {
    port = await fresh(() => import('@port/userscene.js' as string));
    const io = nodeData();
    await port.preloadUserScenes(io);
    await loadOurPicture(io as never);
  });

  /** What the faithful version has read, in our words. */
  const inOurWords = (theirs: any): unknown => {
    const line = (q: any): unknown => ({ points: q.pts, after: q.flag }), ground = ({ foot, hole, b8, b9, bounce, sounds }: any): object => ({ foot, hole, rolls: b8, grows: b9, bounce, sounds });
    const wall = ([watched, hangs]: any): object => ({ watched, hangs }), { header } = theirs;
    return {
      version: expect.any(Number), number: header.id, flag: header.b4, password: header.s0, maker: header.sC, icon: header.preview, about: header.s8, title: header.s10, saved: theirs.b984, iconFile: theirs.s9E0,
      background: theirs.background, layout: theirs.layout, picture: theirs.picture, ground: ground(theirs.surface), wall: wall(theirs.aboveDefault), horizon: line(theirs.horizon),
      ledges: theirs.ledges.map(line), mouseHoles: theirs.holes.map(line), above: theirs.above.map((q: any) => ({ ...wall(q.kind), ...line(q) as object })), grounds: theirs.below.map((q: any) => ({ ...ground(q), ...line(q) as object })),
      switches: theirs.interactions.map((q: any) => ({ ...line(q) as object, clear: q.colour, sounds: q.sounds, kind: q.kind, picture: q.bmp })),
      passers: theirs.paths.map((q: any) => ({ ...line(q) as object, speed: q.speed, pause: q.interval, way: q.mode, names: q.names, pace: q.anim, backAndForth: !!q.pingpong, clear: q.colour, frames: q.frames })),
      timed: theirs.timed, rates: theirs.rates, sounds: new Map([...theirs.sounds].map(([name, sound]: [string, Uint8Array]) => [bareName(name), sound])),
    };
  };

  it.skipIf(!FOR_RELEASE)('reads the same in a file, also in one that we have written', () => {
    for (const file of FILES) for (const f of [file, writePlan(readScene(file))]) expect(readScene(f)).toEqual(inOurWords(port.readScene(f)));
  });

  it('knows what is within a line, where the floor is, and how large things are', () => {
    const rng = new Rng(5), any = (n: number): number => rng.int(n);
    for (let i = 0; i < 400; i++) {
      const points = Array.from({ length: any(7) }, (): Point => [any(40) ? any(1100) - 40 : 0, any(40) ? any(800) - 20 : 0]);
      expect(boundsOf(points)).toEqual(port.boundsOf(points));
      expect(innerRect(points)).toEqual(port.innerRect(points));
      // (a floor of -0 is one of 0)
      expect(horizonOf(points, 1024, false)).toEqual(port.horizonMap(points).map((h: number) => h + 0));
      for (let k = 0; k < 30; k++) { const [x, y] = [any(1100), any(800)]; expect(isInside(points, x, y, false)).toBe(port.inside(points, x, y)); }
    }
    expect(lengthOf([0, 0], [3, 4])).toBe(5);
  });

  it.skipIf(!FOR_RELEASE)('draws the same pictures', () => {
    for (const clear of [-2, -1, 0, 4, 8, 9, 150, 255, 0xffff00ff | 0, -123456]) {
      const frames = [disc(40, 40, 3), disc(61, 50, 4)], ours = new PictureStrip(frames, clear), theirs = new port.MemStrip(frames, clear);
      for (const cutTo of [null, [30, 20] as Point]) for (const i of [0, 1]) for (const [x, y] of [[10, 10], [-15, -12], [80, 70]] as const) {
        ours.cutTo = theirs.where = cutTo;
        const [a, b] = [0, 0].map(() => ({ W: 100, H: 90, img: new Uint8Array(9000) }));
        ours.draw(a!, i, x, y);
        theirs.draw(b!, i, x, y);
        expect(a!.img).toEqual(b!.img);
        expect([ours.key(i), ours.bounds(i), ours.pixels(i)]).toEqual([theirs.key(i), theirs.bounds(i), theirs.pixels(i)]);
      }
    }
  });

  it('lays the background the same in all nine ways', () => {
    const pictures = [bmp(101, 70, (x, y) => (x + y) % 8), bmp(1500, 300, (x) => x % 7), bmp(400, 900, (_x, y) => y % 5)];
    for (const picture of pictures) for (let layout = 0; layout < 10; layout++) {
      const scene = { background: 'any', layout, picture };
      expect(Buffer.compare(backgroundOf(scene, SCREEN), port.background(scene))).toBe(0);
    }
    for (const scene of [{ background: '', layout: 0, picture: pictures[0]! }, { background: 'a', layout: 0, picture: null }, { background: 'a', layout: 0, picture: new Uint8Array(9) }]) expect(Buffer.compare(backgroundOf(scene, SCREEN), port.background(scene))).toBe(0);
  });
});

describe('what the original stumbles over', () => {
  const open = box(300, 100, 400, 200).slice(0, 4);
  it('a line that was not drawn to its end encloses something (OB-292)', () => {
    expect(isInside(open, 250, 150, false)).toBe(true);     // (beside it, and yet within)
    expect(isInside(open, 250, 150, true)).toBe(false);
    for (const closed of [false, true]) expect(isInside(open, 350, 150, closed)).toBe(true);
    for (const at of [250, 350]) expect(isInside(box(300, 100, 400, 200), at, 150, true)).toBe(isInside(box(300, 100, 400, 200), at, 150, false));
  });
  it('there is a floor everywhere (OB-293)', () => {
    const points: Point[] = [[200, 500], [900, 520]], [left, , right] = [0, 60, 127];
    const without = horizonOf(points, 1024, false), all = horizonOf(points, 1024, true);
    expect([without[left], without[right]]).toEqual([0, 0]);
    expect([all[left], all[right]]).toEqual([500, 519]);
    expect(all.slice(26, 112)).toEqual(without.slice(26, 112));
    expect(horizonOf([...points].reverse(), 1024, true)).toEqual(all);
    expect(new Set(horizonOf([], 1024, true))).toEqual(new Set([256]));
  });
});

describe('files that are not what they should be', () => {
  const [meadow] = [...madeUpScenes().values()];
  it('says what is wrong', () => {
    expect(trouble(meadow!)).toBe('none');
    expect(trouble(Uint8Array.of(0x4d, 0x5a, 0x90, 0, 3))).toBe('program');
    for (const file of [new Uint8Array(), Uint8Array.of(1, 2), new Uint8Array(500), bmp(4, 4, () => 1)]) expect(trouble(file)).toBe('other');
    expect(isScene(meadow!)).toBe(true);
    expect(isScene(new Uint8Array(500))).toBe(false);
  });
  it('knows both releases, and tells of others', () => {
    const file = writeScene(ATTIC), view = new DataView(file.buffer);
    expect([readScene(file).version, readScene(meadow!).version]).toEqual([SCENE_VERSIONS['4.2'], SCENE_VERSIONS['4.0']]);
    for (const other of [0x44000005, 0, -1]) { view.setInt32(0, other, true); expect(trouble(file)).toBe('version'); }
    file[10] = 0;
    expect(trouble(file)).toBe('other');
  });
  it('one that is cut off anywhere is damaged, and never read past its end', () => {
    const start = 4 + 4 + MADE_BY.length;
    for (let end = start; end < meadow!.length; end += end < 3000 ? 7 : 997) expect(trouble(meadow!.slice(0, end))).toBe('damaged');
  });
  it('numbers that cannot be are refused, not followed', () => {
    const rng = new Rng(3), before = performance.now();
    for (let i = 0; i < 300; i++) {
      const file = meadow!.slice(), view = new DataView(file.buffer);
      for (let k = 0; k < 3; k++) view.setInt32(8 + MADE_BY.length + rng.int(i % 2 ? 1500 : file.length - 12 - MADE_BY.length), [-1, 0x7fffffff, -0x80000000, 0x10000, 3][rng.int(5)]!, true);
      let plan;
      try { plan = readScene(file); } catch (e) { expect(e).toBeInstanceOf(UnreadableScene); continue; }
      if (haveData) try { new OwnPlace('it', plan); backgroundOf(plan, SCREEN); } catch (e) { expect(e).toBeInstanceOf(UnreadableScene); }
    }
    expect(performance.now() - before).toBeLessThan(30_000);
  });
});

describe.skipIf(!haveData)('pictures the faithful version leaves out', () => {
  beforeAll(() => loadOurPicture(nodeData() as never));
  it('true colours look as those of a palette do', () => {
    const draw = (x: number, y: number): number => (x + 2 * y) % 8;
    expect(readOwnPicture(bmp(31, 9, draw, 24))).toEqual(readOwnPicture(bmp(31, 9, draw)));
  });
  it.each([[4, 40], [1, 40], [8, 108]])('%i bits a pixel, with a head of %i bytes', (bits, head) => {
    const w = 11, h = 5, draw = (x: number, y: number): number => (x * 3 + y) % Math.min(8, 2 ** bits), usual = bmp(w, h, draw), colours = 4 * 2 ** bits, from = 14 + head + colours, row = (w * bits + 31 >> 5) * 4;
    const file = new Uint8Array(from + row * h), view = new DataView(file.buffer);
    file.set(usual.subarray(0, 54));
    file.set(usual.subarray(54, 54 + colours), 14 + head);
    view.setUint32(10, from, true); view.setUint32(14, head, true); view.setUint16(28, bits, true);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) file[from + (h - 1 - y) * row + (x * bits >> 3)]! |= draw(x, y) << 8 - bits - (x * bits & 7);
    expect(readOwnPicture(file)).toEqual(readOwnPicture(usual));
  });
  it('a picture without its pixels is none', () => {
    const file = bmp(3000, 3000, () => 1).slice(0, 5000);
    expect(readOwnPicture(file)).toBeNull();
    expect(new PictureStrip([file, bmp(3, 3, () => 1)], -1).length).toBe(1);
  });
  it('the icon has no file\'s head', () => {
    const theirs = icon((x, y) => (x > y ? 4 : 3)), picture = readIcon(theirs)!, whole = bmp(32, 32, (x, y) => (x > y ? 4 : 3));
    expect(theirs).toHaveLength(2088);
    expect(picture).toEqual(readOwnPicture(whole));
    const ours = iconOf(picture);
    expect([ours.length, readIcon(ours)!.w, [...ours.subarray(0, 24)]]).toEqual([2088, 32, [...theirs.subarray(0, 20), 0, 4, 0, 0]]);
    expect(Buffer.compare(readIcon(ours)!.img, picture.img)).toBe(0);
    // those that were made here before were whole files
    expect([asIcon(whole), asIcon(theirs), asIcon(null), readIcon(new Uint8Array(9)), asIcon(bmp(40, 40, () => 3))!.length]).toEqual([theirs, theirs, null, null, 2088]);
    expect(iconOf(readOwnPicture(bmp(16, 16, () => 3))!)).toHaveLength(2088);
  });
  it('one that the browser had to read is behind the scene', () => {
    const rgba = Uint8Array.from({ length: 4 * 4 }, (_, i) => [200, 60, 40, 255][i % 4]!), scene = { background: 'a.jpg', layout: 1, picture: Uint8Array.of(0xff, 0xd8, 0xff) };
    const red = readOwnPicture(bmp(1, 1, () => 3))!.img[0]!;
    expect(new Set(backgroundOf(scene, SCREEN, fromTrueColours({ w: 2, h: 2, rgba })))).toEqual(new Set([red]));
  });
});

it('the made-up scenes are written as they are read', () => {
  expect(readScene(writeScene(ROOM)).layout).toBe(0);
  expect(readScene(writeScene(MEADOW)).switches).toHaveLength(4);
});

describe('writing a scene', () => {
  it('writes what it has read, byte for byte', () => {
    for (const file of FILES) expect(Buffer.compare(writePlan(readScene(file)), file)).toBe(0);
  });
  it('writes what players of 4.2 made as it was, but for the zeros at its end', () => {
    const file = writeScene(ATTIC), again = writePlan(readScene(file));
    expect([file.length, Buffer.compare(again, file.subarray(0, again.length)), new Set(file.subarray(again.length))]).toEqual([400_000, 0, new Set([0])]);
    expect(writePlan(emptyScene(3)).slice(0, 4)).toEqual(Uint8Array.of(4, 0, 0, 0x44));
  });
  it('names sounds with the original\'s folder where they are in the file, and only there', () => {
    const plan = readScene(writeScene(ATTIC)), text = Buffer.from(writePlan(plan)).toString('latin1');
    expect([plan.timed[2], [...plan.sounds.keys()]]).toEqual([['Drip.wav'], ['Drip.wav']]);
    expect(text.split('\\resource\\playscene editor\\Drip.wav')).toHaveLength(2);
    expect(text.split('Drip.wav')).toHaveLength(3);
    // those that were made here before had no folder: found, and written with it. Of two with one name the first counts, as in the original
    const old = Buffer.concat([Buffer.from(text.split('\x04\0\0\0more')[0]!, 'latin1'), ...[['Drip.wav', 7], ['C:\\x\\Drip.wav', 8]].map(([name, first]) => { const n = Buffer.alloc(4), m = Buffer.alloc(12); n.writeInt32LE((name as string).length); m.writeInt32LE(0x15aa7); m.writeInt32LE(1, 4); m[8] = first as number; return Buffer.concat([Buffer.from('\x04\0\0\0more', 'latin1'), n, Buffer.from(name as string), m.subarray(0, 9)]); }), Buffer.from('\x04\0\0\0done', 'latin1')]);
    expect([...readScene(new Uint8Array(old)).sounds]).toEqual([['Drip.wav', Uint8Array.of(7)]]);
  });
  it('can leave out where the pictures were on their maker\'s computer', () => {
    const plan = readScene(writeScene(ATTIC)), bare = withoutPaths(plan);
    expect([plan.background, bare.background, bare.iconFile]).toEqual(['C:\\Users\\Somebody\\Desktop\\attic.bmp', 'attic.bmp', 'attic small.bmp']);
    expect(Buffer.from(writePlan(bare)).toString('latin1')).not.toMatch(/Desktop/);
  });
  it('keeps a picture that has no name, though the game does not show it', () => {
    const [one] = MEADOW.switches!, file = writeScene({ ...MEADOW, switches: [{ ...one!, picture: { ...one!.picture!, names: [] } }] });
    expect(Buffer.compare(writePlan(readScene(file)), file)).toBe(0);
  });
  it('writes letters that such a file cannot say as question marks', () => {
    expect(inLetters('Zoë\r\n“hi” \u{1f431}\0 and more')).toBe('Zoë\r\n?hi? ?');
    expect(readScene(writePlan({ ...readScene(FILES[0]!), maker: 'Łucja', about: 'a\0b' }))).toMatchObject({ maker: '?ucja', about: 'a' });
  });
});

describe('pictures and sounds that are put into a scene', () => {
  it.skipIf(!haveData)('a picture in true colours is a file that the game reads, the right way up', () => {
    const rgba = Uint8ClampedArray.from({ length: 5 * 3 * 4 }, (_, i) => (i % 4 === 3 ? 255 : i < 20 ? (i % 4 === 0 ? 255 : 0) : i % 4 === 2 ? 255 : 0)), file = pictureFile({ w: 5, h: 3, rgba });
    const { w, h, img } = readOwnPicture(file)!, direct = fromTrueColours({ w: 5, h: 3, rgba });
    expect([w, h, file.length, [...img]]).toEqual([5, 3, 54 + 16 * 3, [...direct.img]]);
    expect(img[0]).not.toBe(img[14]);
  });
  it('knows a .wav that the game can play, and writes one', () => {
    const file = wavOf(Float32Array.from({ length: 22050 }, (_, i) => Math.sin(i / 9)), 22050);
    expect([lengthOfWav(file), lengthOfWav(wav(800))]).toEqual([1, 0.1]);
    expect([new Uint8Array(100), new Uint8Array(3), file.slice(0, 30)].map(lengthOfWav)).toEqual([null, null, null]);
  });
});

describe.skipIf(!haveData)('sprites that are put into a scene', () => {
  beforeAll(() => loadOurPicture(nodeData() as never));
  it('what was clear in them is, and nothing else', () => {
    // a ring of magenta, which would be the colour for it, on nothing; once with something in the corner
    const ring = (corner: number): Uint8ClampedArray => Uint8ClampedArray.from({ length: 6 * 5 * 4 }, (_, i) => { const p = i >> 2, x = p % 6, y = Math.floor(p / 6), solid = (x > 0 && x < 5 && y > 0 && y < 4) || (p === 0 && corner); return i % 4 === 3 ? (solid ? 255 : 0) : i % 4 === 1 ? 0 : 255; });
    for (const corner of [0, 1]) {
      const rgba = ring(corner), { w, h, rgba: made } = withClearCorner({ w: 6, h: 5, rgba }), strip = new PictureStrip([pictureFile({ w, h, rgba: made })], -2), { px } = strip.pixels(0);
      expect([w, h]).toEqual(corner ? [8, 7] : [6, 5]);
      expect([...px].filter((c) => c !== strip.key(0))).toHaveLength(12 + corner);
    }
  });
  it('can be sent on their way as in the game', () => {
    const [round, , once] = readScene(FILES[0]!).passers, see = (plan: typeof round, most: number): number => { const p = new PasserPreview(plan!, 5, 50, [1024, 768]); let n = 0; while (n < most && p.next()) n++; return n; };
    expect(see(round, 5000)).toBeGreaterThan(20);
    expect(see(once, 5000)).toBeLessThan(5000);
    expect(new PasserPreview({ ...round!, frames: [] }, 5, 50, [1024, 768]).next()).toBeNull();
  });
});
