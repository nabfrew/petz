// The rooms of the game: that each is there, and what our fixes change in them, each with and without its fix.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import type { TestSession } from '../helpers/session';
import type { Fixes } from '@/core/fixes';
import { startSession } from '../helpers/session';
import { Dice, pet, scene, toy } from '../helpers/mind';
import { haveData } from '../helpers/port';
import { Attr, Event, Occasion } from '@/sim/mind/words';

/** Draws that come out as told: percent always true, `int` the next of these, then 0. */
const dice = (...ints: number[]) => ({ percent: () => true, int: () => ints.shift() ?? 0, range: (lo: number) => lo });

describe.skipIf(!haveData)('the rooms', () => {
  let g: TestSession, shelves: any;
  const roomOf = (run: any): any => run.room;
  const start = async (fixes: Fixes = {}): Promise<void> => {
    g = await startSession({ pace: '4.0' });
    g.ob.fixes = fixes;
    shelves = await import('@/sim/keeping/shelf');
  };
  beforeAll(async () => { await start(); vi.unstubAllGlobals(); }, 60_000);
  afterEach(() => { vi.unstubAllGlobals(); });

  const go = (name: string): any => {
    if (g.ob.current.name === name) return g.ob.run;
    g.ob.goToAreaByName(name);
    g.until(() => g.s.area === name);
    g.frames(3);
    return g.ob.run;
  };
  /** Makes room in the case. */
  const free = (): number => { g.ob.case.s.vars.hosted[8] = null; return 8; };
  const inCase = (t: unknown): boolean => g.ob.case.s.vars.hosted.includes(t);
  /** Clicks on a place, as the scene's own code sees it. */
  const click = (run: any, id: string, [x, y]: readonly [number, number]): void => {
    Object.assign(run, { mouse: [x, y] });
    run.vars.sUserStop = -1;
    run.beh[id].click(run, run.props[id]);
    run.mouse = null;
  };
  const middle = ([l, t, r, b]: number[]): [number, number] => [(l! + r!) / 2, (t! + b!) / 2];

  test('are all there: a scene whose module does not load would only be a dead picture', async () => {
    await start();
    const { ROOMS } = await import('@/sim/rooms/rooms');
    const files = g.ob.areas.filter((a: any) => a.run && !a.run.user).map((a: any) => a.name.replaceAll(' ', '_'));
    expect(files.sort()).toEqual(Object.keys(ROOMS).sort());
    for (const { name, run } of g.ob.areas) {
      if (!run || run.user) continue;
      expect(roomOf(run), name).toBeInstanceOf(ROOMS[name.replaceAll(' ', '_')]!);
      const inFile = new Set(JSON.parse(readFileSync(`public/data/scenes/${name.replaceAll(' ', '_')}.json`, 'utf8')).sprites.map((s: { id: string }) => s.id));
      expect(Object.keys(run.kind.scenery).filter((id) => !inFile.has(id)), name).toEqual([]);
    }
  });

  for (const [room, guest] of [['Beach', 'crab'], ['Wild West', 'tortoise']] as const) {
    test.each([[true, 'stays'], [false, 'is deleted']])(`OB-250 ${room}: with the fix %s, the ${guest} in the case %s when the room is left`, async (fixed) => {
      await start({ 'OB-250': fixed });
      const run = go(room), toy = run.makeToy(guest === 'crab' ? 'Hermit Crab' : 'Desert Tortoise', [600, 600]);
      roomOf(run)[guest].set(toy);
      expect(roomOf(run).goingToys()).toContain(toy);
      shelves.moveAlpoToHost(g.ob.case, run, toy, free());
      expect(inCase(toy)).toBe(true);
      expect(roomOf(run).goingToys().includes(toy)).toBe(!fixed);
      roomOf(run).clear();
      expect(!!toy.vars.delete || !(toy.id in run.beh)).toBe(!fixed);
      // on the ground it goes, one way or the other
      const other = run.makeToy(guest === 'crab' ? 'Hermit Crab' : 'Desert Tortoise', [600, 600]);
      roomOf(run)[guest].set(other);
      roomOf(run).clear();
      expect(!!other.vars.delete || !(other.id in run.beh)).toBe(true);
    });
  }

  test.each([[true, ['Pirate Skull']], [false, []]])('OB-251: with the fix %s, the fifth treasure is %j', async (fixed, found) => {
    await start({ 'OB-251': fixed });
    const run = go('South Seas Island'), holes = (): any[] => run.area.filter((s: any) => s.toy === 'Hole' || s.vars?.adj?.[2] === 16), room = roomOf(run);
    for (const h of holes()) run.beh[h.id].setShouldIBeDeleted(run, h);
    g.frames(2);
    for (let y = 0; y < 400 && !holes().length; y += 20) room.bury(dice(500, y, 4));
    expect(holes()).toHaveLength(1);
    expect(holes()[0].vars.hosted.filter(Boolean).map((t: any) => t.toy)).toEqual(found);
  });

  test.each([[true, 0], [false, 1]])('OB-48: with the fix %s, a message bottle lies at the water', async (fixed) => {
    await start({ 'OB-48': fixed });
    const run = go('South Seas Island'), room = roomOf(run);
    room.dice = () => dice(0, 13, 40);
    room.bury = () => {};
    room.furnish();
    const { toy } = room.find, [, y] = middle(toy.rect);
    expect(toy.toy).toBe('Green Message Bottle');
    if (fixed) expect(y).toBeGreaterThan(600); else expect(y).toBeLessThan(250);
  });

  test.each([[true, [true, false]], [false, [true, true]]])('OB-252: with the fix %s, after the Kitchen\'s second window is opened it and the Family Room\'s are open: %j', async (fixed, open) => {
    await start({ 'OB-252': fixed });
    let run = go('Kitchen');
    expect(run.beh.windowB.open).toBe(false);
    click(run, 'windowB', middle(run.props.windowB.rect));
    expect([run.beh.windowA.open, run.beh.windowB.open]).toEqual([false, true]);
    run = go('Family Room');
    const family = run.beh.window.open;
    run = go('Kitchen');
    expect([run.beh.windowB.open, family]).toEqual(open);
    expect(run.beh.windowA.open).toBe(false);
  });

  test('OB-252: what an older game has saved for both counts until they are saved again', async () => {
    await start({ 'OB-252': true });
    let run = go('Kitchen');
    const { windowB: p } = run.props, key = `${p.vars.name} ${p.sid}'s Open`;
    go('Back Yard');
    for (const k of ['Window Kitchen B\'s Open', 'Window Family Room\'s Open']) g.ob.reg.delete(k);
    g.ob.reg.set(key, true);
    run = go('Kitchen');
    expect([run.beh.windowB.open, go('Family Room').beh.window.open]).toEqual([true, true]);
  });

  const wagon = (run: any): string[] => run.beh.wagonShelves.toys().map((t: any) => t.toy).sort();
  test.each([[true], [false]])('OB-178: with the fix %s, the wagon\'s shelves are the same ones when another number is free', async (fixed) => {
    await start({ 'OB-178': fixed });
    let run = go('Gypsy Circus');
    const all = wagon(run), hoop = run.beh.wagonShelves.toys().find((t: any) => t.toy === 'Gold Hoop');
    shelves.moveAlpoToHost(g.ob.case, run, hoop, free());                      // (out of one host into another: the wagon's is told)
    if (wagon(run).includes('Gold Hoop')) run.beh.wagonShelves.hostRemove(run, run.props.wagonShelves, hoop);
    const left = wagon(run);
    expect(left).toHaveLength(all.length - 1);
    go('Beach');
    g.ob.moreSids.add(run.props.wagonShelves?.sid ?? 3000);                    // as after an adoption: that number is taken
    for (let id = 3000; id < 3003; id++) g.ob.moreSids.add(id);
    run = go('Gypsy Circus');
    expect(wagon(run)).toEqual(fixed ? left : all);
  });

  test('OB-178: shelves saved under a number are taken over', async () => {
    await start({ 'OB-178': false });
    let run = go('Gypsy Circus');
    run.beh.wagonShelves.toys().slice(1).forEach((t: any) => { run.beh.wagonShelves.hostRemove(run, run.props.wagonShelves, t); });
    const left = wagon(run);
    expect(left).toHaveLength(1);
    go('Beach');
    g.ob.fixes = { 'OB-178': true };
    for (let id = 3000; id < 3003; id++) g.ob.moreSids.add(id);
    expect(wagon(run = go('Gypsy Circus'))).toEqual(left);
    go('Beach');
    expect(wagon(go('Gypsy Circus'))).toEqual(left);
  });

  test.each([[true], [false]])('OB-179: with the fix %s, a Paint Can and a chest in the wagon are as they were after a visit elsewhere', async (fixed) => {
    await start({ 'OB-179': fixed });
    let run = go('Gypsy Circus');
    for (const name of ['Paint Can', 'Treasure Chest', 'Ruby']) await run.loadToy(g.ob.io, name);
    const wagonOf = (r: any) => r.beh.wagonShelves, put = (t: any): void => { shelves.moveAlpoToHost(wagonOf(run), run, t, run.props.wagonShelves.vars.hosted.indexOf(null)); };
    const can = run.makeToy('Paint Can', [600, 600]), chest = run.makeToy('Treasure Chest', [600, 600]), ruby = run.makeToy('Ruby', [600, 600]);
    const colorOf = (t: any): number => run.beh[t.id].getColor(), before = colorOf(can), color = before === 3 ? 4 : 3;
    run.beh[can.id].setColor(run, can, color);
    chest.moveInside(run, ruby, null);
    expect(chest.vars.hosted.filter(Boolean)).toEqual([ruby]);
    put(can); put(chest);
    go('Beach');
    run = go('Gypsy Circus');
    const [canNow, chestNow] = ['Paint Can', 'Treasure Chest'].map((n) => wagonOf(run).toys().find((t: any) => t.toy === n));
    expect(chestNow.vars.hosted.filter(Boolean).map((t: any) => t.toy)).toEqual(fixed ? ['Ruby'] : []);
    expect(colorOf(canNow)).toBe(fixed ? color : before);
  });

  test('OB-492: a pet slides over the snow the way it looks', async () => {
    const { slideOn } = await import('@/sim/rooms/slide');
    const slid = (rotation: number, fixed: boolean): number[] => {
      let at = [500, 500];
      const b = { sprite: {}, pet: { run: { session: { fixes: { 'OB-492': fixed } } } }, noted: 1, number2: 20, number3: rotation - 128 < -128 ? rotation + 128 : rotation - 128,
        getSpriteLocation1: () => at, setDrawPoint: (x: number, y: number) => { at = [x, y]; } };
      slideOn(b as never);
      return [at[0]! - 500, at[1]! - 500];
    };
    // 0: towards us, -64: to the right, 64: to the left, 128: away
    expect([0, -64, 64, 128].map((r) => slid(r, true).map((n) => Math.round(n / 20) + 0))).toEqual([[0, 1], [1, 0], [-1, 0], [0, -1]]);
    expect(slid(-64, false)).toEqual([Math.trunc(20 * Math.cos(64)), Math.trunc(20 * Math.sin(64))]);
  });

  test.each([[true], [false]])('OB-490: with the fix %s, whether a carrot in the snow makes a pet want to see the snowman', async (fixed) => {
    const { wantsToSeeSnowman } = await import('@/sim/rooms/goals');
    const run = scene(new Dice(1), [], { 'OB-490': fixed });
    const b = pet(run, 'cat', 100, 100, { babyId: -1, getIsNewborn: () => false, getIsInfant: () => false, shl30: () => 1, getPetBiorhythm2: () => 40, isSpriteInStrongContainer1: () => false });
    const wants = (kind: number): boolean => wantsToSeeSnowman(b, Occasion.event, Event.sight, toy('thing', 200, 100, { [Attr.kind]: kind }), null) !== null;
    expect([0x2e, 0x2f, 0x30].map(wants)).toEqual([fixed, fixed, false]);
  });
});
