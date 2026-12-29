// The screen saver, its Slide Show and the Desktop: what is ours in them.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { Rng } from '@/core/random';
import { Streams } from '@/sim/context';
import { SlideShow, TITLE, TITLE_SIZE } from '@/sim/session/screen-saver';
import { NO_SCENE, ON_DESKTOP, SAVER, Stage } from '@/sim/stage/stage';
import { OPEN, SharpView } from '@/sim/stage/sharp-view';
import { EndOfGame, planSSBringProp } from '@/sim/mind/goals/screen-saver';
import { H, W } from '@/sim/stage/size';
import { PrefixedStorage } from '@/platform/storage';
import { adoptTwo } from '../helpers/adopting';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });
const BOTH: [string, boolean][] = [['on', true], ['off', false]];
const only = (id: `OB-${number}`, on: boolean): Fixes => ({ [id]: on });

describe('the Slide Show', () => {
  const show = (saved: string[], fixes: Fixes, seconds = 5, seed = 1): SlideShow => new SlideShow(saved, new Streams(new Rng(seed)).named('slides'), seconds, fixes);

  test.each(BOTH)('OB-462 %s: a photo larger than the screen', (_, on) => {
    const sizes: Record<string, [number, number]> = { 'large.bmp': [1024, 768] };
    for (let seed = 1; seed < 40; seed++) {
      const slide = show(['large.bmp'], only('OB-462', on), 5, seed).draw(1000, 800, 600, (name) => sizes[name] ?? null)!, [l, t, r, b] = slide.rect;
      if (slide.picture === TITLE) { expect([r - l, b - t]).toEqual([...TITLE_SIZE]); continue; }
      if (!on) { expect([r - l, b - t]).toEqual([1024, 768]); continue; }
      expect((r - l) / (b - t)).toBeCloseTo(4 / 3, 1);
      expect(l >= slide.frame && t >= slide.frame && r + slide.frame <= 800 && b + slide.frame <= 600).toBe(true);
    }
  });

  test('a photo that cannot be read is passed over', () => {
    for (let seed = 1; seed < 20; seed++) expect(show(['bad.bmp'], APP_FIXES, 5, seed).draw(1000, 800, 600, () => null)).not.toBeNull();
  });

  test.each(BOTH)('OB-570 %s: a key right after the mouse was nudged', (_, on) => {
    const s = show([], only('OB-570', on));
    expect([s.hears('move', 100, 100), s.hears('move', 101, 100), s.hears('key', 65)]).toEqual([false, false, on]);
    expect(s.hears('key', 65)).toBe(true);
  });

  test('each picture stays for so long, the space bar asks for the next, and a real movement ends it', () => {
    const s = show([], APP_FIXES, 5), at = (ms: number): boolean => s.draw(ms, 1000, 800, () => null) !== null;
    expect([at(1000), at(1100), at(5900), at(6200)]).toEqual([true, false, false, true]);
    expect([s.hears('key', 0x20), at(6300)]).toEqual([false, true]);
    expect([s.hears('move', 10, 10), s.hears('move', 13, 11), s.hears('move', 14, 13)]).toEqual([false, false, true]);
  });
});

describe('the stage without a scene', () => {
  const stage = (fixes: Fixes): Stage => new Stage(null, [0, 0, W, H], { fixes } as never), at = (x: number, y: number): number => y * W + x;

  test.each(BOTH)('OB-460 %s: the desktop where something was drawn on it', (_, on) => {
    const s = stage(only('OB-460', on)), desktop = new Uint8Array(W * H).fill(7);
    s.mode = ON_DESKTOP;
    s.fillStage(ON_DESKTOP, desktop);
    s.save[at(10, 10)] = 99;                                // (a toy that lies at the very back)
    s.fillSavePort([0, 0, 20, 20]);
    expect(s.save[at(10, 10)]).toBe(on ? 7 : 99);
  });

  test.each(BOTH)('OB-461 %s: what lies at the very back in the screen saver', (_, on) => {
    const s = stage(only('OB-461', on));
    s.mode = SAVER;
    s.noBackground = true;
    s.fillStage(SAVER);
    s.save[at(10, 10)] = 99;
    s.copySavePort([0, 0, 20, 20]);
    expect([s.port[at(10, 10)], s.port[at(5, 5)]]).toEqual([on ? 99 : NO_SCENE, NO_SCENE]);
  });

  test('the sharp picture is open where the plain one is, and nowhere else', () => {
    const palette = Array.from({ length: 256 }, () => [10, 20, 30] as [number, number, number]), picture = Uint8Array.from([OPEN, 5, 5, OPEN]);
    const alpha = (isOpen: boolean): number[] => [...new SharpView(1, palette, 2, 2, picture, isOpen).rgba].filter((_, i) => i % 4 === 3);
    expect([alpha(true), alpha(false)]).toEqual([[0, 255, 255, 0], [255, 255, 255, 255]]);
  });
});

describe.skipIf(!haveData)('in the game', () => {
  const start = async (fixes: Fixes, more = {}) => {
    const t = await startSession({ isDrawn: true, fixes, ...more });
    await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    t.until(() => !t.s.travelling && !t.s.modal);
    return t;
  };

  test.each(BOTH)('OB-571 %s: a garment that only hosts wear is chosen as the toy to bring', async (_, on) => {
    const { s, ob, until } = await start(only('OB-571', on));
    s.startSaver();
    until(() => ob.allPets().length > 0);
    const b = ob.allPets()[0], forHosts = ob.downloads.toyz.find((d: any) => { if (!d.module.startsWith('Clothes/')) return false; const t = ob.run.dllNew(d.name), is = t.away === null; ob.run.deleteAlpo(t); return is; });
    const all = ob.downloads.toyz;
    ob.downloads.toyz = [forHosts];
    b.setDrawPoint(-5000, 100);
    const plan = { status: 1, step: 1, sp1: null, brings: 1 } as never, tries = (): void => { for (let i = 0; i < 40; i++) planSSBringProp(b, plan); };
    b.enterBackyard = () => {};
    if (on) expect(tries).not.toThrow(); else expect(tries).toThrow(EndOfGame);
    ob.downloads.toyz = all;
  }, 60_000);

  test('the screen saver: nothing is written down of it, everybody is home again, and the game is as large as before', async () => {
    const { s, ob, frames, until, files } = await start(APP_FIXES);
    s.setDesk([1365, 768], [1365, 740]);
    s.checkpoint();
    const before = new Map([...files.pets].map(([n, b]) => [n, b.length])), from = s.area, out = ob.allPets().map((b: any) => b.pet.s.id).sort();
    expect(s.startSaver()).toBe(true);
    until(() => s.whole === 'saver');
    expect([s.size, s.pixels.length, s.isOpen]).toEqual([[1365, 768], 1365 * 768, false]);
    frames(2000);
    s.checkpoint();
    expect(ob.reg.get("Oberon's Area", '')).toBe(from);
    expect(new Map([...files.pets].map(([n, b]) => [n, b.length]))).toEqual(before);
    s.move(300, 300); frames(1);
    expect(s.whole).toBe(null);
    expect([s.area, s.size]).toEqual([from, [1024, 768]]);
    frames(200);
    expect(ob.allPets().map((b: any) => b.pet.s.id).sort()).toEqual(out);
    expect(s.petNames).toEqual(['Mimi', 'Tom']);
  }, 120_000);

  test('the Desktop is open where nothing of the game is, also after its size has changed, and leads back', async () => {
    const { s, ob, frames, until } = await start(APP_FIXES), from = s.area;
    s.setDesk([1365, 768], [1365, 740]);
    s.showSharp(2);
    s.command(11019);
    until(() => s.whole === 'desktop');
    frames(150);
    expect([s.size, s.isOpen, s.pixels.filter((c) => c === OPEN).length > 700_000, s.isOpenAt(-1, 0)]).toEqual([[1365, 740], true, true, true]);
    const [l, t, r, b] = ob.case.s.rect;
    expect(s.isOpenAt((l + r) >> 1, (t + b) >> 1)).toBe(false);
    const open = s.pixels.indexOf(OPEN), at = 4 * (2 * Math.floor(open / 1365) * 2730 + 2 * (open % 1365));
    expect(s.sharp!.rgba[at + 3]).toBe(0);
    // a photo has the plain colour of other photos where the page's desktop is
    ob.shl.lastPet = ob.allPets()[0].pet.s;
    s.camera(); frames(2);
    const photo: Uint8Array = ob.photoDib.bmp, from0 = new DataView(photo.buffer).getUint32(10, true), length = new DataView(photo.buffer).getUint32(34, true);
    expect(photo.subarray(from0, from0 + length).includes(OPEN)).toBe(false);
    expect(photo.subarray(from0, from0 + length).includes(0xf5)).toBe(true);
    s.setDesk([900, 700], [900, 660]);
    frames(5);
    expect([s.size, s.pixels.length, s.pixels.includes(OPEN)]).toEqual([[900, 660], 900 * 660, true]);
    for (const q of ob.allPets()) expect(q.pet.s.rect[0]).toBeLessThan(900);
    s.leaveWhole();
    until(() => s.whole === null);
    expect([s.area, s.size, s.isOpen]).toEqual([from, [1024, 768], false]);
  }, 120_000);

  test.each(BOTH)('CH-37 %s: toys on a Desktop that has become smaller', async (_, on) => {
    const { s, ob, frames, until } = await start({ ...APP_FIXES, 'CH-37': on });
    s.setDesk([1920, 1080], [1920, 1040]);
    s.command(11019);
    until(() => s.whole === 'desktop');
    await ob.run.loadToy(ob.io, 'Tug Toy');
    const toy = ob.run.makeToy('Tug Toy', [1800, 1000]), isSeen = (): boolean => toy.rect[0] < s.size[0] && toy.rect[1] < s.size[1];
    ob.run.moveToArea(toy);
    frames(60);
    expect(isSeen()).toBe(true);
    s.setDesk([1024, 768], [1024, 728]);
    frames(60);
    expect(isSeen()).toBe(on);
    // and when the Desktop was made smaller while the player was elsewhere
    s.setDesk([1920, 1080], [1920, 1040]);
    toy.rect = [1700, 900, 1750, 950];
    s.leaveWhole();
    until(() => s.whole === null);
    s.setDesk([1024, 768], [1024, 728]);
    s.command(11019);
    until(() => s.whole === 'desktop');
    frames(5);
    expect(isSeen()).toBe(on);
  }, 120_000);

  test.each(BOTH)('CH-37 %s: a toy that was let go outside the Playpen', async (_, on) => {
    const { s, ob, frames, until } = await start({ ...APP_FIXES, 'CH-37': on }), go = (name: string): void => { ob.goToAreaByName(name); until(() => s.area === name && !s.travelling); };
    go('Playpen');
    await ob.run.loadToy(ob.io, 'Tug Toy');
    const toy = ob.run.makeToy('Tug Toy', [500, 400]);
    ob.run.moveToArea(toy);
    toy.rect = [1074, 858, 1127, 903];
    go('Kitchen');
    go('Playpen');
    expect(toy.rect[0] < s.size[0] && toy.rect[1] < s.size[1]).toBe(on);
  }, 120_000);

  test('a game that was left on the Desktop begins there again, and leads home', async () => {
    const values = new Map<string, string>(), registry = new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null, getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');
    const first = await start(APP_FIXES, { registry });
    first.s.setDesk([1365, 768], [1365, 740]);
    first.s.command(11019);
    first.until(() => first.s.whole === 'desktop');
    first.frames(30);
    first.s.checkpoint();
    const { s, until } = await startSession({ isDrawn: true, fixes: APP_FIXES, registry, files: first.files });
    until(() => s.whole === 'desktop', 50);
    expect(s.whole).toBe('desktop');
    s.setDesk([1365, 768], [1365, 740]);
    s.frame(); s.frame();
    expect([s.isOpen, s.pixels.length, s.pixels.includes(OPEN)]).toEqual([true, 1365 * 740, true]);
    s.leaveWhole();
    until(() => s.whole === null);
    expect(s.area).toBe('Family Room');
  }, 60_000);

  test('its options, and after how many minutes it begins by itself (CH-30)', async () => {
    const { s, ob } = await startSession({ isDrawn: true, fixes: APP_FIXES });
    s.command(20012);
    const ui = await s.ui as any, { spec } = ui.model, blocks = JSON.stringify(spec.blocks);
    expect([spec.title, spec.buttons.map((b: any) => b.label)]).toEqual(['Screen Saver Options', ['OK', 'Cancel']]);
    for (const word of ['Showcase', 'Slide Show', 'Random', 'Display each picture for:', 'Petz 4 Sound Effects', 'Show Playpen Background']) expect(blocks).toContain(word);
    s.answer(ui.model.answer({ button: 1, values: { 3128: 1, 3123: '12', 3124: true, 3125: false, [-30]: 4 } }));
    expect([ob.ssv.mode, ob.ssv.seconds, !!ob.ssv.wallpaper, !!ob.ssv.sound, s.saverAfter]).toEqual([1, 12, true, false, 10]);
    s.startSaver();
    expect([s.showsSlides, s.whole]).toEqual([true, null]);
    s.slideHears('key', 65);
    expect(s.showsSlides).toBe(false);
  });

  test('CH-30 off: it never begins by itself', async () => {
    const { s, ob } = await startSession({ isDrawn: true, fixes: PORT_RULES });
    ob.reg.set('SSV Starts After', 5);
    expect(s.saverAfter).toBe(0);
  });
});
