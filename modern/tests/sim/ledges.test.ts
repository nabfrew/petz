// Ledges, and the numbers pets remember things by.
import { describe, expect, test } from 'vitest';
import { ALL, isScenery, numberOfScenery, numberOfThing } from '@/sim/mind/class-numbers';
import { Ledge, addLedge, deleteLedge, ledgeWithId, ledgesOf, newLedge, type LedgeScene } from '@/sim/rooms/ledges';
import type { Rect, Sprite } from '@/sim/mind/sprites';

describe('ledges', () => {
  const scene = (area: Sprite[] = []): LedgeScene => ({ sc: { ledges: [{ args: [1, 1] }, { args: [1, 0] }, {}] }, ledges: [[0, [0, 0, 10, 2]], [2, [5, 5, 9, 9]]], area, crib: [], vars: {} });

  test('pets sit on those that are for them; a moved one moves for toys too', () => {
    const run = scene(), [first, last] = ledgesOf(run) as [Ledge, Ledge];
    expect([first.forPets, last.forPets, last.idx]).toEqual([1, 0, 2]);
    first.setBounds([1, 2, 3, 4]);
    expect(run.ledges[0]![1]).toEqual([1, 2, 3, 4]);
    expect(ledgesOf(run)).toHaveLength(2);
  });

  test('one that is taken away leaves the pets, and only where it was', () => {
    const brain: any = { ledge: null, jumpedTo: null }, run = scene([{ pet: { brain } } as unknown as Sprite]), ledge = newLedge(run, [1, 1, 5, 2], true);
    addLedge(run, ledge);
    Object.assign(brain, { ledge, jumpedTo: ledgesOf(run)[0] });
    expect([ledge.idx, newLedge(run, [0, 0, 0, 0], false).idx, ledgeWithId(run, 1000) === ledge, ledgeWithId(run, null)]).toEqual([1000, 1001, true, null]);
    deleteLedge(run, ledge);
    expect([run.ledges.length, ledgesOf(run).length, ledgeWithId(run, 1000), brain.ledge, brain.jumpedTo === ledgesOf(run)[0]]).toEqual([2, 2, null, null, true]);
    expect(run.vars.deadLedges).toEqual({ 1000: [1, 1, 5, 2] });
  });

  test('a ledge that follows something else can be made from it, as the faithful version does with the case', () => {
    let at: Rect = [1, 1, 5, 2];
    class Follows extends (Ledge as unknown as new (rect: Rect, a: number, forPets: number) => object) { get rect(): Rect { return at; } set rect(_: Rect) { /* it has none of its own */ } }
    const ledge = new Follows([0, 0, 0, 0], 0, 1);
    at = [7, 7, 8, 8];
    expect(ledge.rect).toEqual([7, 7, 8, 8]);
  });
});

test('things have the numbers they have in what players saved', async () => {
  const port = await import('@port/classids.js' as string);
  expect(ALL).toEqual(port.ALL_CLASS_IDS);
  for (const name of ['Bone', 'Sheriff Vest', 'Dirt', 'Hole', 'Sheriff Hat', 'Nothing', undefined]) expect(numberOfThing(name), name).toBe(port.classId(name));
  for (const id of ['lair1', 'closet', 'adpt', 'hart', 'banner', 'case:door', 'RunAndSlide', 'window', 'toString']) {
    expect(isScenery(id)).toBe(Object.hasOwn(port.OWN, id));
    if (id !== 'toString') for (const at of ['Toy_Closet', 'Clothes_Closet', null]) expect(numberOfScenery(id, at), id).toBe(port.sceneClassId(id, at));
  }
});
