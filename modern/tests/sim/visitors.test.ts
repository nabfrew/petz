// Who visits the far places: made as the scene wants it, with a present or without, and gone when the player goes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fixes } from '@/core/fixes';
import { Goal, Need, Plan } from '@/sim/mind/words';
import { startSession } from '../helpers/session';
import { goalAt, planAt, same } from '../helpers/two-minds';
import { haveData } from '../helpers/port';

const CAT = ['Catz/Siamese', 'si-arabhost.lnz', 'BEvent_Cat_Si_arabhost.txt', '', 1] as const, DOG = ['Dogz/Mutt', 'mt-arabhost.lnz', 'BEvent_Dog_Mt_arabhost.txt', '', 0] as const;

describe.skipIf(!haveData)('the visitors of Arabia', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const inArabia = async (fixes: Fixes = {}): Promise<any> => {
    const g = await startSession({ pace: '4.0', fixes }), pets = await import('@/sim/rooms/visitor-pet');
    g.ob.goToAreaByName('Arabia');
    g.until(() => g.s.area === 'Arabia');
    const come = (dog: boolean): any => pets.invite(g.ob.run, { percent: (p: number) => p === 50 && dog, int: () => 0, range: (lo: number) => lo }, DOG, CAT);
    return { g, run: g.ob.run, come, pets };
  };

  it.each([[{}, false], [{ 'OB-493': true }, true]] as const)('the cat has the movements of a Siamese only when it is fixed: %j', async (fixes, has) => {
    const { come, g } = await inArabia(fixes), cat = come(false), { loadScpFor } = await import('@/sim/body/script-file');
    const io = g.ob.io ?? { fetchBuf: async (p: string) => (await fetch(`http://data.invalid/data/${p}`)).arrayBuffer(), manifest: g.ob.manifest };
    const [plain, own] = [await loadScpFor(io, 'Catz/Siamese/LNZ/SI.lnz', 1, false), await loadScpFor(io, 'Catz/Siamese/LNZ/SI.lnz', 1)];
    expect(own.actions.length).toBeGreaterThan(plain.actions.length);
    expect(cat.vm.scp?.actions.length ?? cat.vm.actions.filter(Boolean).length).toBe((has ? own : plain).actions.length);
  }, 180_000);

  it('comes in from outside, grown, passes through with what it brings, and is gone when the player leaves', async () => {
    const { g, run, come, pets } = await inArabia(), dog = come(true);
    expect([dog.petzinfo.female, dog.bio[Need.age].getVal(), dog.amIHostChar(), dog.noSave, dog.sprite.sid >= 3000]).toEqual([0, 100, true, true, true]);
    expect(dog.sprite.rect[2]).toBeLessThan(0);
    const ruby = pets.giveIt(run, dog, 'Ruby');
    pets.passThrough(dog, ruby, 'cursor');
    expect(dog.gm.activeGoalToken().goal).toBe(Goal.HostPassThrough);
    expect(dog.getControlSprite()).toBe(ruby);
    let went = false;
    pets.whenGone(dog, () => { went = true; });
    g.until(() => went, 4000);
    expect(run.area.includes(dog.sprite)).toBe(false);
    expect(run.toys.includes(ruby)).toBe(true);
  }, 180_000);
});

describe('a visitor on its way, against the faithful version', () => {
  it('has the same goal', async () => { expect([...(await same(800, (w, roll) => goalAt(w, roll, Goal.HostPassThrough))).fails]).toEqual([]); });
  it.each([['GoToOpenArea', 2], ['DropZone', 3]] as const)('follows the plan %s the same', async (name, steps) => {
    const { fails, seen } = await same(800, (w, roll) => planAt(w, roll, Plan[name], steps, (p) => { if (roll(2)) p.sp1 = w.b.controlSprite; }));
    expect([...fails]).toEqual([]);
    expect(seen).toContain('locomoteToPoint2');
  });
});
