// Where a body's balls are, against the faithful version for every breed, and what holds without it.
import { beforeAll, describe, expect, test } from 'vitest';
import { APP_FIXES, isOn } from '@/core/fixes';
import { HEAD_AREAS } from '@/sim/looks/body-parts';
import type { BodyState } from '@/sim/body/body-state';
import { copyBodyState } from '@/sim/body/body-state';
import { STRIDE, X, Y, Z } from '@/sim/body/ballz-files';
import { asCurrent } from '@/sim/toys/pet-goals';
import { dataFiles, dataFile } from '../helpers/files';
import { ballState, bdt, dice, ourBody, petFiles, portBody, someState } from '../helpers/every-body';
import { FOR_RELEASE, haveData } from '../helpers/port';

const bodyFiles = (): string[] => [...petFiles(), ...dataFiles(/^(Petz_4_Rez|Toyz\/[^/]+)\/LNZ\/.*\.lnz$/i)];

/** A dog that stands and one that does something, for looking at one thing at a time. */
const DOG = 'Dogz/Labrador/LNZ/LR.lnz', CAT = 'Catz/Calico/LNZ/CA.lnz';
const none = [-1, -1, -1, -1, -1];
const standing = (frame: number, more: Partial<BodyState> = {}): BodyState => ballState({ frame, pet_scale: 256, ball_scale: 256, diff_a: [...none], diff_b: [...none], after_tilt_fixed: true, ...more });

describe.skipIf(!haveData)('a body', () => {
  test('gets bigger with its scale, and its balls with theirs', () => {
    const { body } = ourBody(CAT), wide = (s: BodyState): number => { const [l, , , r] = body.getCartesian(s).bbox as [number, number, number, number]; return r - l; };
    const [one, two] = [wide(standing(0, { rot: 64 })), wide(standing(0, { rot: 64, pet_scale: 512, ball_scale: 512 }))];
    expect(two / one).toBeGreaterThan(1.8);
    const small = body.getCartesian(standing(0)).radii[0]!, big = body.getCartesian(standing(0, { ball_scale: 512 })).radii[0]!;
    expect(Math.abs(big - 2 * small)).toBeLessThanOrEqual(1);
  });

  test('turned by half a turn it is seen from behind', () => {
    const { body, looks } = ourBody(DOG), { head, butt } = looks.keyBalls;
    const nearer = (rot: number): boolean => { const { balls } = body.getCartesian(standing(0, { rot })); return balls[head]![2]! < balls[butt]![2]!; };
    const facing = body.movements.frame(0).facing!;
    expect(nearer(64 + facing > 128 ? facing - 192 : 64 + facing)).toBe(!nearer(facing - 64 < -128 ? facing + 192 : facing - 64));
  });

  test('its head turns about the neck and leaves the rest where it is', () => {
    const { body, looks } = ourBody(DOG), still = body.getCartesian(standing(0)).balls, turned = body.getCartesian(standing(0, { head: [40, 0, 0] })).balls;
    const moved = still.map((b, i) => [b, turned[i]!].map((p) => p.slice(0, 3).join()).reduce((a, c) => (a === c ? '' : 'moved')) !== '').flatMap((m, i) => (m ? [i] : []));
    expect(moved).toContain(looks.keyBalls.nose);
    expect(moved.filter((i) => !HEAD_AREAS.has(body.area(i)))).toEqual([]);
  });

  test('longer legs lift the body off its feet', () => {
    const { body, looks } = ourBody(DOG), y = (leg: number[], ball: number): number => body.getCartesian(standing(0, { leg })).balls[ball]![1]!;
    expect(y([30, 30], looks.keyBalls.chest)).toBeLessThan(y([0, 0], looks.keyBalls.chest));
    expect(y([30, 30], 12)).toBe(y([0, 0], 12));
  });

  test('a group of added balls grows out of the body by and by', () => {
    const f = petFiles().find((p) => ourBody(p).looks.addBalls.some((b) => b.addGroup === 1 && b.sizeBaseBall < 0))!, { body, looks } = ourBody(f);
    const ball = body.nb + looks.addBalls.findIndex((b) => b.addGroup === 1 && b.sizeBaseBall < 0);
    const size = (percent: number): number => { body.morphAddedBallz(1, percent, false); body.invalidateCache(); return body.base[ball]!; };
    const sizes = [0, 25, 50, 100].map(size);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect([sizes[0], sizes[3]]).toEqual([0, looks.addBalls[ball - body.nb]!.ballSize]);
  });

  test('is drawn from the back to the front', () => {
    const { body } = ourBody(CAT), [{ balls, total }] = body.display(standing(0, { rot: 30 })), depths = body.order.slice(0, total).map((i) => balls[i]![2]!);
    // (but the eyes after the head, and the tongue after the jaw)
    const wrong = depths.filter((z, i) => i > 0 && z > depths[i - 1]!).length;
    expect(wrong).toBeLessThanOrEqual(6);
    expect(new Set(body.order.slice(0, total)).size).toBe(total);
  });

  test('the same state is not worked out twice, and one number is enough to make another', () => {
    const { body } = ourBody(CAT), a = body.getCartesian(standing(5));
    expect(body.getCartesian(standing(5))).toBe(a);
    for (const other of [{ tick: 1 }, { lids: [0, 9] }, { diff_norot: [false, false, false, false, true] }] as Partial<BodyState>[]) expect(body.getCartesian(standing(5, other))).not.toBe(a);
  });

  test('its places and sizes are to be had in fractions of a pixel too, next to the whole ones', () => {
    const off: number[] = [], far: number[] = [];
    for (const f of petFiles()) {
      const { body, looks, frames } = ourBody(f), d = dice(3);
      for (let i = 0; i < 12; i++) {
        const s = someState(looks, frames, d), fine = body.finePose(s), whole = body.getCartesian(s);
        whole.radii.forEach((r, b) => { off.push(fine.radii[b]! - r); });
        whole.balls.forEach((p, b) => { if (p[0] !== 0x5000) for (let k = 0; k < 3; k++) far.push(fine.balls[b]![k]! - p[k]!); });
      }
    }
    const least = (list: number[]): number => list.reduce((a, b) => Math.min(a, b)), most = (list: number[]): number => list.reduce((a, b) => Math.max(a, b));
    // (a ball that is as large as another one is rounded together with that)
    expect([least(off) >= 0, most(off) < 2]).toEqual([true, true]);
    // Whole places were rounded down up to five times, and turned by a sine in whole 256ths.
    expect([least(far) > -3, most(far) < 5]).toEqual([true, true]);
    expect(far.reduce((a, b) => a + b) / far.length).toBeGreaterThan(0.5);
  }, 60_000);
});

describe.skipIf(!haveData)('OB-41: a pet glides from one pose to the next while its tail wags', () => {
  /** A cat's tail begins to wag at this frame. */
  const WAG = 9433;
  // The same pose before and after, so that only the layer can move anything.
  const wag = (blend_pct: number): BodyState => standing(0, { blend_frame: 0, blend_pct, diff_a: [WAG, -1, -1, -1, -1], diff_b: [WAG + 3, -1, -1, -1, -1] });
  const reach = (fixed: boolean, percent: number): number => {
    const { body } = ourBody(CAT);
    body.layersGlide = fixed;
    const still = body.getCartesian(standing(0)).balls, now = body.getCartesian(wag(percent)).balls;
    return now.reduce((most, p, i) => Math.max(most, Math.abs(p[0]! - still[i]![0]!) + Math.abs(p[1]! - still[i]![1]!)), 0);
  };
  test('as it was: the tail jumps to rest for as long as that takes', () => {
    expect([reach(false, 0) > 5, reach(false, 1), reach(false, 50), reach(false, 99)]).toEqual([true, 0, 0, 0]);
  });
  test('fixed: it comes into its movement by and by', () => {
    const [a, b, c, all] = [reach(true, 10), reach(true, 50), reach(true, 90), reach(true, 0)] as [number, number, number, number];
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(c).toBeLessThanOrEqual(all);
  });
  test('is in the game', () => { expect(isOn(APP_FIXES, 'OB-41')).toBe(true); });
});

describe.skipIf(!FOR_RELEASE || !haveData)('a body, as the faithful version has it', () => {
  let port: any;
  beforeAll(async () => { port = { ...await import('@port/lnz.js'), ...await import('@port/pose.js') }; });
  const both = (f: string) => ({ ...ourBody(f), its: portBody(f, port) });

  test('its frames, changed for the build, and the way it faces in them', () => {
    for (const f of petFiles()) {
      const { body, its, frames } = both(f), d = dice(1);
      for (let i = 0; i < 30; i++) {
        const [first, count] = frames[i % frames.length]!, n = first + d.int(0, count - 1), a = body.movements.frame(n), b = its.rawFrame(n), m = first + d.int(0, count - 1);
        expect([...a.balls], `${f} ${n}`).toEqual(b.balls.flatMap((x: number[]) => x.slice(0, STRIDE)));
        expect([a.flags, a.sizes]).toEqual([b.hdr[6] & 0xffff, b.mods]);
        expect(body.movements.turnBetween(n, m) + 0).toBe(its.checkAlignment(n, m) + 0);
      }
    }
  }, 120_000);

  test('its balls, their order and their shade, in all kinds of states', () => {
    const files = bodyFiles();
    expect(files.length).toBeGreaterThan(50);
    for (const [k, f] of files.entries()) {
      const { looks, body, its, frames } = both(f), d = dice(k);
      const look = (s: BodyState, why: string): void => {
        const t = copyBodyState(s), a = body.display(s)[0], b = its.display(t)[0];
        expect(a.balls, why).toEqual(b.balls.map((x: number[]) => x.slice(0, 6)));
        expect([a.radii, a.bbox, a.total, a.depth, s.after_tilt, s.bounds], why).toEqual([b.radii, b.bbox, b.total, b.depth, t.after_tilt, t.bounds!.slice(0, 4)]);
        expect([body.order, body.shade], why).toEqual([its.order, its.shade.map((n: number) => n + 0)]);   // (-0 is 0)
      };
      const states: BodyState[] = [];
      for (let i = 0; i < 30; i++) {
        const s = someState(looks, frames, d);
        states.push(copyBodyState(s));
        look(s, `${f} ${i}`);
        // one of the last ones again
        const again = states[Math.max(0, i - d.int(0, 5))]!;
        look(copyBodyState(again), `${f} ${i} again`);
        if (d.chance(0.2)) { const fat = d.int(0, 100); body.setFatness(fat); its.setFatness(fat); for (const x of [body, its]) x.invalidateCache(); }
        if (d.chance(0.3)) { const g = d.int(1, 6), p = d.int(0, 4) * 25; body.morphAddedBallz(g, p, false); its.morphAddedBallz(g, p, false); for (const x of [body, its]) x.invalidateCache(); }
        if (d.chance(0.05)) for (const x of [body, its]) x.reloadLinezFile();
        expect([body.morph, body.addActive, body.base, body.fat, body.rezorder]).toEqual([its.morph, its.addActive, its.base, its.fat, its.rezorder]);
      }
    }
  }, 180_000);

  test('the movements a toy brings, and gives back', () => {
    const OWN = 'Toyz/Music_Box', header = dataFile(`${OWN}/BHD/_DOG_MBOX_H1.bhd`), f = petFiles().find((p) => p.startsWith('Dogz'))!, { body, its } = both(f);
    expect(() => body.borrowFrames(header, [], '_DOG_MBOX_H1')).toThrow('Verison');
    expect(() => its.loadDownloadedFrames(header, null, {}, [], `${OWN}/_DOG_MBOX_H1.bhd`)).toThrow('Verison');
    // ours takes it at its word that nothing but the version is old (OB-69): the dog begins as it stands, and no ball ever jumps
    const dancer = both(f).body;
    dancer.borrowFrames(asCurrent(header), [dataFile(`${OWN}/BDT/_DOG_MBOX_H10.bdt`)], '_DOG_MBOX_H1');
    for (let n = 20_000, before = dancer.movements.frame(1).balls; n < 20_032; n++) {
      const { balls } = dancer.movements.frame(n);
      let most = 0;
      for (let i = 0; i < balls.length; i += STRIDE) for (const k of [X, Y, Z]) most = Math.max(most, Math.abs(balls[i + k]! - before[i + k]!));
      expect(most, `frame ${n}`).toBeLessThan(150);
      before = balls;
    }
    expect(() => dancer.movements.frame(20_032)).toThrow('none of the movements');
    // (the game's only file of that kind is one it refuses; so these are the dog's own, with other numbers)
    const own = dataFile('Dogz_4_Rez/BHD/DOG.bhd').slice(0);
    new DataView(own).setUint32(8, 500_000, true);
    body.borrowFrames(own, [dataFile('Dogz_4_Rez/BDT/DOG0.bdt')], 'x');
    its.loadDownloadedFrames(own, null, { dir: 'Dogz_4_Rez', prefix: 'DOG' }, [], 'x');
    expect([body.movements.has(500_003), body.movements.isBorrowed(500_003), body.movements.isBorrowed(3)]).toEqual([true, true, false]);
    expect([...body.movements.frame(500_003).balls]).toEqual([...body.movements.frame(3).balls]);
    expect(body.libs.map((l) => l.g0)).toEqual(its.libs.map((l: any) => l.g0));
    body.movements.giveBack();
    expect([body.movements.has(500_003), body.libs.length]).toEqual([false, 1]);
    // a body that is in the middle of one plays it to its end, until others come
    expect(body.movements.frame(500_003).balls.length).toBeGreaterThan(0);
    expect(() => body.movements.frame(700_003)).toThrow('none of the movements');
    const others = own.slice(0);                    // (a file is read once: it never changes)
    new DataView(others).setUint32(8, 600_000, true);
    body.borrowFrames(others, [], 'y');
    expect(() => body.movements.frame(500_003)).toThrow('none of the movements');
  });
});
