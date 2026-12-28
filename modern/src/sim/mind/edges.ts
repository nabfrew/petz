// The edges a pet can get up at: the walls and the ceiling of a room, and the two sides of a ledge.
import { tdiv } from '../math/petmath';
import { petDraws, type Brain } from './brain';
import type { Point, Rect } from './sprites';
import { Attr, Species } from './words';

/** eitherSide: of a ledge, whichever there is room at. */
export const Edge = { none: 0, leftWall: 1, rightWall: 2, ceiling: 5, ledgeLeft: 6, ledgeRight: 7, eitherSide: 8 } as const;
/** An edge, where to stand before it (null: it has not come to that), and the two ways to face there, from one to the other. */
export type EdgePlace = [edge: number, at: Point | null, from: number, to: number];

/** How far below an edge it stands before it jumps up there: a cat farther. */
const below = (b: Brain): number => (b.getAdjValue(Attr.species) === Species.dog ? 50 : 150);

/** `reachable`: only a ledge that is not right at the top of the screen. */
export function placeAtEdge(b: Brain, edge: number, reachable: unknown, ledge: { readonly rect: Rect } | null): EdgePlace {
  const [screenLeft, screenTop, screenRight, screenBottom] = b.screen(), [x, y] = b.getSpriteLocation1(b.sprite), length = b.reach;
  if (edge === Edge.leftWall) return [edge, [screenLeft + length, y], 0, 128];
  if (edge === Edge.rightWall) return [edge, [screenRight - length, y], -128, 0];
  if (edge === Edge.ceiling) {
    const height = tdiv(b.height, 2) * 2, down = y + below(b);
    return [edge, [x, down > screenBottom - height ? screenTop + height : down], -32, 32];
  }
  if (edge !== Edge.eitherSide) return [edge, null, 0, 0];
  if (ledge === null) return [Edge.none, null, 0, 0];
  const [left, top, right] = ledge.rect, half = tdiv(length, 2), isHighEnough = top > screenTop + 20 || !reachable;
  const atLeft = isHighEnough && left - half > screenLeft + half, atRight = isHighEnough && right + half < screenRight - half;
  if (!atLeft && !atRight) return [Edge.none, null, 0, 0];
  if (atLeft && (!atRight || petDraws(b, 'edges').percent(50))) return [Edge.ledgeLeft, [left - length, top + below(b)], -128, 0];
  return [Edge.ledgeRight, [right + length, top + below(b)], 0, 128];
}
