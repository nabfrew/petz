// The little pictures beside the places in the Go To menu (CH-39).
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { MenuItem } from '@/engine/menus';
import { bmp, MEADOW, ROOM, writeScene } from '@play/made-up-scenes';
import { FileMap } from '@/platform/storage';
import { showMenu } from '@/shell/menu-view';
import { readScene } from '@/sim/files/scene-file';
import { writeScene as writePlan } from '@/sim/files/scene-writer';
import { asIcon } from '@/sim/rooms/own-pictures';
import { madeUpPage } from '../helpers/page';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

describe.skipIf(!haveData)('the pictures of the places', () => {
  test('every place and command of the Go To menu has its own, in both of its menus', async () => {
    const t = await startSession(), menu = t.s.goToMenu(), items = menu.filter((i) => !i.separator);
    expect(items.filter((i) => !i.icon).map((i) => i.text)).toEqual([]);
    expect(items.map((i) => i.text)).toEqual(expect.arrayContaining(['Family Room', 'Wild West', 'Playscene Editor', 'Custom Scenes', 'Desktop', 'www.petz.com', 'Petz Publisher', 'Exit']));
    for (const { text, icon } of items) expect([icon!.w, icon!.h, icon!.rgba.length], text).toEqual([25, 25, 2500]);
    // the menu shows through what the pictures leave free; the Editor has the picture of Custom Scenes, as in the original, and no others are the same
    const looks = new Map(items.map((i) => [i.text, i.icon!.rgba.join()]));
    expect(menu.find((i) => i.text === 'Family Room')!.icon!.rgba[3]).toBe(0);
    expect(menu.find((i) => i.text === 'Wild West')!.icon!.rgba.filter((_, i) => i % 4 === 3).every((a) => a === 255)).toBe(true);
    expect(looks.get('Playscene Editor')).toBe(looks.get('Custom Scenes'));
    expect(new Set(looks.values()).size).toBe(items.length - 1);
    // (nothing leads anywhere there)
    expect(items.find((i) => i.sub)!.sub!.some((i) => i.icon)).toBe(false);

    const { pickArea } = await import('@/sim/session/go-to-menu');
    pickArea(t.ob, [10, 10]);
    t.s.frame();
    const ui = await t.s.ui;
    expect(ui?.kind === 'menu' && ui.items).toEqual(menu);
    expect(t.misspelt).toEqual([]);
  }, 120_000);

  test('a playscene of the player\'s has the icon it was given, or else the editor\'s; whatever it is called', async () => {
    const icon = (w: number, h: number): Uint8Array => { const file = bmp(w, h, () => 1); return asIcon(file)!; };
    const withIcon = (scene: Uint8Array, its: Uint8Array | null): Uint8Array => writePlan({ ...readScene(scene), icon: its });
    const huge = bmp(90, 80, () => 1).slice(14);                 // (not from here: larger than an icon may be)
    const scenes = new FileMap([['A.env', withIcon(writeScene(MEADOW), icon(20, 30))], ['Exit.env', withIcon(writeScene(ROOM), null)], ['Torn.env', withIcon(writeScene(ROOM), Uint8Array.of(1, 2, 3))], ['Vast.env', withIcon(writeScene(ROOM), huge)]]);
    const t = await startSession({ files: { pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap(), scenes } });
    const menu = t.s.goToMenu(), editors = menu.find((i) => i.text === 'Playscene Editor')!.icon, own = menu.find((i) => i.text === 'Custom Scenes')!.sub!;
    const of = (name: string): MenuItem['icon'] => own.find((i) => i.text === name)!.icon;
    expect(of('A')).toMatchObject({ w: 20, h: 30 });
    const [r, g, b, a] = of('A')!.rgba as unknown as [number, number, number, number];
    expect([g > r + 50, g > b + 50, a]).toEqual([true, true, 255]);   // (the green of the game's that is nearest)
    expect(of('Exit')).toBe(editors);
    expect(of('Torn')).toBe(editors);
    expect(of('Vast')).toMatchObject({ w: 32, h: 32 });
    expect(own.filter((i) => !i.separator && !i.icon).map((i) => i.text)).toEqual(['Add a Playscene...', 'Remove a Playscene']);
    expect(t.s.goToMenu().find((i) => i.text === 'Custom Scenes')!.sub![0]!.icon).toBe(own[0]!.icon);
  }, 120_000);
});

test('the words stand below each other, with a picture or without; and a menu without any has no room for them', async () => {
  const { root, globals } = madeUpPage(), icon = { w: 2, h: 1, rgba: new Uint8ClampedArray(8) };
  for (const [k, v] of Object.entries({ ...globals, innerWidth: 2000, innerHeight: 1500 })) vi.stubGlobal(k, v);
  const done = showMenu(root as never, [{ id: 1, text: 'A', icon }, { id: 2, text: 'B' }, { id: 0, text: '', separator: true }, { id: 3, text: 'C', sub: [{ id: 4, text: 'D' }] }], null);
  const rows = (): (string | undefined)[][] => root.querySelectorAll('.pz-menu-item').filter((b) => !b.classes.has('back')).map((b) => b.kids.map((k) => (typeof k === 'string' ? k : [...k.classes][0])));
  expect(rows()).toEqual([['pz-menu-icon', 'pz-menu-text'], ['pz-menu-icon', 'pz-menu-text'], ['pz-menu-icon', 'pz-menu-text']]);
  expect(root.querySelectorAll('.pz-menu-icon').map((el) => el.querySelectorAll('canvas').length)).toEqual([1, 0, 0]);
  await root.querySelectorAll('.pz-menu-item').find((b) => b.textContent === 'C')!.fire('click');
  expect(rows()).toEqual([['pz-menu-text']]);
  await root.querySelectorAll('.pz-menu-item').find((b) => b.textContent === 'D')!.fire('click');
  expect(await done).toBe(4);
});
