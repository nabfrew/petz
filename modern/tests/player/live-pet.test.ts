// The pet on a page of the Petz Publisher, without a browser: with nothing but the files that are packed for it, it lives.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { GAME_PACE } from '@/core/pace';
import { readPly, writePly } from '@/core/publisher/ply';
import { nodeData } from '@play/node-data';
import { withoutPixels } from '@play/without-pixels';
import { PET, WALLPAPER, filesOf, joined, parted, readArchive, writeArchive } from '@/player/archive';
import { LivePet, handFor, placeFor } from '@/player/live-pet';
import { Rng } from '@/core/random';
import { filesForPet } from '@/player/pack';
import { petForPage } from '@/player/pet-for-page';
import { forToday, sizeIn } from '@/player/place';
import { gamePalette } from '@/sim/draw/colours';
import { setPainter } from '@/sim/draw/text';
import { BreedLibrary } from '@/sim/family/breed-library';
import { readFile } from '@/sim/files/household-files';
import { isWallpaper, petInPly } from '@/sim/files/ply-files';
import { dataFiles } from '../helpers/files';
import { haveData } from '../helpers/port';

const SIZE = [300, 250] as const;

describe('a place in a page', () => {
  const html = '<p>To make Rex come to life, get the <a href="http://www.petz.com/petzshop/demos.asp">Petz Player Plugin</a>.</p><EMBED src="Rex.ply" TYPE="application/x-PFM Plugin" width=300 height=250 units=pixels>';
  it('is found, and becomes one of today', () => {
    expect(sizeIn(html)).toEqual([300, 250]);
    expect(sizeIn('<p>nothing</p>')).toBeNull();
    const now = forToday(html);
    expect(now).toMatch(/^<p><\/p><canvas class="petz-live" width="300" height="250"/);
    expect(now).not.toMatch(/embed|plugin/i);
  });
});
it('CH-26: toys lie anywhere in the window but at its edges, where a pet that plays with them could not be seen', () => {
  for (const size of [400, 500, 600]) {
    const all = Array.from({ length: 300 }, (_, i) => placeFor(new Rng(i), [size, size])), [xs, ys] = [0, 1].map((k) => all.map((p) => p[k]!)) as [number[], number[]];
    expect([Math.min(...xs) >= 70, Math.max(...xs) <= size - 110, Math.min(...ys) >= 130, Math.max(...ys) <= size - 70]).toEqual([true, true, true, true]);
    expect([new Set(xs).size > 50, new Set(ys).size > 50]).toEqual([true, true]);
  }
  // (a window with no room for that has them in the middle of what there is)
  const [x, y] = placeFor(new Rng(1), [100, 100]);
  expect([x, y].every((n) => n >= 0 && n <= 60)).toBe(true);
});
it('CH-26: the hand is where the mouse is in the window, and else where the pet can come to it and be seen', () => {
  const size = [400, 400] as const;
  expect([[0, 0], [399, 399], [200, 10]].map(([x, y]) => handFor(x!, y!, size))).toEqual([[0, 0], [399, 399], [200, 10]]);
  expect([[-1, 200], [-900, -900], [400, 200], [2000, 3000], [200, -1]].map(([x, y]) => handFor(x!, y!, size))).toEqual([[70, 200], [70, 130], [330, 200], [330, 370], [200, 130]]);
  expect(handFor(-5, -5, [100, 100])).toEqual([50, 50]);
});
it('the files come out of the script as they went in', async () => {
  const files = new Map([['a', Uint8Array.of(1, 2, 3)], ['ö/b c', new Uint8Array(100_000).map((_, i) => i * i)], ['none', new Uint8Array()]]);
  expect(parted(joined(files))).toEqual(files);
  const text = new TextDecoder().decode(await writeArchive(files));
  expect(text).toMatch(/^var petzPet="[A-Za-z0-9+/=]+";\n$/);
  expect(await readArchive(text.slice(text.indexOf('"') + 1, text.lastIndexOf('"')))).toEqual(files);
});

it('of a .ply file is the last: files that were really put online have the pet once more for each look at the page before (OB-626)', () => {
  const pet = (n: number): [string, Uint8Array] => [n < 9 ? 'Old.pet' : 'New.PET', Uint8Array.of(n)], wall = (n: number): [string, Uint8Array] => {
    const b = new Uint8Array(60).fill(n);
    b.set([0x42, 0x4d]); b.set([8, 0, 0, 0, 0, 0], 28);
    return ['wallpaper', b];
  };
  const same = petInPly(writePly([pet(1), wall(1), pet(1), wall(1), pet(1), wall(1)]));
  expect(same).toEqual({ name: 'Old', pet: pet(1)[1], wallpaper: wall(1)[1] });
  expect(petInPly(writePly([pet(1), wall(1), pet(9), ['Clot_Hat.clz', Uint8Array.of(5)], wall(2)]))).toEqual({ name: 'New', pet: pet(9)[1], wallpaper: wall(2)[1] });
  // (one that was chosen without a wallpaper has not that of the one before)
  expect(petInPly(writePly([pet(1), wall(1), pet(9)]))).toEqual({ name: 'New', pet: pet(9)[1], wallpaper: null });
  expect(petInPly(writePly([wall(1)]))).toBeNull();
  expect(petInPly(Uint8Array.of(0, 112))).toBeNull();
});

describe.skipIf(!haveData)('a live pet', () => {
  const data = nodeData(), plys = haveData ? dataFiles(/^Templates\/.*\.ply$/) : [];
  let library: BreedLibrary, pal: any;
  beforeAll(async () => {
    setPainter((() => {}) as never);
    pal = gamePalette(await data.fetchJson('palette.json'));
    library = await BreedLibrary.load({ ...data, manifest: await data.fetchJson('manifest.json') } as never);
  });
  const read = (path: string) => petInPly(new Uint8Array(readFileSync(`public/data/${path}`)))!;

  it('of every sample page can be read, and has nobody\'s name with it', () => {
    expect(plys).toHaveLength(13);
    for (const path of plys) {
      const its = read(path), { petzinfo, thumbs } = readFile(petForPage(its.pet, library, pal), library, pal);
      expect(readPly(new Uint8Array(readFileSync(`public/data/${path}`)))).not.toBeNull();
      expect(its.wallpaper === null || isWallpaper(its.wallpaper)).toBe(true);
      expect([petzinfo.pregnancy, petzinfo.dependent_pet, petzinfo.ancestry.parent0, petzinfo.ancestry.parent1, petzinfo.ancestry.adopter.length, thumbs.length]).toEqual([null, null, null, null, 0, 1]);
    }
  });

  it('CH-26: is in the window for nearly all the time while nobody touches it', async () => {
    const { name, pet, wallpaper } = read('Templates/Golden_Live/_preview_/Scrappy.ply'), [w, h] = [400, 400], manifest = await data.fetchJson('manifest.json');
    const live = await LivePet.start({ manifest, fetchBuf: data.fetchBuf }, { size: [w, h], pet: petForPage(pet, library, pal), wallpaper, seed: 1, pace: GAME_PACE, onError: (e) => { throw e; } });
    withoutPixels((live as any).game.xstage);
    let seen = 0;
    const FRAMES = 3000;
    for (let i = 0; i < FRAMES; i++) {
      live.frame();
      const [l, t, r, b] = live.pet.pet.s.rect as unknown as [number, number, number, number];
      seen += Math.max(0, Math.min(r, w) - Math.max(l, 0)) * Math.max(0, Math.min(b, h) - Math.max(t, 0)) / Math.max(1, (r - l) * (b - t)) / FRAMES;
    }
    expect(seen, name).toBeGreaterThan(0.85);
  }, 120_000);

  // (a dog and a cat, if there is one)
  it('has all that it asks for, stands in the middle at first, and answers to the hand', async () => {
    const kinds = new Map<boolean, string>();
    for (const path of plys) { const dog = readFile(read(path).pet, library, pal).loadinfo.load_type === 1; if (!kinds.has(dog)) kinds.set(dog, path); }
    for (const [isDog, path] of kinds) {
      const { name, pet, wallpaper } = read(path), options = { name, pet: petForPage(pet, library, pal), wallpaper, size: SIZE, pace: GAME_PACE };
      const files = await filesForPet(data.fetchBuf, options);
      expect(files.get(PET)).toEqual(options.pet);
      expect(files.get(WALLPAPER) ?? null).toEqual(wallpaper);
      // (of the other kind's movements only what the game always looks at)
      expect([...files.keys()].filter((f) => f.startsWith(isDog ? 'Catz_4_Rez/BDT' : 'Dogz_4_Rez/BDT')).length).toBeLessThan(3);
      const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json'))), wrong: unknown[] = [], late: string[] = [], from = filesOf(files);
      let isOn = false;
      const live = await LivePet.start({ manifest, fetchBuf: (path) => { if (isOn) late.push(path); return from(path); } }, { ...options, seed: 7, onError: (e) => { wrong.push(e); } });
      isOn = true;
      const { rect } = live.pet.pet.s;
      expect(live.isDog).toBe(isDog);
      expect(Math.abs((rect[0]! + rect[2]!) / 2 - SIZE[0] / 2)).toBeLessThan(40);
      expect(live.pixels).toHaveLength(SIZE[0] * SIZE[1]);
      const sounds = new Set<string>(), seen = new Set<number>();
      for (let i = 0; i < 2500; i++) {
        if (i === 100) { live.move(SIZE[0] / 2, SIZE[1] / 2); live.press(SIZE[0] / 2, SIZE[1] / 2, 'left', false); }
        if (i > 100 && i < 300) live.move(SIZE[0] / 2 + i % 20, SIZE[1] / 2);
        if (i === 300) live.release(SIZE[0] / 2, SIZE[1] / 2, 'left');
        for (const e of live.frame() as any[]) if (e[2] === 'sound') sounds.add(String(e[3]));
        if (i % 50 === 0) seen.add(live.pixels.reduce((n, v) => Math.imul(n, 31) + v | 0, 0));
      }
      expect(wrong).toEqual([]);
      for (const path of late) expect(files.has(decodeURIComponent(path)), path).toBe(true);
      expect(sounds.size).toBeGreaterThan(0);
      expect(seen.size).toBeGreaterThan(10);
    }
  }, 300_000);
});
