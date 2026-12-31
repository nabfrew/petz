// What single toys do differently from the original, each with its fix off and on, with the real game.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { moveAlpoToHere } from '@/sim/keeping/shelf';
import { Command } from '@/sim/session/menu-bar';
import { moveTo } from '@/sim/toys/moving';
import { stateOf } from '@/sim/toys/state';
import { FileMap, PrefixedStorage } from '@/platform/storage';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

const RULES = [['as in the original', PORT_RULES, false], ['fixed', APP_FIXES, true]] as const;

describe.skipIf(!haveData)('toys', () => {
  let g: TestSession, values: Map<string, string>, files: Record<string, FileMap>;
  const storage = (): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } } as never, '');
  const start = async (fixes: object, area: string): Promise<void> => {
    g = await startSession({ registry: storage(), files, fixes } as never);
    g.frames(5);
    if (g.s.area === area) return;
    g.ob.goToAreaByName(area);
    g.until(() => g.s.area === area);
    g.frames(10);
  };
  const toy = async (name: string, at: readonly [number, number]): Promise<any> => {
    await g.ob.run.loadToy(g.ob.io, name);
    const t = g.ob.run.makeToy(name, at);
    g.frames(30);
    return t;
  };
  const code = (t: any): any => g.ob.run.beh[t.id];
  const middle = (r: number[]): [number, number] => [Math.trunc((r[0]! + r[2]!) / 2), Math.trunc((r[1]! + r[3]!) / 2)];
  const click = (at: [number, number]): void => { const { run } = g.ob; run.move(...at); g.frames(3); run.press(...at, 'left'); g.frames(2); run.release(...at, 'left'); g.frames(40); };
  const drag = (from: [number, number], to: [number, number]): void => { const { run } = g.ob; run.move(...from); g.frames(3); run.press(...from, 'left'); g.frames(8); run.move(...to); g.frames(12); run.release(...to, 'left'); g.frames(40); };
  const pushes = (t: any): string[] => {
    const shown: string[] = [];
    for (const player of [t.player, code(t).large].filter(Boolean)) { const push = player.pushGroup.bind(player); player.pushGroup = (group: string) => { shown.push(group); push(group); }; }
    return shown;
  };

  beforeEach(() => { values = new Map(); files = { pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap() }; });
  afterEach(() => { vi.unstubAllGlobals(); });

  test.each(RULES)('OB-52: the flag comes to rest, and shows the pictures of the wind there is (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const t = await toy('Pirate Flag', [600, 300]), shown = pushes(t), wrong: string[] = [];
    let large = 0;
    for (let i = 0; i < 20_000; i++) {
      const before = shown.length;
      t.armed = true;
      code(t).update(g.ob.run, t);
      for (const group of shown.slice(before)) if (t.strip.commentIndex(group) < 0) wrong.push(group);
      if (t.strip.commentIndex('FlappingLarge') >= 0) large++;
    }
    expect(new Set(shown)).toContain('FlappingLarge');
    expect(new Set(wrong)).toEqual(fixed ? new Set() : expect.toSatisfy((names: Set<string>) => names.has('Resting') && names.has('FlappingLarge')));
    expect(large).toBeGreaterThan(0);
  }, 120_000);

  test.each(RULES)('OB-641: a bottle still sprays when the game was tidied up while its mist was in the air (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    let { run } = g.ob;
    const tidy = (): void => { expect(g.s.command(Command.cleanUp)).toBe(true); };
    const { deleteToy } = await import('@/sim/keeping/homes'), { shelfToys } = await import('@/sim/keeping/records');
    for (const [name, hasRoom] of [['Water Spray Bottle', false], ['Love Potion Bottle', true]] as const) {
      if (hasRoom) { for (const t of shelfToys(g.ob.case).slice(0, 4)) if (t) deleteToy(g.ob, run, t); g.frames(3); }
      const bottle = await toy(name, [600, 500]), mist = code(bottle).mist, inAir = (): boolean => run.area.includes(mist);
      const at = (): [number, number] => middle(bottle.rect);
      const spray = (): void => { run.move(...at()); g.frames(3); run.press(...at(), 'left'); g.frames(6); run.release(...at(), 'left'); g.frames(2); };
      expect(inAir()).toBe(false);
      spray();
      expect(inAir()).toBe(true);
      tidy();
      g.frames(3);
      expect([inAir(), run.beh[mist.id] !== undefined, mist.vars.in_case, !!mist.vars.delete]).toEqual([false, fixed, undefined, !fixed]);
      expect([!!bottle.vars.in_case, g.ob.case.s.vars.hosted.includes(mist)]).toEqual([hasRoom, false]);
      if (hasRoom) {                                                          // it is taken out of the case, somewhere else
        g.ob.goToAreaByName('Kitchen'); g.until(() => g.s.area === 'Kitchen');
        run = g.ob.run;
        moveAlpoToHere(g.ob, run, bottle);
        moveTo(bottle, [600, 500]);
      }
      g.frames(60);
      // it comes out again and is over by itself, as ever; without the fix nothing is seen (the original reads what is not there any more)
      spray();
      expect(inAir()).toBe(fixed);
      if (fixed) g.until(() => !inAir(), 200);
      g.frames(30);
      // and in the hand while the mist is there
      if (fixed) {
        spray();
        run.press(...at(), 'left'); g.frames(3);
        expect([run.vars.sUserGrab, inAir()]).toEqual([bottle, true]);
        tidy();
        g.frames(3);
        run.release(...at(), 'left'); g.frames(3);
      }
      // a bottle that goes for good takes it along
      g.ob.run.beh[bottle.id].setShouldIBeDeleted(run, bottle);
      g.frames(3);
      expect([run.beh[bottle.id], run.beh[mist.id], run.crib.includes(mist), inAir()]).toEqual([undefined, undefined, false, false]);
    }
  }, 120_000);

  test.each(RULES)('OB-160: a chest left open stands where it stood the next time (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const t = await toy('Treasure Chest', [600, 550]), ruby = await toy('Arrowhead', [300, 640]);
    const closed = [...t.rect];
    click(middle(code(t).part(t, 'LatchLoc')));
    expect(t.vars.eopen).toBe(2);
    drag(middle(ruby.rect), middle(code(t).part(t, 'ContainArea')));
    expect(t.vars.hosted.filter(Boolean)).toEqual([ruby]);
    const inside = [...ruby.rect];
    g.s.quit();
    await start(fixes, 'Family Room');
    const again = g.ob.run.toys.find((x: any) => x.toy === 'Treasure Chest');
    expect(again.vars.eopen).toBe(0);
    if (fixed) expect(again.rect).toEqual(closed); else expect(again.rect).not.toEqual(closed);
    expect(again.vars.hosted.filter(Boolean).map((x: any) => [x.toy, x.rect])).toEqual([['Arrowhead', inside]]);
    expect([...values.keys()].filter((key) => key.includes('Closed Rect'))).toEqual([]);
  }, 120_000);

  test.each(RULES)('OB-171: the car beeps the next time as it did before (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const cars = (): any[] => g.ob.run.toys.filter((x: any) => x.toy === 'Red Toy Car').sort((a: any, b: any) => a.sid - b.sid), beeps = (): number[] => cars().map((x) => code(x).beep);
    for (let i = 0; i < 4; i++) await toy('Red Toy Car', [300 + 100 * i, 600]);
    // (the same dice would give the same beeps again)
    for (const car of cars()) code(car).beep = (code(car).beep + 1) % 12;
    const before = beeps();
    g.s.quit();
    await start(fixes, 'Family Room');
    if (fixed) expect(beeps()).toEqual(before); else { expect(beeps()).toHaveLength(4); expect(beeps()).not.toEqual(before); }
  }, 120_000);

  test.each(RULES)('OB-173: moving the stick of the cat dancer swings the pom-pom (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const t = await toy('Yellow Cat Dancer', [600, 550]), { beat } = code(t);
    g.frames(30);
    expect(code(t).beat).toBe(beat);
    drag(middle(t.rect), [500, 450]);
    if (fixed) expect(code(t).beat).not.toBe(beat); else expect(code(t).beat).toBe(beat);
    // held up, the pom-pom drags the stick along
    const before = middle(t.rect), pom = t.vars.hosted[0], from = middle(pom.rect), was = code(t).beat;
    drag(from, [from[0] + 200, from[1]]);
    expect(middle(t.rect)[0]).toBeGreaterThan(before[0]);
    expect(code(t).beat).not.toBe(was);
  }, 60_000);

  test.each(RULES)('OB-54: the tortoise stands still in pictures that there are, whichever way it goes (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Wild West');
    const t = await toy('Desert Tortoise', [500, 600]), wrong: string[] = [];
    let stops = 0;
    for (const film of Object.values(code(t).films) as any[]) {
      const push = film.pushGroup.bind(film);
      film.pushGroup = (group: string) => { if (film.strip.commentIndex(group) < 0) wrong.push(group); if (group.endsWith('ToStand') && film === code(t).films.right) stops++; push(group); };
    }
    for (let i = 0; i < 20_000; i++) { t.armed = true; code(t).update(g.ob.run, t); if (i % 1000 === 0) t.rect = [450, 580, 550, 620]; }
    expect(stops).toBeGreaterThan(3);
    if (fixed) expect(wrong).toEqual([]); else expect(new Set(wrong)).toEqual(new Set(['WalkToStand']));
  }, 120_000);

  /** Puts a new light or ornament on a tree, that far from its middle. */
  const hang = async (tree: any, box: string, dx: number, dy: number): Promise<any> => {
    await g.ob.run.loadToy(g.ob.io, box);
    const { run } = g.ob, thing = run.dllNew(box, 1), [x, y] = middle(tree.rect);
    run.initToy(thing, true);
    run.moveToArea(thing);
    const w = thing.rect[2] - thing.rect[0], h = thing.rect[3] - thing.rect[1];
    thing.rect = [x + dx, y + dy, x + dx + w, y + dy + h];
    run.move(...middle(thing.rect));
    g.frames(1);
    code(thing).runClicksDropped(run, thing, null, null);
    g.frames(5);
    return thing;
  };
  const trees = (): any[] => g.ob.run.toys.filter((x: any) => x.toy === 'Xmas Tree').sort((a: any, b: any) => a.rect[0] - b.rect[0]);
  const hung = (): string[][] => trees().map((tree) => code(tree).hung.map((x: any) => x.q.toy));

  test.each(RULES)('OB-176: of two trees each has its own things on it the next time (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    await toy('Xmas Tree', [300, 450]);
    const tree = await toy('Xmas Tree', [750, 450]);
    await hang(tree, 'Xmas Light Box', 0, 40);
    await hang(tree, 'Xmas Ornament Box', 0, -10);
    expect(hung()).toEqual([[], ['Xmas Light Box', 'Xmas Ornament Box']]);
    for (let i = 0; i < 2; i++) {
      g.s.quit();
      await start(fixes, 'Family Room');
      if (fixed) expect(hung()).toEqual([[], ['Xmas Light Box', 'Xmas Ornament Box']]);
      else if (i === 0) expect(hung()).toEqual([['Xmas Light Box', 'Xmas Ornament Box'], []]);
    }
  }, 120_000);

  test('OB-176: what an older game has kept of a tree is on it, and then goes by the new way', async () => {
    await start(PORT_RULES, 'Family Room');
    await hang(await toy('Xmas Tree', [750, 450]), 'Xmas Light Box', 0, 40);
    g.s.quit();
    for (let i = 0; i < 2; i++) {
      await start(APP_FIXES, 'Family Room');
      expect(hung()).toEqual([['Xmas Light Box']]);
      expect([...values.keys()].filter((key) => key.includes('Tree ID') || key.includes('Tree 0'))).toEqual([]);
      g.s.quit();
    }
  }, 120_000);

  test.each(RULES)('OB-177: a tree takes no number of a toy that comes after it (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const tree = await toy('Xmas Tree', [500, 450]);
    for (let i = 0; i < 4; i++) await hang(tree, 'Xmas Light Box', -20 + 40 * (i % 2), 50 * (i >> 1));
    // (these are there from the start, and in front of the tree)
    const numbers = (): [string, number][] => g.ob.run.toys.filter((x: any) => x.cls !== 1 && x.toy !== 'Xmas Tree').map((x: any) => [x.toy, x.sid]).sort();
    const before = numbers();
    g.s.quit();
    await start(fixes, 'Family Room');
    if (fixed) expect(numbers()).toEqual(before); else expect(numbers()).not.toEqual(before);
    expect(before.some(([, number]) => g.ob.moreSids.has(number))).toBe(false);
    expect(hung()[0]).toHaveLength(4);
  }, 120_000);

  test.each(RULES)('OB-177: the Paint Can of the case, left in a room, is the same the next time (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    // (its number is the first there is; the mist of the spray bottle takes the first that is free)
    const { ob } = g, can = ob.case.s.vars.hosted.find((t: any) => t?.toy === 'Paint Can'), cans = (): any[] => g.ob.find('Back Yard').run.area.filter((t: any) => t.toy === 'Paint Can');
    ob.goToAreaByName('Back Yard');
    g.until(() => g.s.area === 'Back Yard');
    g.frames(10);
    moveAlpoToHere(ob, ob.run, can);
    can.rect = [500, 550, 560, 610];
    g.frames(30);
    expect(cans()).toEqual([can]);
    code(can).setColor(g.ob.run, can, 3);
    const about = (): unknown[] => cans().map((t) => [t.sid, g.ob.find('Back Yard').run.beh[t.id].paint.color]), before = about();
    expect(before).toEqual([[100, 3]]);
    g.s.quit();
    await start(fixes, 'Back Yard');
    if (fixed) expect(about()).toEqual(before); else expect(about()).toEqual([[expect.not.toSatisfy((n: number) => n === 100), 7]]);
  }, 120_000);

  test.each(RULES)('OB-580: pets learn of a new butterfly (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Back Yard');
    await toy('Flowers', [600, 600]);
    const told: unknown[] = [], praised: unknown[] = [], pet: any = { id: 'pet', rect: [0, 0, 1, 1], vars: {},
      pet: { brain: { learnAboutSprite: (thing: unknown) => { told.push(thing); }, reinforceAssociation: (about: any, good: boolean) => { praised.push(about.sp1, good); } } } };
    const { run } = g.ob, { area } = run;
    run.area = [pet];
    const butterfly = run.dllNew('Flowers', 1);
    try { run.initToy(butterfly, true); } finally { run.area = area; }
    expect([...told, ...praised]).toEqual(fixed ? [butterfly, butterfly, true] : [pet, pet, true]);
  }, 60_000);

  /** One light, the yellow one, on the wall. */
  const lightOnWall = async (): Promise<any> => {
    const box = await toy('Xmas Light Box', [300, 640]), [x, y] = middle(box.rect);
    drag([x + 8, y], [800, 200]);
    const light = g.ob.run.toys.find((t: any) => t.toy === 'Xmas Light Box' && t.cls);
    expect([light.vars.physical, light.vars.kind]).toEqual([false, 2]);
    return light;
  };
  test.each(RULES)('OB-174: lights blink, each at its own pace (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const light = await lightOnWall(), shown = pushes(light), lasted = (pace: number): number[] => {
      light.vars.pace = pace; light.vars.blink = 0;
      light.player.reset(true);
      shown.length = 0;
      const on: number[] = [];
      for (let i = 0; i < 400; i++) { const n = shown.length; light.armed = true; code(light).update(g.ob.run, light); if (shown.length > n && shown.at(-1) === 'BlinkOnA') on.push(i); }
      return on;
    };
    const slow = lasted(5), names = new Set(shown), fast = lasted(1);
    expect(names).toEqual(new Set(['BlinkOnA', fixed ? 'BlinkOffA' : 'BlickOffA']));
    if (fixed) expect(slow[1]! - slow[0]!).toBeGreaterThan(3 * (fast[1]! - fast[0]!)); else expect(slow[1]! - slow[0]!).toBe(fast[1]! - fast[0]!);
  }, 60_000);

  test.each(RULES)('OB-175: what a light was like is forgotten once it is there again (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    await lightOnWall();
    g.s.quit();
    const kept = (): string[] => [...values.keys()].filter((key) => /Light \d+'s/.test(key));
    expect(kept()).toHaveLength(3);
    await start(fixes, 'Family Room');
    const light = g.ob.run.toys.find((t: any) => t.toy === 'Xmas Light Box' && t.cls);
    expect([light.vars.physical, light.vars.kind, light.vars.saveable]).toEqual([false, 2, true]);
    expect(kept()).toHaveLength(fixed ? 0 : 3);
    // and it is kept once more
    g.s.quit();
    expect(kept()).toHaveLength(3);
  }, 60_000);

  test.each(RULES)('OB-170: a pet that takes a lump of coal out of the bag has that one (%s)', async (_what, fixes, fixed) => {
    await start(fixes, 'Family Room');
    const bag = await toy('Coal Bag', [600, 600]), [lump] = bag.vars.hosted, shown = pushes(lump);
    code(lump).size = 2;
    // (a pet holds it)
    stateOf(lump).holder = stateOf(lump).carrier = bag;
    code(lump).remInHostExtra(g.ob.run, lump, null, null);
    expect(shown).toEqual([fixed ? 'GrabbedC' : 'GrabbedA']);
  }, 60_000);
});

describe.skipIf(!haveData)('the Music Box', () => {
  test('plays the player\'s own tunes among its own, by their names', async () => {
    const { portAdapter } = await import('@play/port-adapter');
    const s = await (await portAdapter()).createSession({ rules: 'game', seed: 3, frames: 5000, pets: [{ breed: 'Poodle' }], toys: [{ toy: 'Music Box', at: [560, 560] }] } as never);
    const { ob } = s as unknown as { ob: any };
    for (let i = 0; i < 100; i++) { await s.prepare(); s.step(); }
    const { run } = ob, box = run.toys.find((t: any) => t.toy === 'Music Box'), code = run.beh[box.id];
    const chosen = (): Set<string> => { const all = new Set<string>(); for (let i = 0; i < 600; i++) { code.pickTune(run, box); all.add(code.tune.file); } return all; };
    const start = (file: string): string => { code.tune = { name: file.replace(/.*\/|\.\w+$/g, ''), file }; code.start(run, box); return ob.events.filter((e: any) => e[2] === 'sound_file').at(-1)[3][0]; };
    expect(chosen().size).toBe(17);
    ob.ownTunes = () => ['love at sea.mp3', 'Zebra.wav'];
    const all = chosen();
    expect(all.size).toBe(19);
    expect(all).toContain('Own tunes/love at sea.mp3');
    // the way the box itself goes through them, by what is written down
    expect(start('Own tunes/love at sea.mp3')).toBe('Own tunes/love at sea.mp3');
    expect(code.getLove(run, box)).toBe(true);
    expect(start('Own tunes/Zebra.wav')).toBe('Own tunes/Zebra.wav');
    expect(code.getLove(run, box)).toBe(false);
    // one that was removed meanwhile: the one after it
    ob.ownTunes = () => [];
    expect(start('Own tunes/love at sea.mp3')).toBe('Songz/LoveAccordian.wav');
    expect(start('Own tunes/Zebra.wav')).toBe('Songz/Blinky.wav');
  }, 200_000);
});

describe.skipIf(!haveData)('dogs and a toy', () => {
  test.each([['port', false], ['game', true]] as const)('OB-69: dogs dance to the Music Box (%s rules)', async (rules, fixed) => {
    const { portAdapter } = await import('@play/port-adapter');
    const s = await (await portAdapter()).createSession({ rules, seed: 3, frames: 5000, pets: [{ breed: 'Poodle' }], toys: [{ toy: 'Music Box', at: [560, 560] }] } as never);
    const step = async (): Promise<void> => { await s.prepare(); s.step(); };
    const { ob } = s as unknown as { ob: any };
    const isWellInside = (): boolean => { const rect = ob.allPets()[0]?.sprite.rect; return !!rect && rect[0] > 250 && rect[2] < 750; };
    for (let i = 0; i < 100 || !isWellInside(); i++) await step();
    const dog = ob.allPets()[0], box = ob.run.toys.find((t: any) => t.toy === 'Music Box'), { scripts, state } = ob.run.beh[box.id];
    dog.gm.updateGoals = () => {};
    dog.variant = dog.move = 0;
    dog.other = null;
    dog.about = box;
    dog.resetStack(0, 5);
    dog.newState(state);
    for (let i = 0; i < 60; i++) await step();             // (what it was doing ends first)
    expect(scripts.lendTo(ob.run, dog)).toBe(fixed);
    if (!fixed) return;
    // the dance that has frames of its own: up, round, and down again
    for (const action of [100_000, 100_001, 100_002]) dog.vm.pushStoredAction(action, -1);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) { await step(); if (dog.vm.nbs.frame >= 20_000) seen.add(dog.vm.nbs.frame); }
    expect(seen.size).toBeGreaterThan(20);
  }, 200_000);
});
