import { beforeAll, describe, expect, test } from 'vitest';
import { BallzHeader, checkBdt, readRawFrame } from '@/sim/body/ballz-files';
import { Filmstrip } from '@/sim/body/filmstrip';
import { dataFile, dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

/** A strip of three frames 5 wide and 2 high; the first two are the group 'DoorA'. */
function strip(): Filmstrip {
  const flh = new ArrayBuffer(12 + 3 * 40), v = new DataView(flh), flm = new Uint8Array(3 * 16);
  v.setInt16(4, 3, true);
  [['DoorA', 0], ['', 4], ['LockA', 0]].forEach(([name, flags], i) => {
    const at = 12 + 40 * i;
    [10, 20, 15, 22].forEach((n, k) => v.setInt16(at + 2 * k, n + i, true));
    [...name as string].forEach((c, k) => v.setUint8(at + 16 + k, c.charCodeAt(0)));
    v.setUint32(at + 32, flags as number, true);
    v.setUint32(at + 36, 16 * i, true);
  });
  flm.set([1, 2, 3, 4, 5, 0, 0, 0, 6, 0xfd, 8, 9, 10]);
  return new Filmstrip('TEST', flh, flm.buffer);
}

describe('film strips', () => {
  test('groups are found by name and counted to their marked end', () => {
    const s = strip();
    expect([s.commentIndex('DoorA'), s.commentIndex('LockA'), s.commentIndex('Nope')]).toEqual([0, 2, -1]);
    expect(s.commentCount(0)).toBe(2);
    expect(s.commentCount(2)).toBe(1);                 // its end is not marked
    expect(s.bounds(-1)).toEqual([10, 20, 15, 22]);    // not started yet: the first frame
  });

  test('a picture is turned right way up, drawn without its transparent colour, cut at the edges, mirrored on demand', () => {
    const s = strip(), to = { W: 4, H: 3, img: new Uint8Array(12) };
    expect(s.pixels(0)).toEqual({ w: 5, h: 2, px: Uint8Array.of(6, 0xfd, 8, 9, 10, 1, 2, 3, 4, 5) });
    s.draw(to, 0, -1, 2);
    expect([...to.img]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 9, 10]);
    s.draw(to, 0, 0, -1, true);
    expect([...to.img.slice(0, 4)]).toEqual([5, 4, 3, 2]);
  });

  test.skipIf(!FOR_RELEASE || !haveData)('are the faithful version\'s, for every strip of the game', async () => {
    const port = await import('@port/filmstrip.js');
    const files = dataFiles(/\/FLH\/.*\.flh$/i);
    expect(files.length).toBeGreaterThan(500);
    for (const [k, f] of files.entries()) {
      const flm = f.replace('/FLH/', '/FLM/').replace(/\.flh$/, '.flm');
      if (!dataFiles(/\/FLM\//).includes(flm)) continue;
      const pixels = k % 20 === 0 ? dataFile(flm) : new ArrayBuffer(0);
      const a = new Filmstrip(f, dataFile(f), pixels), b = new port.Filmstrip(f, dataFile(f), pixels);
      expect(a.hdr, f).toEqual(b.hdr);
      for (const fr of a.hdr.frames) if (fr.comment) expect(a.commentCount(fr.index), f).toBe(b.commentCount(fr.index));
      if (k % 20) continue;
      const last = a.hdr.numFrames - 1;
      expect(a.pixels(last), f).toEqual(b.pixels(last));
      for (const mirror of [false, true]) {
        const [x, y] = [{ W: 60, H: 50, img: new Uint8Array(3000) }, { W: 60, H: 50, img: new Uint8Array(3000) }];
        a.draw(x, 0, -5, -7, mirror); b.draw(y, 0, -5, -7, mirror);
        expect(x.img, f).toEqual(y.img);
      }
    }
  });
});

describe.skipIf(!haveData)('ball files are read as the faithful version reads them', () => {
  let port: any;
  beforeAll(async () => { port = await import('@port/ballz_data.js'); });

  test('headers, and what a refused one says', () => {
    const outcome = (make: () => any): unknown => { try { const { ballSize, ...h } = make(); return { ...h }; } catch (e: any) { return [e.code, e.message]; } };
    const files = dataFiles(/\.bhd$/i);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(outcome(() => new BallzHeader(dataFile(f), f)), f).toEqual(outcome(() => new port.BallzHeader(dataFile(f), f)));
    expect(outcome(() => new BallzHeader(dataFile(files.find((f) => /_DOG_MBOX/.test(f))!), 'x'))).toEqual([9, expect.stringContaining('is 14 and should be 15')]);
  });

  test('frames, each in the group that has it', () => {
    const h = new BallzHeader(dataFile('Catz_4_Rez/BHD/CAT.bhd')), p = new port.BallzHeader(dataFile('Catz_4_Rez/BHD/CAT.bhd'));
    for (let f = 0; f < h.numFrames; f += 997) {
      expect(h.groupOf(f)).toBe(p.groupOf(f));
      const bdt = dataFile(`Catz_4_Rez/BDT/CAT${h.groupOf(f)}.bdt`);
      checkBdt(bdt);
      expect(readRawFrame(bdt, h.frameOffset[f]!, h.numBallz)).toEqual(port.readRawFrame(bdt, h.frameOffset[f], h.numBallz));
    }
    expect(() => h.groupOf(h.numFrames)).toThrow('out of range');
    expect(() => checkBdt(dataFile('Catz_4_Rez/BDT/CAT0.bdt').slice(0, -1))).toThrow('size');
  });
});
