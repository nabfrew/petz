import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Brain } from '@/sim/mind/brain';
import { Need } from '@/sim/mind/words';
import { startSession } from '../helpers/session';
import { haveData } from '../helpers/port';

const HAT = 'Blue Baseball Cap', BALL = 30, PURPLE = 105;

/** A thin pet with a hat and a dab of paint has its birthday. */
async function birthday(fixes: Record<string, boolean>): Promise<{ hats: number; painted: boolean; fat: number; before: number; age: number; bigger: boolean }> {
  const t = await startSession({ fixes });
  // (these can only be loaded once the engine is)
  const { dressForTest, loadClothesKit } = await import('../helpers/clothes'), { paintBall } = await import('@/sim/draw/paint');
  t.ob.goToAreaByName('Adoption Center');
  t.until(() => t.s.area === 'Adoption Center' && !!t.ob.run.adpt);
  const b = t.ob.run.adpt.loadPetz(3000 + t.ob.downloads.petz.findIndex((d: { display: string }) => d.display === 'Calico'), true, true) as Brain, d = b.pet.drawer as any;
  t.until(() => !b.behindDoor);
  await loadClothesKit(t.ob.io, HAT);
  dressForTest({ drawer: d }, [HAT]);
  paintBall(d, BALL, PURPLE);
  b.bio[Need.fatness]!.setVal(2);
  t.frames(1);
  const before = d.xb.fatness, age = b.bio[Need.age]!.getVal(), size = d.L.defaultScales[0];
  expect([d.L.clothing.flat.length + d.L.clothing.add.length, !!d.xb.recolored[BALL]]).toEqual([1, true]);
  b.sinceBirthday = 1209599;
  t.frames(1);
  return { hats: d.L.clothing ? d.L.clothing.flat.length + d.L.clothing.add.length : 0, painted: !!d.xb.recolored[BALL] && d.L.color[BALL] === PURPLE, fat: d.xb.fatness, before,
    age: b.bio[Need.age]!.getVal() - age, bigger: d.L.defaultScales[0] !== size };
}

describe.skipIf(!haveData)('a birthday', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('OB-184, OB-185: a pet keeps its clothes, its paint and its figure', async () => {
    const now = await birthday({ 'OB-184': true, 'OB-185': true });
    expect(now).toMatchObject({ hats: 1, painted: true, age: 6 });
    expect(now.before).toBeLessThan(50);
    expect(now.fat).toBe(now.before);
  }, 60000);
  it('in the original it loses them', async () => {
    expect(await birthday({})).toMatchObject({ hats: 0, painted: false, fat: 50, age: 6 });
  }, 60000);
});
