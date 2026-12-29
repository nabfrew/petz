// CH-07: the camera and pets that cannot be seen (src/sim/session/photo.ts).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES } from '@/core/fixes';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

describe.skipIf(!haveData)('a photo', () => {
  test.each([[false], [true]])('CH-07 (%s): of a pet below the window is none, unless another can be seen', async (changed) => {
    const t = await startSession({ isDrawn: true, fixes: { ...APP_FIXES, 'CH-07': changed } }), { s, ob } = t;
    ob.goToAreaByName('Adoption Center');
    t.until(() => s.area === 'Adoption Center' && !!ob.run.adpt);
    for (const i of [0, 1]) {
      ob.run.adpt.pick = i;
      const b = ob.run.adpt.loadPetz(3000 + i, true);
      t.until(() => !b.behindDoor);
    }
    ob.pushRequest(4);
    t.frames(1);
    for (const n of ['Mimi', 'Tom']) { s.answer([n, 'Player']); s.answer(true); }
    t.until(() => s.area !== 'Adoption Center' && !s.travelling && !s.modal);
    const sprites = ['Mimi', 'Tom'].map((n) => ob.adopted.find((e: any) => e.name === n).brain.pet.s), bottom: number = ob.banner.s.rect[1];
    const put = (sprite: any, top: number): void => { sprite.rect = [400, top, 520, top + 80]; };
    const take = async (): Promise<number> => {
      const { takePhoto } = await import('@/sim/session/photo');
      ob.photo = ob.photoDib = null; ob.dlg.photoOpen = 0;
      const asked = [...takePhoto(ob, 0) as Iterable<any>];
      return asked.length;
    };
    t.until(() => ob.run.area.includes(ob.banner.s));
    expect(bottom).toBeLessThan(768);
    // one is out of sight, and is the one the player had to do with last
    put(sprites[0], bottom); put(sprites[1], bottom - 200);
    ob.shl.lastPet = sprites[0];
    expect(await take()).toBe(0);
    expect(ob.photo).not.toBeNull();
    expect(ob.shl.lastPet === sprites[1]).toBe(changed);
    // both are
    put(sprites[1], bottom + 10);
    expect(await take()).toBe(changed ? 1 : 0);
    expect(ob.photo === null).toBe(changed);
    // only the empty room around it is still inside the window
    const [l, , r] = ob.adopted.find((e: any) => e.name === 'Mimi').brain.pet.vm.nbs.bounds, WIDE = r - l;
    const across = (left: number): void => { sprites[0].rect = [left, 300, left + WIDE, 400]; };
    across(1 - WIDE);
    expect(await take()).toBe(changed ? 1 : 0);
    expect(ob.photo === null).toBe(changed);
    // half of it is
    across(-Math.trunc(WIDE / 2));
    expect(await take()).toBe(0);
    expect(ob.photo).not.toBeNull();
  });
});
