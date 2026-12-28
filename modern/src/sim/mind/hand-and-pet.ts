// Small things that the hand's modules about pets share.
import type { Draws } from '@/sim/context';
import { atanAngle, normAngle, xround } from '@/sim/math/petmath';
import type { HandledPet } from './brain';
import { attributeOf, CURSOR, type Point, type Thing } from './sprites';
import { Attr, Kind } from './words';

export const handAt = (b: HandledPet): Point => b.getSpriteLocation1(CURSOR);
export const isBrush = (thing: Thing): boolean => attributeOf(thing, Attr.kind) === Kind.brush;
export const distance = ([x, y]: Point, [x0, y0]: Point): number => xround(Math.sqrt((x - x0) ** 2 + (y - y0) ** 2));
/** The way from one point to another as pets turn, -128 to 128; 0 when they are the same. */
export const angleFrom = ([x0, y0]: Point, [x, y]: Point): number => (x === x0 && y === y0 ? 0 : normAngle(atanAngle(y0 - y, x0 - x) + 64));
/** One of them; one alone without drawing. */
export const pickOne = (dice: Draws, list: readonly number[]): number => (list.length === 1 ? list[0]! : list[dice.int(list.length)]!);
export const say = (b: HandledPet, dice: Draws, sounds: readonly number[]): void => { b.mapAndPlayPetSound(pickOne(dice, sounds)); };
/** The middle of its rectangle moves by so much. */
export function moveBy(b: HandledPet, dx: number, dy: number): void {
  const [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite);
  b.setDrawRect([left + dx, top + dy, right + dx, bottom + dy]);
}
