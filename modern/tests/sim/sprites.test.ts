import { describe, expect, test } from 'vitest';
import * as ours from '@/sim/mind/sprites';
import type { Run, Sprite } from '@/sim/mind/sprites';
import { Dice, pet, scene, sprite, toy } from '../helpers/mind';

/** A room: a cat with a mouse toy in its mouth, a dog, a bowl of food, a closed box, a hole with a mouse, and the case with a ball in it. */
function room(size = 1) {
  const run = scene(new Dice(1));
  const cat = pet(run, 'cat', 100, 100), dog = pet(run, 'dog', 400, 500, {}, 2);
  const carried = toy('Mouse', 100, 100, { 2: 7 }), ball = toy('Ball', 200, 100, { 2: 1, 8: 30 }), food = toy('Food', 300, 300, { 12: 100 });
  const bowl = toy('Bowl', 300, 300, { 2: 5 }, { hosted: [food], eopen: 2 });
  const inBox = toy('Bone', 600, 300, { 2: 4 }), box = toy('Coal Bag', 600, 300, { 2: 45 }, { hosted: [sprite('x', 0, 0), inBox, null] });
  const shut = toy('Safe', 700, 300, {}, { hosted: [toy('Gem', 700, 300)], eopen: 0 });
  const mouse = sprite('mouse', 50, 50, { mouse: true, vars: { mouseState: 1 } });
  const flower = toy('Flowers', 800, 500, { 2: 33 }, { rooted: true }), gone = toy('Gone', 0, 0, {}, { delete: true });
  const stored = toy('Stored', 900, 500, { 2: 1 }), kase = sprite('case', 900, 600, { vars: { hosted: [stored, null], eopen: 3 } });
  const hat = sprite('hat', 10, 10, { vars: { clot: {} } }), prop = sprite('lamp', 5, 5);
  cat.sprite.vars!.held = carried;
  cat.sprite.vars!.heldSlot = [carried];
  run.area.push(ball, bowl, box, shut, mouse, flower, gone, hat, prop, kase);
  Object.assign(run, { case: { s: kase, size, inArea: () => true }, cursorRect: [7, 9, 7, 9] });
  const all: ours.Thing[] = [null, 'cursor', ...run.area, carried, food, inBox, stored];
  return { run: run as Run, cat, dog, all, ball, bowl, food, carried, stored, kase, mouse, flower, shut };
}
const names = (list: (Sprite | null)[]): (string | undefined)[] => list.map((s) => s?.id);

describe('what a pet can find', () => {
  test('toys lying about and in the mouths of pets; with "everywhere" also those in others', () => {
    const { cat } = room();
    expect(names(ours.getAllToys(cat))).toEqual(['Ball', 'Bowl', 'Coal Bag', 'Safe', 'Flowers', 'Mouse']);
    expect(names(ours.getAllToys(cat, true))).toEqual(expect.arrayContaining(['Food', 'Bone', 'Gem', 'Stored']));
    expect(names(ours.getAllToys(cat, false, null, null, true))).not.toContain('Flowers');
  });

  test('other pets, not itself', () => {
    const { cat, dog } = room();
    expect(ours.getOtherPetSprites(cat)).toEqual([true, [dog.sprite]]);
    expect(ours.getOtherPetSprites(cat, null, 0)).toEqual([false, []]);
  });

  test('what lies in a shut box or a mouse in its hole is out of reach, what a pet holds is not', () => {
    const { cat, shut, mouse, carried, ball, flower } = room();
    const out = (t: ours.Thing): boolean => ours.isSpriteInStrongContainer(cat, t);
    expect([shut.vars!.hosted![0]!, mouse, flower].map(out)).toEqual([true, true, true]);
    expect([carried, ball].map(out)).toEqual([false, false]);
  });

  test('a thing in the folded case is where the case is', () => {
    const { cat, stored, kase } = room(0);
    expect(ours.isSpriteInShelf(cat, stored)).toBe(true);
    expect(ours.getDistanceToSprite(cat, stored)).toBe(Math.round(Math.hypot(kase.rect[0] + 10 - 100, 500)));
  });
});

describe('is the faithful version\'s', () => {
  test('for everything in a room, the case open or folded', async () => {
    const port = await import('@port/spritesearch.js');
    const id = (x: unknown): unknown => (x && typeof x === 'object' && 'id' in x ? x.id : x);
    for (const size of [0, 1]) {
      const { run, cat, dog, all } = room(size);
      for (const b of [cat, dog]) for (const t of all) {
        for (const f of ['getDistanceToSprite', 'isSpriteInShelf', 'isSpriteInContainer', 'isSpriteInStrongContainer', 'getSpriteHoldingSprite', 'getWhatThisSpriteIsHolding'] as const) {
          expect(id(ours[f](b, t)), `${f} ${String(id(t))}`).toEqual(id(port[f](b, t)));
        }
        expect(ours.getSpeed(run, t)).toBe(port.getSpeed(run, t));
        for (const f of ['isPet', 'isMouse', 'isToy', 'isClot', 'isBasketLike'] as const) expect(ours[f](t), f).toBe(port[f](t));
        if (!t || t === 'cursor' || t === 'case') continue;
        expect(id(ours.hostSpriteOf(b, t))).toEqual(id(port.hostSpriteOf(b, t)));
        for (let i = 0; i < 40; i++) expect(ours.getAdj(t, i)).toBe(port.getAdj(t, i));
        for (const q of all) if (q && typeof q === 'object') expect(ours.getIsBehind(run, t, q)).toBe(port.getIsBehind(run, t, q));
      }
    }
  });

  test('for every way to search', async () => {
    const port = await import('@port/spritesearch.js');
    const { run } = room();
    const tests = (m: typeof ours): ours.Match[] => [new m.Match(), new m.PetzMatch(), new m.ToyzMatch(), new m.ClotMatch(), new m.MiceMatch(), new m.ChrzMatch(),
      new m.AdjMatch(0, [[2, 0, 1]]), new m.AdjMatch(2, [[0, 0, 6], [2, 0, 5]]), new m.AdjMatch(0, [[8, 2, 50], [0, 3, 0], [2, 1, 1]]), new m.AdjMatch(0, []), new m.AdjMatch(2, [])];
    tests(ours).forEach((match, i) => {
      const theirs = tests(port)[i]!;
      for (const flags of [0, 2, 4, 8, 16, 18]) for (const where of [null, 'case', ...run.area] as ours.Thing[]) {
        const a: Sprite[] = [], b: Sprite[] = [];
        const n = where ? ours.getHostList(where, a, match, flags, run) : ours.getHostList(ours.areaHost(run), a, match, flags, run);
        const m = where ? port.getHostList(where, b, theirs, flags, run) : port.getHostList(port.areaHost(run), b, theirs, flags, run);
        expect([n, names(a)], `${i} ${flags}`).toEqual([m, names(b)]);
      }
      expect(match.countMatch(run.area)).toBe(theirs.countMatch(run.area));
    });
  });
});
